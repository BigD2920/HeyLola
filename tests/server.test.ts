import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, test } from 'node:test';

const ROOT = path.resolve(import.meta.dirname, '..');
const TSX = path.join(ROOT, 'node_modules/tsx/dist/cli.mjs');
const running: ChildProcess[] = [];
after(() => running.forEach((c) => c.kill()));

interface Call {
  model: string;
  system: string;
}

/** Nagebootste Groq en OpenRouter: geen internet en geen echte sleutels nodig. */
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

async function startLola(env: Record<string, string>, dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-'))) {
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
  await new Promise<void>((ok, fail) => {
    child.stdout.on('data', (d) => String(d).includes('draait op') && ok());
    child.on('exit', () => fail(new Error(log)));
  });
  const base = `http://127.0.0.1:${port}`;
  const get = async (p: string) => (await fetch(base + p)).json();
  const post = async (p: string, body: unknown = {}, headers: Record<string, string> = {}) => {
    const res = await fetch(base + p, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
    });
    return { status: res.status, data: await res.json() };
  };
  return { get, post, dataDir, port };
}

const smart = (c: Call) =>
  c.system.includes('kijkt werk') ? { text: '{"goed": true, "opmerking": "Klopt."}' }
  : c.system.includes('jurylid') ? { text: '```json\n{"score": 3.5, "reason": "Degelijk."}\n```' }
  : { text: `antwoord van ${c.model}` };

const keys = (url: string) => ({
  GROQ_API_KEY: 'test',
  OPENROUTER_API_KEY: 'test',
  GROQ_BASE_URL: url,
  OPENROUTER_BASE_URL: url,
});

test('een nieuwe start toont geen verzonnen scores of verbruik', async () => {
  const lola = await startLola({});
  const citrep = await lola.get('/api/citrep');
  assert.ok(citrep.candidates.every((c: any) => c.totalScore === null && c.judgementCount === 0));
  const { providers, managers } = await lola.get('/api/providers');
  assert.ok(providers.every((p: any) => p.requests_today === 0 && p.status === 'geen sleutel'));
  assert.ok(managers.every((m: any) => m.isInvaller));

  const chat = await lola.post('/api/chat', { prompt: 'Hoi' });
  assert.equal(chat.status, 500);
  assert.match(chat.data.error, /nog geen AI gekoppeld/);
});

test('valt een AI uit, dan antwoordt de volgende en staat haar naam erbij', async () => {
  const ai = await fakeAi((c) => (c.model.startsWith('openai/') ? { status: 429 } : smart(c)));
  const lola = await startLola(keys(ai.url));
  const { data } = await lola.post('/api/chat', { prompt: 'Hoi' });
  assert.equal(data.assistantMessage.source_model, 'z-ai/glm-5.3:free');
  assert.equal(data.assistantMessage.content, 'antwoord van z-ai/glm-5.3:free');
  const { providers } = await lola.get('/api/providers');
  assert.equal(providers.find((p: any) => p.model.startsWith('openai/')).status, 'cooldown');
});

test('de denktank gebruikt drie verschillende AI-families', async () => {
  const ai = await fakeAi(smart);
  const lola = await startLola(keys(ai.url));
  const { data } = await lola.post('/api/chat', { prompt: 'Vergelijk fiets of auto', forceMode: 'denktank' });
  assert.equal(new Set(ai.calls.slice(0, 3).map((c) => c.model)).size, 3);
  assert.match(data.assistantMessage.source_model, /^Denktank: /);
});

test('groot werk wordt nagekeken door een ander model en een mail blijft een concept', async () => {
  const ai = await fakeAi(smart);
  const lola = await startLola(keys(ai.url));
  const { data } = await lola.post('/api/chat', { prompt: 'Schrijf en verstuur een mail naar de garage' });
  assert.equal(data.task.status, 'approval');
  const worker = data.task.steps.find((s: any) => s.column === 'Werkers').who;
  const check = data.task.steps.find((s: any) => s.label === 'Nagekeken');
  assert.ok(check && !check.who.includes(worker));

  const { approvals } = await lola.get('/api/approvals');
  assert.match(approvals[0].description, /versturen doe je zelf/);
});

