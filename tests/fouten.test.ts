import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { foutAfhandeling, vangAsync } from '../server/fouten';

test('een async-fout geeft een 500 zonder interne tekst in plaats van te blijven hangen', async () => {
  const app = express();
  vangAsync(app);
  app.get('/kapot', async () => {
    await Promise.resolve();
    throw new Error('database token=abc123 kapot');
  });
  app.use(foutAfhandeling);
  const s = app.listen(0, '127.0.0.1');
  await new Promise((ok) => s.once('listening', ok));
  const gelogd: string[] = [];
  const oud = console.error;
  console.error = (...a: unknown[]) => void gelogd.push(a.join(' '));
  try {
    const { port } = s.address() as { port: number };
    const r = await fetch(`http://127.0.0.1:${port}/kapot`, { signal: AbortSignal.timeout(3000) });
    assert.equal(r.status, 500);
    assert.ok(!(await r.text()).includes('database'));
    assert.ok(!gelogd.join(' ').includes('abc123'));
  } finally {
    console.error = oud;
    s.close();
  }
});
