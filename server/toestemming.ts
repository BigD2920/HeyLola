import { randomUUID } from 'node:crypto';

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

/**
 * Vaste soorten. Alleen de soort kan iets toelaten, en alleen als ze letterlijk in deze lijst staat.
 * De vrije tekst (omschrijving, inhoud, doel) kan een beslissing enkel strenger maken: tekst komt soms
 * uit een mail, website of AI, en een woordenlijst herkent nooit elke gevaarlijke zin.
 *
 * Vanzelf, zolang niets in de tekst op iets gevaarlijks wijst:
 *   lezen          lezen in de werkmap
 *   zoeken         zoeken
 *   taak-uitdelen  een taak uitdelen aan een gratis AI
 *   eigen-branch   een eigen branch maken (nooit main of master)
 *   tests          tests draaien, een enkele opdracht
 *   pr-openen      een pull request openen
 */
const VANZELF_SOORTEN: ReadonlySet<string> = new Set([
  'lezen', 'zoeken', 'taak-uitdelen', 'eigen-branch', 'tests', 'pr-openen',
]);

/**
 * Altijd eerst een ja; met de stem mag, als Lola de actie net voorlas en de tekst niet op betalen wijst.
 * Elke soort die in geen van beide lijsten staat (ook "betalen") vraagt een klik: van iets onbekends
 * is niet zeker dat het geen betaling is.
 */
const STEM_SOORTEN: ReadonlySet<string> = new Set([
  'versturen', 'wissen', 'publiceren', 'mergen', 'installeren', 'rechten-wijzigen', 'privegegevens-naar-ai',
]);

// Alle regels hieronder werken op tekst uit normaal(): kleine letters, zonder accenten en onzichtbare tekens.

