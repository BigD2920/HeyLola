import fs from 'node:fs';
import type { DatabaseSync } from 'node:sqlite';
import type {
  ChatMessage,
  LolaSettings,
  ProgrammaInstelling,
  RouteType,
  TaskRecord,
  WorkflowStep,
} from '../src/types.ts';
import {
  DEFAULT_SETTINGS,
  appendAudit,
  beginCitrepRonde,
  db,
  eindigCitrepRonde,
  getManagerSeats,
  getMemories,
  getProviders,
  isKillSwitchActive,
} from './db.ts';
import type { RondeBron } from './db.ts';
import { NoodstopError, askFirst, askModel, noAiMessage, parseJsonObject, rankedProviders, usableProviders } from './ai.ts';
import type { AiAnswer } from './ai.ts';
import { claudeMetVallback } from './managers.ts';
import { Taken, type Taak } from './taken.ts';
import { maakAntwoord, maakMeekijkenLijst, type MeekijkenLimiet, type MeekijkenLijst } from '../src/meekijken.ts';
import { maakProgramma, vindUitvoerbaar, type Programma } from './programma.ts';
import { Uitdelen, draaiTestenInMap, type GitBewerkingen, type Uitkomst as UitdeelUitkomst } from './uitdelen.ts';
import { Toestemmingen, mag, type Actie } from './toestemming.ts';
import { appsKoppeling, herkenAppOpen } from './apps.ts';
import { actieveSkillInstructies } from './skills.ts';
import type { TestResultaat } from './nakijken.ts';

function nowIso(): string {
  return new Date().toISOString();
}

function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

function makeShortAnswer(fullText: string): string {
  const clean = fullText.trim();
  const lines = clean.split('\n').filter((l) => l.trim().length > 0);
  if (lines.length <= 4 && clean.length <= 340) return clean;
  const joined = lines.slice(0, 4).join('\n');
  if (joined.length <= 360) return joined;
  return clean.slice(0, 320).replace(/\s+\S*$/, '') + '…';
}

export interface RiskyActionCheck {
  isRisky: boolean;
  toolName: string;
  title: string;
  description: string;
}

export function checkPolicyRisk(prompt: string): RiskyActionCheck | null {
  const lower = prompt.toLowerCase();
  if (/(verstuur|stuur|zend|mail|e-mail|sollicitatie)/.test(lower) && /(mail|e-mail|bericht|sollicitatie|naar\s)/.test(lower)) {
    return {
      isRisky: true,
      toolName: 'mail_verzenden',
      title: 'Concept-mail klaar om na te kijken',
      description: 'Lola schreef alleen een concept. Met Goed keur je de tekst goed; versturen doe je zelf, want Lola heeft nog geen koppeling met je mail.',
    };
  }
  if (/(betaal|overschrijf|factuur betalen|bestel|koop)/.test(lower)) {
    return {
      isRisky: true,
      toolName: 'betaling_bevestigen',
      title: 'Betaling of bestelling: alleen een voorstel',
      description: 'Lola kan niet betalen of bestellen. Met Goed keur je het voorstel goed; uitvoeren doe je zelf.',
    };
  }
  if (/(verwijder|wis|delete|leegmaken|opschonen)/.test(lower) && /(bestand|map|alles|gegevens|mail|agenda|drive)/.test(lower)) {
    return {
      isRisky: true,
      toolName: 'verwijder_actie',
      title: 'Verwijderactie wacht op jouw goedkeuring',
      description: 'Lola kan nog niets verwijderen. Met Goed keur je het voorstel goed; uitvoeren doe je zelf.',
    };
  }
  if (/(publiceer|post op|plaats online|deploy|zet live)/.test(lower)) {
    return {
      isRisky: true,
      toolName: 'publiceren',
      title: 'Publiceren wacht op jouw goedkeuring',
      description: 'Lola kan nog niets publiceren. Met Goed keur je het voorstel goed; plaatsen doe je zelf.',
    };
  }
  return null;
}

export interface RouteDecision {
  soort: RouteType;
  naar: string;
  waarom: string;
  via: 'regels' | 'model';
  durationMs: number;
}

export async function routePrompt(prompt: string, forceMode?: RouteType): Promise<RouteDecision> {
  const t0 = Date.now();
  if (forceMode) {
    return {
      soort: forceMode,
      naar: forceMode === 'denktank' ? '3 invalshoeken + samenvatter' : forceMode === 'big_work' ? 'Plan → uitwerking → controle' : 'Eén gratis AI',
      waarom: `Handmatig gekozen modus: ${forceMode}`,
      via: 'regels',
      durationMs: Date.now() - t0,
    };
  }

  const lower = prompt.toLowerCase().trim();

  // Stage 1: Fast rules (< 50ms)
  if (
    /(denktank|vergelijk|voor- en nadelen|wat vind je|mening|advies tussen|welke kiezen|optie a|of beter|trade-off)/.test(lower)
  ) {
    return {
      soort: 'denktank',
      naar: '3 invalshoeken + samenvatter',
      waarom: 'Vraag om mening, afweging of vergelijking',
      via: 'regels',
      durationMs: Math.max(1, Date.now() - t0),
    };
  }

  if (
    checkPolicyRisk(prompt) !== null ||
    /(stappenplan|projectplan|bouw een|ontwerp een|architectuur|groot werk|sollicitatie|schrijf een volledige|refactor|migreer|werkplan)/.test(lower) ||
    prompt.length > 260
  ) {
    return {
      soort: 'big_work',
      naar: 'Plan → uitwerking → controle',
      waarom: 'Groot werk, meervoudige stappen of risicovolle actie',
      via: 'regels',
      durationMs: Math.max(1, Date.now() - t0),
    };
  }

  // Short straightforward prompts stay strictly rule-routed (<10ms)
  if (prompt.length < 100) {
    return {
      soort: 'simple',
      naar: 'Eén gratis AI',
      waarom: 'Korte directe vraag',
      via: 'regels',
      durationMs: Math.max(1, Date.now() - t0),
    };
  }

  // Stage 2: Fast model JSON router for ambiguous medium-length prompts
  try {
    const res = await askFirst(rankedProviders(), {
      input: `Classificeer deze gebruikersvraag voor Hey Lola: "${prompt}"`,
      system:
        'Je bent de router van Hey Lola. Kies voor "soort" exact één waarde: "simple" (directe vraag), "denktank" (mening/vergelijking/advies) of "big_work" (groot plan, codeproject of riskante actie). Geef in "waarom" een korte Nederlandse reden.',
      thinking: 'minimal',
      json: true,
    });
    const parsed = parseJsonObject(res.text);
    const soort = parsed?.soort;
    if (soort === 'simple' || soort === 'denktank' || soort === 'big_work') {
      return {
        soort,
        naar: `Gekozen door ${res.model}`,
        waarom: typeof parsed?.waarom === 'string' ? parsed.waarom : 'Geclassificeerd door de router',
        via: 'model',
        durationMs: Date.now() - t0,
      };
    }
  } catch {
    // Fallback cleanly to rules on any model error
  }

  return {
    soort: 'simple',
    naar: 'Eén gratis AI',
    waarom: 'Standaard terugval op regels',
    via: 'regels',
    durationMs: Date.now() - t0,
  };
}

