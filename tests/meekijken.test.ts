import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import type { ManagerSeatStatus, MeekijkTaak, ProviderUsage } from '../src/types.ts';
import { bouwMeekijken, duurTekst, isMeekijkVraag, meekijkenZin } from '../src/meekijken.ts';

// Eigen tijdelijke database, nooit data/lola.db. Geen sleutels: "Wie doet wat?" heeft geen AI nodig.
process.env.LOLA_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-meekijken-'));
process.env.GEMINI_API_KEY = '';
process.env.GROQ_API_KEY = '';
process.env.OPENROUTER_API_KEY = '';

const { handleChatTurn } = await import('../server/lola.ts');
const { getTaken } = await import('../server/db.ts');

const NU = new Date('2026-12-29T12:00:00.000Z');
const minutenGeleden = (minuten: number) => new Date(NU.getTime() - minuten * 60_000).toISOString();

function taak(id: string, over: Partial<MeekijkTaak> = {}): MeekijkTaak {
  return {
    id,
    opdracht: `Opdracht ${id}`,
    uitvoerder: null,
    nakijker: null,
    stand: 'klaargezet',
    gemaakt: minutenGeleden(10),
    gewijzigd: minutenGeleden(10),
    bewijs: null,
    ...over,
  };
}

function provider(over: Partial<ProviderUsage> = {}): ProviderUsage {
  return {
    id: 1,
    provider: 'groq',
    model: 'test/model',
    family: 'test',
    alias: 'lola-fast',
    env_key: 'GROQ_API_KEY',
    enabled: 1,
    requests_today: 0,
    tokens_today: 0,
    daily_limit: 200,
    status: 'beschikbaar',
    cooldown_until: null,
    updated_at: NU.toISOString(),
    ...over,
  };
}

function stoel(over: Partial<ManagerSeatStatus> = {}): ManagerSeatStatus {
  return {
    seat: 1,
    role: 'Plan',
    primaryName: 'Claude',
    activeName: 'test/model',
    isInvaller: true,
    callsToday: 0,
    dagMaximum: 10,
    cooldownTot: null,
    ...over,
  };
}

const aantalZinnen = (tekst: string) => (tekst.match(/[.!?](?=\s|$)/g) || []).length;

test('leeg: geen taken, niemand wacht, iedereen heeft nog verbruik', () => {
  const overzicht = bouwMeekijken([], [], [], NU);
  assert.deepEqual(overzicht.taken, []);
  assert.deepEqual(overzicht.wachtOpJou, []);
  assert.deepEqual(overzicht.zonderVerbruik, []);
  const zin = meekijkenZin(overzicht);
  assert.match(zin, /geen AI aan het werk/);
  assert.match(zin, /wacht niets op jou/);
  assert.match(zin, /Iedereen heeft nog verbruik/);
  assert.ok(aantalZinnen(zin) <= 3, zin);
});

test('één taak: uitvoerder, stand en hoelang sinds de laatste wijziging', () => {
  const taken = [
    taak('a', { opdracht: 'Kaart van de workflow maken', stand: 'bezig', uitvoerder: 'kilo', gewijzigd: minutenGeleden(5) }),
  ];
  const overzicht = bouwMeekijken(taken, [], [], NU);
  assert.equal(overzicht.taken.length, 1);
  const rij = overzicht.taken[0];
  assert.equal(rij.standLabel, 'Bezig');
  assert.equal(rij.uitvoerder, 'kilo');
  assert.equal(rij.sindsMs, 5 * 60_000);
  const zin = meekijkenZin(overzicht);
  assert.match(zin, /kilo werkt aan "Kaart van de workflow maken" \(5 min bezig\)/);
  assert.match(zin, /wacht niets op jou/);
  assert.ok(aantalZinnen(zin) <= 3, zin);
});

test('200 taken: geen taak kwijt of dubbel, wachtenden staan bovenaan', () => {
  const standen: MeekijkTaak['stand'][] = ['klaar', 'bezig', 'klaargezet', 'wacht-op-ja', 'nakijken', 'mislukt', 'gestopt'];
  const taken = Array.from({ length: 200 }, (_, i) =>
    taak(`t${i}`, {
      opdracht: `Taak nummer ${i}`,
      stand: standen[i % standen.length],
      uitvoerder: i % 3 === 0 ? 'kilo' : null,
      gemaakt: minutenGeleden(i),
      gewijzigd: minutenGeleden(i),
    })
  );
  const overzicht = bouwMeekijken(taken, [], [], NU);
  assert.equal(overzicht.taken.length, 200);
  assert.equal(new Set(overzicht.taken.map((t) => t.id)).size, 200);
  assert.equal(overzicht.wachtOpJou.length, taken.filter((t) => t.stand === 'wacht-op-ja').length);
  assert.ok(overzicht.taken.slice(0, overzicht.wachtOpJou.length).every((t) => t.stand === 'wacht-op-ja'));
  assert.equal(overzicht.taken[overzicht.taken.length - 1].stand, 'klaar');
  const zin = meekijkenZin(overzicht);
  assert.ok(zin.length > 0);
  assert.ok(aantalZinnen(zin) <= 3, zin);
  assert.match(zin, /nog \d+ andere/);
  assert.match(zin, /en meer/);
});

