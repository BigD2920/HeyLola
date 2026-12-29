import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { Taken } from '../server/taken.ts';
import { Uitdelen, type GitBewerkingen } from '../server/uitdelen.ts';
import type { Programma } from '../server/programma.ts';
import type { TestResultaat } from '../server/nakijken.ts';
import { geslaagdProgramma, foutProgramma, traagProgramma } from './uitdelen-nep.mjs';

const alsProgramma = (p: unknown) => p as Programma;

function sleutel(...delen: string[]): string {
  return delen.join('');
}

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
      fs.rmSync(pad, { recursive: true, force: true });
    },
    commitInWorktree: async (pad: string, bericht: string) => {
      calls.push(`commit:${pad}:${bericht.slice(0, 40)}`);
    },
  };
}

function nieuwDb() {
  return new DatabaseSync(':memory:');
}

function maakTaak(db: DatabaseSync, opdracht: string) {
  return new Taken(db).maak(opdracht);
}

function schrijfInWerkmap(werkmap: string, taakId: string, bestanden: Record<string, string>) {
  const werkmapTaak = path.join(werkmap, `.wt-${taakId}`);
  for (const [pad, inhoud] of Object.entries(bestanden)) {
    const fullPath = path.join(werkmapTaak, pad);
    fs.mkdirSync(path.dirname(fullPath), { recursive: true });
    fs.writeFileSync(fullPath, inhoud, 'utf8');
  }
}

function nieuwUitdelen(
  db: DatabaseSync,
  werkmap: string,
  programma: Programma,
  extra: { voerTestenUit?: (map: string) => Promise<TestResultaat[]>; tijdslimietMs?: number } = {},
) {
  const git: GitBewerkingen & { calls: string[] } = fakeGit();
  const standaardTesten = async (): Promise<TestResultaat[]> => [
    { testNaam: 'ok', geslaagd: true, overgeslagen: false, heeftAsserties: true },
  ];
  return {
    git,
    uitdelen: new Uitdelen({
      db,
      uitvoerder: 'kilo',
      nakijker: 'opencode',
      programma,
      git,
      werkmap,
      tijdslimietMs: extra.tijdslimietMs,
      voerTestenUit: extra.voerTestenUit ?? standaardTesten,
    }),
  };
}

function nieuwEchteRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-echt-'));
  execSync('git init -b main', { cwd: dir, stdio: 'pipe' });
  fs.writeFileSync(path.join(dir, 'README.md'), 'x\n', 'utf8');
  execSync('git -c user.email=t@t -c user.name=t add -A && git -c user.email=t@t -c user.name=t commit -m init', {
    cwd: dir,
    stdio: 'pipe',
  });
  return dir;
}

// Een nagemaakt programma dat pas tijdens de vraag bestanden in de worktree schrijft.
function schrijfBijVraag(bestanden: Record<string, string>) {
  return alsProgramma({
    id: 'nep-schrijft',
    beschikbaar: async () => true,
    vraag: async (_tekst: string, o: { map: string }) => {
      for (const [pad, inhoud] of Object.entries(bestanden)) {
        const full = path.join(o.map, pad);
        fs.mkdirSync(path.dirname(full), { recursive: true });
        fs.writeFileSync(full, inhoud, 'utf8');
      }
      return { soort: 'antwoord', tekst: 'klaar' };
    },
  });
}

