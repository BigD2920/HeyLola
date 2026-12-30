import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { maakProgramma } from '../server/programma.ts';
import type { ProgrammaOpties } from '../server/programma.ts';

const NEP = path.join(import.meta.dirname, 'nep-programma.mjs');
const opruimMappen: string[] = [];

function maakHulpMap(prefix = 'lola-extra-'): string {
  const map = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  opruimMappen.push(map);
  return map;
}

after(() => {
  for (const map of opruimMappen) fs.rmSync(map, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

function programmaVoor(mode: string, args: string[] = [], extra: Partial<ProgrammaOpties> = {}) {
  return maakProgramma({
    id: `nep-extra-${mode}`,
    commando: process.execPath,
    vasteArgumenten: [NEP, mode, ...args],
    ...extra,
  });
}

function programmaMetScript(code: string, extra: Partial<ProgrammaOpties> = {}) {
  return maakProgramma({
    id: 'nep-script',
    commando: process.execPath,
    vasteArgumenten: ['--input-type=module', '-e', code],
    ...extra,
  });
}

function opties(map: string, stop: AbortSignal = new AbortController().signal, tijdslimietMs = 5000) {
  return { tijdslimietMs, map, stop };
}

test('een lege vraag gaat niet stuk en laat geen map achter', async () => {
  const basis = maakHulpMap();
  const uitkomst = await programmaVoor('antwoord').vraag('', opties(basis));
  assert.equal(uitkomst.soort, 'antwoord');
  if (uitkomst.soort !== 'antwoord') return;
  assert.equal(uitkomst.tekst, 'antwoord:');
  assert.deepEqual(fs.readdirSync(basis), []);
});

test('nul milliseconden geeft te-traag zonder proces of tijdelijke map', async () => {
  const basis = maakHulpMap();
  const begin = Date.now();
  const uitkomst = await programmaVoor('antwoord').vraag('hoi', opties(basis, new AbortController().signal, 0));
  assert.equal(uitkomst.soort, 'te-traag');
  assert.ok(Date.now() - begin < 1000);
  assert.deepEqual(fs.readdirSync(basis), []);
});

test('afbreken van een wachtende vraag laat de lopende vraag door', async () => {
  const basis = maakHulpMap();
  const hulp = maakHulpMap();
  const log = path.join(hulp, 'vragen.log');
  const programma = programmaVoor('traag', ['600', log]);
  const stop = new AbortController();
  const eerste = programma.vraag('eerste', opties(basis, new AbortController().signal, 5000));
  const wachtende = programma.vraag('wachtende', opties(basis, stop.signal, 5000));

  await new Promise((ok) => setTimeout(ok, 100));
  stop.abort();
  assert.equal((await wachtende).soort, 'gestopt');

  const antwoord = await eerste;
  assert.equal(antwoord.soort, 'antwoord');
  if (antwoord.soort !== 'antwoord') return;
  assert.equal(antwoord.tekst, 'traag:eerste');

  const regels = fs.readFileSync(log, 'utf8').trim().split('\n');
  assert.equal(regels.length, 2);
  assert.equal(regels[0].startsWith('start '), true);
  assert.equal(regels[1].startsWith('eind '), true);
  assert.equal(regels[0].split(' ')[1], regels[1].split(' ')[1]);
  assert.deepEqual(fs.readdirSync(basis), []);
});

test('uitvoer van precies 1 MB blijft heel en 1 MB plus 100 bytes wordt afgekapt', async () => {
  const basis = maakHulpMap();
  const exact = await programmaMetScript(`
import fs from 'node:fs';
const buf = Buffer.alloc(1024 * 1024, 97);
let offset = 0;
while (offset < buf.length) offset += fs.writeSync(1, buf, offset, buf.length - offset);
`).vraag('hoi', opties(basis, new AbortController().signal, 15_000));
  assert.equal(exact.soort, 'antwoord');
  if (exact.soort !== 'antwoord') return;
  assert.equal(Buffer.byteLength(exact.tekst, 'utf8'), 1024 * 1024);

  const teVeel = await programmaMetScript(`
import fs from 'node:fs';
const buf = Buffer.concat([Buffer.alloc(1024 * 1024, 97), Buffer.alloc(100, 98)]);
let offset = 0;
while (offset < buf.length) offset += fs.writeSync(1, buf, offset, buf.length - offset);
`).vraag('hoi', opties(basis, new AbortController().signal, 15_000));
  assert.equal(teVeel.soort, 'antwoord');
  if (teVeel.soort !== 'antwoord') return;
  assert.equal(Buffer.byteLength(teVeel.tekst, 'utf8'), 1024 * 1024);
  assert.equal(teVeel.tekst.endsWith('a'), true);
  assert.deepEqual(fs.readdirSync(basis), []);
});

test('ongeldige UTF-8 in het midden verliest niet de rest van het antwoord', async () => {
  const basis = maakHulpMap();
  const uitkomst = await programmaMetScript(`
process.stdout.write('voor ');
process.stdout.write(Buffer.from([0xff]));
process.stdout.write(' na');
`).vraag('hoi', opties(basis));
  assert.equal(uitkomst.soort, 'antwoord');
  if (uitkomst.soort !== 'antwoord') return;
  assert.ok(uitkomst.tekst.includes('voor'), uitkomst.tekst);
  assert.ok(uitkomst.tekst.includes(' na'), uitkomst.tekst);
  assert.ok(uitkomst.tekst.includes('\uFFFD'), uitkomst.tekst);
  assert.deepEqual(fs.readdirSync(basis), []);
});

test('veel herhaling van een relative tijd leest één keer de tijd', async () => {
  const basis = maakHulpMap();
  const code = `
const regel = 'Je hebt je limiet bereikt. Probeer het opnieuw over 2 minuten. ';
process.stderr.write(regel.repeat(200));
process.exitCode = 1;
`;
  const voor = Date.now();
  const uitkomst = await programmaMetScript(code).vraag('hoi', opties(basis));
  assert.equal(uitkomst.soort, 'limiet');
  if (uitkomst.soort !== 'limiet') return;
  assert.ok(uitkomst.tot);
  const tot = Date.parse(uitkomst.tot);
  assert.ok(tot >= voor + 2 * 60_000 - 15_000, new Date(tot).toISOString());
  assert.ok(tot <= Date.now() + 2 * 60_000 + 15_000, new Date(tot).toISOString());
  assert.deepEqual(fs.readdirSync(basis), []);
});

test('ongeldige datum of klok geeft een limiet zonder tijd', async () => {
  const basis = maakHulpMap();
  const klok = await programmaMetScript(`
process.stderr.write('rate limit reset at 25:00\\n');
process.exitCode = 1;
`).vraag('hoi', opties(basis));
  assert.equal(klok.soort, 'limiet');
  if (klok.soort !== 'limiet') return;
  assert.equal(klok.tot, null);

  const datum = await programmaMetScript(`
process.stderr.write('rate limit reset at 2026-13-45T99:99\\n');
process.exitCode = 1;
`).vraag('hoi', opties(basis));
  assert.equal(datum.soort, 'limiet');
  if (datum.soort !== 'limiet') return;
  assert.equal(datum.tot, null);
  assert.deepEqual(fs.readdirSync(basis), []);
});

test('een lange vraag met emoji en buitenlandse tekst gaat via stdin', async () => {
  const basis = maakHulpMap();
  const langeVraag = `Hoi \\u{1F389} kun je dit beantwoorden? 你好 ${'x'.repeat(2000)}`;
  const uitkomst = await programmaVoor('argv').vraag(langeVraag, opties(basis));
  assert.equal(uitkomst.soort, 'antwoord');
  if (uitkomst.soort !== 'antwoord') return;
  const gegevens = JSON.parse(uitkomst.tekst);
  assert.equal(gegevens.tekst, langeVraag);
  assert.equal(gegevens.argv.join(' ').includes(langeVraag), false);
  assert.deepEqual(fs.readdirSync(basis), []);
});

test('uitvoer die stopt na een deel geeft een fout met beide delen', async () => {
  const basis = maakHulpMap();
  const uitkomst = await programmaMetScript(`
process.stdout.write('deel uit stdout');
process.stderr.write('deel uit stderr');
process.exitCode = 7;
`).vraag('hoi', opties(basis));
  assert.equal(uitkomst.soort, 'fout');
  if (uitkomst.soort !== 'fout') return;
  assert.match(uitkomst.melding, /foutcode 7/);
  assert.ok(uitkomst.melding.includes('deel uit stdout'), uitkomst.melding);
  assert.ok(uitkomst.melding.includes('deel uit stderr'), uitkomst.melding);
  assert.deepEqual(fs.readdirSync(basis), []);
});

test('expliciete geheime omgevingswaarde mag, geërste geheim niet', async () => {
  const basis = maakHulpMap();
  const oudOpen = process.env.OPENROUTER_API_KEY;
  const oudAnthropisch = process.env.ANTHROPIC_API_KEY;
  process.env.OPENROUTER_API_KEY = 'geërste-openrouter';
  process.env.ANTHROPIC_API_KEY = 'geërste-antropisch';
  try {
    const uitkomst = await programmaMetScript(`
process.stdout.write(JSON.stringify({
  openrouter: process.env.OPENROUTER_API_KEY ?? 'leeg',
  antropisch: process.env.ANTHROPIC_API_KEY ?? 'leeg',
}));
`, { extraOmgeving: { OPENROUTER_API_KEY: 'expliciete-waarde' } })
      .vraag('hoi', opties(basis));
    assert.equal(uitkomst.soort, 'antwoord');
    if (uitkomst.soort !== 'antwoord') return;
    const gegevens = JSON.parse(uitkomst.tekst);
    assert.equal(gegevens.openrouter, 'expliciete-waarde');
    assert.equal(gegevens.antropisch, 'leeg');
    assert.equal(uitkomst.tekst.includes('geërste'), false);
  } finally {
    if (oudOpen === undefined) delete process.env.OPENROUTER_API_KEY;
    else process.env.OPENROUTER_API_KEY = oudOpen;
    if (oudAnthropisch === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = oudAnthropisch;
  }
  assert.deepEqual(fs.readdirSync(basis), []);
});