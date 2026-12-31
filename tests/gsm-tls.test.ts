import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { laadOfMaakCertificaat, vingerafdruk } from '../server/tls.ts';

test('Lola maakt een eigen certificaat voor localhost en de IP-adressen van de pc', async () => {
  const map = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-tls-'));
  const eerste = await laadOfMaakCertificaat(map, ['192.168.1.20']);
  assert.equal(eerste.nieuw, true);
  assert.match(eerste.cert, /^-----BEGIN CERTIFICATE-----/);
  assert.match(eerste.key, /^-----BEGIN PRIVATE KEY-----/);
  assert.equal(eerste.vingerafdruk, vingerafdruk(eerste.cert));
  assert.ok(fs.existsSync(path.join(map, 'gsm-cert.pem')));
  assert.ok(fs.existsSync(path.join(map, 'gsm-key.pem')));
  const x = new (await import('node:crypto')).X509Certificate(eerste.cert);
  assert.match(x.subjectAltName ?? '', /DNS:localhost/);
  assert.match(x.subjectAltName ?? '', /IP Address:192\.168\.1\.20/);
});

test('een bestaand certificaat wordt hergebruikt, en opnieuw gemaakt voor een nieuw IP', async () => {
  const map = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-tls-'));
  const een = await laadOfMaakCertificaat(map, ['10.0.0.5']);
  const twee = await laadOfMaakCertificaat(map, ['10.0.0.5']);
  assert.equal(twee.nieuw, false);
  assert.equal(twee.cert, een.cert);
  assert.equal(twee.vingerafdruk, een.vingerafdruk);

  const drie = await laadOfMaakCertificaat(map, ['10.0.0.5', '10.0.0.6']);
  assert.equal(drie.nieuw, true);
  assert.notEqual(drie.vingerafdruk, een.vingerafdruk);
  const x = new (await import('node:crypto')).X509Certificate(drie.cert);
  assert.match(x.subjectAltName ?? '', /IP Address:10\.0\.0\.6/);
});

test('een kapot certificaat in de map geeft geen fout maar een nieuw certificaat', async () => {
  const map = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-tls-'));
  fs.writeFileSync(path.join(map, 'gsm-cert.pem'), 'geen certificaat');
  fs.writeFileSync(path.join(map, 'gsm-key.pem'), 'geen sleutel');
  const uit = await laadOfMaakCertificaat(map, ['172.16.0.9']);
  assert.equal(uit.nieuw, true);
  assert.match(uit.cert, /^-----BEGIN CERTIFICATE-----/);
});
