import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { Taken } from '../server/taken.ts';

function indexKolommen(db: DatabaseSync): Map<string, string[]> {
  const lijst = db.prepare('PRAGMA index_list(taken)').all() as Array<{ name: string; origin: string }>;
  const kolommen = new Map<string, string[]>();
  for (const { name, origin } of lijst) {
    if (origin !== 'c') continue;
    const info = db.prepare(`PRAGMA index_info(${JSON.stringify(name)})`).all() as Array<{ name: string | null }>;
    kolommen.set(name, info.map((rij) => rij.name).filter((naam): naam is string => naam !== null));
  }
  return kolommen;
}

test('taken heeft indexen op stand, uitvoerder en gewijzigd', () => {
  const db = new DatabaseSync(':memory:');
  new Taken(db);
  const kolommen = indexKolommen(db);
  for (const veld of ['stand', 'uitvoerder', 'gewijzigd']) {
    const gevonden = [...kolommen.entries()].filter(([, velden]) => velden.length === 1 && velden[0] === veld);
    assert.equal(gevonden.length, 1, `verwacht één index op ${veld}, gevonden: ${JSON.stringify([...kolommen])}`);
  }
});

test('twee keer aanmaken van de indexen faalt niet', () => {
  const db = new DatabaseSync(':memory:');
  const een = new Taken(db);
  const twee = new Taken(db);
  const taak = een.maak('Opdracht voor indexcontrole');
  assert.equal(twee.haal(taak.id)?.stand, 'klaargezet');
  const kolommen = indexKolommen(db);
  assert.equal(kolommen.size, 3);
});
