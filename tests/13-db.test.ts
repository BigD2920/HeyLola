import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-13-db-'));
process.env.LOLA_DATA_DIR = dataDir;

after(() => {
  try {
    fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  } catch {}
});

test('de echte database uit server/db.ts wacht tot 5000 ms op een vergrendelde database', async () => {
  const { db } = await import('../server/db.ts');
  const rij = db.prepare('PRAGMA busy_timeout').get() as Record<string, unknown> | undefined;
  const timeout = Number(rij ? Object.values(rij)[0] : NaN);
  assert.equal(timeout, 5000);
});
