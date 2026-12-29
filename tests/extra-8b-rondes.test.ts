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
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-8b-'));
process.env.LOLA_DATA_DIR = dataDir;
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
  laatsteGebruikersvraag,
  saveSettings,
  setKillSwitch,
} = await import('../server/db.ts');
after(() => {
  try {
    db.close();
  } catch {}
  fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});
const { achtergrondControle, lokaleDag, magRonde, startAchtergrondRondes } = await import('../server/rondes.ts');
const { runCitrepEvaluationRound } = await import('../server/lola.ts');

const standaardAntwoord = antwoord;

function schoon() {
  db.prepare('DELETE FROM scores').run();
  db.prepare('DELETE FROM citrep_rounds').run();
  db.prepare('DELETE FROM cooldown').run();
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

test('noodstop tijdens het jurylid voorkomt opslag van de score en markeert de ronde als afgebroken', async () => {
  schoon();
  const nu = new Date(2026, 11, 28, 12, 0, 0);
  bijCall = (call) => {
    if (call.system.includes('jurylid')) setKillSwitch(true);
  };

  await assert.rejects(runCitrepEvaluationRound('achtergrond', nu), /NOODSTOP/);
  assert.equal(calls.length, 2, 'kandidaat en jurylid zijn gevraagd, maar resultaat mag niet opgeslagen worden');
  assert.equal(scoreRijen(), 0, 'noodstop vlak voor opslag mag geen score wegschrijven');

  const rij = db.prepare('SELECT uitkomst, afgerond FROM citrep_rounds ORDER BY id DESC LIMIT 1').get() as
    | { uitkomst: string; afgerond: string | null }
    | undefined;
  assert.equal(rij?.uitkomst, 'afgebroken');
  assert.ok(rij?.afgerond, 'afgebroken ronde krijgt een eindtijd');
});

test('ongeldige of vreemde jury-antwoorden slaan geen score op en markeren de ronde als fout', async () => {
  const ongeldig: Array<[string, RegExp]> = [
    ['', /leeg antwoord/],
    ['geen json', /geen geldig cijfer/],
    [JSON.stringify({ score: 0, reason: 'te laag' }), /geen geldig cijfer/],
    [JSON.stringify({ score: 5.1, reason: 'te hoog' }), /geen geldig cijfer/],
    [JSON.stringify({ score: 'vier', reason: 'geen getal' }), /geen geldig cijfer/],
  ];

  for (const [slechteUitvoer, patroon] of ongeldig) {
    schoon();
    const nu = new Date(2026, 11, 28, 13, 0, 0);
    antwoord = (call) => (call.system.includes('jurylid') ? slechteUitvoer : 'geldig kandidaatantwoord');

    await assert.rejects(runCitrepEvaluationRound('achtergrond', nu), patroon);
    assert.equal(scoreRijen(), 0, `geen score verwacht bij uitvoer: ${slechteUitvoer}`);

    const rij = db.prepare('SELECT uitkomst, afgerond FROM citrep_rounds ORDER BY id DESC LIMIT 1').get() as
      | { uitkomst: string; afgerond: string | null }
      | undefined;
    assert.equal(rij?.uitkomst, 'fout');
    assert.ok(rij?.afgerond, 'mislukte ronde mag niet op bezig blijven staan');
  }
});

test('stoppen midden in een lopende achtergrondronde plant geen nieuwe timer meer', async () => {
  schoon();
  const nu = new Date(2026, 11, 28, 12, 0, 0);
  saveSettings({ citrepBackground: true });

  const gepland: Array<{ ms: number; taak: () => void }> = [];
  let geannuleerd = 0;
  let laatDoor: () => void = () => {};
  let bezig = false;

  const stop = startAchtergrondRondes({
    nu: () => nu,
    stand: (n) => getRondeStand(n),
    voerRondeUit: () =>
      new Promise<void>((ok) => {
        bezig = true;
        laatDoor = ok;
      }),
    plan: (ms, taak) => {
      gepland.push({ ms, taak });
      return {
        unref: () => {},
        annuleer: () => {
          geannuleerd += 1;
        },
      };
    },
  });

  assert.equal(gepland.length, 1);
  gepland[0].taak();
  await wachtOp(() => bezig);

  stop();
  assert.equal(geannuleerd, 1);
  laatDoor();
  await new Promise((ok) => setImmediate(ok));
  await new Promise((ok) => setImmediate(ok));
  assert.equal(gepland.length, 1, 'na stop() tijdens een lopende ronde mag geen nieuwe timer gepland worden');
});

test('een fout tijdens voerRondeUit breekt achtergrondControle niet af maar meldt ze en plant opnieuw', async () => {
  schoon();
  const nu = new Date(2026, 11, 28, 12, 0, 0);
  saveSettings({ citrepBackground: true });
  const meldingen: string[] = [];

  const uitError = await achtergrondControle({
    nu: () => nu,
    stand: (n) => getRondeStand(n),
    voerRondeUit: async () => {
      throw new Error('tijdelijke aanbiederfout');
    },
    plan: () => ({ unref: () => {}, annuleer: () => {} }),
    meld: (t) => meldingen.push(t),
  });

  assert.equal(uitError.rondeGestart, false);
  assert.equal(uitError.reden, 'tijdelijke aanbiederfout');
  assert.ok(uitError.volgendeMs >= 1_000 && uitError.volgendeMs <= 60_000);
  assert.deepEqual(meldingen, ['Achtergrondronde gestopt: tijdelijke aanbiederfout']);

  const uitTekst = await achtergrondControle({
    nu: () => nu,
    stand: (n) => getRondeStand(n),
    voerRondeUit: async () => {
      throw 'onbekende tekstfout';
    },
    plan: () => ({ unref: () => {}, annuleer: () => {} }),
    meld: (t) => meldingen.push(t),
  });
  assert.equal(uitTekst.rondeGestart, false);
  assert.equal(uitTekst.reden, 'onbekende tekstfout');
});

test('twee controles tegelijk starten nooit twee rondes naast elkaar zolang rondeBezig waar is', async () => {
  schoon();
  const nu = new Date(2026, 11, 28, 12, 0, 0);
  saveSettings({ citrepBackground: true });

  let lopend = 0;
  let gestart = 0;
  let geefVrij: () => void = () => {};
  const omgeving = {
    nu: () => nu,
    stand: (n: Date) => ({ ...getRondeStand(n), rondeBezig: lopend > 0 }),
    voerRondeUit: async () => {
      lopend += 1;
      gestart += 1;
      try {
        await new Promise<void>((ok) => {
          geefVrij = ok;
        });
      } finally {
        lopend -= 1;
      }
    },
    plan: () => ({ unref: () => {}, annuleer: () => {} }),
  };

  const eerste = achtergrondControle(omgeving);
  await wachtOp(() => lopend === 1);

  const tweede = await achtergrondControle(omgeving);
  assert.equal(tweede.rondeGestart, false);
  assert.match(tweede.reden, /loopt al een ronde/);
  assert.equal(tweede.volgendeMs, 60_000);
  assert.equal(gestart, 1);

  geefVrij();
  const uitEerste = await eerste;
  assert.equal(uitEerste.rondeGestart, true);
  assert.equal(lopend, 0);
});

test('recente gebruikersvraag in SQLite blokkeert net niet op 4m59s en laat door op 5m00s; ongeldige datum crasht niet', async () => {
  schoon();
  saveSettings({ citrepBackground: true });
  const vraagTijd = new Date(2026, 11, 28, 12, 0, 0);
  const insertMsg = db.prepare(
    "INSERT INTO messages (session_id, role, content, short_content, created_at) VALUES ('s1', 'user', 'hoi', 'hoi', ?)"
  );

  // Vreemde datum in de databank mag getRondeStand niet laten crashen
  insertMsg.run('geen-geldige-datum');
  assert.equal(laatsteGebruikersvraag(), null);

  db.prepare("DELETE FROM messages WHERE role = 'user'").run();
  insertMsg.run(vraagTijd.toISOString());

  let uitgevoerd = 0;
  const maakOmgeving = (tijd: Date) => ({
    nu: () => tijd,
    stand: (n: Date) => getRondeStand(n),
    voerRondeUit: async () => {
      uitgevoerd += 1;
    },
    plan: () => ({ unref: () => {}, annuleer: () => {} }),
  });

  // Net onder 5 minuten (4m59,8s -> resterend 200ms moet afgekapt worden naar minstens 1000ms)
  const netNiet = await achtergrondControle(maakOmgeving(new Date(vraagTijd.getTime() + 5 * 60_000 - 200)));
  assert.equal(netNiet.rondeGestart, false);
  assert.match(netNiet.reden, /vijf minuten/);
  assert.equal(netNiet.volgendeMs, 1_000, 'wachttijd mag nooit onder 1000ms zakken');
  assert.equal(uitgevoerd, 0);

  // Precies op 5 minuten: nu mag de ronde wel
  const netWel = await achtergrondControle(maakOmgeving(new Date(vraagTijd.getTime() + 5 * 60_000)));
  assert.equal(netWel.rondeGestart, true);
  assert.equal(uitgevoerd, 1);
});

test('jury-controle grenzen: 3 oordelen tellen nog volledig, 4 gelijke niet-milde oordelen halveren gewicht, voorkeur > 1.0 wel en === 1.0 niet', () => {
  schoon();
  const ts = new Date().toISOString();
  const insert = db.prepare(
    `INSERT INTO scores (candidate_model, judge_model, judge_family, task_type, score, calibration_ok, jury_weight, hard_facts_score, latency_ms, failed, user_thumb, reason, answer_excerpt, created_at)
     VALUES (?, ?, ?, ?, ?, 1, 1.0, 4.0, 900, 0, 0, 'test', 'test', ?)`
  );

  // 3x 5.0 op een eigen kandidaat (net onder de grens van 4 oordelen): nog geen strafgewicht
  for (let i = 0; i < 3; i += 1) insert.run('kandidaat-a', 'kort-mild', 'f1', 'Snel antwoord', 5.0, ts);
  // 4x 3.0 (niet mild, wel spreiding 0 < 0.25): gewicht wordt 0.5
  for (let i = 0; i < 4; i += 1) insert.run('gemini-helium', 'vlak-jury', 'f2', 'Snel antwoord', 3.0, ts);

  let citrep = getCitrepData();
  const kort = citrep.juryControl.find((j) => j.judgeModel === 'kort-mild');
  const vlak = citrep.juryControl.find((j) => j.judgeModel === 'vlak-jury');
  assert.equal(kort?.weight, 1.0);
  assert.equal(kort?.warnings.length, 0);
  assert.equal(vlak?.weight, 0.5);
  assert.ok(vlak?.warnings.some((w) => /lage spreiding/i.test(w)));

  // Kandidaat-voorkeur grens: precies +1.0 boven 2 andere juryleden -> nog gewicht 1.0
  schoon();
  insert.run('gemini-helium', 'ander-1', 'f1', 'Snel antwoord', 3.0, ts);
  insert.run('gemini-helium', 'ander-2', 'f2', 'Snel antwoord', 3.0, ts);
  insert.run('gemini-helium', 'grens-1', 'f3', 'Snel antwoord', 4.0, ts); // exact +1.0

  citrep = getCitrepData();
  assert.equal(citrep.juryControl.find((j) => j.judgeModel === 'grens-1')?.weight, 1.0);

  // Net boven de grens: +1.1 boven 2 andere juryleden -> gewicht 0.5
  schoon();
  insert.run('gemini-helium', 'ander-1', 'f1', 'Snel antwoord', 3.0, ts);
  insert.run('gemini-helium', 'ander-2', 'f2', 'Snel antwoord', 3.0, ts);
  insert.run('gemini-helium', 'boven-1', 'f4', 'Snel antwoord', 4.1, ts); // +1.1 (> 1.0)

  citrep = getCitrepData();
  const boven = citrep.juryControl.find((j) => j.judgeModel === 'boven-1');
  assert.equal(boven?.weight, 0.5);
  assert.ok(boven?.warnings.some((w) => /opvallend mild voor/i.test(w)));
});

test('minder dan twee bruikbare AI-families weigert ronde zonder aanroep of lege rij in citrep_rounds', async () => {
  schoon();
  const nu = new Date(2026, 11, 28, 12, 0, 0);
  saveSettings({ citrepBackground: true });
  const oudeKey = process.env.OPENROUTER_API_KEY;
  process.env.OPENROUTER_API_KEY = '';
  try {
    const stand = getRondeStand(nu);
    assert.equal(stand.bruikbareFamilies, 1);

    const uit = await achtergrondControle({
      nu: () => nu,
      stand: (n) => getRondeStand(n),
      voerRondeUit: () => runCitrepEvaluationRound('achtergrond', nu),
      plan: () => ({ unref: () => {}, annuleer: () => {} }),
    });
    assert.equal(uit.rondeGestart, false);
    assert.match(uit.reden, /minder dan twee AI-families/);
    assert.equal(uit.volgendeMs, 60_000);

    await assert.rejects(runCitrepEvaluationRound('achtergrond', nu), /minstens 2 verschillende AI's/);
    assert.equal(calls.length, 0);
    assert.equal(aantalRondesVandaag(nu), 0);
  } finally {
    process.env.OPENROUTER_API_KEY = oudeKey;
  }
});

test('veel herhaling: 10 opeenvolgende tikken draaien hoogstens 3 rondes op één dag en hervatten de volgende ochtend', async () => {
  schoon();
  saveSettings({ citrepBackground: true });
  let klok = new Date(2026, 11, 28, 8, 0, 0);
  const omgeving = {
    nu: () => klok,
    stand: (n: Date) => getRondeStand(n),
    voerRondeUit: () => runCitrepEvaluationRound('achtergrond', klok),
    plan: () => ({ unref: () => {}, annuleer: () => {} }),
  };

  let gestartDag1 = 0;
  for (let i = 0; i < 10; i += 1) {
    klok = new Date(2026, 11, 28, 8, i * 10, 0);
    const uit = await achtergrondControle(omgeving);
    if (uit.rondeGestart) gestartDag1 += 1;
    else assert.match(uit.reden, /drie rondes/);
  }
  assert.equal(gestartDag1, 3);
  assert.equal(aantalRondesVandaag(klok), 3);
  assert.equal(scoreRijen(), 3);

  // Volgende ochtend 06:59: nog net niet
  klok = new Date(2026, 11, 29, 6, 59, 0);
  const teVroeg = await achtergrondControle(omgeving);
  assert.equal(teVroeg.rondeGestart, false);
  assert.match(teVroeg.reden, /buiten de toegestane tijd/);

  // Volgende ochtend 07:00: nieuwe dagteller, ronde 4 mag weer
  klok = new Date(2026, 11, 29, 7, 0, 0);
  const nieuweDag = await achtergrondControle(omgeving);
  assert.equal(nieuweDag.rondeGestart, true);
  assert.equal(aantalRondesVandaag(klok), 1);
  assert.equal(scoreRijen(), 4);
});

test('achtergrondControle weigert bij schakelaar uit zelfs als alles verder groen is en geeft geen aanroep door', async () => {
  schoon();
  const nu = new Date(2026, 11, 28, 12, 0, 0);
  saveSettings({ citrepBackground: false });
  let aangeroepen = 0;

  const uit = await achtergrondControle({
    nu: () => nu,
    stand: (n) => getRondeStand(n),
    voerRondeUit: async () => {
      aangeroepen += 1;
    },
    plan: () => ({ unref: () => {}, annuleer: () => {} }),
  });

  assert.equal(uit.rondeGestart, false);
  assert.match(uit.reden, /schakelaar.*uit/);
  assert.equal(uit.volgendeMs, 60_000);
  assert.equal(aangeroepen, 0);
});
