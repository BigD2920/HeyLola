import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nakijk, type Wijziging, type TestResultaat } from '../server/nakijken.ts';

function wijziging(pad: string, inhoud: string): Wijziging {
  return { pad, inhoud };
}

function testResultaat(testNaam: string, opts: { geslaagd?: boolean; overgeslagen?: boolean; heeftAsserties?: boolean } = {}): TestResultaat {
  return {
    testNaam,
    geslaagd: opts.geslaagd ?? true,
    overgeslagen: opts.overgeslagen ?? false,
    heeftAsserties: opts.heeftAsserties ?? true,
  };
}

test('toegelaten bestanden binnen de werkmap worden goedgekeurd', () => {
  const result = nakijk([
    wijziging('server/uitdelen.ts', 'export class Uitdelen {}'),
    wijziging('tests/uitdelen.test.ts', 'import { test } from "node:test";'),
  ]);
  assert.equal(result.toegestaan, true);
  assert.equal(result.reden, 'alles in orde');
  assert.equal(result.problemen.length, 0);
});

test('bestanden buiten de werkmap worden afgewezen', () => {
  const result = nakijk([
    wijziging('../config/geheim.json', '{"sleutel": "abc"}'),
    wijziging('/etc/passwd', 'root:x:0:0'),
    wijziging('~/.ssh/id_rsa', 'private key'),
    wijziging('C:\\Windows\\system32\\config', 'systeem'),
  ]);
  assert.equal(result.toegestaan, false);
  assert.ok(result.problemen.length >= 4);
  for (const p of result.problemen) assert.match(p, /buiten werkmap/);
});

test('sleutels en geheimen in bestandsinhoud worden afgewezen', () => {
  const gevallen = [
    { inhoud: 'const key = "AIzaSyABCDEFGHIJKLMNOPQRSTUVWXYZ1234567";' },
    { inhoud: 'const sk = "sk-1234567890abcdef";' },
    { inhoud: 'const gsk = "gsk_1234567890abcdef";' },
    { inhoud: 'const ghp = "ghp_1234567890abcdef";' },
    { inhoud: 'wachtwoord: mijngeheim123' },
    { inhoud: 'sleutel = "supergeheim"' },
    { inhoud: 'token: abc123def456' },
    { inhoud: 'secret = "mijn-secret"' },
    { inhoud: 'credential: admin:pass' },
    { inhoud: 'api_key = "key-12345"' },
  ];
  for (const g of gevallen) {
    const result = nakijk([wijziging('server/foo.ts', g.inhoud)]);
    assert.equal(result.toegestaan, false, g.inhoud.slice(0, 40));
    assert.ok(result.problemen.some((p) => p.includes('geheim')));
  }
});

test('bestanden zonder geheimen binnen werkmap slagen ook met sleutelachtige woorden in de naam', () => {
  const result = nakijk([
    wijziging('server/api-key.ts', 'export const naam = "api-key";'),
    wijziging('server/wachtwoord.txt', 'dit is gewoon een bestandsnaam, geen geheim'),
  ]);
  assert.equal(result.toegestaan, true);
});

test('test zonder asserties wordt afgewezen', () => {
  const result = nakijk([], [
    testResultaat('test iets', { heeftAsserties: false }),
  ]);
  assert.equal(result.toegestaan, false);
  assert.ok(result.problemen.some((p) => p.includes('zonder asserties')));
});

test('test die niet groen is wordt afgewezen', () => {
  const result = nakijk([], [
    testResultaat('test iets', { geslaagd: false }),
  ]);
  assert.equal(result.toegestaan, false);
  assert.ok(result.problemen.some((p) => p.includes('niet groen')));
});

test('overgeslagen test wordt afgewezen', () => {
  const result = nakijk([], [
    testResultaat('test iets', { overgeslagen: true }),
  ]);
  assert.equal(result.toegestaan, false);
  assert.ok(result.problemen.some((p) => p.includes('Overgeslagen test')));
});

test('lege lijst wijzigingen en testen wordt goedgekeurd', () => {
  const result = nakijk([], []);
  assert.equal(result.toegestaan, true);
  assert.equal(result.reden, 'alles in orde');
});
