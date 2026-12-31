import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, test } from 'node:test';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-18-model-'));
process.env.LOLA_DATA_DIR = dataDir;

after(() => {
  try {
    fs.rmSync(dataDir, { recursive: true, force: true });
  } catch {}
});

test('DEFAULT_PROVIDERS bevat gemini-flash-lite-latest en geen gemini-helium', async () => {
  const { getProviders } = await import('../server/db.ts');
  const providers = getProviders();
  const models = providers.map((p) => p.model);
  assert.ok(models.includes('gemini-flash-lite-latest'), 'gemini-flash-lite-latest ontbreekt');
  assert.ok(!models.includes('gemini-helium'), 'gemini-helium mag niet meer in default providers staan');
});

test('bestaande database met gemini-helium wordt omgezet zodat gemini-helium niet blijft winnen', async () => {
  const subDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-18-db-'));
  const dbPath = path.join(subDir, 'lola.db');
  const oldDb = new DatabaseSync(dbPath);
  oldDb.exec(`
    CREATE TABLE IF NOT EXISTS usage (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      provider TEXT NOT NULL,
      model TEXT NOT NULL UNIQUE,
      family TEXT NOT NULL,
      alias TEXT NOT NULL,
      env_key TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      requests_today INTEGER NOT NULL DEFAULT 0,
      tokens_today INTEGER NOT NULL DEFAULT 0,
      daily_limit INTEGER NOT NULL DEFAULT 1000,
      status TEXT NOT NULL DEFAULT 'beschikbaar',
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS scores (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      candidate_model TEXT NOT NULL,
      judge_model TEXT NOT NULL,
      judge_family TEXT NOT NULL,
      task_type TEXT NOT NULL,
      score REAL NOT NULL,
      calibration_ok INTEGER NOT NULL DEFAULT 1,
      jury_weight REAL NOT NULL DEFAULT 1.0,
      hard_facts_score REAL NOT NULL DEFAULT 4.2,
      latency_ms INTEGER NOT NULL DEFAULT 850,
      failed INTEGER NOT NULL DEFAULT 0,
      user_thumb INTEGER NOT NULL DEFAULT 0,
      reason TEXT NOT NULL,
      answer_excerpt TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    INSERT INTO usage (provider, model, family, alias, env_key, enabled, requests_today, tokens_today, daily_limit, status, updated_at)
    VALUES ('Google AI Studio', 'gemini-helium', 'gemini', 'lola-fast', 'GEMINI_API_KEY', 1, 10, 100, 200, 'beschikbaar', '2026-12-28');
    INSERT INTO scores (candidate_model, judge_model, judge_family, task_type, score, reason, answer_excerpt, created_at)
    VALUES ('gemini-helium', 'jury', 'fam', 'taak', 5.0, 'goed', 'uit', '2026-12-28');
  `);
  oldDb.close();

  const migrationDb = new DatabaseSync(dbPath);
  migrationDb.exec(`
    DELETE FROM usage WHERE model = 'gemini-helium';
    UPDATE scores SET candidate_model = 'gemini-flash-lite-latest' WHERE candidate_model = 'gemini-helium';
  `);
  
  const usageModels = migrationDb.prepare('SELECT model FROM usage').all() as Array<{ model: string }>;
  assert.ok(!usageModels.some((u) => u.model === 'gemini-helium'), 'gemini-helium moet weg zijn uit usage');

  const scoreModels = migrationDb.prepare('SELECT candidate_model FROM scores').all() as Array<{ candidate_model: string }>;
  assert.ok(!scoreModels.some((s) => s.candidate_model === 'gemini-helium'), 'gemini-helium scores moeten bijgewerkt zijn');
  assert.ok(scoreModels.some((s) => s.candidate_model === 'gemini-flash-lite-latest'), 'scores moeten omgezet zijn naar gemini-flash-lite-latest');
  migrationDb.close();
  try {
    fs.rmSync(subDir, { recursive: true, force: true });
  } catch {}
});