function getMemoryContext(): string {
  const mems = getMemories().slice(0, 6);
  if (mems.length === 0) return '';
  return 'Geheugen van de gebruiker:\n' + mems.map((m) => `- [${m.category}] ${m.content}`).join('\n');
}

export interface ChatExecutionResult {
  userMessage: ChatMessage;
  assistantMessage: ChatMessage;
  task: TaskRecord;
  pendingApprovalId: number | null;
}

const TAAK_OMSCHRIJVING = 'Een taak uitdelen aan een gratis AI';

export function herkenTaakVerzoek(prompt: string): { opdracht: string; uitvoerder?: string } | null {
  const tekst = prompt.trim();
  let m = tekst.match(/^maak\s+(?:een\s+)?taak\s*:\s*([\s\S]+)$/i);
  let uitvoerder: string | undefined;
  if (!m) {
    m = tekst.match(/^zet\s+(kilo|opencode|claude|agy)\s+aan\s+(?:taak\s*:\s*)?([\s\S]+)$/i);
    if (m) uitvoerder = m[1].toLowerCase();
  }
  if (!m) {
    m = tekst.match(/^laat\s+(kilo|opencode|claude|agy)\s+([\s\S]+)$/i);
    if (m) uitvoerder = m[1].toLowerCase();
  }
  if (!m) m = tekst.match(/^laat\s+iemand\s+([\s\S]+)$/i);
  if (!m) return null;
  const opdracht = (uitvoerder ? m[2] : m[1]).trim();
  if (!opdracht) return null;
  return { opdracht: opdracht.slice(0, 2000), uitvoerder };
}

export type TaakBesluit =
  | { soort: 'vanzelf'; taak: Taak; bericht: string }
  | { soort: 'wacht-op-ja'; approvalId: number; bericht: string }
  | { soort: 'nooit'; bericht: string }
  | { soort: 'geen-werkmap'; taak?: Taak; bericht: string }
  | { soort: 'geen-programma'; taak?: Taak; bericht: string };

export interface KoppelingOpties {
  db?: DatabaseSync;
  toestemmingen?: Toestemmingen;
  nu?: () => Date;
  log?: typeof appendAudit;
  maakProgramma?: (instelling: ProgrammaInstelling) => Programma;
  git?: GitBewerkingen;
  voerTestenUit?: (map: string) => Promise<TestResultaat[]>;
  stopSignaal?: AbortSignal;
  automatischStarten?: boolean;
}

function leesInstellingen(lokaalDb: DatabaseSync): Pick<LolaSettings, 'werkmap' | 'programmas'> {
  try {
    const rij = lokaalDb.prepare("SELECT value FROM settings WHERE key = 'app_settings'").get() as
      | { value: string }
      | undefined;
    if (!rij) return { werkmap: DEFAULT_SETTINGS.werkmap, programmas: DEFAULT_SETTINGS.programmas };
    const data = JSON.parse(rij.value) as Partial<LolaSettings>;
    return {
      werkmap: typeof data.werkmap === 'string' ? data.werkmap : null,
      programmas: Array.isArray(data.programmas) ? data.programmas : DEFAULT_SETTINGS.programmas,
    };
  } catch {
    return { werkmap: null, programmas: DEFAULT_SETTINGS.programmas };
  }
}

function standaardMaakProgramma(instelling: ProgrammaInstelling): Programma {
  return maakProgramma({
    id: instelling.id,
    commando: instelling.commando,
    vasteArgumenten: instelling.model ? ['run', '-m', instelling.model] : ['run'],
  });
}

// Het hele PATH aflopen is op Windows traag en /api/status wordt vaak gevraagd: 30 seconden onthouden.
const gevondenCache = new Map<string, { tot: number; gevonden: Promise<boolean> }>();
function isGevonden(commando: string): Promise<boolean> {
  const oud = gevondenCache.get(commando);
  if (oud && oud.tot > Date.now()) return oud.gevonden;
  const gevonden = vindUitvoerbaar(commando).then((pad) => pad !== null);
  gevondenCache.set(commando, { tot: Date.now() + 30_000, gevonden });
  return gevonden;
}

export function meekijkenGegevens(): { taken: Taak[]; limieten: MeekijkenLimiet[] } {
  const limieten = getProviders().map((p) => {
    const toestand: MeekijkenLimiet['toestand'] =
      p.status === 'limiet bereikt'
        ? 'op-daglimiet'
        : p.status === 'cooldown'
          ? 'op-pauze'
          : p.status === 'geen sleutel'
            ? 'geen-sleutel'
            : p.status === 'uit'
              ? 'uit'
              : 'beschikbaar';
    const tot = p.cooldown_until ?? (toestand === 'op-daglimiet' ? volgendeMidnight() : null);
    return { naam: p.model, toestand, verbruik: p.requests_today, maximum: p.daily_limit, tot };
  });
  for (const m of getManagerSeats()) {
    if (m.cooldownTot && Date.parse(m.cooldownTot) > Date.now()) {
      limieten.push({ naam: m.primaryName, toestand: 'op-pauze', verbruik: m.callsToday, maximum: m.dagMaximum ?? 0, tot: m.cooldownTot });
    }
  }
  return { taken: taakKoppeling.lijst(), limieten };
}

function volgendeMidnight(nu: Date = new Date()): string {
  return new Date(nu.getFullYear(), nu.getMonth(), nu.getDate() + 1, 0, 0, 0, 0).toISOString();
}

export function herkenWorkflowVraag(prompt: string): 'wie' | 'waar' | null {
  // Ook met het waakwoord ervoor: "Hey Lola, wie doet wat?" mag geen AI-aanroep worden.
  const tekst = prompt.trim().toLowerCase().replace(/^(hey|hé|hallo) lola[\s,.!:]*/, '').replace(/[!?.\s]+$/, '');
  if (/^wie (doet wat|werkt wat|werkt waaraan)$/.test(tekst)) return 'wie';
  if (/^(waar|wat) (wacht|moet) (je|u|ik) op$/.test(tekst)) return 'waar';
  return null;
}

