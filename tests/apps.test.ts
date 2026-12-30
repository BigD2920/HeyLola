import assert from 'node:assert/strict';
import type { ChildProcess, SpawnOptions } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-12-data-'));
process.env.LOLA_DATA_DIR = dataDir;

const { DatabaseSync } = await import('node:sqlite');
const { AppsKoppeling, herkenAppOpen, isGeldigePaginaAdres, isToegestaanProgrammaPad } = await import(
  '../server/apps.ts'
);
const { Toestemmingen, mag } = await import('../server/toestemming.ts');

const NU = new Date('2026-12-30T12:00:00.000Z');
const tijdelijkeMappen: string[] = [];

after(() => {
  for (const map of tijdelijkeMappen) {
    try {
      fs.rmSync(map, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    } catch {}
  }
  try {
    fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  } catch {}
});

function nieuweMap(): string {
  const map = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-12-apps-'));
  tijdelijkeMappen.push(map);
  return map;
}

function nepKind(): ChildProcess {
  return {
    pid: 999999,
    once() {
      return this;
    },
    unref() {
      return this;
    },
    kill() {
      return true;
    },
  } as unknown as ChildProcess;
}

function maakKoppeling() {
  const db = new DatabaseSync(':memory:');
  const toestemmingen = new Toestemmingen();
  const gestart: Array<{ commando: string; argumenten: string[]; opties: SpawnOptions }> = [];
  const geopend: string[] = [];

  const koppeling = new AppsKoppeling({
    db,
    toestemmingen,
    nu: () => NU,
    log: () => {},
    spawnFn: (commando, argumenten, opties) => {
      gestart.push({ commando, argumenten, opties });
      return nepKind();
    },
    openFn: (doel) => {
      geopend.push(doel);
    },
  });
  return { db, toestemmingen, koppeling, gestart, geopend };
}

function voegToe(
  koppeling: InstanceType<typeof AppsKoppeling>,
  invoer: { naam: string; soort: 'programma' | 'pagina'; adres: string; uitleg?: string; versie?: string; argumenten?: string[] }
) {
  const vraag = koppeling.vraagToevoegen(invoer);
  assert.equal(vraag.soort, 'wacht-op-ja', JSON.stringify(vraag));
  if (vraag.soort !== 'wacht-op-ja') throw new Error('geen aanvraag');
  const resultaat = koppeling.goedkeur(vraag.approvalId, 'approved');
  assert.equal(resultaat.ok, true, JSON.stringify(resultaat));
  assert.ok(resultaat.app);
  return resultaat.app!;
}

test('lege lijst: geen apps betekent een lege lijst', () => {
  const { koppeling } = maakKoppeling();
  assert.deepEqual(koppeling.lijst(), []);
});

test('onbekend id: starten geeft een nette fout en start niets', () => {
  const { koppeling, gestart, geopend } = maakKoppeling();
  const uitkomst = koppeling.start('bestaat-niet');
  assert.equal(uitkomst.ok, false);
  assert.equal(uitkomst.reden, 'onbekend');
  assert.equal(gestart.length, 0);
  assert.equal(geopend.length, 0);
});

test('verdwenen pad: een app waarvan het bestand weg is, start niet', () => {
  const map = nieuweMap();
  const bestand = path.join(map, 'weg app.exe');
  fs.writeFileSync(bestand, 'x');
  const { koppeling, gestart } = maakKoppeling();
  const app = voegToe(koppeling, {
    naam: 'Weg app',
    uitleg: 'Bestaat straks niet meer',
    versie: '1.0',
    soort: 'programma',
    adres: bestand,
  });
  fs.rmSync(bestand);

  const uitkomst = koppeling.start(app.id);
  assert.equal(uitkomst.ok, false);
  assert.equal(uitkomst.reden, 'pad-bestaat-niet');
  assert.match(uitkomst.bericht, /bestaat niet/i);
  assert.equal(gestart.length, 0);
});

test('verboden soort bestand: alleen .exe, .cmd, .lnk en .html zijn toegestaan', () => {
  assert.equal(isToegestaanProgrammaPad('C:\\map\\app.exe'), true);
  assert.equal(isToegestaanProgrammaPad('C:\\map\\app.cmd'), true);
  assert.equal(isToegestaanProgrammaPad('C:\\map\\app.lnk'), true);
  assert.equal(isToegestaanProgrammaPad('C:\\map\\pagina.html'), true);
  assert.equal(isToegestaanProgrammaPad('C:\\map\\script.txt'), false);
  assert.equal(isToegestaanProgrammaPad('C:\\map\\script.bat'), false);

  const map = nieuweMap();
  const verboden = path.join(map, 'script.txt');
  fs.writeFileSync(verboden, 'x');
  const { db, koppeling, gestart } = maakKoppeling();

  const vraag = koppeling.vraagToevoegen({ naam: 'Script', soort: 'programma', adres: verboden });
  assert.equal(vraag.soort, 'ongeldig');

  const iso = NU.toISOString();
  db.prepare(
    `INSERT INTO apps (id, naam, uitleg, versie, soort, adres, argumenten, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run('app-verboden', 'Verboden', '', '', 'programma', verboden, '[]', iso, iso);
  const uitkomst = koppeling.start('app-verboden');
  assert.equal(uitkomst.ok, false);
  assert.equal(uitkomst.reden, 'soort-niet-toegestaan');
  assert.equal(gestart.length, 0);
});

test('pad met spaties en aanhalingstekens gaat er heel in, zonder shell', () => {
  const map = nieuweMap();
  const lastigeMap = path.join(map, "map met spaties en 'een aanhaling'");
  fs.mkdirSync(lastigeMap);
  const bestand = path.join(lastigeMap, 'mijn app.exe');
  fs.writeFileSync(bestand, 'x');
  const { koppeling, gestart } = maakKoppeling();
  const argumenten = ['--titel', 'hallo "wereld"', "het's"];
  const app = voegToe(koppeling, {
    naam: 'Lastige app',
    uitleg: 'Pad met spaties en quotes',
    versie: '2.1',
    soort: 'programma',
    adres: bestand,
    argumenten,
  });

  const uitkomst = koppeling.start(app.id);
  assert.equal(uitkomst.ok, true, JSON.stringify(uitkomst));
  assert.equal(gestart.length, 1);
  assert.equal(gestart[0].commando, bestand);
  assert.deepEqual(gestart[0].argumenten, argumenten);
  assert.equal(gestart[0].opties.shell, false);
});

test('twee keer snel klikken start maar een keer', () => {
  const map = nieuweMap();
  const bestand = path.join(map, 'eenmalig.exe');
  fs.writeFileSync(bestand, 'x');
  const { koppeling, gestart } = maakKoppeling();
  const app = voegToe(koppeling, { naam: 'Eenmalig', soort: 'programma', adres: bestand });

  const eerste = koppeling.start(app.id);
  const tweede = koppeling.start(app.id);

  assert.equal(eerste.ok, true);
  assert.equal(eerste.looptAl, false);
  assert.equal(tweede.ok, true);
  assert.equal(tweede.looptAl, true);
  assert.match(tweede.bericht, /loopt al/i);
  assert.equal(gestart.length, 1);

  const inLijst = koppeling.lijst().find((a) => a.id === app.id);
  assert.equal(inLijst?.loopt, true);
  assert.equal(koppeling.stopApp(app.id), true);
  assert.equal(koppeling.lijst().find((a) => a.id === app.id)?.loopt, false);
});

test('twee keer snel klikken start maar een keer voor .cmd, .html, .lnk en pagina', () => {
  const map = nieuweMap();
  const cmdPad = path.join(map, 'start.cmd');
  const htmlPad = path.join(map, 'pagina.html');
  const lnkPad = path.join(map, 'snelkoppeling.lnk');
  fs.writeFileSync(cmdPad, 'x');
  fs.writeFileSync(htmlPad, 'x');
  fs.writeFileSync(lnkPad, 'x');

  const { koppeling, gestart, geopend } = maakKoppeling();
  const cmd = voegToe(koppeling, { naam: 'Cmd app', soort: 'programma', adres: cmdPad });
  const html = voegToe(koppeling, { naam: 'Html app', soort: 'programma', adres: htmlPad });
  const lnk = voegToe(koppeling, { naam: 'Lnk app', soort: 'programma', adres: lnkPad });
  const pagina = voegToe(koppeling, { naam: 'Web app', soort: 'pagina', adres: 'http://localhost:3000' });

  for (const app of [cmd, html, lnk, pagina]) {
    const eerste = koppeling.start(app.id);
    const tweede = koppeling.start(app.id);
    assert.equal(eerste.ok, true, `${app.naam}: ${JSON.stringify(eerste)}`);
    assert.equal(eerste.looptAl, false);
    assert.equal(tweede.ok, true);
    assert.equal(tweede.looptAl, true, app.naam);
    assert.match(tweede.bericht, /loopt al/i);
    assert.equal(koppeling.lijst().find((a) => a.id === app.id)?.loopt, true, app.naam);
    assert.equal(koppeling.stopApp(app.id), true, app.naam);
    assert.equal(koppeling.lijst().find((a) => a.id === app.id)?.loopt, false, app.naam);
  }

  assert.equal(gestart.length, 1);
  assert.equal(gestart[0].opties.shell, false);
  assert.match(gestart[0].commando, /cmd(?:\.exe)?$/i);
  assert.deepEqual(geopend, [htmlPad, lnkPad, 'http://localhost:3000']);
});

test('een AI of tekst kan nooit zonder klik een app toevoegen', () => {
  const map = nieuweMap();
  const bestand = path.join(map, 'ai app.exe');
  fs.writeFileSync(bestand, 'x');
  const { db, koppeling, toestemmingen } = maakKoppeling();

  const besluit = koppeling.vraagToevoegen({
    naam: 'Door AI voorgesteld',
    uitleg: 'Zonder ja niet toevoegen',
    versie: '1.0',
    soort: 'programma',
    adres: bestand,
  });
  assert.equal(besluit.soort, 'wacht-op-ja');
  if (besluit.soort !== 'wacht-op-ja') throw new Error('geen aanvraag');
  assert.equal(koppeling.lijst().length, 0);

  const rij = db.prepare('SELECT payload_json FROM approvals WHERE id = ?').get(besluit.approvalId) as {
    payload_json: string;
  };
  const info = JSON.parse(rij.payload_json);
  assert.equal(mag(info.actie), 'eerst-ja');
  assert.equal(toestemmingen.geefJa(info.verzoekId, { bron: 'tekst', nu: NU }), false);
  assert.equal(koppeling.lijst().length, 0);

  const nee = koppeling.goedkeur(besluit.approvalId, 'rejected');
  assert.equal(nee.behandeld, true);
  assert.equal(koppeling.lijst().length, 0);

  const opnieuw = koppeling.vraagToevoegen({
    naam: 'Door AI voorgesteld',
    uitleg: 'Zonder ja niet toevoegen',
    versie: '1.0',
    soort: 'programma',
    adres: bestand,
  });
  assert.equal(opnieuw.soort, 'wacht-op-ja');
  if (opnieuw.soort !== 'wacht-op-ja') throw new Error('geen aanvraag');
  const ja = koppeling.goedkeur(opnieuw.approvalId, 'approved');
  assert.equal(ja.ok, true);
  assert.equal(koppeling.lijst().length, 1);
});

test('StudyBuddy staat bovenaan, daarna op naam', () => {
  const map = nieuweMap();
  const bestand = path.join(map, 'app.exe');
  fs.writeFileSync(bestand, 'x');
  const { koppeling } = maakKoppeling();
  voegToe(koppeling, { naam: 'Zebra', soort: 'programma', adres: bestand });
  voegToe(koppeling, { naam: 'StudyBuddy', soort: 'programma', adres: bestand });
  voegToe(koppeling, { naam: 'Alfa', soort: 'programma', adres: bestand });

  assert.deepEqual(
    koppeling.lijst().map((a) => a.naam),
    ['StudyBuddy', 'Alfa', 'Zebra']
  );
});

test('pagina: alleen https:// of http://localhost', () => {
  assert.equal(isGeldigePaginaAdres('https://example.com/app'), true);
  assert.equal(isGeldigePaginaAdres('http://localhost'), true);
  assert.equal(isGeldigePaginaAdres('http://localhost:5173/app'), true);
  assert.equal(isGeldigePaginaAdres('http://example.com'), false);
  assert.equal(isGeldigePaginaAdres('http://localhost.example.com'), false);
  assert.equal(isGeldigePaginaAdres('javascript:alert(1)'), false);
  assert.equal(isGeldigePaginaAdres('file:///C:/app.html'), false);

  const { koppeling, geopend, gestart } = maakKoppeling();
  const fout = koppeling.vraagToevoegen({ naam: 'Foute pagina', soort: 'pagina', adres: 'http://example.com' });
  assert.equal(fout.soort, 'ongeldig');

  const app = voegToe(koppeling, {
    naam: 'Lokale pagina',
    soort: 'pagina',
    adres: 'http://localhost:5173/app',
  });
  const uitkomst = koppeling.start(app.id);
  assert.equal(uitkomst.ok, true);
  assert.deepEqual(geopend, ['http://localhost:5173/app']);
  assert.equal(gestart.length, 0);
});

test('gesprek: open en start herkennen, onbekend niets raden, twee gelijke namen vraagt welke', () => {
  assert.equal(herkenAppOpen('Open StudyBuddy'), 'StudyBuddy');
  assert.equal(herkenAppOpen('Start StudyBuddy!'), 'StudyBuddy');
  assert.equal(herkenAppOpen('Open de app StudyBuddy.'), 'StudyBuddy');
  assert.equal(herkenAppOpen('Open StudyBuddy nu'), 'StudyBuddy');
  assert.equal(herkenAppOpen('Start StudyBuddy alsjeblieft!'), 'StudyBuddy');
  assert.equal(herkenAppOpen('Wil je StudyBuddy openen?'), null);
  assert.equal(herkenAppOpen('Wie is StudyBuddy?'), null);

  const map = nieuweMap();
  const bestand = path.join(map, 'app.exe');
  fs.writeFileSync(bestand, 'x');

  const leeg = maakKoppeling();
  const onbekend = leeg.koppeling.openOpNaam('StudyBuddy');
  assert.equal(onbekend.soort, 'onbekend');
  assert.match(onbekend.bericht, /ken geen app/i);
  assert.equal(leeg.gestart.length, 0);

  const een = maakKoppeling();
  voegToe(een.koppeling, { naam: 'StudyBuddy', versie: '1.0', soort: 'programma', adres: bestand });
  const gestart = een.koppeling.openOpNaam('studybuddy');
  assert.equal(gestart.soort, 'gestart');
  assert.equal(een.gestart.length, 1);

  const twee = maakKoppeling();
  voegToe(twee.koppeling, { naam: 'StudyBuddy', versie: '1.0', soort: 'programma', adres: bestand });
  voegToe(twee.koppeling, { naam: 'StudyBuddy', versie: '2.0', soort: 'programma', adres: bestand });
  const dubbel = twee.koppeling.openOpNaam('StudyBuddy');
  assert.equal(dubbel.soort, 'dubbel');
  assert.match(dubbel.bericht, /welke bedoel je/i);
  assert.match(dubbel.bericht, /1\.0/);
  assert.match(dubbel.bericht, /2\.0/);
  assert.equal(twee.gestart.length, 0);
});

test('wijzigen vraagt eerst een ja en werkt pas na Goed', () => {
  const map = nieuweMap();
  const bestand = path.join(map, 'app.exe');
  fs.writeFileSync(bestand, 'x');
  const { koppeling } = maakKoppeling();
  const app = voegToe(koppeling, { naam: 'Oud', soort: 'programma', adres: bestand });

  const vraag = koppeling.vraagWijziging(app.id, { naam: 'Nieuw', versie: '2.0' });
  assert.equal(vraag.soort, 'wacht-op-ja');
  assert.equal(koppeling.lijst().find((a) => a.id === app.id)?.naam, 'Oud');
  if (vraag.soort !== 'wacht-op-ja') throw new Error('geen aanvraag');

  const ok = koppeling.goedkeur(vraag.approvalId, 'approved');
  assert.equal(ok.ok, true);
  const gewijzigd = koppeling.lijst().find((a) => a.id === app.id);
  assert.equal(gewijzigd?.naam, 'Nieuw');
  assert.equal(gewijzigd?.versie, '2.0');
});

test('nee is definitief: een latere klik op Goed voegt niets toe', () => {
  const db = new DatabaseSync(':memory:');
  const koppeling = new AppsKoppeling({ db, log: () => {} });
  const besluit = koppeling.vraagToevoegen({ naam: 'Toch niet', soort: 'pagina', adres: 'https://voorbeeld.be' });
  assert.equal(besluit.soort, 'wacht-op-ja');
  if (besluit.soort !== 'wacht-op-ja') return;
  koppeling.goedkeur(besluit.approvalId, 'rejected');
  assert.equal(koppeling.goedkeur(besluit.approvalId, 'approved').ok, false);
  assert.equal(koppeling.lijst().length, 0);
});

test('onveilige .cmd-tekst, netwerkpad en relatief pad worden geweigerd; argumenten staan op de kaart', () => {
  const db = new DatabaseSync(':memory:');
  const koppeling = new AppsKoppeling({ db, log: () => {} });
  const vraag = (adres: string, argumenten: string[] = []) =>
    koppeling.vraagToevoegen({ naam: 'X', soort: 'programma', adres, argumenten }).soort;
  assert.equal(vraag('C:\\map\\a.cmd', ['x & del y']), 'ongeldig');
  assert.equal(vraag('C:\\map&calc\\a.cmd'), 'ongeldig');
  assert.equal(vraag('\\\\server\\deel\\a.exe'), 'ongeldig');
  assert.equal(vraag('a.exe'), 'ongeldig');
  assert.equal(vraag('C:\\map\\a.exe', ['--verwijder']), 'wacht-op-ja');
  const kaart = db.prepare('SELECT description FROM approvals').get() as { description: string };
  assert.match(kaart.description, /--verwijder/);
});

test('vergrendeld (van buitenaf bereikbaar): niets toevoegen', () => {
  const db = new DatabaseSync(':memory:');
  const koppeling = new AppsKoppeling({ db, log: () => {} });
  koppeling.vergrendel();
  assert.equal(koppeling.vraagToevoegen({ naam: 'X', soort: 'pagina', adres: 'https://voorbeeld.be' }).soort, 'nooit');
});
