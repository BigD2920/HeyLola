import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const map = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-gemini-'));
process.env.LOLA_DATA_DIR = map;
process.env.GEMINI_API_KEY = 'nep';
process.env.LOLA_AI_TIMEOUT_MS = '1500';

const echteFetch = globalThis.fetch;
after(() => {
  globalThis.fetch = echteFetch;
  try { fs.rmSync(map, { recursive: true, force: true }); } catch {}
});

test('de noodstop breekt ook de echte aanvraag naar Gemini af', { timeout: 20_000 }, async () => {
  let aanroepen = 0;
  let afgebroken = false;
  // Nagemaakt transport: er gaat niets het net op.
  globalThis.fetch = ((invoer: RequestInfo | URL, opties?: RequestInit) => {
    aanroepen++;
    const signaal = opties?.signal ?? (invoer instanceof Request ? invoer.signal : undefined);
    return new Promise<Response>((_ok, fout) => {
      signaal?.addEventListener('abort', () => { afgebroken = true; fout(new DOMException('gestopt', 'AbortError')); });
    });
  }) as typeof fetch;

  const { askModel, usableProviders, NoodstopError } = await import('../server/ai.ts');
  const { setKillSwitch } = await import('../server/db.ts');
  const gemini = usableProviders().find((p) => p.env_key === 'GEMINI_API_KEY')!;
  const vraag = askModel(gemini, { input: 'x', system: 'y' });
  setTimeout(() => setKillSwitch(true), 100);
  await assert.rejects(vraag, NoodstopError);
  await new Promise((ok) => setTimeout(ok, 200));
  setKillSwitch(false);
  assert.equal(aanroepen, 1);
  assert.equal(afgebroken, true);
});

test('een hangende Gemini stopt vanzelf na de tijdslimiet en gaat op pauze', { timeout: 20_000 }, async () => {
  let afgebroken = false;
  globalThis.fetch = ((invoer: RequestInfo | URL, opties?: RequestInit) => {
    const signaal = opties?.signal ?? (invoer instanceof Request ? invoer.signal : undefined);
    return new Promise<Response>((_ok, fout) => {
      signaal?.addEventListener('abort', () => { afgebroken = true; fout(new DOMException('gestopt', 'AbortError')); });
    });
  }) as typeof fetch;

  const { askModel, usableProviders } = await import('../server/ai.ts');
  const gemini = usableProviders().find((p) => p.env_key === 'GEMINI_API_KEY')!;
  await assert.rejects(askModel(gemini, { input: 'x', system: 'y' }), /geen antwoord binnen/);
  assert.equal(afgebroken, true);
  assert.equal(usableProviders().some((p) => p.model === gemini.model), false);
});
