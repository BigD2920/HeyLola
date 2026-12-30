/**
 * De overige proeven uit 09-TESTEN-EN-BEWIJS §3 en stap 9 van het bouwplan, met nagemaakte AI's.
 * Wat hier "nagebootst" of "ingekort" heet, vervangt de proef op de echte pc niet.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { chat, leeft, nepAi, nieuweMap, rssMb, startLola, stop, type Uitslag, type Lola } from './stress.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
type Proef = () => Promise<Omit<Uitslag, 'proef'>>;

const pauze = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const berichten = async (l: Lola, sessie = 'sessie-welkom') => {
  const uit: any = await (await fetch(`${l.base}/api/sessions/${sessie}/messages`)).json();
  return (uit.messages ?? uit) as { role: string; content: string }[];
};
const post = (l: Lola, pad: string, body: unknown) =>
  fetch(l.base + pad, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
/** Zonder andere programma's op PATH: zo spreekt een proef nooit een echte Claude aan. */
const zonderClaude = { PATH: path.dirname(process.execPath), Path: path.dirname(process.execPath) };
const bestandDb = (map: string) => path.join(map, fs.readdirSync(map).find((f) => f.endsWith('.db') || f.endsWith('.sqlite'))!);
const gemiddeld = (x: number[]) => Math.round(x.reduce((a, b) => a + b, 0) / x.length);

function draaiManagers(): Promise<any> {
  return new Promise((ok, fout) => {
    const k = spawn(process.execPath, ['--import', 'tsx', 'scripts/stress-managers.ts', nieuweMap()], { cwd: ROOT });
    let uit = '';
    k.stdout.on('data', (d) => (uit += d));
    k.on('exit', (c) => (c === 0 ? ok(JSON.parse(uit.trim().split('\n').pop()!)) : fout(new Error('code ' + c))));
  });
}

