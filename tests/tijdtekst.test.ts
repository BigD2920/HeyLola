import { test } from 'node:test';
import assert from 'node:assert/strict';
import { maakMeekijkenLijst as lijst, maakAntwoord } from '../src/meekijken.ts';
import type { Taak } from '../src/types.ts';

const nu = new Date('2026-01-03T12:00:00Z');
const tijd = (ms: number) => new Date(nu.getTime() - ms).toISOString();
const taak: Taak = {
  id: 'a', opdracht: 'controleer', stand: 'bezig', uitvoerder: 'Test',
  nakijker: null, pogingen: 1, gemaakt: tijd(5000), gewijzigd: tijd(1000), bewijs: null,
};
for (const [minuten, verwacht] of [
  [1, '1 minuut'], [2, '2 minuten'], [59, '59 minuten'],
  [60, '1 uur'], [1440, '1 dag'], [1500, '1 dag 1 uur'], [3000, '2 dagen 2 uur'],
] as const) {
  test('duur na ' + minuten + ' minuten', () => {
    const regel = lijst([{ ...taak, gewijzigd: tijd(minuten * 60000) }], [], nu).taken[0];
    assert.equal(regel.duurTekst, verwacht);
  });
}

for (const vraag of ['waar', 'wie'] as const) {
  test('één limietmelding bij ' + vraag, () => {
    const r = lijst([taak], [{
      naam: 'Pauzetest', toestand: 'op-pauze', verbruik: 1, maximum: 3, tot: null,
    }], nu);
    const antwoord = maakAntwoord(r, vraag);
    assert.equal(antwoord.match(/Pauzetest/g)?.length, 1);
    assert.match(antwoord, /Pauzetest zit zonder verbruik/);
  });
}
