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

const VROUWEN = new Set([
  'colette',
  'lisa',
  'fleur',
  'zira',
  'loes',
  'floor',
  'tessa',
  'lotte',
  'jasmijn',
  'janneke',
  'saskia',
  'merel',
  'anke',
  'ellen',
  'marlene',
  'griet',
  'sara',
  'linda',
  'fenna',
  'xenia',
  'dena',
]);

const MANNEN = new Set([
  'frank',
  'maarten',
  'bart',
  'mark',
  'ruben',
  'pieter',
  'david',
  'xander',
  'dennis',
  'willem',
  'hans',
  'arjan',
  'jeroen',
]);

function schoon(waarde: unknown): string {
  return typeof waarde === 'string' ? waarde.trim() : '';
}

function isNederlands(lang: string): boolean {
  return /^nl(?:[-_][a-z0-9]+)?$/i.test(lang.trim());
}

function streekVan(lang: string): 'Vlaams' | 'Nederlands' {
  return /[-_]be$/i.test(lang.trim()) ? 'Vlaams' : 'Nederlands';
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
  for (const stem of stemmen ?? []) {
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
      geluid: stem?.localService ? 'blijft op je pc' : 'gaat via internet',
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
]);

function vervangLinks(tekst: string): string {
  return tekst.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1');
}

function stripMarkdown(tekst: string): string {
  let uit = tekst;
  uit = uit.replace(/```[\s\S]*?```/g, ' ');
  uit = uit.replace(/`[^`]*`/g, ' ');
  uit = uit.replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1'); // afbeeldingen voor links, anders blijft er een uitroepteken staan
  uit = vervangLinks(uit);
  uit = uit.replace(/https?:\/\/\S+/g, ' ');
  uit = uit.replace(/^#{1,6}\s+/gm, '');
  uit = uit.replace(/^\s*(?:[-+*>]\s+|[-*_]{3,}\s*$)/gm, ' ');
  uit = uit.replace(/[*_~>#]+/g, ' ');
  uit = uit.replace(/\s+/g, ' ').trim();
  return uit;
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
  if (ch === '!' || ch === '?') return true;
  if (ch !== '.') return false;
  if (isGetalPunt(tekst, index)) return false;
  if (tekst[index + 1] === '.') return false; // deel van ...

  // pak token vóór de punt
  let start = index - 1;
  while (start >= 0 && !/\s/.test(tekst[start])) start -= 1;
  const token = tekst.slice(start + 1, index + 1);
  if (isAcroniemOfAfkorting(token)) return false;

  // volgende betekenisvolle teken moet einde of hoofdletter/cijfer/openingshaak zijn
  let j = index + 1;
  while (j < tekst.length && /[\s"'”’)\]]/.test(tekst[j])) j += 1;
  if (j >= tekst.length) return true;
  return /[A-ZÀ-Ý0-9("'\[]/.test(tekst[j]);
}

function splitsZinnen(tekst: string): string[] {
  const uit: string[] = [];
  let start = 0;
  for (let i = 0; i < tekst.length; i += 1) {
    if (!eindVanZin(tekst, i)) continue;
    // neem opeenvolgende eindtekens mee (bv !? of ...)
    let end = i + 1;
    while (end < tekst.length && /[.!?]/.test(tekst[end]) && !isGetalPunt(tekst, end)) end += 1;
    const zin = tekst.slice(start, end).trim();
    if (zin) uit.push(zin);
    start = end;
  }
  const rest = tekst.slice(start).trim();
  if (rest) uit.push(rest);
  return uit;
}

export function voorlezen(tekst: string): VoorleesResultaat {
  const schoonTekst = stripMarkdown(schoon(tekst));
  if (!schoonTekst) {
    return { tekst: '', meerOpScherm: false, melding: 'Er is niets om voor te lezen.' };
  }
  const zinnen = splitsZinnen(schoonTekst);
  const geselecteerd = zinnen.slice(0, 3);
  return {
    tekst: geselecteerd.join(' ').trim(),
    meerOpScherm: zinnen.length > 3,
    melding: null,
  };
}
