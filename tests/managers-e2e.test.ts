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
const opruimen: string[] = [];
after(() => {
  running.forEach((c) => c.kill());
  for (const map of opruimen) fs.rmSync(map, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

interface Call {
  model: string;
  system: string;
}

async function fakeAi(reply: (call: Call) => { status?: number; text?: string }) {
  const calls: Call[] = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', () => {
      const data = JSON.parse(body);
      const call = { model: data.model, system: data.messages[0].content };
      calls.push(call);
      const r = reply(call);
      res.writeHead(r.status ?? 200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { content: r.text ?? '' } }] }));
    });
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  server.unref();
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, calls };
}

async function freePort(): Promise<number> {
  const s = http.createServer();
  await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok));
  const { port } = s.address() as AddressInfo;
  await new Promise((ok) => s.close(ok));
  return port;
}

async function startLola(env: Record<string, string>, dataDir: string) {
  const port = await freePort();
  const child = spawn(process.execPath, [TSX, 'server.ts', '--productie'], {
    cwd: ROOT,
    env: {
      ...process.env,
      GEMINI_API_KEY: '',
      GROQ_API_KEY: '',
      OPENROUTER_API_KEY: '',
      HOST: '',
      DISABLE_HMR: '',
      PORT: String(port),
      LOLA_DATA_DIR: dataDir,
      ...env,
    },
  });
  running.push(child);
  let log = '';
  child.stderr.on('data', (d) => (log += d));
  child.stdout.on('data', (d) => (log += d));
  await new Promise<void>((ok, fail) => {
    child.stdout.on('data', (d) => String(d).includes('draait op') && ok());
    child.on('exit', () => fail(new Error(log)));
  });
  const base = `http://127.0.0.1:${port}`;
  const get = async (p: string) => (await fetch(base + p)).json();
  const post = async (p: string, body: unknown = {}) => {
    const res = await fetch(base + p, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const tekst = await res.text();
    let data: unknown = tekst;
    try {
      data = JSON.parse(tekst);
    } catch {
      void 0;
    }
    return { status: res.status, data };
  };
  const put = async (p: string, body: unknown = {}) => {
    const res = await fetch(base + p, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const tekst = await res.text();
    let data: unknown = tekst;
    try {
      data = JSON.parse(tekst);
    } catch {
      void 0;
    }
    return { status: res.status, data };
  };
  return { get, post, put, dataDir, port, log: () => log };
}

const smart = (c: Call) =>
  c.system.includes('kijkt werk')
    ? { text: '{"goed": true, "opmerking": "Klopt."}' }
    : { text: `antwoord van ${c.model}` };

const keys = (url: string) => ({
  GROQ_API_KEY: 'test',
  OPENROUTER_API_KEY: 'test',
  GROQ_BASE_URL: url,
  OPENROUTER_BASE_URL: url,
});

const fakeClaudeBron = `import fs from 'node:fs';

const map = import.meta.dirname;
const tekst = await new Promise((resolve) => {
  let stuk = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (d) => (stuk += d));
  process.stdin.on('end', () => resolve(stuk));
});
const modus = fs.readFileSync(new URL('./mode.txt', import.meta.url), 'utf8').trim();
const isControle = tekst.includes('Uitwerking:');
fs.appendFileSync(new URL('./calls.log', import.meta.url), \`\${isControle ? 'controle' : 'plan'}\\n\`);

const weg =
  (modus === 'plan-ok-control-fail' && isControle) ||
  (modus === 'plan-fail-control-ok' && !isControle) ||
  modus === 'fail-all';
if (weg) {
  process.stderr.write('valt weg');
  process.exitCode = 1;
} else if (isControle) {
  process.stdout.write('{"goed": true, "opmerking": "Klopt."}');
} else {
  process.stdout.write('1. Eerste stap.\\n2. Tweede stap.\\n3. Derde stap.');
}
`;

async function maakFakeClaude(modus: string): Promise<string> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-fake-claude-'));
  opruimen.push(dir);
  fs.writeFileSync(path.join(dir, 'claude.mjs'), fakeClaudeBron);
  fs.writeFileSync(
    path.join(dir, 'claude.cmd'),
    `@node "${path.join(dir, 'claude.mjs')}" %*` + '\r\n'
  );
  if (process.platform !== 'win32') {
    fs.writeFileSync(
      path.join(dir, 'claude'),
      `#!/bin/sh\nexec node "${path.join(dir, 'claude.mjs')}" "$@"\n`
    );
    fs.chmodSync(path.join(dir, 'claude'), 0o755);
  }
  fs.writeFileSync(path.join(dir, 'mode.txt'), modus);
  fs.writeFileSync(path.join(dir, 'calls.log'), '');
  return dir;
}

async function lolaMetClaude(modus: string, dagMaximum = 10) {
  const fake = await maakFakeClaude(modus);
  const ai = await fakeAi(smart);
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-e2e-'));
  opruimen.push(dataDir);
  const env = { ...keys(ai.url), PATH: `${fake}${path.delimiter}${process.env.PATH}` };
  const lola = await startLola(env, dataDir);
  const opgezet = await lola.put('/api/settings', {
    managerInstelling: { enabled: true, dagMaximum },
  });
  assert.equal(opgezet.status, 200);
  assert.equal((opgezet.data as any).settings.managerInstelling.enabled, true);
  return { lola, ai, fake, dataDir };
}

function chatOk(result: { status: number; data: any }, log: () => string) {
  if (result.status !== 200 || typeof result.data !== 'object' || result.data === null || !result.data.task) {
    throw new Error(`HTTP ${result.status}: ${JSON.stringify(result.data)}\n${log()}`);
  }
  return result.data;
}

test('valt de controle uit tussen plan en controle, dan valt de gratis AI in en het scherm noemt wie antwoordde', async () => {
  const { lola, fake } = await lolaMetClaude('plan-ok-control-fail');
  const data = chatOk(await lola.post('/api/chat', {
    prompt: 'Maak een stappenplan voor een kleine tuin',
    forceMode: 'big_work',
  }), lola.log);
  const plan = data.task.steps.find((s: any) => s.label === 'Plan gemaakt');
  const check = data.task.steps.find((s: any) => s.label === 'Nagekeken');
  assert.ok(plan);
  assert.ok(check);
  assert.match(plan.who, /Stoel 1: claude$/);
  assert.match(check.who, /invaller voor Antigravity/);
  assert.doesNotMatch(check.who, /claude/);
  assert.equal(fs.readFileSync(path.join(fake, 'calls.log'), 'utf8').trim(), 'plan\ncontrole');
});

test('valt het plan uit, dan valt de gratis AI in voor het plan en blijft Claude controleren', async () => {
  const { lola, fake } = await lolaMetClaude('plan-fail-control-ok');
  const data = chatOk(await lola.post('/api/chat', {
    prompt: 'Maak een stappenplan voor een kleine tuin',
    forceMode: 'big_work',
  }), lola.log);
  const plan = data.task.steps.find((s: any) => s.label === 'Plan gemaakt');
  const check = data.task.steps.find((s: any) => s.label === 'Nagekeken');
  assert.ok(plan);
  assert.ok(check);
  assert.match(plan.who, /invaller voor Claude/);
  assert.match(check.who, /Stoel 2: claude \(invaller voor Antigravity\)/);
  assert.equal(fs.readFileSync(path.join(fake, 'calls.log'), 'utf8').trim(), 'plan\ncontrole');
});

/** De server telt per UTC-dag met de echte klok. Begin niet vlak voor middernacht, anders telt de test twee dagen. */
async function nietVlakVoorMiddernacht(margeMs = 30_000) {
  const over = 86_400_000 - (Date.now() % 86_400_000);
  if (over <= margeMs) await new Promise((ok) => setTimeout(ok, over + 50));
}

test('twee tabbladen tegelijk halen de dagmaximum niet en de teller blijft kloppen', async () => {
  await nietVlakVoorMiddernacht();
  const { lola, fake } = await lolaMetClaude('ok', 2);
  const [eerste, tweede] = await Promise.all([
    chatOk(await lola.post('/api/chat', { prompt: 'Maak een stappenplan voor een tuin', forceMode: 'big_work' }), lola.log),
    chatOk(await lola.post('/api/chat', { prompt: 'Maak een stappenplan voor een keuken', forceMode: 'big_work' }), lola.log),
  ]);
  const gebruik = (await lola.get('/api/providers')).managers[0].verbruikToday;
  assert.equal(gebruik, 2);
  const log = fs.readFileSync(path.join(fake, 'calls.log'), 'utf8').trim().split('\n').filter(Boolean);
  assert.equal(log.length, 2);
  for (const response of [eerste, tweede]) {
    assert.ok(response.task.steps.some((s: any) => s.label === 'Plan gemaakt'));
    assert.ok(
      response.task.steps.some(
        (s: any) => s.label === 'Nagekeken' || s.label === 'Opmerking gevonden',
      ),
    );
  }
});

test('standaard staat Claude uit en wordt hij niet aangeroepen', async () => {
  const fake = await maakFakeClaude('ok');
  const ai = await fakeAi(smart);
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-e2e-'));
  opruimen.push(dataDir);
  const lola = await startLola(
    { ...keys(ai.url), PATH: `${fake}${path.delimiter}${process.env.PATH}` },
    dataDir,
  );
  const data = chatOk(await lola.post('/api/chat', {
    prompt: 'Maak een stappenplan voor een kleine tuin',
    forceMode: 'big_work',
  }), lola.log);
  const plan = data.task.steps.find((s: any) => s.label === 'Plan gemaakt');
  const check = data.task.steps.find((s: any) => s.label === 'Nagekeken');
  assert.ok(plan);
  assert.ok(check);
  assert.match(plan.who, /invaller voor Claude/);
  assert.match(check.who, /invaller voor Antigravity/);
  assert.equal(fs.readFileSync(path.join(fake, 'calls.log'), 'utf8'), '');
});