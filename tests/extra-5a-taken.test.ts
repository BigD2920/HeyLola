/**
 * Extra foutenjacht-tests voor server/taken.ts
 * Raken geen van de bestaande tests in tests/taken.test.ts.
 */
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { Taken } from '../server/taken.ts';
import type { TaakStand } from '../server/taken.ts';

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

// 1. lijst() met een lege stand-array geeft meteen een lege lijst terug.
test('lijst met lege stand-array geeft lege lijst', () => {
  const { taken } = nieuw();
  taken.maak('a');
  taken.maak('b');
  const resultaat = taken.lijst({ stand: [] as unknown as TaakStand[] });
  assert.deepEqual(resultaat, []);
});

// 2. lijst() met meerdere standen filtert correct.
test('lijst met meerdere standen filtert correct', () => {
  const { taken } = nieuw();
  const a = taken.maak('a');
  const b = taken.maak('b');
  const c = taken.maak('c');
  taken.zet(b.id, 'bezig', { uitvoerder: 'kilo' });
  taken.zet(c.id, 'wacht-op-ja');
  const resultaat = taken.lijst({ stand: ['bezig', 'wacht-op-ja'] });
  assert.equal(resultaat.length, 2);
  assert.ok(resultaat.some((t) => t.id === b.id && t.stand === 'bezig'));
  assert.ok(resultaat.some((t) => t.id === c.id && t.stand === 'wacht-op-ja'));
  assert.ok(!resultaat.some((t) => t.id === a.id));
});

// 3. neemVolgende() met lege naam of alleen spaties gooit een fout.
test('neemVolgende met lege of spatie-naam gooit fout', () => {
  const { taken } = nieuw();
  taken.maak('opdracht');
  assert.throws(() => taken.neemVolgende(''), /naam/i);
  assert.throws(() => taken.neemVolgende('   '), /naam/i);
  // De taak is niet opgepakt.
  assert.equal(taken.lijst({ stand: 'klaargezet' }).length, 1);
});

// 4. Pogingen-teller klopt bij meerdere bezig→mislukt→klaargezet-cycli.
test('pogingen-teller klopt bij meerdere cycli', () => {
  const { taken } = nieuw();
  const t = taken.maak('cycli');
  assert.equal(taken.haal(t.id)?.pogingen, 0);

  taken.zet(t.id, 'bezig', { uitvoerder: 'kilo' });
  assert.equal(taken.haal(t.id)?.pogingen, 1);
  taken.zet(t.id, 'mislukt');
  taken.zet(t.id, 'klaargezet');

  taken.zet(t.id, 'bezig', { uitvoerder: 'kilo' });
  assert.equal(taken.haal(t.id)?.pogingen, 2);
  taken.zet(t.id, 'mislukt');
  taken.zet(t.id, 'klaargezet');

  taken.zet(t.id, 'bezig', { uitvoerder: 'kilo' });
  assert.equal(taken.haal(t.id)?.pogingen, 3);
  taken.zet(t.id, 'nakijken', { nakijker: 'opencode' });
  taken.zet(t.id, 'klaar', { bewijs: 'groen' });
  assert.equal(taken.haal(t.id)?.pogingen, 3);
});

// 5. herstelNaStart() op een lege database geeft een lege lijst en gooit geen fout.
test('herstelNaStart op lege database geeft lege lijst', () => {
  const { taken } = nieuw();
  assert.deepEqual(taken.herstelNaStart(), []);
});

// 6. Logboek heeft 'van' en 'naar' bij elke transitie.
test('logboek bevat van en naar bij elke overgang', () => {
  const { db, taken } = nieuw();
  const t = taken.maak('logboek-check');
  taken.zet(t.id, 'bezig', { uitvoerder: 'kilo' });
  taken.zet(t.id, 'nakijken', { nakijker: 'opencode' });
  taken.zet(t.id, 'klaar', { bewijs: 'groen' });
  const regels = logboek(db).filter((r) => r.taak_id === t.id);
  // Eerste regel: aangemaakt (van=null, naar=klaargezet)
  assert.equal(regels[0].van, null);
  assert.equal(regels[0].naar, 'klaargezet');
  // Daarna: elke transitie heeft van en naar
  for (const regel of regels.slice(1)) {
    assert.ok(regel.van !== undefined, 'van mag niet ontbreken');
    assert.ok(regel.naar.length > 0, 'naar mag niet leeg zijn');
  }
  assert.equal(regels.at(-1)?.naar, 'klaar');
});

// 7. zet() met uitvoerder='' (lege string) gooit een fout.
test('zet met lege uitvoerder-string gooit fout', () => {
  const { taken } = nieuw();
  const t = taken.maak('werk');
  assert.throws(() => taken.zet(t.id, 'bezig', { uitvoerder: '' }), /uitvoerder/i);
  // Taak is niet veranderd.
  assert.equal(taken.haal(t.id)?.stand, 'klaargezet');
});

// 8. neemVolgende() pikt een mislukte taak na herkansing op.
test('neemVolgende pikt een herkansingstaken op', () => {
  const { taken } = nieuw();
  const a = taken.maak('herkansing');
  taken.zet(a.id, 'bezig', { uitvoerder: 'kilo' });
  taken.zet(a.id, 'mislukt');
  taken.zet(a.id, 'klaargezet');
  // Nu staat de taak weer op klaargezet; opencode kan hem oppakken.
  const opgepakt = taken.neemVolgende('opencode');
  assert.ok(opgepakt, 'moet taak oppakken na herkansing');
  assert.equal(opgepakt.id, a.id);
  assert.equal(opgepakt.uitvoerder, 'opencode');
  assert.equal(opgepakt.stand, 'bezig');
  assert.equal(opgepakt.pogingen, 2);
});

// 9. maak() met spaties-only bewijs gooit fout.
test('maak met bewijs van alleen spaties gooit fout', () => {
  const { taken } = nieuw();
  assert.throws(() => taken.maak('opdracht', { bewijs: '   ' }), /bewijs/i);
  assert.equal(taken.lijst().length, 0);
});

// 10. Twee Taken-instanties op dezelfde database zien elkaars wijzigingen.
test('twee Taken-instanties op dezelfde database zijn consistent', () => {
  const db = new DatabaseSync(':memory:');
  const t1 = new Taken(db);
  const t2 = new Taken(db);
  const taak = t1.maak('gedeelde taak');
  // t2 ziet de taak.
  assert.ok(t2.haal(taak.id));
  t2.zet(taak.id, 'bezig', { uitvoerder: 'kilo' });
  // t1 ziet de wijziging.
  assert.equal(t1.haal(taak.id)?.stand, 'bezig');
});

// 11. Lijst op uitvoerder null geeft alleen taken zonder uitvoerder.
test('lijst filter op uitvoerder null geeft taken zonder uitvoerder', () => {
  const { taken } = nieuw();
  const a = taken.maak('geen-uitvoerder');
  const b = taken.maak('met-uitvoerder');
  taken.zet(b.id, 'bezig', { uitvoerder: 'kilo' });
  const zonder = taken.lijst({ uitvoerder: null });
  assert.ok(zonder.some((t) => t.id === a.id));
  assert.ok(!zonder.some((t) => t.id === b.id));
});

// 12. neemVolgende geeft null als alle taken bezig zijn.
test('neemVolgende geeft null als er geen vrije taken zijn', () => {
  const { taken } = nieuw();
  const t = taken.maak('enige taak');
  taken.zet(t.id, 'bezig', { uitvoerder: 'kilo' });
  assert.equal(taken.neemVolgende('opencode'), null);
  assert.equal(taken.neemVolgende('kilo'), null);
});
