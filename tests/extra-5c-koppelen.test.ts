import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { Taken } from '../server/taken.ts';
import { Uitdelen, draaiTestenInMap } from '../server/uitdelen.ts';
import { echtPadBinnenWerkmap, padBinnenWerkmap } from '../server/toestemming.ts';
import type { Programma } from '../server/programma.ts';

test('1. Taken.zet weigert gelijke nakijker (inclusief onzichtbare tekens) en laat andere toe', () => {
  const db = new DatabaseSync(':memory:');
  const taken = new Taken(db);
  const taak = taken.maak('test opdracht');
  taken.zet(taak.id, 'bezig', { uitvoerder: 'kilo' });
  taken.zet(taak.id, 'nakijken', { nakijker: 'opencode' });

  const taak2 = taken.maak('test opdracht 2');
  taken.zet(taak2.id, 'bezig', { uitvoerder: 'kilo' });

  assert.throws(() => {
    taken.zet(taak2.id, 'nakijken', { nakijker: 'Kilo' });
  });
  assert.throws(() => {
    taken.zet(taak2.id, 'nakijken', { nakijker: 'kilo\u200b' });
  });
  const tCheck = taken.haal(taak2.id);
  assert.equal(tCheck?.nakijker, null);

  const ok = taken.zet(taak2.id, 'nakijken', { nakijker: 'opencode' });
  assert.equal(ok.nakijker, 'opencode');
});

test('2. echtPadBinnenWerkmap en padBinnenWerkmap weigeren .., absoluut pad, zelfde beginletters en junction naar buiten', () => {
  const basis = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-extra-pad-'));
  try {
    const werkmap = path.join(basis, 'werk');
    const werkGeheim = path.join(basis, 'werk-geheim');
    const buiten = path.join(basis, 'buiten');
    fs.mkdirSync(werkmap, { recursive: true });
    fs.mkdirSync(werkGeheim, { recursive: true });
    fs.mkdirSync(buiten, { recursive: true });

    fs.writeFileSync(path.join(werkmap, 'normaal.txt'), 'hallo', 'utf8');
    fs.writeFileSync(path.join(werkGeheim, 'geheim.txt'), 'stil', 'utf8');
    fs.writeFileSync(path.join(buiten, 'extern.txt'), 'uit', 'utf8');

    const escapeDir = path.join(werkmap, 'escape');
    try {
      if (process.platform === 'win32') {
        fs.symlinkSync(buiten, escapeDir, 'junction');
      } else {
        fs.symlinkSync(buiten, escapeDir, 'dir');
      }
    } catch {}

    assert.equal(padBinnenWerkmap('normaal.txt', werkmap), true);
    assert.notEqual(echtPadBinnenWerkmap('normaal.txt', werkmap), null);

    assert.equal(padBinnenWerkmap('../normaal.txt', werkmap), false);
    assert.equal(echtPadBinnenWerkmap('server/../normaal.txt', werkmap), null);

    assert.equal(padBinnenWerkmap(path.join(werkmap, 'normaal.txt'), werkmap), false);

    assert.equal(padBinnenWerkmap('../werk-geheim/geheim.txt', werkmap), false);

    if (fs.existsSync(escapeDir)) {
      assert.equal(padBinnenWerkmap('escape/extern.txt', werkmap), false);
      assert.equal(echtPadBinnenWerkmap('escape/extern.txt', werkmap), null);
    }
  } finally {
    fs.rmSync(basis, { recursive: true, force: true });
  }
});

test('3. Uitdelen.verwerkVolgendeTaak gelijktijdig op hetzelfde SQLite databasebestand', async () => {
  const dbPath = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'lola-db-')), 'test.db');
  const werkmap = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-werk-'));

  execSync('git init -b main', { cwd: werkmap, stdio: 'pipe' });
  fs.mkdirSync(path.join(werkmap, 'server'), { recursive: true });
  fs.writeFileSync(path.join(werkmap, 'server', 'init.ts'), 'export const init = true;\n', 'utf8');
  execSync('git -c user.email=t@t -c user.name=t add -A && git -c user.email=t@t -c user.name=t commit -m init', {
    cwd: werkmap,
    stdio: 'pipe',
  });

  const db1 = new DatabaseSync(dbPath);
  db1.exec('PRAGMA journal_mode = WAL;');
  const taken1 = new Taken(db1);
  const t1 = taken1.maak('taak 1 gelijktijdig');
  const t2 = taken1.maak('taak 2 gelijktijdig');
  db1.close();

  const makeProg = (id: string): Programma => ({
    id,
    beschikbaar: async () => true,
    vraag: async (_t, o) => {
      fs.mkdirSync(path.join(o.map, 'server'), { recursive: true });
      fs.mkdirSync(path.join(o.map, 'tests'), { recursive: true });
      fs.writeFileSync(path.join(o.map, 'server', 'foo.ts'), 'export const x = 1;', 'utf8');
      fs.writeFileSync(path.join(o.map, 'tests', 'a.test.ts'), "import 'node:test';", 'utf8');
      return { soort: 'antwoord', tekst: 'klaar', duurMs: 1 };
    },
  });

  const dbA = new DatabaseSync(dbPath);
  dbA.exec('PRAGMA journal_mode = WAL;');
  const dbB = new DatabaseSync(dbPath);
  dbB.exec('PRAGMA journal_mode = WAL;');

  const uA = new Uitdelen({
    db: dbA,
    uitvoerder: 'kilo',
    nakijker: 'opencode',
    programma: makeProg('prog-a'),
    werkmap,
    voerTestenUit: async () => [{ testNaam: 't', geslaagd: true, overgeslagen: false, heeftAsserties: true }],
  });

  const uB = new Uitdelen({
    db: dbB,
    uitvoerder: 'opencode',
    nakijker: 'kilo',
    programma: makeProg('prog-b'),
    werkmap,
    voerTestenUit: async () => [{ testNaam: 't', geslaagd: true, overgeslagen: false, heeftAsserties: true }],
  });

  await Promise.all([
    uA.verwerkVolgendeTaak(),
    uB.verwerkVolgendeTaak(),
  ]);

  dbA.close();
  dbB.close();

  const dbCheck = new DatabaseSync(dbPath);
  const takenCheck = new Taken(dbCheck);
  const res1 = takenCheck.haal(t1.id);
  const res2 = takenCheck.haal(t2.id);
  dbCheck.close();

  assert.equal(res1?.stand, 'klaar');
  assert.equal(res2?.stand, 'klaar');

  fs.rmSync(path.dirname(dbPath), { recursive: true, force: true });
  fs.rmSync(werkmap, { recursive: true, force: true });
});

