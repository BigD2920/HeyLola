import assert from 'node:assert/strict';
import test from 'node:test';
import { magRonde, volgendeControle } from '../server/rondes.ts';
import type { RondeStand } from '../server/rondes.ts';

function stand(over: Partial<RondeStand> = {}): RondeStand {
  return {
    schakelaar: true,
    dag: '2026-12-28',
    rondesVandaag: 0,
    laatsteVraag: null,
    bruikbareFamilies: 2,
    noodstop: false,
    rondeBezig: false,
    ...over,
  };
}

function lokaal(jaar: number, maand: number, dag: number, uur: number, minuut = 0): Date {
  return new Date(jaar, maand - 1, dag, uur, minuut, 0, 0);
}

function gelijkeTijd(actual: Date | null, verwacht: Date): void {
  assert.ok(actual, 'er moet een tijd zijn');
  assert.equal(actual.getTime(), verwacht.getTime());
}

test('laatsteVraag precies 5 minuten na vraag mag', () => {
  const vraag = lokaal(2026, 12, 28, 12, 0);
  const nu = new Date(vraag.getTime() + 5 * 60_000);
  const s = stand({ laatsteVraag: vraag });
  assert.equal(magRonde(nu, s).mag, true);
});

test('volgendeControle na 5-minuten wacht, nog voor 07:00, schuift door naar 07:00', () => {
  const vraag = lokaal(2026, 12, 28, 2, 0);
  const nu = lokaal(2026, 12, 28, 6, 30);
  const s = stand({ laatsteVraag: vraag });
  gelijkeTijd(volgendeControle(nu, s), lokaal(2026, 12, 28, 7, 0));
});

test('eerste voorwaarde wint: schakelaar false én rondeBezig true', () => {
  const nu = lokaal(2026, 12, 28, 12, 0);
  const s = stand({ schakelaar: false, rondeBezig: true });
  const beslissing = magRonde(nu, s);
  assert.equal(beslissing.mag, false);
  assert.ok(beslissing.reden.includes('schakelaar'), 'reden moet over de schakelaar gaan');
});

test('magRonde with exactly 3 bruikbareFamilies toestaat', () => {
  const nu = lokaal(2026, 12, 28, 12, 0);
  const s = stand({ bruikbareFamilies: 3 });
  assert.equal(magRonde(nu, s).mag, true);
});

test('noodstop wint boven lage familien (1)', () => {
  const nu = lokaal(2026, 12, 28, 12, 0);
  const s = stand({ noodstop: true, bruikbareFamilies: 1 });
  const beslissing = magRonde(nu, s);
  assert.equal(beslissing.mag, false);
  assert.ok(beslissing.reden.includes('noodstop'), 'reden moet over de noodstop gaan');
});

test('volgendeControle with both lastVraag and max rounds per day constraints', () => {
  const vraag = lokaal(2026, 12, 28, 10, 0);
  const nu = lokaal(2026, 12, 28, 14, 0);
  const s = stand({ laatsteVraag: vraag, rondesVandaag: 3 });
  gelijkeTijd(volgendeControle(nu, s), lokaal(2026, 12, 29, 7, 0));
});

test('magRonde with 2 bruikbareFamilies en rondeBezig true: rondeBezig wint', () => {
  const nu = lokaal(2026, 12, 28, 12, 0);
  const s = stand({ bruikbareFamilies: 2, rondeBezig: true });
  assert.equal(magRonde(nu, s).mag, false);
});

test('magRonde when laatsteVraag is set and nu is before laatsteVraag (klok springt terug) blokkeert', () => {
  const vraag = lokaal(2026, 12, 28, 12, 0);
  const nu = new Date(vraag.getTime() - 60_000);
  const s = stand({ laatsteVraag: vraag });
  assert.equal(magRonde(nu, s).mag, false);
});