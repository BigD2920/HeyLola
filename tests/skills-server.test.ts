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

async function startServer(dataDir: string) {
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
    get: async (p: string) => (await fetch(base + p)).json(),
    post: async (p: string, body: unknown = {}) => {
      const res = await fetch(base + p, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      return { status: res.status, data: await res.json() };
    },
  };
}

test('via de echte server: skills laden, aanzetten en onthouden na herstart', { timeout: 40_000 }, async () => {
  const basis = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-skills-server-'));
  mappen.push(basis);
  const dataDir = path.join(basis, 'data');
  const skillMap = path.join(dataDir, 'skills', 'samenvatten');
  fs.mkdirSync(skillMap, { recursive: true });
  fs.writeFileSync(
    path.join(skillMap, 'SKILL.md'),
    '---\nname: Kort samenvatten\ndescription: Vat teksten samen.\nrechten: bestanden, mail\n---\n',
    'utf8'
  );

  const lola = await startServer(dataDir);

  const leeg = await lola.get('/api/skills');
  assert.equal(leeg.skills.length, 1);
  assert.equal(leeg.skills[0].id, 'samenvatten');
  assert.equal(leeg.skills[0].naam, 'Kort samenvatten');
  assert.deepEqual(leeg.skills[0].rechten, ['bestanden', 'mail']);
  assert.equal(leeg.skills[0].vraagtJa, true);
  assert.equal(leeg.skills[0].aan, false);

  // Status en lijst zeggen hetzelfde.
  const status = await lola.get('/api/status');
  assert.equal(status.settings.skills.length, 1);
  assert.equal(status.settings.skills[0].enabled, false);

  const fout = await lola.post('/api/skills/samenvatten/aan', { aan: 'ja' });
  assert.equal(fout.status, 400);

  const onbekend = await lola.post('/api/skills/bestaat-niet/aan', { aan: true });
  assert.equal(onbekend.status, 404);

  const aan = await lola.post('/api/skills/samenvatten/aan', { aan: true });
  assert.equal(aan.status, 200);
  assert.equal(aan.data.skill.aan, true);

  const statusNa = await lola.get('/api/status');
  assert.equal(statusNa.settings.skills[0].enabled, true);

  // Tweede server op dezelfde data onthoudt de schakelaar.
  const lola2 = await startServer(dataDir);
  const na = await lola2.get('/api/skills');
  assert.equal(na.skills[0].aan, true);
});
