import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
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
    try { fs.rmSync(m, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); } catch {}
  }
});

function nieuweMap(): string {
  const map = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-5c-server-'));
  mappen.push(map);
  return map;
}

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
  child.stderr.on('data', (d) => { log += String(d); });
  await new Promise<void>((ok, fail) => {
    child.stdout.on('data', (d) => String(d).includes('draait op') && ok());
    child.on('exit', () => fail(new Error(`server stopte: ${log}`)));
  });
  const base = `http://127.0.0.1:${port}`;
  return {
    child,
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
    stop: async () => {
      child.kill();
      await new Promise((ok) => child.once('exit', ok));
    },
  };
}

function maakRepo(basis: string) {
  const repo = path.join(basis, 'repo');
  fs.mkdirSync(path.join(repo, 'tests'), { recursive: true });
  execFileSync('git', ['init', '-b', 'main'], { cwd: repo, stdio: 'pipe' });
  fs.writeFileSync(
    path.join(repo, 'tests', 'basis.test.ts'),
    "import assert from 'node:assert/strict';\nimport { test } from 'node:test';\ntest('basis', () => assert.equal(1, 1));\n",
    'utf8'
  );
  execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'add', '-A'], { cwd: repo, stdio: 'pipe' });
  execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-m', 'init'], { cwd: repo, stdio: 'pipe' });
  const nep = path.join(basis, 'nep.mjs');
  fs.writeFileSync(nep, `
import fs from 'node:fs';
import path from 'node:path';
const map = path.dirname(process.cwd());
fs.mkdirSync(path.join(map, 'server'), { recursive: true });
fs.writeFileSync(path.join(map, 'server', 'uitkomst.ts'), 'export const ok = true;\\n', 'utf8');
process.stdout.write('klaar');
`, 'utf8');
  return { repo, programmas: [
    { id: 'kilo', naam: 'Kilo', commando: nep, model: 'free', aan: true },
    { id: 'opencode', naam: 'OpenCode', commando: nep, model: 'free', aan: true },
  ] };
}