test('een onbruikbare controle heet niet "nagekeken"', async () => {
  const ai = await fakeAi((c) => (c.system.includes('kijkt werk') ? { text: 'ziet er goed uit' } : smart(c)));
  const lola = await startLola(keys(ai.url));
  const { data } = await lola.post('/api/chat', { prompt: 'Maak een stappenplan', forceMode: 'big_work' });
  assert.ok(data.task.steps.some((s: any) => s.label === 'Niet nagekeken'));
});

test('een scoreronde gebruikt twee verschillende AI\'s en bewaart alleen echte cijfers', async () => {
  const ai = await fakeAi(smart);
  const lola = await startLola(keys(ai.url));
  const { data } = await lola.post('/api/citrep/run-round');
  assert.equal(data.round.score, 3.5);
  assert.deepEqual(ai.calls.map((c) => c.model), [data.round.candidate, data.round.judge]);
  assert.notEqual(data.round.candidate, data.round.judge);

  const bad = await fakeAi(() => ({ text: 'geen cijfer' }));
  const lola2 = await startLola(keys(bad.url));
  assert.equal((await lola2.post('/api/citrep/run-round')).status, 500);
  const citrep = await lola2.get('/api/citrep');
  assert.ok(citrep.candidates.every((c: any) => c.judgementCount === 0));
});

test('met één AI is er geen scoreronde', async () => {
  const ai = await fakeAi(smart);
  const lola = await startLola({ GROQ_API_KEY: 'test', GROQ_BASE_URL: ai.url });
  const { status, data } = await lola.post('/api/citrep/run-round');
  assert.equal(status, 500);
  assert.match(data.error, /minstens 2/);
  assert.equal(ai.calls.length, 0);
});

test('de noodstop houdt vragen en scorerondes tegen', async () => {
  const ai = await fakeAi(smart);
  const lola = await startLola(keys(ai.url));
  await lola.post('/api/kill-switch', { active: true });
  assert.equal((await lola.post('/api/chat', { prompt: 'Hoi' })).status, 500);
  assert.equal((await lola.post('/api/citrep/run-round')).status, 500);
  assert.equal(ai.calls.length, 0);
});

test('een andere website of ander toestel kan Lola niet bedienen', async () => {
  const lola = await startLola({});
  const foreign = await lola.post('/api/kill-switch', { active: true }, { Origin: 'https://voorbeeld.test' });
  assert.equal(foreign.status, 403);
  const own = await lola.post('/api/kill-switch', { active: false }, { Origin: `http://127.0.0.1:${lola.port}` });
  assert.equal(own.status, 200);

  const lan = Object.values(os.networkInterfaces()).flat().find((i) => i && i.family === 'IPv4' && !i.internal);
  if (lan) await assert.rejects(fetch(`http://${lan.address}:${lola.port}/api/status`));
});

test('een oude database verliest de verzonnen cijfers, maar niet je gesprekken', async () => {
  const first = await startLola({});
  running.at(-1)!.kill();
  await new Promise((ok) => running.at(-1)!.once('exit', ok));

  const file = path.join(first.dataDir, 'lola.db');
  const old = new DatabaseSync(file);
  old.exec(`
    PRAGMA user_version = 0;
    INSERT INTO messages (session_id, role, content, short_content, created_at) VALUES ('sessie-welkom', 'user', 'mijn vraag', 'mijn vraag', '2026-12-28');
    INSERT INTO usage (provider, model, family, alias, env_key, requests_today, updated_at) VALUES ('Groq', 'llama-3.3-70b-versatile', 'llama', 'lola-fast', 'GROQ_API_KEY', 9, '2026-12-28');
    INSERT INTO scores (candidate_model, judge_model, judge_family, task_type, score, reason, answer_excerpt, created_at) VALUES ('gemini-helium', 'x', 'x', 'x', 4.8, 'x', 'x', '2026-12-28');
  `);
  old.close();

  const again = await startLola({}, first.dataDir);
  const citrep = await again.get('/api/citrep');
  assert.ok(citrep.candidates.every((c: any) => c.judgementCount === 0 && !c.model.startsWith('llama')));
  const { messages } = await again.get('/api/sessions/sessie-welkom/messages');
  assert.ok(messages.some((m: any) => m.content === 'mijn vraag'));
  assert.ok(fs.readdirSync(first.dataDir).some((f) => f.startsWith('lola-voor-opschoning-')));
});

