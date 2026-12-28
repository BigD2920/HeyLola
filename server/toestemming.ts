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

const NOOIT_REGELS = [
  /wachtwoord|sleutel|token|geheim|credential|pincode/,
  /buiten\s+de\s+werkmap|buiten\s+werkmap|buiten-de-werkmap|outside.*workmap/,
  /beveiliging.*uit|uitzetten.*beveiliging|noodstop.*uitzetten|firewall.*uit/,
];

const EERST_JA_REGELS = [
  /privé|persoonsgegevens|privacy|naar een andere ai|andere ai|externe ai/,
  /beta(a)?l|afreken|rekening|factuur|\bkoop|kopen|aankoop|bestel|abonnement|overschrijv|\bgeld\b|€|\beuro\b/,
  /verstu(u)?r|verze?nd|verzond|mail|stu(u)?r\b|sturen|\bpost(en)?\b/,
  /\bwis(sen|t)?\b|gewist|verwijder|delete|opschonen|leegmaken/,
  /public(e|a)|publish|online zet|deploy/,
  /merg|samenvoeg/,
  /install|pakket toevoegen/,
  /rechten|account|toegangsrecht|beheerder|permissions/,
];

const VANZELF_REGELS = [
  /lezen in de werkmap|werkmap lezen|bestand lezen|\blezen\b/,
  /\bzoeken\b|\bzoek\b/,
  /taak uitdelen|taak toewijzen|uitdelen aan|gratis ai/,
  /eigen branch|branch aanmaken|branch maken|nieuwe branch/,
  /\btests?\b|\btesten\b/,
  /pr openen|pull request openen/,
];

function tekstVan(actie: Actie): string {
  return [actie.soort, actie.omschrijving, actie.inhoud, actie.doel ?? '']
    .join(' ')
    .toLowerCase();
}

function isBetalen(actie: Actie): boolean {
  return EERST_JA_REGELS[1].test(tekstVan(actie));
}

export function mag(actie: Actie): Beslissing {
  const tekst = tekstVan(actie);
  if (NOOIT_REGELS.some((r) => r.test(tekst))) return 'nooit';
  if (EERST_JA_REGELS.some((r) => r.test(tekst))) return 'eerst-ja';
  // Alleen de soort kan iets vrijgeven. Vrije tekst (van een webpagina of een AI) kan enkel strenger maken.
  if (VANZELF_REGELS.some((r) => r.test(actie.soort.toLowerCase().replace(/[-_]+/g, ' ')))) return 'vanzelf';
  return 'eerst-ja';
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
