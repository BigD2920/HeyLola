export interface BrowserStem {
  name: string;
  lang: string;
  localService: boolean;
  voiceURI: string;
}

export interface NederlandseStem {
  id: string;
  naam: string;
  streek: 'Vlaams' | 'Nederlands';
  geslacht: 'vrouw' | 'man' | 'onbekend';
  geluid: 'blijft op je pc' | 'gaat via internet';
}

export interface StemKeuze {
  stem: NederlandseStem | null;
  melding: string | null;
}

export interface VoorleesResultaat {
  tekst: string;
  meerOpScherm: boolean;
  melding: string | null;
}

// Alleen namen die nagekeken zijn als Nederlandse of Vlaamse stem. Twijfel? Dan niet in de lijst: "onbekend".
// Microsoft: Dena, Fenna, Colette, Fleur, Arnaud, Maarten, Sander (online) en Frank, Bart (Windows).
// Apple: Ellen, Claire, Xander. De stem van Google heeft geen eigen naam.
const VROUWEN = new Set(['dena', 'fenna', 'colette', 'fleur', 'ellen', 'claire']);
const MANNEN = new Set(['arnaud', 'maarten', 'sander', 'frank', 'bart', 'xander']);

function schoon(waarde: unknown): string {
  return typeof waarde === 'string' ? waarde.trim() : '';
}

function isNederlands(lang: string): boolean {
  return /^nl(?:[-_][a-z0-9]+)*$/i.test(lang.trim());
}

function streekVan(lang: string): 'Vlaams' | 'Nederlands' {
  return /[-_]be(?:[-_]|$)/i.test(lang.trim()) ? 'Vlaams' : 'Nederlands';
}

function geslachtVan(naam: string): 'vrouw' | 'man' | 'onbekend' {
  const lager = naam.toLowerCase();
  const tokens = lager.split(/[^a-z0-9]+/).filter(Boolean);
  for (const token of tokens) {
    if (VROUWEN.has(token)) return 'vrouw';
    if (MANNEN.has(token)) return 'man';
  }
  return 'onbekend';
}

export function nederlandseStemmen(stemmen: BrowserStem[]): NederlandseStem[] {
  const gezien = new Set<string>();
  const lijst: NederlandseStem[] = [];
  for (const stem of Array.isArray(stemmen) ? stemmen : []) {
    const lang = schoon(stem?.lang);
    const naam = schoon(stem?.name);
    const id = schoon(stem?.voiceURI) || naam;
    if (!id || !naam || !isNederlands(lang)) continue;
    if (gezien.has(id)) continue;
    gezien.add(id);
    lijst.push({
      id,
      naam,
      streek: streekVan(lang),
      geslacht: geslachtVan(naam),
      geluid: stem?.localService === true ? 'blijft op je pc' : 'gaat via internet',
    });
  }
  lijst.sort((a, b) => {
    if (a.streek !== b.streek) return a.streek === 'Vlaams' ? -1 : 1;
    return a.naam.localeCompare(b.naam, 'nl');
  });
  return lijst;
}

export function kiesStem(stemmen: BrowserStem[], bewaardeId: string | null | undefined): StemKeuze {
  const lijst = nederlandseStemmen(stemmen);
  if (lijst.length === 0) {
    return { stem: null, melding: 'Geen Nederlandse stem gevonden. Kijk je spraakinstellingen na.' };
  }
  const bewaard = schoon(bewaardeId);
  if (bewaard) {
    const match = lijst.find((stem) => stem.id === bewaard);
    if (match) return { stem: match, melding: null };
    return {
      stem: lijst[0],
      melding: 'De gekozen stem is niet meer beschikbaar. Er is een andere Nederlandse stem gekozen.',
    };
  }
  return { stem: lijst[0], melding: null };
}

const AFKORTINGEN = new Set([
  'bv',
  'd.w.z',
  'dwz',
  'enz',
  'etc',
  'z.o.z',
  'ca',
  'nr',
  'dr',
  'prof',
  'mr',
  'mevr',
  'vs',
  'blz',
  'bijv',
  'vgl',
  'max',
  'min',
  'ong',
  'jl',
  'incl',
  'excl',
  'evt',
  'resp',
  'dhr',
  'mw',
  'ir',
  'afb',
  'pag',
]);

// Deze staan vaak aan het einde van een zin; met een hoofdletter erna begint een nieuwe zin.
const EINDAFKORTINGEN = /(?:^|[^a-z])(?:enz|etc)\.$/i;

