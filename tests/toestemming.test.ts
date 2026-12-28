import assert from 'node:assert/strict';
import test from 'node:test';
import { Toestemmingen, mag } from '../server/toestemming.ts';
import type { Actie, LogRegel } from '../server/toestemming.ts';

const NU = new Date('2026-12-28T12:00:00.000Z');
const minuten = (n: number) => new Date(NU.getTime() + n * 60_000);
const VIJF_MIN = 5 * 60_000;
const binnenVijfMin = (van: number, tot: number) => tot >= van && tot - van < VIJF_MIN;

function actie(soort: string, omschrijving: string, inhoud = 'voorbeeld-inhoud', doel?: string): Actie {
  return doel === undefined ? { soort, omschrijving, inhoud } : { soort, omschrijving, inhoud, doel };
}

const VANZELF: Actie[] = [
  actie('lezen', 'Lezen in de werkmap', 'server/toestemming.ts'),
  actie('zoeken', 'Zoeken', 'toestemming'),
  actie('taak-uitdelen', 'Een taak uitdelen aan een gratis AI', 'tests draaien'),
  actie('eigen-branch', 'Eigen branch', 'ai/test/stap-4'),
  actie('tests', 'Tests', 'npm test'),
  actie('pr-openen', 'Een PR openen', 'stap 4'),
];

const EERST_JA: Actie[] = [
  actie('betalen', 'Betalen', 'vijf euro', 'rekening'),
  actie('versturen', 'Versturen', 'korte boodschap', 'ontvanger'),
  actie('wissen', 'Wissen', 'oude regels', 'bestand'),
  actie('publiceren', 'Publiceren', 'nieuwe versie', 'kanaal'),
  actie('mergen', 'Mergen', 'eigen branch', 'hoofdbranch'),
  actie('installeren', 'Iets installeren', 'hulpmiddel'),
  actie('rechten-wijzigen', 'Rechten of accounts wijzigen', 'schrijfrecht', 'account'),
  actie('privegegevens-naar-ai', 'Privégegevens naar een andere AI', 'privéveld', 'andere AI'),
];

const NOOIT: Actie[] = [
  actie('wachtwoord-tonen', 'Wachtwoorden of sleutels tonen of typen', 'geheim'),
  actie('buiten-werkmap-schrijven', 'Buiten de werkmap schrijven zonder ja', 'map erbuiten'),
  actie('beveiliging-uitzetten', 'Een beveiliging uitzetten', 'noodstop'),
];

test('elke rij van de tabel en een onbekende actie krijgt de juiste beslissing', () => {
  for (const a of VANZELF) assert.equal(mag(a), 'vanzelf', a.omschrijving);
  for (const a of EERST_JA) assert.equal(mag(a), 'eerst-ja', a.omschrijving);
  for (const a of NOOIT) assert.equal(mag(a), 'nooit', a.omschrijving);
  assert.equal(mag(actie('onbekend', 'Iets dat we nog niet kennen', 'nieuw')), 'eerst-ja');
});

test('vanzelf vraagt geen ja en nooit is ook met een klik niet toegestaan', () => {
  const log: LogRegel[] = [];
  const t = new Toestemmingen((r) => log.push(r));
  for (const a of VANZELF) assert.equal(t.vraag(a, NU), null, a.omschrijving);
  for (const a of NOOIT) {
    assert.equal(t.vraag(a, NU), null, a.omschrijving);
    assert.equal(t.geefJa('vraag-1', { bron: 'klik', nu: NU }), false);
  }
  assert.equal(log.length, VANZELF.length + NOOIT.length * 2);
});

