import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';

test('icoon.svg bestaat en is een geldige inline SVG zonder externe bronnen', async () => {
  const svg = await readFile('public/icoon.svg', 'utf8');
  assert.ok(svg.includes('<svg'), 'svg-opening ontbreekt');
  assert.ok(svg.includes('</svg>'), 'svg-sluiting ontbreekt');
  assert.ok(!/<image|xlink:href|href\s*=\s*["']?http/i.test(svg), 'geen externe bronnen toegestaan');
});

test('manifest.webmanifest heeft standalone-display en Nederlandse naam', async () => {
  const manifest = JSON.parse(await readFile('public/manifest.webmanifest', 'utf8'));
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.name, 'Hey Lola');
  assert.ok(manifest.icons.some((ico: { src: string }) => ico.src === '/icoon.svg'), 'icoon.svg niet in manifest');
});

test('index.html verwijst naar icoon en manifest en bevat geen og- of twitter-regels', async () => {
  const html = await readFile('index.html', 'utf8');
  assert.ok(html.includes('<link rel="icon"'), 'icon-verwijzing ontbreekt');
  assert.ok(html.includes('href="/icoon.svg"'), 'icoon.svg-verwijzing ontbreekt');
  assert.ok(html.includes('<link rel="manifest"'), 'manifest-verwijzing ontbreekt');
  assert.ok(html.includes('href="/manifest.webmanifest"'), 'manifest.webmanifest-verwijzing ontbreekt');
  assert.ok(!html.includes('og:'), 'og-regels moeten weg');
  assert.ok(!html.includes('twitter:'), 'twitter-regels moeten weg');
});