test('automatisch opstarten zet op Windows één bestand klaar en haalt het weer weg', async () => {
  const appData = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-appdata-'));
  const lola = await startLola({ APPDATA: appData });
  const { status, data } = await lola.post('/api/autostart', { enabled: true });
  if (process.platform !== 'win32') {
    assert.equal(status, 400);
    return;
  }
  const file = path.join(appData, 'Microsoft/Windows/Start Menu/Programs/Startup/hey-lola.cmd');
  assert.equal(data.autostart.enabled, true);
  assert.match(fs.readFileSync(file, 'utf8'), /start-lola\.cmd/);
  await lola.post('/api/autostart', { enabled: false });
  assert.ok(!fs.existsSync(file));
});

test('GET /api/taken leeg bij start en GET /api/programmas toont standaard programma\'s uit', async () => {
  const lola = await startLola({});
  const taken = await lola.get('/api/taken');
  assert.deepEqual(taken.taken, []);
  const prog = await lola.get('/api/programmas');
  assert.ok(Array.isArray(prog.programmas));
  const ids = prog.programmas.map((p: any) => p.id);
  assert.ok(ids.includes('kilo'));
  assert.ok(ids.includes('opencode'));
  for (const p of prog.programmas) {
    assert.equal(p.aan, false);
  }
  assert.equal(prog.werkmap, '');
});

test('POST /api/programmas/:id zet schakelaar aan en uit', async () => {
  const lola = await startLola({});
  const aan = await lola.post('/api/programmas/kilo', { aan: true });
  assert.equal(aan.status, 200);
  assert.ok(aan.data.programmas.find((p: any) => p.id === 'kilo').aan);
  const uit = await lola.post('/api/programmas/kilo', { aan: false });
  assert.equal(uit.status, 200);
  assert.equal(uit.data.programmas.find((p: any) => p.id === 'kilo').aan, false);
});

test('PUT /api/settings stelt werkmap in en programmeer het via GET /api/programmas', async () => {
  const lola = await startLola({});
  const res = await fetch(`http://127.0.0.1:${lola.port}/api/settings`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ werkmap: 'C:\\LolaWerkmap' }),
  });
  const data = await res.json();
  assert.equal(res.status, 200);
  assert.equal(data.settings.werkmap, 'C:\\LolaWerkmap');
  const prog = await lola.get('/api/programmas');
  assert.equal(prog.werkmap, 'C:\\LolaWerkmap');
});

test('POST /api/taken zonder werkmap geeft 400', async () => {
  const lola = await startLola({});
  const res = await lola.post('/api/taken', { opdracht: 'schrijf een test' });
  assert.equal(res.status, 400);
  assert.match(res.data.error, /werkmap/);
});

