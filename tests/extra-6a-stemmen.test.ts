import assert from 'node:assert/strict';
import { test } from 'node:test';
import { kiesStem, nederlandseStemmen, voorlezen } from '../src/stemmen.ts';
import type { BrowserStem } from '../src/stemmen.ts';

const stem = (o: Partial<BrowserStem> = {}): BrowserStem =>
  ({ name: 'Stem', lang: 'nl-NL', localService: true, voiceURI: 'stem', ...o });
const lees = (t: string) => voorlezen(t).tekst;

test('1. vreemde invoer geeft een leeg resultaat en geen fout', () => {
  for (const raar of [null, undefined, 5, {}, []]) {
    assert.equal(voorlezen(raar as string).tekst, '');
    assert.deepEqual(nederlandseStemmen(raar as BrowserStem[]), []);
    assert.equal(kiesStem(raar as BrowserStem[], null).stem, null);
  }
  assert.deepEqual(nederlandseStemmen([null, {}, { lang: 'nl-NL' }] as BrowserStem[]), []);
});

test('2. twijfel over waar het geluid blijft is nooit "op je pc"', () => {
  for (const localService of [undefined, null, 'false', 1]) {
    assert.equal(nederlandseStemmen([stem({ localService: localService as unknown as boolean })])[0].geluid, 'gaat via internet');
  }
});

test('3. taalcodes: streepje, laagstreepje, schrift en lookalikes', () => {
  const streek = (lang: string) => nederlandseStemmen([stem({ lang })])[0]?.streek;
  assert.equal(streek('nl_BE'), 'Vlaams');
  assert.equal(streek('NL-be'), 'Vlaams');
  assert.equal(streek('nl-Latn-BE'), 'Vlaams');
  assert.equal(streek('nl'), 'Nederlands');
  assert.equal(streek('nld'), undefined);
  assert.equal(streek('be-NL'), undefined);
});

test('4. alleen tekens zonder woorden: niets voorlezen', () => {
  for (const t of ['---', '***', '...', '?!', '> ', '# ', '| --- | --- |', '👍']) {
    const r = voorlezen(t);
    assert.equal(r.tekst, '', JSON.stringify(t));
    assert.match(r.melding ?? '', /niets/);
  }
});

test('5. alleen code: niets voorlezen, maar er staat wel iets op het scherm', () => {
  const r = voorlezen('~~~\nrm -rf map\n~~~');
  assert.equal(r.tekst, '');
  assert.equal(r.meerOpScherm, true);
});

test('6. een webadres aan het einde van een zin neemt de punt niet mee', () => {
  const r = voorlezen('Zie https://example.com/a. Twee. Drie. Vier.');
  assert.equal(r.tekst, 'Zie. Twee. Drie.');
  assert.equal(r.meerOpScherm, true);
  assert.equal(lees('Zie [uitleg](https://example.com/a_(b)) hier.'), 'Zie uitleg hier.');
  assert.equal(lees('Zie <https://example.com> hier.'), 'Zie hier.');
  assert.equal(lees('Zie voorbeeld.be/pad?x=1 hier.'), 'Zie hier.');
});

test('7. tekens met betekenis blijven staan', () => {
  for (const t of ['3 * 4 is 12.', 'Het is ~5 euro.', 'Dat is C# en geen C.', 'Neem 5 > 3 als voorbeeld.', 'Open mijn_bestand nu.']) {
    assert.equal(lees(t), t);
  }
  assert.equal(lees('**Let op**: *echt* _waar_ en ~~oud~~ weg, voor *5 euro*.'), 'Let op: echt waar en oud weg, voor 5 euro.');
});

test('8. kleine letters na een punt tellen ook als nieuwe zin', () => {
  const r = voorlezen('een ding. twee dingen. drie dingen. vier dingen.');
  assert.equal(r.tekst, 'een ding. twee dingen. drie dingen.');
  assert.equal(r.meerOpScherm, true);
});

test('9. een zin die op enz. eindigt slikt de volgende niet op', () => {
  const r = voorlezen('We kochten brood, melk, enz. Daarna gingen we weg. Het regende. Dat was het.');
  assert.equal(r.tekst, 'We kochten brood, melk, enz. Daarna gingen we weg. Het regende.');
  assert.equal(r.meerOpScherm, true);
});

test('10. koppen en alinea zonder punt tellen apart, een afgebroken regel niet', () => {
  const r = voorlezen('# Kop\n\nEerste alinea\n\nTweede alinea\n\nDerde alinea');
  assert.equal(r.tekst, 'Kop. Eerste alinea. Tweede alinea');
  assert.equal(r.meerOpScherm, true);
  const lang = 'Dit is een vrij lange regel die door het programma halverwege is\nafgebroken en gewoon doorloopt.';
  assert.equal(lees(lang), lang.replace('\n', ' '));
});

test('11. versies, tijden en bestandsnamen splitsen geen zin', () => {
  const t = 'Versie 1.2.3 van Node.js start om 9.30 uur in server.ts vandaag.';
  assert.equal(lees(t), t);
  assert.equal(voorlezen(t).meerOpScherm, false);
});

test('12. precies drie zinnen meldt niets, vier wel, ook met Windows-regeleinden', () => {
  assert.equal(voorlezen('Een.\r\nTwee.\r\nDrie.').meerOpScherm, false);
  assert.equal(voorlezen('Een.\r\nTwee.\r\nDrie.\r\nVier.').meerOpScherm, true);
});

test('13. HTML wordt niet voorgelezen', () => {
  assert.equal(lees('Hallo<br>daar <b>jij</b><!-- geheim -->.'), 'Hallo daar jij.');
});

test('14. zeer lange tekst blijft snel en kort', () => {
  for (const stuk of ['Zin nummer een. ', '*', '`', '[a](', '<', '- punt\n', '_a ', '![', 'a.b-']) {
    const start = performance.now();
    voorlezen(stuk.repeat(20_000));
    assert.ok(performance.now() - start < 1500, stuk);
  }
});
