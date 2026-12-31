import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { appendAudit, DATA_DIR, db as standaardDb } from './db.ts';

/** Een skill is een map `data/skills/<naam>/SKILL.md` met een kop tussen `---`. */
export const SKILL_MAX_BYTES = 64 * 1024;
export const BEKENDE_RECHTEN = ['bestanden', 'browser', 'mail', 'betalen'] as const;
export type SkillRecht = (typeof BEKENDE_RECHTEN)[number];

export type Skill = {
  id: string;
  naam: string;
  beschrijving: string;
  rechten: SkillRecht[];
  /** Mail en betalen vragen altijd eerst een ja. */
  vraagtJa: boolean;
  aan: boolean;
};

export type GelezenSkill = Omit<Skill, 'aan'>;

export type LeesUitkomst = { skill: Omit<GelezenSkill, 'id'> } | { fout: string };

export type SkillsOpties = {
  map?: string;
  db?: DatabaseSync;
  /** `null` laat het auditlogboek ongemoeid (voor tests zonder data-map). */
  log?: typeof appendAudit | null;
};

export function skillsMap(dataDir = DATA_DIR): string {
  return path.join(dataDir, 'skills');
}

/** Alleen kleine letters, cijfers en streepjes; geen punten of schuine strepen. */
export function normaliseerSkillId(naam: string): string | null {
  const id = String(naam ?? '').trim().toLowerCase();
  return /^[a-z0-9][a-z0-9-]{0,63}$/.test(id) ? id : null;
}

export function leesSkillMd(tekst: string): LeesUitkomst {
  const regels = String(tekst ?? '').replace(/^\uFEFF/, '').split(/\r?\n/);
  if (regels[0]?.trim() !== '---') return { fout: 'geen kop met ---' };
  const eind = regels.findIndex((r, i) => i > 0 && r.trim() === '---');
  if (eind < 0) return { fout: 'kop niet afgesloten met ---' };

  const velden: Record<string, string> = {};
  for (const regel of regels.slice(1, eind)) {
    const m = regel.match(/^([A-Za-z]+)\s*:\s*(.*)$/);
    if (m) velden[m[1].toLowerCase()] = m[2].trim();
  }

  const naam = velden.name ?? '';
  if (!naam) return { fout: 'naam ontbreekt (name)' };
  if (naam.length > 80) return { fout: 'naam is te lang' };
  const beschrijving = (velden.description ?? '').slice(0, 300);

  const rechten: SkillRecht[] = [];
  for (const deel of (velden.rechten ?? '').split(',').map((d) => d.trim().toLowerCase())) {
    if (!deel) continue;
    if (!(BEKENDE_RECHTEN as readonly string[]).includes(deel)) {
      return { fout: `onbekend recht "${deel.slice(0, 30)}"` };
    }
    if (!rechten.includes(deel as SkillRecht)) rechten.push(deel as SkillRecht);
  }

  const vraagtJa = rechten.includes('mail') || rechten.includes('betalen');
  return { skill: { naam, beschrijving, rechten, vraagtJa } };
}

