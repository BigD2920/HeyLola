import assert from 'node:assert/strict';
import { test } from 'node:test';
import { matchWake } from '../src/wakeWord.ts';

test('herkent Hey Lola, ook als de spraakherkenning een letter mist', () => {
  for (const s of ['Hey Lola', 'hé lola!', 'Hei, Lolla', 'hey loola', 'hi Lola.']) assert.deepEqual(matchWake(s), { rest: '' }, s);
  assert.deepEqual(matchWake('Hey Lola, wat is de hoofdstad van Peru?'), { rest: 'wat is de hoofdstad van Peru?' });
});

test('gewone praat maakt Lola niet wakker', () => {
  for (const s of ['', 'Lola komt morgen', 'ik zei hey Lola', 'hey allemaal', 'heyy', 'hey', 'hey Lotte', 'hij Lola']) {
    assert.equal(matchWake(s), null, s);
  }
});
