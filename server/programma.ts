import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { constants as FS_CONSTANTEN } from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export type Uitkomst =
  | { soort: 'antwoord'; tekst: string; duurMs: number }
  | { soort: 'limiet'; tot: string | null }
  | { soort: 'te-traag' | 'niet-geinstalleerd' | 'geen-login' | 'gestopt' }
  | { soort: 'fout'; melding: string };

export interface Programma {
  id: string;
  beschikbaar(): Promise<boolean>;
  vraag(tekst: string, o: { tijdslimietMs: number; map: string; stop: AbortSignal }): Promise<Uitkomst>;
}

export interface ProgrammaOpties {
  id: string;
  commando: string;
  vasteArgumenten: string[];
  extraOmgeving?: Record<string, string>;
  leesLimiet?: (uitvoer: string, nu: Date) => { tot: string | null } | null;
}

const MAX_UITVOER_BYTES = 1024 * 1024;
const MAX_FOUT_BYTES = 64 * 1024;
const MAX_WACHTRIJ = 5;

const VEILIGE_OMGEVING = new Set([
  'path', 'pathext', 'systemroot', 'comspec', 'windir', 'home', 'userprofile',
  'homedrive', 'homepath', 'temp', 'tmp', 'tmpdir', 'lang', 'lc_all', 'lc_ctype',
  'term', 'no_color', 'appdata', 'localappdata', 'programdata', 'shell',
  'xdg_config_home', 'xdg_cache_home', 'xdg_data_home',
]);
const GEHEIM_NAAM = /(?:key|token|secret|password|wachtwoord|sleutel|credential|auth)/i;

function maakOmgeving(extra?: Record<string, string>): Record<string, string> {
  const omgeving: Record<string, string> = {};
  for (const [naam, waarde] of Object.entries(process.env)) {
    if (typeof waarde !== 'string') continue;
    if (!VEILIGE_OMGEVING.has(naam.toLowerCase())) continue;
    if (GEHEIM_NAAM.test(naam)) continue;
    omgeving[naam] = waarde;
  }
  if (extra) {
    for (const [naam, waarde] of Object.entries(extra)) {
      if (typeof waarde === 'string') omgeving[naam] = waarde;
    }
  }
  return omgeving;
}

async function isBestand(pad: string): Promise<boolean> {
  try {
    return (await fsp.stat(pad)).isFile();
  } catch {
    return false;
  }
}

async function isUitvoerbaar(pad: string): Promise<boolean> {
  if (!(await isBestand(pad))) return false;
  if (/\.(?:js|mjs|cjs)$/i.test(pad)) return true;
  if (process.platform === 'win32') return true;
  try {
    await fsp.access(pad, FS_CONSTANTEN.X_OK);
    return true;
  } catch {
    return false;
  }
}

async function leesCmdShim(cmdPad: string): Promise<string | null> {
  let inhoud: string;
  try {
    inhoud = await fsp.readFile(cmdPad, 'utf8');
  } catch {
    return null;
  }
  const map = path.dirname(cmdPad);
  const kandidaten: string[] = [];
  const voegToe = (ruwPad: string) => {
    let s = ruwPad.trim();
    if (!s) return;
    s = s.replace(/%~dp0%?|%dp0%/gi, map + path.sep);
    const uit = path.isAbsolute(s) ? path.normalize(s) : path.resolve(map, s);
    if (!kandidaten.includes(uit)) kandidaten.push(uit);
  };

  const metDp0 = /(?:%~dp0%?|%dp0%)[\\/]?([^"\r\n]+?\.(?:exe|mjs|cjs|js))(?=["\s]|$)/gi;
  let m: RegExpExecArray | null;
  while ((m = metDp0.exec(inhoud))) {
    voegToe(path.join(map, m[1]));
  }

  const absoluut = /"([A-Za-z]:\\[^"\r\n]+?\.(?:exe|mjs|cjs|js))"/gi;
  while ((m = absoluut.exec(inhoud))) {
    voegToe(m[1]);
  }

  const bestaand: string[] = [];
  for (const kandidaat of kandidaten) {
    if (await isBestand(kandidaat)) bestaand.push(kandidaat);
  }
  const script = bestaand.find((p) => /\.(?:js|mjs|cjs)$/i.test(p));
  if (script) return script;
  return bestaand.find((p) => /\.exe$/i.test(p)) ?? null;
}