test('geslaagde taak: programma antwoordt, nakijk slaagt, commit, taak klaar, geen push, worktree opgeruimd', async () => {
  const db = nieuwDb();
  const werkmap = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-uitdelen-'));
  const { git, uitdelen } = nieuwUitdelen(db, werkmap, alsProgramma(geslaagdProgramma()));

  const taak = maakTaak(db, 'maak een leesbare functie');
  schrijfInWerkmap(werkmap, taak.id, { 'server/foo.ts': 'export function hallo() { return "hallo"; }' });

  const result = await uitdelen.verwerkVolgendeTaak();

  assert.equal(result.soort, 'geslaagd');
  assert.equal(result.taakId, taak.id);
  assert.equal(result.bewijs, 'tests groen en automatisch nagekeken');
  assert.ok(git.calls.some((c) => c.startsWith(`branch:ai/kilo/${taak.id}`)));
  assert.ok(git.calls.some((c) => c.startsWith('commit:')));
  assert.ok(git.calls.some((c) => c.startsWith(`verwijder:`)));
  assert.ok(!git.calls.some((c) => c.startsWith('push:')));
  assert.equal(db.prepare("SELECT stand, nakijker, bewijs FROM taken WHERE id = ?").get(taak.id)?.stand, 'klaar');
  assert.equal(db.prepare("SELECT nakijker FROM taken WHERE id = ?").get(taak.id)?.nakijker, 'opencode');
  assert.ok(!fs.existsSync(path.join(werkmap, `.wt-${taak.id}`)));
  fs.rmSync(werkmap, { recursive: true, force: true });
});

test('teruggestuurd met genummerde lijst bij afwijzing, slaagt op derde poging', async () => {
  const db = nieuwDb();
  const werkmap = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-uitdelen-'));
  const vraagTeksten: string[] = [];
  let testenIndex = 0;
  const testenRondes: TestResultaat[][] = [
    [
      { testNaam: 'x', geslaagd: false, overgeslagen: false, heeftAsserties: true },
      { testNaam: 'y', geslaagd: false, overgeslagen: false, heeftAsserties: true },
    ],
    [
      { testNaam: 'x', geslaagd: false, overgeslagen: false, heeftAsserties: true },
      { testNaam: 'y', geslaagd: false, overgeslagen: false, heeftAsserties: true },
    ],
    [{ testNaam: 'x', geslaagd: true, overgeslagen: false, heeftAsserties: true }],
  ];
  const programma = alsProgramma({
    id: 'nep',
    beschikbaar: async () => true,
    vraag: async (tekst: string) => {
      vraagTeksten.push(tekst);
      return { soort: 'antwoord', tekst: 'antwoord' };
    },
  });
  const { git, uitdelen } = nieuwUitdelen(db, werkmap, programma, {
    voerTestenUit: async () => testenRondes[testenIndex++] ?? [],
  });

  const taak = maakTaak(db, 'maak tests');
  schrijfInWerkmap(werkmap, taak.id, { 'server/foo.ts': 'export function x() {}' });

  const result = await uitdelen.verwerkVolgendeTaak();

  assert.equal(result.soort, 'geslaagd');
  assert.equal(vraagTeksten.length, 3);
  assert.ok(vraagTeksten[1].includes('\n1.') && vraagTeksten[1].includes('\n2.'), 'tweede poging krijgt genummerde lijst');
  assert.ok(vraagTeksten[2].includes('\n1.') && vraagTeksten[2].includes('\n2.'), 'derde poging krijgt genummerde lijst');
  assert.ok(!git.calls.some((c) => c.startsWith('push:')));
  assert.equal(db.prepare("SELECT stand FROM taken WHERE id = ?").get(taak.id)?.stand, 'klaar');
  fs.rmSync(werkmap, { recursive: true, force: true });
});

test('nakijk afgewezen: geheim in bestand, max 2 herkansingen, daarna naar andere AI', async () => {
  const db = nieuwDb();
  const werkmap = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-uitdelen-'));
  const { git, uitdelen } = nieuwUitdelen(db, werkmap, alsProgramma(geslaagdProgramma()));

  const taak = maakTaak(db, 'schrijf een functie met een api key');
  schrijfInWerkmap(werkmap, taak.id, {
    'server/foo.ts': 'const key = "' + sleutel('AIza', 'Sy', 'ABCDEF', 'GHIJKLM', 'NOPQRST', 'UVWXYZ', '1234', '567') + '";',
  });

  const result = await uitdelen.verwerkVolgendeTaak();

  assert.equal(result.soort, 'naar-andere-ai');
  assert.equal(result.taakId, taak.id);
  assert.ok(result.reden.includes('geheim'));
  const rij = db.prepare("SELECT stand, uitvoerder, herkansingen FROM taken WHERE id = ?").get(taak.id) as {
    stand: string;
    uitvoerder: string | null;
    herkansingen: number;
  } | undefined;
  assert.ok(rij);
  assert.equal(rij!.stand, 'klaargezet');
  assert.equal(rij!.uitvoerder, null);
  assert.equal(rij!.herkansingen, 1);
  assert.ok(!git.calls.some((c) => c.startsWith('push:')));
  assert.ok(!fs.existsSync(path.join(werkmap, `.wt-${taak.id}`)));
  fs.rmSync(werkmap, { recursive: true, force: true });
});

