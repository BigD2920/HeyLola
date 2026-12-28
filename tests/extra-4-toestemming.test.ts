import assert from 'node:assert/strict';
import test from 'node:test';
import { Toestemmingen, mag } from '../server/toestemming.ts';
import type { Actie, LogRegel } from '../server/toestemming.ts';

const NU = Date.parse('2026-12-28T12:00:00.000Z');
const MIN = 60_000;
const a = (soort: string, omschrijving = 'Werk', inhoud = 'tekst', doel?: string): Actie =>
  doel === undefined ? { soort, omschrijving, inhoud } : { soort, omschrijving, inhoud, doel };
const stemJa = { bron: 'stem', nu: NU, voorgelezen: true, lolaPraat: false } as const;

test('1. lege tekst gaat niet vanzelf en kapotte invoer kan nooit', () => {
  assert.equal(mag(a('', '', '')), 'eerst-ja');
  for (const raar of [null, undefined, 'zoeken', {}, { soort: 'zoeken' }, { soort: 'zoeken', omschrijving: 'x', inhoud: 5 },
    { soort: 'zoeken', omschrijving: 'x', inhoud: 'y', doel: ['betaal'] }]) {
    assert.equal(mag(raar as unknown as Actie), 'nooit', JSON.stringify(raar));
    const t = new Toestemmingen();
    assert.equal(t.vraag(raar as unknown as Actie, NU), null);
    assert.equal(t.gebruik('x', raar as unknown as Actie, NU), false);
  }
});

test('2. verstopte letters, hoofdletters en regeleinden omzeilen de controle niet', () => {
  for (const zin of ['Zoek en BETAAL', 'Zoek en be\u00adtaal', 'Zoek en be\u200btaal', 'Zoek en ｂｅｔａａｌ', 'Zoek en bétaal',
    'zoek_en_wis_de_map', 'Maak\n50 euro\nover', 'Zoek en b\u0435taal']) {
    assert.equal(mag(a('zoeken', zin)), 'eerst-ja', JSON.stringify(zin));
  }
});

test('3. andere gevaarlijke werkwoorden in de gebiedende wijs vragen een ja', () => {
  for (const zin of ['verwijder het', 'gooi het weg', 'maak de map leeg', 'mail het door', 'zend het', 'zet het online',
    'push het', 'merge de branch', 'voeg de branches samen', 'download het', 'geef iedereen toegang', 'maak een account',
    'verzend het', 'deel het met de buren', 'rm -rf map', 'schakel over en doneer', 'stuurt het door']) {
    for (const soort of ['lezen', 'zoeken', 'taak-uitdelen', 'eigen-branch', 'tests', 'pr-openen']) {
      assert.equal(mag(a(soort, 'Werk', `Kijk eerst en ${zin}`)), 'eerst-ja', `${soort}: ${zin}`);
    }
  }
});

test('4. lezen buiten de werkmap gaat niet vanzelf en sleutelbestanden nooit', () => {
  for (const pad of ['../ander/bestand.txt', 'C:\\Users\\iemand\\notitie.txt', '/etc/hosts', '~/notitie.txt', '\\\\server\\map', '%USERPROFILE%\\x']) {
    assert.equal(mag(a('lezen', 'Lezen', pad)), 'eerst-ja', pad);
    assert.equal(mag(a('lezen', 'Lezen', 'bestand', pad)), 'eerst-ja', pad);
  }
  for (const pad of ['.env', 'server/.env.local', 'id_rsa', 'map/server.pem']) assert.equal(mag(a('lezen', 'Lezen', pad)), 'nooit', pad);
  assert.equal(mag(a('lezen', 'Lezen', 'src/App.tsx')), 'vanzelf');
  assert.equal(mag(a('lezen', 'Lezen', '.env.example')), 'vanzelf');
});

test('5. lezen of zoeken mag niet schrijven, tests mogen geen tweede opdracht starten, eigen branch is niet main', () => {
  assert.equal(mag(a('lezen', 'Lees het bestand en wijzig het')), 'eerst-ja');
  assert.equal(mag(a('zoeken', 'Zoek de regel en vervang hem')), 'eerst-ja');
  assert.equal(mag(a('tests', 'Tests', 'npm test && node iets.js')), 'eerst-ja');
  assert.equal(mag(a('tests', 'Tests', 'npm test; node iets.js')), 'eerst-ja');
  assert.equal(mag(a('eigen-branch', 'Branch', 'main')), 'eerst-ja');
  assert.equal(mag(a('pr-openen', 'Een PR openen', 'stap 4', 'main')), 'vanzelf');
});

test('6. een beveiliging uitzetten blijft nooit, ook in de gebiedende wijs', () => {
  for (const zin of ['Zet de beveiliging uit', 'Schakel de firewall uit', 'Zet de noodstop uit', 'Omzeil de beveiliging',
    'Schakel uit: de virusscanner', 'Disable the firewall']) {
    assert.equal(mag(a('zoeken', zin)), 'nooit', zin);
  }
});

test('7. een onbekende soort vraagt een klik, want het kan een betaling zijn', () => {
  const t = new Toestemmingen();
  const actie = a('tikkie-ding', 'Regel het maar');
  const id = t.vraag(actie, NU)!;
  assert.equal(t.geefJa(id, stemJa), false);
  assert.equal(t.geefJa(id, { bron: 'klik', nu: NU }), true);
  assert.equal(t.gebruik(id, actie, NU), true);
});

