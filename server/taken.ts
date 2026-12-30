import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';

export type TaakStand =
  | 'klaargezet'
  | 'wacht-op-ja'
  | 'bezig'
  | 'nakijken'
  | 'klaar'
  | 'mislukt'
  | 'gestopt';

export interface Taak {
  id: string;
  opdracht: string;
  uitvoerder: string | null;
  nakijker: string | null;
  stand: TaakStand;
  pogingen: number;
  gemaakt: string;
  gewijzigd: string;
  bewijs: string | null;
}

export interface MaakOpties {
  stand?: TaakStand;
  uitvoerder?: string | null;
  nakijker?: string | null;
  bewijs?: string | null;
}

export interface ZetOpties {
  bewijs?: string | null;
  uitvoerder?: string | null;
  nakijker?: string | null;
}

export interface LijstFilter {
  stand?: TaakStand | TaakStand[];
  uitvoerder?: string | null;
  nakijker?: string | null;
}

interface Rij {
  id: string;
  opdracht: string;
  uitvoerder: string | null;
  nakijker: string | null;
  stand: TaakStand;
  pogingen: number;
  herkansingen: number;
  gemaakt: string;
  gewijzigd: string;
  bewijs: string | null;
}

type Uitkomst = { ok: true; taak: Taak } | { ok: false; fout: Error };

const STANDEN: readonly TaakStand[] = [
  'klaargezet',
  'wacht-op-ja',
  'bezig',
  'nakijken',
  'klaar',
  'mislukt',
  'gestopt',
];

const OVERGANGEN: Record<TaakStand, readonly TaakStand[]> = {
  klaargezet: ['bezig', 'wacht-op-ja'],
  'wacht-op-ja': ['bezig', 'gestopt'],
  bezig: ['nakijken', 'mislukt', 'gestopt'],
  nakijken: ['klaar', 'klaargezet'],
  mislukt: ['klaargezet'],
  klaar: [],
  gestopt: [],
};

const MAX_HERKANSINGEN = 2;
const ACHT_MINUTEN = 8 * 60_000;

function nu(): string {
  return new Date().toISOString();
}

function alsTaak(rij: Rij): Taak {
  return {
    id: rij.id,
    opdracht: rij.opdracht,
    uitvoerder: rij.uitvoerder,
    nakijker: rij.nakijker,
    stand: rij.stand,
    pogingen: rij.pogingen,
    gemaakt: rij.gemaakt,
    gewijzigd: rij.gewijzigd,
    bewijs: rij.bewijs,
  };
}

function tekstOfLeeg(waarde: unknown): string | null {
  return typeof waarde === 'string' && waarde.trim().length > 0 ? waarde : null;
}

// Een naam zonder onzichtbare tekens en spaties eromheen, zodat "mimo " en "mimo" dezelfde AI zijn.
function naamOfLeeg(waarde: unknown): string | null {
  return typeof waarde === 'string' ? tekstOfLeeg(waarde.normalize('NFKC').replace(/\p{Cf}/gu, '').trim()) : null;
}

function zelfdeNaam(a: unknown, b: unknown): boolean {
  return (naamOfLeeg(a)?.toLowerCase() ?? null) === (naamOfLeeg(b)?.toLowerCase() ?? null);
}

function controleerVeld(naam: string, waarde: unknown): Error | null {
  if (waarde === undefined || waarde === null) return null;
  if (typeof waarde !== 'string' || waarde.trim().length === 0) {
    return new Error(`${naam} moet een niet-lege tekst of null zijn.`);
  }
  return null;
}

export class Taken {
  private readonly db: DatabaseSync;
  private readonly werkmap: string | null;

