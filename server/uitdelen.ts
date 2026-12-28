import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { Taken } from './taken.ts';
import { nakijk, type Wijziging } from './nakijken.ts';

export type Uitkomst =
  | { soort: 'geslaagd'; taakId: string; bewijs: string }
  | { soort: 'nakijk-afgewezen'; taakId: string; problemen: string[] }
  | { soort: 'program-fout'; taakId: string; melding: string }
  | { soort: 'gestopt'; taakId: string | null }
  | { soort: 'herkansing-mislukt'; taakId: string; reden: string };

export interface Programma {
  id: string;
  beschikbaar(): Promise<boolean>;
  vraag(tekst: string, o: { tijdslimietMs: number; map: string; stop: AbortSignal }): Promise<
    | { soort: 'antwoord'; tekst: string }
    | { soort: 'fout'; melding: string }
    | { soort: 'gestopt' }
  >;
}

export interface GitBewerkingen {
  maakBranch(branch: string): Promise<void>;
  maakWorktree(pad: string, branch: string): Promise<void>;
  verwijderWorktree(pad: string): Promise<void>;
  commitInWorktree(pad: string, bericht: string): Promise<void>;
  pushBranch(branch: string): Promise<void>;
}

export interface UitdelenOpties {
  db: DatabaseSync;
  git?: GitBewerkingen;
  map?: string;
  tijdslimietMs?: number;
}

const MAX_HERKANSINGEN = 2;

export class Uitdelen {
  private readonly taken: Taken;
  private readonly git: GitBewerkingen;
  private readonly map: string;
  private readonly tijdslimietMs: number;
  private gestopt = false;

  constructor(opties: UitdelenOpties) {
    this.taken = new Taken(opties.db);
    this.git = opties.git ?? this.echteGit();
    this.map = opties.map ?? process.cwd();
    this.tijdslimietMs = opties.tijdslimietMs ?? 120_000;
  }

  private echteGit(): GitBewerkingen {
    return {
      maakBranch: async (branch: string) => {
        execSync(`git branch ${branch}`, { cwd: this.map, stdio: 'pipe' });
      },
      maakWorktree: async (pad: string, branch: string) => {
        execSync(`git worktree add --force ${pad} ${branch}`, { cwd: this.map, stdio: 'pipe' });
      },
      verwijderWorktree: async (pad: string) => {
        try {
          execSync(`git worktree remove --force ${pad}`, { cwd: this.map, stdio: 'pipe' });
        } catch {}
        try {
          fs.rmSync(pad, { recursive: true, force: true });
        } catch {}
      },
      commitInWorktree: async (pad: string, bericht: string) => {
        execSync(`git add -A && git commit -m "${bericht.replace(/"/g, '\\"')}"`, { cwd: pad, stdio: 'pipe' });
      },
      pushBranch: async (branch: string) => {
        execSync(`git push origin ${branch}`, { cwd: this.map, stdio: 'pipe' });
      },
    };
  }

  async verwerkVolgendeTaak(programma: Programma): Promise<Uitkomst> {
    if (this.gestopt) return { soort: 'gestopt', taakId: null };

    const taak = this.taken.neemVolgende('uitdelen');
    if (!taak) return { soort: 'gestopt', taakId: null };

    const branch = `uitdelen/${taak.id}`;
    const worktreePad = path.join(this.map, `.wt-${taak.id}`);

    for (let herkansing = 0; herkansing <= MAX_HERKANSINGEN; herkansing++) {
      if (this.gestopt) return { soort: 'gestopt', taakId: taak.id };

      try {
        await this.git.maakBranch(branch);
        await this.git.maakWorktree(worktreePad, branch);

        const result = await programma.vraag(taak.opdracht, {
          tijdslimietMs: this.tijdslimietMs,
          map: worktreePad,
          stop: new AbortController().signal,
        });

        if (this.gestopt) return { soort: 'gestopt', taakId: taak.id };

        if (result.soort !== 'antwoord') {
          await this.git.verwijderWorktree(worktreePad).catch(() => {});
          if (herkansing < MAX_HERKANSINGEN) continue;
          const melding = result.soort === 'fout' ? result.melding : 'programma gestopt';
          await this.taken.zet(taak.id, 'mislukt');
          return { soort: 'program-fout', taakId: taak.id, melding };
        }

        const wijzigingen = this.leesWijzigingen(worktreePad);
        const resultaat = nakijk(wijzigingen);

        if (resultaat.toegestaan) {
          await this.git.commitInWorktree(worktreePad, `Taak ${taak.id}: ${taak.opdracht}`);
          await this.git.pushBranch(branch);
          await this.taken.zet(taak.id, 'nakijken', { nakijker: 'systeem' });
          await this.taken.zet(taak.id, 'klaar', { bewijs: 'uitgevoerd en nagekeken' });
          await this.git.verwijderWorktree(worktreePad).catch(() => {});
          return { soort: 'geslaagd', taakId: taak.id, bewijs: 'uitgevoerd en nagekeken' };
        } else {
          await this.git.verwijderWorktree(worktreePad).catch(() => {});
          if (herkansing < MAX_HERKANSINGEN) continue;
          await this.taken.zet(taak.id, 'mislukt');
          return { soort: 'herkansing-mislukt', taakId: taak.id, reden: resultaat.reden };
        }
      } catch (err) {
        await this.git.verwijderWorktree(worktreePad).catch(() => {});
        if (herkansing < MAX_HERKANSINGEN) continue;
        await this.taken.zet(taak.id, 'mislukt');
        return { soort: 'program-fout', taakId: taak.id, melding: err instanceof Error ? err.message : String(err) };
      }
    }

    return { soort: 'herkansing-mislukt', taakId: taak.id, reden: 'herkansingen uitgeput' };
  }

  private leesWijzigingen(worktreePad: string): Wijziging[] {
    const wijzigingen: Wijziging[] = [];
    if (!fs.existsSync(worktreePad)) return wijzigingen;
    for (const entry of fs.readdirSync(worktreePad, { recursive: true })) {
      const fullPath = path.join(worktreePad, String(entry));
      try {
        const stat = fs.statSync(fullPath);
        if (!stat.isFile()) continue;
        const relPath = path.relative(worktreePad, fullPath);
        const segmenten = relPath.split(path.sep);
        if (segmenten.some((s) => s.startsWith('.'))) continue;
        const inhoud = fs.readFileSync(fullPath, 'utf8');
        wijzigingen.push({ pad: relPath, inhoud });
      } catch {}
    }
    return wijzigingen;
  }

  stop(): void {
    this.gestopt = true;
  }

  stopAllemaal(): void {
    this.gestopt = true;
  }
}
