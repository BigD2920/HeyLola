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
const running: ChildProcess[] = [];
after(() => running.forEach((c) => c.kill()));

function lanAdres(): string | null {
  for (const lijst of Object.values(os.networkInterfaces())) {
    for (const i of lijst ?? []) {
      if (i.family === 'IPv4' && !i.internal) return i.address;
    }
  }
  return null;
}

async function freePort(): Promise<number> {
  const s = http.createServer();
  await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok));
  const { port } = s.address() as AddressInfo;
  await new Promise((ok) => s.close(ok));
  return port;
}

/** Start Hey Lola op 0.0.0.0, zodat een gsm op dezelfde wifi hem echt kan bereiken. */
async function startLola() {
  const port = await freePort();
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-gsm-'));
  const child = spawn(process.execPath, [TSX, 'server.ts', '--productie'], {
    cwd: ROOT,
    env: {
      ...process.env,
      GEMINI_API_KEY: '',
      GROQ_API_KEY: '',
      OPENROUTER_API_KEY: '',
      DISABLE_HMR: '',
      HOST: '0.0.0.0',
      PORT: String(port),
      LOLA_DATA_DIR: dataDir,
    },
  });
  running.push(child);
  let log = '';
  child.stderr.on('data', (d) => (log += d));
  await new Promise<void>((ok, fail) => {
    child.stdout.on('data', (d) => String(d).includes('draait op') && ok());
    child.on('exit', () => fail(new Error(log)));
  });

  const pc = `http://127.0.0.1:${port}`;
  const lan = lanAdres();
  const gsmUrl = lan ? `http://${lan}:${port}` : null;

  const call = async (base: string, methode: string, p: string, body?: unknown, headers: Record<string, string> = {}) => {
    const res = await fetch(base + p, {
      method: methode,
      headers: body === undefined ? headers : { 'Content-Type': 'application/json', ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, data: await res.json(), cookie: res.headers.get('set-cookie') };
  };
  return {
    port,
    gsmUrl,
    pc: (p: string) => call(pc, 'GET', p),
    pcPost: (p: string, body: unknown = {}) => call(pc, 'POST', p, body),
    pcDelete: (p: string) => call(pc, 'DELETE', p),
    gsm: (p: string, cookie?: string) => call(gsmUrl!, 'GET', p, undefined, cookie ? { Cookie: cookie } : {}),
    gsmPost: (p: string, body: unknown = {}, cookie?: string) =>
      call(gsmUrl!, 'POST', p, body, cookie ? { Cookie: cookie } : {}),
    gsmDelete: (p: string, cookie?: string) => call(gsmUrl!, 'DELETE', p, undefined, cookie ? { Cookie: cookie } : {}),
  };
}

const koekje = (setCookie: string | null) => (setCookie ?? '').split(';')[0];

test('een gsm zonder koppeling krijgt niets, ook de noodstop niet', async (t) => {
  if (!lanAdres()) return t.skip('geen LAN-adres in deze omgeving');
  const lola = await startLola();

  assert.equal((await lola.gsm('/api/status')).status, 401);
  assert.equal((await lola.gsmPost('/api/kill-switch', { active: true })).status, 401);
  assert.equal((await lola.gsm('/api/chat')).status, 401);

  // De noodstop staat echt nog uit; de pc zelf werkt gewoon.
  const pcStatus = await lola.pc('/api/status');
  assert.equal(pcStatus.status, 200);
  assert.equal(pcStatus.data.killSwitch, false);
});

test('koppelen met de code van de pc geeft toegang tot je de gsm intrekt', async (t) => {
  if (!lanAdres()) return t.skip('geen LAN-adres in deze omgeving');
  const lola = await startLola();

  const codeUit = await lola.pcPost('/api/gsm/code');
  assert.equal(codeUit.status, 200);
  assert.match(codeUit.data.code, /^\d{6}$/);
  assert.ok(codeUit.data.adres?.startsWith('http://'));

  // Een gsm mag zelf geen code maken of intrekken.
  assert.equal((await lola.gsmPost('/api/gsm/code')).status, 401);

  const fout = codeUit.data.code === '000000' ? '111111' : '000000';
  assert.equal((await lola.gsmPost('/api/gsm/koppel', { code: fout, naam: 'Mijn gsm' })).status, 403);

  const gekoppeld = await lola.gsmPost('/api/gsm/koppel', { code: codeUit.data.code, naam: 'Mijn gsm' });
  assert.equal(gekoppeld.status, 200);
  assert.equal(gekoppeld.data.naam, 'Mijn gsm');
  const cookie = koekje(gekoppeld.cookie);
  assert.match(cookie, /^lola_gsm=[0-9a-f]{64}$/);

  assert.equal((await lola.gsm('/api/status', cookie)).status, 200);
  // De gsm mag de lijst niet zien en geen gsm intrekken; dat kan alleen op de pc.
  assert.equal((await lola.gsm('/api/gsm', cookie)).status, 403);
  assert.equal((await lola.gsmDelete('/api/gsm/sleutel/1', cookie)).status, 403);

  const lijst = await lola.pc('/api/gsm');
  assert.equal(lijst.status, 200);
  assert.equal(lijst.data.sleutels.length, 1);
  assert.equal(lijst.data.sleutels[0].naam, 'Mijn gsm');

  const ingetrokken = await lola.pcDelete(`/api/gsm/sleutel/${lijst.data.sleutels[0].id}`);
  assert.equal(ingetrokken.status, 200);
  assert.equal(ingetrokken.data.sleutels.length, 0);
  assert.equal((await lola.gsm('/api/status', cookie)).status, 401);
  assert.equal((await lola.pcDelete('/api/gsm/sleutel/99999')).status, 404);
});

test('na vijf foute codes gaat de gsm een kwartier op pauze', async (t) => {
  if (!lanAdres()) return t.skip('geen LAN-adres in deze omgeving');
  const lola = await startLola();
  const code = (await lola.pcPost('/api/gsm/code')).data.code as string;
  const fout = code === '000000' ? '111111' : '000000';

  for (let i = 1; i <= 4; i++) {
    assert.equal((await lola.gsmPost('/api/gsm/koppel', { code: fout })).status, 403);
  }
  assert.equal((await lola.gsmPost('/api/gsm/koppel', { code: fout })).status, 429);
  const juist = await lola.gsmPost('/api/gsm/koppel', { code, naam: 'Te laat' });
  assert.equal(juist.status, 429);
  assert.match(juist.data.error, /probeer het over/i);
  // De pc zelf blijft gewoon werken.
  assert.equal((await lola.pc('/api/status')).status, 200);
});