  constructor(db: DatabaseSync, werkmap?: string | null) {
    this.db = db;
    this.werkmap = werkmap ?? null;
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS taken (
        id TEXT PRIMARY KEY,
        opdracht TEXT NOT NULL,
        uitvoerder TEXT,
        nakijker TEXT,
        stand TEXT NOT NULL,
        pogingen INTEGER NOT NULL DEFAULT 0,
        herkansingen INTEGER NOT NULL DEFAULT 0,
        gemaakt TEXT NOT NULL,
        gewijzigd TEXT NOT NULL,
        bewijs TEXT
      );

      CREATE TABLE IF NOT EXISTS taken_logboek (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        taak_id TEXT NOT NULL,
        van TEXT,
        naar TEXT NOT NULL,
        actor TEXT NOT NULL,
        besluit TEXT NOT NULL,
        reden TEXT NOT NULL,
        gemaakt TEXT NOT NULL
      );
    `);
  }

  private transactie<T>(werk: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const uitkomst = werk();
      this.db.exec('COMMIT');
      return uitkomst;
    } catch (fout) {
      try {
        this.db.exec('ROLLBACK');
      } catch {
        // de oorspronkelijke fout hieronder is belangrijker
      }
      throw fout;
    }
  }

  private log(taakId: string, van: TaakStand | null, naar: string, actor: string, besluit: string, reden: string) {
    this.db.prepare(
      'INSERT INTO taken_logboek (taak_id, van, naar, actor, besluit, reden, gemaakt) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run(taakId, van, naar, actor, besluit, reden, nu());
  }

  private pasStandToe(rij: Rij, nieuweStand: TaakStand, opties: ZetOpties, actor = 'systeem', reden = 'overgang'): Uitkomst {
    const weiger = (melding: string): Uitkomst => {
      this.log(rij.id, rij.stand, nieuweStand, actor, 'GEWEIGERD', melding);
      return { ok: false, fout: new Error(melding) };
    };

    if (!STANDEN.includes(nieuweStand)) return weiger(`Onbekende stand: ${String(nieuweStand)}`);
    if (!OVERGANGEN[rij.stand].includes(nieuweStand)) {
      return weiger(`Overgang van ${rij.stand} naar ${nieuweStand} is niet toegelaten.`);
    }
    for (const [naam, waarde] of [
      ['uitvoerder', opties.uitvoerder],
      ['nakijker', opties.nakijker],
      ['bewijs', opties.bewijs],
    ] as const) {
      const fout = controleerVeld(naam, waarde);
      if (fout) return weiger(fout.message);
    }

    if ((nieuweStand === 'nakijken' || nieuweStand === 'klaar') && rij.uitvoerder && opties.uitvoerder !== undefined && !zelfdeNaam(opties.uitvoerder, rij.uitvoerder)) {
      return weiger('De uitvoerder kan niet meer wijzigen: zo zou iemand zijn eigen werk kunnen nakijken.');
    }
    let uitvoerder = opties.uitvoerder !== undefined && !zelfdeNaam(opties.uitvoerder, rij.uitvoerder) ? naamOfLeeg(opties.uitvoerder) : rij.uitvoerder;
    let nakijker = opties.nakijker !== undefined ? naamOfLeeg(opties.nakijker) : rij.nakijker;
    let bewijs = opties.bewijs !== undefined ? tekstOfLeeg(opties.bewijs) : rij.bewijs;
    let pogingen = rij.pogingen;
    let herkansingen = rij.herkansingen;

    if (rij.stand === 'mislukt' && nieuweStand === 'klaargezet') {
      if (herkansingen >= MAX_HERKANSINGEN) {
        return weiger(`Mislukte taak gaat hoogstens ${MAX_HERKANSINGEN} keer terug naar klaargezet.`);
      }
      herkansingen += 1;
      uitvoerder = null;
      nakijker = null;
      bewijs = null;
    } else if (nieuweStand === 'klaargezet' && rij.stand === 'nakijken') {
      uitvoerder = null;
      nakijker = null;
      bewijs = null;
    }

    if (nieuweStand === 'bezig') {
      pogingen += 1;
      if (rij.stand === 'klaargezet') {
        nakijker = null;
        bewijs = null;
      }
    } else if (nieuweStand === 'wacht-op-ja') {
      nakijker = null;
      bewijs = null;
    }

    if ((nieuweStand === 'bezig' || nieuweStand === 'nakijken' || nieuweStand === 'klaar') && !naamOfLeeg(uitvoerder)) {
      return weiger(`Een taak kan niet naar ${nieuweStand} zonder uitvoerder.`);
    }
    if (uitvoerder && nakijker && zelfdeNaam(uitvoerder, nakijker)) {
      return weiger('De nakijker mag nooit gelijk zijn aan de uitvoerder.');
    }
    if (nieuweStand === 'klaar') {
      if (!nakijker) return weiger('Een taak kan niet klaar zonder nakijker.');
      if (!bewijs) return weiger('Een taak kan niet klaar zonder bewijs.');
    }

    const gewijzigd = nu();
    this.db.prepare(
      'UPDATE taken SET uitvoerder = ?, nakijker = ?, stand = ?, pogingen = ?, herkansingen = ?, gewijzigd = ?, bewijs = ? WHERE id = ?'
    ).run(uitvoerder, nakijker, nieuweStand, pogingen, herkansingen, gewijzigd, bewijs, rij.id);
    this.log(rij.id, rij.stand, nieuweStand, actor, 'TOEGESTAAN', reden);
    return {
      ok: true,
      taak: {
        id: rij.id,
        opdracht: rij.opdracht,
        uitvoerder,
        nakijker,
        stand: nieuweStand,
        pogingen,
        gemaakt: rij.gemaakt,
        gewijzigd,
        bewijs,
      },
    };
  }

  maak(opdracht: string, opties: MaakOpties = {}): Taak {
    const tekst = tekstOfLeeg(opdracht);
    if (!tekst) throw new Error('Een taak heeft een opdracht nodig.');
    for (const [naam, waarde] of [
      ['uitvoerder', opties.uitvoerder],
      ['nakijker', opties.nakijker],
      ['bewijs', opties.bewijs],
    ] as const) {
      const fout = controleerVeld(naam, waarde);
      if (fout) throw fout;
    }

    if (this.werkmap) {
      try {
        fs.realpathSync(this.werkmap);
      } catch {
        throw new Error(`Werkmap "${this.werkmap}" bestaat niet of is niet toegankelijk.`);
      }
    }

    const id = randomUUID();
    const gemaakt = nu();
    const stand = opties.stand ?? 'klaargezet';
    const rij: Rij = {
      id,
      opdracht: tekst,
      uitvoerder: naamOfLeeg(opties.uitvoerder),
      nakijker: naamOfLeeg(opties.nakijker),
      stand,
      pogingen: 0,
      herkansingen: 0,
      gemaakt,
      gewijzigd: gemaakt,
      bewijs: tekstOfLeeg(opties.bewijs),
    };

    const uitkomst = this.transactie<Uitkomst>(() => {
      this.db.prepare(
        'INSERT INTO taken (id, opdracht, uitvoerder, nakijker, stand, pogingen, herkansingen, gemaakt, gewijzigd, bewijs) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(id, rij.opdracht, rij.uitvoerder, rij.nakijker, 'klaargezet', 0, 0, gemaakt, gemaakt, rij.bewijs);
      this.log(id, null, 'klaargezet', 'systeem', 'AANGEMAAKT', 'taak aangemaakt');
      if (stand === 'klaargezet') return { ok: true, taak: alsTaak(rij) };
      const gezet = this.pasStandToe({ ...rij, stand: 'klaargezet' }, stand, opties, 'systeem', 'taak aangemaakt in gevraagde stand');
      // Geweigerd: de weigering blijft in het logboek, maar er mag geen taak achterblijven die later toch wordt uitgevoerd.
      if (!gezet.ok) this.db.prepare('DELETE FROM taken WHERE id = ?').run(id);
      return gezet;
    });
    if (!uitkomst.ok) throw uitkomst.fout;
    return uitkomst.taak;
  }

  haal(id: string): Taak | null {
    const rij = this.db.prepare('SELECT * FROM taken WHERE id = ?').get(id) as Rij | undefined;
    return rij ? alsTaak(rij) : null;
  }

  lijst(filter: LijstFilter = {}): Taak[] {
    const voorwaarden: string[] = [];
    const waarden: Array<string | null> = [];
    if (filter.stand !== undefined) {
      const standen = Array.isArray(filter.stand) ? filter.stand : [filter.stand];
      if (standen.length === 0) return [];
      voorwaarden.push(`stand IN (${standen.map(() => '?').join(', ')})`);
      waarden.push(...standen);
    }
    if (filter.uitvoerder !== undefined) {
      voorwaarden.push('uitvoerder IS ?');
      waarden.push(filter.uitvoerder);
    }
    if (filter.nakijker !== undefined) {
      voorwaarden.push('nakijker IS ?');
      waarden.push(filter.nakijker);
    }
    const where = voorwaarden.length ? `WHERE ${voorwaarden.join(' AND ')}` : '';
    const rijen = this.db.prepare(`SELECT * FROM taken ${where} ORDER BY rowid ASC`).all(...waarden) as unknown as Rij[];
    return rijen.map(alsTaak);
  }

  zet(id: string, nieuweStand: TaakStand, opties: ZetOpties = {}): Taak {
    const actor = tekstOfLeeg(opties.uitvoerder) ?? tekstOfLeeg(opties.nakijker) ?? 'systeem';
    const uitkomst = this.transactie<Uitkomst>(() => {
      const rij = this.db.prepare('SELECT * FROM taken WHERE id = ?').get(id) as Rij | undefined;
      if (!rij) {
        this.log(id, null, nieuweStand, actor, 'GEWEIGERD', 'Taak niet gevonden.');
        return { ok: false, fout: new Error(`Taak niet gevonden: ${id}`) };
      }
      return this.pasStandToe(rij, nieuweStand, opties, actor);
    });
    if (!uitkomst.ok) throw uitkomst.fout;
    return uitkomst.taak;
  }

  neemVolgende(uitvoerder: string): Taak | null {
    const naam = naamOfLeeg(uitvoerder);
    if (!naam) throw new Error('Een uitvoerder heeft een naam nodig.');
    return this.transactie<Taak | null>(() => {
      const beschikbaar =
        (this.db.prepare(
          "SELECT * FROM taken WHERE stand = 'klaargezet' AND (uitvoerder IS NULL OR uitvoerder != ?) ORDER BY rowid ASC LIMIT 1"
        ).get(naam) as Rij | undefined) ??
        (this.db.prepare("SELECT * FROM taken WHERE stand = 'klaargezet' ORDER BY rowid ASC LIMIT 1").get() as Rij | undefined);
      if (!beschikbaar) return null;
      const uitkomst = this.pasStandToe(beschikbaar, 'bezig', { uitvoerder: naam }, naam, 'taak opgepakt');
      if (!uitkomst.ok) throw uitkomst.fout;
      return uitkomst.taak;
    });
  }

  herstelNaStart(): Taak[] {
    const nu = new Date().toISOString();
    return this.transactie<Taak[]>(() => {
      const rijen = this.db.prepare("SELECT * FROM taken WHERE stand = 'bezig' ORDER BY rowid ASC").all() as unknown as Rij[];
      const hersteld: Taak[] = [];
      for (const rij of rijen) {
        this.db.prepare(
          'UPDATE taken SET stand = ?, uitvoerder = NULL, nakijker = NULL, bewijs = NULL, gewijzigd = ? WHERE id = ?'
        ).run('klaargezet', nu, rij.id);
        this.log(rij.id, 'bezig', 'klaargezet', 'systeem', 'HERSTART', 'Herstel na start: taak bleef bezig bij herstart en wordt opnieuw aangeboden.');
        hersteld.push(this.haal(rij.id)!);
      }
      return hersteld;
    });
  }

  herstelIdleTaken(nu: Date = new Date()): Taak[] {
    const grens = new Date(nu.getTime() - ACHT_MINUTEN).toISOString();
    return this.transactie<Taak[]>(() => {
      const hersteld: Taak[] = [];

      // Alleen 'bezig' taken langer dan 8 minuten zonder teken van leven worden gestopt.
      // 'mislukt' taken worden NIET automatisch gereset — die moeten nagekeken/ergens anders heen.
      const bezigRijen = this.db.prepare(
        "SELECT * FROM taken WHERE stand = 'bezig' AND gewijzigd < ? ORDER BY rowid ASC"
      ).all(grens) as unknown as Rij[];

      for (const rij of bezigRijen) {
        this.db.prepare(
          'UPDATE taken SET stand = ?, uitvoerder = NULL, nakijker = NULL, bewijs = NULL, gewijzigd = ? WHERE id = ?'
        ).run('klaargezet', nu.toISOString(), rij.id);
        this.log(rij.id, 'bezig', 'klaargezet', 'systeem', 'IDLE_HERSTEL', `Taak stond te lang op bezig zonder teken van leven en wordt één keer opnieuw aangeboden.`);
        hersteld.push(this.haal(rij.id)!);
      }

      return hersteld;
    });
  }
}
