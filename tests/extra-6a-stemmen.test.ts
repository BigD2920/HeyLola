/**
 * Extra foutenjacht-tests voor src/stemmen.ts
 * Raken geen van de bestaande tests in tests/stemmen.test.ts.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { kiesStem, nederlandseStemmen, voorlezen } from '../src/stemmen.ts';
import type { BrowserStem } from '../src/stemmen.ts';

// 1. nederlandseStemmen() met null of undefined als invoer crasht niet.
test('nederlandseStemmen met null of undefined crasht niet', () => {
  // De code heeft `stemmen ?? []` dus dit moet een lege lijst geven.
  assert.deepEqual(nederlandseStemmen(null as unknown as BrowserStem[]), []);
  assert.deepEqual(nederlandseStemmen(undefined as unknown as BrowserStem[]), []);
});

// 2. Stem met lege voiceURI gebruikt de naam als id.
test('stem met lege voiceURI gebruikt de naam als id', () => {
  const stemmen: BrowserStem[] = [
    { name: 'Stem Zonder URI', lang: 'nl-NL', localService: true, voiceURI: '' },
  ];
  const lijst = nederlandseStemmen(stemmen);
  assert.equal(lijst.length, 1);
  assert.equal(lijst[0].id, 'Stem Zonder URI');
});

// 3. Stem met lege naam wordt overgeslagen.
test('stem met lege naam wordt overgeslagen', () => {
  const stemmen: BrowserStem[] = [
    { name: '', lang: 'nl-NL', localService: true, voiceURI: 'een-uri' },
    { name: '   ', lang: 'nl-NL', localService: true, voiceURI: 'een-uri-spaties' },
    { name: 'Geldige Stem', lang: 'nl-NL', localService: true, voiceURI: 'geldig' },
  ];
  const lijst = nederlandseStemmen(stemmen);
  assert.equal(lijst.length, 1);
  assert.equal(lijst[0].id, 'geldig');
});

// 4. Stem met localService=undefined of false → 'gaat via internet'.
test('stem met localService false of undefined gaat via internet', () => {
  const stemmen: BrowserStem[] = [
    { name: 'Online Stem', lang: 'nl-NL', localService: false, voiceURI: 'online' },
    { name: 'Geen Localservice', lang: 'nl-NL', localService: undefined as unknown as boolean, voiceURI: 'geen' },
    { name: 'Lokale Stem', lang: 'nl-NL', localService: true, voiceURI: 'lokaal' },
  ];
  const lijst = nederlandseStemmen(stemmen);
  const online = lijst.find((s) => s.id === 'online');
  const geen = lijst.find((s) => s.id === 'geen');
  const lokaal = lijst.find((s) => s.id === 'lokaal');
  assert.equal(online?.geluid, 'gaat via internet');
  assert.equal(geen?.geluid, 'gaat via internet');
  assert.equal(lokaal?.geluid, 'blijft op je pc');
});

// 5. kiesStem() met lege bewaardeId-string ('') behandelt dat als geen keuze.
test('kiesStem met lege string als bewaardeId kiest de eerste stem', () => {
  const stemmen: BrowserStem[] = [
    { name: 'Microsoft Frank', lang: 'nl-NL', localService: true, voiceURI: 'ms-frank' },
  ];
  const keuze = kiesStem(stemmen, '');
  assert.ok(keuze.stem, 'moet een stem kiezen');
  // Geen 'niet meer beschikbaar'-melding want '' is gewoon geen voorkeur.
  assert.equal(keuze.melding, null);
});

// 6. voorlezen() met lege string geeft melding.
test('voorlezen met lege string geeft melding', () => {
  const resultaat = voorlezen('');
  assert.equal(resultaat.tekst, '');
  assert.equal(resultaat.meerOpScherm, false);
  assert.match(resultaat.melding ?? '', /niets om voor te lezen/);
});

// 7. voorlezen() met alleen markdown/code geeft melding (na stripping is er niets over).
test('voorlezen met alleen markdown en code geeft melding', () => {
  const resultaat = voorlezen('```\nconst x = 1;\n```');
  // Na stripMarkdown is dit leeg of wit; dan melding.
  if (resultaat.tekst === '') {
    assert.match(resultaat.melding ?? '', /niets om voor te lezen/);
  } else {
    // Als er toch iets overblijft, mag het niet de raw code zijn.
    assert.ok(!resultaat.tekst.includes('const x = 1'), 'code mag niet in de output');
  }
});

// 8. voorlezen() geeft meerOpScherm=false bij exact 3 zinnen.
test('voorlezen met exact 3 zinnen geeft meerOpScherm=false', () => {
  const resultaat = voorlezen('Eerste zin. Tweede zin. Derde zin.');
  assert.equal(resultaat.meerOpScherm, false);
  assert.ok(resultaat.tekst.includes('Eerste zin'));
  assert.ok(resultaat.tekst.includes('Derde zin'));
});

// 9. Geslacht: naam met alleen cijfers of speciale tekens → 'onbekend'.
test('stem met naam zonder herkende geslachtsnaam krijgt onbekend', () => {
  const stemmen: BrowserStem[] = [
    { name: 'Stem 123', lang: 'nl-NL', localService: true, voiceURI: 'getallen' },
    { name: '!!!', lang: 'nl-NL', localService: true, voiceURI: 'specials' },
  ];
  const lijst = nederlandseStemmen(stemmen);
  for (const stem of lijst) {
    assert.equal(stem.geslacht, 'onbekend', stem.naam);
  }
});

// 10. Sortering: Vlaamse stemmen staan voor Nederlandse; binnen streek op naam.
test('sortering: Vlaams voor Nederlands, binnen streek alfabetisch', () => {
  const stemmen: BrowserStem[] = [
    { name: 'Zara', lang: 'nl-NL', localService: true, voiceURI: 'zara' },
    { name: 'Bert', lang: 'nl-NL', localService: true, voiceURI: 'bert' },
    { name: 'Griet', lang: 'nl-BE', localService: true, voiceURI: 'griet' },
    { name: 'Anna', lang: 'nl-BE', localService: true, voiceURI: 'anna' },
  ];
  const lijst = nederlandseStemmen(stemmen);
  // Vlaamse stemmen (nl-BE) eerst
  assert.equal(lijst[0].streek, 'Vlaams');
  assert.equal(lijst[1].streek, 'Vlaams');
  assert.equal(lijst[2].streek, 'Nederlands');
  assert.equal(lijst[3].streek, 'Nederlands');
  // Binnen Vlaams: Anna vóór Griet
  assert.equal(lijst[0].naam, 'Anna');
  assert.equal(lijst[1].naam, 'Griet');
  // Binnen Nederlands: Bert vóór Zara
  assert.equal(lijst[2].naam, 'Bert');
  assert.equal(lijst[3].naam, 'Zara');
});

// 11. Dubbele voiceURI's worden maar één keer meegenomen.
test('dubbele voiceURI wordt slechts één keer in de lijst opgenomen', () => {
  const stemmen: BrowserStem[] = [
    { name: 'Stem A', lang: 'nl-NL', localService: true, voiceURI: 'dezelfde-uri' },
    { name: 'Stem B', lang: 'nl-NL', localService: false, voiceURI: 'dezelfde-uri' },
  ];
  const lijst = nederlandseStemmen(stemmen);
  assert.equal(lijst.length, 1);
  assert.equal(lijst[0].id, 'dezelfde-uri');
  // Eerste treffer wint.
  assert.equal(lijst[0].naam, 'Stem A');
});

// 12. voorlezen() verwijdert een afbeelding en laat geen uitroepteken staan.
test('voorlezen verwijdert afbeelding maar laat geen uitroepteken achter', () => {
  const resultaat = voorlezen('Dit is een test. ![Plaatje](https://voorbeeld.nl/p.png) klaar.');
  assert.ok(!resultaat.tekst.includes('!'), `uitroepteken gevonden in: ${resultaat.tekst}`);
  assert.ok(!resultaat.tekst.includes('https://'), `URL gevonden in: ${resultaat.tekst}`);
});
