export type Actie = {
  soort: string;
  omschrijving: string;
  inhoud: string;
  doel?: string;
};

export type Beslissing = 'vanzelf' | 'eerst-ja' | 'nooit';
export type Bron = 'klik' | 'stem' | 'tekst';
export type Tijd = Date | number | string;

export type LogRegel = {
  beslissing: 'vraag' | 'geefJa' | 'gebruik';
  soort: string;
  id?: string;
  bron?: Bron;
  toegestaan: boolean;
  reden: string;
  nu?: string;
};

export type JaOpties = {
  bron: Bron;
  nu: Tijd;
  voorgelezen?: boolean;
  lolaPraat?: boolean;
};

const VIJF_MINUTEN = 5 * 60_000;

import fs from 'node:fs';
import path from 'node:path';

function padBinnenWerkmap(pad: string, werkmap: string): boolean {
  try {
    const werkEcht = fs.realpathSync(werkmap);
    const padEcht = fs.realpathSync(pad);
    const relatief = path.relative(werkEcht, padEcht);
    return !relatief.startsWith('..') && !path.isAbsolute(relatief);
  } catch {
    // Pad bestaat niet of is niet toegankelijk: kan niet verifiëren, blokkeer niet (voorkomt false positives op URLs/API-paden)
    return true;
  }
}