async function bijCmd(pad: string): Promise<string | null> {
  if (process.platform === 'win32' && /\.(?:cmd|bat)$/i.test(pad)) {
    return leesCmdShim(pad);
  }
  return pad;
}

export async function vindUitvoerbaar(naam: string): Promise<string | null> {
  if (!naam || naam.trim() === '') return null;
  const heeftScheiding = path.isAbsolute(naam) || naam.includes('/') || naam.includes('\\');

  if (heeftScheiding) {
    if (await isUitvoerbaar(naam)) return bijCmd(naam);
    if (process.platform === 'win32' && !path.extname(naam)) {
      for (const ext of ['.exe', '.cmd', '.bat', '.js', '.mjs', '.cjs']) {
        const kandidaat = naam + ext;
        if (await isUitvoerbaar(kandidaat)) return bijCmd(kandidaat);
      }
    }
    return null;
  }

  const paden = (process.env.PATH ?? process.env.Path ?? '').split(path.delimiter).filter(Boolean);
  const extensies = process.platform === 'win32'
    ? ['', '.exe', '.cmd', '.bat', '.js', '.mjs', '.cjs']
    : [''];

  for (const map of paden) {
    for (const ext of extensies) {
      const kandidaat = path.join(map, naam + ext);
      if (await isUitvoerbaar(kandidaat)) {
        const echt = await bijCmd(kandidaat);
        if (echt) return echt;
      }
    }
  }
  return null;
}

function decodeer(chunks: Buffer[], afgekapt: boolean, max: number): string {
  let tekst = Buffer.concat(chunks).toString('utf8');
  if (afgekapt) tekst = tekst.replace(/\uFFFD+$/, '');
  while ( tekst.length > 0 && Buffer.byteLength(tekst, 'utf8') > max) {
    tekst = tekst.slice(0, -1);
  }
  return tekst;
}

