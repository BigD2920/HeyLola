import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { Taken } from '../server/taken.ts';
import type { Taak, TaakStand } from '../server/taken.ts';

function nieuw() {
  const db = new DatabaseSync(':memory:');
  const taken = new Taken(db);
  return { db, taken };
}

function logboek(db: DatabaseSync) {
  return db.prepare('SELECT * FROM taken_logboek ORDER BY id ASC').all() as Array<{
    id: number;
    taak_id: string;
    van: string | null;
    naar: string;
    besluit: string;
    reden: string;
  }>;
}

test('maak, haal en lijst bewaren de vorm uit het bouwplan', () => {
  const { taken } = nieuw();
  const a = taken.maak('Eerste opdracht');
  const b = taken.maak('Tweede opdracht');
  assert.equal(a.opdracht, 'Eerste opdracht');
  assert.equal(a.stand, 'klaargezet');
  assert.equal(a.uitvoerder, null);
  assert.equal(a.nakijker, null);
  assert.equal(a.bewijs, null);
  assert.equal(a.pogingen, 0);
  assert.ok(a.id && b.id && a.id !== b.id);
  assert.ok(!Number.isNaN(Date.parse(a.gemaakt)) && !Number.isNaN(Date.parse(a.gewijzigd)));
  assert.deepEqual(taken.haal(a.id), a);
  assert.equal(taken.haal('bestaat-niet'), null);
  assert.deepEqual(taken.lijst().map((t) => t.id), [a.id, b.id]);
  assert.deepEqual(taken.lijst({ stand: 'klaargezet' }).map((t) => t.id), [a.id, b.id]);
  assert.throws(() => taken.maak('   '), /opdracht/);
});

test('elke toegelaten overgang werkt en houdt het logboek bij', () => {
  const { db, taken } = nieuw();

  const t1 = taken.maak('naar bezig');
  const bezig = taken.zet(t1.id, 'bezig', { uitvoerder: 'kilo' });
  assert.equal(bezig.stand, 'bezig');
  assert.equal(bezig.uitvoerder, 'kilo');
  assert.equal(bezig.pogingen, 1);
  const nakijken = taken.zet(t1.id, 'nakijken', { nakijker: 'opencode' });
  assert.equal(nakijken.stand, 'nakijken');
  assert.equal(nakijken.nakijker, 'opencode');
  const klaar = taken.zet(t1.id, 'klaar', { bewijs: 'tests groen' });
  assert.equal(klaar.stand, 'klaar');
  assert.equal(klaar.bewijs, 'tests groen');
  assert.equal(klaar.nakijker, 'opencode');

  const t2 = taken.maak('wacht op ja');
  const wachten = taken.zet(t2.id, 'wacht-op-ja', { uitvoerder: 'kilo' });
  assert.equal(wachten.stand, 'wacht-op-ja');
  const naJa = taken.zet(t2.id, 'bezig');
  assert.equal(naJa.stand, 'bezig');
  assert.equal(naJa.uitvoerder, 'kilo');
  assert.equal(naJa.pogingen, 1);
  taken.zet(naJa.id, 'mislukt');
  assert.equal(taken.haal(t2.id)?.stand, 'mislukt');

  const t3 = taken.maak('gestopt vanuit wachten');
  taken.zet(t3.id, 'wacht-op-ja');
  assert.equal(taken.zet(t3.id, 'gestopt').stand, 'gestopt');

  const t4 = taken.maak('gestopt vanuit bezig');
  taken.zet(t4.id, 'bezig', { uitvoerder: 'kilo' });
  assert.equal(taken.zet(t4.id, 'gestopt').stand, 'gestopt');

  const t5 = taken.maak('terug naar klaargezet');
  taken.zet(t5.id, 'bezig', { uitvoerder: 'kilo' });
  taken.zet(t5.id, 'nakijken', { nakijker: 'opencode' });
  const terug = taken.zet(t5.id, 'klaargezet');
  assert.equal(terug.stand, 'klaargezet');
  assert.equal(terug.uitvoerder, null);
  assert.equal(terug.nakijker, null);
  assert.equal(terug.bewijs, null);

  const t6 = taken.maak('opnieuw klaargezet na mislukt');
  taken.zet(t6.id, 'bezig', { uitvoerder: 'kilo' });
  taken.zet(t6.id, 'mislukt');
  const herkansing = taken.zet(t6.id, 'klaargezet');
  assert.equal(herkansing.stand, 'klaargezet');
  assert.equal(herkansing.uitvoerder, null);

  const regels = logboek(db);
  assert.equal(regels.filter((r) => r.besluit === 'TOEGESTAAN').length, 16);
  assert.ok(regels.every((r) => r.reden.length > 0));
});