export function leesSkills(map: string): {
  skills: GelezenSkill[];
  overgeslagen: Array<{ id: string; reden: string }>;
} {
  let mappen: string[] = [];
  try {
    mappen = fs
      .readdirSync(map, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort();
  } catch {
    return { skills: [], overgeslagen: [] };
  }

  const skills: GelezenSkill[] = [];
  const overgeslagen: Array<{ id: string; reden: string }> = [];
  const gezienIds = new Set<string>();
  const basis = path.resolve(map);

  for (const naam of mappen) {
    const id = normaliseerSkillId(naam);
    if (!id) {
      overgeslagen.push({ id: naam.slice(0, 40), reden: 'ongeldige mapnaam' });
      continue;
    }
    if (gezienIds.has(id)) {
      overgeslagen.push({ id, reden: 'dubbele skillnaam' });
      continue;
    }
    const bestand = path.resolve(basis, naam, 'SKILL.md');
    if (!bestand.startsWith(basis + path.sep)) {
      overgeslagen.push({ id, reden: 'pad buiten de skills-map' });
      continue;
    }
    let stat: fs.Stats;
    try {
      stat = fs.lstatSync(bestand);
    } catch {
      overgeslagen.push({ id, reden: 'SKILL.md ontbreekt' });
      continue;
    }
    // Een koppeling (symlink) telt niet: alleen een gewoon bestand.
    if (!stat.isFile()) {
      overgeslagen.push({ id, reden: 'SKILL.md is geen gewoon bestand' });
      continue;
    }
    if (stat.size > SKILL_MAX_BYTES) {
      overgeslagen.push({ id, reden: 'SKILL.md is te groot' });
      continue;
    }
    let tekst: string;
    try {
      tekst = fs.readFileSync(bestand, 'utf8');
    } catch {
      overgeslagen.push({ id, reden: 'SKILL.md kon niet gelezen worden' });
      continue;
    }
    const uitkomst = leesSkillMd(tekst);
    if ('fout' in uitkomst) {
      overgeslagen.push({ id, reden: uitkomst.fout });
      continue;
    }
    gezienIds.add(id);
    skills.push({ id, ...uitkomst.skill });
  }

  return { skills, overgeslagen };
}

const tabelKlaar = new WeakSet<DatabaseSync>();

function zorgTabel(db: DatabaseSync): void {
  if (tabelKlaar.has(db)) return;
  db.exec(`
    CREATE TABLE IF NOT EXISTS skills (
      id TEXT PRIMARY KEY,
      aan INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );
  `);
  tabelKlaar.add(db);
}

export function lijstSkills(opties: SkillsOpties = {}): Skill[] {
  const db = opties.db ?? standaardDb;
  zorgTabel(db);
  const { skills } = leesSkills(opties.map ?? skillsMap());
  const rijen = db.prepare('SELECT id, aan FROM skills').all() as Array<{ id: string; aan: number }>;
  const aanMap = new Map(rijen.map((r) => [r.id, r.aan === 1]));
  return skills.map((s) => ({ ...s, aan: aanMap.get(s.id) === true }));
}

export function zetSkillAan(
  idInvoer: string,
  aan: boolean,
  opties: SkillsOpties = {}
):
  | { ok: true; skill: Skill }
  | { ok: false; reden: 'ongeldig' | 'onbekend'; bericht: string } {
  const id = normaliseerSkillId(idInvoer);
  if (!id) return { ok: false, reden: 'ongeldig', bericht: 'Ongeldige skillnaam.' };
  const db = opties.db ?? standaardDb;
  zorgTabel(db);
  const skill = lijstSkills(opties).find((s) => s.id === id);
  if (!skill) return { ok: false, reden: 'onbekend', bericht: `Skill "${id}" bestaat niet.` };

  db.prepare(
    `INSERT INTO skills (id, aan, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET aan = excluded.aan, updated_at = excluded.updated_at`
  ).run(id, aan ? 1 : 0, new Date().toISOString());

  const log = opties.log === undefined ? appendAudit : opties.log;
  if (log) log(aan ? 'skill_aan' : 'skill_uit', 'gebruiker', 'OK', `Skill ${id}`);
  return { ok: true, skill: { ...skill, aan } };
}

/** Voor /api/status en /api/settings: dezelfde skills als /api/skills, in het oude instellingen-formaat. */
export function statusSkills(opties: SkillsOpties = {}): Array<{
  id: string;
  name: string;
  description: string;
  enabled: boolean;
}> {
  return lijstSkills(opties).map((s) => ({
    id: s.id,
    name: s.naam,
    description: s.beschrijving,
    enabled: s.aan,
  }));
}

export const SKILL_INSTRUCTIE_MAX_TEKENS = 6000;

function leesSkillLichaam(map: string, id: string): string {
  const basis = path.resolve(map);
  let mappen: string[] = [];
  try {
    mappen = fs.readdirSync(basis, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
  } catch {
    return '';
  }
  const mapNaam = mappen.find((m) => normaliseerSkillId(m) === id);
  if (!mapNaam) return '';
  const bestand = path.resolve(basis, mapNaam, 'SKILL.md');
  if (!bestand.startsWith(basis + path.sep)) return '';
  try {
    const stat = fs.lstatSync(bestand);
    if (!stat.isFile() || stat.size > SKILL_MAX_BYTES) return '';
    const regels = fs.readFileSync(bestand, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/);
    const eind = regels.findIndex((r, i) => i > 0 && r.trim() === '---');
    if (eind < 0) return '';
    return regels.slice(eind + 1).join('\n').trim();
  } catch {
    return '';
  }
}

/**
 * Bundelt de instructies van alle aangezette skills voor in het gesprek met Lola.
 * Begrensd op SKILL_INSTRUCTIE_MAX_TEKENS; skills met mail/betalen krijgen een harde veiligheidsregel.
 */
export function actieveSkillInstructies(opties: SkillsOpties = {}): {
  tekst: string;
  namen: string[];
  vraagtJa: boolean;
} {
  const map = opties.map ?? skillsMap();
  const actief = lijstSkills(opties).filter((s) => s.aan);
  if (actief.length === 0) return { tekst: '', namen: [], vraagtJa: false };

  const blokken: string[] = [];
  const namen: string[] = [];
  let vraagtJa = false;
  let totaal = 0;

  for (const s of actief) {
    if (s.vraagtJa) vraagtJa = true;
    const lichaam = leesSkillLichaam(map, s.id);
    const inhoud = lichaam || s.beschrijving;
    if (!inhoud) continue;
    const blok = `### Skill: ${s.naam}${s.vraagtJa ? ' (vraagt altijd eerst een ja)' : ''}\n${inhoud}`;
    if (totaal + blok.length > SKILL_INSTRUCTIE_MAX_TEKENS) {
      const rest = SKILL_INSTRUCTIE_MAX_TEKENS - totaal;
      if (rest > 80) {
        blokken.push(blok.slice(0, rest - 1).trimEnd() + '…');
        namen.push(s.naam);
      }
      break;
    }
    blokken.push(blok);
    namen.push(s.naam);
    totaal += blok.length + 2;
  }

  if (blokken.length === 0) return { tekst: '', namen: [], vraagtJa };
  const waarschuwing = vraagtJa
    ? '\nVeiligheidsregel: voor mail of betalen voer je nooit zelf iets uit; vraag altijd eerst om een expliciet ja van de gebruiker.'
    : '';
  return {
    tekst: `Actieve skills van de gebruiker (volg deze waar ze passen bij de vraag):\n${blokken.join('\n\n')}${waarschuwing}`,
    namen,
    vraagtJa,
  };
}
