import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { Taken } from '../server/taken.ts';
import { Uitdelen, type GitBewerkingen, type Programma } from '../server/uitdelen.ts';
import { geslaagdProgramma, foutProgramma, wisselendProgramma } from './uitdelen-nep.mjs';

const alsProgramma = (p: unknown) => p as Programma;

function fakeGit(): GitBewerkingen & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    maakBranch: async (branch: string) => {
      calls.push(`branch:${branch}`);
    },
    maakWorktree: async (pad: string, branch: string) => {
      calls.push(`worktree:${pad}:${branch}`);
      fs.mkdirSync(pad, { recursive: true });
    },
    verwijderWorktree: async (pad: string) => {
      calls.push(`verwijder:${pad}`);
    },
    commitInWorktree: async (pad: string, bericht: string) => {
      calls.push(`commit:${pad}:${bericht.slice(0, 40)}`);
    },
    pushBranch: async (branch: string) => {
      calls.push(`push:${branch}`);
    },
  };
}

function nieuwDb() {
  return new DatabaseSync(':memory:');
}

function maakTaak(db: DatabaseSync, opdracht: string) {
  const taken = new Taken(db);
  return taken.maak(opdracht);
}

function schrijfInWerkmap(werkmap: string, taakId: string, bestanden: Record<string, string>) {
  const werkmapTaak = path.join(werkmap, `.wt-${taakId}`);
  for (const [pad, inhoud] of Object.entries(bestanden)) {
    const fullPath = path.join(werkmapTaak, pad);
    fs.mkdirSync(path.dirname(fullPath), { recursive: true });
    fs.writeFileSync(fullPath, inhoud, 'utf8');
  }
}

test('geslaagde taak: programma antwoordt, nakijk slaagt, commit en push, taak klaar', async () => {
  const db = nieuwDb();
  const git = fakeGit();
  const werkmap = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-uitdelen-'));
  const uitdelen = new Uitdelen({ db, git, map: werkmap });

  const taak = maakTaak(db, 'maak een leesbare functie');
  schrijfInWerkmap(werkmap, taak.id, { 'server/foo.ts': 'export function hallo() { return "hallo"; }' });

  const result = await uitdelen.verwerkVolgendeTaak(alsProgramma(geslaagdProgramma()));

  assert.equal(result.soort, 'geslaagd');
  assert.equal(result.taakId, taak.id);
  assert.equal(result.bewijs, 'uitgevoerd en nagekeken');
  assert.ok(git.calls.some((c) => c.startsWith(`branch:uitdelen/${taak.id}`)));
  assert.ok(git.calls.some((c) => c.startsWith('commit:')));
  assert.ok(git.calls.some((c) => c.startsWith(`push:uitdelen/${taak.id}`)));
  assert.ok(git.calls.some((c) => c.startsWith(`verwijder:`)));
  assert.equal(db.prepare("SELECT stand FROM taken WHERE id = ?").get(taak.id)?.stand, 'klaar');
  fs.rmSync(werkmap, { recursive: true, force: true });
});

test('nakijk afgewezen: geheim in bestand, herkansing mislukt na 2 pogingen', async () => {
  const db = nieuwDb();
  const git = fakeGit();
  const werkmap = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-uitdelen-'));
  const uitdelen = new Uitdelen({ db, git, map: werkmap });

  const taak = maakTaak(db, 'schrijf een functie met een api key');
  schrijfInWerkmap(werkmap, taak.id, { 'server/foo.ts': 'const key = "AIzaSyABCDEFGHIJKLMNOPQRSTUVWXYZ1234567";' });

  const result = await uitdelen.verwerkVolgendeTaak(alsProgramma(geslaagdProgramma()));

  assert.equal(result.soort, 'herkansing-mislukt');
  assert.equal(result.taakId, taak.id);
  assert.ok(result.reden.includes('geheim'));
  assert.equal(db.prepare("SELECT stand FROM taken WHERE id = ?").get(taak.id)?.stand, 'mislukt');
  fs.rmSync(werkmap, { recursive: true, force: true });
});

test('programma fout: fout resultaat, herkansing mislukt', async () => {
  const db = nieuwDb();
  const git = fakeGit();
  const werkmap = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-uitdelen-'));
  const uitdelen = new Uitdelen({ db, git, map: werkmap });

  const taak = maakTaak(db, 'doe iets mislukt');
  schrijfInWerkmap(werkmap, taak.id, { 'server/foo.ts': 'export function x() {}' });

  const result = await uitdelen.verwerkVolgendeTaak(alsProgramma(foutProgramma()));

  assert.equal(result.soort, 'program-fout');
  assert.equal(result.taakId, taak.id);
  assert.equal(result.melding, 'programma crasht bij uitvoering');
  assert.equal(db.prepare("SELECT stand FROM taken WHERE id = ?").get(taak.id)?.stand, 'mislukt');
  fs.rmSync(werkmap, { recursive: true, force: true });
});

test('gestopt: stop() voor eerste taak geeft gestopt terug', async () => {
  const db = nieuwDb();
  const git = fakeGit();
  const werkmap = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-uitdelen-'));
  const uitdelen = new Uitdelen({ db, git, map: werkmap });

  maakTaak(db, 'nooit uitgevoerd');
  uitdelen.stop();

  const result = await uitdelen.verwerkVolgendeTaak(alsProgramma(geslaagdProgramma()));

  assert.equal(result.soort, 'gestopt');
  assert.equal(result.taakId, null);
  assert.equal(git.calls.length, 0);
  fs.rmSync(werkmap, { recursive: true, force: true });
});

test('gestopt tijdens verwerking: stop() halverwege geeft gestopt', async () => {
  const db = nieuwDb();
  const git = fakeGit();
  const werkmap = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-uitdelen-'));
  const uitdelen = new Uitdelen({ db, git, map: werkmap });

  const taak = maakTaak(db, 'wordt gestopt');
  schrijfInWerkmap(werkmap, taak.id, { 'server/foo.ts': 'export function x() {}' });

  const traagProgramma = alsProgramma({
    id: 'nep-traag',
    beschikbaar: async () => true,
    vraag: async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
      return { soort: 'antwoord', tekst: 'traag maar goed' };
    },
  });
  const belofte = uitdelen.verwerkVolgendeTaak(traagProgramma);
  uitdelen.stop();

  const result = await belofte;
  assert.equal(result.soort, 'gestopt');
  assert.equal(result.taakId, taak.id);
  fs.rmSync(werkmap, { recursive: true, force: true });
});

test('geen taken beschikbaar: verwerkVolgendeTaak geeft gestopt', async () => {
  const db = nieuwDb();
  const git = fakeGit();
  const werkmap = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-uitdelen-'));
  const uitdelen = new Uitdelen({ db, git, map: werkmap });

  const result = await uitdelen.verwerkVolgendeTaak(alsProgramma(geslaagdProgramma()));

  assert.equal(result.soort, 'gestopt');
  assert.equal(result.taakId, null);
  fs.rmSync(werkmap, { recursive: true, force: true });
});
