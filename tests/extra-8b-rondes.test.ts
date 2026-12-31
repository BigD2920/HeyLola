import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

interface Call {
  model: string;
  system: string;
  input: string;
}

const calls: Call[] = [];
let bijCall: ((call: Call) => void) | null = null;
let antwoord = (call: Call): string =>
  call.system.includes('jurylid')
    ? JSON.stringify({ score: 3.5, reason: 'Degelijk.' })
    : `antwoord van ${call.model}`;

const ai = http.createServer((req, res) => {
  let body = '';
  req.on('data', (d) => (body += d));
  req.on('end', () => {
    try {
      const data = JSON.parse(body);
      const call: Call = {
        model: data.model,
        system: data.messages[0].content,
        input: data.messages[1].content,
      };
      calls.push(call);
      bijCall?.(call);
      const text = antwoord(call);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { content: text } }] }));
    } catch {
      res.writeHead(500);
      res.end();
    }
  });
});
await new Promise<void>((ok) => ai.listen(0, '127.0.0.1', ok));
ai.unref();
after(() => ai.close());

const aiUrl = `http://127.0.0.1:${(ai.address() as AddressInfo).port}`;
process.env.LOLA_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-8b-'));
process.env.GROQ_API_KEY = 'test';
process.env.OPENROUTER_API_KEY = 'test';
process.env.GEMINI_API_KEY = '';
process.env.GROQ_BASE_URL = aiUrl;
process.env.OPENROUTER_BASE_URL = aiUrl;

const {
  db,
  aantalRondesVandaag,
  beginCitrepRonde,
  getCitrepData,
  getRondeStand,
  isKillSwitchActive,
  saveSettings,
  setKillSwitch,
} = await import('../server/db.ts');
const { achtergrondControle, lokaleDag, magRonde, startAchtergrondRondes } = await import('../server/rondes.ts');
const { runCitrepEvaluationRound } = await import('../server/lola.ts');

const standaardAntwoord = antwoord;

function schoon() {
  db.prepare('DELETE FROM scores').run();
  db.prepare('DELETE FROM citrep_rounds').run();
  db.prepare("DELETE FROM messages WHERE role = 'user'").run();
  setKillSwitch(false);
  saveSettings({ citrepBackground: false });
  calls.length = 0;
  bijCall = null;
  antwoord = standaardAntwoord;
}

function scoreRijen(): number {
  return (db.prepare('SELECT COUNT(*) as c FROM scores').get() as { c: number }).c;
}

function wachtOp(conditie: () => boolean, maxStappen = 100): Promise<void> {
  return new Promise((ok, fail) => {
    let stappen = 0;
    const kijk = () => {
      if (conditie()) return ok();
      stappen += 1;
      if (stappen > maxStappen) return fail(new Error('gebeurtenis kwam niet'));
      setImmediate(kijk);
    };
    kijk();
  });
}

test('een uitgevoerde ronde telt als één rondetelling, ook bij veel score-rijen', async () => {
  schoon();
  const nu = new Date();
  await runCitrepEvaluationRound('achtergrond', nu);
  assert.equal(aantalRondesVandaag(nu), 1);
  assert.equal(scoreRijen(), 1);

  const insert = db.prepare(
    `INSERT INTO scores (candidate_model, judge_model, judge_family, task_type, score, calibration_ok, jury_weight, hard_facts_score, latency_ms, failed, user_thumb, reason, answer_excerpt, created_at)
     VALUES (?, ?, ?, ?, ?, 1, 1.0, 4.2, 900, 0, 0, 'x', 'x', ?)`
  );
  for (let i = 0; i < 4; i += 1) insert.run('gemini-helium', 'jury-x', 'x', 'Snel antwoord', 4.0, nu.toISOString());
  assert.equal(scoreRijen(), 5);
  assert.equal(aantalRondesVandaag(nu), 1, 'extra score-rijen tellen niet mee als rondes');
});

test('de timer-callback voert met een nagemaakte klok een echte ronde uit', async () => {
  schoon();
  const nu = new Date(2026, 11, 28, 12, 0, 0);
  saveSettings({ citrepBackground: true });

  const gepland: Array<{ ms: number; taak: () => void }> = [];
  let unrefAangeroepen = 0;
  let rondeKlaar: (() => void) | null = null;
  const klaar = new Promise<void>((ok) => {
    rondeKlaar = ok;
  });

  const stop = startAchtergrondRondes({
    nu: () => nu,
    stand: (n) => getRondeStand(n),
    voerRondeUit: async () => {
      const ronde = await runCitrepEvaluationRound('achtergrond', nu);
      rondeKlaar?.();
      return ronde;
    },
    plan: (ms, taak) => {
      gepland.push({ ms, taak });
      return {
        unref: () => {
          unrefAangeroepen += 1;
        },
        annuleer: () => {},
      };
    },
  });

  assert.equal(gepland.length, 1);
  assert.equal(gepland[0].ms, 0);
  assert.equal(unrefAangeroepen, 1, 'de timer moet unref() krijgen zodat de server kan sluiten');

  gepland[0].taak();
  await klaar;
  await wachtOp(() => gepland.length >= 2);

  assert.equal(calls.length, 2, 'er is echt een kandidaat en een jurylid gevraagd');
  assert.equal(scoreRijen(), 1);
  assert.equal(aantalRondesVandaag(nu), 1);
  assert.ok(gepland[1].ms > 0 && gepland[1].ms <= 60_000);
  stop();
});

