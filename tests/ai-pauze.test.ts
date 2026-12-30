import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseJsonObject, pauzeMinuten } from '../server/ai.ts';

test('pauzeMinuten: limiet zonder Retry-After geeft 15 minuten', () => {
  assert.equal(pauzeMinuten(429), 15);
});

test('pauzeMinuten: limiet met Retry-After rondt omhoog af en begrenst op 60', () => {
  assert.equal(pauzeMinuten(429, 90), 2);
  assert.equal(pauzeMinuten(429, 5), 1);
  assert.equal(pauzeMinuten(429, 99_999), 60);
});

test('pauzeMinuten: foute sleutel 15 minuten, losse storing 1 minuut', () => {
  assert.equal(pauzeMinuten(401), 15);
  assert.equal(pauzeMinuten(503), 1);
  assert.equal(pauzeMinuten(undefined), 1);
});

test('parseJsonObject leest een object uit een codeblok en weigert een lijst', () => {
  assert.deepEqual(parseJsonObject('tekst ```json\n{"a":1}\n``` einde'), { a: 1 });
  assert.equal(parseJsonObject('[1,2]'), null);
  assert.equal(parseJsonObject('geen json'), null);
});
