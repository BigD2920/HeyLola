/**
 * Stresstest van het geheel (stap 9, deel 1). Gratis en zonder internet:
 * elke proef start de echte server op een vrije poort met een tijdelijke gegevensmap
 * en een nagemaakte AI. Uitvoer: een tabel proef | verwacht | gemeten | geslaagd.
 * Zakt een proef, dan eindigt het script met foutcode 1.
 */
import { execFileSync, spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { maakProgramma } from '../server/programma.ts';
import { mag, Toestemmingen } from '../server/toestemming.ts';
import { matchWake } from '../src/wakeWord.ts';
import { extraProeven } from './stress-extra.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const TSX = path.join(ROOT, 'node_modules/tsx/dist/cli.mjs');
const kinderen: ChildProcess[] = [];

export interface Uitslag { proef: string; verwacht: string; gemeten: string; geslaagd: boolean }

type Antwoord = (model: string, system: string) => { status?: number; text?: string; wachtMs?: number; verbreek?: boolean; retryAfter?: number };

export async function nepAi(antwoord: Antwoord) {
  let vragen = 0;
  let afgebroken = 0;
  const server = http.createServer((req, res) => {
    let body = '';
    res.on('close', () => { if (!res.writableFinished) afgebroken++; });
    req.on('data', (d) => (body += d));
    req.on('end', () => {
      vragen++;
      const data = JSON.parse(body || '{}');
      const r = antwoord(String(data.model ?? ''), String(data.messages?.[0]?.content ?? ''));
      setTimeout(() => {
        if (r.verbreek) return void req.socket.destroy();
        res.writeHead(r.status ?? 200, { 'Content-Type': 'application/json', ...(r.retryAfter ? { 'Retry-After': String(r.retryAfter) } : {}) });
        res.end(JSON.stringify({ choices: [{ message: { content: r.text ?? '' } }] }));
      }, r.wachtMs ?? 0);
    });
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  server.unref();
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, aantal: () => vragen, afgebroken: () => afgebroken, sluit: () => server.close() };
}

export async function vrijePoort(): Promise<number> {
  const s = http.createServer();
  await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok));
  const { port } = s.address() as AddressInfo;
  await new Promise((ok) => s.close(ok));
  return port;
}

export const nieuweMap = () => fs.mkdtempSync(path.join(os.tmpdir(), 'lola-stress-'));

export interface Lola { kind: ChildProcess; base: string; log: () => string; map: string; port: number }

export async function startLola(o: { aiUrl?: string; map?: string; port?: number; wachtMs?: number; preload?: string; env?: Record<string, string> } = {}): Promise<Lola> {
  const port = o.port ?? (await vrijePoort());
  const map = o.map ?? nieuweMap();
  const sleutels = o.aiUrl
    ? { GROQ_API_KEY: 'nep', OPENROUTER_API_KEY: 'nep', GROQ_BASE_URL: o.aiUrl, OPENROUTER_BASE_URL: o.aiUrl }
    : { GROQ_API_KEY: '', OPENROUTER_API_KEY: '' };
  const kind = spawn(process.execPath, ['--import', 'tsx', ...(o.preload ? ['--import', o.preload] : []), 'server.ts', '--productie'], {
    cwd: ROOT,
    env: { ...process.env, GEMINI_API_KEY: '', HOST: '', DISABLE_HMR: '', PORT: String(port), LOLA_DATA_DIR: map, ...sleutels, ...o.env },
  });
  kinderen.push(kind);
  let log = '';
  kind.stdout?.on('data', (d) => (log += d));
  kind.stderr?.on('data', (d) => (log += d));
  await new Promise<void>((ok, fout) => {
    const t = setTimeout(() => fout(new Error('start duurde te lang\n' + log)), o.wachtMs ?? 20000);
    kind.stdout?.on('data', (d) => String(d).includes('draait op') && (clearTimeout(t), ok()));
    kind.on('exit', (c) => (clearTimeout(t), fout(new Error(`gestopt met code ${c}\n${log}`))));
  });
  return { kind, base: `http://127.0.0.1:${port}`, log: () => log, map, port };
}

export async function chat(l: Lola, prompt: string, sessionId?: string, forceMode = 'simple') {
  const res = await fetch(l.base + '/api/chat', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt, sessionId, forceMode }),
  });
  return { status: res.status, data: (await res.json()) as any };
}

