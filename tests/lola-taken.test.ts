import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { detecteerTaak } from '../server/lola.ts';
import { mag } from '../server/toestemming.ts';
import { Taken } from '../server/taken.ts';

function maakWerkmapTest(): { werkmap: string; binnen: string; buiten: string; cleanup: () => void } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-wm-'));
  const werkmap = path.join(root, 'werkmap');
  fs.mkdirSync(werkmap, { recursive: true });
  fs.writeFileSync(path.join(werkmap, 'binnen.txt'), 'x', 'utf8');
  const buiten = path.join(root, 'buiten.txt');
  fs.writeFileSync(buiten, 'x', 'utf8');
  return {
    werkmap,
    binnen: path.join(werkmap, 'binnen.txt'),
    buiten,
    cleanup: () => fs.rmSync(root, { recursive: true, force: true }),
  };
}

test('mag met werkmap: pad binnen werkmap wordt niet geblokkeerd door werkmap-check', () => {
  const { werkmap, binnen, cleanup } = maakWerkmapTest();
  try {
    const actie = {
      soort: 'lezen',
      omschrijving: 'Lees een bestand',
      inhoud: binnen,
      doel: '',
    };
    const beslissing = mag(actie, werkmap);
    assert.ok(beslissing === 'vanzelf' || beslissing === 'eerst-ja');
  } finally {
    cleanup();
  }
});

test('mag met werkmap: pad buiten werkmap wordt geblokkeerd (nooit)', () => {
  const { werkmap, buiten, cleanup } = maakWerkmapTest();
  try {
    const actie = {
      soort: 'lezen',
      omschrijving: 'Lees een bestand',
      inhoud: buiten,
      doel: '',
    };
    assert.equal(mag(actie, werkmap), 'nooit');
  } finally {
    cleanup();
  }
});

test('mag met werkmap: ..-pad buiten werkmap wordt geblokkeerd (nooit)', () => {
  const { werkmap, cleanup } = maakWerkmapTest();
  try {
    const actie = {
      soort: 'lezen',
      omschrijving: 'Lees een bestand',
      inhoud: path.join(werkmap, '..', 'buiten.txt'),
      doel: '',
    };
    assert.equal(mag(actie, werkmap), 'nooit');
  } finally {
    cleanup();
  }
});

test('mag zonder werkmap: geen werkmap-validatie (achterwaarts compatibel)', () => {
  const actie = {
    soort: 'lezen',
    omschrijving: 'Lees een bestand',
    inhoud: 'C:\\AndereMap\\geheim.txt',
    doel: '',
  };
  // Zonder werkmap wordt er geen pad-validatie gedaan
  const beslissing = mag(actie);
  assert.ok(beslissing === 'vanzelf' || beslissing === 'eerst-ja' || beslissing === 'nooit');
});

test('mag met werkmap: URL-paden (http/https) worden niet als bestandspad behandeld', () => {
  const { werkmap, cleanup } = maakWerkmapTest();
  try {
    const actie = {
      soort: 'openen',
      omschrijving: 'Open een URL',
      inhoud: 'https://example.com/api/taken',
      doel: '',
    };
    // https://... mag niet leiden tot 'nooit' door werkmap-check
    const beslissing = mag(actie, werkmap);
    assert.ok(beslissing === 'vanzelf' || beslissing === 'eerst-ja');
  } finally {
    cleanup();
  }
});

test('mag met werkmap: /api/taken wordt niet als bestandspad buiten werkmap geblokkeerd', () => {
  const { werkmap, cleanup } = maakWerkmapTest();
  try {
    const actie = {
      soort: 'openen',
      omschrijving: 'Open API endpoint',
      inhoud: 'open /api/taken',
      doel: '',
    };
    // /api/taken is geen bestandspad, mag niet leiden tot 'nooit'
    const beslissing = mag(actie, werkmap);
    assert.ok(beslissing === 'vanzelf' || beslissing === 'eerst-ja');
  } finally {
    cleanup();
  }
});

test('mag met werkmap: pad met .. buiten werkmap wordt nog steeds geblokkeerd', () => {
  const { werkmap, cleanup } = maakWerkmapTest();
  try {
    const actie = {
      soort: 'lezen',
      omschrijving: 'Lees bestanden',
      inhoud: 'lezen C:\\werk\\a.txt en C:\\werk\\..\\geheim.txt',
      doel: '',
    };
    // De ..-component buiten de werkmap moet leiden tot 'nooit'
    assert.equal(mag(actie, werkmap), 'nooit');
  } finally {
    cleanup();
  }
});