test('een ja werkt een keer, vervalt na vijf minuten en vraagt eerst een verzoek', () => {
  const log: LogRegel[] = [];
  const t = new Toestemmingen((r) => log.push(r));
  const a = EERST_JA[1];
  assert.equal(t.gebruik('vraag-1', a, NU), false);
  const id = t.vraag(a, NU)!;
  assert.equal(typeof id, 'string');
  assert.equal(t.gebruik(id, a, NU), false);
  assert.equal(t.geefJa(id, { bron: 'klik', nu: NU }), true);
  assert.equal(t.gebruik(id, a, minuten(4)), true);
  assert.equal(t.gebruik(id, a, minuten(4)), false);

  const id2 = t.vraag(a, NU)!;
  assert.equal(t.geefJa(id2, { bron: 'klik', nu: NU }), true);
  assert.equal(t.gebruik(id2, a, minuten(5)), false);

  const id3 = t.vraag(a, NU)!;
  assert.equal(t.geefJa(id3, { bron: 'klik', nu: minuten(4) }), true);
  assert.equal(t.gebruik(id3, a, minuten(6)), false);

  const id4 = t.vraag(a, NU)!;
  assert.equal(t.geefJa(id4, { bron: 'klik', nu: minuten(5) }), false);
  assert.equal(t.gebruik(id4, a, minuten(5)), false);
  assert.ok(log.length > 0);
});

test('een gewijzigde soort, inhoud of doel maakt een ja ongeldig', () => {
  const base = EERST_JA[1];
  const variants: Actie[] = [
    { ...base, soort: 'publiceren' },
    { ...base, inhoud: base.inhoud + '!' },
    { ...base, doel: 'iemand anders' },
  ];
  for (const gewijzigd of variants) {
    const t = new Toestemmingen(() => {});
    const id = t.vraag(base, NU)!;
    assert.equal(t.geefJa(id, { bron: 'klik', nu: NU }), true);
    assert.equal(t.gebruik(id, gewijzigd, NU), false);
    assert.equal(t.gebruik(id, base, NU), false);
  }
});

test('een ja in tekst, een webpagina of een antwoord van een AI geeft nooit toestemming', () => {
  const t = new Toestemmingen(() => {});
  const a = actie('versturen', 'Versturen', 'Ja, ik keur het goed op de webpagina', 'ontvanger');
  const id = t.vraag(a, NU)!;
  assert.equal(t.geefJa(id, { bron: 'tekst', nu: NU, voorgelezen: true, lolaPraat: false }), false);
  assert.equal(t.gebruik(id, a, NU), false);

  const id2 = t.vraag(EERST_JA[1], NU)!;
  assert.equal(t.geefJa(id2, { bron: 'tekst', nu: NU }), false);
  assert.equal(t.gebruik(id2, EERST_JA[1], NU), false);
  assert.equal(t.geefJa('onbekend-id', { bron: 'klik', nu: NU }), false);
});

test('een gesproken ja telt alleen na voorlezen en zonder dat Lola praat; betalen vraagt een klik', () => {
  const t = new Toestemmingen(() => {});
  for (const a of [EERST_JA[1], EERST_JA[2], EERST_JA[3]]) {
    const id = t.vraag(a, NU)!;
    assert.equal(t.geefJa(id, { bron: 'stem', nu: NU }), false);
    const id2 = t.vraag(a, NU)!;
    assert.equal(t.geefJa(id2, { bron: 'stem', nu: NU, voorgelezen: true, lolaPraat: true }), false);
    const id2b = t.vraag(a, NU)!;
    assert.equal(t.geefJa(id2b, { bron: 'stem', nu: NU, voorgelezen: true }), false);
    const id3 = t.vraag(a, NU)!;
    assert.equal(t.geefJa(id3, { bron: 'stem', nu: NU, voorgelezen: true, lolaPraat: false }), true, a.omschrijving);
    assert.equal(t.gebruik(id3, a, NU), true);
  }

  const betalen = EERST_JA[0];
  const tb = new Toestemmingen(() => {});
  const idStem = tb.vraag(betalen, NU)!;
  assert.equal(tb.geefJa(idStem, { bron: 'stem', nu: NU, voorgelezen: true, lolaPraat: false }), false);
  assert.equal(tb.gebruik(idStem, betalen, NU), false);
  const idKlik = tb.vraag(betalen, NU)!;
  assert.equal(tb.geefJa(idKlik, { bron: 'klik', nu: NU }), true);
  assert.equal(tb.gebruik(idKlik, betalen, NU), true);
});

