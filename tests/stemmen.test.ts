import assert from 'node:assert/strict';
import { test } from 'node:test';
import { kiesStem, nederlandseStemmen, voorlezen } from '../src/stemmen.ts';

const stemmen = [
  { name: 'Google US English', lang: 'en-US', localService: false, voiceURI: 'Google US English' },
  { name: 'Microsoft Frank - Dutch (Netherlands)', lang: 'nl-NL', localService: true, voiceURI: 'ms-frank' },
  { name: 'Microsoft Colette - Dutch (Belgium)', lang: 'nl-BE', localService: true, voiceURI: 'ms-colette' },
  { name: 'Google Nederlands', lang: 'nl-NL', localService: false, voiceURI: 'google-nl' },
  { name: 'Microsoft Frank - Dutch (Netherlands)', lang: 'nl-NL', localService: true, voiceURI: 'ms-frank' },
];

test('filtert Nederlandse stemmen, verwijdert dubbels en zet Vlaams eerst', () => {
  const lijst = nederlandseStemmen(stemmen);
  assert.deepEqual(lijst.map((s) => s.id), ['ms-colette', 'google-nl', 'ms-frank']);
  assert.deepEqual(lijst[0], {
    id: 'ms-colette',
    naam: 'Microsoft Colette - Dutch (Belgium)',
    streek: 'Vlaams',
    geslacht: 'vrouw',
    geluid: 'blijft op je pc',
  });
  assert.deepEqual(lijst[1].streek, 'Nederlands');
  assert.deepEqual(lijst[1].geslacht, 'onbekend');
  assert.deepEqual(lijst[1].geluid, 'gaat via internet');
  assert.deepEqual(lijst[2].streek, 'Nederlands');
  assert.deepEqual(lijst[2].geslacht, 'man');
});

test('onbekende taalcode of geen Nederlandse stem geeft lege lijst en melding', () => {
  assert.deepEqual(nederlandseStemmen([{ name: 'X', lang: 'xx-??', localService: true, voiceURI: 'x' }]), []);
  const keuze = kiesStem([{ name: 'English', lang: 'en-US', localService: true, voiceURI: 'en' }], null);
  assert.equal(keuze.stem, null);
  assert.match(keuze.melding ?? '', /Geen Nederlandse stem/);
});

test('kiest bewaarde stem en valt veilig terug als die verdwenen is', () => {
  const bewaard = kiesStem(stemmen, 'ms-frank');
  assert.equal(bewaard.stem?.id, 'ms-frank');
  assert.equal(bewaard.melding, null);

  const verdwenen = kiesStem(stemmen, 'verdwenen-id');
  assert.equal(verdwenen.stem?.id, 'ms-colette');
  assert.match(verdwenen.melding ?? '', /niet meer beschikbaar/);
});

test('voorlezen geeft hoogstens drie zinnen en meldt dat er meer staat', () => {
  const kort = voorlezen('Hallo. Dit is zin twee. Dit is zin drie.');
  assert.equal(kort.tekst, 'Hallo. Dit is zin twee. Dit is zin drie.');
  assert.equal(kort.meerOpScherm, false);

  const lang = voorlezen('Eén. Twee. Drie. Vier. Vijf.');
  assert.equal(lang.tekst, 'Eén. Twee. Drie.');
  assert.equal(lang.meerOpScherm, true);
});

test('voorlezen laat afkortingen en getallen heel', () => {
  const tekst = voorlezen('Dit is bv. handig, d.w.z. meestal. Het kost 1.000 euro of 3,5 procent. Nog een zin.');
  assert.equal(tekst.tekst, 'Dit is bv. handig, d.w.z. meestal. Het kost 1.000 euro of 3,5 procent. Nog een zin.');
  assert.equal(tekst.meerOpScherm, false);
});

test('voorlezen verwijdert markdown, code en links en vangt lege tekst op', () => {
  const schoon = voorlezen('Kijk **hier** naar `code` en [de site](https://example.com). Tweede zin.');
  assert.equal(schoon.tekst, 'Kijk hier naar en de site. Tweede zin.');
  assert.equal(schoon.meerOpScherm, false);

  const leeg = voorlezen('   \n\n  ');
  assert.equal(leeg.tekst, '');
  assert.equal(leeg.meerOpScherm, false);
  assert.match(leeg.melding ?? '', /niets om voor te lezen/);
});

test('voorlezen laat koppeltekens heel en leest een afbeelding zonder uitroepteken', () => {
  assert.equal(voorlezen('- Je e-mail van 10-12 staat klaar.').tekst, 'Je e-mail van 10-12 staat klaar.');
  assert.equal(voorlezen('![Kaart](https://voorbeeld.be/a.png) staat klaar.').tekst, 'Kaart staat klaar.');
});
