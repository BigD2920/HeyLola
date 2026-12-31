import assert from 'node:assert/strict';
import { test } from 'node:test';
import { tabel, voerUit } from '../scripts/stress.ts';

test('stresstest: bezette poort geeft een duidelijke stop, de tabel toont het', async () => {
  const [u] = await voerUit(['poort bezet']);
  assert.equal(u.gemeten, 'stopt met duidelijke melding');
  assert.equal(u.geslaagd, true);
  assert.match(tabel([u]), /\| poort bezet \| .* \| ja \|/);
});

test('stresstest: een gezakte proef staat als NEE in de tabel', () => {
  assert.match(tabel([{ proef: 'x', verwacht: 'a', gemeten: 'b', geslaagd: false }]), /\| x \| a \| b \| NEE \|/);
});