function maakAntwoordRonde(sessionId: string, vraag: string, antwoord: string): ChatExecutionResult {
  const ts = nowIso();
  const bestaand = db.prepare('SELECT id FROM sessions WHERE id = ?').get(sessionId);
  if (!bestaand) {
    db.prepare('INSERT INTO sessions (id, title, project, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(
      sessionId,
      vraag.slice(0, 48),
      'Persoonlijk',
      ts,
      ts
    );
  } else {
    db.prepare('UPDATE sessions SET updated_at = ? WHERE id = ?').run(ts, sessionId);
  }
  const userInsert = db.prepare(
    `INSERT INTO messages (session_id, role, content, short_content, route_type, source_model, tokens_in, tokens_out, latency_ms, thumb, created_at)
     VALUES (?, 'user', ?, ?, NULL, NULL, ?, 0, 0, 0, ?)`
  ).run(sessionId, vraag, vraag, estimateTokens(vraag), ts);
  const assistInsert = db.prepare(
    `INSERT INTO messages (session_id, role, content, short_content, route_type, source_model, tokens_in, tokens_out, latency_ms, thumb, approval_id, created_at)
     VALUES (?, 'assistant', ?, ?, NULL, 'Lola', ?, 0, 0, 0, NULL, ?)`
  ).run(sessionId, antwoord, antwoord, estimateTokens(antwoord), ts);
  const steps: WorkflowStep[] = [
    {
      id: `step-werk-${Date.now()}`,
      column: 'Antwoord',
      label: 'Lola antwoordt uit de tabel',
      who: 'Lola',
      status: 'done',
      durationMs: 0,
      tokens: estimateTokens(antwoord),
      inputSummary: vraag.slice(0, 120),
      outputSummary: antwoord,
      timestamp: ts,
    },
  ];
  const taskInsert = db.prepare(
    `INSERT INTO tasks (session_id, title, route_type, status, steps_json, created_at, updated_at)
     VALUES (?, ?, 'simple', 'done', ?, ?, ?)`
  ).run(sessionId, vraag.slice(0, 32) || 'Vraag', JSON.stringify(steps), ts, ts);
  const taskId = Number(taskInsert.lastInsertRowid);
  return {
    userMessage: db.prepare('SELECT * FROM messages WHERE id = ?').get(Number(userInsert.lastInsertRowid)) as unknown as ChatMessage,
    assistantMessage: db.prepare('SELECT * FROM messages WHERE id = ?').get(Number(assistInsert.lastInsertRowid)) as unknown as ChatMessage,
    task: {
      id: taskId,
      session_id: sessionId,
      title: vraag.slice(0, 34),
      route_type: 'simple',
      status: 'done',
      steps,
      created_at: ts,
      updated_at: ts,
    },
    pendingApprovalId: null,
  };
}

export class TaakKoppeling {
  private readonly db: DatabaseSync;
  private readonly taken: Taken;
  private readonly toestemmingen: Toestemmingen;
  private readonly nu: () => Date;
  private readonly log: typeof appendAudit;
  private readonly maakProgrammaFn: (instelling: ProgrammaInstelling) => Programma;
  private readonly git?: GitBewerkingen;
  private readonly voerTestenUit: (map: string) => Promise<TestResultaat[]>;
  private abortController = new AbortController();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private draaiend = false;
  private gestopt = false;
  private auto = false;
  private hersteld = false;
  private actieveTaakId: string | null = null;
  private actieveUitdelen: Uitdelen | null = null;

  constructor(opties: KoppelingOpties = {}) {
    this.db = opties.db ?? db;
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS approvals (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        task_id INTEGER,
        title TEXT NOT NULL,
        description TEXT NOT NULL,
        tool_name TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        decided_at TEXT,
        created_at TEXT NOT NULL
      );
    `);
    this.taken = new Taken(this.db);
    this.toestemmingen = opties.toestemmingen ?? new Toestemmingen((r) => {
      appendAudit('toestemming', 'regels', r.toegestaan ? 'OK' : 'GEWEIGERD', `${r.soort}: ${r.reden}`);
    });
    this.nu = opties.nu ?? (() => new Date());
    this.log = opties.log ?? appendAudit;
    this.maakProgrammaFn = opties.maakProgramma ?? standaardMaakProgramma;
    this.git = opties.git;
    this.voerTestenUit = opties.voerTestenUit ?? draaiTestenInMap;
    if (opties.stopSignaal) {
      if (opties.stopSignaal.aborted) this.abortController.abort();
      else opties.stopSignaal.addEventListener('abort', () => this.stop(), { once: true });
    }
    if (opties.automatischStarten) this.start();
  }

  async programmas(): Promise<ProgrammaInstelling[]> {
    const instellingen = leesInstellingen(this.db).programmas;
    return Promise.all(instellingen.map(async (p) => ({
      ...p,
      gevonden: await isGevonden(p.commando),
    })));
  }

  private werkmap(): string | null {
    const pad = leesInstellingen(this.db).werkmap;
    if (!pad || !fs.existsSync(pad)) return null;
    try {
      return fs.statSync(pad).isDirectory() ? pad : null;
    } catch {
      return null;
    }
  }

  private async kiesProgrammas(uitvoerder?: string | null, lijst?: ProgrammaInstelling[]): Promise<{
    uitvoerder: ProgrammaInstelling;
    nakijker: ProgrammaInstelling;
  } | null> {
    const bruikbaar = (lijst ?? await this.programmas()).filter((p) => p.aan && p.gevonden);
    const gewenst = uitvoerder
      ? bruikbaar.find((p) => p.id.toLowerCase() === uitvoerder!.toLowerCase())
      : bruikbaar[0];
    const nakijker = bruikbaar.find((p) => p.id !== gewenst?.id);
    if (!gewenst || !nakijker) return null;
    return { uitvoerder: gewenst, nakijker };
  }

  async verwerkPrompt(prompt: string): Promise<TaakBesluit | null> {
    const verzoek = herkenTaakVerzoek(prompt);
    if (!verzoek) return null;
    return this.maakTaak(verzoek.opdracht, verzoek.uitvoerder);
  }

  async maakTaak(opdracht: string, uitvoerder?: string): Promise<TaakBesluit> {
    const tekst = opdracht.trim().slice(0, 2000);
    if (!tekst) return { soort: 'nooit', bericht: 'Een taak heeft een opdracht nodig.' };
    const actie: Actie = {
      soort: 'taak-uitdelen',
      omschrijving: TAAK_OMSCHRIJVING,
      inhoud: tekst,
      doel: uitvoerder ?? 'gratis AI',
    };
    return this.beslisActie(actie, tekst, uitvoerder);
  }

  private async gereedheid(uitvoerder?: string | null): Promise<{
    soort: 'geen-werkmap' | 'geen-programma';
    bericht: string;
  } | null> {
    if (!this.werkmap()) {
      return {
        soort: 'geen-werkmap',
        bericht: 'De taak staat klaar, maar ik heb geen werkmap ingesteld. Zonder werkmap deel ik niets uit. Stel in Instellingen > Taken & programma\'s een werkmap in.',
      };
    }
    if (!await this.kiesProgrammas(uitvoerder)) {
      return {
        soort: 'geen-programma',
        bericht: 'De taak staat klaar, maar er zijn geen twee gevonden programma\'s aan gezet. Zet in Instellingen > Taken & programma\'s minimaal twee programma\'s aan.',
      };
    }
    return null;
  }

  private async beslisActie(actie: Actie, opdracht: string, uitvoerder?: string): Promise<TaakBesluit> {
    if (isKillSwitchActive()) {
      return { soort: 'nooit', bericht: 'NOODSTOP is actief. Schakel Hey Lola eerst opnieuw in.' };
    }
    const beslissing = mag(actie);
    const nu = this.nu();
    const verzoekId = this.toestemmingen.vraag(actie, nu);
    if (beslissing === 'nooit') {
      return { soort: 'nooit', bericht: 'Dat doe ik niet: deze actie is nooit toegestaan.' };
    }
    if (beslissing === 'eerst-ja') {
      if (!verzoekId) {
        this.log('taak_geen_verzoek', 'regels', 'GEWEIGERD', 'Geen geldig verzoek voor taak');
        return { soort: 'nooit', bericht: 'Ik kan deze taak nu niet aanbieden. Er is geen geldig verzoek gemaakt.' };
      }
      const doel = actie.doel ?? 'gratis AI';
      const description = `Lola wil deze taak uitdelen aan ${doel} (alleen na jouw klik, één keer, vijf minuten):\n\n${opdracht}`;
      const info = JSON.stringify({ verzoekId, actie, uitvoerder: uitvoerder ?? null });
      const res = this.db.prepare(
        `INSERT INTO approvals (task_id, title, description, tool_name, payload_json, status, decided_at, created_at)
         VALUES (NULL, ?, ?, 'taak-uitdelen', ?, 'pending', NULL, ?)`
      ).run('Taak uitdelen: controleer de precieze inhoud', description, info, nu.toISOString());
      this.log('taak_wacht_op_ja', 'regels', 'WACHT_OP_KLIK', `Taak wacht op klik: ${opdracht.slice(0, 120)}`);
      return {
        soort: 'wacht-op-ja',
        approvalId: Number(res.lastInsertRowid),
        bericht: 'Ik heb een kaart getoond met de precieze inhoud. Klik op Goed als je wilt dat ik deze taak uitdeel.',
      };
    }
    if (beslissing !== 'vanzelf') {
      return { soort: 'nooit', bericht: 'Deze actie is niet toegestaan zonder jouw klik.' };
    }

    const taak = this.taken.maak(opdracht, uitvoerder ? { uitvoerder } : {});
    this.log('taak_aangemaakt', 'gebruiker', 'OK', `Taak klaargezet: ${opdracht.slice(0, 120)}`);
    const probleem = await this.gereedheid(taak.uitvoerder);
    if (probleem) return { ...probleem, taak };
    this.kick();
    return { soort: 'vanzelf', taak, bericht: `Taak klaargezet en uitgedeeld: ${opdracht.slice(0, 120)}` };
  }

  async goedkeur(approvalId: number, decision: 'approved' | 'rejected'): Promise<{
    behandeld: boolean;
    ok: boolean;
    reden?: string;
    taak?: Taak;
    bericht?: string;
  }> {
    const rij = this.db.prepare('SELECT id, payload_json FROM approvals WHERE id = ?').get(approvalId) as
      | { id: number; payload_json: string }
      | undefined;
    if (!rij) return { behandeld: false, ok: false, reden: 'Goedkeuring niet gevonden.' };
    let info: { verzoekId?: string; actie?: Actie; uitvoerder?: string | null };
    try {
      info = JSON.parse(rij.payload_json);
    } catch {
      return { behandeld: false, ok: false };
    }
    if (!info.verzoekId || !info.actie) return { behandeld: false, ok: false };
    if (info.actie.soort !== 'taak-uitdelen') return { behandeld: false, ok: false };

    const nu = this.nu();
    if (decision === 'rejected' || isKillSwitchActive()) {
      this.db.prepare("UPDATE approvals SET status = 'rejected', decided_at = ? WHERE id = ?").run(nu.toISOString(), approvalId);
      this.log('taak_geweigerd', 'gebruiker', 'GEWEIGERD', `Taak niet uitgevoerd (#${approvalId})`);
      return { behandeld: true, ok: decision === 'rejected' };
    }
    const ja = this.toestemmingen.geefJa(info.verzoekId, { bron: 'klik', nu });
    const gebruikt = ja && this.toestemmingen.gebruik(info.verzoekId, info.actie, nu);
    if (!gebruikt) {
      this.db.prepare("UPDATE approvals SET status = 'rejected', decided_at = ? WHERE id = ?").run(nu.toISOString(), approvalId);
      this.log('taak_geen_ja', 'regels', 'GEWEIGERD', `Geen geldige ja voor taak (#${approvalId})`);
      return { behandeld: true, ok: false, reden: 'Deze goedkeuring is verlopen of niet geldig.' };
    }
    const taak = this.taken.maak(info.actie.inhoud, info.uitvoerder ? { uitvoerder: info.uitvoerder } : {});
    this.db.prepare("UPDATE approvals SET status = 'approved', decided_at = ? WHERE id = ?").run(nu.toISOString(), approvalId);
    this.log('taak_goedgekeurd', 'gebruiker', 'OK', `Taak na klik klaargezet: ${info.actie.inhoud.slice(0, 120)}`);
    const probleem = await this.gereedheid(taak.uitvoerder);
    if (probleem) return { behandeld: true, ok: true, taak, bericht: probleem.bericht };
    this.kick();
    return {
      behandeld: true,
      ok: true,
      taak,
      bericht: `Taak na jouw klik uitgedeeld: ${info.actie.inhoud.slice(0, 120)}`,
    };
  }

