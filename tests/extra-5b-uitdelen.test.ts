import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { Taken } from '../server/taken.ts';
import { Uitdelen, type GitBewerkingen } from '../server/uitdelen.ts';
import type { Programma } from '../server/programma.ts';
import type { TestResultaat } from '../server/nakijken.ts';

const alsProgramma = (p: unknown) => p as Programma;

function fakeGit(): GitBewerkingen & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    maakBranch: async (branch: string) => { calls.push(`branch:${branch}`); },
    maakWorktree: async (pad: string, branch: string) => {
      calls.push(`worktree:${pad}:${branch}`);
      fs.mkdirSync(pad, { recursive: true });
    },
    verwijderWorktree: async (pad: string) => {
      calls.push(`verwijder:${pad}`);
      fs.rmSync(pad, { recursive: true, force: true });
    },
    commitInWorktree: async (pad: string, bericht: string) => {
      calls.push(`commit:${pad}:${bericht.slice(0, 40)}`);
    },
  };
}

function nieuwDb() { return new DatabaseSync(':memory:'); }
function maakTaak(db: DatabaseSync, opdracht: string) { return new Taken(db).maak(opdracht); }
function schrijfInWerkmap(werkmap: string, taakId: string, bestanden: Record<string, string>) {
  const werkmapTaak = path.join(werkmap, `.wt-${taakId}`);
  for (const [pad, inhoud] of Object.entries(bestanden)) {
    const fullPath = path.join(werkmapTaak, pad);
    fs.mkdirSync(path.dirname(fullPath), { recursive: true });
    fs.writeFileSync(fullPath, inhoud, 'utf8');
  }
}
const groen: TestResultaat[] = [{ testNaam: 'ok', geslaagd: true, overgeslagen: false, heeftAsserties: true }];

test('programma meldt limiet: taak mislukt, worktree opgeruimd, geen commit', async () => {
  const db = nieuwDb();
  const werkmap = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-x5b-'));
  const git = fakeGit();
  const programma = alsProgramma({
    id: 'limiet', beschikbaar: async () => true,
    vraag: async () => ({ soort: 'limiet', tot: '2030-01-01T00:00:00Z' }),
  });
  const uitdelen = new Uitdelen({ db, uitvoerder: 'kilo', nakijker: 'opencode', programma, git, werkmap, voerTestenUit: async () => groen });
  const taak = maakTaak(db, 'limiet');
  schrijfInWerkmap(werkmap, taak.id, { 'server/foo.ts': 'export function x() {}' });

  const result = await uitdelen.verwerkVolgendeTaak();

  assert.equal(result.soort, 'program-fout');
  assert.equal(result.taakId, taak.id);
  assert.equal(db.prepare('SELECT stand FROM taken WHERE id = ?').get(taak.id)?.stand, 'mislukt');
  assert.ok(!git.calls.some((c) => c.startsWith('commit:')));
  assert.ok(!fs.existsSync(path.join(werkmap, `.wt-${taak.id}`)));
  fs.rmSync(werkmap, { recursive: true, force: true });
});

test('programma niet geinstalleerd: taak mislukt en opruiming gebeurt', async () => {
  const db = nieuwDb();
  const werkmap = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-x5b-'));
  const git = fakeGit();
  const programma = alsProgramma({
    id: 'weg', beschikbaar: async () => false,
    vraag: async () => ({ soort: 'niet-geinstalleerd' }),
  });
  const uitdelen = new Uitdelen({ db, uitvoerder: 'kilo', nakijker: 'opencode', programma, git, werkmap, voerTestenUit: async () => groen });
  const taak = maakTaak(db, 'niet geinstalleerd');
  schrijfInWerkmap(werkmap, taak.id, { 'server/foo.ts': 'export function x() {}' });

  const result = await uitdelen.verwerkVolgendeTaak();

  assert.equal(result.soort, 'program-fout');
  assert.equal(db.prepare('SELECT stand FROM taken WHERE id = ?').get(taak.id)?.stand, 'mislukt');
  assert.ok(git.calls.some((c) => c.startsWith('verwijder:')));
  assert.ok(!fs.existsSync(path.join(werkmap, `.wt-${taak.id}`)));
  fs.rmSync(werkmap, { recursive: true, force: true });
});