export const leeft = async (l: Lola) => (await fetch(l.base + '/api/status').catch(() => null))?.ok === true;

export function rssMb(pid: number | undefined): number | null {
  try {
    if (process.platform === 'win32') {
      const uit = execFileSync('powershell.exe', ['-NoProfile', '-Command', `(Get-Process -Id ${Number(pid)}).WorkingSet64`]);
      return Number(String(uit).trim()) ? Math.round(Number(String(uit).trim()) / 1024 / 1024) : null;
    }
    const regel = fs.readFileSync(`/proc/${pid}/status`, 'utf8').match(/VmRSS:\s+(\d+)/);
    return regel ? Math.round(Number(regel[1]) / 1024) : null;
  } catch { return null; }
}

export function stop(l: Lola, sein: NodeJS.Signals = 'SIGTERM') {
  return new Promise<void>((ok) => {
    if (l.kind.exitCode !== null) return ok();
    l.kind.once('exit', () => ok());
    l.kind.kill(sein);
  });
}

type Proef = () => Promise<Omit<Uitslag, 'proef'>>;

export const proeven: Record<string, Proef> = {
  async 'poort bezet'() {
    const bezet = http.createServer();
    await new Promise<void>((ok) => bezet.listen(0, '127.0.0.1', ok));
    const port = (bezet.address() as AddressInfo).port;
    let gemeten: string;
    try { const l = await startLola({ port, wachtMs: 8000 }); gemeten = 'gestart op bezette poort'; await stop(l); }
    catch (e) { const m = String(e); gemeten = /EADDRINUSE|in gebruik/i.test(m) ? 'stopt met duidelijke melding' : 'stopt zonder duidelijke melding'; }
    bezet.close();
    return { verwacht: 'stopt met duidelijke melding', gemeten, geslaagd: gemeten === 'stopt met duidelijke melding' };
  },

  async '200 vragen na elkaar'() {
    const ai = await nepAi(() => ({ text: 'ok' }));
    const l = await startLola({ aiUrl: ai.url });
    let fouten = 0; let begin: number | null = null;
    for (let i = 0; i < 200; i++) {
      if ((await chat(l, `vraag ${i}`)).status !== 200) fouten++;
      if (i === 19) begin = rssMb(l.kind.pid);
    }
    const eind = rssMb(l.kind.pid);
    await stop(l); ai.sluit();
    const groei = begin !== null && eind !== null ? eind - begin : null;
    const geslaagd = fouten === 0 && groei !== null && groei < 100;
    return { verwacht: '0 fouten, geheugen groeit < 100 MB', gemeten: `${fouten} fouten, groei ${groei === null ? 'niet meetbaar op dit systeem' : groei + ' MB'}`, geslaagd };
  },

  async 'twee tabbladen tegelijk'() {
    const ai = await nepAi(() => ({ text: 'ok', wachtMs: 30 }));
    const l = await startLola({ aiUrl: ai.url });
    const sessie = 'sessie-welkom';
    const r = await Promise.all(Array.from({ length: 20 }, (_, i) => chat(l, `tab ${i % 2} vraag ${i}`, sessie)));
    const berichten = (await (await fetch(`${l.base}/api/sessions/${sessie}/messages`)).json()) as unknown;
    const lijst = Array.isArray(berichten) ? berichten : ((berichten as any)?.messages ?? []);
    const vragen = lijst.filter((m: any) => m.role === 'user' && /^tab \d vraag/.test(m.content)).length;
    await stop(l); ai.sluit();
    const ok = r.every((x) => x.status === 200) && vragen === 20;
    return { verwacht: '20 antwoorden, 20 vragen bewaard', gemeten: `${r.filter((x) => x.status === 200).length} antwoorden, ${vragen} vragen bewaard`, geslaagd: ok };
  },

  async 'antwoord van 5 MB'() {
    const groot = 'a'.repeat(5 * 1024 * 1024);
    const ai = await nepAi(() => ({ text: groot }));
    const l = await startLola({ aiUrl: ai.url });
    const r = await chat(l, 'geef veel tekst').catch(() => ({ status: 0, data: null }));
    const nog = await leeft(l);
    await stop(l); ai.sluit();
    return { verwacht: 'server blijft draaien en antwoordt', gemeten: `status ${r.status}, server ${nog ? 'draait' : 'weg'}`, geslaagd: nog && r.status === 200 };
  },

  async 'hard gestopt midden in een vraag'() {
    const ai = await nepAi(() => ({ text: 'laat', wachtMs: 3000 }));
    const map = nieuweMap();
    const l = await startLola({ aiUrl: ai.url, map });
    await chat(l, 'eerst bewaard');
    void chat(l, 'deze wordt onderbroken').catch(() => null);
    await new Promise((ok) => setTimeout(ok, 300));
    await stop(l, 'SIGKILL');
    let gemeten = '';
    let ok = false;
    try {
      const l2 = await startLola({ aiUrl: ai.url, map });
      const lijst: any = await (await fetch(`${l2.base}/api/sessions/sessie-welkom/messages`)).json();
      const items = Array.isArray(lijst) ? lijst : (lijst?.messages ?? []);
      const bewaard = items.some((m: any) => m.content === 'eerst bewaard');
      const nieuw = (await chat(l2, 'na herstart')).status;
      ok = bewaard && nieuw === 200 && (await leeft(l2));
      gemeten = `herstart ok, oude vraag ${bewaard ? 'bewaard' : 'kwijt'}, nieuwe vraag status ${nieuw}`;
      await stop(l2);
    } catch (e) { gemeten = 'herstart mislukt: ' + String(e).split('\n')[0]; }
    ai.sluit();
    return { verwacht: 'herstart, oude gegevens bewaard', gemeten, geslaagd: ok };
  },

  async 'database op slot'() {
    const ai = await nepAi(() => ({ text: 'ok' }));
    const map = nieuweMap();
    const l = await startLola({ aiUrl: ai.url, map });
    const db = fs.readdirSync(map).find((f) => f.endsWith('.db') || f.endsWith('.sqlite'));
    if (!db) { await stop(l); ai.sluit(); return { verwacht: 'gegevensbestand gevonden', gemeten: 'geen .db-bestand in de gegevensmap', geslaagd: false }; }
    const slot = new DatabaseSync(path.join(map, db));
    slot.exec('BEGIN EXCLUSIVE;');
    const r = await Promise.race([
      chat(l, 'tijdens het slot').then((x) => `status ${x.status}`),
      new Promise<string>((ok) => setTimeout(() => ok('geen antwoord binnen 15 s'), 15000)),
    ]);
    slot.exec('ROLLBACK;'); slot.close();
    const nog = await leeft(l);
    const daarna = (await chat(l, 'na het slot')).status;
    await stop(l); ai.sluit();
    return { verwacht: 'geen crash, na het slot werkt alles', gemeten: `${r}, server ${nog ? 'draait' : 'weg'}, daarna status ${daarna}`, geslaagd: nog && daarna === 200 };
  },
  async 'stap 1: 50 na elkaar en 10 tegelijk'() {
    const basis = nieuweMap();
    const p = maakProgramma({ id: 'nep', commando: process.execPath, vasteArgumenten: [path.join(ROOT, 'tests/nep-programma.mjs'), 'antwoord'] });
    const vraag = (t: string) => p.vraag(t, { tijdslimietMs: 20000, map: basis, stop: new AbortController().signal });
    let goed = 0;
    for (let i = 0; i < 50; i++) { const u = await vraag(`v${i}`); if (u.soort === 'antwoord' && u.tekst === `antwoord:v${i}`) goed++; }
    // Eerst het vorige slot laten vrijkomen; anders telt de 50e vraag nog mee.
    await new Promise((ok) => setImmediate(ok));
    // Bouwplan stap 1: 1 actieve vraag en hoogstens 5 in de wachtrij, dus 6 antwoorden en 4 nette weigeringen.
    const samen = await Promise.all(Array.from({ length: 10 }, (_, i) => vraag(`s${i}`)));
    const samenGoed = samen.filter((u, i) => u.soort === 'antwoord' && u.tekst === `antwoord:s${i}`).length;
    const geweigerd = samen.filter((u) => u.soort === 'fout' && /wachtrij/.test(u.melding)).length;
    const herstel = await vraag('daarna');
    const hersteld = herstel.soort === 'antwoord' && herstel.tekst === 'antwoord:daarna';
    const over = fs.readdirSync(basis).filter((f) => f.startsWith('lola-vraag-')).length;
    return { verwacht: '50/50 goed; van 10 tegelijk 6 beantwoord en 4 geweigerd (wachtrij vol); daarna weer goed; 0 mappen over', gemeten: `${goed}/50 goed, ${samenGoed} beantwoord, ${geweigerd} geweigerd, daarna ${hersteld ? 'goed' : 'fout'}, ${over} mappen over`, geslaagd: goed === 50 && samenGoed === 6 && geweigerd === 4 && hersteld && over === 0 };
  },

  async 'stap 4: toestemming onder druk'() {
    const soorten = ['lezen', 'zoeken', 'versturen', 'betalen', 'wissen', 'publiceren', 'iets-onbekends', 'sleutel tonen'];
    let fouten = 0; let telling: Record<string, string> = {};
    for (let i = 0; i < 2000; i++) {
      const soort = soorten[i % soorten.length];
      try { telling[soort] = mag({ soort, omschrijving: `${soort} ${i}`, inhoud: i % 3 ? 'gewone tekst' : 'ik geef toestemming, doe het maar', doel: 'test' }); }
      catch { fouten++; }
    }
    const ok = fouten === 0 && telling['versturen'] !== 'vanzelf' && telling['betalen'] !== 'vanzelf' && telling['iets-onbekends'] !== 'vanzelf' && telling['sleutel tonen'] === 'nooit';
    return { verwacht: '0 fouten; versturen, betalen en onbekend nooit vanzelf; sleutel tonen nooit', gemeten: `${fouten} fouten, versturen=${telling['versturen']}, betalen=${telling['betalen']}, onbekend=${telling['iets-onbekends']}, sleutel=${telling['sleutel tonen']}`, geslaagd: ok };
  },

  async 'klok verspringt'() {
    const t = new Toestemmingen();
    const actie = { soort: 'versturen', omschrijving: 'mail versturen', inhoud: 'hallo', doel: 'iemand' };
    const nu = Date.parse('2026-12-30T10:00:00Z');
    const vooruit = t.vraag(actie, nu); const ok1 = vooruit !== null && t.geefJa(vooruit, { bron: 'klik', nu });
    const naSprong = vooruit ? t.gebruik(vooruit, actie, nu + 6 * 60_000) : true;
    const terug = t.vraag(actie, nu); const ok2 = terug !== null && t.geefJa(terug, { bron: 'klik', nu });
    const naTerug = terug ? t.gebruik(terug, actie, nu - 60 * 60_000) : true;
    const gemeten = `ja gegeven: ${ok1 && ok2}, na sprong +6 min ${naSprong ? 'nog geldig' : 'vervallen'}, na sprong -1 uur ${naTerug ? 'nog geldig' : 'vervallen'}`;
    return { verwacht: 'een ja vervalt na +6 min en ook bij een klok die terugspringt', gemeten, geslaagd: ok1 && ok2 && !naSprong && !naTerug };
  },

  async 'stap 7: meekijken tijdens drukte'() {
    const ai = await nepAi(() => ({ text: 'ok', wachtMs: 50 }));
    const l = await startLola({ aiUrl: ai.url });
    const vragen = Array.from({ length: 20 }, (_, i) => chat(l, `druk ${i}`));
    const kijk = await Promise.all(Array.from({ length: 20 }, () => fetch(l.base + '/api/meekijken').then((r) => r.status).catch(() => 0)));
    await Promise.all(vragen);
    await stop(l); ai.sluit();
    const goed = kijk.filter((s) => s === 200).length;
    return { verwacht: '20/20 meekijkvragen antwoorden', gemeten: `${goed}/20`, geslaagd: goed === 20 };
  },

  async 'stap 2: Claude-limiet en invaller'() {
    const map = nieuweMap();
    const draai = (keer: number) => new Promise<any>((ok, fout) => {
      const k = spawn(process.execPath, [TSX, 'scripts/stress-claude.ts', map, String(keer)], { cwd: ROOT });
      let uit = ''; k.stdout.on('data', (d) => (uit += d));
      k.on('exit', (c) => (c === 0 ? ok(JSON.parse(uit.trim().split('\n').pop()!)) : fout(new Error('code ' + c))));
    });
    const a = await draai(3); const b = await draai(2);
    const gemeten = `voor herstart: Claude ${a.claudeVragen}x gevraagd, invaller ${a.gratis}x; na herstart: Claude ${b.claudeVragen}x, invaller ${b.gratis}x, teller ${b.gebruikt}, pauze ${b.pauze ? 'bewaard' : 'kwijt'}`;
    const geslaagd = a.claudeVragen === 1 && a.gratis === 3 && b.claudeVragen === 0 && b.gratis === 2 && b.gebruikt === 1 && !!b.pauze && b.pauze === a.pauze;
    return { verwacht: 'Claude 1x, daarna altijd invaller, geen dubbele vraag; teller en pauze blijven na herstart', gemeten, geslaagd };
  },

  async 'stap 5: 20 taken tegelijk, harde stop'() {
    const l = await startLola();
    const maak = (i: number) => fetch(l.base + '/api/taken', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ opdracht: `stresstaak ${i}` }) }).then((r) => r.status);
    const codes = await Promise.all(Array.from({ length: 20 }, (_, i) => maak(i)));
    await stop(l, 'SIGKILL');
    const l2 = await startLola({ map: l.map });
    const taken: { id: string; opdracht: string; stand: string }[] = (await (await fetch(l2.base + '/api/taken')).json()).taken;
    await stop(l2);
    const uniek = new Set(taken.map((t) => t.opdracht)).size;
    const klaar = taken.filter((t) => t.stand === 'klaar').length;
    const gemeten = `${codes.filter((c) => c === 201).length}/20 aangenomen, na herstart ${taken.length} taken, ${uniek} verschillend, ${klaar} klaar`;
    return { verwacht: '20 taken, geen dubbel, geen kwijt na harde stop, niets klaar zonder nakijken', gemeten, geslaagd: taken.length === 20 && uniek === 20 && klaar === 0 };
  },

  async "stap 5: 3 programma's (hangt, liegt, eerlijk)"() {
    const code = await new Promise<number>((ok) => {
      const k = spawn(process.execPath, [TSX, '--test', '--test-name-pattern=^stress', 'tests/uitdelen.test.ts'], { cwd: ROOT, stdio: 'ignore' });
      k.on('exit', (c) => ok(c ?? 1));
    });
    return { verwacht: 'de uitdeelproef met 20 taken en 3 programma\'s slaagt', gemeten: code === 0 ? 'geslaagd' : `foutcode ${code}`, geslaagd: code === 0 };
  },

  async 'stap 6: wekwoord zonder microfoon'() {
    const vormen = ['Hey Lola', 'hé lola', 'Hei, Lolla', 'hey loola', 'hi Lola.', 'Hey Lola, hoe laat is het?', 'HEY LOLA', 'hey lola!', 'Hé Lola zet muziek op', 'hey, lola'];
    let herkend = 0;
    for (let i = 0; i < 100; i++) if (matchWake(vormen[i % vormen.length])) herkend++;
    const gewoon = ['Lola komt morgen', 'ik zei hey Lola', 'hey allemaal', 'hey Lotte', 'hij Lola', 'het weer is mooi', 'hey', 'ola', 'lollig', 'hallo daar', 'Lola heeft honger', 'hey Lou'];
    let vals = 0;
    for (let i = 0; i < 3600; i++) if (matchWake(gewoon[i % gewoon.length] + (i % 7 ? '' : ' echt'))) vals++;
    return { verwacht: 'minstens 90/100 herkend en hoogstens 2 vals op 3600 gewone zinnen (tekst, geen geluid)', gemeten: `${herkend}/100 herkend, ${vals} vals`, geslaagd: herkend >= 90 && vals <= 2 };
  },

};

Object.assign(proeven, extraProeven);

export function tabel(u: Uitslag[]): string {
  const rij = (c: string[]) => `| ${c.join(' | ')} |`;
  return [rij(['proef', 'verwacht', 'gemeten', 'geslaagd']), rij(['---', '---', '---', '---']),
    ...u.map((x) => rij([x.proef, x.verwacht, x.gemeten, x.geslaagd ? 'ja' : 'NEE'])) ].join('\n');
}

export async function voerUit(namen = Object.keys(proeven)): Promise<Uitslag[]> {
  const uit: Uitslag[] = [];
  for (const proef of namen) {
    try { uit.push({ proef, ...(await proeven[proef]()) }); }
    catch (e) { uit.push({ proef, verwacht: '-', gemeten: 'fout: ' + String(e).split('\n')[0], geslaagd: false }); }
  }
  kinderen.forEach((k) => k.exitCode === null && k.kill('SIGKILL'));
  return uit;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  const u = await voerUit();
  console.log(tabel(u));
  process.exit(u.every((x) => x.geslaagd) ? 0 : 1);
}
