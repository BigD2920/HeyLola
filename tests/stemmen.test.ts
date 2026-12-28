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

test('voorlezen behoudt mintekens, bereiken en koppeltekens', () => {
  assert.equal(voorlezen('Het is -5 graden.').tekst, 'Het is -5 graden.');
  assert.equal(voorlezen('-5 graden vannacht.').tekst, '-5 graden vannacht.');
  assert.equal(voorlezen('Dat kost 10-15 euro.').tekst, 'Dat kost 10-15 euro.');
  assert.equal(voorlezen('Stuur een e-mail.').tekst, 'Stuur een e-mail.');
});

test('een afbeelding telt niet als extra zin', () => {
  const r = voorlezen('![foto](https://example.com/a.png) Tekst');
  assert.equal(r.tekst, 'foto Tekst');
  assert.equal(r.meerOpScherm, false);
});

test('code zonder afsluiting en webadressen worden niet voorgelezen', () => {
  const code = voorlezen('Kijk hier.\n```js\nconst x = 1;\nconsole.log(x);');
  assert.equal(code.tekst, 'Kijk hier.');
  assert.equal(code.meerOpScherm, true);
  assert.equal(voorlezen('Kijk op www.voorbeeld.be/pad voor meer.').tekst, 'Kijk op voor meer.');
});

test('elk punt van een lijst telt als een zin', () => {
  for (const teken of ['- ', '* ', '1. ', '']) {
    const r = voorlezen(['Melk', 'Brood', 'Eieren', 'Kaas', 'Boter', 'Jam'].map((p) => teken + p).join('\n'));
    assert.equal(r.tekst, 'Melk. Brood. Eieren', JSON.stringify(teken));
    assert.equal(r.meerOpScherm, true);
  }
});

test('geslacht komt alleen uit nagekeken namen', () => {
  const van = (name: string, lang = 'nl-NL') =>
    nederlandseStemmen([{ name, lang, localService: true, voiceURI: name }])[0].geslacht;
  assert.equal(van('Microsoft Arnaud Online (Natural) - Dutch (Belgium)', 'nl-BE'), 'man');
  for (const n of ['Microsoft Maarten', 'Microsoft Frank', 'Microsoft Bart', 'Xander']) assert.equal(van(n), 'man', n);
  for (const n of ['Microsoft Dena', 'Microsoft Fenna', 'Microsoft Colette', 'Ellen', 'Claire (Enhanced)']) assert.equal(van(n), 'vrouw', n);
  for (const n of ['Microsoft Zira', 'Jeroen', 'Lotte', 'Google Nederlands']) assert.equal(van(n), 'onbekend', n);
});