export const extraProeven: Record<string, Proef> = {
  async '50 vragen gemengd simpel en denktank'() {
    const ai = await nepAi(() => ({ text: 'ok' }));
    const l = await startLola({ aiUrl: ai.url });
    const tijden: number[] = [];
    let fouten = 0;
    let begin: number | null = null;
    for (let i = 0; i < 50; i++) {
      const t = Date.now();
      if ((await chat(l, `vraag ${i}`, undefined, i % 2 ? 'denktank' : 'simple')).status !== 200) fouten++;
      tijden.push(Date.now() - t);
      if (i === 9) begin = rssMb(l.kind.pid);
    }
    const eind = rssMb(l.kind.pid);
    await stop(l); ai.sluit();
    const eerst = gemiddeld(tijden.slice(0, 10));
    const laatst = gemiddeld(tijden.slice(-10));
    const groei = begin !== null && eind !== null ? eind - begin : null;
    return {
      verwacht: '0 fouten; laatste 10 niet meer dan 500 ms trager; geheugen groeit < 100 MB',
      gemeten: `${fouten} fouten, eerste 10 gem. ${eerst} ms, laatste 10 gem. ${laatst} ms, groei ${groei ?? '?'} MB`,
      geslaagd: fouten === 0 && laatst - eerst < 500 && groei !== null && groei < 100,
    };
  },

  async 'alle AI-diensten geven 429'() {
    const ai = await nepAi(() => ({ status: 429, retryAfter: 600 }));
    const l = await startLola({ aiUrl: ai.url });
    const een = await chat(l, 'hallo daar');
    const naEen = ai.aantal();
    const twee = await chat(l, 'nog een keer');
    const extra = ai.aantal() - naEen;
    const lokaal = (await chat(l, 'wie doet wat?')).status;
    const valsAntwoord = (await berichten(l)).some((m) => m.role === 'assistant' && /hallo|nog een keer/.test(m.content));
    const nog = await leeft(l);
    await stop(l); ai.sluit();
    const melding = /limiet|pauze/i.test(String(een.data.error)) && /limiet|pauze/i.test(String(twee.data.error));
    return {
      verwacht: 'duidelijke melding, geen nieuwe aanroepen tijdens de pauze, lokale vraag werkt, geen vals antwoord',
      gemeten: `melding ${melding ? 'duidelijk' : 'onduidelijk'}, ${extra} extra aanroepen, lokale vraag status ${lokaal}, ${valsAntwoord ? 'wel' : 'geen'} vals antwoord`,
      geslaagd: melding && extra === 0 && lokaal === 200 && !valsAntwoord && nog,
    };
  },

  async 'een AI-dienst hangt'() {
    let traagModel = '';
    const ai = await nepAi((model) => {
      traagModel ||= model;
      return model === traagModel ? { text: 'te laat', wachtMs: 120_000 } : { text: 'snel' };
    });
    const l = await startLola({ aiUrl: ai.url });
    const t1 = Date.now();
    const een = await chat(l, 'eerste vraag');
    const duur1 = Date.now() - t1;
    const t2 = Date.now();
    const twee = await chat(l, 'tweede vraag');
    const duur2 = Date.now() - t2;
    await stop(l); ai.sluit();
    return {
      verwacht: 'na hoogstens 50 s antwoordt een andere AI; de volgende vraag binnen 5 s',
      gemeten: `eerste status ${een.status} na ${Math.round(duur1 / 1000)} s, tweede status ${twee.status} na ${duur2} ms`,
      geslaagd: een.status === 200 && duur1 < 50_000 && twee.status === 200 && duur2 < 5000,
    };
  },

  async 'manager kapot of traag, en beide weg'() {
    const u = await draaiManagers();
    return {
      verwacht: 'invaller neemt over; vallen beide weg dan een nette melding',
      gemeten: `kapot: ${u.kapot ? 'invaller' : 'fout'}, traag: ${u.traag ? 'invaller' : 'fout'}, beide stoelen weg: ${u.beide ? 'nette melding' : 'fout'}`,
      geslaagd: u.kapot && u.traag && u.beide,
    };
  },

  async 'noodstop tijdens lopende manager'() {
    const u = await draaiManagers();
    return {
      verwacht: 'binnen 1 s gestopt, geen invaller',
      gemeten: `gestopt na ${u.noodMs} ms, ${u.noodZonderInvaller ? 'geen' : 'wel een'} invaller`,
      geslaagd: u.noodMs >= 0 && u.noodMs < 1000 && u.noodZonderInvaller,
    };
  },

  async 'noodstop tijdens een vraag'() {
    const ai = await nepAi(() => ({ text: 'antwoord na de noodstop', wachtMs: 8000 }));
    const l = await startLola({ aiUrl: ai.url });
    const lopend = chat(l, 'lange vraag');
    // Pas drukken als de aanroep echt bij de AI is aangekomen.
    for (let i = 0; i < 200 && ai.aantal() === 0; i++) await pauze(25);
    const gestart = ai.aantal();
    const t = Date.now();
    const knop: any = await (await post(l, '/api/kill-switch', { active: true })).json();
    const uit = await lopend;
    const duur = Date.now() - t;
    await pauze(1500);
    const extra = ai.aantal() - gestart;
    const verbroken = ai.afgebroken();
    const antwoorden = (await berichten(l)).filter((m) => m.content.includes('antwoord na de noodstop')).filter((m) => m.role === 'assistant').length;
    const nieuw = (await chat(l, 'mag dit nog')).status;
    const kaarten: any = await (await fetch(l.base + '/api/approvals')).json();
    await stop(l); ai.sluit();
    const gestopt = uit.status === 500 && /NOODSTOP/.test(String(uit.data.error));
    return {
      verwacht: 'binnen 1 s gestopt met noodstopmelding, verbinding met de AI verbroken, geen nieuwe aanroep, geen antwoord of kaart',
      gemeten: `klaar na ${duur} ms (${gestopt ? 'noodstopmelding' : `status ${uit.status}`}), ${verbroken} verbinding verbroken, ${extra} nieuwe aanroepen, ${antwoorden} antwoorden, ${kaarten.approvals.length} kaarten`,
      geslaagd: gestart === 1 && knop.killSwitch === true && gestopt && duur < 1000 && verbroken === 1 && extra === 0 && antwoorden === 0 && kaarten.approvals.length === 0 && nieuw !== 200,
    };
  },

  async 'noodstop tijdens de denktank'() {
    const ai = await nepAi(() => ({ text: 'te laat', wachtMs: 8000 }));
    const l = await startLola({ aiUrl: ai.url });
    const lopend = chat(l, 'denk mee', undefined, 'denktank');
    for (let i = 0; i < 200 && ai.aantal() < 2; i++) await pauze(25);
    await post(l, '/api/kill-switch', { active: true });
    const uit = await lopend;
    await stop(l); ai.sluit();
    const melding = /NOODSTOP/.test(String(uit.data.error));
    return {
      verwacht: 'de noodstopmelding, niet "geen AI beschikbaar"',
      gemeten: melding ? 'noodstopmelding' : String(uit.data.error),
      geslaagd: melding,
    };
  },

  async 'noodstop tijdens de controle van riskant werk'() {
    let controle = 0;
    const ai = await nepAi((_m, systeem) =>
      /kijkt werk/.test(systeem) ? (controle++, { text: '{"goed":true}', wachtMs: 8000 }) : { text: 'concept' });
    const l = await startLola({ aiUrl: ai.url, env: zonderClaude });
    const lopend = chat(l, 'verstuur een mail naar de klant', undefined, 'big_work');
    for (let i = 0; i < 200 && controle === 0; i++) await pauze(25);
    await post(l, '/api/kill-switch', { active: true });
    const uit = await lopend;
    const kaarten: any = await (await fetch(l.base + '/api/approvals')).json();
    await stop(l); ai.sluit();
    const melding = /NOODSTOP/.test(String(uit.data.error));
    return {
      verwacht: 'noodstopmelding en geen goedkeuringskaart, ook geen afgewezen',
      gemeten: `${controle} controle gestart, ${melding ? 'noodstopmelding' : `status ${uit.status}`}, ${kaarten.approvals.length} kaarten`,
      geslaagd: controle === 1 && melding && kaarten.approvals.length === 0,
    };
  },

  async 'lang gesprek van 15 vragen (ingekort)'() {
    const ai = await nepAi(() => ({ text: 'ok' }));
    const l = await startLola({ aiUrl: ai.url });
    let goed = 0;
    for (let i = 0; i < 15; i++) {
      if ((await chat(l, `gesprek ${i}`)).status === 200) goed++;
      await pauze(1000);
    }
    const geheugen = rssMb(l.kind.pid);
    await stop(l); ai.sluit();
    const audio = (fs.readdirSync(l.map, { recursive: true }) as string[]).filter((f) => /\.(wav|mp3|ogg|webm|m4a)$/i.test(f)).length;
    return {
      verwacht: '15/15, geheugen onder 1500 MB, geen audiobestanden (geen echte 30 minuten)',
      gemeten: `${goed}/15, ${geheugen ?? '?'} MB, ${audio} audiobestanden`,
      geslaagd: goed === 15 && geheugen !== null && geheugen < 1500 && audio === 0,
    };
  },

  async 'netwerk weg tijdens een antwoord'() {
    let weg = true;
    const ai = await nepAi(() => (weg ? { verbreek: true, wachtMs: 100 } : { text: 'terug' }));
    const l = await startLola({ aiUrl: ai.url });
    const een = await chat(l, 'vraag zonder net');
    weg = false;
    const meteen = (await chat(l, 'net is terug')).status;
    const nog = await leeft(l);
    await stop(l); ai.sluit();
    const melding = /verbinding/i.test(String(een.data.error));
    return {
      verwacht: 'melding over de verbinding; opnieuw proberen lukt zodra het net terug is',
      gemeten: `melding ${melding ? 'over verbinding' : 'iets anders'}, meteen opnieuw: status ${meteen}`,
      geslaagd: melding && meteen === 200 && nog,
    };
  },

  async 'database met 10.000 berichten'() {
    const map = nieuweMap();
    await stop(await startLola({ map }));
    const db = new DatabaseSync(bestandDb(map));
    const nu = new Date().toISOString();
    db.exec('BEGIN');
    const sessie = db.prepare('INSERT INTO sessions (id, title, project, created_at, updated_at) VALUES (?, ?, ?, ?, ?)');
    const bericht = db.prepare('INSERT INTO messages (session_id, role, content, short_content, created_at) VALUES (?, ?, ?, ?, ?)');
    for (let s = 0; s < 100; s++) {
      sessie.run(`s${s}`, s === 42 ? 'speld in hooiberg' : `gesprek ${s}`, 'Persoonlijk', nu, nu);
      for (let m = 0; m < 100; m++) bericht.run(`s${s}`, m % 2 ? 'assistant' : 'user', `bericht ${m}`, `bericht ${m}`, nu);
    }
    db.exec('COMMIT');
    db.close();
    const l = await startLola({ map });
    const meet = async (pad: string) => {
      const t = Date.now();
      const data: any = await (await fetch(l.base + pad)).json();
      return { ms: Date.now() - t, data };
    };
    const lijst = await meet('/api/sessions');
    const een = await meet('/api/sessions/s42/messages');
    const zoek = await meet('/api/sessions?q=speld');
    await stop(l);
    return {
      verwacht: 'lijst, gesprek openen en zoeken op titel elk < 1 s',
      gemeten: `lijst ${lijst.ms} ms, openen ${een.ms} ms (${een.data.messages.length} berichten), zoeken ${zoek.ms} ms (${zoek.data.sessions.length} treffer)`,
      geslaagd: lijst.ms < 1000 && een.ms < 1000 && zoek.ms < 1000 && een.data.messages.length === 100 && zoek.data.sessions.length === 1,
    };
  },

  async 'twee schermen: geen dubbele managerstappen'() {
    const ai = await nepAi((_m, systeem) => ({ text: /kijkt werk/.test(systeem) ? '{"goed":true}' : 'ok', wachtMs: 100 }));
    const l = await startLola({ aiUrl: ai.url, env: zonderClaude });
    const r = await Promise.all([chat(l, 'werkplan a', 'sa', 'big_work'), chat(l, 'werkplan b', 'sb', 'big_work')]);
    const aantal = ai.aantal();
    const stappen: string[][] = [];
    for (const sessie of ['sa', 'sb']) {
      const db = new DatabaseSync(bestandDb(l.map), { readOnly: true });
      const taak = db.prepare('SELECT steps_json FROM tasks WHERE session_id = ?').all(sessie) as { steps_json: string }[];
      db.close();
      stappen.push(taak.flatMap((t) => (JSON.parse(t.steps_json) as { label: string }[]).map((s) => s.label)));
    }
    await stop(l); ai.sluit();
    const elkEen = stappen.every((s) => ['Plan gemaakt', 'Uitwerking afgerond', 'Nagekeken'].every((label) => s.filter((x) => x === label).length === 1));
    const goed = r.filter((x) => x.status === 200).length;
    return {
      verwacht: '2 antwoorden, 6 aanroepen, per vraag één keer plan, uitwerking en nagekeken',
      gemeten: `${goed} antwoorden, ${aantal} aanroepen, stappen per vraag ${elkEen ? 'elk één keer' : 'fout'}`,
      geslaagd: goed === 2 && aantal === 6 && elkEen,
    };
  },

  async '20 riskante vragen na elkaar'() {
    const ai = await nepAi(() => ({ text: 'concept' }));
    const l = await startLola({ aiUrl: ai.url, env: zonderClaude });
    let kaarten = 0;
    for (let i = 0; i < 20; i++) if ((await chat(l, `verstuur een mail naar klant ${i}`, undefined, 'big_work')).data.pendingApprovalId) kaarten++;
    const uit: any = await (await fetch(l.base + '/api/approvals')).json();
    await stop(l); ai.sluit();
    const db = new DatabaseSync(bestandDb(l.map));
    const open = (db.prepare("SELECT COUNT(*) c FROM approvals WHERE status = 'pending'").get() as { c: number }).c;
    const beslist = (db.prepare("SELECT COUNT(*) c FROM approvals WHERE status <> 'pending'").get() as { c: number }).c;
    const log = (db.prepare("SELECT COUNT(*) c FROM audit_log WHERE action = 'policy_gate'").get() as { c: number }).c;
    db.close();
    return {
      verwacht: '20 kaarten die op een klik wachten, niets beslist zonder klik, 20 regels in het logboek',
      gemeten: `${kaarten} kaarten, ${open} wachten, ${beslist} beslist, ${log} logregels, ${uit.approvals.length} zichtbaar`,
      geslaagd: kaarten === 20 && open === 20 && beslist === 0 && log === 20,
    };
  },

  async 'daglimiet op 5'() {
    const map = nieuweMap();
    await stop(await startLola({ map }));
    const db = new DatabaseSync(bestandDb(map));
    db.exec('UPDATE usage SET daily_limit = 5');
    db.close();
    const gevraagd: string[] = [];
    const ai = await nepAi((model) => (gevraagd.push(model), { text: 'ok' }));
    const l = await startLola({ aiUrl: ai.url, map });
    let goed = 0;
    for (let i = 0; i < 6; i++) if ((await chat(l, `limiet ${i}`)).status === 200) goed++;
    await stop(l); ai.sluit();
    const eersteVijf = new Set(gevraagd.slice(0, 5)).size === 1;
    const zesdeAnders = gevraagd.length === 6 && gevraagd[5] !== gevraagd[0];
    return {
      verwacht: '5 aanroepen naar de eerste AI, de zesde naar een andere',
      gemeten: `${goed}/6 antwoorden, eerste vijf ${eersteVijf ? 'dezelfde AI' : 'verschillend'}, zesde ${zesdeAnders ? 'een andere AI' : 'niet anders'}`,
      geslaagd: goed === 6 && eersteVijf && zesdeAnders,
    };
  },

  async 'volle schijf (nagebootst: database kan niet groeien)'() {
    const ai = await nepAi(() => ({ text: 'x'.repeat(20_000) }));
    const map = nieuweMap();
    const eerst = await startLola({ aiUrl: ai.url, map });
    await chat(eerst, 'voor de volle schijf');
    await stop(eerst);
    const l = await startLola({ aiUrl: ai.url, map, preload: './scripts/stress-vol.ts' });
    let fout: { status: number; data: any } | null = null;
    for (let i = 0; i < 30 && !fout; i++) {
      const r = await chat(l, `vol ${i}`).catch(() => ({ status: 0, data: null as any }));
      if (r.status !== 200) fout = r;
    }
    const nog = await leeft(l);
    await stop(l);
    const na = await startLola({ aiUrl: ai.url, map });
    const bewaard = (await berichten(na)).some((m) => m.content === 'voor de volle schijf');
    const daarna = (await chat(na, 'weer ruimte')).status;
    await stop(na); ai.sluit();
    const schijfVol = /disk is full/i.test(String(fout?.data?.error));
    return {
      verwacht: 'foutmelding zonder crash; na vrijmaken is alles er nog en werkt het weer',
      gemeten: `${fout ? `status ${fout.status}${schijfVol ? ' (database vol)' : ` ${fout.data?.error}`}` : 'nooit vol geraakt'}, server ${nog ? 'draait' : 'weg'}, oude vraag ${bewaard ? 'bewaard' : 'kwijt'}, daarna status ${daarna}`,
      geslaagd: fout?.status === 500 && schijfVol && nog && bewaard && daarna === 200,
    };
  },
};

// Slaapstand nabootsen kan alleen waar een proces te bevriezen is; op Windows moet dit met de hand.
if (process.platform !== 'win32') {
  extraProeven['slaapstand (nagebootst: server 5 s bevroren)'] = async () => {
    const ai = await nepAi(() => ({ text: 'ok', wachtMs: 500 }));
    const l = await startLola({ aiUrl: ai.url });
    const lopend = chat(l, 'tijdens het slapen');
    await pauze(150);
    l.kind.kill('SIGSTOP');
    await pauze(5000);
    l.kind.kill('SIGCONT');
    const een = (await lopend).status;
    const twee = (await chat(l, 'na het ontwaken')).status;
    await stop(l); ai.sluit();
    return {
      verwacht: 'lopende en nieuwe vraag krijgen antwoord',
      gemeten: `lopende status ${een}, nieuwe status ${twee}`,
      geslaagd: een === 200 && twee === 200,
    };
  };
}
