import { spawn, type ChildProcess, type SpawnOptions } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import type { AppInvoer, AppSoort, AppStartResultaat, AppWeergave } from '../src/types.ts';
import { appendAudit, db as standaardDb } from './db.ts';
import { mag, Toestemmingen, type Actie } from './toestemming.ts';

export const TOEGESTANE_EXTENSIES = ['.exe', '.cmd', '.lnk', '.html'] as const;
const MAX_ARGUMENTEN = 20;
const PAGE_RUN_MS = 10 * 60_000;

type SpawnAls = (commando: string, argumenten: string[], opties: SpawnOptions) => ChildProcess;

type AppRij = {
  id: string;
  naam: string;
  uitleg: string;
  versie: string;
  soort: string;
  adres: string;
  argumenten: string;
  created_at: string;
  updated_at: string;
};

type SchoneApp = {
  naam: string;
  uitleg: string;
  versie: string;
  soort: AppSoort;
  adres: string;
  argumenten: string[];
};

export type AppAanvraagBesluit =
  | { soort: 'wacht-op-ja'; approvalId: number; bericht: string }
  | { soort: 'ongeldig' | 'nooit' | 'onbekend'; bericht: string };

export type AppGoedkeurResultaat = {
  behandeld: boolean;
  ok: boolean;
  reden?: string;
  app?: AppWeergave;
  bericht?: string;
};

export interface AppsOpties {
  db?: DatabaseSync;
  toestemmingen?: Toestemmingen;
  nu?: () => Date;
  log?: typeof appendAudit;
  spawnFn?: SpawnAls;
  openFn?: (doel: string) => void;
}

const APPS_TABEL = `
  CREATE TABLE IF NOT EXISTS apps (
    id TEXT PRIMARY KEY,
    naam TEXT NOT NULL,
    uitleg TEXT NOT NULL DEFAULT '',
    versie TEXT NOT NULL DEFAULT '',
    soort TEXT NOT NULL,
    adres TEXT NOT NULL,
    argumenten TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
`;

export function isStudyBuddy(naam: string): boolean {
  return normaliseerNaam(naam) === 'studybuddy';
}

