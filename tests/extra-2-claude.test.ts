import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, beforeEach, test } from 'node:test';
import type { Programma, Uitkomst } from '../server/programma.ts';

// Foutenjacht op stap 2 (claudeMetVallback + managerboekhouding in db.ts).
// Elk test roept de echte managers-/db-/programmacode aan; alleen het externe
// programma is vervangen door een nep dat uitkomsten teruggeeft, zoals in
// managers.test.ts. Geen netwerk, geen echte AI, geen wachttijd boven 2 s.

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-extra2-'));
process.env.LOLA_DATA_DIR = dataDir;
const NEP = path.resolve(import.meta.dirname, 'nep-programma.mjs');
const basis = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-extra2-basis-'));

const { claudeMetVallback, saveManagerInstellingen, getManagerInstellingen } = await import('../server/managers.ts');
const { db, managerGebruik, managerCooldownTot, reserveManager, setManagerCooldownTot } = await import('../server/db.ts');
const { maakProgramma, leesLimiet } = await import('../server/programma.ts');

after(() => {
  try {
    db.close();
  } catch {
    void 0;
  }
  for (const map of [dataDir, basis]) fs.rmSync(map, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

// Eén vast moment per testrun: zo springt de dagteller niet om als een test net over middernacht loopt.
const START = new Date();
const klok = () => START;

beforeEach(() => {
  db.prepare("DELETE FROM manager_verbruik WHERE manager = 'claude'").run();
  db.prepare("DELETE FROM manager_cooldown WHERE manager = 'claude'").run();
  saveManagerInstellingen({ enabled: false, dagMaximum: 10 });
});

interface Vastgelegd {
  tekst: string;
  tijdslimietMs: number;
  map: string;
  stop: AbortSignal;
}

function nep(
  uitkomst: Uitkomst,
  extra: { vertragingMs?: number; gooi?: Error } = {},
): { programma: Programma; staat: { vraagAanroepen: number; beschikbaarAanroepen: number; opties: Vastgelegd[] } } {
  const staat = { vraagAanroepen: 0, beschikbaarAanroepen: 0, opties: [] as Vastgelegd[] };
  const programma: Programma = {
    id: 'nep-extra-2',
    beschikbaar: async () => {
      staat.beschikbaarAanroepen += 1;
      return true;
    },
    vraag: async (tekst, o) => {
      staat.vraagAanroepen += 1;
      staat.opties.push({ tekst, tijdslimietMs: o.tijdslimietMs, map: o.map, stop: o.stop });
      if (extra.gooi) throw extra.gooi;
      if (extra.vertragingMs) await new Promise((ok) => setTimeout(ok, extra.vertragingMs));
      return uitkomst;
    },
  };
  return { programma, staat };
}

function gratisRecorder(antwoord = 'gratis antwoord') {
  const gezien: { tekst: string; systeem: string }[] = [];
  return {
    gezien,
    gratisVraag: async (tekst: string, systeem: string) => {
      gezien.push({ tekst, systeem });
      return { tekst: antwoord, model: 'gratis-model', familie: 'gratis' };
    },
  };
}

const antwoord = (tekst = 'claude antwoord'): Uitkomst => ({ soort: 'antwoord', tekst, duurMs: 1 });

test('na een limiet slaat de volgende vraag Claude over; de gratis invaller krijgt dezelfde vraag', async () => {
  saveManagerInstellingen({ enabled: true, dagMaximum: 10 });
  const tot = new Date(Date.now() + 2 * 3600_000).toISOString();
  const { programma, staat } = nep({ soort: 'limiet', tot });
  const gratis = gratisRecorder();

  const eerste = await claudeMetVallback(1, 'plan', 'de vraag', 'het systeem', { programma, gratisVraag: gratis.gratisVraag, nu: klok });
  assert.equal(eerste.bron, 'gratis');
  assert.equal(eerste.invaller, true);
  assert.equal(managerCooldownTot('claude', klok()), tot);
  assert.equal(managerGebruik('claude', klok()), 1);

  const tweede = await claudeMetVallback(1, 'plan', 'de vraag', 'het systeem', { programma, gratisVraag: gratis.gratisVraag, nu: klok });
  assert.equal(tweede.bron, 'gratis');
  assert.equal(staat.vraagAanroepen, 1, 'Claude is maar een keer aangeroepen');
  assert.equal(managerGebruik('claude', klok()), 1, 'de teller groeit niet in de pauze');
  assert.deepEqual(gratis.gezien, [
    { tekst: 'de vraag', systeem: 'het systeem' },
    { tekst: 'de vraag', systeem: 'het systeem' },
  ]);
});

test('dagmaximum 1: de eerste vraag gaat naar Claude, de tweede naar gratis', async () => {
  saveManagerInstellingen({ enabled: true, dagMaximum: 1 });
  const { programma, staat } = nep(antwoord());
  const gratis = gratisRecorder();

  const eerste = await claudeMetVallback(1, 'plan', 'vraag een', 'systeem', { programma, gratisVraag: gratis.gratisVraag, nu: klok });
  const tweede = await claudeMetVallback(1, 'plan', 'vraag twee', 'systeem', { programma, gratisVraag: gratis.gratisVraag, nu: klok });

  assert.equal(eerste.bron, 'claude');
  assert.equal(tweede.bron, 'gratis');
  assert.equal(staat.vraagAanroepen, 1);
  assert.equal(managerGebruik('claude', klok()), 1);
});

test('twee vragen tegelijk bij maximum 1: precies een keer Claude, teller blijft 1', async () => {
  saveManagerInstellingen({ enabled: true, dagMaximum: 1 });
  const { programma, staat } = nep(antwoord(), { vertragingMs: 30 });
  const gratis = gratisRecorder();

  const [a, b] = await Promise.all([
    claudeMetVallback(1, 'plan', 'vraag a', 'systeem', { programma, gratisVraag: gratis.gratisVraag, nu: klok }),
    claudeMetVallback(2, 'controle', 'vraag b', 'systeem', { programma, gratisVraag: gratis.gratisVraag, nu: klok }),
  ]);

  assert.deepEqual([a.bron, b.bron].sort(), ['claude', 'gratis']);
  assert.equal(staat.vraagAanroepen, 1, 'geen dubbele vraag aan Claude');
  assert.equal(managerGebruik('claude', klok()), 1);
});

test('limiet met tijd in het verleden pauzeert een uur vanaf nu', async () => {
  saveManagerInstellingen({ enabled: true, dagMaximum: 10 });
  const nu = new Date('2026-12-29T10:00:00.000Z');
  const { programma } = nep({ soort: 'limiet', tot: '2020-01-01T00:00:00.000Z' });
  const gratis = gratisRecorder();

  const uit = await claudeMetVallback(1, 'plan', 'vraag', 'systeem', {
    programma,
    gratisVraag: gratis.gratisVraag,
    nu: () => nu,
  });

  assert.equal(uit.bron, 'gratis');
  assert.equal(managerCooldownTot('claude', nu), new Date(nu.getTime() + 3600_000).toISOString());
});

test('limiet met onleesbare tijd pauzeert een uur vanaf nu', async () => {
  saveManagerInstellingen({ enabled: true, dagMaximum: 10 });
  const nu = new Date('2026-12-29T10:00:00.000Z');
  const { programma } = nep({ soort: 'limiet', tot: 'morgen om tien uur' });
  const gratis = gratisRecorder();

  const uit = await claudeMetVallback(1, 'plan', 'vraag', 'systeem', {
    programma,
    gratisVraag: gratis.gratisVraag,
    nu: () => nu,
  });

  assert.equal(uit.bron, 'gratis');
  assert.equal(managerCooldownTot('claude', nu), new Date(nu.getTime() + 3600_000).toISOString());
});

test('geen-login valt terug naar de gratis AI', async () => {
  saveManagerInstellingen({ enabled: true, dagMaximum: 10 });
  const { programma } = nep({ soort: 'geen-login' });
  const gratis = gratisRecorder('noodplan');

  const uit = await claudeMetVallback(1, 'plan', 'de vraag', 'het systeem', { programma, gratisVraag: gratis.gratisVraag, nu: klok });

  assert.equal(uit.ok, true);
  assert.equal(uit.bron, 'gratis');
  assert.equal(uit.tekst, 'noodplan');
  assert.deepEqual(gratis.gezien, [{ tekst: 'de vraag', systeem: 'het systeem' }]);
});

test('gooit het programma toch, dan vangt claudeMetVallback het op en valt gratis in', async () => {
  saveManagerInstellingen({ enabled: true, dagMaximum: 10 });
  const { programma } = nep(antwoord(), { gooi: new Error('boem uit het programma') });
  const gratis = gratisRecorder();

  const uit = await claudeMetVallback(1, 'plan', 'vraag', 'systeem', { programma, gratisVraag: gratis.gratisVraag, nu: klok });

  assert.equal(uit.ok, true);
  assert.equal(uit.bron, 'gratis');
  assert.equal(uit.invaller, true);
});

test('de standaard tijdslimiet van 90 seconden en de basis-map gaan mee naar het programma', async () => {
  saveManagerInstellingen({ enabled: true, dagMaximum: 10 });
  const { programma, staat } = nep(antwoord());
  const gratis = gratisRecorder();

  await claudeMetVallback(1, 'plan', 'vraag', 'systeem', { programma, gratisVraag: gratis.gratisVraag, nu: klok });

  assert.equal(staat.opties.length, 1);
  assert.equal(staat.opties[0].tijdslimietMs, 90_000);
  assert.equal(staat.opties[0].map, os.tmpdir());
  assert.equal(staat.opties[0].stop.aborted, false);
});

test('vreemde dagmaxima worden genormaliseerd', () => {
  saveManagerInstellingen({ enabled: true, dagMaximum: Number.NaN });
  assert.equal(getManagerInstellingen().claude.dagMaximum, 10);

  saveManagerInstellingen({ enabled: true, dagMaximum: 2.9 });
  assert.equal(getManagerInstellingen().claude.dagMaximum, 2);

  saveManagerInstellingen({ enabled: true, dagMaximum: 999_999 });
  assert.equal(getManagerInstellingen().claude.dagMaximum, 10_000);

  saveManagerInstellingen({ enabled: true, dagMaximum: -3 });
  assert.equal(getManagerInstellingen().claude.dagMaximum, 10);
});

test('een kapotte instellingenrij valt terug op standaard uit en Claude wordt niet aangeroepen', async () => {
  db.prepare("UPDATE settings SET value = ? WHERE key = 'app_settings'").run('{kapot');
  const instelling = getManagerInstellingen().claude;
  assert.equal(instelling.enabled, false);
  assert.equal(instelling.dagMaximum, 10);

  const { programma, staat } = nep(antwoord());
  const gratis = gratisRecorder();
  const uit = await claudeMetVallback(1, 'plan', 'vraag', 'systeem', { programma, gratisVraag: gratis.gratisVraag, nu: klok });

  assert.equal(uit.bron, 'gratis');
  assert.equal(staat.beschikbaarAanroepen, 0);
  assert.equal(staat.vraagAanroepen, 0);
});

test('leesLimiet leest een relatieve tijd, weigert een ongeldige kloktijd en vindt geen limiet in gewone tekst', () => {
  const nu = new Date('2026-12-29T10:00:00.000Z');

  assert.deepEqual(leesLimiet('Je limiet is bereikt. Probeer het opnieuw over 90 minuten.', nu), {
    tot: new Date(nu.getTime() + 90 * 60_000).toISOString(),
  });
  assert.deepEqual(leesLimiet('rate limit, resets at 25:70', nu), { tot: null });
  assert.deepEqual(leesLimiet('too many requests', nu), { tot: null });
  assert.equal(leesLimiet('Alles is gelukt, geen probleem.', nu), null);
});

test('tijdslimiet 0 of negatief is meteen te-traag, het programma start niet', async () => {
  const p = maakProgramma({ id: 'nep-extra-nul', commando: process.execPath, vasteArgumenten: [NEP, 'antwoord'] });

  const nul = await p.vraag('vraag', { tijdslimietMs: 0, map: basis, stop: new AbortController().signal });
  assert.equal(nul.soort, 'te-traag');

  const negatief = await p.vraag('vraag', { tijdslimietMs: -5000, map: basis, stop: new AbortController().signal });
  assert.equal(negatief.soort, 'te-traag');
});