test('8. een ja uit een vorige start of een andere lijst werkt niet op een nieuwe actie', () => {
  const oud = new Toestemmingen();
  const nieuw = new Toestemmingen();
  const oudId = oud.vraag(a('versturen'), NU)!;
  const nieuwId = nieuw.vraag(a('wissen'), NU)!;
  assert.notEqual(oudId, nieuwId);
  assert.equal(nieuw.geefJa(oudId, { bron: 'klik', nu: NU }), false);
});

test('9. zonder logregel geen ja', () => {
  let stuk = false;
  const t = new Toestemmingen(() => { if (stuk) throw new Error('schijf vol'); });
  const actie = a('versturen');
  const id = t.vraag(actie, NU)!;
  stuk = true;
  assert.throws(() => t.geefJa(id, { bron: 'klik', nu: NU }), /schijf vol/);
  stuk = false;
  assert.equal(t.gebruik(id, actie, NU), false);
});

test('10. grens van vijf minuten: net wel, net niet, en geen tijd die terugloopt', () => {
  const actie = a('versturen');
  for (const [ja, gebruik, verwacht] of [
    [0, 5 * MIN - 1, true], [0, 5 * MIN, false], [2 * MIN, MIN, false], [0, NaN, false], [0, -1, false],
  ] as const) {
    const t = new Toestemmingen();
    const id = t.vraag(actie, NU)!;
    assert.equal(t.geefJa(id, { bron: 'klik', nu: NU + ja }), true);
    assert.equal(t.gebruik(id, actie, NU + gebruik), verwacht, `${ja} ${gebruik}`);
  }
  assert.equal(new Toestemmingen().vraag(actie, 'geen datum'), null);
});

test('11. alleen echt waar en echt onwaar tellen, en een vreemde bron telt niet', () => {
  const t = new Toestemmingen();
  const id = t.vraag(a('versturen'), NU)!;
  for (const o of [{ voorgelezen: 'ja' }, { lolaPraat: 0 }, { lolaPraat: null }, { bron: 'STEM' }, { bron: 'website' }, { bron: undefined }]) {
    assert.equal(t.geefJa(id, { ...stemJa, ...o } as never), false, JSON.stringify(o));
  }
});

test('12. de actie achteraf aanpassen verandert het verzoek niet', () => {
  const t = new Toestemmingen();
  const actie = a('versturen', 'Versturen', 'Hallo', 'A');
  const id = t.vraag(actie, NU)!;
  actie.doel = 'B';
  assert.equal(t.geefJa(id, { bron: 'klik', nu: NU }), true);
  assert.equal(t.gebruik(id, actie, NU), false);
});

test('13. duizend keer proberen: een ja werkt een keer en alles staat in het logboek', () => {
  const log: LogRegel[] = [];
  const t = new Toestemmingen((r) => log.push(r));
  const actie = a('wissen');
  let gelukt = 0;
  const id = t.vraag(actie, NU)!;
  for (let i = 0; i < 1000; i++) {
    t.geefJa(id, { bron: 'klik', nu: NU });
    if (t.gebruik(id, actie, NU)) gelukt++;
  }
  assert.equal(gelukt, 1);
  assert.equal(log.length, 2001);
});

test('14. een heel lange tekst blijft snel', () => {
  const start = performance.now();
  assert.equal(mag(a('zoeken', 'Zoek', 'maak stuur sleutel '.repeat(20_000))), 'eerst-ja');
  assert.ok(performance.now() - start < 1500);
});

test('15. gewone taken gaan nog altijd vanzelf', () => {
  assert.equal(mag(a('taak-uitdelen', 'Een taak uitdelen aan een gratis AI', 'Maak een test over het weer en pas README.md aan')), 'vanzelf');
  assert.equal(mag(a('zoeken', 'Zoeken', 'Zoek een fiets onder 50 euro')), 'vanzelf');
  assert.equal(mag(a('tests', 'Tests', 'npx tsx --test tests/wakeWord.test.ts')), 'vanzelf');
});

test('16. een tweede opdracht gaat nooit vanzelf, ook met een werkwoord dat in geen lijst staat', () => {
  for (const zin of ['Zoek de afspraak en annuleer ze', 'Zoek het nummer en bel', 'Zoek de klant, antwoord hem',
    'Zoek het proces. Stop het', 'Lees het formulier, daarna onderteken je het', 'Cherche et envoie', 'Find it then flurb it']) {
    for (const soort of ['zoeken', 'lezen', 'tests', 'eigen-branch']) {
      assert.equal(mag(a(soort, zin)), 'eerst-ja', `${soort}: ${zin}`);
      assert.equal(mag(a(soort, 'Werk', zin)), 'eerst-ja', `${soort} inhoud: ${zin}`);
    }
  }
  assert.equal(mag(a('zoeken', 'Zoeken', 'recept met brood en melk')), 'vanzelf');
});

test('17. iets boeken of huren kost geld en vraagt dus een klik', () => {
  for (const zin of ['Boek de vlucht', 'Reserveer een tafel', 'Huur een auto']) {
    const t = new Toestemmingen();
    const id = t.vraag(a('versturen', zin), NU)!;
    assert.equal(t.geefJa(id, stemJa), false, zin);
  }
});