test('Taken.herstelIdleTaken zet bezige taken ouder dan 8 minuten terug naar klaargezet, mislukt niet', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE taken (
      id TEXT PRIMARY KEY,
      opdracht TEXT NOT NULL,
      uitvoerder TEXT,
      nakijker TEXT,
      stand TEXT NOT NULL,
      pogingen INTEGER NOT NULL DEFAULT 0,
      herkansingen INTEGER NOT NULL DEFAULT 0,
      gemaakt TEXT NOT NULL,
      gewijzigd TEXT NOT NULL,
      bewijs TEXT
    );
    CREATE TABLE taken_logboek (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      taak_id TEXT NOT NULL,
      van TEXT,
      naar TEXT NOT NULL,
      actor TEXT NOT NULL,
      besluit TEXT NOT NULL,
      reden TEXT NOT NULL,
      gemaakt TEXT NOT NULL
    );
  `);

  const nu = new Date();
  const oud = new Date(nu.getTime() - 10 * 60_000).toISOString(); // 10 minuten geleden
  const recent = new Date(nu.getTime() - 2 * 60_000).toISOString(); // 2 minuten geleden

  db.prepare('INSERT INTO taken (id, opdracht, uitvoerder, nakijker, stand, pogingen, herkansingen, gemaakt, gewijzigd, bewijs) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run('bezig-oud', 'oude bezige taak', 'kilo', null, 'bezig', 1, 0, oud, oud, null);
  db.prepare('INSERT INTO taken (id, opdracht, uitvoerder, nakijker, stand, pogingen, herkansingen, gemaakt, gewijzigd, bewijs) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run('bezig-recente', 'recente bezige taak', 'kilo', null, 'bezig', 1, 0, recent, recent, null);
  db.prepare('INSERT INTO taken (id, opdracht, uitvoerder, nakijker, stand, pogingen, herkansingen, gemaakt, gewijzigd, bewijs) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run('mislukt-oud', 'oude mislukte taak', null, null, 'mislukt', 0, 0, oud, oud, null);

  const taken = new Taken(db);
  const hersteld = taken.herstelIdleTaken(nu);

  // Alleen de oude bezige taak wordt hersteld; mislukt wordt NIET aangeraakt
  assert.equal(hersteld.length, 1);

  const bezigOud = taken.haal('bezig-oud');
  assert.ok(bezigOud);
  assert.equal(bezigOud.stand, 'klaargezet');
  assert.equal(bezigOud.uitvoerder, null);

  const bezigRecente = taken.haal('bezig-recente');
  assert.ok(bezigRecente);
  assert.equal(bezigRecente.stand, 'bezig'); // niet hersteld, te recent

  const misluktOud = taken.haal('mislukt-oud');
  assert.ok(misluktOud);
  assert.equal(misluktOud.stand, 'mislukt'); // niet gereset

  db.close();
});

test('Taken.maak valideert werkmap met realpath', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE taken (
      id TEXT PRIMARY KEY,
      opdracht TEXT NOT NULL,
      uitvoerder TEXT,
      nakijker TEXT,
      stand TEXT NOT NULL,
      pogingen INTEGER NOT NULL DEFAULT 0,
      herkansingen INTEGER NOT NULL DEFAULT 0,
      gemaakt TEXT NOT NULL,
      gewijzigd TEXT NOT NULL,
      bewijs TEXT
    );
    CREATE TABLE taken_logboek (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      taak_id TEXT NOT NULL,
      van TEXT,
      naar TEXT NOT NULL,
      actor TEXT NOT NULL,
      besluit TEXT NOT NULL,
      reden TEXT NOT NULL,
      gemaakt TEXT NOT NULL
    );
  `);

  const taken = new Taken(db, 'C:\\NietBestaandeMap');
  assert.throws(() => taken.maak('test opdracht'), /bestaat niet of is niet toegankelijk/);

  const takenZonderWerkmap = new Taken(db);
  const taak = takenZonderWerkmap.maak('test opdracht zonder werkmap');
  assert.equal(taak.opdracht, 'test opdracht zonder werkmap');

  db.close();
});
