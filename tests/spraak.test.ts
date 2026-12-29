import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  beslisHerkenning,
  beslisMicrofoonFout,
  isStopOpdracht,
  kiesSpraakStem,
  moetZwijgen,
} from '../src/spraak.ts';

const stemmen = [
  { name: 'Google US English', lang: 'en-US', localService: false, voiceURI: 'en-us' },
  { name: 'Microsoft Frank - Dutch (Netherlands)', lang: 'nl-NL', localService: true, voiceURI: 'ms-frank' },
  { name: 'Microsoft Colette - Dutch (Belgium)', lang: 'nl-BE', localService: true, voiceURI: 'ms-colette' },
];

test('Lola praat en de gebruiker begint gewoon te praten: Lola zwijgt', () => {
  const beslissing = beslisHerkenning('wacht even', true);
  assert.equal(beslissing.actie, 'zwijg');
  assert.equal(moetZwijgen(true, 'wacht even'), true);
  assert.equal(moetZwijgen(false, 'wacht even'), false);
  assert.equal(moetZwijgen(true, '   '), false);
});

test('Hey Lola terwijl Lola praat laat haar zwijgen en houdt de rest over', () => {
  const beslissing = beslisHerkenning('Hey Lola, vertel eens verder', true);
  assert.equal(beslissing.actie, 'zwijg');
  assert.equal(beslissing.waakwoord, true);
  assert.equal(beslissing.tekst, 'vertel eens verder');
});

test('stop terwijl Lola praat laat haar zwijgen zonder nieuwe vraag', () => {
  const beslissing = beslisHerkenning('Stop!', true);
  assert.equal(beslissing.actie, 'zwijg');
  assert.equal(beslissing.tekst, '');
  assert.equal(isStopOpdracht('stop'), true);
  assert.equal(isStopOpdracht('stil'), true);
  assert.equal(isStopOpdracht('Wacht even'), false);
});

test('als Lola stil is wordt Hey Lola en gewone spraak behandeld', () => {
  const waak = beslisHerkenning('Hey Lola, hoe laat is het?', false);
  assert.equal(waak.actie, 'behandel');
  assert.equal(waak.waakwoord, true);
  assert.equal(waak.tekst, 'hoe laat is het?');

  const gewoon = beslisHerkenning('hoe laat is het?', false);
  assert.equal(gewoon.actie, 'behandel');
  assert.equal(gewoon.waakwoord, false);
  assert.equal(gewoon.tekst, 'hoe laat is het?');

  assert.equal(beslisHerkenning('   ', false).actie, 'negeer');
});

test('Lola hoort zichzelf niet: eigen zinnen tijdens praten worden nooit een vraag', () => {
  const beslissing = beslisHerkenning('Ik ben Lola en ik lees dit voor.', true);
  assert.equal(beslissing.actie, 'zwijg');
  assert.equal(beslissing.tekst, '');
  assert.equal(beslissing.waakwoord, false);
});

test('microfoon geweigerd geeft een melding, stilte en afgebroken niet', () => {
  const geweigerd = beslisMicrofoonFout('not-allowed');
  assert.match(geweigerd ?? '', /Microfoon geweigerd/);
  assert.match(beslisMicrofoonFout('service-not-allowed') ?? '', /Microfoon geweigerd/);
  assert.match(beslisMicrofoonFout('audio-capture') ?? '', /Geen microfoon/);
  assert.match(beslisMicrofoonFout(undefined) ?? '', /niet bereikbaar/);
  assert.equal(beslisMicrofoonFout('no-speech'), null);
  assert.equal(beslisMicrofoonFout('aborted'), null);
});

test('geen Nederlandse stem: melding en geen stem', () => {
  const keuze = kiesSpraakStem([stemmen[0]], null);
  assert.equal(keuze.stem, null);
  assert.match(keuze.melding ?? '', /Geen Nederlandse stem/);
});

test('stem verdwenen: valt terug op een andere Nederlandse stem met melding', () => {
  const keuze = kiesSpraakStem(stemmen, 'bestaat-niet-meer');
  assert.equal(keuze.stem?.id, 'ms-colette');
  assert.match(keuze.melding ?? '', /niet meer beschikbaar/);
});
