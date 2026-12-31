import assert from 'node:assert/strict';
import test from 'node:test';
import { schoon } from '../server/logfilter.ts';

// Alleen zelfverzonnen nepwaarden, hier in de test samengesteld.
const nepDeel = 'nepvoorbeeld';
const skNep = ['sk', nepDeel, 'x'.repeat(20)].join('-');
const googleNep = 'AIza' + 'Y'.repeat(24);
const groqNep = 'gsk_' + 'z'.repeat(24);
const bearerNep = [nepDeel, 'q'.repeat(18)].join('');
const jwtNep = ['eyJ', nepDeel + 'kop', nepDeel + 'staart'].join('.');
const gewoonNep = [nepDeel, 'r'.repeat(16)].join('');

test('waarden achter key=, token= en password= worden [geheim]', () => {
  assert.equal(schoon(`melding key=${gewoonNep} klaar`), 'melding key=[geheim] klaar');
  assert.equal(schoon(`melding token=${gewoonNep} klaar`), 'melding token=[geheim] klaar');
  assert.equal(schoon(`melding password=${gewoonNep} klaar`), 'melding password=[geheim] klaar');
});

test('hoofdletters, spaties, dubbele punt en api_key/access_token-varianten werken ook', () => {
  assert.equal(schoon(`KEY=${gewoonNep}`), 'KEY=[geheim]');
  assert.equal(schoon(`Token = ${gewoonNep}`), 'Token = [geheim]');
  assert.equal(schoon(`PASSWORD: ${gewoonNep}`), 'PASSWORD: [geheim]');
  assert.equal(schoon(`api_key=${gewoonNep}`), 'api_key=[geheim]');
  assert.equal(schoon(`access_token=${gewoonNep}`), 'access_token=[geheim]');
  assert.equal(schoon(`password="${gewoonNep}"`), 'password="[geheim]"');
});

test('Bearer-tokens worden [geheim], ook als JWT', () => {
  assert.equal(schoon(`Authorization: Bearer ${bearerNep}`), 'Authorization: Bearer [geheim]');
  assert.equal(schoon(`bearer ${jwtNep}`), 'bearer [geheim]');
});

test('losse API-sleutels met bekende vorm worden [geheim]', () => {
  assert.equal(schoon(`sleutel ${skNep} in de regel`), 'sleutel [geheim] in de regel');
  assert.equal(schoon(`sleutel ${googleNep} in de regel`), 'sleutel [geheim] in de regel');
  assert.equal(schoon(`sleutel ${groqNep} in de regel`), 'sleutel [geheim] in de regel');
  assert.equal(schoon(`token ${jwtNep} in de regel`), 'token [geheim] in de regel');
});

test('meerdere geheimen in één regel en de rest van de regel blijft staan', () => {
  const regel = `start key=${gewoonNep}&pagina=2 token=${bearerNep}, Bearer ${jwtNep} einde`;
  const resultaat = schoon(regel);
  assert.equal(resultaat, 'start key=[geheim]&pagina=2 token=[geheim], Bearer [geheim] einde');
  assert.ok(!resultaat.includes(gewoonNep));
  assert.ok(!resultaat.includes(bearerNep));
  assert.ok(!resultaat.includes(jwtNep));
});

test('leesteken aan het einde van een zin blijft behouden', () => {
  assert.equal(schoon(`Het geheim was token=${gewoonNep}.`), 'Het geheim was token=[geheim].');
  assert.equal(schoon(`Sleutel: ${skNep}, daarna verder`), 'Sleutel: [geheim], daarna verder');
  assert.equal(schoon(`(token=${gewoonNep})`), '(token=[geheim])');
});

test('gewone zinnen blijven ongewijzigd', () => {
  const zinnen = [
    'Lola leest het bestand en antwoordt in het Nederlands.',
    'De sleutel ligt op tafel en het wachtwoord staat niet in deze zin.',
    'Een token kan een woord zijn, en key ook, zonder waarde erachter.',
    'De afspraak is op 28 december 2026 om 12:00 uur, nummer 12345.',
    '',
    '[geheim]',
  ];
  for (const zin of zinnen) assert.equal(schoon(zin), zin);
});
