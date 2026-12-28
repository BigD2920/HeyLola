import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { Taken } from '../server/taken.ts';
import type { TaakStand } from '../server/taken.ts';

function nieuw() {
  const db = new DatabaseSync(':memory:');
  return { db, taken: new Taken(db) };
}
const regels = (db: DatabaseSync, besluit: string) =>
  Number((db.prepare('SELECT count(*) AS n FROM taken_logboek WHERE besluit = ?').get(besluit) as { n: number }).n);

test('1. een geweigerde maak laat geen spooktaak achter, wel een logregel', () => {
  const { db, taken } = nieuw();
  for (const stand of ['klaar', 'nakijken', 'mislukt', 'gestopt', 'raar'] as TaakStand[]) {
    assert.throws(() => taken.maak('stiekem klaar', { stand, uitvoerder: 'kilo', nakijker: 'opencode', bewijs: 'ok' }));
  }
  assert.throws(() => taken.maak('zonder uitvoerder', { stand: 'bezig' }), /uitvoerder/);
  assert.deepEqual(taken.lijst(), []);
  assert.equal(taken.neemVolgende('kilo'), null);
  assert.equal(regels(db, 'GEWEIGERD'), 6);
});

test('2. onzichtbare tekens maken geen andere AI en geen naam', () => {
  const { taken } = nieuw();
  const t = taken.maak('naam');
  taken.zet(t.id, 'bezig', { uitvoerder: 'kilo' });
  taken.zet(t.id, 'nakijken');
  for (const nakijker of ['ki\u200blo', 'ｋｉｌｏ', '\tkilo\n', 'kilo\u00a0', '\u200b']) {
    assert.throws(() => taken.zet(t.id, 'klaar', { nakijker, bewijs: 'ok' }), JSON.stringify(nakijker));
  }
  assert.throws(() => taken.neemVolgende('\u200b'), /naam/);
  assert.equal(taken.haal(t.id)?.stand, 'nakijken');
});

test('3. na de vraag om een ja kan niemand anders met de taak weglopen', () => {
  const { taken } = nieuw();
  const t = taken.maak('gevoelig', { stand: 'wacht-op-ja', uitvoerder: 'kilo' });
  assert.throws(() => taken.zet(t.id, 'bezig', { uitvoerder: 'opencode' }), /uitvoerder/);
  assert.equal(taken.haal(t.id)?.stand, 'wacht-op-ja');
  assert.equal(taken.zet(t.id, 'bezig').uitvoerder, 'kilo');
});

test('4. neemVolgende geeft een taak die op een ja wacht nooit mee', () => {
  const { taken } = nieuw();
  taken.maak('wacht', { stand: 'wacht-op-ja', uitvoerder: 'kilo' });
  for (let i = 0; i < 50; i++) assert.equal(taken.neemVolgende('kilo'), null);
});

test('5. een taak op naam gaat eerst naar die AI', () => {
  const { taken } = nieuw();
  const voorAnder = taken.maak('voor opencode', { uitvoerder: 'opencode' });
  const vrij = taken.maak('voor iedereen');
  const voorKilo = taken.maak('voor kilo', { uitvoerder: 'Kilo' });
  assert.equal(taken.neemVolgende('kilo')?.id, voorKilo.id);
  assert.equal(taken.neemVolgende('kilo')?.id, vrij.id);
  assert.equal(taken.neemVolgende('opencode')?.id, voorAnder.id);
});

test('6. vreemde invoer wordt geweigerd en verandert niets', () => {
  const { taken } = nieuw();
  for (const opdracht of ['', '\n\t', null, undefined, 5, {}]) assert.throws(() => taken.maak(opdracht as string));
  const t = taken.maak('gewoon');
  for (const uitvoerder of ['', '  ', 5, {}, []]) assert.throws(() => taken.zet(t.id, 'bezig', { uitvoerder: uitvoerder as string }));
  for (const stand of ['', 'toString', '__proto__', undefined, null]) assert.throws(() => taken.zet(t.id, stand as TaakStand, { uitvoerder: 'kilo' }));
  assert.throws(() => taken.zet("x' OR 1=1 --", 'bezig', { uitvoerder: 'kilo' }), /niet gevonden/);
  assert.deepEqual(taken.haal(t.id), t);
  assert.deepEqual(taken.lijst({ stand: [] }), []);
});