test('elke verboden overgang geeft een fout, een logregel en verandert niets', () => {
  const { db, taken } = nieuw();
  const verboden: Array<[TaakStand, TaakStand]> = [
    ['klaargezet', 'nakijken'],
    ['klaargezet', 'klaar'],
    ['klaargezet', 'mislukt'],
    ['klaargezet', 'gestopt'],
    ['wacht-op-ja', 'klaargezet'],
    ['wacht-op-ja', 'nakijken'],
    ['wacht-op-ja', 'klaar'],
    ['wacht-op-ja', 'mislukt'],
    ['bezig', 'klaargezet'],
    ['bezig', 'wacht-op-ja'],
    ['bezig', 'klaar'],
    ['nakijken', 'wacht-op-ja'],
    ['nakijken', 'bezig'],
    ['nakijken', 'mislukt'],
    ['nakijken', 'gestopt'],
    ['mislukt', 'bezig'],
    ['mislukt', 'wacht-op-ja'],
    ['mislukt', 'nakijken'],
    ['mislukt', 'klaar'],
    ['mislukt', 'gestopt'],
    ['klaar', 'klaargezet'],
    ['klaar', 'bezig'],
    ['gestopt', 'klaargezet'],
    ['gestopt', 'bezig'],
  ];

  for (const [van, naar] of verboden) {
    const taak = taken.maak(`${van} naar ${naar}`);
    const voor = taken.zet(taak.id, 'bezig', { uitvoerder: 'kilo' });
    let huidig: Taak = voor;
    if (van === 'klaargezet') {
      taken.zet(taak.id, 'nakijken', { nakijker: 'opencode' });
      huidig = taken.zet(taak.id, 'klaargezet');
    } else if (van === 'wacht-op-ja') {
      taken.zet(taak.id, 'nakijken', { nakijker: 'opencode' });
      taken.zet(taak.id, 'klaargezet');
      huidig = taken.zet(taak.id, 'wacht-op-ja');
    } else if (van === 'klaar') {
      taken.zet(taak.id, 'nakijken', { nakijker: 'opencode' });
      huidig = taken.zet(taak.id, 'klaar', { bewijs: 'groen' });
    } else if (van !== 'bezig') {
      huidig = taken.zet(taak.id, van);
    }
    assert.equal(huidig.stand, van, `${van} opzetten`);
    const voorFout = taken.haal(taak.id);
    assert.throws(() => taken.zet(taak.id, naar), /niet toegelaten/, `${van} -> ${naar}`);
    assert.deepEqual(taken.haal(taak.id), voorFout, `${van} -> ${naar} veranderde niets`);
    const regels = logboek(db).filter((r) => r.taak_id === taak.id);
    assert.equal(regels.at(-1)?.besluit, 'GEWEIGERD', `${van} -> ${naar} log`);
    assert.equal(regels.at(-1)?.van, van);
    assert.equal(regels.at(-1)?.naar, naar);
  }

  const t = taken.maak('onbekende stand');
  assert.throws(() => taken.zet(t.id, 'afgerond' as TaakStand), /Onbekende stand/);
  assert.throws(() => taken.zet('onbekend', 'bezig'), /niet gevonden/);
  assert.equal(logboek(db).filter((r) => r.besluit === 'GEWEIGERD').length, verboden.length + 2);
});

test('mislukt naar klaargezet kan hoogstens twee keer per taak', () => {
  const { db, taken } = nieuw();
  const t = taken.maak('drie herkansingen proberen');
  for (let i = 1; i <= 2; i++) {
    taken.zet(t.id, 'bezig', { uitvoerder: 'kilo' });
    taken.zet(t.id, 'mislukt');
    assert.equal(taken.zet(t.id, 'klaargezet').stand, 'klaargezet');
    assert.equal(taken.haal(t.id)?.pogingen, i);
  }
  taken.zet(t.id, 'bezig', { uitvoerder: 'kilo' });
  taken.zet(t.id, 'mislukt');
  assert.throws(() => taken.zet(t.id, 'klaargezet'), /hoogstens 2/);
  assert.equal(taken.haal(t.id)?.stand, 'mislukt');
  assert.equal(logboek(db).filter((r) => r.besluit === 'GEWEIGERD').length, 1);
});

