import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { Taken } from './taken.ts';
import { type Programma } from './programma.ts';
import { echtPadBinnenWerkmap, padBinnenWerkmap } from './toestemming.ts';
import { nakijk, type TestResultaat, type Wijziging } from './nakijken.ts';

/**
 * Pas opzoeken als er echt getest wordt: in de gebundelde versie van de installer
 * bestaat import.meta.resolve niet en zit tsx niet mee. Dan strippt Node zelf de types.
 */
function typescriptVlaggen(): string[] {
  try {
    return ['--import', import.meta.resolve('tsx')];
  } catch {
    return ['--experimental-strip-types'];
  }
}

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
  stop?: AbortSignal;
}

function genummerdeLijst(problemen: string[]): string {
  const regels = problemen.map((p, i) => `${i + 1}. ${p}`);
  return `De vorige poging is afgewezen. Los deze problemen op:\n${regels.join('\n')}`;
}

function parseTap(uitvoer: string): TestResultaat[] {
  const testen: TestResultaat[] = [];
  for (const regel of String(uitvoer).split(/\r?\n/)) {
    const m = regel.match(/^(?:not\s+)?ok\b(.*)$/);
    if (!m) continue;
    const geslaagd = !regel.startsWith('not ok');
    const naam = m[1].replace(/^\s+\d+\s+-\s+/, '').replace(/^\s+/, '').replace(/\s+#.*$/, '').trim() || 'test';
    testen.push({ testNaam: naam, geslaagd, overgeslagen: regel.includes('# skip'), heeftAsserties: true });
  }
  return testen;
}

export function draaiTestenInMap(map: string): Promise<TestResultaat[]> {
  const geweigerd = (): TestResultaat[] => [
    { testNaam: 'testen', geslaagd: false, overgeslagen: false, heeftAsserties: true },
  ];
  try {
    const mapEcht = fs.realpathSync(map);
    if (!padBinnenWerkmap('tests', mapEcht)) return Promise.resolve(geweigerd());
    const mapTests = path.join(mapEcht, 'tests');
    const bestanden: string[] = [];
    for (const naam of fs.existsSync(mapTests) ? fs.readdirSync(mapTests) : []) {
      if (!naam.endsWith('.test.ts')) continue;
      const echt = echtPadBinnenWerkmap(path.join('tests', naam), mapEcht);
      if (!echt || !padBinnenWerkmap(path.relative(mapEcht, echt), mapEcht)) return Promise.resolve(geweigerd());
      bestanden.push(echt);
    }
    if (bestanden.length === 0) return Promise.resolve([]);
    const omgeving = { ...process.env };
    delete omgeving.NODE_OPTIONS;
    delete omgeving.NODE_TEST_CONTEXT;
    const uitvoer = execFileSync(process.execPath, [...typescriptVlaggen(), '--test', '--test-reporter=tap', ...bestanden], {
      cwd: mapEcht,
      env: omgeving,
      stdio: 'pipe',
      encoding: 'utf8',
      timeout: 120_000,
    });
    return Promise.resolve(parseTap(uitvoer));
  } catch {
    return Promise.resolve(geweigerd());
  }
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
  private readonly abortController = new AbortController();
  private gestopt = false;

  constructor(opties: UitdelenOpties) {
    this.taken = new Taken(opties.db);
    this.uitvoerder = opties.uitvoerder;
    this.nakijker = opties.nakijker;
    this.programma = opties.programma;
    this.git = opties.git ?? this.echteGit();
    this.werkmap = opties.werkmap;
    this.tijdslimietMs = opties.tijdslimietMs ?? 120_000;
    this.voerTestenUit = opties.voerTestenUit ?? draaiTestenInMap;
    if (opties.stop) {
      if (opties.stop.aborted) this.abortController.abort();
      else opties.stop.addEventListener('abort', () => this.abortController.abort(), { once: true });
    }
  }

  private echteGit(): GitBewerkingen {
    const userArgs = ['-c', 'user.email=lola@lokaal', '-c', 'user.name=lola'];
    return {
      maakBranch: async (branch: string) => {
        try {
          execFileSync('git', ['show-ref', '--verify', '--quiet', `refs/heads/${branch}`], {
            cwd: this.werkmap,
            stdio: 'pipe',
          });
          return;
        } catch {}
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
          if (fs.lstatSync(pad).isSymbolicLink()) fs.unlinkSync(pad);
          else fs.rmSync(pad, { recursive: true, force: true });
        } catch {}
      },
      commitInWorktree: async (pad: string, bericht: string) => {
        execFileSync('git', ['add', '-A'], { cwd: pad, stdio: 'pipe' });
        execFileSync('git', [...userArgs, 'commit', '-m', bericht], { cwd: pad, stdio: 'pipe' });
      },
    };
  }

  async stop(): Promise<void> {
    this.gestopt = true;
    this.abortController.abort();
  }

  async verwerkVolgendeTaak(taakId?: string): Promise<Uitkomst> {
    if (this.gestopt) return { soort: 'gestopt', taakId: null };

    const taak = this.taken.neemVolgende(this.uitvoerder, taakId);
    if (!taak) return { soort: 'gestopt', taakId: null };

    const branch = `ai/${this.uitvoerder}/${taak.id}`;
    const worktreePad = path.join(this.werkmap, `.wt-${taak.id}`);
    let gitGestart = false;
    let schoongemaakt = false;
    const schoon = async (): Promise<void> => {
      if (schoongemaakt) return;
      schoongemaakt = true;
      try {
        if (fs.lstatSync(worktreePad).isSymbolicLink()) {
          fs.unlinkSync(worktreePad);
          return;
        }
      } catch {}
      await this.git.verwijderWorktree(worktreePad).catch(() => {});
    };

    const weigerBuiten = async (): Promise<Uitkomst> => {
      if (gitGestart) await schoon();
      await this.taken.zet(taak.id, 'mislukt');
      return { soort: 'program-fout', taakId: taak.id, melding: 'Pad buiten de werkmap geweigerd.' };
    };

    try {
      const werkEcht = fs.realpathSync(this.werkmap);
      const werkRel = path.relative(this.werkmap, worktreePad);
      const voorEcht = echtPadBinnenWerkmap(werkRel, this.werkmap);
      const relatiefNaarWerkmap = voorEcht ? path.relative(werkEcht, voorEcht) : '';
      if (!voorEcht || (relatiefNaarWerkmap !== '' && !padBinnenWerkmap(relatiefNaarWerkmap, werkEcht))) {
        return await weigerBuiten();
      }
      gitGestart = true;
      await this.git.maakBranch(branch);
      await this.git.maakWorktree(worktreePad, branch);

      const worktreeEcht = echtPadBinnenWerkmap(werkRel, this.werkmap);
      if (!worktreeEcht || werkEcht === worktreeEcht
        || !padBinnenWerkmap(path.relative(werkEcht, worktreeEcht), werkEcht)
        || !padBinnenWerkmap(OPDRACHT_BESTAND, worktreeEcht)) {
        return await weigerBuiten();
      }
      fs.writeFileSync(path.join(worktreeEcht, OPDRACHT_BESTAND), taak.opdracht, 'utf8');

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
          map: worktreeEcht,
          stop: this.abortController.signal,
        });

        if (this.gestopt || antwoord.soort === 'gestopt') {
          await schoon();
          try {
            const huidig = this.taken.haal(taak.id);
            if (huidig && (huidig.stand === 'bezig' || huidig.stand === 'wacht-op-ja')) {
              await this.taken.zet(taak.id, 'gestopt');
            }
          } catch {}
          return { soort: 'gestopt', taakId: taak.id };
        }

        if (antwoord.soort !== 'antwoord') {
          await schoon();
          await this.taken.zet(taak.id, 'mislukt');
          const melding = antwoord.soort === 'fout' ? antwoord.melding : 'programma stopte zonder antwoord';
          return { soort: 'program-fout', taakId: taak.id, melding };
        }

        const wijzigingen = this.leesWijzigingen(worktreeEcht);
        const testen = await this.voerTestenUit(worktreeEcht);
        const resultaat = nakijk(wijzigingen, { testen, werkmap: worktreeEcht });

        if (resultaat.toegestaan) {
          await this.git.commitInWorktree(worktreeEcht, `Taak ${taak.id}: ${taak.opdracht}`);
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

  private leesWijzigingen(worktreeEcht: string): Wijziging[] {
    const wijzigingen: Wijziging[] = [];
    let basis: string;
    try {
      basis = fs.realpathSync(worktreeEcht);
    } catch {
      return wijzigingen;
    }
    for (const entry of fs.readdirSync(basis, { recursive: true })) {
      const relPath = path.relative(basis, path.join(basis, String(entry))).split(path.sep).join('/');
      if (!padBinnenWerkmap(relPath, basis)) continue;
      const segmenten = relPath.split('/');
      if (segmenten.some((s) => s.startsWith('.'))) continue;
      if (relPath === OPDRACHT_BESTAND) continue;
      const fullPath = path.join(basis, relPath);
      try {
        if (!fs.statSync(fullPath).isFile()) continue;
        const inhoud = fs.readFileSync(fullPath, 'utf8');
        wijzigingen.push({ pad: relPath, inhoud });
      } catch {}
    }
    return wijzigingen;
  }
}