test('programma fout: program-fout, stand mislukt, worktree opgeruimd, geen push', async () => {
  const db = nieuwDb();
  const werkmap = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-uitdelen-'));
  const { git, uitdelen } = nieuwUitdelen(db, werkmap, alsProgramma(foutProgramma()));

  const taak = maakTaak(db, 'doe iets mislukt');
  schrijfInWerkmap(werkmap, taak.id, { 'server/foo.ts': 'export function x() {}' });

  const result = await uitdelen.verwerkVolgendeTaak();

  assert.equal(result.soort, 'program-fout');
  assert.equal(result.taakId, taak.id);
  assert.equal(db.prepare("SELECT stand FROM taken WHERE id = ?").get(taak.id)?.stand, 'mislukt');
  assert.ok(!git.calls.some((c) => c.startsWith('push:')));
  assert.ok(!fs.existsSync(path.join(werkmap, `.wt-${taak.id}`)));
  fs.rmSync(werkmap, { recursive: true, force: true });
});

test('programma dat hangt (te-traag): program-fout, stand mislukt', async () => {
  const db = nieuwDb();
  const werkmap = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-uitdelen-'));
  const { git, uitdelen } = nieuwUitdelen(db, werkmap, alsProgramma(traagProgramma('nep', 50)));

  const taak = maakTaak(db, 'hangt');
  schrijfInWerkmap(werkmap, taak.id, { 'server/foo.ts': 'export function x() {}' });

  const result = await uitdelen.verwerkVolgendeTaak();

  assert.equal(result.soort, 'program-fout');
  assert.equal(db.prepare("SELECT stand FROM taken WHERE id = ?").get(taak.id)?.stand, 'mislukt');
  assert.ok(!fs.existsSync(path.join(werkmap, `.wt-${taak.id}`)));
  fs.rmSync(werkmap, { recursive: true, force: true });
});

test('gestopt: stop() voor eerste taak geeft gestopt en geen git-aanroepen', async () => {
  const db = nieuwDb();
  const werkmap = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-uitdelen-'));
  const { git, uitdelen } = nieuwUitdelen(db, werkmap, alsProgramma(geslaagdProgramma()));

  maakTaak(db, 'nooit uitgevoerd');
  await uitdelen.stop();

  const result = await uitdelen.verwerkVolgendeTaak();

  assert.equal(result.soort, 'gestopt');
  assert.equal(result.taakId, null);
  assert.equal(git.calls.length, 0);
  fs.rmSync(werkmap, { recursive: true, force: true });
});

test('gestopt tijdens verwerking: stop() halverwege geeft gestopt en werktree wordt opgeruimd', async () => {
  const db = nieuwDb();
  const werkmap = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-uitdelen-'));
  const { git, uitdelen } = nieuwUitdelen(db, werkmap, alsProgramma(traagProgramma('nep', 50)));

  const taak = maakTaak(db, 'wordt gestopt');
  schrijfInWerkmap(werkmap, taak.id, { 'server/foo.ts': 'export function x() {}' });

  const belofte = uitdelen.verwerkVolgendeTaak();
  await uitdelen.stop();

  const result = await belofte;
  assert.equal(result.soort, 'gestopt');
  assert.equal(result.taakId, taak.id);
  assert.ok(git.calls.some((c) => c.startsWith(`verwijder:`)));
  fs.rmSync(werkmap, { recursive: true, force: true });
});