test('git maakBranch faalt: fout wordt gemeld, taak mislukt, worktree wordt opgeruimd', async () => {
  const db = nieuwDb();
  const werkmap = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-x5b-'));
  const git = fakeGit();
  git.maakBranch = async () => { throw new Error('branch bestaat al'); };
  const programma = alsProgramma({ id: 'ok', beschikbaar: async () => true, vraag: async () => ({ soort: 'antwoord', tekst: 'ok' }) });
  const uitdelen = new Uitdelen({ db, uitvoerder: 'kilo', nakijker: 'opencode', programma, git, werkmap, voerTestenUit: async () => groen });
  const taak = maakTaak(db, 'branch faalt');

  const result = await uitdelen.verwerkVolgendeTaak();

  assert.equal(result.soort, 'program-fout');
  assert.match(result.melding, /branch bestaat al/);
  assert.equal(db.prepare('SELECT stand FROM taken WHERE id = ?').get(taak.id)?.stand, 'mislukt');
  assert.ok(git.calls.some((c) => c.startsWith('verwijder:')));
  fs.rmSync(werkmap, { recursive: true, force: true });
});

test('voerTestenUit gooit: taak mislukt en worktree opgeruimd', async () => {
  const db = nieuwDb();
  const werkmap = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-x5b-'));
  const git = fakeGit();
  const programma = alsProgramma({
    id: 'schrijver', beschikbaar: async () => true,
    vraag: async (_t: string, o: { map: string }) => {
      fs.mkdirSync(path.join(o.map, 'server'), { recursive: true });
      fs.writeFileSync(path.join(o.map, 'server', 'x.ts'), 'export const x = 1;\n', 'utf8');
      return { soort: 'antwoord', tekst: 'klaar' };
    },
  });
  const uitdelen = new Uitdelen({
    db, uitvoerder: 'kilo', nakijker: 'opencode', programma, git, werkmap,
    voerTestenUit: async () => { throw new Error('testrunner kapot'); },
  });
  const taak = maakTaak(db, 'testen gooien');

  const result = await uitdelen.verwerkVolgendeTaak();

  assert.equal(result.soort, 'program-fout');
  assert.match(result.melding, /testrunner kapot/);
  assert.equal(db.prepare('SELECT stand FROM taken WHERE id = ?').get(taak.id)?.stand, 'mislukt');
  assert.ok(!fs.existsSync(path.join(werkmap, `.wt-${taak.id}`)));
  fs.rmSync(werkmap, { recursive: true, force: true });
});

test('commitInWorktree faalt: geen klaar, taak mislukt, worktree opgeruimd', async () => {
  const db = nieuwDb();
  const werkmap = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-x5b-'));
  const git = fakeGit();
  git.commitInWorktree = async () => { throw new Error('commit mislukt'); };
  const programma = alsProgramma({
    id: 'schrijver', beschikbaar: async () => true,
    vraag: async (_t: string, o: { map: string }) => {
      fs.mkdirSync(path.join(o.map, 'server'), { recursive: true });
      fs.writeFileSync(path.join(o.map, 'server', 'ok.ts'), 'export const ok = true;\n', 'utf8');
      return { soort: 'antwoord', tekst: 'klaar' };
    },
  });
  const uitdelen = new Uitdelen({ db, uitvoerder: 'kilo', nakijker: 'opencode', programma, git, werkmap, voerTestenUit: async () => groen });
  const taak = maakTaak(db, 'commit faalt');

  const result = await uitdelen.verwerkVolgendeTaak();

  assert.equal(result.soort, 'program-fout');
  assert.equal(db.prepare('SELECT stand FROM taken WHERE id = ?').get(taak.id)?.stand, 'mislukt');
  assert.ok(!fs.existsSync(path.join(werkmap, `.wt-${taak.id}`)));
  fs.rmSync(werkmap, { recursive: true, force: true });
});