test('nakijker is nooit de uitvoerder en klaar vereist nakijker en bewijs', () => {
  const { db, taken } = nieuw();
  const t = taken.maak('controle');
  taken.zet(t.id, 'bezig', { uitvoerder: 'kilo' });
  assert.throws(() => taken.zet(t.id, 'nakijken', { nakijker: 'kilo' }), /uitvoerder/);
  taken.zet(t.id, 'nakijken', { nakijker: 'opencode' });
  assert.throws(() => taken.zet(t.id, 'klaar'), /bewijs/);
  assert.throws(() => taken.zet(t.id, 'klaar', { bewijs: '   ' }), /bewijs/);
  const zonderNakijker = taken.maak('zonder nakijker');
  taken.zet(zonderNakijker.id, 'bezig', { uitvoerder: 'kilo' });
  taken.zet(zonderNakijker.id, 'nakijken', { nakijker: null });
  assert.throws(() => taken.zet(zonderNakijker.id, 'klaar', { bewijs: 'ok' }), /nakijker/);
  assert.throws(() => taken.zet(zonderNakijker.id, 'klaar', { nakijker: 'kilo', bewijs: 'ok' }), /uitvoerder/);
  assert.equal(taken.haal(zonderNakijker.id)?.stand, 'nakijken');
  assert.equal(logboek(db).filter((r) => r.besluit === 'GEWEIGERD').length, 5);
});

test('herstelNaStart zet alleen bezige taken op klaargezet voor herverdeling', () => {
  const { db, taken } = nieuw();
  const bezig1 = taken.maak('bezig bij herstart');
  const bezig2 = taken.maak('ook bezig bij herstart');
  const wacht = taken.maak('wacht op ja');
  const klaar = taken.maak('al klaar');
  taken.zet(bezig1.id, 'bezig', { uitvoerder: 'kilo' });
  taken.zet(bezig2.id, 'bezig', { uitvoerder: 'opencode' });
  taken.zet(wacht.id, 'wacht-op-ja');
  taken.zet(klaar.id, 'bezig', { uitvoerder: 'kilo' });
  taken.zet(klaar.id, 'nakijken', { nakijker: 'opencode' });
  taken.zet(klaar.id, 'klaar', { bewijs: 'groen' });

  const hersteld = new Taken(db).herstelNaStart();
  assert.deepEqual(hersteld.map((t) => t.id).sort(), [bezig1.id, bezig2.id].sort());
  assert.equal(taken.haal(bezig1.id)?.stand, 'klaargezet');
  assert.equal(taken.haal(bezig2.id)?.stand, 'klaargezet');
  assert.equal(taken.haal(bezig1.id)?.uitvoerder, null);
  assert.equal(taken.haal(bezig2.id)?.uitvoerder, null);
  assert.equal(taken.haal(wacht.id)?.stand, 'wacht-op-ja');
  assert.equal(taken.haal(klaar.id)?.stand, 'klaar');
  assert.equal(new Taken(db).herstelNaStart().length, 0);
  assert.ok(logboek(db).some((r) => r.van === 'bezig' && r.naar === 'klaargezet' && /herstart|start/.test(r.reden)));
});

test('neemVolgende geeft nooit twee keer dezelfde taak aan dezelfde uitvoerder', () => {
  const { taken } = nieuw();
  const a = taken.maak('taak A');
  const b = taken.maak('taak B');
  const eerste = taken.neemVolgende('kilo');
  assert.ok(eerste);
  assert.equal(eerste.id, a.id);
  assert.equal(eerste.stand, 'bezig');
  assert.equal(eerste.uitvoerder, 'kilo');
  const tweede = taken.neemVolgende('kilo');
  assert.ok(tweede);
  assert.equal(tweede.id, b.id);
  assert.equal(taken.neemVolgende('kilo'), null);
  taken.zet(a.id, 'mislukt');
  taken.zet(a.id, 'klaargezet');
  assert.equal(taken.neemVolgende('opencode')?.id, a.id);
});

