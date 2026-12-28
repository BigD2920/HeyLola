/**
 * Extra foutenjacht-tests voor server/toestemming.ts
 * Raken geen van de bestaande tests in tests/toestemming.test.ts.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { Toestemmingen, mag } from '../server/toestemming.ts';
import type { Actie, LogRegel } from '../server/toestemming.ts';

const T0 = new Date('2026-12-29T08:00:00.000Z');
const ms0 = T0.getTime();
const ms = (extra: number) => ms0 + extra;
const min = (n: number) => ms(n * 60_000);

function a(soort: string, inhoud = 'x', doel?: string): Actie {
  return doel === undefined
    ? { soort, omschrijving: soort, inhoud }
    : { soort, omschrijving: soort, inhoud, doel };
}

// 1. Dubbele vraag voor dezelfde actie levert twee aparte id's.
test('dubbele vraag voor dezelfde actie geeft twee aparte id\'s', () => {
  const t = new Toestemmingen();
  const actie = a('versturen', 'bericht', 'ontvanger');
  const id1 = t.vraag(actie, T0);
  const id2 = t.vraag(actie, T0);
  assert.ok(id1 !== null, 'eerste vraag moet id geven');
  assert.ok(id2 !== null, 'tweede vraag moet id geven');
  assert.notEqual(id1, id2, 'id\'s moeten uniek zijn');
  // Elk id werkt onafhankelijk.
  assert.equal(t.geefJa(id1!, { bron: 'klik', nu: T0 }), true);
  assert.equal(t.gebruik(id1!, actie, T0), true);
  assert.equal(t.geefJa(id2!, { bron: 'klik', nu: T0 }), true);
  assert.equal(t.gebruik(id2!, actie, T0), true);
});

// 2. gebruik() zonder voorafgaande geefJa() geeft false; het verzoek blijft intact.
// (gebruik() verwijdert het verzoek alleen als er een ja aanwezig is.)
test('gebruik zonder geefJa geeft false en het verzoek blijft intact', () => {
  const t = new Toestemmingen();
  const actie = a('wissen', 'oud-bestand');
  const id = t.vraag(actie, T0)!;
  assert.ok(id);
  // Geen geefJa — gebruik moet false zijn.
  assert.equal(t.gebruik(id, actie, T0), false);
  // Het verzoek is nog aanwezig; geefJa slaagt nu wel.
  assert.equal(t.geefJa(id, { bron: 'klik', nu: T0 }), true, 'verzoek bleef bestaan na mislukt gebruik');
  // Nu pas slaagt gebruik.
  assert.equal(t.gebruik(id, actie, T0), true);
});

// 3. lolaPraat=undefined telt NIET als false; stem mag dan niet.
test('lolaPraat=undefined is niet hetzelfde als false; stem wordt geweigerd', () => {
  const t = new Toestemmingen();
  const actie = a('versturen', 'bericht', 'ontvanger');
  const id = t.vraag(actie, T0)!;
  // voorgelezen=true, lolaPraat wegggelaten (undefined)
  assert.equal(
    t.geefJa(id, { bron: 'stem', nu: T0, voorgelezen: true }),
    false,
    'stem met lolaPraat=undefined moet geweigerd worden',
  );
  // Dezelfde actie met lolaPraat expliciet false werkt wel.
  const id2 = t.vraag(actie, T0)!;
  assert.equal(
    t.geefJa(id2, { bron: 'stem', nu: T0, voorgelezen: true, lolaPraat: false }),
    true,
  );
});

// 4. geefJa() na gebruik() (verzoek al opgeruimd) geeft false.
test('geefJa na gebruik geeft false want verzoek is verwijderd', () => {
  const t = new Toestemmingen();
  const actie = a('versturen', 'bericht', 'ontvanger');
  const id = t.vraag(actie, T0)!;
  assert.equal(t.geefJa(id, { bron: 'klik', nu: T0 }), true);
  assert.equal(t.gebruik(id, actie, T0), true);
  // Verzoek en ja zijn nu verwijderd; geefJa opnieuw moet false geven.
  assert.equal(t.geefJa(id, { bron: 'klik', nu: T0 }), false);
});

// 5. Tijdformaten: number, ISO-string en ongeldige string.
test('tijdformaten number en ISO-string werken; ongeldige string blokkeert', () => {
  const actie = a('wissen', 'oud-bestand');

  // number als tijd
  {
    const t = new Toestemmingen();
    const id = t.vraag(actie, ms0)!;
    assert.ok(id);
    assert.equal(t.geefJa(id, { bron: 'klik', nu: ms0 }), true);
    assert.equal(t.gebruik(id, actie, ms0), true);
  }

  // ISO-string als tijd
  {
    const t = new Toestemmingen();
    const isoNu = T0.toISOString();
    const id = t.vraag(actie, isoNu)!;
    assert.ok(id);
    assert.equal(t.geefJa(id, { bron: 'klik', nu: isoNu }), true);
    assert.equal(t.gebruik(id, actie, isoNu), true);
  }

  // Ongeldige string als tijd voor vraag
  {
    const t = new Toestemmingen();
    const id = t.vraag(actie, 'geen-datum');
    assert.equal(id, null, 'ongeldige tijd bij vraag geeft null');
  }

  // Ongeldige string als tijd voor geefJa
  {
    const t = new Toestemmingen();
    const id = t.vraag(actie, ms0)!;
    assert.ok(id);
    assert.equal(t.geefJa(id, { bron: 'klik', nu: 'geen-datum' }), false, 'ongeldige tijd bij geefJa geeft false');
  }

  // Ongeldige string als tijd voor gebruik
  {
    const t = new Toestemmingen();
    const id = t.vraag(actie, ms0)!;
    assert.equal(t.geefJa(id, { bron: 'klik', nu: ms0 }), true);
    assert.equal(t.gebruik(id, actie, 'geen-datum'), false, 'ongeldige tijd bij gebruik geeft false');
  }
});

// 6. Meerdere verzoeken tegelijk houden eigen state.
test('meerdere gelijktijdige verzoeken bewaken hun eigen state', () => {
  const t = new Toestemmingen();
  const actie1 = a('versturen', 'bericht-1', 'ontvanger-a');
  const actie2 = a('wissen', 'bestand-2');
  const actie3 = a('publiceren', 'site-3');
  const id1 = t.vraag(actie1, T0)!;
  const id2 = t.vraag(actie2, T0)!;
  const id3 = t.vraag(actie3, T0)!;
  assert.ok(id1 && id2 && id3);
  assert.ok(new Set([id1, id2, id3]).size === 3, 'alle id\'s uniek');

  // Geef ja voor actie2 en actie3, maar niet voor actie1.
  assert.equal(t.geefJa(id2, { bron: 'klik', nu: T0 }), true);
  assert.equal(t.geefJa(id3, { bron: 'klik', nu: T0 }), true);

  // Gebruik actie1 (geen ja) → false.
  assert.equal(t.gebruik(id1, actie1, T0), false);
  // Gebruik actie2 (ja aanwezig) → true.
  assert.equal(t.gebruik(id2, actie2, T0), true);
  // Gebruik actie3 nogmaals (ja al gebruikt) → false.
  assert.equal(t.gebruik(id3, actie3, T0), true);
  assert.equal(t.gebruik(id3, actie3, T0), false);
});

// 7. Grensgeval: precies 5 minuten = verlopen (niet 'net binnen').
test('precies 5 minuten na de vraag is verlopen', () => {
  const t = new Toestemmingen();
  const actie = a('wissen', 'oud-bestand');
  const id = t.vraag(actie, ms0)!;
  // tot - van == VIJF_MINUTEN → niet < VIJF_MINUTEN → verlopen
  assert.equal(
    t.geefJa(id, { bron: 'klik', nu: min(5) }),
    false,
    'precies 5 minuten moet verlopen zijn',
  );
  // 4 minuten 59 seconden 999 ms is nog geldig.
  const id2 = t.vraag(actie, ms0)!;
  assert.equal(
    t.geefJa(id2, { bron: 'klik', nu: ms(5 * 60_000 - 1) }),
    true,
    '1 ms voor de grens moet geldig zijn',
  );
  assert.equal(t.gebruik(id2, actie, ms(5 * 60_000 - 1)), true);
});

// 8. gebruik() blokkeert als mag() 'nooit' zegt, ook met een opgeblazen ja.
// Dit test dat gebruik() mag(actie) intern controleert.
test('gebruik blokkeert als mag(actie) nooit zegt, ook met geldig ja-id', () => {
  // We simuleren een scenario waarbij de actie-inhoud bij gebruik veranderd is naar iets dat
  // 'nooit' triggert, terwijl de originele vraag 'eerst-ja' was.
  const t = new Toestemmingen();
  const origineel = a('versturen', 'normaal bericht', 'ontvanger');
  const id = t.vraag(origineel, T0)!;
  assert.equal(t.geefJa(id, { bron: 'klik', nu: T0 }), true);

  // Bij gebruik een actie met 'nooit'-inhoud (wachtwoord in inhoud).
  const nooit: Actie = { soort: 'versturen', omschrijving: 'versturen', inhoud: 'wachtwoord: geheim', doel: 'ontvanger' };
  // mag(nooit) == 'nooit', dus gebruik moet false zijn.
  assert.equal(mag(nooit), 'nooit');
  assert.equal(t.gebruik(id, nooit, T0), false, 'gebruik met nooit-actie moet false zijn');
});

// 9. Toestemmingen zonder logboek-argument crasht niet.
test('Toestemmingen zonder logboek-argument werkt stilletjes', () => {
  const t = new Toestemmingen(); // geen logboek meegegeven
  const actie = a('wissen', 'oud-bestand');
  const id = t.vraag(actie, T0)!;
  assert.ok(id);
  assert.equal(t.geefJa(id, { bron: 'klik', nu: T0 }), true);
  assert.equal(t.gebruik(id, actie, T0), true);
  // Geen fout opgegooid.
});

// 10. geefJa() twee keer op hetzelfde id geeft de tweede keer false.
test('geefJa twee keer op hetzelfde id: tweede keer false', () => {
  const t = new Toestemmingen();
  const actie = a('versturen', 'bericht', 'ontvanger');
  const id = t.vraag(actie, T0)!;
  assert.equal(t.geefJa(id, { bron: 'klik', nu: T0 }), true, 'eerste keer true');
  assert.equal(t.geefJa(id, { bron: 'klik', nu: T0 }), false, 'tweede keer false');
  // De ja blijft geldig voor gebruik.
  assert.equal(t.gebruik(id, actie, T0), true);
});

// 11. gebruik() op een volledig onbekend id (nooit gevraagd) geeft false.
test('gebruik op volledig onbekend id geeft false', () => {
  const t = new Toestemmingen();
  const actie = a('versturen', 'bericht', 'ontvanger');
  assert.equal(t.gebruik('nep-id-bestaat-niet', actie, T0), false);
});

// 12. vraag() met een 'nooit'-actie geeft altijd null, ook na getallen-tijd.
test('vraag met nooit-actie geeft null ongeacht tijdformaat', () => {
  const actie: Actie = { soort: 'tonen', omschrijving: 'wachtwoord tonen', inhoud: 'sleutel: abc' };
  assert.equal(mag(actie), 'nooit');
  for (const nu of [T0, ms0, T0.toISOString()]) {
    const t = new Toestemmingen();
    assert.equal(t.vraag(actie, nu), null, `tijdformaat: ${typeof nu}`);
  }
});
