import assert from 'node:assert/strict';
import type { AchtergrondOmgeving, RondeStand } from '../server/rondes.ts';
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
const { achtergrondControle, lokaleDag, magRonde, startAchtergrondRondes, volgendeControle } = await import('../server/rondes.ts');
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

function rondeStand(over: Partial<RondeStand> = {}): RondeStand {
  const nu = new Date(2026, 11, 28, 12, 0, 0);
  return {
    schakelaar: true,
    dag: lokaleDag(nu),
    rondesVandaag: 0,
    laatsteVraag: null,
    bruikbareFamilies: 2,
    noodstop: false,
    rondeBezig: false,
    ...over,
  };
}

function maakOmgeving(
  standOver: Partial<RondeStand> = {},
  omgevingOver: { voerRondeUit?: () => Promise<unknown>; meld?: (tekst: string) => void } = {}
): AchtergrondOmgeving {
  const nu = new Date(2026, 11, 28, 12, 0, 0);
  const stand = rondeStand(standOver);
  return {
    nu: () => nu,
    stand: () => stand,
    voerRondeUit: async () => {},
    plan: () => ({ unref: () => {}, annuleer: () => {} }),
    meld: () => {},
    ...omgevingOver,
  };
}

function volgendeTijd(resultaat: Date | null, verwacht: Date): void {
  assert.ok(resultaat instanceof Date, 'er moet een geldige Date worden teruggegeven');
  if (!resultaat) throw new Error('geen tijd');
  assert.equal(resultaat.getTime(), verwacht.getTime());
}

test('magRonde weigert op alle grensgevallen met de exacte reden', () => {
  const nu = new Date(2026, 11, 28, 12, 0, 0);

  assert.equal(magRonde(nu, rondeStand({ schakelaar: false })).mag, false);
  assert.equal(magRonde(nu, rondeStand({ schakelaar: false })).reden, 'de schakelaar voor achtergrondrondes staat uit');

  assert.equal(magRonde(nu, rondeStand({ noodstop: true })).mag, false);
  assert.equal(magRonde(nu, rondeStand({ noodstop: true })).reden, 'de noodstop staat aan');

  assert.equal(magRonde(nu, rondeStand({ rondeBezig: true })).mag, false);
  assert.equal(magRonde(nu, rondeStand({ rondeBezig: true })).reden, 'er loopt al een ronde');

  assert.equal(magRonde(nu, rondeStand({ bruikbareFamilies: 0 })).mag, false);
  assert.equal(magRonde(nu, rondeStand({ bruikbareFamilies: 0 })).reden, 'er zijn minder dan twee AI-families bruikbaar');

  assert.equal(magRonde(nu, rondeStand({ bruikbareFamilies: 1 })).mag, false);
  assert.equal(magRonde(nu, rondeStand({ bruikbareFamilies: 2 })).mag, true);

  assert.equal(magRonde(nu, rondeStand({ rondesVandaag: 3 })).mag, false);
  assert.equal(magRonde(nu, rondeStand({ rondesVandaag: 3 })).reden, 'er zijn vandaag al drie rondes geweest');

  assert.equal(magRonde(nu, rondeStand({ dag: '2026-12-27', rondesVandaag: 3 })).mag, true);

  const toekomst = new Date(nu.getTime() + 60 * 60_000);
  assert.equal(magRonde(nu, rondeStand({ laatsteVraag: toekomst })).mag, false);
  assert.equal(magRonde(nu, rondeStand({ laatsteVraag: toekomst })).reden, 'het is minder dan vijf minuten na een vraag van de gebruiker');

  const preciesVijf = new Date(nu.getTime() - 5 * 60_000);
  assert.equal(magRonde(nu, rondeStand({ laatsteVraag: preciesVijf })).mag, true);

  assert.equal(magRonde(new Date(NaN) as unknown as Date, rondeStand()).mag, false);
  assert.equal(magRonde(new Date(NaN) as unknown as Date, rondeStand()).reden, 'het is buiten de toegestane tijd (07:00 tot 23:00)');
});

test('volgendeControle geeft exacte Date-tijden en null bij blokkades', () => {
  const nu = new Date(2026, 11, 28, 12, 0, 0);

  assert.equal(volgendeControle(nu, rondeStand({ schakelaar: false })), null);
  assert.equal(volgendeControle(nu, rondeStand({ noodstop: true })), null);
  assert.equal(volgendeControle(nu, rondeStand({ rondeBezig: true })), null);
  assert.equal(volgendeControle(nu, rondeStand({ bruikbareFamilies: 0 })), null);
  assert.equal(volgendeControle(nu, rondeStand({ bruikbareFamilies: 1 })), null);

  volgendeTijd(volgendeControle(nu, rondeStand()), nu);

  volgendeTijd(volgendeControle(new Date(2026, 11, 28, 6, 59), rondeStand()), new Date(2026, 11, 28, 7, 0, 0));
  volgendeTijd(volgendeControle(new Date(2026, 11, 28, 23, 0), rondeStand()), new Date(2026, 11, 29, 7, 0, 0));
  volgendeTijd(volgendeControle(nu, rondeStand({ rondesVandaag: 3 })), new Date(2026, 11, 29, 7, 0, 0));

  volgendeTijd(
    volgendeControle(nu, rondeStand({ dag: '2026-12-27', rondesVandaag: 3 })),
    nu
  );

  const vraagToekomst = new Date(nu.getTime() + 30 * 60_000);
  volgendeTijd(volgendeControle(nu, rondeStand({ laatsteVraag: vraagToekomst })), new Date(vraagToekomst.getTime() + 5 * 60_000));

  const vraagLate = new Date(2026, 11, 28, 22, 56);
  volgendeTijd(volgendeControle(new Date(2026, 11, 28, 12, 0), rondeStand({ laatsteVraag: vraagLate })), new Date(2026, 11, 29, 7, 0, 0));

  const vraagNet = new Date(nu.getTime() - 2 * 60_000);
  volgendeTijd(volgendeControle(nu, rondeStand({ laatsteVraag: vraagNet })), new Date(2026, 11, 28, 12, 3, 0));
});

