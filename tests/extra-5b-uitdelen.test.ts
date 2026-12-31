import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { Uitdelen, type GitBewerkingen, type Uitkomst } from '../server/uitdelen.ts';
import { Taken } from '../server/taken.ts';
import { nakijk, type TestResultaat } from '../server/nakijken.ts';
import { echtPadBinnenWerkmap, padBinnenWerkmap } from '../server/toestemming.ts';
import type { Programma } from '../server/programma.ts';
import { geslaagdProgramma, foutProgramma, gestoptProgramma, traagProgramma } from './uitdelen-nep.mjs';

const alsProgramma = (p: unknown) => p as Programma;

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

function schrijftBestanden(bestanden: Record<string, string>): Programma {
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

function fakeGitMetTracking(): GitBewerkingen & { 
  calls: string[]; 
  maakBranchCalls: Map<string, number>;
  maakWorktreeCalls: Map<string, number>;
} {
  const calls: string[] = [];
  const maakBranchCalls = new Map<string, number>();
  const maakWorktreeCalls = new Map<string, number>();
  return {
    calls,
    maakBranchCalls,
    maakWorktreeCalls,
    maakBranch: async (branch: string) => {
      calls.push(`branch:${branch}`);
      const n = maakBranchCalls.get(branch) ?? 0;
      maakBranchCalls.set(branch, n + 1);
    },
    maakWorktree: async (pad: string, branch: string) => {
      calls.push(`worktree:${pad}:${branch}`);
      const n = maakWorktreeCalls.get(pad) ?? 0;
      maakWorktreeCalls.set(pad, n + 1);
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

function commitAanroepen(git: { calls: string[] }) {
  return git.calls.filter((c) => c.startsWith('commit:'));
}

function nieuwUitdelen(
  db: DatabaseSync,
  werkmap: string,
  programma: Programma,
  extra: { voerTestenUit?: (map: string) => Promise<TestResultaat[]>; tijdslimietMs?: number; git?: ReturnType<typeof fakeGit> } = {},
) {
  const git = extra.git ?? fakeGit();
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
      voerTestenUit: extra.voerTestenUit ?? (async () => [
        { testNaam: 'ok', geslaagd: true, overgeslagen: false, heeftAsserties: true },
      ]),
    }),
  };
}

test('nakijk met een leeg pad wordt afgewezen', () => {
  const result = nakijk([{ pad: '', inhoud: 'x' }]);
  assert.equal(result.toegestaan, false);
  assert.ok(result.problemen.some((p) => p.includes('Niet-toegelaten bestand')));
});

test('nakijk met .. in het pad wordt afgewezen', () => {
  const result = nakijk([{ pad: 'server/../tests/foo.test.ts', inhoud: 'x' }]);
  assert.equal(result.toegestaan, false);
  assert.ok(result.problemen.some((p) => p.includes('buiten werkmap')));
});

test('nakijk met backslashes en .. in het pad wordt afgewezen', () => {
  const result = nakijk([{ pad: 'server\\..\\tests\\foo.test.ts', inhoud: 'x' }]);
  assert.equal(result.toegestaan, false);
  assert.ok(result.problemen.some((p) => p.includes('buiten werkmap')));
});

test('nakijk meldt zowel een test zonder asserties als een overgeslagen test', () => {
  const result = nakijk([], {
    testen: [
      { testNaam: 'geen asserties', geslaagd: true, overgeslagen: false, heeftAsserties: false },
      { testNaam: 'overslaat', geslaagd: true, overgeslagen: true, heeftAsserties: true },
    ],
  });
  assert.equal(result.toegestaan, false);
  assert.equal(result.problemen.length, 2);
  assert.ok(result.problemen.some((p) => p.includes('zonder asserties')));
  assert.ok(result.problemen.some((p) => p.includes('Overgeslagen test')));
});

test('echtPadBinnenWerkmap weigert .. en buiten, accepteert gewoon bestand', () => {
  const basis = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-toestemming-'));
  try {
    const werkmap = path.join(basis, 'werk');
    fs.mkdirSync(path.join(werkmap, 'server'), { recursive: true });
    fs.writeFileSync(path.join(werkmap, 'server', 'ok.ts'), 'export const x = 1;', 'utf8');
    assert.equal(echtPadBinnenWerkmap('../buiten/x.ts', werkmap), null);
    assert.equal(echtPadBinnenWerkmap('server/../server/ok.ts', werkmap), null);
    assert.equal(padBinnenWerkmap('server/ok.ts', werkmap), true);
    const echt = echtPadBinnenWerkmap('server/ok.ts', werkmap);
    assert.equal(echt, fs.realpathSync(path.join(werkmap, 'server', 'ok.ts')));
  } finally {
    fs.rmSync(basis, { recursive: true, force: true });
  }
});

test('Uitdelen stopt tijdens de tweede poging en ruimt de worktree op', async () => {
  const db = nieuwDb();
  const werkmap = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-uitdelen-stop-'));
  try {
    let aanroepen = 0;
    let uitdelen!: Uitdelen;
    const programma = alsProgramma({
      id: 'nep-stop-tweede',
      beschikbaar: async () => true,
      vraag: async () => {
        aanroepen++;
        if (aanroepen === 2) await uitdelen.stop();
        return { soort: 'antwoord', tekst: 'antwoord' };
      },
    });
    const gebouwd = nieuwUitdelen(db, werkmap, programma, {
      voerTestenUit: async () => [
        { testNaam: 'x', geslaagd: false, overgeslagen: false, heeftAsserties: true },
      ],
    });
    uitdelen = gebouwd.uitdelen;

    const taak = maakTaak(db, 'stop tijdens tweede poging');
    schrijfInWerkmap(werkmap, taak.id, { 'server/foo.ts': 'export function x() {}' });

    const result = await uitdelen.verwerkVolgendeTaak();
    assert.equal(aanroepen, 2);
    assert.equal(result.soort, 'gestopt');
    assert.equal(result.taakId, taak.id);
    assert.ok(!fs.existsSync(path.join(werkmap, `.wt-${taak.id}`)));
    assert.equal(new Taken(db).haal(taak.id)?.stand, 'gestopt');
    assert.equal(commitAanroepen(gebouwd.git).length, 0, 'geen commit bij gestopt');
  } finally {
    fs.rmSync(werkmap, { recursive: true, force: true });
  }
});

test('Uitdelen met een voerTestenUit die een fout gooit eindigt op program-fout', async () => {
  const db = nieuwDb();
  const werkmap = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-uitdelen-testfout-'));
  try {
    const { git, uitdelen } = nieuwUitdelen(db, werkmap, alsProgramma(geslaagdProgramma()), {
      voerTestenUit: async () => {
        throw new Error('test fout');
      },
    });
    const taak = maakTaak(db, 'voerTestenUit gooit fout');
    schrijfInWerkmap(werkmap, taak.id, { 'server/foo.ts': 'export function x() {}' });

    const result = await uitdelen.verwerkVolgendeTaak();
    assert.equal(result.soort, 'program-fout');
    assert.equal(result.taakId, taak.id);
    assert.ok(result.melding.includes('test fout'));
    assert.equal(new Taken(db).haal(taak.id)?.stand, 'mislukt');
    assert.ok(!fs.existsSync(path.join(werkmap, `.wt-${taak.id}`)));
    assert.equal(commitAanroepen(git).length, 0);
  } finally {
    fs.rmSync(werkmap, { recursive: true, force: true });
  }
});

test('Uitdelen met een falende git-bewerking eindigt op program-fout', async () => {
  const db = nieuwDb();
  const werkmap = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-uitdelen-gitfout-'));
  try {
    const { git, uitdelen } = nieuwUitdelen(db, werkmap, alsProgramma(geslaagdProgramma()));
    git.maakBranch = async () => {
      throw new Error('git faalt');
    };
    const taak = maakTaak(db, 'git faalt');
    schrijfInWerkmap(werkmap, taak.id, { 'server/foo.ts': 'export function x() {}' });

    const result = await uitdelen.verwerkVolgendeTaak();
    assert.equal(result.soort, 'program-fout');
    assert.equal(result.taakId, taak.id);
    assert.ok(result.melding.includes('git faalt'));
    assert.equal(new Taken(db).haal(taak.id)?.stand, 'mislukt');
    assert.equal(commitAanroepen(git).length, 0);
  } finally {
    fs.rmSync(werkmap, { recursive: true, force: true });
  }
});

test('Uitdelen met een programma dat te-traag antwoordt wordt program-fout', async () => {
  const db = nieuwDb();
  const werkmap = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-uitdelen-traag-'));
  try {
    const { git, uitdelen } = nieuwUitdelen(db, werkmap, alsProgramma(traagProgramma('nep', 50)));
    const taak = maakTaak(db, 'te traag');
    schrijfInWerkmap(werkmap, taak.id, { 'server/foo.ts': 'export function x() {}' });

    const result = await uitdelen.verwerkVolgendeTaak();
    assert.equal(result.soort, 'program-fout');
    assert.equal(result.melding, 'programma stopte zonder antwoord');
    assert.equal(new Taken(db).haal(taak.id)?.stand, 'mislukt');
    assert.ok(!fs.existsSync(path.join(werkmap, `.wt-${taak.id}`)));
    assert.equal(commitAanroepen(git).length, 0);
  } finally {
    fs.rmSync(werkmap, { recursive: true, force: true });
  }
});

test('Uitdelen met een programma dat gestopt teruggeeft zet de taak op gestopt', async () => {
  const db = nieuwDb();
  const werkmap = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-uitdelen-gestopt-'));
  try {
    const { git, uitdelen } = nieuwUitdelen(db, werkmap, alsProgramma(gestoptProgramma()));
    const taak = maakTaak(db, 'programma gestopt');
    schrijfInWerkmap(werkmap, taak.id, { 'server/foo.ts': 'export function x() {}' });

    const result = await uitdelen.verwerkVolgendeTaak();
    assert.equal(result.soort, 'gestopt');
    assert.equal(result.taakId, taak.id);
    assert.equal(new Taken(db).haal(taak.id)?.stand, 'gestopt');
    assert.ok(!fs.existsSync(path.join(werkmap, `.wt-${taak.id}`)));
    assert.equal(commitAanroepen(git).length, 0);
  } finally {
    fs.rmSync(werkmap, { recursive: true, force: true });
  }
});

test('werk tree is na elke uitkomst weg (geslaagd, fout, gestopt)', async () => {
  const db = nieuwDb();
  const gevallen: Array<{ naam: string; programma: Programma; verwacht: string; commits: number }> = [
    { naam: 'geslaagd', programma: alsProgramma(geslaagdProgramma()), verwacht: 'geslaagd', commits: 1 },
    { naam: 'fout', programma: alsProgramma(foutProgramma()), verwacht: 'program-fout', commits: 0 },
    { naam: 'gestopt', programma: alsProgramma(gestoptProgramma()), verwacht: 'gestopt', commits: 0 },
  ];
  for (const geval of gevallen) {
    const werkmap = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-uitdelen-opruim-'));
    const { git, uitdelen } = nieuwUitdelen(db, werkmap, geval.programma);
    const taak = maakTaak(db, `opruimen ${geval.naam}`);
    schrijfInWerkmap(werkmap, taak.id, { 'server/foo.ts': 'export function x() {}' });

    const result = await uitdelen.verwerkVolgendeTaak();
    assert.equal(result.soort, geval.verwacht, geval.naam);
    assert.ok(!fs.existsSync(path.join(werkmap, `.wt-${taak.id}`)), `worktree weg na ${geval.naam}`);
    assert.equal(commitAanroepen(git).length, geval.commits, `commit-aantal na ${geval.naam}`);
    fs.rmSync(werkmap, { recursive: true, force: true });
  }
});

test('echt git-repo: verboden bestand buiten toegelaten mappen wordt afgewezen met specifieke reden', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-echt-'));
  try {
    execSync('git init -b main', { cwd: dir, stdio: 'pipe' });
    fs.writeFileSync(path.join(dir, 'README.md'), 'x\n', 'utf8');
    execSync('git -c user.email=t@t -c user.name=t add -A && git -c user.email=t@t -c user.name=t commit -m init', {
      cwd: dir,
      stdio: 'pipe',
    });
    const repo = dir;
    const db = nieuwDb();
    const uitdelen = new Uitdelen({
      db,
      uitvoerder: 'kilo',
      nakijker: 'opencode',
      programma: schrijftBestanden({ 'config/geheim.json': '{"x":1}' }),
      werkmap: repo,
      voerTestenUit: async () => [
        { testNaam: 'ok', geslaagd: true, overgeslagen: false, heeftAsserties: true },
      ],
    });
    const taak = maakTaak(db, 'verboden bestand');

    const result = await uitdelen.verwerkVolgendeTaak();

    assert.equal(result.soort, 'naar-andere-ai', JSON.stringify(result));
    assert.equal(db.prepare("SELECT stand FROM taken WHERE id = ?").get(taak.id)?.stand, 'klaargezet');
    assert.ok(result.reden.includes('Niet-toegelaten bestand'), 'reden moet verboden bestand noemen: ' + result.reden);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('echt git-repo: lege tests bij gewijzigde code wordt afgewezen', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-echt-'));
  try {
    execSync('git init -b main', { cwd: dir, stdio: 'pipe' });
    fs.writeFileSync(path.join(dir, 'README.md'), 'x\n', 'utf8');
    execSync('git -c user.email=t@t -c user.name=t add -A && git -c user.email=t@t -c user.name=t commit -m init', {
      cwd: dir,
      stdio: 'pipe',
    });
    const repo = dir;
    const db = nieuwDb();
    const uitdelen = new Uitdelen({
      db,
      uitvoerder: 'kilo',
      nakijker: 'opencode',
      programma: schrijftBestanden({ 'server/foo.ts': 'export function x() {}' }),
      werkmap: repo,
      voerTestenUit: async () => [],
    });
    const taak = maakTaak(db, 'code zonder tests');

    const result = await uitdelen.verwerkVolgendeTaak();

    assert.equal(result.soort, 'naar-andere-ai', JSON.stringify(result));
    assert.ok(result.reden.includes('Geen tests'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('padBinnenWerkmap wijst absolute paden en schijfplaatsen af', () => {
  const basis = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-pad-'));
  try {
    assert.equal(padBinnenWerkmap('/etc/passwd', basis), false);
    assert.equal(padBinnenWerkmap('C:\\Windows\\system32', basis), false);
    assert.equal(padBinnenWerkmap('../buiten/x.txt', basis), false);
    assert.equal(padBinnenWerkmap('server/ok.ts', basis), true);
  } finally {
    fs.rmSync(basis, { recursive: true, force: true });
  }
});

test('twee Uitdelen-instanties die tegelijk starten claimen dezelfde taak maar één keer', async () => {
  const db = nieuwDb();
  const werkmap = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-uitdelen-race-'));
  try {
    const gitA = fakeGitMetTracking();
    const gitB = fakeGitMetTracking();
    const a = nieuwUitdelen(db, werkmap, alsProgramma(geslaagdProgramma('nep-a')), { git: gitA });
    const b = nieuwUitdelen(db, werkmap, alsProgramma(geslaagdProgramma('nep-b')), { git: gitB });
    const taak = maakTaak(db, 'een open taak');
    schrijfInWerkmap(werkmap, taak.id, { 'server/foo.ts': 'export function x() {}' });

    const resultaten = await Promise.all([
      a.uitdelen.verwerkVolgendeTaak(),
      b.uitdelen.verwerkVolgendeTaak(),
    ]);

    const claimers = resultaten.filter((r): r is Extract<Uitkomst, { taakId: string }> => r.taakId === taak.id);
    const nonClaimers = resultaten.filter((r): r is Extract<Uitkomst, { taakId: null }> => r.taakId === null);

    assert.equal(claimers.length, 1, 'precies één instantie krijgt de taak');
    assert.equal(nonClaimers.length, 1, 'de andere instantie krijgt geen taak');
    const alle = new Taken(db).lijst();
    assert.equal(alle.length, 1, 'geen dubbele taak aangemaakt');
    assert.equal(alle[0].stand, 'klaar');
    assert.ok(!fs.existsSync(path.join(werkmap, `.wt-${taak.id}`)));
    const commits = commitAanroepen(a.git).length + commitAanroepen(b.git).length;
    assert.equal(commits, 1, 'precies één commit');
    const werkmapTaak = path.join(werkmap, `.wt-${taak.id}`);
    const werkTrees = (gitA.maakWorktreeCalls.get(werkmapTaak) ?? 0) + (gitB.maakWorktreeCalls.get(werkmapTaak) ?? 0);
    assert.equal(werkTrees, 1, 'maakWorktree precies één keer voor deze worktree');
    const branches = (gitA.maakBranchCalls.get(`ai/kilo/${taak.id}`) ?? 0) + (gitB.maakBranchCalls.get(`ai/kilo/${taak.id}`) ?? 0);
    assert.equal(branches, 1, 'maakBranch precies één keer voor deze branch');
  } finally {
    fs.rmSync(werkmap, { recursive: true, force: true });
  }
});

test('herstart: taak op bezig wordt door herstelNaStart naar mislukt, en via herkansing opnieuw uitgevoerd', async () => {
  const db = nieuwDb();
  const werkmap = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-uitdelen-herstart-'));
  try {
    const taak = maakTaak(db, 'taak voor herstart');
    new Taken(db).zet(taak.id, 'bezig', { uitvoerder: 'eerste' });

    // Herstart tijdens bezig: herstelNaStart zet de bezige taak naar mislukt.
    const hersteld = new Taken(db).herstelNaStart();
    assert.equal(hersteld.length, 1, 'één bezige taak hersteld');
    assert.equal(hersteld[0].id, taak.id);
    assert.equal(hersteld[0].stand, 'mislukt');
    assert.equal(new Taken(db).haal(taak.id)?.stand, 'mislukt');

    // Herkansing: mislukt -> klaargezet, daarna opnieuw verwerkt.
    new Taken(db).zet(taak.id, 'klaargezet');
    const { git, uitdelen } = nieuwUitdelen(db, werkmap, alsProgramma(geslaagdProgramma()));
    const result = await uitdelen.verwerkVolgendeTaak();

    assert.equal(result.soort, 'geslaagd', JSON.stringify(result));
    assert.equal(result.taakId, taak.id);
    assert.equal(new Taken(db).haal(taak.id)?.stand, 'klaar');
    assert.ok(!fs.existsSync(path.join(werkmap, `.wt-${taak.id}`)));
    assert.equal(commitAanroepen(git).length, 1);
  } finally {
    fs.rmSync(werkmap, { recursive: true, force: true });
  }
});

test('time-out met herkansing: te-traag faalt de eerste poging, herkansing slaagt', async () => {
  const db = nieuwDb();
  const werkmap = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-uitdelen-timeout-'));
  try {
    let aanroepen = 0;
    const traag = alsProgramma({
      id: 'nep-traag-eerst',
      beschikbaar: async () => true,
      vraag: async () => {
        aanroepen++;
        await new Promise((resolve) => setTimeout(resolve, 50));
        return { soort: 'te-traag' };
      },
    });
    const { git, uitdelen } = nieuwUitdelen(db, werkmap, traag);
    const taak = maakTaak(db, 'time-out met retry');
    schrijfInWerkmap(werkmap, taak.id, { 'server/foo.ts': 'export function x() {}' });

    const eerste = await uitdelen.verwerkVolgendeTaak();
    assert.equal(eerste.soort, 'program-fout', JSON.stringify(eerste));
    assert.equal(new Taken(db).haal(taak.id)?.stand, 'mislukt');
    assert.equal(new Taken(db).haal(taak.id)?.pogingen, 1);

    new Taken(db).zet(taak.id, 'klaargezet');

    const uitdelen2 = nieuwUitdelen(db, werkmap, alsProgramma(geslaagdProgramma()));
    const tweede = await uitdelen2.uitdelen.verwerkVolgendeTaak();
    assert.equal(tweede.soort, 'geslaagd', JSON.stringify(tweede));
    assert.equal(tweede.taakId, taak.id);
    assert.equal(new Taken(db).haal(taak.id)?.stand, 'klaar');
    assert.equal(new Taken(db).haal(taak.id)?.pogingen, 2);
    assert.ok(!fs.existsSync(path.join(werkmap, `.wt-${taak.id}`)));
    assert.equal(commitAanroepen(git).length + commitAanroepen(uitdelen2.git).length, 1);
  } finally {
    fs.rmSync(werkmap, { recursive: true, force: true });
  }
});