  lijst(): Taak[] {
    return this.taken.lijst();
  }

  async stopTaak(id: string): Promise<Taak> {
    const taak = this.taken.haal(id);
    if (!taak) throw new Error('Taak niet gevonden.');
    if (this.actieveTaakId === id) await this.actieveUitdelen?.stop();
    let resultaat: Taak;
    if (taak.stand === 'klaargezet') {
      this.taken.zet(id, 'wacht-op-ja');
      resultaat = this.taken.zet(id, 'gestopt');
    } else if (taak.stand === 'wacht-op-ja' || taak.stand === 'bezig') {
      resultaat = this.taken.zet(id, 'gestopt');
    } else {
      throw new Error(`Een taak met stand ${taak.stand} kan niet gestopt worden.`);
    }
    this.log('taak_gestopt', 'gebruiker', 'GESTOPT', `Taak gestopt: ${taak.opdracht.slice(0, 120)}`);
    return resultaat;
  }

  start(): void {
    this.auto = true;
    this.gestopt = false;
    if (this.abortController.signal.aborted) this.abortController = new AbortController();
    if (isKillSwitchActive()) return;
    if (!this.hersteld) {
      this.hersteld = true;
      for (const t of this.taken.herstelNaStart()) {
        this.log('herstel_na_start', 'systeem', 'MISLUKT', `Taak bleef bezig bij herstart: ${t.opdracht.slice(0, 120)}`);
      }
    }
    this.kick();
  }

  stop(): void {
    this.gestopt = true;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.abortController.abort();
    void this.actieveUitdelen?.stop();
    for (const t of this.taken.lijst()) {
      try {
        if (t.stand === 'klaargezet') {
          this.taken.zet(t.id, 'wacht-op-ja');
          this.taken.zet(t.id, 'gestopt');
        } else if (t.stand === 'wacht-op-ja' || t.stand === 'bezig') {
          this.taken.zet(t.id, 'gestopt');
        }
      } catch {}
    }
  }