test('geen taken beschikbaar: verwerkVolgendeTaak geeft gestopt', async () => {
  const db = nieuwDb();
  const werkmap = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-uitdelen-'));
  const { git, uitdelen } = nieuwUitdelen(db, werkmap, alsProgramma(geslaagdProgramma()));

  const result = await uitdelen.verwerkVolgendeTaak();

  assert.equal(result.soort, 'gestopt');
  assert.equal(result.taakId, null);
  assert.equal(git.calls.length, 0);
  fs.rmSync(werkmap, { recursive: true, force: true });
});

test('echte tijdelijke git-repo: verboden bestand buiten de toegelaten mappen wordt afgewezen', async () => {
  const repo = nieuwEchteRepo();
  const db = nieuwDb();
  const uitdelen = new Uitdelen({
    db,
    uitvoerder: 'kilo',
    nakijker: 'opencode',
    programma: schrijfBijVraag({ 'config/geheim.json': '{"x":1}' }),
    werkmap: repo,
    voerTestenUit: async () => [],
  });
  const taak = maakTaak(db, 'verboden bestand');

  const result = await uitdelen.verwerkVolgendeTaak();

  assert.equal(result.soort, 'naar-andere-ai', JSON.stringify(result));
  assert.equal(db.prepare("SELECT stand FROM taken WHERE id = ?").get(taak.id)?.stand, 'klaargezet');
  fs.rmSync(repo, { recursive: true, force: true });
});

test('echte tijdelijke git-repo: lege tests bij gewijzigde code wordt afgewezen', async () => {
  const repo = nieuwEchteRepo();
  const db = nieuwDb();
  const uitdelen = new Uitdelen({
    db,
    uitvoerder: 'kilo',
    nakijker: 'opencode',
    programma: schrijfBijVraag({ 'server/foo.ts': 'export function x() {}' }),
    werkmap: repo,
    voerTestenUit: async () => [],
  });
  const taak = maakTaak(db, 'code zonder tests');

  const result = await uitdelen.verwerkVolgendeTaak();

  assert.equal(result.soort, 'naar-andere-ai', JSON.stringify(result));
  assert.ok(result.reden.includes('Geen tests'));
  fs.rmSync(repo, { recursive: true, force: true });
});

test('echte tijdelijke git-repo: programma dat liegt (antwoord maar geheim in bestand) wordt afgewezen', async () => {
  const repo = nieuwEchteRepo();
  const db = nieuwDb();
  const uitdelen = new Uitdelen({
    db,
    uitvoerder: 'kilo',
    nakijker: 'opencode',
    programma: schrijfBijVraag({ 'server/foo.ts': 'const key = "' + sleutel('sk', '-', '1234567890abcdef') + '";' }),
    werkmap: repo,
    voerTestenUit: async () => [{ testNaam: 'x', geslaagd: true, overgeslagen: false, heeftAsserties: true }],
  });
  const taak = maakTaak(db, 'programma liegt');

  const result = await uitdelen.verwerkVolgendeTaak();

  assert.equal(result.soort, 'naar-andere-ai', JSON.stringify(result));
  assert.ok(result.reden.includes('geheim'));
  fs.rmSync(repo, { recursive: true, force: true });
});

