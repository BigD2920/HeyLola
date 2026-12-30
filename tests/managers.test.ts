import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, beforeEach, test } from 'node:test';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-managers-'));
process.env.LOLA_DATA_DIR = dataDir;

const NEP = path.resolve(import.meta.dirname, 'nep-programma.mjs');
const basis = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-managers-basis-'));
const opruimen = [dataDir, basis];
after(() => {
  try {
    db.close();
  } catch {
    void 0;
  }
  for (const map of opruimen) fs.rmSync(map, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

const { CLAUDE_ARGUMENTEN, MANAGER_TIJDSLIMIET_MS, claudeMetVallback, maakClaudeProgramma, claudeProgrammaOpties, getManagerInstellingen, saveManagerInstellingen } =
  await import('../server/managers.ts');
const { db, managerGebruik, managerCooldownTot, reserveManager, setManagerCooldownTot } = await import('../server/db.ts');
const { maakProgramma } = await import('../server/programma.ts');
type Programma = import('../server/programma.ts').Programma;
const { DatabaseSync } = await import('node:sqlite');

beforeEach(() => {
  db.prepare("DELETE FROM manager_verbruik WHERE manager = 'claude'").run();
  db.prepare("DELETE FROM manager_cooldown WHERE manager = 'claude'").run();
  saveManagerInstellingen({ enabled: false, dagMaximum: 10 });
});

function programma(mode: string, extra: string[] = []) {
  return maakProgramma({ id: `nep-${mode}`, commando: process.execPath, vasteArgumenten: [NEP, mode, ...extra] });
}

function gratis(tekst = 'gratis antwoord', model = 'gratis-model', familie = 'gratis') {
  return async () => ({ tekst, model, familie });
}

test('Claude krijgt de vaste argumenten en de vraag via stdin', async () => {
  assert.deepEqual([...CLAUDE_ARGUMENTEN], ['-p', '--output-format', 'text', '--tools', '']);
  assert.equal(MANAGER_TIJDSLIMIET_MS, 90_000);
  assert.equal(claudeProgrammaOpties().commando, 'claude');
  assert.deepEqual(claudeProgrammaOpties().vasteArgumenten, [...CLAUDE_ARGUMENTEN]);

  const args = await maakProgramma({
    id: 'nep-args',
    commando: process.execPath,
    vasteArgumenten: [NEP, 'argv', ...CLAUDE_ARGUMENTEN],
  }).vraag('vraag', {
    tijdslimietMs: 5000,
    map: basis,
    stop: new AbortController().signal,
  });
  assert.equal(args.soort, 'antwoord');
  if (args.soort !== 'antwoord') return;
  const gegevens = JSON.parse(args.tekst);
  assert.deepEqual(gegevens.argv, ['argv', ...CLAUDE_ARGUMENTEN]);
  assert.equal(gegevens.tekst, 'vraag');

  const map = await maakProgramma({
    id: 'nep-map',
    commando: process.execPath,
    vasteArgumenten: [NEP, 'map', ...CLAUDE_ARGUMENTEN],
  }).vraag('vraag', {
    tijdslimietMs: 5000,
    map: basis,
    stop: new AbortController().signal,
  });
  assert.equal(map.soort, 'antwoord');
  if (map.soort !== 'antwoord') return;
  const kaart = JSON.parse(map.tekst);
  assert.equal(kaart.leeg, true);
  assert.match(kaart.cwd, /lola-vraag-[^\\/]+$/);
});

test('een goed antwoord van Claude telt de teller en gebruikt geen invaller', async () => {
  saveManagerInstellingen({ enabled: true, dagMaximum: 10 });
  let gratisAangeroepen = 0;
  const uit = await claudeMetVallback(1, 'plan', 'maak een plan', 'plan systeem', {
    programma: programma('antwoord'),
    gratisVraag: async () => {
      gratisAangeroepen += 1;
      return { tekst: 'gratis antwoord', model: 'gratis-model', familie: 'gratis' };
    },
  });
  assert.equal(uit.ok, true);
  assert.equal(uit.bron, 'claude');
  assert.equal(uit.model, 'claude');
  assert.equal(uit.invaller, false);
  assert.equal(gratisAangeroepen, 0);
  assert.equal(managerGebruik('claude'), 1);
});

test('een limiet met tijd pauzeert tot die tijd en valt dan terug naar gratis', async () => {
  saveManagerInstellingen({ enabled: true, dagMaximum: 10 });
  const voor = Date.now();
  const uit = await claudeMetVallback(1, 'plan', 'vraag', 'systeem', {
    programma: programma('limiet'),
    gratisVraag: gratis('gratis antwoord'),
  });
  assert.equal(uit.ok, true);
  assert.equal(uit.bron, 'gratis');
  assert.equal(uit.invaller, true);
  const cooldown = managerCooldownTot('claude');
  assert.ok(cooldown);
  assert.ok(Date.parse(cooldown!) > voor + 3_600_000);
  assert.ok(Date.parse(cooldown!) < voor + 3 * 3600_000);
  assert.equal(managerGebruik('claude'), 1);
});

test('een limiet zonder tijd pauzeert een uur', async () => {
  saveManagerInstellingen({ enabled: true, dagMaximum: 10 });
  const nu = new Date('2026-12-29T10:00:00.000Z');
  const uit = await claudeMetVallback(1, 'plan', 'vraag', 'systeem', {
    programma: programma('limiet-custom'),
    gratisVraag: gratis('gratis antwoord'),
    nu: () => nu,
  });
  assert.equal(uit.ok, true);
  assert.equal(uit.bron, 'gratis');
  assert.equal(managerCooldownTot('claude', nu), new Date(nu.getTime() + 3_600_000).toISOString());
});

test('een te traag programma stopt en valt terug naar gratis', async () => {
  saveManagerInstellingen({ enabled: true, dagMaximum: 10 });
  const log = path.join(basis, 'traag.log');
  const voor = Date.now();
  const uit = await claudeMetVallback(1, 'plan', 'vraag', 'systeem', {
    programma: programma('traag', ['2000', log]),
    gratisVraag: gratis('gratis antwoord'),
    tijdslimietMs: 400,
  });
  assert.equal(uit.ok, true);
  assert.equal(uit.bron, 'gratis');
  assert.ok(Date.now() - voor < 2000);
  assert.ok(!fs.existsSync(log) || !fs.readFileSync(log, 'utf8').includes('eind'));
  assert.equal(managerGebruik('claude'), 1);
});

test('een niet geïnstalleerd programma telt niet en valt terug naar gratis', async () => {
  saveManagerInstellingen({ enabled: true, dagMaximum: 10 });
  const p = maakProgramma({
    id: 'ontbreekt',
    commando: 'bestaat-niet-lola',
    vasteArgumenten: [...CLAUDE_ARGUMENTEN],
  });
  const uit = await claudeMetVallback(1, 'plan', 'vraag', 'systeem', {
    programma: p,
    gratisVraag: gratis('gratis antwoord'),
  });
  assert.equal(uit.ok, true);
  assert.equal(uit.bron, 'gratis');
  assert.equal(managerGebruik('claude'), 0);
});

test('valt de controle uit, dan neemt de gratis AI dezelfde vraag over', async () => {
  saveManagerInstellingen({ enabled: true, dagMaximum: 10 });
  const plan = await claudeMetVallback(1, 'plan', 'maak een plan', 'plan systeem', {
    programma: programma('antwoord'),
    gratisVraag: gratis('gratis plan'),
  });
  assert.equal(plan.bron, 'claude');
  const controle = await claudeMetVallback(2, 'controle', 'Opdracht: x\n\nUitwerking: y', 'controle systeem', {
    programma: programma('foutcode'),
    gratisVraag: gratis('{"goed":true}', 'gratis-model', 'gratis'),
  });
  assert.equal(controle.ok, true);
  assert.equal(controle.bron, 'gratis');
  assert.equal(controle.model, 'gratis-model');
  assert.equal(controle.invaller, true);
  assert.equal(managerGebruik('claude'), 2);
});

test('de teller is atoom en blijft staan na een nieuwe verbinding', async () => {
  const resultaten = await Promise.all(Array.from({ length: 5 }, () => reserveManager('test-claude', 2)));
  assert.equal(resultaten.filter((r) => r.ok).length, 2);
  assert.equal(managerGebruik('test-claude'), 2);

  const andere = new DatabaseSync(path.join(dataDir, 'lola.db'));
  const rij = andere
    .prepare("SELECT aantal FROM manager_verbruik WHERE manager = 'test-claude' AND datum = ?")
    .get(new Date().toISOString().slice(0, 10)) as { aantal: number };
  assert.equal(rij.aantal, 2);
  andere.close();

  assert.equal(reserveManager('test-claude', 2).ok, false);
});

test('oude verbruiksregels en verlopen pauzes tellen niet meer', async () => {
  db.prepare(
    "INSERT OR REPLACE INTO manager_verbruik (manager, datum, aantal, updated_at) VALUES (?, ?, 99, ?)"
  ).run('test-oud', '2020-01-01', new Date().toISOString());
  assert.equal(managerGebruik('test-oud'), 0);
  assert.equal(reserveManager('test-oud', 5).ok, true);

  setManagerCooldownTot('test-cooldown', new Date(Date.now() - 1000).toISOString(), 'oud');
  assert.equal(managerCooldownTot('test-cooldown'), null);
  assert.equal(reserveManager('test-cooldown', 5).ok, true);
});

test('de manager staat standaard uit en heeft een dagmaximum van 10', async () => {
  const inst = getManagerInstellingen();
  assert.equal(inst.claude.enabled, false);
  assert.equal(inst.claude.dagMaximum, 10);

  saveManagerInstellingen({ enabled: true, dagMaximum: 3 });
  assert.equal(getManagerInstellingen().claude.enabled, true);
  assert.equal(getManagerInstellingen().claude.dagMaximum, 3);

  saveManagerInstellingen({ enabled: true, dagMaximum: 0 });
  assert.equal(getManagerInstellingen().claude.dagMaximum, 10);
});

test('de Claude-programma-status checkt alleen of het bestaat', async () => {
  const p = maakClaudeProgramma();
  assert.equal(p.id, 'claude');
  assert.equal(typeof (await p.beschikbaar()), 'boolean');
});
test('de noodstop stopt een Claude-aanroep die al bezig is en laat geen andere AI inspringen', async () => {
  saveManagerInstellingen({ enabled: true, dagMaximum: 10 });
  const { setKillSwitch } = await import('../server/db.ts');
  setKillSwitch(false);

  let gratisGevraagd = 0;
  const traag: Programma = {
    id: 'traag-nep',
    beschikbaar: async () => true,
    vraag: (_tekst, o) =>
      new Promise((klaar) => {
        o.stop.addEventListener('abort', () => klaar({ soort: 'gestopt' }), { once: true });
      }),
  };

  const belofte = claudeMetVallback(1, 'plan', 'vraag', 'systeem', {
    programma: traag,
    gratisVraag: async () => {
      gratisGevraagd += 1;
      return { tekst: 'gratis antwoord', model: 'gratis-model', familie: 'gratis' };
    },
  });
  setTimeout(() => setKillSwitch(true), 50);
  const uit = await belofte;
  setKillSwitch(false);

  assert.equal(uit.ok, false);
  assert.match(uit.fout ?? '', /noodstop/);
  assert.equal(gratisGevraagd, 0);
});