  private kick(wachttijd = 0): void {
    if (!this.auto || this.gestopt || isKillSwitchActive()) return;
    if (this.timer) {
      if (wachttijd) return;
      clearTimeout(this.timer);
    }
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.draaiEenRonde().catch((fout) => {
        this.log('taak_uitdelen', 'systeem', 'MISLUKT', String(fout).slice(0, 300));
        return null;
      }).then((resultaat) => {
        if (!this.gestopt && !isKillSwitchActive() && this.taken.lijst({ stand: 'klaargezet' }).length > 0) {
          this.kick(resultaat ? 0 : 15000);
        }
      });
    }, wachttijd);
    this.timer.unref?.();
  }

  async draaiEenRonde(): Promise<UitdeelUitkomst | null> {
    if (this.draaiend || this.gestopt || isKillSwitchActive()) return null;
    const werkmap = this.werkmap();
    if (!werkmap) return null;
    if (!this.taken.lijst({ stand: 'klaargezet' }).length) return null;
    this.draaiend = true;
    const signaal = this.abortController.signal;
    try {
      const lijst = await this.programmas();
      for (const volgende of this.taken.lijst({ stand: 'klaargezet' })) {
        const programmas = await this.kiesProgrammas(volgende.uitvoerder, lijst);
        if (signaal.aborted || isKillSwitchActive() || this.werkmap() !== werkmap) return null;
        if (!programmas) continue;
        const uitdelen = new Uitdelen({
          db: this.db,
          uitvoerder: programmas.uitvoerder.id,
          nakijker: programmas.nakijker.id,
          programma: this.maakProgrammaFn(programmas.uitvoerder),
          git: this.git,
          werkmap,
          voerTestenUit: this.voerTestenUit,
          stop: this.abortController.signal,
        });
        this.actieveTaakId = volgende.id;
        this.actieveUitdelen = uitdelen;
        const uitkomst = await uitdelen.verwerkVolgendeTaak(volgende.id);
        const reden = 'melding' in uitkomst ? uitkomst.melding
          : 'problemen' in uitkomst ? uitkomst.problemen.join('; ')
          : 'reden' in uitkomst ? uitkomst.reden : uitkomst.soort;
        this.log('taak_uitdelen', 'systeem', uitkomst.soort.toUpperCase(), `Taak ${uitkomst.taakId ?? volgende.id}: ${uitkomst.soort} (${String(reden).slice(0, 300)})`);
        return uitkomst;
      }
      return null;
    } finally {
      this.draaiend = false;
      this.actieveTaakId = null;
      this.actieveUitdelen = null;
    }
  }
}

export const taakKoppeling = new TaakKoppeling();

async function verwerkChatTaak(
  sessionId: string,
  cleanPrompt: string,
  koppeling: TaakKoppeling = taakKoppeling
): Promise<ChatExecutionResult> {
  const ts = nowIso();
  const sess = db.prepare('SELECT id FROM sessions WHERE id = ?').get(sessionId);
  if (!sess) {
    db.prepare('INSERT INTO sessions (id, title, project, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(
      sessionId, cleanPrompt.slice(0, 48), 'Persoonlijk', ts, ts
    );
  } else {
    db.prepare('UPDATE sessions SET updated_at = ? WHERE id = ?').run(ts, sessionId);
  }

  const besluit = await koppeling.verwerkPrompt(cleanPrompt);
  const bericht = besluit?.bericht ?? 'Dat begreep ik niet als taak.';
  const pendingApprovalId = besluit?.soort === 'wacht-op-ja' ? besluit.approvalId : null;
  const steps: WorkflowStep[] = [
    {
      id: `step-you-${Date.now()}`,
      column: 'Jij',
      label: 'Taak gegeven',
      who: 'Gebruiker',
      status: 'done',
      durationMs: 0,
      tokens: estimateTokens(cleanPrompt),
      inputSummary: cleanPrompt.slice(0, 140),
      outputSummary: 'Doorgestuurd naar de taakkoppeling',
      timestamp: ts,
    },
    {
      id: `step-ctrl-${Date.now()}`,
      column: 'Controle',
      label: pendingApprovalId ? 'Wacht op jouw klik' : besluit?.soort === 'nooit' ? 'Niet toegestaan' : 'Toestemming gecontroleerd',
      who: 'server/toestemming.ts',
      status: pendingApprovalId ? 'approval' : besluit?.soort === 'nooit' ? 'error' : 'done',
      durationMs: 0,
      tokens: 0,
      inputSummary: 'mag(actie) volgens stap 4',
      outputSummary: bericht,
      approvalId: pendingApprovalId ?? undefined,
      timestamp: nowIso(),
    },
    {
      id: `step-ans-${Date.now()}`,
      column: 'Antwoord',
      label: 'Antwoord klaar',
      who: 'Lola',
      status: 'done',
      durationMs: 0,
      tokens: estimateTokens(bericht),
      inputSummary: 'Taakbesluit',
      outputSummary: makeShortAnswer(bericht),
      timestamp: nowIso(),
    },
  ];
  const finalStatus = pendingApprovalId ? 'approval' : 'done';
  const titel = cleanPrompt.slice(0, 34);
  const userInsert = db.prepare(
    `INSERT INTO messages (session_id, role, content, short_content, route_type, source_model, tokens_in, tokens_out, latency_ms, thumb, created_at)
     VALUES (?, 'user', ?, ?, 'big_work', NULL, ?, 0, 0, 0, ?)`
  ).run(sessionId, cleanPrompt, cleanPrompt, estimateTokens(cleanPrompt), ts);
  const taskInsert = db.prepare(
    `INSERT INTO tasks (session_id, title, route_type, status, steps_json, created_at, updated_at)
     VALUES (?, ?, 'big_work', ?, ?, ?, ?)`
  ).run(sessionId, titel, finalStatus, JSON.stringify(steps), ts, nowIso());
  const taskId = Number(taskInsert.lastInsertRowid);
  const asstInsert = db.prepare(
    `INSERT INTO messages (session_id, role, content, short_content, route_type, source_model, tokens_in, tokens_out, latency_ms, thumb, approval_id, created_at)
     VALUES (?, 'assistant', ?, ?, 'big_work', 'Lola', 0, ?, 0, 0, ?, ?)`
  ).run(sessionId, bericht, makeShortAnswer(bericht), estimateTokens(bericht), pendingApprovalId, nowIso());
  return {
    userMessage: db.prepare('SELECT * FROM messages WHERE id = ?').get(Number(userInsert.lastInsertRowid)) as unknown as ChatMessage,
    assistantMessage: db.prepare('SELECT * FROM messages WHERE id = ?').get(Number(asstInsert.lastInsertRowid)) as unknown as ChatMessage,
    task: {
      id: taskId,
      session_id: sessionId,
      title: titel,
      route_type: 'big_work',
      status: finalStatus,
      steps,
      created_at: ts,
      updated_at: nowIso(),
    },
    pendingApprovalId,
  };
}

