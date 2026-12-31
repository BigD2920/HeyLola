import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  PIP_NIET_MOGELIJK,
  escapeer,
  kleineLolaDocument,
  kleineLolaInhoud,
  kleineLolaStand,
  pipMogelijk,
} from '../src/kleineLola.ts';
import type { MeekijkenGegevens, Taak } from '../src/types.ts';

const nu = new Date('2026-12-31T10:00:00Z');

function taak(extra: Partial<Taak> & Pick<Taak, 'id' | 'stand'>): Taak {
  return {
    opdracht: 'Iets doen',
    uitvoerder: 'kilo',
    nakijker: null,
    pogingen: 0,
    gemaakt: '2026-12-31T09:50:00Z',
    gewijzigd: '2026-12-31T09:55:00Z',
    bewijs: null,
    ...extra,
  };
}

const leeg: MeekijkenGegevens = { taken: [], limieten: [] };

test('zonder taken is Kleine Lola rustig en verzint ze niets', () => {
  const stand = kleineLolaStand(leeg, false, nu);
  assert.equal(stand.titel, 'Lola');
  assert.equal(stand.kleur, 'rust');
  assert.deepEqual(stand.regels, ['Lola is rustig.']);
});

test('een taak die op jouw ja wacht staat vooraan', () => {
  const gegevens: MeekijkenGegevens = {
    taken: [taak({ id: '1', stand: 'wacht-op-ja', opdracht: 'Verstuur de mail' })],
    limieten: [],
  };
  const stand = kleineLolaStand(gegevens, false, nu);
  assert.equal(stand.titel, 'Lola wacht op jou');
  assert.equal(stand.kleur, 'werk');
  assert.equal(stand.regels[0], 'Wacht op jouw ja: 1 taak');
});

test('bij honderd taken toont ze alleen de eerste uitvoerder en een korte opdracht', () => {
  const taken: Taak[] = [];
  for (let i = 0; i < 200; i++) {
    taken.push(
      taak({
        id: String(i),
        stand: i < 100 ? 'klaar' : i < 198 ? 'bezig' : 'wacht-op-ja',
        uitvoerder: i === 100 ? 'opencode' : 'kilo',
        opdracht: i === 100 ? `${'lange opdracht '.repeat(10)}einde` : `taak ${i}`,
        gewijzigd: `2026-12-31T09:${String(59 - (i % 50)).padStart(2, '0')}:00Z`,
      })
    );
  }
  const stand = kleineLolaStand({ taken, limieten: [] }, false, nu);
  assert.equal(stand.regels[0], 'Wacht op jouw ja: 2 taken');
  assert.equal(stand.regels[1], 'Aan het werk: 98');
  assert.ok(stand.regels[2].startsWith('opencode · lange opdracht'));
  assert.ok(stand.regels.length <= 3);
  assert.ok(stand.regels[2].length < 100);
});

test('alleen taken in de wachtrij: geen werkbalk, wel het aantal', () => {
  const gegevens: MeekijkenGegevens = { taken: [taak({ id: 'a', stand: 'klaargezet' })], limieten: [] };
  const stand = kleineLolaStand(gegevens, false, nu);
  assert.equal(stand.titel, 'Lola');
  assert.deepEqual(stand.regels, ['In de wachtrij: 1']);
});

test('noodstop staat los van de taken en is altijd rood', () => {
  const gegevens: MeekijkenGegevens = { taken: [taak({ id: 'a', stand: 'bezig' })], limieten: [] };
  const stand = kleineLolaStand(gegevens, true, nu);
  assert.equal(stand.kleur, 'rood');
  assert.equal(stand.titel, 'Noodstop actief');
  assert.equal(stand.regels.length, 1);
});

test('iets gevaarlijks in een opdracht wordt ge-escaped voor het venster', () => {
  const gegevens: MeekijkenGegevens = {
    taken: [taak({ id: 'x', stand: 'bezig', uitvoerder: '<b>kilo</b>', opdracht: '<img src=x onerror=alert(1)>' })],
    limieten: [],
  };
  const inhoud = kleineLolaInhoud(kleineLolaStand(gegevens, false, nu));
  assert.ok(!inhoud.includes('<img'));
  assert.ok(!inhoud.includes('<b>'));
  assert.ok(inhoud.includes('&lt;img'));
  assert.equal(escapeer(`&<>"'`), '&amp;&lt;&gt;&quot;&#39;');
  assert.match(inhoud, /role="status"|class="kop"/);
});

test('het venster heeft een vaste plek voor de stand en geen scripts', () => {
  const doc = kleineLolaDocument();
  assert.ok(doc.includes('id="kleine-lola"'));
  assert.ok(doc.includes('aria-live="polite"'));
  assert.ok(!doc.toLowerCase().includes('<script'));
});

test('zonder ondersteuning van de browser zegt ze het eerlijk', () => {
  assert.equal(pipMogelijk(undefined), false);
  assert.equal(pipMogelijk({}), false);
  assert.equal(pipMogelijk({ requestWindow: 'ja' }), false);
  assert.equal(pipMogelijk({ requestWindow: async () => null }), true);
  assert.match(PIP_NIET_MOGELIJK, /Chrome of Edge/);
});

test('een open goedkeuring zonder taakrij telt als wachten op jouw ja', () => {
  const stand = kleineLolaStand(leeg, false, nu, 1);
  assert.equal(stand.titel, 'Lola wacht op jou');
  assert.deepEqual(stand.regels, ['Wacht op jouw ja: 1 taak']);
});