test('AI zonder verbruik: pauze met tijd, daglimiet, manager op pauze; verlopen pauze telt niet', () => {
  const providers = [
    provider({ id: 1, model: 'openai/gpt-oss:free', status: 'cooldown', cooldown_until: new Date(NU.getTime() + 30 * 60_000).toISOString() }),
    provider({ id: 2, model: 'z-ai/glm-5.3:free', status: 'limiet bereikt', requests_today: 200 }),
    provider({ id: 3, model: 'oud/model', status: 'cooldown', cooldown_until: minutenGeleden(1) }),
    provider({ id: 4, model: 'vrij/model', status: 'beschikbaar' }),
  ];
  const managers = [stoel({ cooldownTot: new Date(NU.getTime() + 60 * 60_000).toISOString() })];
  const overzicht = bouwMeekijken([], providers, managers, NU);
  assert.equal(overzicht.zonderVerbruik.length, 3);
  assert.deepEqual(
    overzicht.zonderVerbruik.map((z) => `${z.naam}:${z.reden}`),
    ['openai/gpt-oss:free:pauze', 'z-ai/glm-5.3:free:limiet', 'Claude:pauze']
  );
  const zin = meekijkenZin(overzicht);
  assert.match(zin, /Zonder verbruik: openai\/gpt-oss:free \(pauze tot \d{2}:\d{2}\), z-ai\/glm-5\.3:free \(daglimiet bereikt\), Claude \(pauze tot \d{2}:\d{2}\)/);
  assert.ok(aantalZinnen(zin) <= 3, zin);
});

test('isMeekijkVraag herkent de twee vragen en laat gewone vragen met rust', () => {
  assert.equal(isMeekijkVraag('Wie doet wat?'), true);
  assert.equal(isMeekijkVraag('Hey Lola, wie doet wat?'), true);
  assert.equal(isMeekijkVraag('Waar wacht je op?'), true);
  assert.equal(isMeekijkVraag('waar wacht u op'), true);
  assert.equal(isMeekijkVraag('Wie werkt waaraan?'), true);
  assert.equal(isMeekijkVraag('Wat is 2+2?'), false);
  assert.equal(isMeekijkVraag('Wie is de baas?'), false);
  assert.equal(isMeekijkVraag('Vertel een grap over wachten'), false);
});

test('duurTekst blijft kort en duidelijk', () => {
  assert.equal(duurTekst(-5), '0 sec');
  assert.equal(duurTekst(45_000), '45 sec');
  assert.equal(duurTekst(5 * 60_000), '5 min');
  assert.equal(duurTekst(3 * 3600_000), '3 u');
  assert.equal(duurTekst(50 * 3600_000), '2 d');
});

test('zonder AI: "Wie doet wat?" antwoordt uit de echte tabel taken', async () => {
  const leeg = await handleChatTurn('sessie-meekijk', 'Waar wacht je op?');
  assert.equal(leeg.assistantMessage.source_model, 'meekijken');
  assert.equal(leeg.assistantMessage.route_type, 'simple');
  assert.match(leeg.assistantMessage.content, /Er is nu geen AI aan het werk/);
  assert.match(leeg.assistantMessage.content, /wacht niets op jou/);
  assert.ok(aantalZinnen(leeg.assistantMessage.content) <= 3);

  getTaken().maak('Kaart van de workflow maken', { stand: 'bezig', uitvoerder: 'kilo' });
  getTaken().maak('Versturen van de nieuwsbrief', { stand: 'wacht-op-ja' });

  const antwoord = await handleChatTurn('sessie-meekijk', 'Hey Lola, wie doet wat?');
  const tekst = antwoord.assistantMessage.content;
  assert.match(tekst, /kilo werkt aan "Kaart van de workflow maken"/);
  assert.match(tekst, /Op jou wacht 1 taak: "Versturen van de nieuwsbrief"/);
  assert.match(tekst, /Iedereen heeft nog verbruik/);
  assert.ok(aantalZinnen(tekst) <= 3, tekst);
  assert.equal(antwoord.pendingApprovalId, null);
});