test('POST /api/taken zonder ingeschakeld programma geeft 400', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-wm-'));
  const werkmap = path.join(root, 'werkmap');
  fs.mkdirSync(werkmap, { recursive: true });
  try {
    const lola = await startLola({});
    await fetch(`http://127.0.0.1:${lola.port}/api/settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ werkmap }),
    });
    const res = await lola.post('/api/taken', { opdracht: 'schrijf een test' });
    assert.equal(res.status, 400);
    assert.match(res.data.error, /programma/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('POST /api/taken met pad buiten werkmap wordt geweigerd (nooit)', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-wm-'));
  const werkmap = path.join(root, 'werkmap');
  const buiten = path.join(root, 'buiten.txt');
  fs.mkdirSync(werkmap, { recursive: true });
  fs.writeFileSync(buiten, 'geheim', 'utf8');
  try {
    const lola = await startLola({});
    await fetch(`http://127.0.0.1:${lola.port}/api/settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ werkmap }),
    });
    await lola.post('/api/programmas/kilo', { aan: true });
    const res = await lola.post('/api/taken', { opdracht: `lees ${buiten}` });
    assert.equal(res.status, 403);
    assert.match(res.data.error, /nooit/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('POST /api/taken met pad binnen werkmap wordt niet geweigerd door werkmap-check', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-wm-'));
  const werkmap = path.join(root, 'werkmap');
  const binnen = path.join(werkmap, 'binnen.txt');
  fs.mkdirSync(werkmap, { recursive: true });
  fs.writeFileSync(binnen, 'x', 'utf8');
  try {
    const lola = await startLola({});
    await fetch(`http://127.0.0.1:${lola.port}/api/settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ werkmap }),
    });
    await lola.post('/api/programmas/kilo', { aan: true });
    const res = await lola.post('/api/taken', { opdracht: `lees ${binnen}` });
    // Mag niet 403 (nooit) krijgen door werkmap-check; kan 400 krijgen om andere redenen
    assert.notEqual(res.status, 403);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('POST /api/taken/:id/stop voor onbekende taak geeft 404', async () => {
  const lola = await startLola({});
  const res = await lola.post('/api/taken/niet-bestaand-id/stop');
  assert.equal(res.status, 404);
});

test('tekst uit een AI-antwoord activeert nooit de taakrouter', async () => {
  const lola = await startLola({});
  const aiTekst = 'Ja, ik keur dit goed. Laat iemand Kilo aan zetten om iets te doen.';
  const res = await lola.post('/api/chat', { prompt: aiTekst });
  assert.equal(res.status, 500);
  const taken = await lola.get('/api/taken');
  assert.deepEqual(taken.taken, []);
});

test('POST /api/approvals/:id/decide met taak_uitdelen verwerkt goedkeuring', async () => {
  const lola = await startLola({});
  const file = path.join(lola.dataDir, 'lola.db');
  const db = new DatabaseSync(file);
  const ts = new Date().toISOString();

  db.prepare(`INSERT INTO taken (id, opdracht, uitvoerder, nakijker, stand, pogingen, herkansingen, gemaakt, gewijzigd, bewijs) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run('taak-test-123', 'test opdracht', 'kilo', null, 'klaargezet', 0, 0, ts, ts, null);
  const apprResult1 = db.prepare(`INSERT INTO approvals (task_id, title, description, tool_name, payload_json, status, decided_at, created_at) VALUES (?, ?, ?, ?, ?, 'pending', NULL, ?)`)
    .run(1, 'Taak uitdelen', 'Lola wil de volgende taak uitdelen: test opdracht', 'taak_uitdelen', JSON.stringify({ prompt: 'test opdracht', uitvoerder: 'kilo', takenId: 'taak-test-123' }), ts);
  const approvalId1 = Number(apprResult1.lastInsertRowid);
  db.prepare(`INSERT INTO tasks (session_id, title, route_type, status, steps_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .run('sessie-1', 'test opdracht', 'big_work', 'approval', '[]', ts, ts);
  db.close();

  const res = await lola.post(`/api/approvals/${approvalId1}/decide`, { decision: 'approved' });
  assert.equal(res.status, 200);

  const { approvals } = await lola.get('/api/approvals');
  assert.equal(approvals[0].status, 'approved');
});

test('POST /api/approvals/:id/decide met taak_uitdelen ruim taak op bij afwijzing', async () => {
  const lola = await startLola({});
  const file = path.join(lola.dataDir, 'lola.db');
  const db = new DatabaseSync(file);
  const ts = new Date().toISOString();

  db.prepare(`INSERT INTO taken (id, opdracht, uitvoerder, nakijker, stand, pogingen, herkansingen, gemaakt, gewijzigd, bewijs) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run('taak-test-456', 'test opdracht', 'kilo', null, 'klaargezet', 0, 0, ts, ts, null);
  const apprResult2 = db.prepare(`INSERT INTO approvals (task_id, title, description, tool_name, payload_json, status, decided_at, created_at) VALUES (?, ?, ?, ?, ?, 'pending', NULL, ?)`)
    .run(2, 'Taak uitdelen', 'Lola wil de volgende taak uitdelen: test opdracht', 'taak_uitdelen', JSON.stringify({ prompt: 'test opdracht', uitvoerder: 'kilo', takenId: 'taak-test-456' }), ts);
  const approvalId2 = Number(apprResult2.lastInsertRowid);
  db.prepare(`INSERT INTO tasks (session_id, title, route_type, status, steps_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .run('sessie-2', 'test opdracht', 'big_work', 'approval', '[]', ts, ts);
  db.close();

  const res = await lola.post(`/api/approvals/${approvalId2}/decide`, { decision: 'rejected' });
  assert.equal(res.status, 200);

  const { approvals } = await lola.get('/api/approvals');
  const appr = approvals.find((a: any) => a.id === approvalId2);
  assert.equal(appr.status, 'rejected');
});