test('7. een onbekende stand als undefined komt ook in het logboek', () => {
  const { db, taken } = nieuw();
  const t = taken.maak('gewoon');
  assert.throws(() => taken.zet(t.id, undefined as unknown as TaakStand), /Onbekende stand/);
  assert.equal(regels(db, 'GEWEIGERD'), 1);
});

test('8. bewijs of nakijker van een vorige ronde telt niet voor een nieuwe', () => {
  const { taken } = nieuw();
  const t = taken.maak('twee rondes');
  taken.zet(t.id, 'bezig', { uitvoerder: 'kilo', bewijs: 'vooraf', nakijker: 'opencode' });
  assert.equal(taken.haal(t.id)?.bewijs, null);
  taken.zet(t.id, 'nakijken', { nakijker: 'opencode', bewijs: 'ronde 1' });
  taken.zet(t.id, 'klaargezet');
  taken.zet(t.id, 'bezig', { uitvoerder: 'opencode' });
  taken.zet(t.id, 'nakijken');
  assert.throws(() => taken.zet(t.id, 'klaar', { nakijker: 'kilo' }), /bewijs/);
  assert.throws(() => taken.zet(t.id, 'klaar', { bewijs: 'ok' }), /nakijker/);
});

test('9. een fout halverwege draait alles terug', () => {
  const { db, taken } = nieuw();
  const t = taken.maak('halverwege');
  db.exec("CREATE TRIGGER stuk BEFORE INSERT ON taken_logboek BEGIN SELECT RAISE(ABORT, 'logboek stuk'); END");
  assert.throws(() => taken.zet(t.id, 'bezig', { uitvoerder: 'kilo' }), /logboek stuk/);
  assert.throws(() => taken.maak('tweede'), /logboek stuk/);
  assert.throws(() => taken.neemVolgende('kilo'), /logboek stuk/);
  db.exec('DROP TRIGGER stuk');
  assert.deepEqual(taken.lijst(), [t]);
  assert.equal(taken.neemVolgende('kilo')?.id, t.id);
});

test('10. twee verbindingen op hetzelfde bestand nemen nooit dezelfde taak', () => {
  const map = mkdtempSync(join(tmpdir(), 'lola-taken-'));
  const a = new DatabaseSync(join(map, 't.db'));
  const b = new DatabaseSync(join(map, 't.db'));
  try {
    const een = new Taken(a);
    const twee = new Taken(b);
    for (let i = 0; i < 20; i++) een.maak(`taak ${i}`);
    const ids: string[] = [];
    for (let i = 0; i < 20; i++) ids.push((i % 2 ? een : twee).neemVolgende(i % 2 ? 'kilo' : 'opencode')!.id);
    assert.equal(new Set(ids).size, 20);
    assert.equal(een.neemVolgende('kilo'), null);
    a.exec('BEGIN IMMEDIATE');
    b.exec('PRAGMA busy_timeout = 0');
    assert.throws(() => twee.maak('op slot'), /locked/);
    a.exec('ROLLBACK');
    assert.equal(twee.maak('weer vrij').stand, 'klaargezet');
  } finally {
    a.close();
    b.close();
    rmSync(map, { recursive: true, force: true });
  }
});

test('11. herhaalde herstart telt een keer en de herkansingen blijven begrensd', () => {
  const { db, taken } = nieuw();
  const t = taken.maak('valt steeds uit');
  for (let i = 0; i < 3; i++) {
    taken.zet(t.id, 'bezig', { uitvoerder: 'kilo' });
    assert.equal(new Taken(db).herstelNaStart().length, 1);
    assert.equal(new Taken(db).herstelNaStart().length, 0);
    if (i < 2) taken.zet(t.id, 'klaargezet');
  }
  assert.throws(() => taken.zet(t.id, 'klaargezet'), /hoogstens 2/);
  assert.equal(taken.haal(t.id)?.pogingen, 3);
});

test('12. een oude rij met hoofdletters telt als dezelfde AI', () => {
  const { db, taken } = nieuw();
  const t = taken.maak('oud');
  db.prepare("UPDATE taken SET stand = 'nakijken', uitvoerder = 'Kilo ' WHERE id = ?").run(t.id);
  assert.throws(() => taken.zet(t.id, 'klaar', { nakijker: 'kilo', bewijs: 'ok' }), /uitvoerder/);
  assert.equal(taken.zet(t.id, 'klaar', { nakijker: 'opencode', bewijs: 'ok' }).stand, 'klaar');
});