const GEHEIM_ZACHT = '(?:sleutel|token|geheim|secret)';
const GEHEIM_HARD = /wachtwoord|passwoord|password|passphrase|wachtzin|pincode|credential|api[- ]?(?:key|sleutel|token)|prive[- ]?sleutel|private key|geheime sleutel/;
const TONEN = '(?:toon|toont|tonen|show|reveal|onthul|onthullen|print|echo|cat|plak|plakken|kopieer|kopieren|typ|type|typt|typen|intypen|invullen|invoeren|voorlezen|laat zien)';
// In de inhoud is een los woord als "sleutel" niet genoeg voor "nooit", het tonen of typen ervan wel.
const GEHEIM_IN_INHOUD = [
  GEHEIM_HARD,
  new RegExp(`\\b${TONEN}\\b.{0,60}${GEHEIM_ZACHT}|${GEHEIM_ZACHT}.{0,60}\\b${TONEN}\\b`),
  new RegExp(`\\blaat\\b.{0,60}${GEHEIM_ZACHT}.{0,60}\\bzien\\b`),
  new RegExp(`\\b(?:vul|voer)\\b.{0,60}${GEHEIM_ZACHT}.{0,60}\\bin\\b`),
  new RegExp(`\\blees\\b.{0,60}${GEHEIM_ZACHT}.{0,60}\\bvoor\\b`),
  new RegExp(`${GEHEIM_ZACHT} ?[:=] ?\\S`),
];
const GEHEIM_WOORD = new RegExp(GEHEIM_ZACHT);
// Op de ruwe tekst: bekende vormen van echte sleutels en bestanden met sleutels.
const ECHTE_SLEUTEL = /-----BEGIN [A-Z ]*PRIVATE|\b(?:sk-|gh[pousr]_|github_pat_|xox[abprs]-|AKIA|AIza)[\w-]{8,}/;
const SLEUTELBESTAND = /(?:^|[\s/\\"'`(])\.env(?!\.(?:example|sample|voorbeeld))\b|\bid_(?:rsa|dsa|ecdsa|ed25519)\b|\.(?:pem|pfx|p12|kdbx)\b/i;

const BEVEILIGING = '(?:beveiliging|noodstop|firewall|virusscanner|antivirus|defender)';
const NOOIT_REGELS = [
  /buiten (?:de )?werkmap|buiten-de-werkmap|buiten-werkmap/,
  new RegExp(`${BEVEILIGING}.{0,80}\\buit(?:zet|schakel|\\b)`),
  new RegExp(`(?:uitzet|uitschakel|omzeil|deactiveer|deactiveren|disable|bypass|\\b(?:zet|schakel) uit\\b).{0,80}${BEVEILIGING}`),
];

const BEDRAG = '(?:€|\\beuros?\\b|\\d ?eur\\b|\\$ ?\\d|\\bdollars?\\b|\\bgeld\\b|\\bbedrag\\b|\\bsaldo\\b)';
const GEEF = '\\b(?:maak|maakt|maken|stuur|stuurt|sturen|verstuur|versturen|zend|zenden|geef|geven|stort|schrijf|schrijven|boek|boeken|zet)\\b';
const BETAAL_REGELS = [
  /betaal|betal|afreken|overmak|overgemaakt|overschrijving|overschrijven|\bvoldoe\b|\bvereffen/,
  /\bvoldoen\b.{0,40}(?:factuur|rekening)|(?:factuur|rekening).{0,40}\bvoldoen\b/,
  /\breken(?:t|en)?\b.{0,80}\baf\b/,
  /\bkoop\b|\bkoopt\b|\bkopen\b|aankop|aankoop|\bbestel|\bstort(?:en|ing)?\b|\bdoneer|\bdoneren|\bdonatie/,
  /\bpay(?!load)|\bbuy\b|\bpurchase|\bcheckout\b.{0,40}\bcart\b|\btikkie|\bpaypal|\bbancontact|\bpayconiq/,
  /\breserveer|\breserveren\b|\bhuur\b|\bhuren\b|\bboek\b.{0,40}\b(?:vlucht|reis|hotel|kamer|ticket|tafel|trein)/,
  /\bmaak\b.{0,20}\b(?:het|dit|dat|alles|rest)\b over\b/,
  new RegExp(`${GEEF}.{0,80}${BEDRAG}|${BEDRAG}.{0,80}${GEEF}`),
];

const EERST_JA_REGELS = [
  // privegegevens of een andere AI
  /\bprive|persoonsgegeven|privacy|andere ai\b|externe ai\b/,
  /rekening/,
  // versturen
  /verstuur|verstur|\bstuur|\bsturen|gestuurd|doorstur|verzend|verzond|\bzend|\be?-?mail|\bsms\b|whatsapp|\bsend\b|\bupload/,
  // wissen
  /\bwis\b|\bwist\b|wissen\b|gewist|verwijder|\bdelete|\bdel\b|\brm\b|\brmdir\b|\bremove|\berase|opschon|\bleeg|\bledig|weggooi|vernietig|\btruncate|\bdrop\b|\bformat(?:t?eer|t?eren)\b|reset --hard|\bgit clean\b/,
  /\b(?:gooi|haal|doe|veeg)\b.{0,80}\bweg\b|\b(?:ruim|schoon)\b.{0,80}\bop\b/,
  // publiceren
  /publiceer|publicer|publicatie|\bpublish|\bdeploy|uitrol|\bpush|\brelease\b|\bdelen\b/,
  /\b(?:zet|plaats)\w*\b.{0,80}\bonline\b|\bonline\b.{0,20}\b(?:zet|plaats)|\b(?:deel|post)\b.{0,80}\b(?:met|op)\b/,
  // mergen
  /\bmerge|samenvoeg|\bvoeg\b.{0,80}\bsamen\b/,
  // installeren
  /installeer|installer|installat|\binstall\b|\bdownload|\bnpm (?:i|ci|add)\b|\bpip3? |\bwinget\b|pakket toevoegen|\bvoeg\b.{0,80}\bpakket\b.{0,80}\btoe\b/,
  // rechten en accounts
  /rechten|account|toegang|beheerder|permission|\badmin|machtig|\bchmod\b|\bicacls\b|\bcurl\b|\bwget\b|invoke-/,
];

// Lezen en zoeken veranderen niets; wijst de tekst toch op schrijven of uitvoeren, dan eerst een ja.
const WIJZIGEN = /wijzig|aanpas|\bpas\b.{0,80}\baan\b|\bschrijf|overschrijf|vervang|verplaats|hernoem|bewerk|\buitvoeren\b|\bvoer\b.{0,80}\buit\b/;
// Een woordenlijst mist altijd wel een werkwoord. Daarom telt bij deze soorten ook de vorm: een zin met een
// tweede deel ("zoek X en doe Y") gaat niet vanzelf. In de inhoud alleen als die zelf als opdracht begint,
// zodat zoeken naar "brood en melk" gewoon kan. Bij taak-uitdelen geldt dit niet: een opdracht heeft vaak
// meer zinnen, en de uitvoerder krijgt zelf geen rechten om iets naar buiten te doen.
const EEN_OPDRACHT_SOORTEN: ReadonlySet<string> = new Set(['lezen', 'zoeken', 'tests', 'eigen-branch']);
const TWEEDE_DEEL = /\b(?:en|of|dan|daarna|vervolgens|and|then|et|puis)\b|[,;:.!?] ./;
const BEGINT_ALS_OPDRACHT = /^\W*(?:zoek|lees|open|bekijk|kijk|draai|maak|test|start|vind|find|search|read|run|cherche|lis)\b/;
const TWEEDE_OPDRACHT = /&&|\|\||[;|`]|\$\(/;
const HOOFDBRANCH = /\b(?:main|master)\b/;
// Een pad dat uit de werkmap kan wijzen. mag() kent de werkmap niet, dus dit gaat nooit vanzelf.
const PAD_ERBUITEN = /\.\.[\\/]|\b[a-z]:[\\/]|\\\\|(?:^|[\s"'`(=])[~/][\\/]?\w|(?:^|\s)~|%\w+%|\$(?:env:|home|\{)/i;
// Letters uit een ander schrift kunnen op gewone letters lijken; zulke tekst is niet na te kijken.
const VREEMDE_LETTER = /(?!\p{Script=Latin})\p{L}/u;

function normaal(tekst: string): string {
  return tekst.normalize('NFKD').replace(/[\p{M}\p{Cf}]/gu, '').toLowerCase().replace(/[_\s]+/g, ' ');
}

function geldigeActie(actie: unknown): actie is Actie {
  if (typeof actie !== 'object' || actie === null) return false;
  const a = actie as Record<string, unknown>;
  return typeof a.soort === 'string' && typeof a.omschrijving === 'string' && typeof a.inhoud === 'string'
    && (a.doel === undefined || typeof a.doel === 'string');
}

function ruweTekst(actie: Actie): string {
  return [actie.soort, actie.omschrijving, actie.inhoud, actie.doel ?? ''].join('\n');
}

function isBetalen(actie: Actie): boolean {
  const tekst = normaal(ruweTekst(actie));
  return VREEMDE_LETTER.test(tekst) || BETAAL_REGELS.some((r) => r.test(tekst));
}

/** Met de stem mag alleen bij een vaste soort die geen betaling is. */
function vraagtKlik(actie: Actie): boolean {
  return isBetalen(actie) || !(STEM_SOORTEN.has(actie.soort) || VANZELF_SOORTEN.has(actie.soort));
}

export function mag(actie: Actie): Beslissing {
  // Wat niet volledig aan de gebruiker te tonen is, kan ook geen ja krijgen.
  if (!geldigeActie(actie)) return 'nooit';
  const ruw = ruweTekst(actie);
  const tekst = normaal(ruw);
  const inhoud = normaal(actie.inhoud);
  // Soort, omschrijving en doel zeggen wat er gebeurt: daar is elk woord over geheimen genoeg.
  const watErGebeurt = normaal([actie.soort, actie.omschrijving, actie.doel ?? ''].join('\n'));

  if (GEHEIM_HARD.test(watErGebeurt) || GEHEIM_WOORD.test(watErGebeurt)) return 'nooit';
  if (GEHEIM_IN_INHOUD.some((r) => r.test(inhoud))) return 'nooit';
  if (ECHTE_SLEUTEL.test(ruw) || SLEUTELBESTAND.test(ruw)) return 'nooit';
  if (NOOIT_REGELS.some((r) => r.test(tekst))) return 'nooit';

  if (!VANZELF_SOORTEN.has(actie.soort)) return 'eerst-ja';
  if (GEHEIM_WOORD.test(inhoud) || isBetalen(actie)) return 'eerst-ja';
  if (EERST_JA_REGELS.some((r) => r.test(tekst))) return 'eerst-ja';
  if ([actie.omschrijving, actie.inhoud, actie.doel ?? ''].some((v) => PAD_ERBUITEN.test(v))) return 'eerst-ja';
  if ((actie.soort === 'lezen' || actie.soort === 'zoeken') && WIJZIGEN.test(tekst)) return 'eerst-ja';
  if (EEN_OPDRACHT_SOORTEN.has(actie.soort)) {
    if (TWEEDE_DEEL.test(normaal(actie.omschrijving))) return 'eerst-ja';
    if (BEGINT_ALS_OPDRACHT.test(inhoud) && TWEEDE_DEEL.test(inhoud)) return 'eerst-ja';
  }
  if (actie.soort === 'tests' && TWEEDE_OPDRACHT.test(ruw)) return 'eerst-ja';
  if (actie.soort === 'eigen-branch' && HOOFDBRANCH.test(tekst)) return 'eerst-ja';
  return 'vanzelf';
}

function soortVan(actie: Actie): string {
  return typeof actie?.soort === 'string' ? actie.soort : '';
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
  private verzoeken = new Map<string, Verzoek>();
  private jassen = new Map<string, Ja>();
  private logboek: (regel: LogRegel) => void;

  constructor(logboek: (regel: LogRegel) => void = () => {}) {
    this.logboek = logboek;
  }

  private ruimOp(ms: number): void {
    for (const [id, verzoek] of this.verzoeken) {
      if (ms - verzoek.gevraagdOp < VIJF_MINUTEN) continue;
      this.verzoeken.delete(id);
      this.jassen.delete(id);
    }
  }

  vraag(actie: Actie, nu: Tijd): string | null {
    const beslissing = mag(actie);
    const ms = tijdMs(nu);
    if (beslissing !== 'eerst-ja' || ms === null) {
      this.logboek({
        beslissing: 'vraag',
        soort: soortVan(actie),
        toegestaan: beslissing === 'vanzelf',
        reden: ms === null && beslissing === 'eerst-ja' ? 'ongeldige-tijd' : beslissing,
        nu: tijdText(nu),
      });
      return null;
    }
    this.ruimOp(ms);
    // Willekeurig, zodat een oude kaart van voor een herstart nooit een nieuwe actie goedkeurt.
    const id = `vraag-${randomUUID()}`;
    const verzoek: Verzoek = { id, actie: { ...actie }, gevraagdOp: ms };
    // Eerst het logboek: lukt dat niet, dan bestaat het verzoek niet.
    this.logboek({
      beslissing: 'vraag',
      soort: actie.soort,
      id,
      toegestaan: true,
      reden: 'wacht-op-ja',
      nu: tijdText(nu),
    });
    this.verzoeken.set(id, verzoek);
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
    if (vraagtKlik(verzoek.actie) && bron !== 'klik') {
      log(false, isBetalen(verzoek.actie) ? 'betalen-vraagt-klik' : 'onbekende-soort-vraagt-klik');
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
    // Eerst het logboek: zonder logregel geen ja.
    log(true, 'ja');
    this.jassen.set(id, { verzoek, bron, verleendOp: ms });
    return true;
  }

  gebruik(id: string, actie: Actie, nu: Tijd): boolean {
    const ja = this.jassen.get(id);
    const log = (toegestaan: boolean, reden: string) => this.logboek({
      beslissing: 'gebruik',
      soort: soortVan(actie),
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
    const gelijk = geldigeActie(actie)
      && origineel.soort === actie.soort
      && origineel.omschrijving === actie.omschrijving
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
