import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { leesLimiet, maakProgramma, vindUitvoerbaar } from '../server/programma.ts';
import type { ProgrammaOpties } from '../server/programma.ts';

const NEP = path.join(import.meta.dirname, 'nep-programma.mjs');
const opruimMappen: string[] = [];
const basisMappen: string[] = [];
const pidLogs: string[] = [];

function maakHulpMap(prefix = 'lola-hulp-'): string {
  const map = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  opruimMappen.push(map);
  return map;
}

function maakBasisMap(prefix = 'lola-basis-'): string {
  const map = maakHulpMap(prefix);
  basisMappen.push(map);
  return map;
}

after(() => {
  for (const map of opruimMappen) fs.rmSync(map, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

function programmaVoor(mode: string, args: string[] = [], extra: Partial<ProgrammaOpties> = {}) {
  return maakProgramma({
    id: `nep-${mode}`,
    commando: process.execPath,
    vasteArgumenten: [NEP, mode, ...args],
    ...extra,
  });
}

function opties(map: string, stop: AbortSignal = new AbortController().signal, tijdslimietMs = 5000) {
  return { tijdslimietMs, map, stop };
}

function leeft(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (fout) {
    return (fout as NodeJS.ErrnoException).code === 'EPERM';
  }
}

function leesPids(log: string): number[] {
  if (!fs.existsSync(log)) return [];
  return fs
    .readFileSync(log, 'utf8')
    .split(/\s+/)
    .map((s) => Number(s))
    .filter((n) => Number.isFinite(n) && n > 0);
}

// Windows geeft een procesnummer meteen weer uit. Leeft er iets met dit nummer, kijk dan of het echt een programma van deze test is.
function isVanDezeTest(pid: number): boolean {
  if (process.platform !== 'win32') return true;
  const opdracht = execFileSync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', `(Get-CimInstance Win32_Process -Filter 'ProcessId=${pid}').CommandLine`],
    { encoding: 'utf8', windowsHide: true, timeout: 30_000 },
  );
  return opdracht.includes('nep-programma.mjs') || opdracht.includes('setInterval');
}

function controleerPidsDood(log: string) {
  for (const pid of leesPids(log)) assert.equal(leeft(pid) && isVanDezeTest(pid), false, `proces ${pid} leeft nog`);
}

test('de controle op achterblijvers herkent een programma dat echt nog leeft', async () => {
  const log = path.join(maakHulpMap(), 'levend.log');
  const kind = spawn(process.execPath, [NEP, 'hangt', log], { stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true });
  kind.stdin.end();
  try {
    await wachtTotPidsGeschreven(log);
    for (const pid of leesPids(log)) assert.equal(leeft(pid) && isVanDezeTest(pid), true);
    assert.throws(() => controleerPidsDood(log), /leeft nog/);
  } finally {
    for (const pid of leesPids(log)) { try { process.kill(pid); } catch { /* al weg */ } }
  }
  await wachtTotPidsDood(log);
});

async function wachtTotPidsGeschreven(log: string, aantal = 2) {
  const eind = Date.now() + 10_000;
  while (Date.now() < eind) {
    if (leesPids(log).length >= aantal) return;
    await new Promise((ok) => setTimeout(ok, 20));
  }
  assert.equal(leesPids(log).length >= aantal, true, `niet genoeg pids in ${log}`);
}

async function wachtTotPidsDood(log: string) {
  const eind = Date.now() + 3000;
  while (Date.now() < eind) {
    if (leesPids(log).every((pid) => !leeft(pid))) return;
    await new Promise((ok) => setTimeout(ok, 50));
  }
  controleerPidsDood(log);
}

test('goed antwoord gaat via stdin en niet via de opdrachtregel', async () => {
  const basis = maakBasisMap();
  const programma = programmaVoor('argv');
  assert.equal(await programma.beschikbaar(), true);
  const uitkomst = await programma.vraag('Wat is 2+2?', opties(basis));
  assert.ok(uitkomst);
  assert.equal(uitkomst.soort, 'antwoord');
  if (uitkomst.soort !== 'antwoord') return;
  assert.ok(typeof uitkomst.duurMs === 'number' && uitkomst.duurMs >= 0);
  const gegevens = JSON.parse(uitkomst.tekst);
  assert.equal(gegevens.tekst, 'Wat is 2+2?');
  assert.equal(gegevens.argv.join(' ').includes('Wat is 2+2?'), false);
  assert.equal(path.resolve(path.dirname(gegevens.cwd)), path.resolve(basis));
  assert.equal(fs.existsSync(gegevens.cwd), false);
  assert.deepEqual(fs.readdirSync(basis), []);
});

test('uitvoer in stukken en een half teken aan het einde crasht niet', async () => {
  const basis = maakBasisMap();
  const uitkomst = await programmaVoor('half').vraag('hoi', opties(basis));
  assert.equal(uitkomst.soort, 'antwoord');
  if (uitkomst.soort !== 'antwoord') return;
  assert.equal(uitkomst.tekst.startsWith('€'), true);
  assert.equal(uitkomst.tekst.includes('\uFFFD'), true);
  assert.deepEqual(fs.readdirSync(basis), []);
});

test('foutcode wordt een fout zonder sleutels of paden', async () => {
  const basis = maakBasisMap();
  const fout = await programmaVoor('foutcode').vraag('hoi', opties(basis));
  assert.equal(fout.soort, 'fout');
  if (fout.soort !== 'fout') return;
  assert.match(fout.melding, /foutcode 3/);
  assert.match(fout.melding, /iets kapot/);

  const metGeheim = await programmaVoor('fout-geheim', [basis]).vraag('hoi', opties(basis));
  assert.equal(metGeheim.soort, 'fout');
  if (metGeheim.soort !== 'fout') return;
  assert.equal(metGeheim.melding.includes('sk-geheim'), false);
  assert.equal(metGeheim.melding.includes(basis), false);
  assert.match(metGeheim.melding, /\[verborgen\]/);
  assert.deepEqual(fs.readdirSync(basis), []);
});

test('geen login wordt herkend', async () => {
  const basis = maakBasisMap();
  const uitkomst = await programmaVoor('geen-login').vraag('hoi', opties(basis));
  assert.equal(uitkomst.soort, 'geen-login');
  assert.deepEqual(fs.readdirSync(basis), []);
});

test('limiet wordt herkend, met en zonder tijd', async () => {
  const basis = maakBasisMap();
  const voor = Date.now();
  const uitkomst = await programmaVoor('limiet').vraag('hoi', opties(basis));
  assert.equal(uitkomst.soort, 'limiet');
  if (uitkomst.soort !== 'limiet') return;
  assert.ok(uitkomst.tot);
  const totMs = Date.parse(uitkomst.tot!);
  assert.ok(totMs >= voor + 2 * 3600 * 1000 - 5000);
  assert.ok(totMs <= Date.now() + 2 * 3600 * 1000 + 5000);

  const eigen = await programmaVoor('limiet-custom', [], { leesLimiet: () => ({ tot: null }) }).vraag('hoi', opties(basis));
  assert.deepEqual(eigen, { soort: 'limiet', tot: null });
  assert.deepEqual(fs.readdirSync(basis), []);
});

test('leesLimiet leest tijden uit verschillende meldingen', () => {
  const nu = new Date(2026, 11, 28, 10, 0, 0);
  assert.equal(leesLimiet('gewoon antwoord zonder iets bijzonders', nu), null);
  assert.deepEqual(leesLimiet('rate limit exceeded', nu), { tot: null });

  const klok = leesLimiet('You have reached your limit. Resets at 5pm.', nu);
  assert.deepEqual(klok, { tot: new Date(2026, 11, 28, 17, 0, 0).toISOString() });
  const laat = new Date(2026, 11, 28, 18, 0, 0);
  assert.deepEqual(leesLimiet('You have reached your limit. Resets at 5pm.', laat), {
    tot: new Date(2026, 11, 29, 17, 0, 0).toISOString(),
  });

  const relatief = leesLimiet('Je limiet is bereikt. Probeer het opnieuw over 2 uur en 30 minuten.', nu);
  assert.deepEqual(relatief, { tot: new Date(nu.getTime() + 2.5 * 3600 * 1000).toISOString() });

  assert.deepEqual(leesLimiet('usage limit reached until 2026-12-29T08:00:00.000Z', nu), {
    tot: '2026-12-29T08:00:00.000Z',
  });
  assert.deepEqual(leesLimiet('Claude AI usage limit reached|1767000000', nu), {
    tot: new Date(1767000000 * 1000).toISOString(),
  });
  assert.deepEqual(leesLimiet('Limiet bereikt. Probeer het in 5 minuten opnieuw.', nu), {
    tot: new Date(nu.getTime() + 5 * 60 * 1000).toISOString(),
  });
  const utc = leesLimiet('limit reached, resets at 12:00 UTC', nu);
  assert.deepEqual(utc, { tot: new Date(Date.UTC(2026, 11, 28, 12, 0, 0)).toISOString() });
});

test('vastgelopen programma stopt met te-traag en laat geen kind achter', async () => {
  const basis = maakBasisMap();
  const hulp = maakHulpMap();
  const log = path.join(hulp, 'pids.log');
  pidLogs.push(log);
  const begin = Date.now();
  const uitkomst = await programmaVoor('hangt', [log]).vraag('hoi', opties(basis, new AbortController().signal, 2500));
  assert.equal(uitkomst.soort, 'te-traag');
  assert.ok(Date.now() - begin < 8000);
  await wachtTotPidsGeschreven(log);
  await wachtTotPidsDood(log);
  assert.deepEqual(fs.readdirSync(basis), []);
});

test('noodstop stopt het procesboompje en geeft gestopt', async () => {
  const basis = maakBasisMap();
  const hulp = maakHulpMap();
  const log = path.join(hulp, 'pids.log');
  pidLogs.push(log);
  const stop = new AbortController();
  const belofte = programmaVoor('hangt', [log]).vraag('hoi', opties(basis, stop.signal, 15_000));
  await wachtTotPidsGeschreven(log);
  stop.abort();
  const uitkomst = await belofte;
  assert.equal(uitkomst.soort, 'gestopt');
  await wachtTotPidsDood(log);
  assert.deepEqual(fs.readdirSync(basis), []);

  const alGestopt = new AbortController();
  alGestopt.abort();
  const log2 = path.join(hulp, 'pids2.log');
  const vooraf = await programmaVoor('hangt', [log2]).vraag('hoi', opties(basis, alGestopt.signal));
  assert.equal(vooraf.soort, 'gestopt');
  assert.equal(leesPids(log2).length, 0);
  assert.deepEqual(fs.readdirSync(basis), []);
});

test('niet geinstalleerd geeft niet-geinstalleerd en maakt geen map', async () => {
  const basis = maakBasisMap();
  const programma = maakProgramma({
    id: 'bestaat-niet',
    commando: 'bestaat-zeker-niet-xyz-987654',
    vasteArgumenten: [],
  });
  assert.equal(await programma.beschikbaar(), false);
  const uitkomst = await programma.vraag('hoi', opties(basis));
  assert.equal(uitkomst.soort, 'niet-geinstalleerd');
  assert.deepEqual(fs.readdirSync(basis), []);
});

test('5 MB uitvoer wordt afgekapt op 1 MB', async () => {
  const basis = maakBasisMap();
  const uitkomst = await programmaVoor('groot').vraag('hoi', opties(basis, new AbortController().signal, 15_000));
  assert.equal(uitkomst.soort, 'antwoord');
  if (uitkomst.soort !== 'antwoord') return;
  const bytes = Buffer.byteLength(uitkomst.tekst, 'utf8');
  assert.ok(bytes <= 1024 * 1024, `te veel: ${bytes}`);
  assert.ok(bytes >= 900 * 1024, `te weinig: ${bytes}`);
  assert.deepEqual(fs.readdirSync(basis), []);
});

test('map met spaties werkt en de tijdelijke map is leeg en daarna weg', async () => {
  const basis = maakBasisMap('lola map met spaties-');
  assert.equal(basis.includes(' '), true);
  const uitkomst = await programmaVoor('map').vraag('hoi', opties(basis));
  assert.equal(uitkomst.soort, 'antwoord');
  if (uitkomst.soort !== 'antwoord') return;
  const gegevens = JSON.parse(uitkomst.tekst);
  assert.equal(path.resolve(path.dirname(gegevens.cwd)), path.resolve(basis));
  assert.equal(gegevens.cwd.includes(' '), true);
  assert.equal(gegevens.leeg, true);
  assert.equal(fs.existsSync(gegevens.cwd), false);
  assert.deepEqual(fs.readdirSync(basis), []);
});

test('alleen nodige omgevingsvariabelen gaan mee en extraOmgeving werkt', async () => {
  const basis = maakBasisMap();
  const oud = process.env.OPENROUTER_API_KEY;
  process.env.OPENROUTER_API_KEY = 'sk-geheim-test-1234567890abcdef';
  try {
    const uitkomst = await programmaVoor('env', [], { extraOmgeving: { LOLA_TEST_WAARDE: 'hallo' } })
      .vraag('hoi', opties(basis));
    assert.equal(uitkomst.soort, 'antwoord');
    if (uitkomst.soort !== 'antwoord') return;
    const gegevens = JSON.parse(uitkomst.tekst);
    assert.equal(gegevens.geheim, 'leeg');
    assert.equal(gegevens.extra, 'hallo');
    assert.equal(gegevens.homeBestaat, true);
    assert.equal(uitkomst.tekst.includes('sk-geheim'), false);
  } finally {
    if (oud === undefined) delete process.env.OPENROUTER_API_KEY;
    else process.env.OPENROUTER_API_KEY = oud;
  }
  assert.deepEqual(fs.readdirSync(basis), []);
});

test('een programma doet een vraag tegelijk en de wachtrij is hoogstens 5', async () => {
  const basis = maakBasisMap();
  const hulp = maakHulpMap();
  const log = path.join(hulp, 'vragen.log');
  const programma = programmaVoor('traag', ['60', log]);
  const opts = () => opties(basis, new AbortController().signal, 5000);

  const eerste = programma.vraag('v0', opts());
  const wachtenden = Array.from({ length: 5 }, (_, i) => programma.vraag(`v${i + 1}`, opts()));
  const teVeel = programma.vraag('v6', opts());
  const uitkomsten = await Promise.all([eerste, ...wachtenden, teVeel]);
  for (let i = 0; i < 6; i += 1) {
    const u = uitkomsten[i];
    assert.equal(u.soort, 'antwoord');
    if (u.soort === 'antwoord') assert.equal(u.tekst, `traag:v${i}`);
  }
  assert.equal(uitkomsten[6].soort, 'fout');
  if (uitkomsten[6].soort === 'fout') assert.match(uitkomsten[6].melding, /wachtrij/);

  const regels = fs.readFileSync(log, 'utf8').trim().split('\n');
  assert.equal(regels.length, 12);
  for (let i = 0; i < regels.length; i += 2) {
    const start = regels[i].split(' ');
    const eind = regels[i + 1].split(' ');
    assert.equal(start[0], 'start');
    assert.equal(eind[0], 'eind');
    assert.equal(start[1], eind[1]);
    if (i + 2 < regels.length) {
      const volgendeStart = regels[i + 2].split(' ');
      assert.ok(Number(volgendeStart[2]) >= Number(eind[2]));
    }
  }
  assert.deepEqual(fs.readdirSync(basis), []);
});

test('stress: 50 vragen na elkaar en 10 tegelijk zonder achterblijvers', async () => {
  const basis = maakBasisMap();
  const hulp = maakHulpMap();
  const log = path.join(hulp, 'stress-pids.log');
  pidLogs.push(log);
  const programma = programmaVoor('pid-antwoord', [log]);
  const geheugenVoor = process.memoryUsage().heapUsed;

  for (let i = 0; i < 50; i += 1) {
    const uitkomst = await programma.vraag(`vraag ${i}`, opties(basis));
    assert.equal(uitkomst.soort, 'antwoord');
    if (uitkomst.soort === 'antwoord') assert.equal(uitkomst.tekst, `antwoord:vraag ${i}`);
  }
  assert.deepEqual(fs.readdirSync(basis), []);
  await wachtTotPidsDood(log);

  const allen = await Promise.all(
    Array.from({ length: 10 }, (_, i) => programma.vraag(`tegelijk ${i}`, opties(basis))),
  );
  const antwoorden = allen.filter((u) => u.soort === 'antwoord').length;
  const teVeel = allen.filter((u) => u.soort === 'fout').length;
  assert.equal(antwoorden, 6);
  assert.equal(teVeel, 4);
  for (const u of allen) {
    if (u.soort === 'fout') assert.match(u.melding, /wachtrij/);
  }
  assert.deepEqual(fs.readdirSync(basis), []);
  await wachtTotPidsDood(log);
  const geheugenNa = process.memoryUsage().heapUsed;
  assert.ok(geheugenNa - geheugenVoor < 64 * 1024 * 1024, `geheugen groeide ${geheugenNa - geheugenVoor}`);
});

test('vindUitvoerbaar vindt het echte programma achter een .cmd', async () => {
  assert.equal(await vindUitvoerbaar(process.execPath), process.execPath);
  assert.equal(await vindUitvoerbaar('bestaat-zeker-niet-xyz-987654'), null);
  assert.equal(await vindUitvoerbaar(''), null);

  const root = maakHulpMap('lola-vind-');
  if (process.platform === 'win32') {
    const shimMap = path.join(root, 'map met spaties');
    fs.mkdirSync(shimMap, { recursive: true });
    const doelJs = path.join(shimMap, 'doel.js');
    fs.writeFileSync(doelJs, '// nep');
    const doelExe = path.join(shimMap, 'app.exe');
    fs.writeFileSync(doelExe, 'nep');
    const shimJs = path.join(shimMap, 'nepprog.cmd');
    fs.writeFileSync(
      shimJs,
      '@ECHO OFF\r\nSET dp0=%~dp0\r\nIF EXIST "%dp0%\\node.exe" (\r\n  SET "_prog=%dp0%\\node.exe"\r\n) ELSE (\r\n  SET "_prog=node"\r\n)\r\n"%_prog%" "%dp0%\\doel.js" %*\r\n',
    );
    const shimExe = path.join(shimMap, 'app.cmd');
    fs.writeFileSync(shimExe, '@ECHO OFF\r\n@"%~dp0\\app.exe" %*\r\n');
    const kapot = path.join(shimMap, 'kapot.cmd');
    fs.writeFileSync(kapot, '@ECHO OFF\r\necho hallo\r\n');

    const kopie = path.join(shimMap, 'nepkopie.mjs');
    fs.copyFileSync(NEP, kopie);
    const shimNep = path.join(shimMap, 'nepcmd.cmd');
    fs.writeFileSync(shimNep, '@ECHO OFF\r\n"%dp0%\\node.exe" "%dp0%\\nepkopie.mjs" %*\r\n');

    const oud = process.env.PATH;
    process.env.PATH = `${shimMap}${path.delimiter}${oud ?? ''}`;
    try {
      assert.equal(await vindUitvoerbaar('nepprog'), path.resolve(doelJs));
      assert.equal(await vindUitvoerbaar('app'), path.resolve(doelExe));
      assert.equal(await vindUitvoerbaar('kapot'), null);
      const programma = maakProgramma({ id: 'via-cmd', commando: 'nepcmd', vasteArgumenten: ['antwoord'] });
      assert.equal(await programma.beschikbaar(), true);
      const uitkomst = await programma.vraag('hoi', opties(maakBasisMap()));
      assert.equal(uitkomst.soort, 'antwoord');
      if (uitkomst.soort === 'antwoord') assert.equal(uitkomst.tekst, 'antwoord:hoi');
    } finally {
      if (oud === undefined) delete process.env.PATH;
      else process.env.PATH = oud;
    }
  } else {
    const script = path.join(root, 'nepprog');
    fs.writeFileSync(script, '#!/bin/sh\nexit 0\n');
    fs.chmodSync(script, 0o755);
    const oud = process.env.PATH;
    process.env.PATH = `${root}${path.delimiter}${oud ?? ''}`;
    try {
      assert.equal(await vindUitvoerbaar('nepprog'), path.resolve(script));
      assert.equal(await vindUitvoerbaar('bestaat-niet-hier'), null);
    } finally {
      if (oud === undefined) delete process.env.PATH;
      else process.env.PATH = oud;
    }
  }
});

test('na alle proeven blijven er geen processen of tijdelijke mappen achter', async () => {
  for (const map of basisMappen) {
    assert.deepEqual(fs.readdirSync(map), [], `achtergebleven tijdelijke map in ${map}`);
  }
  for (const log of pidLogs) await wachtTotPidsDood(log);
});