function paddenInTekst(tekst: string): string[] {
  const paden: string[] = [];

  // Windows absolute pads: C:\... of C:/...
  const winRe = /(?:^|[^\w])([a-zA-Z]:[\\/][^\s"'<>|]*)/g;
  let m;
  while ((m = winRe.exec(tekst))) {
    const pad = m[1];
    if (/^https?:/i.test(pad)) continue;
    paden.push(pad);
  }

  // Unix absolute pads: /pad/... maar niet http://, https:// of file:// URLs
  const unixRe = /(?:^|[^\w:])(\/[^\s"'<>|]*)/g;
  while ((m = unixRe.exec(tekst))) {
    const pad = m[1];
    if (/^https?:\/\//i.test(pad) || /^file:\/\//i.test(pad)) continue;
    paden.push(pad);
  }

  // Relatieve ..-paden
  const relRe = /\.\.[\\/][^\s"'<>|]*/g;
  while ((m = relRe.exec(tekst))) paden.push(m[0]);

  return paden;
}

const NOOIT_REGELS = [
  /wachtwoord|paswoord|password|passwd|passphrase|sleutel|token|geheim|credential|pincode/,
  /(?<!\p{L})secrets?(?!\p{L})|api[\s_-]*key|private[\s_-]*key/u,
  /buiten\s+de\s+werkmap|buiten\s+werkmap|buiten-de-werkmap|outside.*workmap/,
  /beveiliging.*uit|uitzetten.*beveiliging|noodstop.*uitzetten|firewall.*uit/,
];

// Betalen vraagt altijd een klik, nooit een stem. Liever een klik te veel dan een betaling te weinig herkend.
const BETALEN = new RegExp([
  'beta(a)?l', 'afreken', 'rekening', 'factu(u)?r', 'invoice', '\\bkoop', 'kopen', 'kocht', 'aankoop', 'bestel', 'abonnement',
  'overschrijv', 'overgeschreven', 'overma(a)?k', 'overgemaakt', 'overboek', 'overgeboekt', '\\bstort', 'gestort',
  'done(e)?r', 'donat', 'tikkie', 'incasso', '\\bgeld\\b',
  '\\bpay', '\\bpaid\\b', '\\bbuy', 'purchase', 'checkout', 'transfer', '\\bspend',
  '[€$£]', '(?<!\\p{L})(euros?|eur|usd|gbp|dollars?)(?!\\p{L})',
].join('|'), 'u');

const EERST_JA_REGELS = [
  /privé|persoonsgegevens|privacy|naar een andere ai|andere ai|externe ai/,
  BETALEN,
  /verstu(u)?r|verze?nd|verzond|mail|stu(u)?r\b|sturen|\bpost(en)?\b/,
  /\bwis(sen|t)?\b|gewist|verwijder|delete|opschonen|leegmaken/,
  /public(e|a)|publish|online zet|deploy/,
  /merg|samenvoeg/,
  /install|pakket toevoegen/,
  /rechten|account|toegangsrecht|beheerder|permissions/,
  /upload|vervang/,
  // Opdrachten die iets kapot kunnen maken, of bestanden waar vaak sleutels in staan.
  /\b(rm|del|erase|rmdir|rd|unlink|remove-item|mkfs|shutdown|reboot|taskkill|kill|sudo|chmod|chown|curl|wget|iex|invoke-\w+|powershell)\b/,
  /\bformat\s+[a-z]:|\bdd\s+if=|\bdrop\s+(table|database)|\btruncate\b|\breg\s+(add|import)/,
  /\bgit\s+(push|reset|clean|checkout|restore)\b|--force\b|--hard\b/,
  /(^|[^\w])\.(env|ssh|npmrc|aws)\b|\bid_(rsa|ed25519)\b/,
];

// Alleen een soort die hier letterlijk in staat gaat vanzelf. Een woord dat er ergens in voorkomt is niet genoeg.
const VANZELF_SOORTEN = new Set([
  'lezen', 'bestand lezen', 'lezen in de werkmap', 'werkmap lezen',
  'zoeken', 'zoeken in de werkmap',
  'taak uitdelen', 'taak toewijzen',
  'eigen branch', 'branch aanmaken', 'branch maken', 'nieuwe branch',
  'test', 'tests', 'testen', 'tests draaien',
  'pr openen', 'pull request openen',
]);

// Deze module kent de werkmap niet. Alles wat erbuiten kán liggen, vraagt dus een ja.
const BUITEN_WERKMAP = [
  /(^|[^\p{L}\p{N}])[a-z]:/u, // C:\map, C:map
  /(^|[^\p{L}\p{N}._-])[\\/~]/u, // /etc, \\server, ~/map, file:///map
  /(^|[^\p{L}\p{N}_.])\.\.([\\/]|[^\p{L}\p{N}_.]|$)/u, // ../map, map/..
  /%\w+%|\$\w|\$\{|%2e|%2f|%5c/, // %USERPROFILE%, $HOME en verstopte puntjes of streepjes
];

// In een testopdracht kan zo een tweede opdracht meeliften.
const EXTRA_OPDRACHT = /[;|&<>`\r\n]|\$\(/;

function gewoon(tekst: string): string {
  return tekst.normalize('NFKC').replace(/\p{Cf}/gu, '').toLowerCase();
}

function tekstVan(actie: Actie): string {
  return gewoon([actie.soort, actie.omschrijving, actie.inhoud, actie.doel ?? ''].join(' '));
}

function isBetalen(actie: Actie): boolean {
  return BETALEN.test(tekstVan(actie));
}

function magVanzelf(actie: Actie): boolean {
  const soort = gewoon(actie.soort).replace(/[\s_-]+/g, ' ').trim();
  if (!VANZELF_SOORTEN.has(soort)) return false;
  const velden = [actie.omschrijving, actie.inhoud, actie.doel ?? ''].map(gewoon);
  if (velden.some((v) => BUITEN_WERKMAP.some((r) => r.test(v)))) return false;
  return !(soort.startsWith('test') && EXTRA_OPDRACHT.test(velden[1]));
}

export function mag(actie: Actie, werkmap?: string): Beslissing {
  const tekst = tekstVan(actie);
  if (NOOIT_REGELS.some((r) => r.test(tekst))) return 'nooit';
  if (EERST_JA_REGELS.some((r) => r.test(tekst))) return 'eerst-ja';
  if (werkmap) {
    for (const pad of paddenInTekst(tekst)) {
      if (!padBinnenWerkmap(pad, werkmap)) return 'nooit';
    }
  }
  // Alleen de soort kan iets vrijgeven. Vrije tekst (van een webpagina of een AI) kan enkel strenger maken.
  return magVanzelf(actie) ? 'vanzelf' : 'eerst-ja';
}

function tijdMs(nu: Tijd): number | null {
  const ms = nu instanceof Date ? nu.getTime()
    : typeof nu === 'number' ? nu
    : typeof nu === 'string' ? Date.parse(nu)
    : NaN;
  return Number.isFinite(ms) ? ms : null;
}

function tijdText(nu: Tijd): string {
  const ms = tijdMs(nu);
  if (ms === null || Math.abs(ms) > 8.64e15) return String(nu);
  try {
    return new Date(ms).toISOString();
  } catch {
    return String(ms);
  }
}

function binnenVijfMinuten(van: number, tot: number): boolean {
  return tot >= van && tot - van < VIJF_MINUTEN;
}

type Verzoek = {
  id: string;
  actie: Actie;
  gevraagdOp: number;
};

type Ja = {
  verzoek: Verzoek;
  bron: Bron;
  verleendOp: number;
};

export class Toestemmingen {
  private teller = 0;
  private verzoeken = new Map<string, Verzoek>();
  private jassen = new Map<string, Ja>();
  private logboek: (regel: LogRegel) => void;

  constructor(logboek: (regel: LogRegel) => void = () => {}) {
    this.logboek = logboek;
  }

  vraag(actie: Actie, nu: Tijd): string | null {
    const beslissing = mag(actie);
    const ms = tijdMs(nu);
    if (beslissing !== 'eerst-ja' || ms === null) {
      this.logboek({
        beslissing: 'vraag',
        soort: actie.soort,
        toegestaan: beslissing === 'vanzelf',
        reden: ms === null && beslissing === 'eerst-ja' ? 'ongeldige-tijd' : beslissing,
        nu: tijdText(nu),
      });
      return null;
    }
    const id = `vraag-${++this.teller}`;
    this.verzoeken.set(id, { id, actie: { ...actie }, gevraagdOp: ms });
    this.logboek({
      beslissing: 'vraag',
      soort: actie.soort,
      id,
      toegestaan: true,
      reden: 'wacht-op-ja',
      nu: tijdText(nu),
    });
    return id;
  }

  geefJa(id: string, { bron, nu, voorgelezen, lolaPraat }: JaOpties): boolean {
    const verzoek = this.verzoeken.get(id);
    const log = (toegestaan: boolean, reden: string) => this.logboek({
      beslissing: 'geefJa',
      soort: verzoek?.actie.soort ?? '',
      id,
      bron,
      toegestaan,
      reden,
      nu: tijdText(nu),
    });
    if (!verzoek) {
      log(false, 'onbekend-verzoek');
      return false;
    }
    if (mag(verzoek.actie) !== 'eerst-ja') {
      log(false, 'geen-ja-mogelijk');
      return false;
    }
    const ms = tijdMs(nu);
    if (ms === null) {
      log(false, 'ongeldige-tijd');
      return false;
    }
    if (!binnenVijfMinuten(verzoek.gevraagdOp, ms)) {
      this.verzoeken.delete(id);
      this.jassen.delete(id);
      log(false, 'verlopen');
      return false;
    }
    if (bron === 'tekst') {
      log(false, 'tekst-geeft-geen-ja');
      return false;
    }
    if (isBetalen(verzoek.actie) && bron !== 'klik') {
      log(false, 'betalen-vraagt-klik');
      return false;
    }
    if (bron === 'stem' && !(voorgelezen === true && lolaPraat === false)) {
      log(false, 'stem-zonder-voorlezen-of-lola-praat');
      return false;
    }
    if (bron !== 'klik' && bron !== 'stem') {
      log(false, 'onbekende-bron');
      return false;
    }
    if (this.jassen.has(id)) {
      log(false, 'al-goedgekeurd');
      return false;
    }
    this.jassen.set(id, { verzoek, bron, verleendOp: ms });
    log(true, 'ja');
    return true;
  }

  gebruik(id: string, actie: Actie, nu: Tijd): boolean {
    const ja = this.jassen.get(id);
    const log = (toegestaan: boolean, reden: string) => this.logboek({
      beslissing: 'gebruik',
      soort: actie.soort,
      id,
      toegestaan,
      reden,
      nu: tijdText(nu),
    });
    if (!ja) {
      log(false, 'geen-ja');
      return false;
    }
    const ms = tijdMs(nu);
    const origineel = ja.verzoek.actie;
    const gelijk = origineel.soort === actie.soort
      && origineel.inhoud === actie.inhoud
      && origineel.doel === actie.doel;
    let reden = 'uitgevoerd';
    if (ms === null) reden = 'ongeldige-tijd';
    else if (!binnenVijfMinuten(ja.verzoek.gevraagdOp, ms)) reden = 'verlopen';
    else if (!binnenVijfMinuten(ja.verleendOp, ms)) reden = 'verlopen';
    else if (!gelijk) reden = 'inhoud-gewijzigd';
    else if (mag(actie) !== 'eerst-ja') reden = 'nooit-toegestaan';

    this.jassen.delete(id);
    this.verzoeken.delete(id);

    if (reden !== 'uitgevoerd') {
      log(false, reden);
      return false;
    }
    log(true, reden);
    return true;
  }
}