test('achtergrondControle weigert als de schakelaar uit staat', async () => {
  const resultaat = await achtergrondControle(maakOmgeving({ schakelaar: false }));
  assert.equal(resultaat.rondeGestart, false);
  assert.equal(resultaat.reden, 'de schakelaar voor achtergrondrondes staat uit');
  assert.equal(resultaat.volgendeMs, 60_000);
});

test('achtergrondControle weigert als de kill-switch aan staat', async () => {
  const resultaat = await achtergrondControle(maakOmgeving({ noodstop: true }));
  assert.equal(resultaat.rondeGestart, false);
  assert.equal(resultaat.reden, 'de noodstop staat aan');
  assert.equal(resultaat.volgendeMs, 60_000);
});

test('achtergrondControle weigert zonder bruikbare families', async () => {
  const resultaat = await achtergrondControle(maakOmgeving({ bruikbareFamilies: 0 }));
  assert.equal(resultaat.rondeGestart, false);
  assert.equal(resultaat.reden, 'er zijn minder dan twee AI-families bruikbaar');
  assert.equal(resultaat.volgendeMs, 60_000);
});

test('achtergrondControle weigert als de dagteller vol is', async () => {
  const resultaat = await achtergrondControle(maakOmgeving({ rondesVandaag: 3 }));
  assert.equal(resultaat.rondeGestart, false);
  assert.equal(resultaat.reden, 'er zijn vandaag al drie rondes geweest');
  assert.equal(resultaat.volgendeMs, 60_000);
});

test('achtergrondControle vangt een databasefout op en plant een nieuwe poging', async () => {
  const meldingen: string[] = [];
  const resultaat = await achtergrondControle(
    maakOmgeving(
      {},
      { voerRondeUit: async () => { throw new Error('database is locked'); }, meld: (t) => meldingen.push(t) }
    )
  );
  assert.equal(resultaat.rondeGestart, false);
  assert.equal(resultaat.reden, 'database is locked');
  assert.equal(meldingen[0], 'Achtergrondronde gestopt: database is locked');
  assert.ok(resultaat.volgendeMs >= 1_000 && resultaat.volgendeMs <= 60_000);
});

test('achtergrondControle voert een ronde uit en meldt het', async () => {
  let uitgevoerd = 0;
  const meldingen: string[] = [];
  const resultaat = await achtergrondControle(
    maakOmgeving(
      {},
      { voerRondeUit: async () => { uitgevoerd += 1; }, meld: (t) => meldingen.push(t) }
    )
  );
  assert.equal(resultaat.rondeGestart, true);
  assert.equal(resultaat.reden, 'ronde uitgevoerd');
  assert.equal(uitgevoerd, 1);
  assert.equal(meldingen[0], 'Achtergrondronde uitgevoerd');
  assert.ok(resultaat.volgendeMs >= 1_000 && resultaat.volgendeMs <= 60_000);
});

test('achtergrondControle vangt een crash halverwege een ronde op', async () => {
  let gestart = false;
  const resultaat = await achtergrondControle(
    maakOmgeving(
      {},
      {
        voerRondeUit: async () => {
          gestart = true;
          throw new Error('crash halverwege');
        },
      }
    )
  );
  assert.equal(gestart, true);
  assert.equal(resultaat.rondeGestart, false);
  assert.equal(resultaat.reden, 'crash halverwege');
});

test('startAchtergrondRondes stoppen twee keer is veilig', () => {
  const omgeving = maakOmgeving({ rondesVandaag: 3 });
  const stop = startAchtergrondRondes(omgeving);
  stop();
  stop();
});

test('lokaleDag werkt op zomer- en wintertijdgrenzen', () => {
  assert.equal(lokaleDag(new Date(2026, 2, 29, 2, 0)), '2026-03-29'); // zomertijd ingaan
  assert.equal(lokaleDag(new Date(2026, 2, 29, 3, 0)), '2026-03-29');
  assert.equal(lokaleDag(new Date(2026, 9, 25, 3, 0)), '2026-10-25'); // wintertijd ingaan
  assert.equal(lokaleDag(new Date(2026, 9, 25, 2, 0)), '2026-10-25');
});