test('20 taken achtereen: geen taak dubbel, geen taak kwijt, alle worktrees opgeruimd', async () => {
  const db = nieuwDb();
  const werkmap = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-uitdelen-'));
  const { git, uitdelen } = nieuwUitdelen(db, werkmap, alsProgramma(geslaagdProgramma()));

  const taakIds: string[] = [];
  for (let i = 0; i < 20; i++) {
    const taak = maakTaak(db, `taak ${i}`);
    taakIds.push(taak.id);
    schrijfInWerkmap(werkmap, taak.id, { 'server/foo.ts': 'export function x() {}' });
  }
  const resultaten = [];
  for (const taakId of taakIds) {
    const r = await uitdelen.verwerkVolgendeTaak();
    resultaten.push(r);
  }
  assert.equal(resultaten.filter((r) => r.soort === 'geslaagd').length, 20);
  const standen = db.prepare('SELECT stand FROM taken').all() as Array<{ stand: string }>;
  assert.equal(standen.filter((s) => s.stand === 'klaar').length, 20);
  assert.ok(!git.calls.some((c) => c.startsWith('push:')));
  for (const taakId of taakIds) {
    assert.ok(!fs.existsSync(path.join(werkmap, `.wt-${taakId}`)));
  }
  fs.rmSync(werkmap, { recursive: true, force: true });
});

test('stress: 20 taken en 3 programma\'s (hangt, liegt, eerlijk): niets dubbel, niets kwijt, niets klaar zonder nakijken', async () => {
  const db = nieuwDb();
  const werkmap = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-stress-'));
  const passing = async (): Promise<TestResultaat[]> => [
    { testNaam: 'ok', geslaagd: true, overgeslagen: false, heeftAsserties: true },
  ];
  const opties = { db, uitvoerder: 'kilo', nakijker: 'opencode', werkmap, voerTestenUit: passing };
  const hangt = new Uitdelen({ ...opties, programma: alsProgramma(traagProgramma('nep-hangt', 1)), git: fakeGit() });
  const liegt = new Uitdelen({
    ...opties,
    programma: schrijfBijVraag({ 'server/foo.ts': 'const key = "' + sleutel('sk', '-', '1234567890abcdef') + '";' }),
    git: fakeGit(),
  });
  const eerlijk = new Uitdelen({
    ...opties,
    programma: schrijfBijVraag({ 'server/foo.ts': 'export function x() {}' }),
    git: fakeGit(),
  });
  const programma8 = [hangt, liegt, eerlijk];
  const taken = new Taken(db);
  for (let i = 0; i < 20; i++) maakTaak(db, `stress ${i}`);

  let iteraties = 0;
  while (taken.lijst({ stand: 'klaargezet' }).length > 0 && iteraties < 300) {
    await programma8[iteraties % 3].verwerkVolgendeTaak();
    iteraties++;
  }

  const alle = taken.lijst();
  assert.equal(alle.length, 20, 'geen taak kwijt');
  assert.equal(new Set(alle.map((t) => t.id)).size, 20, 'geen taak dubbel');
  for (const t of alle) {
    if (t.stand === 'klaar') {
      assert.ok(t.nakijker && t.nakijker !== t.uitvoerder, 'klaar heeft een andere nakijker');
      assert.ok(t.bewijs, 'klaar heeft bewijs');
    }
  }
  const klaar = alle.filter((t) => t.stand === 'klaar');
  assert.ok(klaar.length > 0, 'minstens de eerlijke taken zijn klaar');
  for (const t of klaar) {
    const nakijkRegel = db
      .prepare("SELECT COUNT(*) AS n FROM taken_logboek WHERE taak_id = ? AND naar = 'nakijken'")
      .get(t.id) as { n: number };
    assert.ok(nakijkRegel.n >= 1, 'klaar is altijd nagekeken');
  }
  fs.rmSync(werkmap, { recursive: true, force: true });
});

test('geen push naar main: uitdelen pusht nooit', async () => {
  const db = nieuwDb();
  const werkmap = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-uitdelen-'));
  const { git, uitdelen } = nieuwUitdelen(db, werkmap, alsProgramma(geslaagdProgramma()));

  const taak = maakTaak(db, 'geen push');
  schrijfInWerkmap(werkmap, taak.id, { 'server/foo.ts': 'export function x() {}' });

  await uitdelen.verwerkVolgendeTaak();
  assert.ok(!git.calls.some((c) => c.startsWith('push:')));
  fs.rmSync(werkmap, { recursive: true, force: true });
});