export function normaliseerNaam(naam: string): string {
  return String(naam ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Een pagina moet met https:// of http://localhost beginnen. */
export function isGeldigePaginaAdres(adres: string): boolean {
  const waarde = String(adres ?? '').trim();
  if (!waarde || waarde.includes('\0')) return false;
  if (/^https:\/\/\S+/i.test(waarde)) return true;
  return /^http:\/\/localhost(?::\d{1,5})?(?:[/?#]|$)/i.test(waarde);
}

/** Een programma moet op .exe, .cmd, .lnk of .html eindigen. */
export function isToegestaanProgrammaPad(adres: string): boolean {
  const waarde = String(adres ?? '').trim();
  if (!waarde || waarde.includes('\0')) return false;
  const ext = path.extname(waarde).toLowerCase();
  return (TOEGESTANE_EXTENSIES as readonly string[]).includes(ext);
}

/** Alleen een volledig pad op deze computer: geen relatief pad en geen netwerkmap. */
export function isLokaalVolledigPad(adres: string): boolean {
  const waarde = String(adres ?? '').trim();
  if (/^[\\/]{2}/.test(waarde)) return false;
  if (/^[A-Za-z]:[\\/]/.test(waarde)) return true;
  // Op Windows is /map afhankelijk van de huidige schijf, dus daar is een schijfletter verplicht.
  return process.platform !== 'win32' && path.posix.isAbsolute(waarde);
}

/** cmd.exe leest een .cmd-pad en de argumenten als opdrachttekst: deze tekens zijn daar gevaarlijk. */
const CMD_GEVAARLIJK = /[&|<>^%!"()\r\n]/;

export function isVeiligVoorCmd(adres: string, argumenten: string[]): boolean {
  if (path.extname(String(adres).trim()).toLowerCase() !== '.cmd') return true;
  return ![adres, ...argumenten].some((deel) => CMD_GEVAARLIJK.test(deel));
}

export function geldigAdres(soort: AppSoort, adres: string): boolean {
  if (soort === 'pagina') return isGeldigePaginaAdres(adres);
  if (soort === 'programma') return isToegestaanProgrammaPad(adres) && isLokaalVolledigPad(adres);
  return false;
}

/** "Open StudyBuddy" of "Start StudyBuddy" uit het gesprek. */
export function herkenAppOpen(prompt: string): string | null {
  const tekst = String(prompt ?? '').trim();
  const m = tekst.match(/^(?:open|start)\s+(?:de\s+app\s+|app\s+)?(.+)$/i);
  if (!m) return null;
  let naam = m[1].trim().replace(/[.!?]+$/, '').trim();
  // Beleefdheidswoorden achter de naam horen niet bij de naam.
  let vorige = '';
  while (naam !== vorige) {
    vorige = naam;
    naam = naam.replace(/\s+(?:nu|even|graag|alsjeblieft|aub|voor\s+mij)$/i, '').trim();
    naam = naam.replace(/[.!?]+$/, '').trim();
    naam = naam.replace(/^["'`]+|["'`]+$/g, '').trim();
  }
  return naam.length > 0 ? naam.slice(0, 120) : null;
}

function schoonInvoer(invoer: Partial<AppInvoer> | undefined | null):
  | { ok: true; data: SchoneApp }
  | { ok: false; bericht: string } {
  if (!invoer || typeof invoer !== 'object') {
    return { ok: false, bericht: 'Vul de gegevens van de app in.' };
  }
  const naam = typeof invoer.naam === 'string' ? invoer.naam.trim().slice(0, 80) : '';
  if (!naam) return { ok: false, bericht: 'Een naam is verplicht.' };
  const soort: AppSoort | null =
    invoer.soort === 'programma' || invoer.soort === 'pagina' ? invoer.soort : null;
  if (!soort) return { ok: false, bericht: 'Kies soort: programma of pagina.' };
  const adres = typeof invoer.adres === 'string' ? invoer.adres.trim().slice(0, 1000) : '';
  if (!adres) {
    return { ok: false, bericht: soort === 'pagina' ? 'Een adres is verplicht.' : 'Een pad is verplicht.' };
  }
  if (!geldigAdres(soort, adres)) {
    return {
      ok: false,
      bericht:
        soort === 'pagina'
          ? 'Een pagina moet met https:// of http://localhost beginnen.'
          : 'Geef het volledige pad op deze computer, eindigend op .exe, .cmd, .lnk of .html.',
    };
  }
  const uitleg = typeof invoer.uitleg === 'string' ? invoer.uitleg.trim().slice(0, 300) : '';
  const versie = typeof invoer.versie === 'string' ? invoer.versie.trim().slice(0, 40) : '';
  const argumenten = Array.isArray(invoer.argumenten)
    ? invoer.argumenten
        .filter((a): a is string => typeof a === 'string')
        .slice(0, MAX_ARGUMENTEN)
        .map((a) => a.slice(0, 500))
    : [];
  if (soort === 'programma' && !isVeiligVoorCmd(adres, argumenten)) {
    return { ok: false, bericht: 'Bij een .cmd-bestand mogen het pad en de argumenten geen & | < > ^ % ! " ( ) bevatten.' };
  }
  return { ok: true, data: { naam, uitleg, versie, soort, adres, argumenten } };
}

function appInhoud(data: SchoneApp): string {
  const regels = [
    `Naam: ${data.naam}`,
    `Soort: ${data.soort}`,
    `${data.soort === 'pagina' ? 'Adres' : 'Pad'}: ${data.adres}`,
  ];
  if (data.argumenten.length) regels.push(`Argumenten: ${JSON.stringify(data.argumenten)}`);
  if (data.adres.toLowerCase().endsWith('.lnk')) {
    regels.push('Let op: dit is een snelkoppeling. Hey Lola ziet niet waar ze naartoe wijst.');
  }
  if (data.versie) regels.push(`Versie: ${data.versie}`);
  if (data.uitleg) regels.push(`Uitleg: ${data.uitleg}`);
  return regels.join('\n');
}

function sorteerApps(apps: AppWeergave[]): AppWeergave[] {
  return [...apps].sort((a, b) => {
    const aEerst = isStudyBuddy(a.naam) ? 0 : 1;
    const bEerst = isStudyBuddy(b.naam) ? 0 : 1;
    if (aEerst !== bEerst) return aEerst - bEerst;
    return (
      a.naam.localeCompare(b.naam, 'nl', { sensitivity: 'base' }) || a.id.localeCompare(b.id)
    );
  });
}

export class AppsKoppeling {
  private readonly db: DatabaseSync;
  private readonly toestemmingen: Toestemmingen;
  private readonly nu: () => Date;
  private readonly log: typeof appendAudit;
  private readonly spawnFn: SpawnAls;
  private readonly openFn?: (doel: string) => void;
  private readonly lopend = new Map<string, ChildProcess>();
  private readonly geopend = new Map<string, number>();
  private readonly startBezig = new Set<string>();

  private vergrendeld = false;

  /** Is de server ook van buitenaf bereikbaar, dan mag niemand programma's toevoegen of starten. */
  vergrendel(): void {
    this.vergrendeld = true;
  }

  constructor(opties: AppsOpties = {}) {
    this.db = opties.db ?? standaardDb;
    this.db.exec(APPS_TABEL);
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS approvals (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        task_id INTEGER,
        title TEXT NOT NULL,
        description TEXT NOT NULL,
        tool_name TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        decided_at TEXT,
        created_at TEXT NOT NULL
      );
    `);
    this.toestemmingen =
      opties.toestemmingen ?? new Toestemmingen();
    this.nu = opties.nu ?? (() => new Date());
    this.log = opties.log ?? appendAudit;
    this.spawnFn = opties.spawnFn ?? ((commando, argumenten, keuzes) => spawn(commando, argumenten, keuzes));
    this.openFn = opties.openFn;
  }

  private rijen(): AppRij[] {
    return this.db.prepare('SELECT * FROM apps').all() as unknown as AppRij[];
  }

  private vindRij(id: string): AppRij | null {
    if (typeof id !== 'string' || !id.trim()) return null;
    const rij = this.db.prepare('SELECT * FROM apps WHERE id = ?').get(id) as AppRij | undefined;
    return rij ?? null;
  }

  private naarWeergave(rij: AppRij): AppWeergave {
    let argumenten: string[] = [];
    try {
      const parsed = JSON.parse(rij.argumenten);
      if (Array.isArray(parsed)) argumenten = parsed.filter((x): x is string => typeof x === 'string');
    } catch {
      argumenten = [];
    }
    return {
      id: rij.id,
      naam: rij.naam,
      uitleg: rij.uitleg,
      versie: rij.versie,
      soort: rij.soort === 'pagina' ? 'pagina' : 'programma',
      adres: rij.adres,
      argumenten,
      loopt: this.isLoopt(rij.id),
    };
  }

  private isLoopt(id: string): boolean {
    if (this.lopend.has(id)) return true;
    const tot = this.geopend.get(id);
    if (tot === undefined) return false;
    if (this.nu().getTime() < tot) return true;
    this.geopend.delete(id);
    return false;
  }

  lijst(): AppWeergave[] {
    return sorteerApps(this.rijen().map((rij) => this.naarWeergave(rij)));
  }

  /** Start alleen op id: het pad of adres komt altijd uit de database. */
  start(id: string, bron: 'klik' | 'gesprek' = 'klik'): AppStartResultaat {
    const rij = this.vindRij(id);
    if (!rij) {
      return { ok: false, reden: 'onbekend', bericht: 'Deze app ken ik niet.' };
    }
    const app = this.naarWeergave(rij);
    if (this.vergrendeld) return { ok: false, reden: 'niet-toegestaan', bericht: 'Apps werken alleen als Hey Lola uitsluitend op deze computer bereikbaar is.' };

    // Atomaire grendel: de eerste aanvraag bezet de id voordat er iets anders gebeurt.
    // Een tweede klik (ook twee verzoeken vlak na elkaar) ziet de grendel en start niets.
    if (this.startBezig.has(id)) return this.looptAlResultaat(app);
    if (this.isLoopt(id)) return this.looptAlResultaat(app);
    this.startBezig.add(id);

    try {
      const actie: Actie = {
        soort: 'lezen',
        omschrijving: 'Een eigen app openen',
        inhoud: app.naam,
        doel: 'tabblad Apps',
      };
      const beslissing = mag(actie);
      if (beslissing === 'nooit') {
        return { ok: false, reden: 'niet-toegestaan', bericht: 'Deze app mag ik niet openen.' };
      }
      if (beslissing === 'eerst-ja' && bron !== 'klik') {
        return { ok: false, reden: 'niet-toegestaan', bericht: 'Deze app kan ik alleen na jouw klik openen.' };
      }

      if (!geldigAdres(app.soort, app.adres)) {
        return {
          ok: false,
          reden: 'soort-niet-toegestaan',
          bericht:
            app.soort === 'pagina'
              ? 'Dit adres mag niet: een pagina moet met https:// of http://localhost beginnen.'
              : 'Dit pad mag niet: een programma moet eindigen op .exe, .cmd, .lnk of .html.',
        };
      }

      if (app.soort === 'programma' && !isVeiligVoorCmd(app.adres, app.argumenten)) {
        return { ok: false, reden: 'niet-toegestaan', bericht: 'Deze .cmd-opdracht bevat tekens die niet veilig zijn.' };
      }

      let ext = '';
      if (app.soort === 'programma') {
        ext = path.extname(app.adres).toLowerCase();
        let stat: fs.Stats;
        try {
          stat = fs.statSync(app.adres);
        } catch {
          return { ok: false, reden: 'pad-bestaat-niet', bericht: 'Het pad bestaat niet (meer).' };
        }
        if (!stat.isFile()) {
          return { ok: false, reden: 'pad-bestaat-niet', bericht: 'Het pad bestaat niet (meer).' };
        }
      }

      // Tweede controle vlak voor het starten, voor het geval er intussen iets veranderde.
      if (this.isLoopt(id)) return this.looptAlResultaat(app);

      try {
        if (app.soort === 'pagina' || ext === '.html' || ext === '.lnk') {
          this.openInBuiten(app.adres);
          this.geopend.set(id, this.nu().getTime() + PAGE_RUN_MS);
        } else if (ext === '.exe') {
          const kind = this.spawnFn(app.adres, app.argumenten, {
            shell: false,
            detached: process.platform !== 'win32',
            stdio: 'ignore',
            windowsHide: false,
          });
          this.houdBij(id, kind);
        } else if (ext === '.cmd') {
          const comspec = process.env.ComSpec || 'cmd.exe';
          const kind = this.spawnFn(comspec, ['/d', '/c', app.adres, ...app.argumenten], {
            shell: false,
            detached: process.platform !== 'win32',
            stdio: 'ignore',
            windowsHide: true,
          });
          this.houdBij(id, kind);
        } else {
          return {
            ok: false,
            reden: 'soort-niet-toegestaan',
            bericht: 'Dit pad mag niet: een programma moet eindigen op .exe, .cmd, .lnk of .html.',
          };
        }
      } catch {
        return { ok: false, reden: 'fout', bericht: `${app.naam} kon niet worden gestart.` };
      }

      this.log('app_start', 'gebruiker', 'OK', `App gestart: ${app.naam}`);
      const gestart = this.lijst().find((a) => a.id === id);
      return { ok: true, looptAl: false, app: gestart, bericht: `${app.naam} is gestart.` };
    } finally {
      this.startBezig.delete(id);
    }
  }

  private looptAlResultaat(app: AppWeergave): AppStartResultaat {
    const nu = this.lijst().find((a) => a.id === app.id) ?? { ...app, loopt: true };
    return { ok: true, looptAl: true, app: nu, bericht: `${app.naam} loopt al.` };
  }

  /** Stopt een door Hey Lola gestart programma of geopende pagina (voor opruimen en testen). */
  stopApp(id: string): boolean {
    let gestopt = false;
    const kind = this.lopend.get(id);
    if (kind) {
      this.lopend.delete(id);
      try {
        kind.kill();
      } catch {
        // al weg
      }
      gestopt = true;
    }
    if (this.geopend.delete(id)) gestopt = true;
    return gestopt;
  }

  private houdBij(id: string, kind: ChildProcess): void {
    this.lopend.set(id, kind);
    const weg = () => {
      if (this.lopend.get(id) === kind) this.lopend.delete(id);
    };
    kind.once('exit', weg);
    kind.once('error', () => {
      weg();
      this.log('app_start_mislukt', 'regels', 'FOUT', 'Een gestart programma gaf meteen een fout.');
    });
    if (typeof kind.unref === 'function') kind.unref();
  }

  private openInBuiten(doel: string): void {
    if (this.openFn) {
      this.openFn(doel);
      return;
    }
    const [commando, argumenten] =
      process.platform === 'win32'
        ? ['explorer.exe', [doel]]
        : process.platform === 'darwin'
          ? ['open', [doel]]
          : ['xdg-open', [doel]];
    const kind = this.spawnFn(commando, argumenten, {
      shell: false,
      detached: process.platform !== 'win32',
      stdio: 'ignore',
      windowsHide: true,
    });
    kind.once('error', () => {});
    if (typeof kind.unref === 'function') kind.unref();
  }

  /** Open een app op naam vanuit het gesprek. Onbekend: niets raden. */
  openOpNaam(naam: string): { soort: 'gestart' | 'loopt-al' | 'onbekend' | 'dubbel' | 'fout'; bericht: string } {
    const gezocht = normaliseerNaam(naam);
    const passend = this.rijen().filter((rij) => normaliseerNaam(rij.naam) === gezocht);
    if (passend.length === 0) {
      return { soort: 'onbekend', bericht: `Ik ken geen app met de naam "${String(naam).trim()}".` };
    }
    if (passend.length > 1) {
      const keuzes = passend
        .map((rij, i) => `${i + 1}) ${rij.naam}${rij.versie ? ` (versie ${rij.versie})` : ''} — ${rij.soort}`)
        .join('; ');
      return {
        soort: 'dubbel',
        bericht: `Er zijn ${passend.length} apps met de naam "${String(naam).trim()}". Welke bedoel je? ${keuzes}`,
      };
    }
    const uitkomst = this.start(passend[0].id, 'gesprek');
    if (!uitkomst.ok) return { soort: 'fout', bericht: uitkomst.bericht };
    return { soort: uitkomst.looptAl ? 'loopt-al' : 'gestart', bericht: uitkomst.bericht };
  }

  /** Een app toevoegen vraagt altijd eerst een ja. */
  vraagToevoegen(invoer: Partial<AppInvoer>): AppAanvraagBesluit {
    if (this.vergrendeld) return { soort: 'nooit', bericht: 'Apps werken alleen als Hey Lola uitsluitend op deze computer bereikbaar is.' };
    const schoon = schoonInvoer(invoer);
    if (!schoon.ok) return { soort: 'ongeldig', bericht: schoon.bericht };
    const data = schoon.data;
    const actie: Actie = {
      soort: 'app-toevoegen',
      omschrijving: 'Een app toevoegen aan het tabblad Apps',
      inhoud: appInhoud(data),
      doel: 'tabblad Apps',
    };
    const beslissing = mag(actie);
    if (beslissing === 'nooit') return { soort: 'nooit', bericht: 'Deze app mag ik niet toevoegen.' };
    const nu = this.nu();
    const verzoekId = this.toestemmingen.vraag(actie, nu);
    if (!verzoekId) {
      return { soort: 'nooit', bericht: 'Ik kan deze app nu niet voorstellen. Er is geen geldig verzoek gemaakt.' };
    }
    const description = `Lola wil een app toevoegen aan het tabblad Apps (alleen na jouw klik, één keer, vijf minuten):\n\n${appInhoud(data)}`;
    const info = JSON.stringify({ verzoekId, actie, app: data });
    const res = this.db
      .prepare(
        `INSERT INTO approvals (task_id, title, description, tool_name, payload_json, status, decided_at, created_at)
         VALUES (NULL, ?, ?, 'app-toevoegen', ?, 'pending', NULL, ?)`
      )
      .run('App toevoegen: controleer de precieze inhoud', description, info, nu.toISOString());
    this.log('app_wacht_op_ja', 'regels', 'WACHT_OP_KLIK', `App toevoegen wacht op klik: ${data.naam}`);
    return {
      soort: 'wacht-op-ja',
      approvalId: Number(res.lastInsertRowid),
      bericht: 'Ik heb een kaart getoond. Klik op Goed om deze app toe te voegen.',
    };
  }

  /** Een bestaande app wijzigen vraagt ook eerst een ja. */
  vraagWijziging(id: string, invoer: Partial<AppInvoer>): AppAanvraagBesluit {
    if (this.vergrendeld) return { soort: 'nooit', bericht: 'Apps werken alleen als Hey Lola uitsluitend op deze computer bereikbaar is.' };
    const rij = this.vindRij(id);
    if (!rij) return { soort: 'onbekend', bericht: 'Deze app ken ik niet.' };
    const bestaand = this.naarWeergave(rij);
    let huidigeArgumenten: string[] = [];
    try {
      const parsed = JSON.parse(rij.argumenten);
      if (Array.isArray(parsed)) huidigeArgumenten = parsed.filter((x): x is string => typeof x === 'string');
    } catch {
      huidigeArgumenten = [];
    }
    const samen: Partial<AppInvoer> = {
      naam: invoer?.naam ?? bestaand.naam,
      uitleg: invoer?.uitleg ?? bestaand.uitleg,
      versie: invoer?.versie ?? bestaand.versie,
      soort: invoer?.soort ?? bestaand.soort,
      adres: invoer?.adres ?? bestaand.adres,
      argumenten: invoer?.argumenten ?? huidigeArgumenten,
    };
    const schoon = schoonInvoer(samen);
    if (!schoon.ok) return { soort: 'ongeldig', bericht: schoon.bericht };
    const data = schoon.data;
    const actie: Actie = {
      soort: 'app-wijzigen',
      omschrijving: 'Een app wijzigen in het tabblad Apps',
      inhoud: appInhoud(data),
      doel: 'tabblad Apps',
    };
    const beslissing = mag(actie);
    if (beslissing === 'nooit') return { soort: 'nooit', bericht: 'Deze wijziging mag ik niet uitvoeren.' };
    const nu = this.nu();
    const verzoekId = this.toestemmingen.vraag(actie, nu);
    if (!verzoekId) {
      return { soort: 'nooit', bericht: 'Ik kan deze wijziging nu niet voorstellen. Er is geen geldig verzoek gemaakt.' };
    }
    const description = `Lola wil een app wijzigen in het tabblad Apps (alleen na jouw klik, één keer, vijf minuten):\n\n${appInhoud(data)}`;
    const info = JSON.stringify({ verzoekId, actie, app: data, wijzigId: id });
    const res = this.db
      .prepare(
        `INSERT INTO approvals (task_id, title, description, tool_name, payload_json, status, decided_at, created_at)
         VALUES (NULL, ?, ?, 'app-wijzigen', ?, 'pending', NULL, ?)`
      )
      .run('App wijzigen: controleer de precieze inhoud', description, info, nu.toISOString());
    this.log('app_wijzigen_wacht_op_ja', 'regels', 'WACHT_OP_KLIK', `App wijzigen wacht op klik: ${data.naam}`);
    return {
      soort: 'wacht-op-ja',
      approvalId: Number(res.lastInsertRowid),
      bericht: 'Ik heb een kaart getoond. Klik op Goed om deze app te wijzigen.',
    };
  }

  /** Verwerkt een klik op Goed of Nee voor een app-aanvraag. */
  goedkeur(approvalId: number, decision: 'approved' | 'rejected'): AppGoedkeurResultaat {
    const rij = this.db.prepare('SELECT id, payload_json, status FROM approvals WHERE id = ?').get(approvalId) as
      | { id: number; payload_json: string; status: string }
      | undefined;
    if (!rij) return { behandeld: false, ok: false };
    let info: { verzoekId?: string; actie?: Actie; app?: Partial<AppInvoer>; wijzigId?: string };
    try {
      info = JSON.parse(rij.payload_json);
    } catch {
      return { behandeld: false, ok: false };
    }
    const soort = info.actie?.soort;
    if (!info.verzoekId || !info.actie || !info.app || (soort !== 'app-toevoegen' && soort !== 'app-wijzigen')) {
      return { behandeld: false, ok: false };
    }

    // Een beslissing is definitief: na Nee (of Goed) verandert een nieuwe klik niets meer.
    if (rij.status !== 'pending') {
      return { behandeld: true, ok: false, reden: 'Over deze aanvraag is al beslist.' };
    }

    const nu = this.nu();
    const iso = nu.toISOString();
    if (decision === 'approved' && this.vergrendeld) {
      return { behandeld: true, ok: false, reden: 'Apps werken alleen als Hey Lola uitsluitend op deze computer bereikbaar is.' };
    }
    if (decision === 'rejected') {
      this.db.prepare("UPDATE approvals SET status = 'rejected', decided_at = ? WHERE id = ?").run(iso, approvalId);
      this.log('app_geweigerd', 'gebruiker', 'GEWEIGERD', `App niet uitgevoerd (#${approvalId})`);
      return { behandeld: true, ok: true, bericht: 'Niet uitgevoerd.' };
    }

    const ja = this.toestemmingen.geefJa(info.verzoekId, { bron: 'klik', nu });
    const gebruikt = ja && this.toestemmingen.gebruik(info.verzoekId, info.actie, nu);
    if (!gebruikt) {
      this.db.prepare("UPDATE approvals SET status = 'rejected', decided_at = ? WHERE id = ?").run(iso, approvalId);
      this.log('app_geen_ja', 'regels', 'GEWEIGERD', `Geen geldige ja voor app (#${approvalId})`);
      return { behandeld: true, ok: false, reden: 'Deze goedkeuring is verlopen of niet geldig.' };
    }

    const schoon = schoonInvoer(info.app);
    if (!schoon.ok) {
      this.db.prepare("UPDATE approvals SET status = 'rejected', decided_at = ? WHERE id = ?").run(iso, approvalId);
      return { behandeld: true, ok: false, reden: schoon.bericht };
    }
    const data = schoon.data;

    if (soort === 'app-toevoegen') {
      const id = `app-${randomUUID()}`;
      this.db
        .prepare(
          `INSERT INTO apps (id, naam, uitleg, versie, soort, adres, argumenten, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(id, data.naam, data.uitleg, data.versie, data.soort, data.adres, JSON.stringify(data.argumenten), iso, iso);
      this.db.prepare("UPDATE approvals SET status = 'approved', decided_at = ? WHERE id = ?").run(iso, approvalId);
      this.log('app_toegevoegd', 'gebruiker', 'OK', `App toegevoegd: ${data.naam}`);
      const nieuw = this.vindRij(id);
      return {
        behandeld: true,
        ok: true,
        app: nieuw ? this.naarWeergave(nieuw) : undefined,
        bericht: `${data.naam} is toegevoegd.`,
      };
    }

    const wijzigId = String(info.wijzigId ?? '');
    if (!this.vindRij(wijzigId)) {
      this.db.prepare("UPDATE approvals SET status = 'rejected', decided_at = ? WHERE id = ?").run(iso, approvalId);
      return { behandeld: true, ok: false, reden: 'Deze app bestaat niet meer.' };
    }
    this.db
      .prepare(
        `UPDATE apps SET naam = ?, uitleg = ?, versie = ?, soort = ?, adres = ?, argumenten = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(
        data.naam,
        data.uitleg,
        data.versie,
        data.soort,
        data.adres,
        JSON.stringify(data.argumenten),
        iso,
        wijzigId
      );
    this.db.prepare("UPDATE approvals SET status = 'approved', decided_at = ? WHERE id = ?").run(iso, approvalId);
    this.log('app_gewijzigd', 'gebruiker', 'OK', `App gewijzigd: ${data.naam}`);
    const gewijzigd = this.vindRij(wijzigId);
    return {
      behandeld: true,
      ok: true,
      app: gewijzigd ? this.naarWeergave(gewijzigd) : undefined,
      bericht: `${data.naam} is gewijzigd.`,
    };
  }
}

export const appsKoppeling = new AppsKoppeling();
