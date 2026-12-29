import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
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

// Bouw sleutelachtige waarden uit korte delen, zodat er geen compleet geheim in de bron staat.
function sleutel(...delen: string[]): string {
  return delen.join('');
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

test('niet-toegelaten bestanden worden afgewezen', () => {
  const result = nakijk([wijziging('config/geheim.json', '{}')]);
  assert.equal(result.toegestaan, false);
  assert.ok(result.problemen.some((p) => p.includes('Niet-toegelaten bestand')));
});

test('bestanden buiten de werkmap worden afgewezen (.., absoluut, ~, schijfpad)', () => {
  const result = nakijk([
    wijziging('../config/geheim.json', '{}'),
    wijziging('/etc/passwd', 'root:x:0:0'),
    wijziging('~/.ssh/id_rsa', 'private key'),
    wijziging('C:\\Windows\\system32\\config', 'systeem'),
  ]);
  assert.equal(result.toegestaan, false);
  assert.equal(result.problemen.length, 4);
  for (const p of result.problemen) assert.match(p, /buiten werkmap/);
});

test('sleutels en geheimen in bestandsinhoud worden afgewezen zonder compleet geheim in de bron', () => {
  const gevallen = [
    { inhoud: 'const key = "' + sleutel('AIza', 'Sy', 'ABCDEF', 'GHIJKLM', 'NOPQRST', 'UVWXYZ', '1234', '567') + '";' },
    { inhoud: 'const sk = "' + sleutel('sk', '-', '1234567890abcdef') + '";' },
    { inhoud: 'const gsk = "' + sleutel('gsk', '_', '1234567890abcdef') + '";' },
    { inhoud: 'const ghp = "' + sleutel('ghp', '_', '1234567890abcdef') + '";' },
    { inhoud: 'wachtwoord: ' + sleutel('x', 'x', 'x', 'x', 'x', 'x', 'x', 'x', 'x', 'x', 'x', 'x', 'x', 'x', 'x', 'x', 'x', 'x', 'x', 'x') },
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
  const result = nakijk([], { testen: [testResultaat('test iets', { heeftAsserties: false })] });
  assert.equal(result.toegestaan, false);
  assert.ok(result.problemen.some((p) => p.includes('zonder asserties')));
});

test('test die niet groen is wordt afgewezen', () => {
  const result = nakijk([], { testen: [testResultaat('test iets', { geslaagd: false })] });
  assert.equal(result.toegestaan, false);
  assert.ok(result.problemen.some((p) => p.includes('niet groen')));
});

test('overgeslagen test wordt afgewezen', () => {
  const result = nakijk([], { testen: [testResultaat('test iets', { overgeslagen: true })] });
  assert.equal(result.toegestaan, false);
  assert.ok(result.problemen.some((p) => p.includes('Overgeslagen test')));
});

test('lege lijst wijzigingen en testen wordt goedgekeurd', () => {
  const result = nakijk([], { testen: [] });
  assert.equal(result.toegestaan, true);
  assert.equal(result.reden, 'alles in orde');
});

test('realpath-check: pad met .. buiten werkmap wordt afgewezen', () => {
  const werkmap = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-nakijk-'));
  try {
    const result = nakijk([wijziging('../buiten/geheim.txt', 'x')], { werkmap });
    assert.equal(result.toegestaan, false);
    assert.ok(result.problemen.some((p) => p.includes('buiten werkmap')));
  } finally {
    fs.rmSync(werkmap, { recursive: true, force: true });
  }
});

test('realpath-check: absoluut pad buiten werkmap wordt afgewezen', () => {
  const werkmap = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-nakijk-'));
  try {
    const result = nakijk([wijziging(path.join(werkmap, '..', 'buiten', 'x.txt'), 'x')], { werkmap });
    assert.equal(result.toegestaan, false);
    assert.ok(result.problemen.some((p) => p.includes('buiten werkmap')));
  } finally {
    fs.rmSync(werkmap, { recursive: true, force: true });
  }
});

test('realpath-check: gewoon bestand binnen werkmap wordt goedgekeurd', () => {
  const werkmap = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-nakijk-'));
  try {
    fs.mkdirSync(path.join(werkmap, 'server'), { recursive: true });
    fs.writeFileSync(path.join(werkmap, 'server', 'ok.ts'), 'export const x = 1;', 'utf8');
    const result = nakijk([wijziging('server/ok.ts', 'export const x = 1;')], { werkmap });
    assert.equal(result.toegestaan, true);
  } finally {
    fs.rmSync(werkmap, { recursive: true, force: true });
  }
});

test('realpath-check: map met dezelfde beginletters buiten werkmap wordt afgewezen', () => {
  const basis = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-nakijk-'));
  const werkmap = path.join(basis, 'werk');
  const buitenaards = path.join(basis, 'werk-geheim');
  fs.mkdirSync(werkmap, { recursive: true });
  fs.mkdirSync(buitenaards, { recursive: true });
  try {
    const result = nakijk([wijziging('../werk-geheim/x.txt', 'x')], { werkmap });
    assert.equal(result.toegestaan, false);
    assert.ok(result.problemen.some((p) => p.includes('buiten werkmap')));
  } finally {
    fs.rmSync(basis, { recursive: true, force: true });
  }
});

test('realpath-check: snelkoppeling naar buiten de werkmap wordt afgewezen', () => {
  const basis = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-nakijk-'));
  const werkmap = path.join(basis, 'werk');
  const doel = path.join(basis, 'buiten');
  fs.mkdirSync(werkmap, { recursive: true });
  fs.mkdirSync(doel, { recursive: true });
  const link = path.join(werkmap, 'escape');
  let gemaakt = false;
  try {
    if (process.platform === 'win32') {
      fs.symlinkSync(doel, link, 'junction');
    } else {
      fs.symlinkSync(doel, link, 'dir');
    }
    gemaakt = true;
  } catch {}
  try {
    if (gemaakt) {
      const result = nakijk([wijziging('escape/geheim.txt', 'x')], { werkmap });
      assert.equal(result.toegestaan, false);
      assert.ok(result.problemen.some((p) => p.includes('buiten werkmap')));
    }
  } finally {
    fs.rmSync(basis, { recursive: true, force: true });
  }
});
