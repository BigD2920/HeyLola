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

test('de schakelaar en de noodstop gaan altijd voor', () => {
  const nu = lokaal(2026, 12, 28, 12);
  assert.equal(magRonde(nu, stand({ schakelaar: false })).mag, false);
  assert.equal(magRonde(nu, stand({ noodstop: true })).mag, false);
  assert.equal(volgendeControle(nu, stand({ schakelaar: false })), null);
  assert.equal(volgendeControle(nu, stand({ noodstop: true })), null);
});

test('een achtergrondronde mag alleen tussen 07:00 en 23:00', () => {
  const s = stand();
  assert.equal(magRonde(lokaal(2026, 12, 28, 6, 59), s).mag, false);
  assert.equal(magRonde(lokaal(2026, 12, 28, 7, 0), s).mag, true);
  assert.equal(magRonde(lokaal(2026, 12, 28, 22, 59), s).mag, true);
  assert.equal(magRonde(lokaal(2026, 12, 28, 23, 0), s).mag, false);
  gelijkeTijd(volgendeControle(lokaal(2026, 12, 28, 6, 59), s), lokaal(2026, 12, 28, 7));
  gelijkeTijd(volgendeControle(lokaal(2026, 12, 28, 23, 0), s), lokaal(2026, 12, 29, 7));
});

test('hoogstens drie rondes per dag, de teller van een oude dag telt niet mee', () => {
  const nu = lokaal(2026, 12, 28, 12);
  assert.equal(magRonde(nu, stand({ rondesVandaag: 2 })).mag, true);
  assert.equal(magRonde(nu, stand({ rondesVandaag: 3 })).mag, false);
  assert.equal(magRonde(nu, stand({ rondesVandaag: 4 })).mag, false);

  const nieuweDag = lokaal(2026, 12, 29, 8);
  assert.equal(magRonde(nieuweDag, stand({ rondesVandaag: 3 })).mag, true);
  gelijkeTijd(volgendeControle(nu, stand({ rondesVandaag: 3 })), lokaal(2026, 12, 29, 7));
});

test('nooit binnen vijf minuten na een vraag van de gebruiker', () => {
  const vraag = lokaal(2026, 12, 28, 12);
  const s = stand({ laatsteVraag: vraag });
  const vier = new Date(vraag.getTime() + 4 * 60_000 + 59_000);
  const vijf = new Date(vraag.getTime() + 5 * 60_000);
  assert.equal(magRonde(vier, s).mag, false);
  assert.equal(magRonde(vijf, s).mag, true);
  gelijkeTijd(volgendeControle(lokaal(2026, 12, 28, 12, 2), s), vijf);
});

test('een vraag vlak voor het einde van het venster schuift door naar 07:00', () => {
  const vraag = lokaal(2026, 12, 28, 22, 55);
  const s = stand({ laatsteVraag: vraag });
  assert.equal(magRonde(lokaal(2026, 12, 28, 22, 58), s).mag, false);
  gelijkeTijd(volgendeControle(lokaal(2026, 12, 28, 22, 58), s), lokaal(2026, 12, 29, 7));
});

test('nooit minder dan twee bruikbare AI-families en nooit twee rondes tegelijk', () => {
  const nu = lokaal(2026, 12, 28, 12);
  assert.equal(magRonde(nu, stand({ bruikbareFamilies: 0 })).mag, false);
  assert.equal(magRonde(nu, stand({ bruikbareFamilies: 1 })).mag, false);
  assert.equal(magRonde(nu, stand({ bruikbareFamilies: 2 })).mag, true);
  assert.equal(magRonde(nu, stand({ rondeBezig: true })).mag, false);
  assert.equal(volgendeControle(nu, stand({ bruikbareFamilies: 1 })), null);
  assert.equal(volgendeControle(nu, stand({ rondeBezig: true })), null);
});

test('middernacht: de nieuwe dag begint met een lege teller', () => {
  const bijnaMiddernacht = lokaal(2026, 12, 28, 23, 59);
  const s = stand({ rondesVandaag: 3 });
  assert.equal(magRonde(bijnaMiddernacht, s).mag, false);
  assert.equal(magRonde(lokaal(2026, 12, 29, 0, 0), s).mag, false);
  assert.equal(magRonde(lokaal(2026, 12, 29, 7, 0), s).mag, true);
  gelijkeTijd(volgendeControle(bijnaMiddernacht, s), lokaal(2026, 12, 29, 7));

  const zonderTeller = stand();
  gelijkeTijd(volgendeControle(lokaal(2026, 12, 28, 23, 30), zonderTeller), lokaal(2026, 12, 29, 7));
});

test('zomertijd: de klok springt vooruit en het venster blijft kloppen', () => {
  const dag = { dag: '2026-03-29' };
  const s = stand(dag);
  assert.equal(magRonde(lokaal(2026, 3, 29, 6, 59), s).mag, false);
  assert.equal(magRonde(lokaal(2026, 3, 29, 7, 0), s).mag, true);
  assert.equal(magRonde(lokaal(2026, 3, 29, 22, 59), s).mag, true);
  assert.equal(magRonde(lokaal(2026, 3, 29, 23, 0), s).mag, false);

  const bijnaZeven = volgendeControle(lokaal(2026, 3, 29, 6, 59), s);
  assert.ok(bijnaZeven);
  assert.equal(bijnaZeven.getFullYear(), 2026);
  assert.equal(bijnaZeven.getMonth(), 2);
  assert.equal(bijnaZeven.getDate(), 29);
  assert.equal(bijnaZeven.getHours(), 7);
  assert.equal(bijnaZeven.getMinutes(), 0);

  const metVolleTeller = stand({ ...dag, rondesVandaag: 3 });
  gelijkeTijd(volgendeControle(lokaal(2026, 3, 29, 10), metVolleTeller), lokaal(2026, 3, 30, 7));
});

test('de klok die terugspringt houdt de vraag en de dagteller heel', () => {
  const dag = { dag: '2026-10-25' };
  const s = stand(dag);
  assert.equal(magRonde(lokaal(2026, 10, 25, 7, 0), s).mag, true);

  const vraag = lokaal(2026, 10, 25, 10, 0);
  const terug = lokaal(2026, 10, 25, 9, 30);
  const sMetVraag = stand({ ...dag, laatsteVraag: vraag });
  assert.equal(magRonde(terug, sMetVraag).mag, false);
  const wacht = volgendeControle(terug, sMetVraag);
  assert.ok(wacht);
  assert.equal(wacht.getDate(), 25);
  assert.equal(wacht.getHours(), 10);
  assert.equal(wacht.getMinutes(), 5);

  const metVolleTeller = stand({ ...dag, rondesVandaag: 3 });
  assert.equal(magRonde(lokaal(2026, 10, 25, 8), metVolleTeller).mag, false);
  gelijkeTijd(volgendeControle(lokaal(2026, 10, 25, 8), metVolleTeller), lokaal(2026, 10, 26, 7));
});

test('volgendeControle geeft nu terug als een ronde meteen mag', () => {
  const nu = lokaal(2026, 12, 28, 12);
  gelijkeTijd(volgendeControle(nu, stand()), nu);
});