test('4. Uitdelen met programma dat eerst schrijft en dan fout gooit resulteert in mislukt, worktree weg, geen commit', async () => {
  const db = new DatabaseSync(':memory:');
  const werkmap = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-schrijft-fout-'));
  const taken = new Taken(db);
  const taak = taken.maak('schrijf en gooi fout');

  const programma: Programma = {
    id: 'schrijver-faalt',
    beschikbaar: async () => true,
    vraag: async (_t, o) => {
      fs.writeFileSync(path.join(o.map, 'server.ts'), 'fout', 'utf8');
      return { soort: 'fout', melding: 'crash na schrijven' };
    },
  };

  const uitdelen = new Uitdelen({
    db,
    uitvoerder: 'kilo',
    nakijker: 'opencode',
    programma,
    werkmap,
    voerTestenUit: async () => [],
  });

  const res = await uitdelen.verwerkVolgendeTaak();
  assert.equal(res.soort, 'program-fout');
  assert.equal(taken.haal(taak.id)?.stand, 'mislukt');
  assert.equal(fs.existsSync(path.join(werkmap, `.wt-${taak.id}`)), false);

  fs.rmSync(werkmap, { recursive: true, force: true });
});

test('5. draaiTestenInMap op groene test, falende test en lege map', async () => {
  const map = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-tap-'));
  try {
    const leeg = await draaiTestenInMap(map);
    assert.deepEqual(leeg, []);

    fs.mkdirSync(path.join(map, 'tests'), { recursive: true });
    fs.writeFileSync(
      path.join(map, 'tests', 'groen.test.ts'),
      "import test from 'node:test';\ntest('groene test', () => {});\n",
      'utf8'
    );
    const groen = await draaiTestenInMap(map);
    assert.ok(groen.some((t) => t.geslaagd && t.testNaam === 'groene test'));

    fs.writeFileSync(
      path.join(map, 'tests', 'faal.test.ts'),
      "syntax error",
      'utf8'
    );
    const faal = await draaiTestenInMap(map);
    assert.ok(faal.some((t) => !t.geslaagd && t.testNaam === 'testen'));
  } finally {
    fs.rmSync(map, { recursive: true, force: true });
  }
});

test('6. Echte git-acties: branch aanmaken, bestaande branch, commit met taak-id, worktree-opruiming', async () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-git-repo-'));
  try {
    execSync('git init -b main', { cwd: repo, stdio: 'pipe' });
    fs.mkdirSync(path.join(repo, 'server'), { recursive: true });
    fs.writeFileSync(path.join(repo, 'server', 'init.ts'), 'init\n', 'utf8');
    execSync('git -c user.email=t@t -c user.name=t add -A && git -c user.email=t@t -c user.name=t commit -m init', {
      cwd: repo,
      stdio: 'pipe',
    });

    const db = new DatabaseSync(':memory:');
    const taken = new Taken(db);
    const taak = taken.maak('git test opdracht');

    const branchName = `ai/kilo/${taak.id}`;
    execSync(`git branch ${branchName}`, { cwd: repo, stdio: 'pipe' });

    const programma: Programma = {
      id: 'kilo',
      beschikbaar: async () => true,
      vraag: async (_t, o) => {
        fs.mkdirSync(path.join(o.map, 'server'), { recursive: true });
        fs.mkdirSync(path.join(o.map, 'tests'), { recursive: true });
        fs.writeFileSync(path.join(o.map, 'server', 'foo.ts'), 'export const x = 1;', 'utf8');
        fs.writeFileSync(path.join(o.map, 'tests', 'een.test.ts'), "import 'node:test';", 'utf8');
        return { soort: 'antwoord', tekst: 'klaar', duurMs: 1 };
      },
    };

    const uitdelen = new Uitdelen({
      db,
      uitvoerder: 'kilo',
      nakijker: 'opencode',
      programma,
      werkmap: repo,
      voerTestenUit: async () => [{ testNaam: 'een', geslaagd: true, overgeslagen: false, heeftAsserties: true }],
    });

    const res = await uitdelen.verwerkVolgendeTaak();
    assert.equal(res.soort, 'geslaagd');
    assert.equal(taken.haal(taak.id)?.stand, 'klaar');
    assert.equal(fs.existsSync(path.join(repo, `.wt-${taak.id}`)), false);

    const log = execSync(`git log ${branchName} --oneline`, { cwd: repo, encoding: 'utf8' });
    assert.ok(log.includes(taak.id));
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
});