/** Meer dan dit is nooit nodig voor drie zinnen, en het houdt een heel lange tekst snel. */
const MAX_TEKENS = 4000;
/** Een regel van minstens deze lengte is waarschijnlijk door het programma afgebroken en loopt door. */
const LANGE_REGEL = 60;

function kortAf(tekst: string): string {
  if (tekst.length <= MAX_TEKENS) return tekst;
  const stuk = tekst.slice(0, MAX_TEKENS);
  const spatie = stuk.search(/\s\S*$/);
  return spatie > 0 ? stuk.slice(0, spatie) : stuk;
}

/** Haalt code weg, ook een codeblok dat nooit afgesloten wordt. */
function zonderCode(tekst: string): { tekst: string; weggelaten: boolean } {
  const uit: string[] = [];
  let lengte = 0;
  let hek: string | null = null;
  let weggelaten = false;
  for (const heleRegel of tekst.split(/\r\n|\r|\n/)) {
    if (lengte > MAX_TEKENS) return { tekst: uit.join('\n'), weggelaten: true };
    let regel = kortAf(heleRegel);
    if (regel.length < heleRegel.length) weggelaten = true;
    if (hek) {
      const dicht = regel.indexOf(hek);
      if (dicht < 0) continue;
      regel = regel.slice(dicht + hek.length).replace(/^[`~]+/, '');
      hek = null;
    }
    regel = regel.replace(/(`+)[^`](?:.*?[^`])??\1(?!`)/g, ' ');
    const open = /^\s*(~{3,})|(`{3,})/.exec(regel);
    if (open) {
      hek = open[1] ?? open[2];
      weggelaten = true;
      regel = open[1] ? '' : regel.slice(0, open.index);
    }
    regel = regel.replace(/`/g, '');
    uit.push(regel);
    lengte += regel.length + 1;
  }
  return { tekst: uit.join('\n'), weggelaten };
}

const LINKDOEL = String.raw`\((?:[^()\n]|\([^()\n]*\))*\)`;
const AFBEELDING = new RegExp(String.raw`!\[([^\[\]]*)\]${LINKDOEL}`, 'g');
const LINK = new RegExp(String.raw`\[([^\[\]]*)\]${LINKDOEL}`, 'g');

function zonderLinksEnHtml(tekst: string): string {
  return tekst
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(AFBEELDING, '$1')
    .replace(LINK, '$1')
    .replace(/\[([^\[\]]+)\]\[[^\[\]]*\]/g, '$1')
    .replace(/^[ \t]*\[[^\]\n]+\]:[ \t]+\S.*$/gm, '')
    .replace(/<(?:https?:\/\/|www\.|mailto:)[^<>\s]*>/gi, ' ')
    // Leestekens na een adres horen bij de zin, niet bij het adres.
    .replace(/(?:\b(?:https?|ftp):\/\/|\bwww\.)[^\s<>]*/gi, (adres) => /[.,!?;:)\]]*$/.exec(adres)![0])
    .replace(/(?<![\w@.-])(?:[a-z0-9-]{1,63}\.){1,5}[a-z]{2,24}\/[^\s<>]*/gi, (adres) => /[.,!?;:)\]]*$/.exec(adres)![0])
    .replace(/<\/?[a-z][^<>]*>/gi, ' ');
}

/** Haalt opmaaktekens weg, maar laat tekens met betekenis staan: -5, 10-15, e-mail, 3 * 4, C#. */
function zonderNadruk(regel: string): string {
  return regel
    .replace(/\|/g, ' ')
    .replace(/~~/g, '')
    .replace(/(\*{2,3})(?=\S)(.*?\S)\1/g, '$2')
    .replace(/\*{2,}/g, '')
    .replace(/(?<![\w*])\*(?=\S)([^*]*?\S)\*(?![\w*])/g, '$1')
    .replace(/(?<![\s\d])\*|\*(?![\s\d]|$)/g, '')
    .replace(/(?<!\w)(_{1,3})(?=[^\s_])([^_]*[^\s_])\1(?!\w)/g, '$2')
    .replace(/\s+/g, ' ')
    .replace(/ +([.,!?;:])(?=\s|$)/g, '$1')
    .trim();
}

/** Verdeelt de tekst in stukken die apart tellen: koppen, punten van een lijst en alinea's. */
function stukken(tekst: string): string[] {
  const uit: string[] = [];
  let looptDoor = false;
  for (const ruw of tekst.split('\n')) {
    let regel = ruw.replace(/^\s*(?:>\s?)+/, '').trim();
    if (!regel || /^([-*_=])(?:\s*\1)*$/.test(regel)) {
      looptDoor = false;
      continue;
    }
    const lang = regel.length >= LANGE_REGEL;
    const kop = /^#{1,6}(?:\s+|$)/.test(regel);
    const punt = /^(?:[-*+•]|\d{1,3}[.)])\s+/.test(regel);
    if (kop) regel = regel.replace(/^#{1,6}\s*/, '').replace(/\s+#+$/, '');
    else if (punt) regel = regel.replace(/^(?:[-*+•]|\d{1,3}[.)])\s+(?:\[[ xX]\]\s+)?/, '');
    if (looptDoor && !kop && !punt) uit[uit.length - 1] += ` ${regel}`;
    else uit.push(regel);
    looptDoor = lang && !kop;
  }
  return uit.map(zonderNadruk);
}

function isAcroniemOfAfkorting(token: string): boolean {
  const kern = token.toLowerCase().replace(/[)"'\]]+$/g, '').replace(/^[("'[]+/g, '');
  if (!kern) return false;
  if (AFKORTINGEN.has(kern)) return true;
  if (kern.endsWith('.')) {
    const zonderPunt = kern.slice(0, -1);
    if (AFKORTINGEN.has(zonderPunt)) return true;
    if (/^[a-z](?:\.[a-z])+$/i.test(kern)) return true; // d.w.z.
  }
  return /^[a-z](?:\.[a-z])+\.?$/i.test(kern);
}

function isGetalPunt(tekst: string, index: number): boolean {
  const prev = tekst[index - 1];
  const next = tekst[index + 1];
  return /\d/.test(prev ?? '') && /\d/.test(next ?? '');
}

function eindVanZin(tekst: string, index: number): boolean {
  const ch = tekst[index];
  if (!/[.!?…]/.test(ch)) return false;
  if (/[.!?…]/.test(tekst[index + 1] ?? '')) return false; // het laatste leesteken telt
  if (ch === '.' && isGetalPunt(tekst, index)) return false;

  let na = index + 1;
  while (na < tekst.length && /["'”’)\]]/.test(tekst[na])) na += 1;
  const volgend = tekst[na];

  if (ch === '.') {
    // pak token vóór de punt
    let start = index - 1;
    while (start >= 0 && !/\s/.test(tekst[start])) start -= 1;
    const token = tekst.slice(start + 1, index + 1);
    if (isAcroniemOfAfkorting(token)) {
      return EINDAFKORTINGEN.test(token) && /^\s+["'“‘(\[]*\p{Lu}/u.test(tekst.slice(na, na + 8));
    }
  }
  if (volgend === undefined || /\s/.test(volgend)) return true;
  // Vergeten spatie ("klaar.Daarna"), maar geen "server.ts" of "ASP.NET".
  return /\p{Ll}/u.test(tekst[index - 1] ?? '') && /^\p{Lu}\p{Ll}/u.test(tekst.slice(na, na + 2));
}

function splitsZinnen(tekst: string): string[] {
  const uit: string[] = [];
  let start = 0;
  for (let i = 0; i < tekst.length; i += 1) {
    if (!eindVanZin(tekst, i)) continue;
    let end = i + 1;
    while (end < tekst.length && /["'”’)\]]/.test(tekst[end])) end += 1;
    uit.push(tekst.slice(start, end).trim());
    start = end;
    i = end - 1;
  }
  uit.push(tekst.slice(start).trim());
  // Losse leestekens en emoji zijn geen zin.
  return uit.filter((zin) => /[\p{L}\p{N}]/u.test(zin));
}

/** meerOpScherm is ook waar als er een codeblok is weggelaten: dat staat enkel op het scherm. */
export function voorlezen(tekst: string): VoorleesResultaat {
  const { tekst: zonder, weggelaten } = zonderCode(schoon(tekst));
  const kort = kortAf(zonder);
  const zinnen = stukken(zonderLinksEnHtml(kort)).flatMap(splitsZinnen);
  const meerOpScherm = weggelaten || kort.length < zonder.length || zinnen.length > 3;
  if (zinnen.length === 0) {
    return { tekst: '', meerOpScherm, melding: 'Er is niets om voor te lezen.' };
  }
  const gekozen = zinnen.slice(0, 3);
  // Een punt van een lijst of een kop krijgt een punt, zodat de stem er even pauzeert.
  const metPauze = gekozen.map((zin, i) =>
    i < gekozen.length - 1 && !/[.!?…:;,]["'”’)\]]*$/.test(zin) ? `${zin}.` : zin);
  return { tekst: metPauze.join(' '), meerOpScherm, melding: null };
}