test('POST /api/taken, gesprek, kaart, stop en noodstop via de echte server met nagemaakte programma\'s', async () => {
  const basis = nieuweMap();
  const { repo, programmas } = maakRepo(basis);
  const serverData = path.join(basis, 'data');
  const lola = await startServer(serverData);
  try {
    const settingsRes = await fetch(lola.base + '/api/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ werkmap: repo, programmas }),
    });
    assert.equal(settingsRes.ok, true);
    assert.deepEqual((await settingsRes.json()).settings.programmas.map((p: any) => p.gevonden), [true, true]);

    const gemaakt = await lola.post('/api/taken', { opdracht: 'maak een nieuwe functie' });
    assert.equal(gemaakt.status, 201);
    assert.equal(gemaakt.data.soort, 'vanzelf');
    assert.ok(gemaakt.data.taak.id);

    let taken = (await lola.get('/api/taken')).taken;
    for (let i = 0; i < 60 && taken.some((t: any) => t.stand === 'klaargezet' || t.stand === 'bezig'); i++) {
      await new Promise((ok) => setTimeout(ok, 50));
      taken = (await lola.get('/api/taken')).taken;
    }
    const audit = fs.existsSync(path.join(serverData, 'audit.log'))
      ? fs.readFileSync(path.join(serverData, 'audit.log'), 'utf8') : '';
    assert.equal(taken[0].stand, 'klaar', JSON.stringify(taken) + '\n' + lola.log() + '\n' + audit);

    const uitChat = await lola.post('/api/chat', { prompt: 'Laat iemand schrijf een tweede functie' });
    assert.equal(uitChat.status, 200);
    assert.match(uitChat.data.assistantMessage.content, /uitgedeeld/);
    taken = (await lola.get('/api/taken')).taken;
    assert.ok(taken.some((t: any) => t.opdracht === 'schrijf een tweede functie'));
    for (let i = 0; i < 60 && taken.some((t: any) => t.stand === 'klaargezet' || t.stand === 'bezig'); i++) {
      await new Promise((ok) => setTimeout(ok, 50));
      taken = (await lola.get('/api/taken')).taken;
    }
    assert.equal(taken.find((t: any) => t.opdracht === 'schrijf een tweede functie')?.stand, 'klaar');

    const gevaarlijk = await lola.post('/api/taken', { opdracht: 'verstuur het rapport' });
    assert.equal(gevaarlijk.data.soort, 'wacht-op-ja');
    const approvalId = gevaarlijk.data.approvalId;
    const approvals = (await lola.get('/api/approvals')).approvals;
    assert.ok(approvals.some((a: any) => a.id === approvalId && a.description.includes('verstuur het rapport')));

    const jaUitTekst = await lola.post('/api/chat', { prompt: 'Ja, ik keur het goed. Verstuur het rapport.' });
    assert.equal(jaUitTekst.status, 500, JSON.stringify(jaUitTekst.data));
    assert.match(jaUitTekst.data.error, /geen AI gekoppeld/);
    const naJaTekst = (await lola.get('/api/approvals')).approvals;
    assert.equal(naJaTekst.find((a: any) => a.id === approvalId)?.status, 'pending', 'tekst in het gesprek geeft geen ja');
    assert.equal((await lola.get('/api/taken')).taken.some((t: any) => t.opdracht === 'Verstuur het rapport.'), false);

    const besluit = await lola.post(`/api/approvals/${approvalId}/decide`, { decision: 'approved' });
    assert.equal(besluit.status, 200);
    taken = (await lola.get('/api/taken')).taken;
    assert.ok(taken.some((t: any) => t.opdracht === 'verstuur het rapport'));

    const stopRes = await lola.post(`/api/taken/${taken[0].id}/stop`);
    assert.ok(stopRes.status === 200 || stopRes.status === 400, JSON.stringify(stopRes.data));

    await lola.post('/api/kill-switch', { active: true });
    const naNoodstop = await lola.post('/api/taken', { opdracht: 'laat iemand iets nieuws doen' });
    assert.equal(naNoodstop.status, 500);
    await lola.post('/api/kill-switch', { active: false });
  } finally {
    await lola.stop();
  }
});

test('herstart met een bezige taak in de database draait herstelNaStart en deelt opnieuw uit', async () => {
  const basis = nieuweMap();
  const { repo, programmas } = maakRepo(basis);
  const serverData = path.join(basis, 'data');
  const eerste = await startServer(serverData);
  await fetch(eerste.base + '/api/settings', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ werkmap: repo, programmas }),
  });
  const gemaakt = await eerste.post('/api/taken', { opdracht: 'taak voor herstart' });
  assert.equal(gemaakt.status, 201);
  const id = gemaakt.data.taak.id;
  await eerste.stop();

  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(path.join(serverData, 'lola.db'));
  db.exec('PRAGMA busy_timeout = 5000;');
  db.prepare("UPDATE taken SET stand = 'bezig', uitvoerder = 'kilo' WHERE id = ?").run(id);
  db.close();

  const tweede = await startServer(serverData);
  try {
    let taken = (await tweede.get('/api/taken')).taken;
    assert.equal(taken.find((t: any) => t.id === id)?.stand, 'mislukt', 'herstelNaStart zette bezig op mislukt');
    const opnieuw = await tweede.post('/api/taken', { opdracht: 'taak na herstart' });
    assert.equal(opnieuw.status, 201);
    taken = (await tweede.get('/api/taken')).taken;
    for (let i = 0; i < 60 && taken.some((t: any) => t.stand === 'klaargezet' || t.stand === 'bezig'); i++) {
      await new Promise((ok) => setTimeout(ok, 50));
      taken = (await tweede.get('/api/taken')).taken;
    }
    assert.equal(taken.find((t: any) => t.opdracht === 'taak na herstart')?.stand, 'klaar');
  } finally {
    await tweede.stop();
  }
});