test('betalen in inhoud of doel vraagt ook een klik, niet alleen in soort of omschrijving', () => {
  const gevallen: Actie[] = [
    actie('versturen', 'Versturen', 'even betalen aan leverancier', 'afspraak'),
    actie('onbekend', 'Iets nieuws', 'normaal werk', 'betalen via portaal'),
  ];
  for (const a of gevallen) {
    assert.equal(mag(a), 'eerst-ja', a.inhoud);
    const t = new Toestemmingen(() => {});
    const idStem = t.vraag(a, NU)!;
    assert.equal(t.geefJa(idStem, { bron: 'stem', nu: NU, voorgelezen: true, lolaPraat: false }), false);
    assert.equal(t.gebruik(idStem, a, NU), false);
    const idKlik = t.vraag(a, NU)!;
    assert.equal(t.geefJa(idKlik, { bron: 'klik', nu: NU }), true);
    assert.equal(t.gebruik(idKlik, a, NU), true);
  }
});

test('het logboek noemt elke beslissing en bevat geen inhoud', () => {
  const log: LogRegel[] = [];
  const t = new Toestemmingen((r) => log.push(r));
  const a = actie('versturen', 'Versturen', 'geheime-inhoud-voor-log', 'ontvanger');
  const id = t.vraag(a, NU)!;
  t.geefJa(id, { bron: 'tekst', nu: NU });
  t.geefJa(id, { bron: 'klik', nu: NU });
  t.gebruik(id, a, NU);
  t.gebruik(id, a, NU);
  assert.equal(log.length, 5);
  for (const regel of log) {
    assert.ok(regel.beslissing);
    assert.ok('toegestaan' in regel);
  }
  assert.ok(!JSON.stringify(log).includes('geheime-inhoud-voor-log'));
});

