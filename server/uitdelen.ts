import { execFileSync, execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { Taken, type Taak } from './taken.ts';
import { type Programma } from './programma.ts';
import { nakijk, type TestResultaat, type Wijziging } from './nakijken.ts';

const MAX_HERKANSINGEN = 2;
const OPDRACHT_BESTAND = 'opdracht.txt';

export type Uitkomst =
  | { soort: 'geslaagd'; taakId: string; bewijs: string }
  | { soort: 'nakijk-afgewezen'; taakId: string; problemen: string[] }
  | { soort: 'program-fout'; taakId: string; melding: string }
  | { soort: 'herkansing-mislukt'; taakId: string; reden: string }
  | { soort: 'gestopt'; taakId: string | null }
  | { soort: 'naar-andere-ai'; taakId: string; reden: string };

export interface GitBewerkingen {
  maakBranch(branch: string): Promise<void>;
  maakWorktree(pad: string, branch: string): Promise<void>;
  verwijderWorktree(pad: string): Promise<void>;
  commitInWorktree(pad: string, bericht: string): Promise<void>;
}

export interface UitdelenOpties {
  db: DatabaseSync;
  uitvoerder: string;
  nakijker: string;
  programma: Programma;
  git?: GitBewerkingen;
  werkmap: string;
  tijdslimietMs?: number;
  voerTestenUit?: (map: string) => Promise<TestResultaat[]>;
}

function genummerdeLijst(problemen: string[]): string {
  const regels = problemen.map((p, i) => `${i + 1}. ${p}`);
  return `De vorige poging is afgewezen. Los deze problemen op:\n${regels.join('\n')}`;
}

export class Uitdelen {
  private readonly taken: Taken;
  private readonly uitvoerder: string;
  private readonly nakijker: string;
  private readonly programma: Programma;
  private readonly git: GitBewerkingen;
  private readonly werkmap: string;
  private readonly tijdslimietMs: number;
  private readonly voerTestenUit: (map: string) => Promise<TestResultaat[]>;
  private gestopt = false;

  constructor(opties: UitdelenOpties) {
    this.taken = new Taken(opties.db, opties.werkmap);
    this.uitvoerder = opties.uitvoerder;
    this.nakijker = opties.nakijker;
    this.programma = opties.programma;
    this.git = opties.git ?? this.echteGit();
    this.werkmap = opties.werkmap;
    this.tijdslimietMs = opties.tijdslimietMs ?? 120_000;
    this.voerTestenUit = opties.voerTestenUit ?? ((map) => this.standaardTesten(map));
  }

  private echteGit(): GitBewerkingen {
    const userArgs = ['-c', 'user.email=lola@lokaal', '-c', 'user.name=lola'];
    return {
      maakBranch: async (branch: string) => {
        execFileSync('git', [...userArgs, 'branch', branch], { cwd: this.werkmap, stdio: 'pipe' });
      },
      maakWorktree: async (pad: string, branch: string) => {
        execFileSync('git', ['worktree', 'add', '--force', pad, branch], { cwd: this.werkmap, stdio: 'pipe' });
      },
      verwijderWorktree: async (pad: string) => {
        try {
          execFileSync('git', ['worktree', 'remove', '--force', pad], { cwd: this.werkmap, stdio: 'pipe' });
        } catch {}
        try {
          fs.rmSync(pad, { recursive: true, force: true });
        } catch {}
      },
      commitInWorktree: async (pad: string, bericht: string) => {
        execFileSync('git', ['add', '-A'], { cwd: pad, stdio: 'pipe' });
        execFileSync('git', [...userArgs, 'commit', '-m', bericht], { cwd: pad, stdio: 'pipe' });
      },
    };
  }

  private async standaardTesten(map: string): Promise<TestResultaat[]> {
    try {
      const uitvoer = execSync('npx tsx --test --test-reporter=tap "tests/*.test.ts"', {
        cwd: map,
        stdio: 'pipe',
        encoding: 'utf8',
        timeout: this.tijdslimietMs,
      });
      return this.parseTap(uitvoer);
    } catch {
      return [{ testNaam: 'testen', geslaagd: false, overgeslagen: false, heeftAsserties: true }];
    }
  }

  private parseTap(uitvoer: string): TestResultaat[] {
    const testen: TestResultaat[] = [];
    const regels = String(uitvoer).split(/\r?\n/);
    for (const regel of regels) {
      const m = regel.match(/^(?:not\s+)?ok\b(.*)$/);
      if (!m) continue;
      const geslaagd = !regel.startsWith('not ok');
      const naam = m[1].replace(/^\s+/, '').replace(/\s+#.*$/, '').trim() || 'test';
      testen.push({ testNaam: naam, geslaagd, overgeslagen: regel.includes('# skip'), heeftAsserties: true });
    }
    return testen;
  }

  async stop(): Promise<void> {
    this.gestopt = true;
  }

  async verwerkVolgendeTaak(): Promise<Uitkomst> {
    if (this.gestopt) return { soort: 'gestopt', taakId: null };

    const taak = this.taken.neemVolgende(this.uitvoerder);
    if (!taak) return { soort: 'gestopt', taakId: null };

    return this.verwerkTaak(taak);
  }

  /** Verwerk een specifieke taak: maak worktree/branch, schrijf opdrachtbestand, voer programma uit. */
  async verwerkTaak(taak: Taak): Promise<Uitkomst> {
    const branch = `ai/${this.uitvoerder}/${taak.id}`;
    const worktreePad = path.join(this.werkmap, `.wt-${taak.id}`);
    let schoongemaakt = false;
    const schoon = async (): Promise<void> => {
      if (schoongemaakt) return;
      schoongemaakt = true;
      await this.git.verwijderWorktree(worktreePad).catch(() => {});
    };

    try {
      await this.git.maakBranch(branch);
      await this.git.maakWorktree(worktreePad, branch);

      fs.writeFileSync(path.join(worktreePad, OPDRACHT_BESTAND), taak.opdracht, 'utf8');

      const vasteZin = `Voer de opdracht uit die in het bestand ${OPDRACHT_BESTAND} staat.`;
      let poging = 0;
      let problemen: string[] = [];

      while (poging <= MAX_HERKANSINGEN) {
        if (this.gestopt) {
          await schoon();
          return { soort: 'gestopt', taakId: taak.id };
        }

        const tekst = poging === 0 ? vasteZin : genummerdeLijst(problemen);
        const antwoord = await this.programma.vraag(tekst, {
          tijdslimietMs: this.tijdslimietMs,
          map: worktreePad,
          stop: new AbortController().signal,
        });

        if (this.gestopt) {
          await schoon();
          return { soort: 'gestopt', taakId: taak.id };
        }

        if (antwoord.soort !== 'antwoord') {
          await schoon();
          await this.taken.zet(taak.id, 'mislukt');
          const melding = antwoord.soort === 'fout' ? antwoord.melding : 'programma stopte zonder antwoord';
          return { soort: 'program-fout', taakId: taak.id, melding };
        }

        const wijzigingen = this.leesWijzigingen(worktreePad);
        const testen = await this.voerTestenUit(worktreePad);
        const resultaat = nakijk(wijzigingen, { testen, werkmap: worktreePad });

        if (resultaat.toegestaan) {
          await this.git.commitInWorktree(worktreePad, `Taak ${taak.id}: ${taak.opdracht}`);
          await this.taken.zet(taak.id, 'nakijken', { nakijker: this.nakijker });
          await this.taken.zet(taak.id, 'klaar', { bewijs: 'tests groen en automatisch nagekeken' });
          await schoon();
          return { soort: 'geslaagd', taakId: taak.id, bewijs: 'tests groen en automatisch nagekeken' };
        }

        problemen = resultaat.problemen;
        poging++;
        if (poging > MAX_HERKANSINGEN) break;
      }

      await schoon();
      await this.taken.zet(taak.id, 'mislukt');
      let teruggezet = false;
      try {
        await this.taken.zet(taak.id, 'klaargezet');
        teruggezet = true;
      } catch {}
      return {
        soort: teruggezet ? 'naar-andere-ai' : 'herkansing-mislukt',
        taakId: taak.id,
        reden: problemen.join('; '),
      };
    } catch (err) {
      await schoon();
      try {
        await this.taken.zet(taak.id, 'mislukt');
      } catch {}
      return {
        soort: 'program-fout',
        taakId: taak.id,
        melding: err instanceof Error ? err.message : String(err),
      };
    }
  }

  private leesWijzigingen(worktreePad: string): Wijziging[] {
    const wijzigingen: Wijziging[] = [];
    if (!fs.existsSync(worktreePad)) return wijzigingen;
    let werkEcht: string;
    try {
      werkEcht = fs.realpathSync(worktreePad);
    } catch {
      return wijzigingen;
    }
    for (const entry of fs.readdirSync(worktreePad, { recursive: true })) {
      const fullPath = path.join(worktreePad, String(entry));
      try {
        const stat = fs.statSync(fullPath);
        if (!stat.isFile()) continue;
        const echt = fs.realpathSync(fullPath);
        const relatief = path.relative(werkEcht, echt);
        if (relatief.startsWith('..') || path.isAbsolute(relatief)) continue;
        const relPath = path.relative(worktreePad, fullPath);
        const segmenten = relPath.split(path.sep);
        if (segmenten.some((s) => s.startsWith('.'))) continue;
        if (relPath === OPDRACHT_BESTAND) continue;
        const inhoud = fs.readFileSync(fullPath, 'utf8');
        wijzigingen.push({ pad: relPath, inhoud });
      } catch {}
    }
    return wijzigingen;
  }
}
