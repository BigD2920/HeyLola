import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';

const require = createRequire(import.meta.url);
const { kiesBrowser, wachtEnOpen } = require('../scripts/venster.cjs');

const envWin = {
  PROGRAMFILES: 'C:\\Program Files',
  'PROGRAMFILES(X86)': 'C:\\Program Files (x86)',
  LOCALAPPDATA: 'C:\\Users\\test\\AppData\\Local',
};
const url = 'http://localhost:3000';

test('kiesBrowser kiest Chrome op Windows en opent met --app', () => {
  const chrome = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
  const keuze = kiesBrowser({ platform: 'win32', url, env: envWin, bestaan: (p: string) => p === chrome });
  assert.equal(keuze.commando, chrome);
  assert.deepEqual(keuze.argumenten, [`--app=${url}`]);
  assert.equal(keuze.shell, false);
});

test('kiesBrowser kiest Edge als Chrome ontbreekt en Edge64 vóór Edge x86', () => {
  const edge64 = 'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe';
  const edge86 = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
  const keuze = kiesBrowser({ platform: 'win32', url, env: envWin, bestaan: (p: string) => p === edge64 || p === edge86 });
  assert.equal(keuze.commando, edge64);
  assert.deepEqual(keuze.argumenten, [`--app=${url}`]);
  assert.equal(keuze.shell, false);
});

test('kiesBrowser valt op Windows terug zonder cmd of shell', () => {
  const keuze = kiesBrowser({ platform: 'win32', url, env: envWin, bestaan: () => false });
  assert.ok(!/cmd/i.test(keuze.commando), 'cmd.exe mag niet gebruikt worden');
  assert.equal(keuze.shell, false);
  assert.ok(keuze.argumenten.includes(url));
});

test('kiesBrowser gebruikt open op macOS en xdg-open op Linux zonder shell', () => {
  const mac = kiesBrowser({ platform: 'darwin', url, env: {}, bestaan: () => false });
  assert.deepEqual(mac, { commando: 'open', argumenten: [url], shell: false });
  const linux = kiesBrowser({ platform: 'linux', url, env: {}, bestaan: () => false });
  assert.deepEqual(linux, { commando: 'xdg-open', argumenten: [url], shell: false });
});

test('kiesBrowser weigert een url met vreemde tekens of ander protocol', () => {
  for (const fout of ['http://localhost:3000/&calc', 'javascript:alert(1)', 'https://example.com', 'file:///c:/x']) {
    assert.throws(() => kiesBrowser({ platform: 'win32', url: fout, env: envWin, bestaan: () => false }));
  }
});

test('wachtEnOpen controleert 127.0.0.1 pas na minstens 5 s wachttijd', async () => {
  let tijd = 0;
  const momenten: number[] = [];
  const resultaat = await wachtEnOpen({
    controleer: async () => {
      momenten.push(tijd);
      return true;
    },
    minMs: 5000,
    timeoutMs: 30000,
    intervalMs: 250,
    nu: () => tijd,
    slaap: async (ms: number) => {
      tijd += ms;
    },
  });
  assert.equal(resultaat.ok, true);
  assert.ok(resultaat.duurMs >= 5000, `duur ${resultaat.duurMs} moet minstens 5000 ms zijn`);
  assert.ok(momenten.length > 0, 'controle is nooit uitgevoerd');
  assert.ok(momenten.every((m) => m >= 5000), `controlemoment te vroeg: ${momenten.join(', ')}`);
});

test('wachtEnOpen geeft op na de time-out als de server nooit antwoordt', async () => {
  let tijd = 0;
  let controles = 0;
  const resultaat = await wachtEnOpen({
    controleer: async () => {
      controles += 1;
      return false;
    },
    minMs: 5000,
    timeoutMs: 8000,
    intervalMs: 250,
    nu: () => tijd,
    slaap: async (ms: number) => {
      tijd += ms;
    },
  });
  assert.equal(resultaat.ok, false);
  assert.ok(resultaat.duurMs >= 8000);
  assert.ok(controles > 0);
});

test('launcher en start gebruiken wachtEnOpen, 127.0.0.1 en minstens 5 s time-out', async () => {
  for (const bestand of ['scripts/launcher.cjs', 'scripts/start.mjs']) {
    const bron = await readFile(bestand, 'utf8');
    assert.ok(bron.includes('wachtEnOpen'), `${bestand} roept wachtEnOpen niet aan`);
    assert.ok(bron.includes('127.0.0.1'), `${bestand} controleert niet via 127.0.0.1`);
    assert.ok(!bron.includes('AbortSignal.timeout(2000)'), `${bestand} gebruikt nog 2 s time-out`);
    assert.ok(!/['"]cmd['"]\s*,\s*\[/.test(bron), `${bestand} gebruikt nog cmd start`);
    assert.ok(bron.includes('shell: false'), `${bestand} start de browser niet zonder shell`);
  }
});

test('installer-workflow neemt venster.cjs mee', async () => {
  const workflow = await readFile('.github/workflows/windows-installer.yml', 'utf8');
  assert.ok(workflow.includes('scripts\\venster.cjs'), 'venster.cjs wordt niet gekopieerd in de workflow');
});
