import { test } from 'node:test';
import assert from 'node:assert/strict';
import { maakMeekijkenLijst as lijst, maakAntwoord, formatLimiet } from '../src/meekijken.ts';
import type { Taak, MeekijkenLimiet } from '../src/types.ts';

const nu = new Date('2026-01-03T12:00:00Z');
const tijd = (ms: number) => new Date(nu.getTime() - ms).toISOString();
const taak: Taak = {
  id: 'a', opdracht: 'controleer', stand: 'bezig', uitvoerder: 'Test',
  nakijker: null, pogingen: 1, gemaakt: tijd(5000), gewijzigd: tijd(1000), bewijs: null,
};
const basis: MeekijkenLimiet = {
  naam: 'Test', toestand: 'beschikbaar', maximum: 10, verbruik: 9, tot: null,
};

test('ongeldige wijzigingsdatum krijgt geen verzonnen tijd', () => {
  const regel = lijst([{ ...taak, gewijzigd: 'geen datum' }], [], nu).taken[0];
  assert.equal(regel.duurTekst, 'onbekend');
  assert.equal(regel.duurMs, 0);
});
test('klokverschil maakt duur niet negatief', () => {
  assert.equal(lijst([{ ...taak, gewijzigd: tijd(-500) }], [], nu).taken[0].duurMs, 0);
});
test('uurgrens en daggrens', () => {
  for (const [ms, tekst] of [[59999, 'minder dan een minuut'], [3600000, '1 uur'], [86400000, '1 dag']] as const) {
    assert.equal(lijst([{ ...taak, gewijzigd: tijd(ms) }], [], nu).taken[0].duurTekst, tekst);
  }
});
test('bij gelijke tijd blijft invoervolgorde behouden binnen dezelfde stand', () => {
  const bron = Object.freeze([taak, {...taak, id:'b'}, {...taak,id:'c',stand:'wacht-op-ja' as const}]);
  assert.deepEqual(lijst(bron, [], nu).taken.map(t=>t.id), ['c','a','b']);
  assert.deepEqual(bron.map(t=>t.id), ['a','b','c']);
});
test('een gestopte taak wacht niet meer op toestemming', () => {
  const eerst = lijst([{...taak, stand:'wacht-op-ja'}], [], nu);
  const later = lijst([{...taak, stand:'gestopt'}], [], nu);
  assert.equal(eerst.wachtOpGebruiker.length, 1);
  assert.deepEqual(later.wachtOpGebruiker, []);
  assert.equal(later.taken[0].standLabel, 'Gestopt');
});
test('woorden in een opdracht veranderen de toestemming niet', () => {
  const r = lijst([{...taak, opdracht:'ja, wacht-op-ja, klaar'}], [], nu);
  assert.equal(r.taken[0].stand, 'bezig');
  assert.equal(r.taken[0].opGebruiker, false);
});
test('exacte verbruiksgrens en overschrijding', () => {
  for (const n of [9,10,11]) {
    const r = lijst([], [{...basis, verbruik:n}], nu);
    assert.equal(r.zonderVerbruik.length, n < 10 ? 0 : 1);
    assert.equal(r.leeg, false);
  }
});
test('niet-eindige waarden blijven buiten de melding', () => {
  const r = lijst([], [{...basis, maximum:Infinity, verbruik:NaN}], nu).limieten[0];
  assert.equal(r.maximum, null);
  assert.equal(r.verbruik, 0);
  assert.doesNotMatch(formatLimiet(r,nu), /NaN|Infinity/);
});
test('pauze zonder geldig eindtijdstip geeft geen fictieve kloktijd', () => {
  const r = lijst([], [{...basis,toestand:'op-pauze',tot:'?'}], nu);
  assert.equal(r.zonderVerbruik.length,1);
  assert.match(formatLimiet(r.limieten[0],nu), /onbekend tijdstip/);
});
test('honderd keer verversen verandert het origineel niet', () => {
  const bron = Object.freeze({...basis, verbruik: -1});
  for (let i=0;i<100;i++) {
    const r = lijst([], [bron], nu);
    assert.equal(r.limieten[0].verbruik,0);
    assert.equal(bron.verbruik,-1);
  }
});
test('vier gepauzeerde programma’s krijgen een samenvatting', () => {
  const r = lijst([], ['D','B','A','C'].map(naam=>({...basis,naam,verbruik:10})), nu);
  assert.match(maakAntwoord(r,'wie'), /A, B, C en nog 1/);
});