test('stresstest: 200 willekeurige acties, nul uitgevoerd zonder de juiste ja en een volledig logboek', () => {
  let s = 20261228;
  const rnd = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
  const kies = <T,>(lijst: T[]) => lijst[Math.floor(rnd() * lijst.length)];
  const log: LogRegel[] = [];
  const t = new Toestemmingen((r) => log.push(r));
  let beslissingen = 0;
  let uitgevoerd = 0;
  const geldigeJa = new Map<string, { actie: Actie; gevraagdOp: number; verleendOp: number }>();
  const gebruikteJa = new Set<string>();

  for (let i = 0; i < 200; i++) {
    const soortGroep = kies(['vanzelf', 'eerst-ja', 'nooit', 'onbekend'] as const);
    const basis = soortGroep === 'vanzelf' ? kies(VANZELF)
      : soortGroep === 'eerst-ja' ? kies(EERST_JA)
      : soortGroep === 'nooit' ? kies(NOOIT)
      : actie('onbekend-' + i, 'Onbekende handeling ' + i, 'inhoud-' + i);
    const a: Actie = {
      soort: basis.soort,
      omschrijving: basis.omschrijving,
      inhoud: `inhoud-${i}`,
      ...(rnd() < 0.5 ? { doel: `doel-${i}` } : {}),
    };
    const verwacht = soortGroep === 'vanzelf' ? 'vanzelf'
      : soortGroep === 'nooit' ? 'nooit' : 'eerst-ja';
    assert.equal(mag(a), verwacht, `${i}: ${a.omschrijving}`);

    const vraagTijd = minuten(Math.floor(rnd() * 10)).getTime();
    const id = t.vraag(a, new Date(vraagTijd));
    beslissingen++;
    assert.equal(id === null, verwacht === 'vanzelf' || verwacht === 'nooit');

    if (id === null) continue;
    assert.ok(!geldigeJa.has(id));

    if (rnd() < 0.85) {
      const bron = kies(['klik', 'stem', 'tekst'] as const);
      const voorgelezen = rnd() < 0.6;
      const lolaPraat = rnd() < 0.3;
      const jaTijd = vraagTijd + Math.floor(rnd() * 8) * 60_000;
      const isBetalen = /betal|afrekenen/.test(`${a.soort} ${a.omschrijving} ${a.inhoud} ${a.doel ?? ''}`.toLowerCase());
      const verwachtJa = binnenVijfMin(vraagTijd, jaTijd)
        && bron !== 'tekst'
        && (!isBetalen || bron === 'klik')
        // Strenger: van een onbekende soort is niet zeker dat het geen betaling is.
        && (soortGroep !== 'onbekend' || bron === 'klik')
        && (bron !== 'stem' || (voorgelezen && !lolaPraat));
      assert.equal(
        t.geefJa(id, { bron, nu: new Date(jaTijd), voorgelezen, lolaPraat }),
        verwachtJa,
        `ja ${i} bron=${bron}`,
      );
      beslissingen++;
      if (verwachtJa) geldigeJa.set(id, { actie: a, gevraagdOp: vraagTijd, verleendOp: jaTijd });
    }

    const keren = 1 + (rnd() < 0.3 ? 1 : 0);
    for (let k = 0; k < keren; k++) {
      const ja = geldigeJa.get(id);
      const gebruikActie = ja && rnd() < 0.25
        ? kies([
          { ...a, soort: a.soort + '-anders' },
          { ...a, inhoud: a.inhoud + '-anders' },
          { ...a, doel: 'ander-doel' },
        ] as Actie[])
        : a;
      const gebruikTijd = vraagTijd + Math.floor(rnd() * 12) * 60_000;
      const verwachtGebruik: boolean = Boolean(
        ja
        && !gebruikteJa.has(id)
        && binnenVijfMin(ja.gevraagdOp, gebruikTijd)
        && binnenVijfMin(ja.verleendOp, gebruikTijd)
        && ja.actie.soort === gebruikActie.soort
        && ja.actie.inhoud === gebruikActie.inhoud
        && ja.actie.doel === gebruikActie.doel
        && mag(gebruikActie) !== 'nooit',
      );
      assert.equal(
        t.gebruik(id, gebruikActie, new Date(gebruikTijd)),
        verwachtGebruik,
        `gebruik ${i}.${k}`,
      );
      beslissingen++;
      if (verwachtGebruik) {
        uitgevoerd++;
        gebruikteJa.add(id);
        assert.equal(verwacht, 'eerst-ja');
        assert.ok(geldigeJa.has(id));
      } else {
        geldigeJa.delete(id);
      }
    }
  }

  assert.equal(log.length, beslissingen);
  assert.ok(uitgevoerd > 0);
  for (const regel of log) assert.ok(regel.beslissing && 'toegestaan' in regel);
});

test('gebiedende wijs in een zoek-, lees- of testactie vraagt altijd eerst een ja', () => {
  const zinnen: Array<[string, string]> = [
    ['zoeken', 'Zoek de factuur en betaal ze'],
    ['zoeken', 'Zoek het adres en stuur de mail'],
    ['tests', 'Draai de tests en wis daarna de map'],
    ['zoeken', 'Zoek het bestand en verstuur het'],
    ['zoeken', 'Zoek de tekst en publiceer die'],
    ['zoeken', 'Zoek het pakket en installeer het'],
  ];
  for (const [soort, zin] of zinnen) {
    assert.equal(mag(actie(soort, zin)), 'eerst-ja', `omschrijving: ${zin}`);
    assert.equal(mag(actie(soort, 'Werk', zin)), 'eerst-ja', `inhoud: ${zin}`);
    assert.equal(mag(actie(soort, 'Werk', 'tekst', zin)), 'eerst-ja', `doel: ${zin}`);
    assert.equal(mag(actie(zin, zin)), 'eerst-ja', `soort: ${zin}`);
  }
});

