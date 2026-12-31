import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

process.env.LOLA_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-gsm-'));
const gsm = await import('../server/gsm.ts');

test('alleen echte pc-adressen gelden als lokaal', () => {
  assert.equal(gsm.isLokaalAdres('127.0.0.1'), true);
  assert.equal(gsm.isLokaalAdres('::1'), true);
  assert.equal(gsm.isLokaalAdres('::ffff:127.0.0.1'), true);
  assert.equal(gsm.isLokaalAdres('192.168.1.20'), false);
  assert.equal(gsm.isLokaalAdres('10.0.0.5'), false);
  assert.equal(gsm.isLokaalAdres(undefined), false);
});

test('een sleutel komt uit een Bearer-kop of uit het koekje lola_gsm', () => {
  assert.equal(gsm.sleutelUitVerzoek({ authorization: 'Bearer abc123' }), 'abc123');
  assert.equal(gsm.sleutelUitVerzoek({ cookie: 'iets=1; lola_gsm=def456; x=y' }), 'def456');
  assert.equal(gsm.sleutelUitVerzoek({ cookie: 'iets=1' }), null);
  assert.equal(gsm.sleutelUitVerzoek({}), null);
});

test('een code is 6 cijfers en maar een keer geldig', () => {
  gsm.resetKoppelState();
  const nu = 1_000_000;
  const code = gsm.maakCode(nu);
  assert.match(code, /^\d{6}$/);

  assert.equal(gsm.koppel('000000' === code ? '111111' : '000000', 'Mijn gsm', nu).ok, false);
  const een = gsm.koppel(code, ' Mijn gsm ', nu);
  assert.equal(een.ok, true);
  if (een.ok) {
    assert.equal(een.naam, 'Mijn gsm');
    assert.equal(een.sleutel.length, 64);
    assert.equal(gsm.isGeldigeSleutel(een.sleutel, nu), true);
  }
  // Dezelfde code nog een keer mag niet.
  const twee = gsm.koppel(code, 'Tweede', nu);
  assert.equal(twee.ok, false);
  if (!twee.ok) assert.equal(twee.soort, 'fout');
});

test('een verlopen code wordt geweigerd', () => {
  gsm.resetKoppelState();
  const nu = 2_000_000;
  const code = gsm.maakCode(nu);
  const laat = nu + gsm.CODE_GELDIG_MS + 1;
  const uit = gsm.koppel(code, 'Te laat', laat);
  assert.equal(uit.ok, false);
  if (!uit.ok) {
    assert.equal(uit.soort, 'fout');
    assert.match(uit.bericht, /verlopen/);
  }
});

test('vijf foute codes geven een kwartier pauze, ook voor de juiste code', () => {
  gsm.resetKoppelState();
  const nu = 3_000_000;
  const code = gsm.maakCode(nu);
  const fout = code === '000000' ? '111111' : '000000';
  for (let i = 0; i < gsm.MAX_FOUTE_CODES - 1; i++) {
    const uit = gsm.koppel(fout, 'x', nu);
    assert.equal(uit.ok, false);
    if (!uit.ok) assert.equal(uit.soort, 'fout');
  }
  const vijfde = gsm.koppel(fout, 'x', nu);
  assert.equal(vijfde.ok, false);
  if (!vijfde.ok) assert.equal(vijfde.soort, 'pauze');

  const tijdens = gsm.koppel(code, 'x', nu + 1000);
  assert.equal(tijdens.ok, false);
  if (!tijdens.ok) assert.equal(tijdens.soort, 'pauze');

  // Na het kwartier mag het weer, maar de oude code is weg.
  const erna = gsm.koppel(code, 'x', nu + gsm.PAUZE_MS + 1);
  assert.equal(erna.ok, false);
  if (!erna.ok) assert.equal(erna.soort, 'fout');
});

test('een sleutel werkt tot je hem intrekt', () => {
  gsm.resetKoppelState();
  const nu = 4_000_000;
  const code = gsm.maakCode(nu);
  const uit = gsm.koppel(code, 'Telefoon', nu);
  assert.equal(uit.ok, true);
  if (!uit.ok) return;

  const lijst = gsm.lijstSleutels();
  const rij = lijst.find((s) => s.naam === 'Telefoon');
  assert.ok(rij);
  assert.equal(gsm.isGeldigeSleutel(uit.sleutel, nu + 10), true);
  assert.equal(gsm.lijstSleutels().find((s) => s.id === rij.id)?.laatst_gezien !== null, true);

  assert.equal(gsm.trekSleutelIn(rij.id, nu + 20), true);
  assert.equal(gsm.isGeldigeSleutel(uit.sleutel, nu + 30), false);
  assert.equal(gsm.trekSleutelIn(rij.id, nu + 40), false);
  assert.equal(gsm.trekSleutelIn(99999, nu + 50), false);
  assert.ok(!gsm.lijstSleutels().some((s) => s.id === rij.id));
});