function schoonMelding(tekst: string, paden: string[] = []): string {
  let melding = String(tekst ?? '').replace(/\r\n/g, '\n').trim();
  for (const pad of paden) {
    if (pad && pad.length > 1) melding = melding.split(pad).join('[map]');
  }
  melding = melding.replace(/(?:[A-Za-z]:\\|\/)(?:[^\s"'<>|]+[\\/])*[^\s"'<>|]*/g, '[pad]');
  melding = melding.replace(/((?:api[_-]?key|token|secret|password|sleutel|wachtwoord)\s*[:=]\s*)\S+/gi, '$1[verborgen]');
  melding = melding.replace(/\b(?:sk|gsk|AIza|ghp|gho|xox[baprs])[-_A-Za-z0-9]{8,}\b/g, '[verborgen]');
  melding = melding.replace(/\s+/g, ' ').trim();
  if (melding.length > 400) melding = melding.slice(0, 400) + '…';
  return melding;
}

const STERKE_LIMIET = /(?:rate[\s_-]?limit|usage[\s_-]?limit|too many requests|quota|limiet\s*(?:bereikt|overschreden|op)|over je limiet|te veel verzoeken|\b429\b|reset(?:s)?\s+(?:at|in|om|over)|probeer\s+(?:het\s+)?(?:weer\s+|opnieuw\s+)?(?:over|later|om))/i;
const GEEN_LOGIN = /(?:not logged in|please log ?in|not authenticated|unauthorized|invalid api key|login required|geen login|niet ingelogd|log (?:je )?in|aanmelden|authenticatie(?:sfout)?|\b401\b)/i;

interface DuurDeel {
  aantal: number;
  eenheid: string;
}

function duurNaarMs(delen: DuurDeel[]): number {
  let totaal = 0;
  for (const { aantal, eenheid } of delen) {
    const e = eenheid.toLowerCase();
    if (/^(?:w|week|weeks|weken)$/.test(e)) totaal += aantal * 7 * 24 * 3600 * 1000;
    else if (/^(?:d|dag|dagen|day|days)$/.test(e)) totaal += aantal * 24 * 3600 * 1000;
    else if (/^(?:u|uur|uren|h|hr|hrs|hour|hours)$/.test(e)) totaal += aantal * 3600 * 1000;
    else if (/^(?:m|min|mins|minuut|minuten|minute|minutes)$/.test(e)) totaal += aantal * 60 * 1000;
    else if (/^(?:s|sec|secs|seconde|seconden|second|seconds)$/.test(e)) totaal += aantal * 1000;
  }
  return totaal;
}

function leesDuur(chunk: string): number {
  const paren = /(\d+)\s*(weken|week|weeks?|dagen|dag|days?|uren|uur|hours?|hrs?|h|minuten|minuut|minutes?|mins?|m|seconden|seconde|seconds?|secs?|s|w|d|u)\b/gi;
  const delen: DuurDeel[] = [];
  let m: RegExpExecArray | null;
  while ((m = paren.exec(chunk))) delen.push({ aantal: Number(m[1]), eenheid: m[2] });
  return duurNaarMs(delen);
}

function leesTijd(tekst: string, nu: Date): Date | null {
  const epoch = tekst.match(/(?:limit|reached|reset|resets|tot|until|hervatten)[^\d\n]{0,40}(\d{10})\b/i);
  if (epoch) {
    const seconden = Number(epoch[1]);
    if (seconden >= 946684800 && seconden <= 4102444800) return new Date(seconden * 1000);
  }

  const iso = tekst.match(/\b(\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:?\d{2})?)\b/);
  if (iso) {
    const datum = new Date(iso[1].replace(' ', 'T'));
    if (!Number.isNaN(datum.getTime())) return datum;
  }

  const retryAfter = tekst.match(/retry[- ]after\s*[:=]?\s*(\d+)\s*(weken|week|weeks?|dagen|dag|days?|uren|uur|hours?|hrs?|h|minuten|minuut|minutes?|mins?|m|seconden|seconde|seconds?|secs?|s|w|d|u)?\b/i);
  if (retryAfter) {
    const aantal = Number(retryAfter[1]);
    const ms = retryAfter[2] ? duurNaarMs([{ aantal, eenheid: retryAfter[2] }]) : aantal * 1000;
    if (ms > 0) return new Date(nu.getTime() + ms);
  }

  const relatieve = /(?:over|binnen|in|try again in|retry in|resets? in|reset in|probeer\s+(?:het\s+)?(?:weer\s+|opnieuw\s+)?(?:over|in))\s+([0-9][^.\n;]{0,60})/gi;
  let rel: RegExpExecArray | null;
  while ((rel = relatieve.exec(tekst))) {
    const ms = leesDuur(rel[1]);
    if (ms > 0) return new Date(nu.getTime() + ms);
  }

  const klok = /\b(?:resets?(?:\s+at)?|reset|until|tot|tegen|om|at|vanaf)\s*[:=]?\s*(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?\b/i;
  const k = tekst.match(klok);
  if (k) {
    let uur = Number(k[1]);
    const minuut = k[2] ? Number(k[2]) : 0;
    const ampm = k[3]?.toLowerCase();
    if (minuut > 59) return null;
    if (ampm === 'pm' && uur < 12) uur += 12;
    if (ampm === 'am' && uur === 12) uur = 0;
    if (uur > 23) return null;
    const omgeving = tekst.slice(Math.max(0, (k.index ?? 0) - 25), (k.index ?? 0) + k[0].length + 25);
    const utc = /\b(?:UTC|GMT)\b/i.test(omgeving);
    const datum = new Date(nu.getTime());
    if (utc) {
      datum.setUTCHours(uur, minuut, 0, 0);
      if (datum.getTime() <= nu.getTime()) datum.setUTCDate(datum.getUTCDate() + 1);
    } else {
      datum.setHours(uur, minuut, 0, 0);
      if (datum.getTime() <= nu.getTime()) datum.setDate(datum.getDate() + 1);
    }
    return datum;
  }
  return null;
}

export function leesLimiet(uitvoer: string, nu: Date = new Date()): { tot: string | null } | null {
  const tekst = String(uitvoer ?? '');
  const limietWoord = /(?:rate[\s_-]?limit|usage[\s_-]?limit|\blimit\b|\blimiet\b|quota|too many requests|te veel verzoeken|\b429\b|exceeded|overschreden|try again|probeer\s+(?:het\s+)?(?:weer\s+|opnieuw\s+)?(?:later|over)|resets?\b)/i;
  if (!limietWoord.test(tekst)) return null;
  const tijd = leesTijd(tekst, nu);
  return { tot: tijd ? tijd.toISOString() : null };
}

function stopProcesBoom(kind: ChildProcess): Promise<void> {
  const pid = kind.pid;
  if (!pid) return Promise.resolve();
  if (process.platform === 'win32') {
    return new Promise((resolve) => {
      let klaar = false;
      const eind = () => {
        if (klaar) return;
        klaar = true;
        resolve();
      };
      let taskkill: ChildProcess;
      try {
        taskkill = spawn('taskkill', ['/PID', String(pid), '/T', '/F'], {
          stdio: 'ignore',
          windowsHide: true,
          shell: false,
        });
      } catch {
        try { kind.kill(); } catch { /* al weg */ }
        eind();
        return;
      }
      const timer = setTimeout(() => {
        try { taskkill.kill(); } catch { /* al weg */ }
        eind();
      }, 2000);
      taskkill.once('error', () => {
        clearTimeout(timer);
        try { kind.kill(); } catch { /* al weg */ }
        eind();
      });
      taskkill.once('close', () => {
        clearTimeout(timer);
        try { kind.kill(); } catch { /* al weg */ }
        eind();
      });
    });
  }
  try {
    process.kill(-pid, 'SIGKILL');
  } catch {
    try { kind.kill('SIGKILL'); } catch { /* al weg */ }
  }
  return Promise.resolve();
}

function maakFoutmelding(tekst: string, code: number | null, signaal: string | null, paden: string[]): string {
  const kern = schoonMelding(tekst, paden);
  if (code !== null && code !== 0) {
    return kern ? `Het programma stopte met foutcode ${code}: ${kern}` : `Het programma stopte met foutcode ${code}.`;
  }
  if (signaal) {
    return kern ? `Het programma stopte (${signaal}): ${kern}` : `Het programma stopte (${signaal}).`;
  }
  return kern || 'Het programma gaf een fout.';
}

interface UitvoerOpties {
  commando: string;
  vasteArgumenten: string[];
  extraOmgeving?: Record<string, string>;
  limietLezer: (uitvoer: string, nu: Date) => { tot: string | null } | null;
}

function startProces(
  uitvoerbaar: string,
  tekst: string,
  o: { tijdslimietMs: number; map: string; stop: AbortSignal },
  deadline: number,
  cfg: UitvoerOpties,
  tijdelijkMap: string,
): Promise<Uitkomst> {
  return new Promise((resolve) => {
    const isScript = /\.(?:js|mjs|cjs)$/i.test(uitvoerbaar);
    const opdracht = isScript ? process.execPath : uitvoerbaar;
    const argumenten = isScript ? [uitvoerbaar, ...cfg.vasteArgumenten] : [...cfg.vasteArgumenten];
    const startTijd = Date.now();

    let kind: ChildProcess;
    try {
      kind = spawn(opdracht, argumenten, {
        cwd: tijdelijkMap,
        env: maakOmgeving(cfg.extraOmgeving),
        shell: false,
        windowsHide: true,
        detached: process.platform !== 'win32',
        stdio: ['pipe', 'pipe', 'pipe'],
      });
    } catch {
      resolve({ soort: 'niet-geinstalleerd' });
      return;
    }

    const uitChunks: Buffer[] = [];
    let uitBytes = 0;
    let uitAfgekapt = false;
    const foutChunks: Buffer[] = [];
    let foutBytes = 0;
    let foutAfgekapt = false;

    kind.stdout?.on('data', (d: Buffer | string) => {
      const buf = Buffer.isBuffer(d) ? d : Buffer.from(d);
      if (uitBytes >= MAX_UITVOER_BYTES) {
        uitAfgekapt = true;
        return;
      }
      const ruimte = MAX_UITVOER_BYTES - uitBytes;
      if (buf.length > ruimte) {
        uitChunks.push(buf.subarray(0, ruimte));
        uitBytes += ruimte;
        uitAfgekapt = true;
      } else {
        uitChunks.push(buf);
        uitBytes += buf.length;
      }
    });
    kind.stderr?.on('data', (d: Buffer | string) => {
      const buf = Buffer.isBuffer(d) ? d : Buffer.from(d);
      if (foutBytes >= MAX_FOUT_BYTES) {
        foutAfgekapt = true;
        return;
      }
      const ruimte = MAX_FOUT_BYTES - foutBytes;
      if (buf.length > ruimte) {
        foutChunks.push(buf.subarray(0, ruimte));
        foutBytes += ruimte;
        foutAfgekapt = true;
      } else {
        foutChunks.push(buf);
        foutBytes += buf.length;
      }
    });

    if (kind.stdin) {
      kind.stdin.on('error', () => { /* programma las niet */ });
      kind.stdin.end(tekst, 'utf8');
    }

    let afgerond = false;
    let gesloten = false;
    let stopSoort: 'te-traag' | 'gestopt' | null = null;
    let stopBezig = false;
    let hardTimer: ReturnType<typeof setTimeout> | undefined;

    const rondAf = (u: Uitkomst) => {
      if (afgerond) return;
      afgerond = true;
      clearTimeout(tijdsTimer);
      if (hardTimer) clearTimeout(hardTimer);
      o.stop.removeEventListener('abort', onAbort);
      resolve(u);
    };

    const sluitBoom = () => {
      if (stopBezig) return;
      stopBezig = true;
      const doden = stopProcesBoom(kind);
      const wachten = gesloten
        ? Promise.resolve()
        : new Promise<void>((ok) => {
            kind.once('close', () => ok());
            hardTimer = setTimeout(ok, 3000);
          });
      Promise.allSettled([doden, wachten]).then(() => {
        if (stopSoort && !afgerond) rondAf({ soort: stopSoort });
      });
    };

    const onAbort = () => {
      if (afgerond || stopSoort) return;
      stopSoort = 'gestopt';
      sluitBoom();
    };

    const tijdsTimer = setTimeout(() => {
      if (afgerond || stopSoort) return;
      stopSoort = 'te-traag';
      sluitBoom();
    }, Math.max(0, deadline - Date.now()));

    o.stop.addEventListener('abort', onAbort, { once: true });
    if (o.stop.aborted) onAbort();

    kind.on('error', (fout) => {
      if (afgerond || stopSoort) return;
      const code = (fout as NodeJS.ErrnoException).code;
      if (code === 'ENOENT' || code === 'EACCES') rondAf({ soort: 'niet-geinstalleerd' });
      else rondAf({ soort: 'fout', melding: 'Het programma kon niet worden gestart.' });
    });

    kind.on('close', (code, signaal) => {
      gesloten = true;
      if (afgerond || stopSoort) return;

      const stdout = decodeer(uitChunks, uitAfgekapt, MAX_UITVOER_BYTES);
      const stderr = decodeer(foutChunks, foutAfgekapt, MAX_FOUT_BYTES);
      const alles = `${stderr}\n${stdout}`;

      if (code === 0 && !signaal) {
        if (STERKE_LIMIET.test(alles)) {
          const limiet = cfg.limietLezer(alles, new Date());
          if (limiet) {
            rondAf({ soort: 'limiet', tot: limiet.tot });
            return;
          }
        }
        rondAf({
          soort: 'antwoord',
          tekst: stdout.trim(),
          duurMs: Math.max(0, Date.now() - startTijd),
        });
        return;
      }

      const limiet = cfg.limietLezer(alles, new Date());
      if (limiet) {
        rondAf({ soort: 'limiet', tot: limiet.tot });
        return;
      }
      if (GEEN_LOGIN.test(alles)) {
        rondAf({ soort: 'geen-login' });
        return;
      }
      rondAf({
        soort: 'fout',
        melding: maakFoutmelding(alles, code, signaal, [tijdelijkMap, o.map]),
      });
    });
  });
}

async function voerVraagUit(
  tekst: string,
  o: { tijdslimietMs: number; map: string; stop: AbortSignal },
  deadline: number,
  cfg: UitvoerOpties,
): Promise<Uitkomst> {
  if (o.stop.aborted) return { soort: 'gestopt' };
  if (deadline - Date.now() <= 0) return { soort: 'te-traag' };

  const uitvoerbaar = await vindUitvoerbaar(cfg.commando);
  if (!uitvoerbaar) return { soort: 'niet-geinstalleerd' };
  if (o.stop.aborted) return { soort: 'gestopt' };
  if (deadline - Date.now() <= 0) return { soort: 'te-traag' };

  const basis = o.map && o.map.length > 0 ? o.map : os.tmpdir();
  let tijdelijkMap: string;
  try {
    tijdelijkMap = await fsp.mkdtemp(path.join(basis, 'lola-vraag-'));
  } catch {
    return { soort: 'fout', melding: 'De tijdelijke map kon niet worden gemaakt.' };
  }

  try {
    if (o.stop.aborted) return { soort: 'gestopt' };
    if (deadline - Date.now() <= 0) return { soort: 'te-traag' };
    return await startProces(uitvoerbaar, tekst, o, deadline, cfg, tijdelijkMap);
  } finally {
    await fsp.rm(tijdelijkMap, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }).catch(() => {});
  }
}

interface WachtItem {
  tekst: string;
  o: { tijdslimietMs: number; map: string; stop: AbortSignal };
  deadline: number;
  resolve: (u: Uitkomst) => void;
  gestart: boolean;
  opgeruimd: boolean;
  timer?: ReturnType<typeof setTimeout>;
  onAbort?: () => void;
}

export function maakProgramma(opties: ProgrammaOpties): Programma {
  const cfg: UitvoerOpties = {
    commando: opties.commando,
    vasteArgumenten: [...opties.vasteArgumenten],
    extraOmgeving: opties.extraOmgeving,
    limietLezer: opties.leesLimiet ?? leesLimiet,
  };

  let bezig = false;
  const wachtrij: WachtItem[] = [];

  async function beschikbaar(): Promise<boolean> {
    return (await vindUitvoerbaar(cfg.commando)) !== null;
  }

  function startItem(tekst: string, o: WachtItem['o'], deadline: number, resolve: (u: Uitkomst) => void) {
    bezig = true;
    voerVraagUit(tekst, o, deadline, cfg)
      .catch((): Uitkomst => ({ soort: 'fout', melding: 'Het programma kon niet worden gestart.' }))
      .then((u) => resolve(u))
      .finally(() => {
        bezig = false;
        volgende();
      });
  }

  function volgende() {
    while (wachtrij.length > 0) {
      const item = wachtrij.shift()!;
      if (item.gestart || item.opgeruimd) continue;
      item.gestart = true;
      if (item.timer) clearTimeout(item.timer);
      if (item.onAbort) item.o.stop.removeEventListener('abort', item.onAbort);
      if (item.o.stop.aborted) {
        item.opgeruimd = true;
        item.resolve({ soort: 'gestopt' });
        continue;
      }
      if (item.deadline - Date.now() <= 0) {
        item.opgeruimd = true;
        item.resolve({ soort: 'te-traag' });
        continue;
      }
      startItem(item.tekst, item.o, item.deadline, item.resolve);
      return;
    }
  }

  function vraag(tekst: string, o: WachtItem['o']): Promise<Uitkomst> {
    return new Promise((resolve) => {
      if (o.stop.aborted) {
        resolve({ soort: 'gestopt' });
        return;
      }
      const deadline = Date.now() + Math.max(0, o.tijdslimietMs);
      if (!bezig) {
        startItem(tekst, o, deadline, resolve);
        return;
      }
      if (wachtrij.length >= MAX_WACHTRIJ) {
        resolve({ soort: 'fout', melding: 'Te veel vragen in de wachtrij voor dit programma.' });
        return;
      }
      const item: WachtItem = {
        tekst,
        o,
        deadline,
        resolve,
        gestart: false,
        opgeruimd: false,
      };
      const ruimOp = () => {
        if (item.opgeruimd) return;
        item.opgeruimd = true;
        if (item.timer) clearTimeout(item.timer);
        if (item.onAbort) o.stop.removeEventListener('abort', item.onAbort);
      };
      const haalUitWachtrij = () => {
        const i = wachtrij.indexOf(item);
        if (i >= 0) wachtrij.splice(i, 1);
      };
      item.onAbort = () => {
        if (item.gestart || item.opgeruimd) return;
        haalUitWachtrij();
        ruimOp();
        resolve({ soort: 'gestopt' });
      };
      item.timer = setTimeout(() => {
        if (item.gestart || item.opgeruimd) return;
        haalUitWachtrij();
        ruimOp();
        resolve({ soort: 'te-traag' });
      }, Math.max(0, deadline - Date.now()));
      o.stop.addEventListener('abort', item.onAbort, { once: true });
      wachtrij.push(item);
    });
  }

  return { id: opties.id, beschikbaar, vraag };
}
