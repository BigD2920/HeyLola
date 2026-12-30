import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { Taken } from '../server/taken.ts';
import type { Taak } from '../src/types.ts';
import { maakAntwoord, maakMeekijkenLijst, type MeekijkenLimiet } from '../src/meekijken.ts';

const NU = new Date('2026-12-29T12:00:00.000Z');

function zinnen(tekst: string): string[] {
  return tekst.split(/(?<=[.!?])\s+/).filter((z) => z.length > 0);
}

function nieuweTaken(): { db: DatabaseSync; taken: Taken } {
  const db = new DatabaseSync(':memory:');
  return { db, taken: new Taken(db) };
}

function maakTaak(
  taken: Taken,
  opdracht: string,
  stand: 'klaargezet' | 'bezig' | 'nakijken' | 'wacht-op-ja',
  uitvoerder: string | null = null,
  nakijker: string | null = null,
): Taak {
  if (stand === 'klaargezet') {
    return taken.maak(opdracht, { uitvoerder: uitvoerder ?? null, nakijker: nakijker ?? null });
  }
  const t = taken.maak(opdracht);
  if (stand === 'bezig') {
    taken.zet(t.id, 'bezig', { uitvoerder: uitvoerder ?? 'kilo' });
    if (nakijker) taken.zet(t.id, 'nakijken', { nakijker });
  } else if (stand === 'nakijken') {
    taken.zet(t.id, 'bezig', { uitvoerder: uitvoerder ?? 'kilo' });
    taken.zet(t.id, 'nakijken', { nakijker: nakijker ?? 'opencode' });
  } else if (stand === 'wacht-op-ja') {
    taken.zet(t.id, 'wacht-op-ja', { uitvoerder: uitvoerder ?? 'kilo' });
  }
  return taken.haal(t.id) as Taak;
}