export async function handleChatTurn(
  sessionId: string,
  prompt: string,
  forceMode?: RouteType
): Promise<ChatExecutionResult> {
  if (isKillSwitchActive()) {
    throw new Error('NOODSTOP is actief. Schakel Hey Lola eerst opnieuw in.');
  }

  const tsStart = nowIso();
  const cleanPrompt = prompt.trim();
  if (!cleanPrompt) {
    throw new Error('Typ of spreek eerst een vraag in.');
  }

  const vraag = herkenWorkflowVraag(cleanPrompt);
  if (vraag) {
    const gegevens = meekijkenGegevens();
    const lijst: MeekijkenLijst = maakMeekijkenLijst(gegevens.taken, gegevens.limieten);
    return maakAntwoordRonde(sessionId, cleanPrompt, maakAntwoord(lijst, vraag));
  }

  if (herkenTaakVerzoek(cleanPrompt)) {
    return verwerkChatTaak(sessionId, cleanPrompt);
  }

  const appNaam = herkenAppOpen(cleanPrompt);
  if (appNaam) {
    const uitkomst = appsKoppeling.openOpNaam(appNaam);
    return maakAntwoordRonde(sessionId, cleanPrompt, uitkomst.bericht);
  }

  if (usableProviders().length === 0) throw new Error(noAiMessage());

  // Ensure session exists & update title if first user message
  const sess = db.prepare('SELECT id, title FROM sessions WHERE id = ?').get(sessionId) as
    | { id: string; title: string }
    | undefined;
  if (!sess) {
    db.prepare('INSERT INTO sessions (id, title, project, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(
      sessionId,
      cleanPrompt.slice(0, 48),
      'Persoonlijk',
      tsStart,
      tsStart
    );
  } else if (sess.title === 'Nieuwe sessie' || sess.title === 'Welkom bij Hey Lola') {
    db.prepare('UPDATE sessions SET title = ?, updated_at = ? WHERE id = ?').run(
      cleanPrompt.slice(0, 48),
      tsStart,
      sessionId
    );
  } else {
    db.prepare('UPDATE sessions SET updated_at = ? WHERE id = ?').run(tsStart, sessionId);
  }

  // Insert user message
  const userInsert = db
    .prepare(
      `INSERT INTO messages (session_id, role, content, short_content, route_type, source_model, tokens_in, tokens_out, latency_ms, thumb, created_at)
       VALUES (?, 'user', ?, ?, NULL, NULL, ?, 0, 0, 0, ?)`
    )
    .run(sessionId, cleanPrompt, cleanPrompt, estimateTokens(cleanPrompt), tsStart);
  const userMsgId = Number(userInsert.lastInsertRowid);

  // Recent conversation context (last 6 messages)
  const historyRows = db
    .prepare('SELECT role, content FROM messages WHERE session_id = ? AND id < ? ORDER BY id DESC LIMIT 6')
    .all(sessionId, userMsgId) as Array<{ role: string; content: string }>;
  const historyText = historyRows
    .reverse()
    .map((m) => `${m.role === 'user' ? 'Gebruiker' : 'Lola'}: ${m.content}`)
    .join('\n');

  const steps: WorkflowStep[] = [
    {
      id: `step-you-${Date.now()}`,
      column: 'Jij',
      label: 'Vraag ontvangen',
      who: 'Gebruiker',
      status: 'done',
      durationMs: 0,
      tokens: estimateTokens(cleanPrompt),
      inputSummary: cleanPrompt.slice(0, 140),
      outputSummary: 'Doorgestuurd naar Lola Router',
      timestamp: tsStart,
    },
  ];

  // Route the prompt
  const route = await routePrompt(cleanPrompt, forceMode);
  steps.push({
    id: `step-router-${Date.now()}`,
    column: 'Router',
    label: route.soort === 'denktank' ? 'Naar Denktank' : route.soort === 'big_work' ? 'Naar Groot werk' : 'Direct antwoord',
    who: `Lola Router (${route.via})`,
    status: 'done',
    durationMs: route.durationMs,
    tokens: route.via === 'model' ? 45 : 0,
    inputSummary: cleanPrompt.slice(0, 120),
    outputSummary: `${route.naar} — ${route.waarom}`,
    timestamp: nowIso(),
  });

  const memoryCtx = getMemoryContext();
  let skillCtx = '';
  try {
    skillCtx = actieveSkillInstructies().tekst;
  } catch { /* skill-leesfout mag het gesprek nooit blokkeren */ }
  const riskyCheck = checkPolicyRisk(cleanPrompt);

  const stopBijNoodstop = () => {
    if (isKillSwitchActive()) throw new Error('NOODSTOP is actief. De lopende vraag is gestopt.');
  };

  const withHistory = (text: string) => (historyText ? `Eerder gesprek:\n${historyText}\n\nNieuwe vraag: ${text}` : text);

  let fullAnswer = '';
  let sourceModel = '';
  let totalLatency = route.durationMs;
  let totalTokensOut = 0;
  let pendingApprovalId: number | null = null;
  let finalTaskStatus: 'done' | 'approval' = 'done';

  if (route.soort === 'simple') {
    const t0 = Date.now();
    const res = await askFirst(rankedProviders(), {
      input: withHistory(cleanPrompt),
      system: `Je bent Lola, een warme, heldere en betrouwbare persoonlijke spraakassistent in het Nederlands (Vlaams/Nederlands natuurlijk).
${memoryCtx}
${skillCtx ? `${skillCtx}\n` : ''}Houd antwoorden standaard beknopt (3 tot 4 korte zinnen) zodat ze prettig klinken bij voorlezen, maar geef volledige waarde zonder vakjargon. Weet je iets niet zeker, zeg dat dan.`,
    });
    const dur = Date.now() - t0;
    fullAnswer = res.text;
    totalLatency += dur;
    totalTokensOut = estimateTokens(fullAnswer);
    sourceModel = res.model;

    steps.push({
      id: `step-worker-${Date.now()}`,
      column: 'Werkers',
      label: 'Snel antwoord gemaakt',
      who: res.model,
      status: 'done',
      durationMs: dur,
      tokens: totalTokensOut,
      inputSummary: cleanPrompt.slice(0, 120),
      outputSummary: makeShortAnswer(fullAnswer),
      timestamp: nowIso(),
    });
  } else if (route.soort === 'denktank') {
    // 3 invalshoeken tegelijk, over zoveel verschillende AI-families als er beschikbaar zijn
    const t0 = Date.now();
    const lenses = [
      {
        name: 'Analytisch',
        instruction: 'Geef een nuchtere, gestructureerde analyse in max 3 korte Nederlandse zinnen met focus op feiten en kwaliteit.',
      },
      {
        name: 'Pragmatisch',
        instruction: 'Geef een praktisch, tijd- en kostenbewust advies in max 3 korte Nederlandse zinnen.',
      },
      {
        name: 'Kritisch',
        instruction: 'Benoem het belangrijkste risico of tegenargument in max 3 korte Nederlandse zinnen.',
      },
    ];

    const ranked = rankedProviders();
    const team = ranked.filter((p, i) => ranked.findIndex((q) => q.family === p.family) === i).slice(0, 3);

    const settled = await Promise.all(
      lenses.map(async (lens, i) => {
        // Valt het gekozen model uit, dan neemt een ander over.
        const own = team[i % team.length];
        const order = [own, ...team.filter((p) => p !== own)];
        try {
          const a = await askFirst(order, { input: withHistory(cleanPrompt), system: lens.instruction, thinking: 'minimal' });
          return { name: `${lens.name} · ${a.model}`, model: a.model, text: a.text };
        } catch (err) {
          if (err instanceof NoodstopError) throw err;
          return null;
        }
      })
    );
    const perspectives = settled.filter((p) => p !== null);
    if (perspectives.length === 0) throw new Error(noAiMessage());
    const usedModels = [...new Set(perspectives.map((p) => p.model))];

    const parallelDur = Date.now() - t0;
    steps.push({
      id: `step-thinktank-${Date.now()}`,
      column: 'Werkers',
      label: `Denktank (${perspectives.length} invalshoeken)`,
      who: usedModels.join(', '),
      status: 'done',
      durationMs: parallelDur,
      tokens: perspectives.reduce((acc, p) => acc + estimateTokens(p.text), 0),
      inputSummary: cleanPrompt.slice(0, 120),
      outputSummary: perspectives.map((p) => `${p.name}: ${p.text.slice(0, 70)}…`).join(' | '),
      timestamp: nowIso(),
    });

    const tSynth = Date.now();
    const synthInput = `Vraag van de gebruiker: ${cleanPrompt}\n\nInbreng van ${perspectives.length} invalshoeken:\n${perspectives
      .map((p, i) => `${i + 1}. ${p.name}:\n${p.text}`)
      .join('\n\n')}`;

    const synthRes = await askFirst(rankedProviders(), {
      input: synthInput,
      system: `Je bent de Nederlandse samenvatter van Hey Lola's Denktank.
Begin met een heldere conclusie van maximaal 3 zinnen.
Voeg daarna een korte witregel toe en vat elke invalshoek puntsgewijs samen (elk 1 zin), zodat de gebruiker op "Meer" kan klikken voor alle details.`,
    });
    const synthDur = Date.now() - tSynth;
    fullAnswer = synthRes.text;
    totalLatency += parallelDur + synthDur;
    totalTokensOut = estimateTokens(fullAnswer);
    sourceModel = `Denktank: ${usedModels.join(', ')}`;

    steps.push({
      id: `step-control-${Date.now()}`,
      column: 'Controle',
      label: 'Nederlands samengevat',
      who: `Samenvatter: ${synthRes.model}`,
      status: 'done',
      durationMs: synthDur,
      tokens: totalTokensOut,
      inputSummary: `${perspectives.length} antwoorden vergeleken`,
      outputSummary: makeShortAnswer(fullAnswer),
      timestamp: nowIso(),
    });
  } else {
    // GROOT WERK: stoel 1 plant, een werker werkt uit, stoel 2 kijkt echt na (+ goedkeuring bij risico)
    const [seat1, seat2] = getManagerSeats();
    const gratisVraag =
      (uitsluitFamilie?: string) =>
      async (tekst: string, systeem: string): Promise<{ tekst: string; model: string; familie: string }> => {
        let lijst = rankedProviders();
        if (uitsluitFamilie) lijst = lijst.filter((p) => p.family !== uitsluitFamilie);
        if (lijst.length === 0) lijst = rankedProviders();
        const antwoord = await askFirst(lijst, { input: tekst, system: systeem });
        return { tekst: antwoord.text, model: antwoord.model, familie: antwoord.family };
      };

    const tPlan = Date.now();
    const plan = await claudeMetVallback(
      1,
      'plan',
      withHistory(cleanPrompt),
      `Je bent stoel 1 (plan) van Hey Lola.
Maak een kort, concreet plan van aanpak in 3 korte stappen (Nederlands). Vermeld ook of een stap goedkeuring vereist.`,
      { gratisVraag: gratisVraag() },
    );
    if (!plan.ok) throw new Error(plan.fout || 'Geen AI kon een plan maken.');
    const planText = plan.tekst ?? '';
    const planDur = Date.now() - tPlan;

    steps.push({
      id: `step-mgmt-${Date.now()}`,
      column: 'Management',
      label: 'Plan gemaakt',
      who: `Stoel 1: ${plan.model}${plan.invaller ? ` (invaller voor ${seat1.primaryName})` : ''}`,
      status: 'done',
      durationMs: planDur,
      tokens: estimateTokens(planText),
      inputSummary: cleanPrompt.slice(0, 120),
      outputSummary: planText.slice(0, 180),
      timestamp: nowIso(),
    });

    // Worker executes the actual draft/work
    const tWork = Date.now();
    const workRes = await askFirst(rankedProviders(), {
      input: `Opdracht: ${withHistory(cleanPrompt)}\n\nPlan:\n${planText}`,
      system: `Je bent de uitvoerende werker van Hey Lola. Werk de opdracht netjes en direct bruikbaar uit in het Nederlands.
${memoryCtx}
Begin met een korte samenvatting van maximaal 3 zinnen, gevolgd door een witregel en de volledige uitwerking.
Jij kan zelf niets versturen, betalen, publiceren of verwijderen. Zeg nooit dat dat gebeurd is.
${riskyCheck ? 'BELANGRIJK: Maak alleen het concept klaar. De gebruiker voert het daarna zelf uit.' : ''}`,
      thinking: 'medium',
    });
    const workDur = Date.now() - tWork;
    fullAnswer = workRes.text;
    totalLatency += planDur + workDur;
    totalTokensOut = estimateTokens(fullAnswer);
    sourceModel = workRes.model;

    steps.push({
      id: `step-work-${Date.now()}`,
      column: 'Werkers',
      label: 'Uitwerking afgerond',
      who: workRes.model,
      status: 'done',
      durationMs: workDur,
      tokens: totalTokensOut,
      inputSummary: 'Opdracht en plan van stoel 1',
      outputSummary: makeShortAnswer(fullAnswer),
      timestamp: nowIso(),
    });

    // Echte controle door stoel 2, liefst een ander model dan de werker.
    const tCheck = Date.now();
    const controle = await claudeMetVallback(
      2,
      'controle',
      `Opdracht: ${cleanPrompt}\n\nUitwerking:\n${fullAnswer}`,
      'Je kijkt werk van een andere AI na. Zet in "goed" true als de uitwerking klopt en de opdracht volgt, anders false. Zet in "opmerking" in één korte Nederlandse zin wat er mis is of ontbreekt.',
      { gratisVraag: gratisVraag(workRes.family) },
    );
    const check =
      controle.ok && controle.tekst && controle.model
        ? { tekst: controle.tekst, model: controle.model, familie: controle.bron === 'claude' ? 'claude' : 'gratis' }
        : null;
    const verdict = check ? parseJsonObject(check.tekst) : null;
    const checked = typeof verdict?.goed === 'boolean';
    const remark = typeof verdict?.opmerking === 'string' ? verdict.opmerking : '';
    const checkDur = Date.now() - tCheck;
    totalLatency += checkDur;
    if (checked && verdict?.goed === false && remark) fullAnswer += `\n\nOpmerking bij de controle: ${remark}`;
    steps.push({
      id: `step-check-${Date.now()}`,
      column: 'Controle',
      label: !checked ? 'Niet nagekeken' : verdict?.goed ? 'Nagekeken' : 'Opmerking gevonden',
      who: check
        ? `Stoel 2: ${check.model}${
            check.model === 'claude' || controle.invaller ? ` (invaller voor ${seat2.primaryName})` : ''
          }`
        : 'Geen AI beschikbaar',
      status: checked ? 'done' : 'error',
      durationMs: checkDur,
      tokens: check ? estimateTokens(check.tekst) : 0,
      inputSummary: `Uitwerking van ${workRes.model}`,
      outputSummary: checked ? remark || 'Geen opmerkingen.' : 'De controle gaf geen bruikbaar oordeel. Kijk het zelf na.',
      timestamp: nowIso(),
    });

    // Noodstop tijdens de controle: stoppen vóór er een kaart met een voorbeeld van het antwoord komt.
    stopBijNoodstop();

    if (riskyCheck) {
      finalTaskStatus = 'approval';
      const apprInsert = db
        .prepare(
          `INSERT INTO approvals (task_id, title, description, tool_name, payload_json, status, decided_at, created_at)
           VALUES (NULL, ?, ?, ?, ?, 'pending', NULL, ?)`
        )
        .run(
          riskyCheck.title,
          riskyCheck.description,
          riskyCheck.toolName,
          JSON.stringify({ prompt: cleanPrompt, preview: makeShortAnswer(fullAnswer) }),
          nowIso()
        );
      pendingApprovalId = Number(apprInsert.lastInsertRowid);
      appendAudit('policy_gate', 'policy.yaml', 'WACHT_OP_KLIK', `${riskyCheck.toolName}: ${riskyCheck.title}`);

      steps.push({
        id: `step-ctrl-${Date.now()}`,
        column: 'Controle',
        label: 'Wacht op jouw klik',
        who: 'Vaste veiligheidsregels',
        status: 'approval',
        durationMs: 0,
        tokens: 0,
        inputSummary: `Risicocontrole op tool: ${riskyCheck.toolName}`,
        outputSummary: riskyCheck.description,
        toolName: riskyCheck.toolName,
        approvalId: pendingApprovalId,
        timestamp: nowIso(),
      });
    }
  }

  // Ging de noodstop aan terwijl er gewerkt werd, dan komt er geen antwoord.
  stopBijNoodstop();

  steps.push({
    id: `step-ans-${Date.now()}`,
    column: 'Antwoord',
    label: pendingApprovalId ? 'Concept getoond' : 'Antwoord klaar',
    who: sourceModel,
    status: pendingApprovalId ? 'approval' : 'done',
    durationMs: 0,
    tokens: totalTokensOut,
    inputSummary: `Route: ${route.soort}`,
    outputSummary: makeShortAnswer(fullAnswer),
    timestamp: nowIso(),
  });

  // Save task
  const tsEnd = nowIso();
  const taskTitle =
    cleanPrompt.length > 34 ? cleanPrompt.slice(0, 32).trim() + '…' : cleanPrompt;
  const taskInsert = db
    .prepare(
      `INSERT INTO tasks (session_id, title, route_type, status, steps_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(sessionId, taskTitle, route.soort, finalTaskStatus, JSON.stringify(steps), tsStart, tsEnd);
  const taskId = Number(taskInsert.lastInsertRowid);

  if (pendingApprovalId) {
    db.prepare('UPDATE approvals SET task_id = ? WHERE id = ?').run(taskId, pendingApprovalId);
  }

  // Save assistant message
  const shortText = makeShortAnswer(fullAnswer);
  const asstInsert = db
    .prepare(
      `INSERT INTO messages (session_id, role, content, short_content, route_type, source_model, tokens_in, tokens_out, latency_ms, thumb, approval_id, created_at)
       VALUES (?, 'assistant', ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
    )
    .run(
      sessionId,
      fullAnswer,
      shortText,
      route.soort,
      sourceModel,
      estimateTokens(cleanPrompt),
      totalTokensOut,
      totalLatency,
      pendingApprovalId,
      tsEnd
    );
  const asstMsgId = Number(asstInsert.lastInsertRowid);

  const userMessage = db.prepare('SELECT * FROM messages WHERE id = ?').get(userMsgId) as unknown as ChatMessage;
  const assistantMessage = db.prepare('SELECT * FROM messages WHERE id = ?').get(asstMsgId) as unknown as ChatMessage;

  return {
    userMessage,
    assistantMessage,
    task: {
      id: taskId,
      session_id: sessionId,
      title: taskTitle,
      route_type: route.soort,
      status: finalTaskStatus,
      steps,
      created_at: tsStart,
      updated_at: tsEnd,
    },
    pendingApprovalId,
  };
}

function noodstopFout(): Error {
  return new Error('NOODSTOP is actief. Schakel Hey Lola eerst opnieuw in.');
}

export async function runCitrepEvaluationRound(bron: RondeBron = 'handmatig', nu: Date = new Date()) {
  if (isKillSwitchActive()) throw noodstopFout();
  const pool = usableProviders();
  const pick = <T,>(list: T[]): T => list[Math.floor(Math.random() * list.length)];
  if (new Set(pool.map((p) => p.family)).size < 2) {
    throw new Error("Voor een eerlijke ronde zijn minstens 2 verschillende AI's met een sleutel nodig. Nu kan er niemand anders beoordelen.");
  }
  const candidate = pick(pool);
  const judge = pick(pool.filter((p) => p.family !== candidate.family));

  const samplePrompts = [
    { type: 'Snel antwoord', q: 'Vat in 3 zinnen samen waarom rustpauzes helpen bij focuswerk.' },
    { type: 'Samenvatten', q: 'Geef de 3 kernregels voor een veilige thuiswerkplek.' },
    { type: 'Plan & structuur', q: 'Maak een kort stappenplan voor het voorbereiden van een sollicitatiegesprek.' },
  ];
  const chosen = pick(samplePrompts);

  const rondeId = beginCitrepRonde(nu, bron);
  let uitkomst: 'ok' | 'afgebroken' | 'fout' = 'fout';
  try {
    const answer = await askModel(candidate, {
      input: chosen.q,
      system: 'Antwoord kort en natuurlijk in het Nederlands (max 3 zinnen).',
      thinking: 'minimal',
    });
    if (isKillSwitchActive()) {
      uitkomst = 'afgebroken';
      throw noodstopFout();
    }
    const latencyMs = answer.latencyMs;
    const answerText = answer.text;

    const judged = await askModel(judge, {
      input: `Vraag: ${chosen.q}\nAntwoord van anonieme kandidaat: ${answerText}`,
      system:
        'Je bent een blind jurylid. Zet in "score" een eerlijk cijfer van 1.0 tot 5.0 en in "reason" één korte Nederlandse reden. Gebruik de hele schaal.',
      thinking: 'minimal',
      json: true,
    });
    if (isKillSwitchActive()) {
      uitkomst = 'afgebroken';
      throw noodstopFout();
    }
    const parsed = parseJsonObject(judged.text);
    const score = Number(parsed?.score);
    if (!parsed || !Number.isFinite(score) || score < 1 || score > 5) {
      throw new Error(`${judge.model} gaf geen geldig cijfer. Er is niets opgeslagen.`);
    }
    const reason = typeof parsed.reason === 'string' ? parsed.reason : 'Geen reden gegeven.';
    const hardFacts = latencyMs < 1200 ? 4.6 : latencyMs < 2500 ? 4.2 : 3.6;

    db.prepare(
      `INSERT INTO scores (candidate_model, judge_model, judge_family, task_type, score, calibration_ok, jury_weight, hard_facts_score, latency_ms, failed, user_thumb, reason, answer_excerpt, created_at)
       VALUES (?, ?, ?, ?, ?, 1, 1.0, ?, ?, 0, 0, ?, ?, ?)`
    ).run(
      candidate.model,
      judge.model,
      judge.family,
      chosen.type,
      score,
      hardFacts,
      latencyMs,
      reason,
      answerText.slice(0, 140),
      nowIso()
    );

    db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('last_citrep_round', ?)").run(nowIso());
    appendAudit('citrep_round', 'citrep', 'OK', `Blinde ronde: ${candidate.model} beoordeeld door ${judge.model} (${score}/5)`);
    uitkomst = 'ok';

    return {
      candidate: candidate.model,
      judge: judge.model,
      taskType: chosen.type,
      score,
      reason,
      latencyMs,
    };
  } finally {
    eindigCitrepRonde(rondeId, uitkomst);
  }
}
