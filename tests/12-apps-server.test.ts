import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const ROOT = path.resolve(import.meta.dirname, '..');
const TSX = path.join(ROOT, 'node_modules/tsx/dist/cli.mjs');
const mappen: string[] = [];
const processen: ChildProcess[] = [];

after(() => {
  for (const p of processen) p.kill();
  for (const m of mappen) {
    try {
      fs.rmSync(m, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    } catch {}
  }
});

async function vrijePoort(): Promise<number> {
  const s = http.createServer();
  await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok));
  const { port } = s.address() as AddressInfo;
  await new Promise((ok) => s.close(ok));
  return port;
}

async function startServer(dataDir: string, extra: Record<string, string> = {}) {
  const port = await vrijePoort();
  const child = spawn(process.execPath, [TSX, 'server.ts', '--productie'], {
    cwd: ROOT,
    env: {
      ...process.env,
      PORT: String(port),
      HOST: '127.0.0.1',
      LOLA_DATA_DIR: dataDir,
      GEMINI_API_KEY: '',
      GROQ_API_KEY: '',
      OPENROUTER_API_KEY: '',
      NODE_OPTIONS: '',
      NODE_TEST_CONTEXT: '',
      ...extra,
    },
  });
  processen.push(child);
  let log = '';
  child.stderr.on('data', (d) => {
    log += String(d);
  });
  await new Promise<void>((ok, fail) => {
    child.stdout.on('data', (d) => String(d).includes('draait op') && ok());
    child.on('exit', () => fail(new Error(`server stopte: ${log}`)));
  });
  const base = `http://127.0.0.1:${port}`;
  return {
    base,
    log: () => log,
    post: async (p: string, body: unknown = {}) => {
      const res = await fetch(base + p, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      return { status: res.status, data: await res.json() };
    },
    get: async (p: string) => (await fetch(base + p)).json(),
  };
}

test('via de echte server: app toevoegen na klik, starten, tweede klik en gesprek', { timeout: 30_000 }, async () => {
  const basis = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-12-server-'));
  mappen.push(basis);
  const lola = await startServer(path.join(basis, 'data'));

  // Alleen .exe/.cmd/.lnk/.html mag; buiten Windows heet node niet node.exe.
  let programma = process.execPath;
  if (process.platform !== 'win32') {
    programma = path.join(basis, 'node.exe');
    fs.symlinkSync(process.execPath, programma);
  }

  const leeg = await lola.get('/api/apps');
  assert.deepEqual(leeg.apps, []);

  const foutePagina = await lola.post('/api/apps', {
    naam: 'Fout',
    soort: 'pagina',
    adres: 'http://example.com',
  });
  assert.equal(foutePagina.status, 400);

  const aanvraag = await lola.post('/api/apps', {
    naam: 'StudyBuddy',
    uitleg: 'Leerhulp',
    versie: '1.0',
    soort: 'programma',
    adres: programma,
    argumenten: ['-e', 'setTimeout(() => {}, 2000)'],
  });
  assert.equal(aanvraag.status, 201, JSON.stringify(aanvraag.data));
  assert.equal(aanvraag.data.soort, 'wacht-op-ja');
  assert.equal((await lola.get('/api/apps')).apps.length, 0);

  const gekeurd = await lola.post(`/api/approvals/${aanvraag.data.approvalId}/decide`, {
    decision: 'approved',
  });
  assert.equal(gekeurd.status, 200, JSON.stringify(gekeurd.data));
  assert.equal(gekeurd.data.ok, true);

  const apps = (await lola.get('/api/apps')).apps;
  assert.equal(apps.length, 1);
  assert.equal(apps[0].naam, 'StudyBuddy');
  assert.equal(apps[0].versie, '1.0');
  assert.equal(apps[0].loopt, false);

  const onbekend = await lola.post('/api/apps/bestaat-niet/start', {});
  assert.equal(onbekend.status, 404);

  const gestart = await lola.post(`/api/apps/${apps[0].id}/start`, {});
  assert.equal(gestart.status, 200, JSON.stringify(gestart.data));
  assert.equal(gestart.data.ok, true);
  assert.equal(gestart.data.looptAl, false);

  const nogEens = await lola.post(`/api/apps/${apps[0].id}/start`, {});
  assert.equal(nogEens.status, 200);
  assert.equal(nogEens.data.looptAl, true);

  const lijst = (await lola.get('/api/apps')).apps;
  assert.equal(lijst[0].loopt, true);

  const uitGesprek = await lola.post('/api/chat', { prompt: 'Open StudyBuddy' });
  assert.equal(uitGesprek.status, 200, JSON.stringify(uitGesprek.data));
  assert.match(uitGesprek.data.assistantMessage.content, /loopt al/i);

  const onbekendGesprek = await lola.post('/api/chat', { prompt: 'Start OnbekendeApp' });
  assert.equal(onbekendGesprek.status, 200, JSON.stringify(onbekendGesprek.data));
  assert.match(onbekendGesprek.data.assistantMessage.content, /ken geen app/i);
});

test('AI Studio-stand: apps zijn vergrendeld, ook op een lokaal adres', { timeout: 30_000 }, async () => {
  const basis = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-12-studio-'));
  mappen.push(basis);
  const lola = await startServer(path.join(basis, 'data'), { DISABLE_HMR: 'true' });
  const uit = await lola.post('/api/apps', { naam: 'X', soort: 'pagina', adres: 'https://voorbeeld.be' });
  assert.equal(uit.status, 400);
});
