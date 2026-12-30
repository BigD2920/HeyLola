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

import { nakijk } from '../server/nakijken.ts';
import { mag } from '../server/toestemming.ts';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

test('onzichtbare tekens zijn geen bewijs en geen opdracht', () => {
  const { db, taken } = nieuw();
  assert.throws(() => taken.maak('\u200b\u2060'), /opdracht/);
  const { id } = taken.maak('controleer');
  taken.neemVolgende('bouwer');
  taken.zet(id, 'nakijken', { nakijker: 'controle' });
  assert.throws(() => taken.zet(id, 'klaar', { bewijs: '\u200b' }), /bewijs/);
  assert.equal(taken.haal(id)?.stand, 'nakijken');
  assert.equal(logboek(db).at(-1)?.besluit, 'GEWEIGERD');
  db.close();
});

test('herstart na uitval bewaart wachtende taken en herstelt alleen bezig, precies eenmaal', (t) => {
  const map = fs.mkdtempSync(path.join(os.tmpdir(), 'lola herstel '));
  const bestand = path.join(map, 'taken.db');
  let db = new DatabaseSync(bestand);
  t.after(() => { db.close(); fs.rmSync(map, { recursive: true, force: true }); });
  const voor = new Taken(db);
  const wacht = voor.maak('wacht', { stand: 'wacht-op-ja' });
  const bezig = voor.maak('onderbroken', { stand: 'bezig', uitvoerder: 'eerste' });
  db.close();
  db = new DatabaseSync(bestand);
  const na = new Taken(db);
  assert.deepEqual(na.herstelNaStart().map(x => [x.id,x.stand]), [[bezig.id,'mislukt']]);
  assert.deepEqual(na.herstelNaStart(), []);
  assert.deepEqual(na.lijst({stand:'mislukt'}), na.lijst({stand:['mislukt']}));
  assert.deepEqual(na.lijst({stand:['mislukt','wacht-op-ja']}).map(x=>x.id), [wacht.id,bezig.id]);
  assert.equal(na.neemVolgende('tweede'), null);
  assert.equal(logboek(db).filter(r=>r.van==='bezig' && r.naar==='mislukt').length,1);
});

test('20 taken en drie verbindingen: vastloper en valse melding komen nooit ongemerkt klaar', async (t) => {
  const map = fs.mkdtempSync(path.join(os.tmpdir(), 'lola ploeg '));
  const dbs = Array.from({length:3}, () => new DatabaseSync(path.join(map,'taken.db')));
  t.after(() => { for (const db of dbs) db.close(); fs.rmSync(map,{recursive:true,force:true}); });
  const ploeg = dbs.map(db => new Taken(db));
  const ids = Array.from({length:20}, (_,i)=>ploeg[0].maak('werk '+i).id);
  const claims = new Set<string>();
  await Promise.all(ploeg.map(async (lijst,i) => {
    for (;;) {
      const taak = lijst.neemVolgende('werker'+i);
      if (!taak) return;
      assert.ok(!claims.has(taak.id));
      claims.add(taak.id);
      await new Promise<void>(ok=>setImmediate(ok));
      if (i===0) return;
      if (i===1) {
        assert.throws(()=>lijst.zet(taak.id,'klaar',{bewijs:'beweerd succes'}), /Overgang/);
        lijst.zet(taak.id,'mislukt');
        return;
      }
      lijst.zet(taak.id,'nakijken',{nakijker:'controle'});
      lijst.zet(taak.id,'klaar',{bewijs:'test geslaagd'});
    }
  }));
  assert.deepEqual(claims,new Set(ids));
  assert.equal(ploeg[0].herstelNaStart().length,1);
  assert.equal(ploeg[0].lijst({stand:'mislukt'}).length,2);
  assert.equal(ploeg[0].lijst({stand:'klaar'}).length,18);
  const regels=logboek(dbs[0]).filter(r=>r.besluit==='TOEGESTAAN');
  for(const id of ids) {
    const stappen=regels.filter(r=>r.taak_id===id).map(r=>r.naar);
    assert.deepEqual(stappen, stappen.includes('klaar') ? ['bezig','nakijken','klaar'] : ['bezig','mislukt']);
  }
});

test('controle weigert een junction naar een zustermap, geheimen en automatisch pushen', (t) => {
  const map=fs.mkdtempSync(path.join(os.tmpdir(),'lola controle '));
  t.after(()=>fs.rmSync(map,{recursive:true,force:true}));
  const werkmap=path.join(map,'werk');
  const buiten=path.join(map,'werk-geheim');
  fs.mkdirSync(path.join(werkmap,'server'),{recursive:true});
  fs.mkdirSync(buiten);
  fs.symlinkSync(buiten,path.join(werkmap,'server','link'),'junction');
  const keur=(pad:string,inhoud:string)=>nakijk([{pad,inhoud}],{werkmap});
  assert.equal(keur('server/goed.ts','export {}').toegestaan,true);
  assert.match(keur('server/link/nieuw.ts','export {}').reden,/buiten werkmap/);
  assert.match(keur('server/goed.ts','token' + '=voorbeeld').reden,/geheim/);
  assert.equal(mag({soort:'taak-uitdelen',omschrijving:'Werk',inhoud:'git push'}),'eerst-ja');
});