test('fout bestand uit eerdere poging blijft liggen en blokkeert ook een schone herkansing', async () => {
  const db = nieuwDb();
  const werkmap = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-x5b-'));
  const git = fakeGit();
  let poging = 0;
  const programma = alsProgramma({
    id: 'wisselend', beschikbaar: async () => true,
    vraag: async (_t: string, o: { map: string }) => {
      poging++;
      fs.mkdirSync(path.join(o.map, 'server'), { recursive: true });
      if (poging === 1) {
        // slechte poging: schrijft een verboden bestand en laat het staan
        fs.writeFileSync(path.join(o.map, 'server', 'lelijk.ts'), 'export const x: any = 1;\n', 'utf8');
        fs.mkdirSync(path.join(o.map, 'config'), { recursive: true });
        fs.writeFileSync(path.join(o.map, 'config', 'fout.json'), '{"fout":true}\n', 'utf8');
      } else {
        // schone poging, maar ruimt het oude verboden bestand niet op
        fs.writeFileSync(path.join(o.map, 'server', 'netjes.ts'), 'export const x = 1;\n', 'utf8');
      }
      return { soort: 'antwoord', tekst: `poging ${poging}` };
    },
  });
  const uitdelen = new Uitdelen({ db, uitvoerder: 'kilo', nakijker: 'opencode', programma, git, werkmap, voerTestenUit: async () => groen });
  const taak = maakTaak(db, 'overblijfsel');

  const result = await uitdelen.verwerkVolgendeTaak();

  // Het overgebleven config/fout.json moet elke herkansing blijven blokkeren.
  assert.notEqual(result.soort, 'geslaagd');
  assert.equal(db.prepare('SELECT stand FROM taken WHERE id = ?').get(taak.id)?.stand, 'klaargezet');
  assert.ok(!fs.existsSync(path.join(werkmap, `.wt-${taak.id}`)));
  fs.rmSync(werkmap, { recursive: true, force: true });
});

test('stop wordt gezien nadat het programma antwoordt: geen commit, wel opruiming', async () => {
  const db = nieuwDb();
  const werkmap = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-x5b-'));
  const git = fakeGit();
  let uitdelenRef: Uitdelen | null = null;
  const programma = alsProgramma({
    id: 'stop-na-antwoord', beschikbaar: async () => true,
    vraag: async (_t: string, o: { map: string }) => {
      fs.mkdirSync(path.join(o.map, 'server'), { recursive: true });
      fs.writeFileSync(path.join(o.map, 'server', 'ok.ts'), 'export const ok = true;\n', 'utf8');
      await uitdelenRef!.stop();
      return { soort: 'antwoord', tekst: 'klaar' };
    },
  });
  const uitdelen = new Uitdelen({ db, uitvoerder: 'kilo', nakijker: 'opencode', programma, git, werkmap, voerTestenUit: async () => groen });
  uitdelenRef = uitdelen;
  const taak = maakTaak(db, 'stop na antwoord');

  const result = await uitdelen.verwerkVolgendeTaak();

  assert.equal(result.soort, 'gestopt');
  assert.equal(result.taakId, taak.id);
  assert.ok(!git.calls.some((c) => c.startsWith('commit:')));
  assert.ok(!fs.existsSync(path.join(werkmap, `.wt-${taak.id}`)));
  fs.rmSync(werkmap, { recursive: true, force: true });
});

test('programma geeft geen-login terug: behandeld als program-fout en taak mislukt', async () => {
  const db = nieuwDb();
  const werkmap = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-x5b-'));
  const git = fakeGit();
  const programma = alsProgramma({
    id: 'geen-login', beschikbaar: async () => true,
    vraag: async () => ({ soort: 'geen-login' }),
  });
  const uitdelen = new Uitdelen({ db, uitvoerder: 'kilo', nakijker: 'opencode', programma, git, werkmap, voerTestenUit: async () => groen });
  const taak = maakTaak(db, 'geen login');
  schrijfInWerkmap(werkmap, taak.id, { 'server/foo.ts': 'export function x() {}' });

  const result = await uitdelen.verwerkVolgendeTaak();

  assert.equal(result.soort, 'program-fout');
  assert.equal(db.prepare('SELECT stand FROM taken WHERE id = ?').get(taak.id)?.stand, 'mislukt');
  assert.ok(!fs.existsSync(path.join(werkmap, `.wt-${taak.id}`)));
  fs.rmSync(werkmap, { recursive: true, force: true });
});