test('de noodstop breekt een lopende ronde midden in de ronde af', async () => {
  schoon();
  const nu = new Date(2026, 11, 28, 12, 0, 0);
  bijCall = (call) => {
    if (!call.system.includes('jurylid')) setKillSwitch(true);
  };

  await assert.rejects(runCitrepEvaluationRound('achtergrond', nu), /NOODSTOP/);
  assert.equal(calls.length, 1, 'na de noodstop wordt het jurylid niet meer gevraagd');
  assert.equal(scoreRijen(), 0, 'er wordt niets opgeslagen na de noodstop');

  const rij = db.prepare('SELECT uitkomst FROM citrep_rounds ORDER BY id DESC LIMIT 1').get() as
    | { uitkomst: string }
    | undefined;
  assert.equal(rij?.uitkomst, 'afgebroken');
});

test('de timer-callback start niet bij noodstop, schakelaar uit of een volle dagteller', async () => {
  schoon();
  const nu = new Date(2026, 11, 28, 12, 0, 0);
  let uitgevoerd = 0;
  const omgeving = {
    nu: () => nu,
    stand: (n: Date) => getRondeStand(n),
    voerRondeUit: async () => {
      uitgevoerd += 1;
    },
    plan: () => ({ unref: () => {}, annuleer: () => {} }),
  };

  saveSettings({ citrepBackground: true });
  setKillSwitch(true);
  const noodstop = await achtergrondControle(omgeving);
  assert.equal(noodstop.rondeGestart, false);
  assert.match(noodstop.reden, /noodstop/);
  assert.equal(uitgevoerd, 0);
  setKillSwitch(false);

  saveSettings({ citrepBackground: false });
  const uit = await achtergrondControle(omgeving);
  assert.equal(uit.rondeGestart, false);
  assert.equal(uitgevoerd, 0);

  saveSettings({ citrepBackground: true });
  beginCitrepRonde(nu, 'achtergrond');
  beginCitrepRonde(nu, 'achtergrond');
  beginCitrepRonde(nu, 'achtergrond');
  assert.ok(magRonde(nu, getRondeStand(nu)).mag === false);
  const vol = await achtergrondControle(omgeving);
  assert.equal(vol.rondeGestart, false);
  assert.match(vol.reden, /drie rondes/);
  assert.equal(uitgevoerd, 0);
  assert.equal(lokaleDag(nu), '2026-12-28');
  assert.equal(isKillSwitchActive(), false);
});

test('het adviesgewicht uit de jury-controle verandert de score echt', () => {
  schoon();
  const nu = new Date();
  const ts = nu.toISOString();
  const insert = db.prepare(
    `INSERT INTO scores (candidate_model, judge_model, judge_family, task_type, score, calibration_ok, jury_weight, hard_facts_score, latency_ms, failed, user_thumb, reason, answer_excerpt, created_at)
     VALUES (?, ?, ?, ?, ?, 1, 1.0, 4.2, 900, 0, 0, 'test', 'test', ?)`
  );
  for (let i = 0; i < 4; i += 1) insert.run('gemini-helium', 'mil05', 'mild', 'Snel antwoord', 5.0, ts);
  insert.run('gemini-helium', 'streng', 'streng', 'Snel antwoord', 3.0, ts);

  const citrep = getCitrepData();
  const kandidaat = citrep.candidates.find((c) => c.model === 'gemini-helium');
  const mild = citrep.juryControl.find((j) => j.judgeModel === 'mil05');
  assert.ok(kandidaat, 'kandidaat staat in het scorebord');
  assert.ok(mild, 'het milde jurylid staat in de jury-controle');
  assert.equal(mild.weight, 0.5);

  // Zonder adviesgewicht telt mil05 volledig mee: (4*5 + 3) / 5 = 4,60.
  // Met 0,5×: (4*5*0,5 + 3) / (4*0,5 + 1) = 13 / 3 = 4,33.
  assert.equal(kandidaat.juryAvg, 4.33);

  const verwachtMetGewicht = Number(((4.33 * 60 + 4.2 * 25) / 85).toFixed(2));
  const zonderGewicht = Number(((4.6 * 60 + 4.2 * 25) / 85).toFixed(2));
  assert.equal(kandidaat.totalScore, verwachtMetGewicht);
  assert.notEqual(kandidaat.totalScore, zonderGewicht);
});
test('achtergrondtimer crasht niet als de database op slot zit, en probeert over 1 minuut opnieuw', async () => {
  const gepland: Array<{ ms: number; taak: () => void }> = [];
  const stop = startAchtergrondRondes({
    nu: () => new Date(),
    stand: () => {
      throw new Error('database is locked');
    },
    voerRondeUit: async () => {
      throw new Error('mag niet gebeuren');
    },
    plan: (ms, taak) => {
      gepland.push({ ms, taak });
      return { unref: () => {}, annuleer: () => {} };
    },
  });
  gepland[0].taak();
  await wachtOp(() => gepland.length >= 2);
  assert.equal(gepland[1].ms, 60_000);
  stop();
});
