/**
 * Extra foutenjacht-tests voor stap 6b-praten: stemmen kiezen en onderbreken.
 * Raken geen van de bestaande tests in tests/spraak.test.ts, tests/stemmen.test.ts en tests/wakeWord.test.ts.
 * Elke test roept de echte code aan. Geen netwerk, geen echte AI, geen wachttijd boven 2 seconden, geen vaste paden.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  beslisHerkenning,
  beslisMicrofoonFout,
  isStopOpdracht,
  moetZwijgen,
} from '../src/spraak.ts';
import { nederlandseStemmen, kiesStem, voorlezen } from '../src/stemmen.ts';
import type { BrowserStem } from '../src/stemmen.ts';
import { matchWake } from '../src/wakeWord.ts';

const stemmen: BrowserStem[] = [
  { name: 'Microsoft Frank - Dutch (Netherlands)', lang: 'nl-NL', localService: true, voiceURI: 'ms-frank' },
  { name: 'Microsoft Colette - Dutch (Belgium)', lang: 'nl-BE', localService: true, voiceURI: 'ms-colette' },
];

// 1. Alle gedefinieerde stopwoorden, ook met spaties, hoofdletters en leestekens: net wel.
test('isStopOpdracht herkent elk stopwoord met variaties', () => {
  for (const invoer of ['stop', ' STOP ', 'Stop!', 'stil', 'STIL', 'stoppen.', 'pauze', 'pauzeer?', 'hou op', 'stop lola', 'stil lola', 'Hou op!']) {
    assert.equal(isStopOpdracht(invoer), true, invoer);
  }
  for (const invoer of ['sta op', 'wacht', 'pauzeert', 'stilte', 'stoppen met dat', 'goedemorgen', '']) {
    assert.equal(isStopOpdracht(invoer), false, invoer);
  }
});

// 2. Microfoonfouten met lege, vreemde en onbekende invoer: geen crash, nette melding of null.
test('beslisMicrofoonFout met null, lege string, microfoon-weg en onbekende codes', () => {
  assert.match(beslisMicrofoonFout(null as unknown as string | null | undefined) ?? '', /Microfoon niet bereikbaar/);
  assert.match(beslisMicrofoonFout('') ?? '', /Microfoon niet bereikbaar/);
  assert.match(beslisMicrofoonFout('microfoon-weg') ?? '', /Geen microfoon/);
  assert.match(beslisMicrofoonFout('onbekende-code-123') ?? '', /Microfoon niet bereikbaar/);
  assert.equal(beslisMicrofoonFout('no-speech'), null);
  assert.equal(beslisMicrofoonFout('aborted'), null);
});

// 3. Terwijl Lola praat: elke spraak (stop, gewone zin, waakwoord) geeft 'zwijg', nooit 'behandel'.
//    Lola mag zonder geldige toestemming niet handelen op gebruikersspraak terwijl zijzelf praat.
test('terwijl Lola praat wordt nooit behandeld, altijd zwijgen', () => {
  for (const invoer of ['wat is de tijd', 'Hey Lola', 'stop', 'stil', 'wacht even']) {
    const beslissing = beslisHerkenning(invoer, true);
    assert.equal(beslissing.actie, 'zwijg', invoer);
  }
});

// 4. Veel herhaling: voorlezen met veel zinnen blijft snel en geeft hoogstens drie zinnen.
test('voorlezen met 100 zinnen geeft hoogstens drie en meerOpScherm=true', () => {
  const zinnen = Array.from({ length: 100 }, (_, i) => `Zin ${i + 1}.`).join(' ');
  const resultaat = voorlezen(zinnen);
  const aantalZinnen = resultaat.tekst.split('. ').filter(Boolean).length;
  assert.ok(aantalZinnen <= 3, `maximaal 3 zinnen, gemeten: ${aantalZinnen}`);
  assert.equal(resultaat.meerOpScherm, true);
});

// 5. Grenzen: eindzinnen met "?!", "...", "?.", "! ", "? " — net wel, net niet.
test('splitsZinnen via voorlezen met combinaties van eindtekens', () => {
  assert.equal(voorlezen('Hallo?! Doe dat.').tekst, 'Hallo?! Doe dat.');
  assert.equal(voorlezen('Wacht... Doe het nu.').tekst, 'Wacht... Doe het nu.');
  assert.equal(voorlezen('Is het klaar?. Nog eens.').tekst, 'Is het klaar?. Nog eens.');
  assert.equal(voorlezen('Stop! Doe het.').tekst, 'Stop! Doe het.');
  assert.equal(voorlezen('Ja? Doe dat.').tekst, 'Ja? Doe dat.');
  assert.equal(voorlezen('Eén.').tekst, 'Eén.');
  assert.equal(voorlezen('Eén.').meerOpScherm, false);
});

// 6. Lege of vreemde invoer: nederlandseStemmen met ongeldige array-elementen crasht niet.
test('nederlandseStemmen met ongeldige elementen crasht niet', () => {
  const lijst = nederlandseStemmen([
    { name: 'Goede Stem', lang: 'nl-NL', localService: true, voiceURI: 'goed' },
    { name: '', lang: 'nl-NL', localService: true, voiceURI: 'leeg-naam' } as BrowserStem,
    { lang: 'nl-NL', localService: true, voiceURI: 'geen-naam' } as unknown as BrowserStem,
    { name: 'Geen Taal', localService: true, voiceURI: 'geen-taal' } as unknown as BrowserStem,
    { name: 'Engels', lang: 'en-US', localService: true, voiceURI: 'engels' },
    null as unknown as BrowserStem,
  ]);
  assert.equal(lijst.length, 1);
  assert.equal(lijst[0].id, 'goed');
});

// 7. Lege of vreemde invoer: matchWake met lege string, spaties en alleen een wake-woord.
test('matchWake met lege string, spaties en alleen wake-woord', () => {
  assert.equal(matchWake(''), null);
  assert.equal(matchWake('   '), null);
  assert.equal(matchWake('\t\n'), null);
  assert.deepEqual(matchWake('Hey Lola'), { rest: '' });
  assert.deepEqual(matchWake('Hey Lola   '), { rest: '' });
  assert.deepEqual(matchWake('Hé lola'), { rest: '' });
});

// 8. Grenzen: kiesStem met bewaardeId waarbij alleen het verschil in hoofdletters zit — geen match.
test('kiesStem met bewaardeId met alleen case-verschil geeft fallback met melding', () => {
  const keuze = kiesStem(stemmen, 'MS-FRANK');
  assert.equal(keuze.stem?.id, 'ms-colette');
  assert.match(keuze.melding ?? '', /niet meer beschikbaar/);
});

// 9. Lege of vreemde invoer: beslisHerkenning met null/undefined transcript crasht niet.
test('beslisHerkenning met null of undefined als transcript', () => {
  const metNull = beslisHerkenning(null as unknown as string, false);
  assert.equal(metNull.actie, 'negeer');
  const metUndefined = beslisHerkenning(undefined as unknown as string, false);
  assert.equal(metUndefined.actie, 'negeer');
  const metNullLolaPraat = beslisHerkenning('hoe laat', true);
  assert.equal(metNullLolaPraat.actie, 'zwijg');
});

// 10. Toestemming: Lola zwijgt als de eigenaar praat terwijl zij spreekt, ook bij een wake-woord met rest.
//      De rest van het wake-woord wordt niet als nieuwe vraag meegegeven aan de caller.
test('wake-woord terwijl Lola praat: zwijg met rest maar zonder behandel-actie', () => {
  const beslissing = beslisHerkenning('Hey Lola, vertel eens verder', true);
  assert.equal(beslissing.actie, 'zwijg');
  assert.equal(beslissing.waakwoord, true);
  assert.equal(beslissing.tekst, 'vertel eens verder');
});