test('20 taken met 3 uitvoerders: niets dubbel en niets kwijt', () => {
  const { db, taken } = nieuw();
  for (let i = 0; i < 20; i++) taken.maak(`taak ${i}`);
  const uitvoerders = ['kilo', 'opencode', 'kilo'];
  const gepakt: string[] = [];
  for (let i = 0; i < 30; i++) {
    const taak = taken.neemVolgende(uitvoerders[i % uitvoerders.length]);
    if (!taak) break;
    gepakt.push(taak.id);
  }
  assert.equal(gepakt.length, 20);
  assert.equal(new Set(gepakt).size, 20);
  assert.deepEqual(taken.lijst({ stand: 'klaargezet' }), []);
  assert.equal(taken.lijst({ stand: 'bezig' }).length, 20);
  assert.deepEqual(new Set(taken.lijst().map((t) => t.id)), new Set(gepakt));
  assert.ok(taken.lijst({ uitvoerder: 'opencode' }).length > 0);
  assert.equal(logboek(db).filter((r) => r.besluit === 'TOEGESTAAN' && r.naar === 'bezig').length, 20);
});

test('een geweigerde nieuwe taak blijft niet achter in de lijst', () => {
  const taken = new Taken(new DatabaseSync(':memory:'));
  assert.throws(() => taken.maak('mag niet', { stand: 'klaar' }));
  assert.equal(taken.lijst().length, 0);
  assert.equal(taken.neemVolgende('a'), null);
});

test('de uitvoerder wijzigen om je eigen werk na te kijken wordt geweigerd', () => {
  const taken = new Taken(new DatabaseSync(':memory:'));
  const { id } = taken.maak('werk');
  taken.neemVolgende('a');
  assert.throws(() => taken.zet(id, 'nakijken', { uitvoerder: 'b' }));
  taken.zet(id, 'nakijken');
  assert.throws(() => taken.zet(id, 'klaar', { uitvoerder: 'b', nakijker: 'a', bewijs: 'ok' }));
  assert.equal(taken.zet(id, 'klaar', { nakijker: 'b', bewijs: 'ok' }).uitvoerder, 'a');
});

test('een taak zonder uitvoerder kan niet naar bezig, nakijken of klaar', () => {
  const { db, taken } = nieuw();
  const { id } = taken.maak('werk');
  assert.throws(() => taken.zet(id, 'bezig'), /uitvoerder/);
  taken.zet(id, 'wacht-op-ja');
  assert.throws(() => taken.zet(id, 'bezig'), /uitvoerder/);
  assert.equal(taken.haal(id)?.stand, 'wacht-op-ja');
  assert.throws(() => taken.maak('werk', { stand: 'bezig' }), /uitvoerder/);
  // Ook een oude rij die zo in de databank staat, geraakt niet verder.
  for (const [stand, naar] of [['bezig', 'nakijken'], ['nakijken', 'klaar']] as const) {
    db.prepare('UPDATE taken SET stand = ?, uitvoerder = NULL WHERE id = ?').run(stand, id);
    assert.throws(() => taken.zet(id, naar, { nakijker: 'mimo', bewijs: 'ok' }), /uitvoerder/, naar);
  }
  // Herstellen na een herstart moet wel blijven werken.
  db.prepare("UPDATE taken SET stand = 'bezig' WHERE id = ?").run(id);
  assert.equal(taken.herstelNaStart().length, 1);
});

test('dezelfde naam met spaties of hoofdletters telt als dezelfde AI', () => {
  for (const naam of ['mimo ', ' mimo', 'MiMo', 'mimo\u200b', 'ｍimo']) {
    const { taken } = nieuw();
    const { id } = taken.maak('werk');
    taken.zet(id, 'bezig', { uitvoerder: 'mimo' });
    assert.throws(() => taken.zet(id, 'nakijken', { nakijker: naam }), /uitvoerder/, naam);
    taken.zet(id, 'nakijken', { uitvoerder: naam });
    assert.equal(taken.haal(id)?.uitvoerder, 'mimo');
    assert.throws(() => taken.zet(id, 'klaar', { nakijker: naam, bewijs: 'ok' }), /uitvoerder/, naam);
    assert.equal(taken.zet(id, 'klaar', { nakijker: ' kilo ', bewijs: 'ok' }).nakijker, 'kilo');
  }
});

test('een taak kan meteen op wacht-op-ja of bezig gemaakt worden', () => {
  const { taken } = nieuw();
  const wacht = taken.maak('werk', { stand: 'wacht-op-ja' });
  assert.equal(taken.haal(wacht.id)?.stand, 'wacht-op-ja');
  const bezig = taken.maak('werk', { stand: 'bezig', uitvoerder: 'mimo' });
  assert.deepEqual(taken.haal(bezig.id), bezig);
  assert.equal(bezig.pogingen, 1);
});