function maakTaakMetTijd(
  opdracht: string,
  stand: 'bezig' | 'nakijken',
  uitvoerder: string,
  nakijker: string | null,
  gewijzigd: string,
): Taak {
  const map = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-7-tijd-'));
  const db = new DatabaseSync(path.join(map, 'taken.db'));
  const taken = new Taken(db);
  const t = maakTaak(taken, opdracht, stand, uitvoerder, nakijker);
  db.prepare('UPDATE taken SET gewijzigd = ? WHERE id = ?').run(gewijzigd, t.id);
  const resultaat = taken.haal(t.id) as Taak;
  db.close();
  fs.rmSync(map, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  return resultaat;
}

test('leeg: geen taken, geen limieten en een antwoord van hoogstens drie zinnen', () => {
  const lijst = maakMeekijkenLijst([], [], NU);
  assert.equal(lijst.leeg, true);
  assert.equal(lijst.taken.length, 0);
  assert.equal(lijst.wachtOpGebruiker.length, 0);
  assert.equal(lijst.limieten.length, 0);
  assert.equal(lijst.zonderVerbruik.length, 0);

  for (const vraag of ['wie', 'waar'] as const) {
    const antwoord = maakAntwoord(lijst, vraag);
    assert.match(antwoord, /geen taak/i);
    assert.ok(zinnen(antwoord).length <= 3, antwoord);
  }
});

test('1 taak: uitvoerder, stand, nakijker en hoelang', () => {
  const t = maakTaakMetTijd('schrijf een test', 'nakijken', 'kilo', 'opencode', '2026-12-29T11:00:00.000Z');

  const lijst = maakMeekijkenLijst([t], [], NU);
  assert.equal(lijst.leeg, false);
  assert.equal(lijst.taken.length, 1);
  const regel = lijst.taken[0];
  assert.equal(regel.uitvoerder, 'kilo');
  assert.equal(regel.nakijker, 'opencode');
  assert.equal(regel.stand, 'nakijken');
  assert.equal(regel.standLabel, 'Nakijken');
  assert.equal(regel.opGebruiker, false);
  assert.match(regel.duurTekst, /uur|minuut|onbekend/);
  assert.equal(regel.duurMs, 3_600_000);

  const antwoord = maakAntwoord(lijst, 'wie');
  assert.match(antwoord, /kilo/);
  assert.equal(regel.nakijker, 'opencode');
  assert.ok(zinnen(antwoord).length <= 3, antwoord);
});

test('een taak in de wachtrij wordt noemd en "waar" blijft bij het wachten', () => {
  const { taken } = nieuweTaken();
  const t = maakTaak(taken, 'maak een testtaak', 'klaargezet', 'kilo');
  const lijst = maakMeekijkenLijst([t], [], NU);
  assert.equal(lijst.wachtOpGebruiker.length, 0);
  assert.equal(lijst.taken[0].stand, 'klaargezet');

  const wie = maakAntwoord(lijst, 'wie');
  assert.match(wie, /In de wachtrij/);
  assert.match(wie, /maak een testtaak/);
  assert.ok(zinnen(wie).length <= 3, wie);

  const waar = maakAntwoord(lijst, 'waar');
  assert.match(waar, /Er wacht niets op jouw ja/);
  assert.doesNotMatch(waar, /In de wachtrij|Aan het werk/);
});

test('200 taken: alle regels, de juiste volgorde en een kort antwoord', () => {
  const { taken } = nieuweTaken();
  for (let i = 0; i < 200; i++) {
    const stand = i % 4 === 0 ? 'bezig' : i % 4 === 1 ? 'wacht-op-ja' : i % 4 === 2 ? 'nakijken' : 'klaargezet';
    maakTaak(taken, `taak ${String(i).padStart(3, '0')}`, stand, i % 2 === 0 ? 'kilo' : 'opencode');
  }

  const lijst = maakMeekijkenLijst(taken.lijst(), [], NU);
  assert.equal(lijst.taken.length, 200);
  assert.equal(new Set(lijst.taken.map((r) => r.id)).size, 200);
  assert.equal(lijst.wachtOpGebruiker.length, 50);
  assert.equal(lijst.taken[0].stand, 'wacht-op-ja');
  assert.equal(lijst.taken.filter((r) => r.stand === 'wacht-op-ja').length, 50);
  assert.ok(lijst.taken.slice(0, 50).every((r) => r.stand === 'wacht-op-ja'));

  const antwoord = maakAntwoord(lijst, 'wie');
  assert.ok(zinnen(antwoord).length <= 3, antwoord);
  assert.match(antwoord, /kilo|opencode/);
});

test('een AI zonder verbruik staat in de limieten en in het antwoord', () => {
  const limieten: MeekijkenLimiet[] = [
    { naam: 'kilo', toestand: 'op-pauze', verbruik: 7, maximum: 7, tot: '2026-12-29T18:00:00.000Z' },
    { naam: 'opencode', toestand: 'beschikbaar', verbruik: 1, maximum: 20, tot: null },
  ];

  const lijst = maakMeekijkenLijst([], limieten, NU);
  assert.equal(lijst.limieten.length, 2);
  assert.equal(lijst.zonderVerbruik.length, 1);
  assert.equal(lijst.zonderVerbruik[0].naam, 'kilo');
  assert.equal(lijst.zonderVerbruik[0].zonderVerbruik, true);
  assert.equal(lijst.leeg, false);

  for (const vraag of ['wie', 'waar'] as const) {
    const antwoord = maakAntwoord(lijst, vraag);
    assert.match(antwoord, /kilo/);
    assert.ok(zinnen(antwoord).length <= 3, antwoord);
  }
});

test('Lola antwoordt op "Wie doet wat?" zonder AI-aanroep, ook zonder sleutel', async () => {
  const map = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-7-'));
  process.env.LOLA_DATA_DIR = map;
  for (const sleutel of ['GEMINI_API_KEY', 'GROQ_API_KEY', 'OPENROUTER_API_KEY']) {
    delete process.env[sleutel];
  }

  let db: DatabaseSync | null = null;
  try {
    const { handleChatTurn } = await import('../server/lola.ts');
    const dbModule = await import('../server/db.ts');
    db = dbModule.db;
    const { Taken } = await import('../server/taken.ts');
    const taken = new Taken(db);

    const bezig = taken.maak('wie doet wat-test');
    taken.zet(bezig.id, 'bezig', { uitvoerder: 'kilo' });
    const wacht = taken.maak('waar wacht je op-test');
    taken.zet(wacht.id, 'wacht-op-ja', { uitvoerder: 'opencode' });

    const wie = await handleChatTurn('sessie-test', 'Wie doet wat?');
    assert.equal(wie.assistantMessage.role, 'assistant');
    assert.match(wie.assistantMessage.content, /kilo/);
    assert.doesNotMatch(wie.assistantMessage.content, /geen AI gekoppeld/i);

    const waar = await handleChatTurn('sessie-test', 'Waar wacht je op?');
    assert.match(waar.assistantMessage.content, /waar wacht je op-test/);
    assert.ok(zinnen(waar.assistantMessage.content).length <= 3, waar.assistantMessage.content);
  } finally {
    try {
      db?.close();
    } catch {
      // de database is al gesloten
    }
    fs.rmSync(map, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});

const serverProces: ChildProcess[] = [];
const serverMappen: string[] = [];

after(() => {
  for (const proces of serverProces) proces.kill();
  for (const map of serverMappen) {
    try {
      fs.rmSync(map, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    } catch {
      // Windows houdt een open database even vast
    }
  }
});

async function vrijePoort(): Promise<number> {
  const server = http.createServer();
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const { port } = server.address() as AddressInfo;
  await new Promise<void>((ok) => server.close(() => ok()));
  return port;
}

async function startServer(dataDir: string) {
  const port = await vrijePoort();
  const child = spawn(process.execPath, [path.join(ROOT, 'node_modules/tsx/dist/cli.mjs'), 'server.ts', '--productie'], {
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
  serverProces.push(child);
  let log = '';
  child.stdout.on('data', (d) => {
    log += String(d);
  });
  child.stderr.on('data', (d) => {
    log += String(d);
  });
  await new Promise<void>((ok, faal) => {
    child.stdout.on('data', (d) => {
      if (String(d).includes('draait op')) ok();
    });
    child.on('exit', (code) => faal(new Error(`server stopte met ${code}: ${log}`)));
  });
  const base = `http://127.0.0.1:${port}`;
  return {
    base,
    log: () => log,
    get: async (p: string) => (await fetch(base + p)).json(),
    post: async (p: string, body: unknown = {}) => {
      const res = await fetch(base + p, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      return { status: res.status, data: await res.json() };
    },
    stop: async () => {
      child.kill();
      await new Promise<void>((ok) => child.once('exit', () => ok()));
    },
  };
}

const ROOT = path.resolve(import.meta.dirname, '..');

test('via de echte server: /api/meekijken en "Wie doet wat?" zonder AI', async () => {
  const basis = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-7-server-'));
  serverMappen.push(basis);
  const lola = await startServer(path.join(basis, 'data'));
  try {
    const gemaakt = await lola.post('/api/taken', {
      opdracht: 'maak een testtaak',
      uitvoerder: 'kilo',
    });
    assert.equal(gemaakt.status, 201, JSON.stringify(gemaakt.data));
    assert.ok(gemaakt.data.taak?.id);

    const lijst = await lola.get('/api/meekijken');
    assert.ok(Array.isArray(lijst.taken));
    assert.ok(Array.isArray(lijst.limieten));
    assert.ok(
      lijst.taken.some((t: { opdracht: string }) => t.opdracht === 'maak een testtaak'),
      JSON.stringify(lijst.taken)
    );

    const antwoord = await lola.post('/api/chat', { prompt: 'Wie doet wat?' });
    assert.equal(antwoord.status, 200, JSON.stringify(antwoord.data));
    assert.match(antwoord.data.assistantMessage.content, /maak een testtaak/);
    assert.doesNotMatch(antwoord.data.assistantMessage.content, /geen AI gekoppeld/i);
    assert.ok(zinnen(antwoord.data.assistantMessage.content).length <= 3);

    const gewoneVraag = await lola.post('/api/chat', { prompt: 'Hoi' });
    assert.equal(gewoneVraag.status, 500);
    assert.match(gewoneVraag.data.error, /geen AI gekoppeld/);
  } finally {
    await lola.stop();
  }
});