/**
 * Foutenjacht-tests voor src/spraak.ts (stap x-6b-praten).
 * Raken geen van de bestaande tests in tests/spraak.test.ts.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  beslisHerkenning,
  beslisMicrofoonFout,
  isStopOpdracht,
  kiesSpraakStem,
  moetZwijgen,
} from '../src/spraak.ts';
import type { BrowserStem } from '../src/stemmen.ts';

// ─── moetZwijgen ────────────────────────────────────────────────────────────

// 1. Lege string (alleen spaties) telt niet als spraak: Lola hoeft niet te zwijgen.
test('moetZwijgen: spaties-string is geen spraak, Lola blijft praten', () => {
  assert.equal(moetZwijgen(true, '   '), false);
  assert.equal(moetZwijgen(true, '\t'), false);
  assert.equal(moetZwijgen(true, '\n'), false);
});

// 2. Als Lola stil is, mag ze nooit zwijgen wegens herkende spraak.
test('moetZwijgen: altijd false als Lola niet praat', () => {
  assert.equal(moetZwijgen(false, 'iets herkend'), false);
  assert.equal(moetZwijgen(false, 'Hey Lola'), false);
  assert.equal(moetZwijgen(false, 'stop'), false);
});

// ─── isStopOpdracht ──────────────────────────────────────────────────────────

// 3. Alle varianten in STOPWOORDEN worden herkend.
test('isStopOpdracht: alle bekende stopwoorden worden herkend', () => {
  for (const w of ['stop', 'stil', 'stoppen', 'pauze', 'pauzeer', 'hou op', 'stop lola', 'stil lola']) {
    assert.equal(isStopOpdracht(w), true, `'${w}' moet een stopwoord zijn`);
  }
});

// 4. Stopwoord met hoofdletters en leestekens wordt herkend dankzij normaliseer().
test('isStopOpdracht: hoofdletters en leestekens worden genormaliseerd', () => {
  assert.equal(isStopOpdracht('STOP'), true);
  assert.equal(isStopOpdracht('Stil!'), true);
  assert.equal(isStopOpdracht('Pauze.'), true);
  assert.equal(isStopOpdracht('PAUZEER!'), true);
});

// 5. Gewone zinnen die toevallig "stop" bevatten zijn geen stopbevel.
test('isStopOpdracht: zinnen die stop bevatten maar geen bevel zijn worden afgewezen', () => {
  assert.equal(isStopOpdracht('ik ga nu stoppen met lachen'), false);
  assert.equal(isStopOpdracht('vertel me over een bushalte stop'), false);
  assert.equal(isStopOpdracht('dit is een lange zin met stop erin'), false);
});

// ─── beslisHerkenning ────────────────────────────────────────────────────────

// 6. Lege string (null/undefined/spaties) wordt altijd genegeerd, ongeacht lolaPraat.
test('beslisHerkenning: lege, null en undefined input worden altijd genegeerd', () => {
  for (const praat of [true, false]) {
    assert.equal(beslisHerkenning('', praat).actie, 'negeer', `praat=${praat}`);
    assert.equal(beslisHerkenning('   ', praat).actie, 'negeer', `praat=${praat} spaties`);
    assert.equal(beslisHerkenning(null as unknown as string, praat).actie, 'negeer', `praat=${praat} null`);
    assert.equal(beslisHerkenning(undefined as unknown as string, praat).actie, 'negeer', `praat=${praat} undefined`);
  }
});

// 7. Twee dingen tegelijk: Hey Lola én een stopwoord terwijl Lola praat →
//    het waakwoord wint (actie=zwijg, waakwoord=true) en er is geen nieuwe vraag als rest leeg is.
test('beslisHerkenning: Hey Lola terwijl Lola praat → zwijg, waakwoord=true', () => {
  const beslissing = beslisHerkenning('Hey Lola stop', true);
  assert.equal(beslissing.actie, 'zwijg');
  assert.equal(beslissing.waakwoord, true);
  // 'stop' is de rest na 'Hey Lola '; die rest mag klein zijn maar mag niet de beslissing omgooien
});

// 8. Lola praat en de gebruiker zegt precies "stop lola" (twee woorden): zwijg.
test('beslisHerkenning: "stop lola" terwijl Lola praat → zwijg zonder nieuwe vraag', () => {
  const beslissing = beslisHerkenning('stop lola', true);
  assert.equal(beslissing.actie, 'zwijg');
  assert.equal(beslissing.tekst, '');
});

// 9. Waakwoord gevolgd door een lege rest (alleen "Hey Lola") terwijl Lola stil is:
//    actie=behandel, waakwoord=true, tekst is leeg of een lege string.
test('beslisHerkenning: alleen "Hey Lola" zonder vervolg terwijl Lola stil is → behandel, lege rest', () => {
  const beslissing = beslisHerkenning('Hey Lola', false);
  assert.equal(beslissing.actie, 'behandel');
  assert.equal(beslissing.waakwoord, true);
  assert.equal(beslissing.tekst.trim(), '');
});

// 10. Herhaling: 100 opeenvolgende aanroepen veranderen de toestand niet
//     (zuivere functies hebben geen state).
test('beslisHerkenning is een zuivere functie zonder interne state', () => {
  for (let i = 0; i < 100; i++) {
    const b = beslisHerkenning('hoe laat is het?', false);
    assert.equal(b.actie, 'behandel');
    assert.equal(b.waakwoord, false);
  }
  for (let i = 0; i < 100; i++) {
    const b = beslisHerkenning('dit is Lola die praat', true);
    assert.equal(b.actie, 'zwijg');
  }
});

// ─── beslisMicrofoonFout ──────────────────────────────────────────────────────

// 11. Lege string en null geven ook een melding (onbekende fout).
test('beslisMicrofoonFout: lege string en null geven een melding (onbekende fout)', () => {
  const leeg = beslisMicrofoonFout('');
  assert.ok(typeof leeg === 'string' && leeg.length > 0, 'lege string moet melding geven');
  const nul = beslisMicrofoonFout(null);
  assert.ok(typeof nul === 'string' && nul.length > 0, 'null moet melding geven');
});

// 12. Onbekende foutcodes worden niet stilgezwegen: er komt een melding terug.
test('beslisMicrofoonFout: onbekende foutcode geeft een generieke melding', () => {
  const melding = beslisMicrofoonFout('network-error');
  assert.ok(typeof melding === 'string' && melding.length > 0, 'onbekende code moet melding geven');
  const melding2 = beslisMicrofoonFout('hardware-failure');
  assert.ok(typeof melding2 === 'string' && melding2.length > 0);
});

// ─── kiesSpraakStem ──────────────────────────────────────────────────────────

// 13. Lege lijst geeft geen stem en een melding (geen toestemming / geen stem aanwezig).
test('kiesSpraakStem: lege stemlijst geeft null en een melding', () => {
  const keuze = kiesSpraakStem([], null);
  assert.equal(keuze.stem, null);
  assert.ok(typeof keuze.melding === 'string' && keuze.melding.length > 0);
});

// 14. Alleen niet-Nederlandse stemmen: ook dan geen stem en een melding.
test('kiesSpraakStem: alleen niet-Nederlandse stemmen geeft null en een melding', () => {
  const stemmen: BrowserStem[] = [
    { name: 'Google English', lang: 'en-US', localService: false, voiceURI: 'en-us' },
    { name: 'Paulina', lang: 'es-MX', localService: true, voiceURI: 'es-mx' },
  ];
  const keuze = kiesSpraakStem(stemmen, null);
  assert.equal(keuze.stem, null);
  assert.match(keuze.melding ?? '', /Nederlandse stem/);
});

// 15. Bewaarde id klopt: geen melding, juiste stem.
test('kiesSpraakStem: bewaarde id die bestaat geeft die stem zonder melding', () => {
  const stemmen: BrowserStem[] = [
    { name: 'Microsoft Frank', lang: 'nl-NL', localService: true, voiceURI: 'ms-frank' },
    { name: 'Microsoft Colette', lang: 'nl-BE', localService: true, voiceURI: 'ms-colette' },
  ];
  const keuze = kiesSpraakStem(stemmen, 'ms-frank');
  assert.equal(keuze.stem?.id, 'ms-frank');
  assert.equal(keuze.melding, null);
});

// 16. Stem verdwijnt halverwege (was ms-frank, nu alleen ms-colette):
//     terugvallen op eerste beschikbare stem, melding "niet meer beschikbaar".
test('kiesSpraakStem: stem verdwijnt halverwege → terugval op eerste stem met melding', () => {
  const stemmen: BrowserStem[] = [
    { name: 'Microsoft Colette', lang: 'nl-BE', localService: true, voiceURI: 'ms-colette' },
  ];
  const keuze = kiesSpraakStem(stemmen, 'ms-frank');
  assert.ok(keuze.stem !== null, 'moet terugvallen op iets');
  assert.match(keuze.melding ?? '', /niet meer beschikbaar/);
});

// 17. Zowel lolaPraat=true als actie='zwijg' zorgen nooit voor actie='behandel':
//     veiligheidsgrens – Lola mag zichzelf nooit als geldige vraag zien.
test('beslisHerkenning: Lola praat → nooit actie=behandel, wat er ook gezegd wordt', () => {
  const zinnen = [
    'ik zou graag een taak willen',
    'wat is het weer vandaag?',
    'kun je me helpen?',
    'open de bestanden',
    'verstuur een mail naar iedereen',
  ];
  for (const zin of zinnen) {
    const b = beslisHerkenning(zin, true);
    assert.notEqual(b.actie, 'behandel', `"${zin}" mag niet behandeld worden terwijl Lola praat`);
  }
});