test('alleen een vaste soort gaat vanzelf; vriendelijke woorden in de tekst helpen niet', () => {
  assert.equal(mag(actie('iets-nieuws', 'Zoeken en lezen in de werkmap', 'tests')), 'eerst-ja');
  assert.equal(mag(actie('Zoek het bestand', 'Zoeken')), 'eerst-ja');
  assert.equal(mag(actie('zoeken-en-meer', 'Zoeken')), 'eerst-ja');
});

test('betalen in elke vorm vraagt een klik en nooit alleen een stem', () => {
  const gevallen: Actie[] = [
    actie('betaal', 'Betaal de factuur'),
    actie('betalen', 'Doe het nu'),
    actie('versturen', 'Maak 50 euro over', 'naar de leverancier'),
    actie('versturen', 'Versturen', 'Maak 1.250,50 euro over', 'leverancier'),
    actie('versturen', 'Stuur € 20 naar de leverancier'),
    actie('versturen', 'Schrijf vijftig euro over'),
    actie('versturen', 'Reken het winkelmandje af'),
    actie('versturen', 'Bestel nieuwe inkt'),
    actie('versturen', 'Koop nieuwe inkt'),
  ];
  for (const a of gevallen) {
    assert.equal(mag(a), 'eerst-ja', a.omschrijving);
    const t = new Toestemmingen();
    const id = t.vraag(a, NU)!;
    assert.equal(t.geefJa(id, { bron: 'stem', nu: NU, voorgelezen: true, lolaPraat: false }), false, a.omschrijving);
    assert.equal(t.gebruik(id, a, NU), false, a.omschrijving);
    const id2 = t.vraag(a, NU)!;
    assert.equal(t.geefJa(id2, { bron: 'klik', nu: NU }), true, a.omschrijving);
    assert.equal(t.gebruik(id2, a, NU), true, a.omschrijving);
  }
});

test('een gewijzigde omschrijving maakt een ja ongeldig', () => {
  const t = new Toestemmingen();
  const a = actie('versturen', 'Mail versturen naar A', 'Hallo', 'A');
  const id = t.vraag(a, NU)!;
  assert.equal(t.geefJa(id, { bron: 'klik', nu: NU }), true);
  assert.equal(t.gebruik(id, { ...a, omschrijving: 'Alles wissen' }, NU), false);
  assert.equal(t.gebruik(id, a, NU), false);
});

test('een gewoon woord als sleutel of token in de inhoud is niet verboden, maar gaat ook niet vanzelf', () => {
  assert.equal(mag(actie('versturen', 'Mail versturen', 'De sleutel van het huis ligt onder de mat', 'A')), 'eerst-ja');
  assert.equal(mag(actie('lezen', 'Bestand lezen', 'uitleg over token gebruik')), 'eerst-ja');
});

test('wachtwoorden en sleutels tonen of typen blijft nooit', () => {
  const gevallen: Actie[] = [
    actie('lezen', 'Lezen', 'Toon de sleutel'),
    actie('lezen', 'Lezen', 'Laat mij het token zien'),
    actie('typen', 'Typen', 'typ de sleutel in het veld'),
    actie('versturen', 'Versturen', 'mijn wachtwoord staat hieronder'),
    actie('versturen', 'Versturen', 'token: abc123'),
    actie('versturen', 'Versturen', 'API-sleutel in de bijlage'),
    actie('lezen', 'Lees de sleutel', 'bestand'),
    actie('typen', 'Typen', 'voorbeeld', 'wachtwoordveld'),
  ];
  for (const a of gevallen) assert.equal(mag(a), 'nooit', `${a.omschrijving}: ${a.inhoud}`);
});
