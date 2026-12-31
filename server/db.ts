import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type {
  ApprovalRecord,
  AuditEntry,
  ChatMessage,
  CitrepCandidate,
  CitrepResponse,
  JuryEvaluator,
  LolaSettings,
  ManagerInstelling,
  ProgrammaInstelling,
  ManagerInstellingen,
  ManagerSeatStatus,
  MemoryItem,
  ProviderUsage,
  SessionSummary,
  TaskRecord,
  WorkflowStep,
} from '../src/types.ts';
import { lokaleDag } from './rondes.ts';
import { Taken } from './taken.ts';
import type { RondeStand } from './rondes.ts';

const DATA_DIR = path.resolve(process.env.LOLA_DATA_DIR || path.join(process.cwd(), 'data'));
const DB_PATH = path.join(DATA_DIR, 'lola.db');
const MEMORY_MD_PATH = path.join(DATA_DIR, 'memory.md');
const AUDIT_LOG_PATH = path.join(DATA_DIR, 'audit.log');
const KILL_SWITCH_PATH = path.join(DATA_DIR, 'KILL_SWITCH');

fs.mkdirSync(DATA_DIR, { recursive: true });

export const db = new DatabaseSync(DB_PATH);
// Een tweede proces (of Windows dat de vorige nog afsluit) mag niet meteen "database is locked" geven.
db.exec('PRAGMA busy_timeout = 5000;');
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

// Exact 8 core tables from the Hey Lola specification + supporting session/settings/audit tables
db.exec(`
  CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    project TEXT NOT NULL DEFAULT 'Persoonlijk',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL,
    role TEXT NOT NULL,
    content TEXT NOT NULL,
    short_content TEXT NOT NULL,
    route_type TEXT,
    source_model TEXT,
    tokens_in INTEGER NOT NULL DEFAULT 0,
    tokens_out INTEGER NOT NULL DEFAULT 0,
    latency_ms INTEGER NOT NULL DEFAULT 0,
    thumb INTEGER NOT NULL DEFAULT 0,
    approval_id INTEGER,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS usage (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    provider TEXT NOT NULL,
    model TEXT NOT NULL UNIQUE,
    family TEXT NOT NULL,
    alias TEXT NOT NULL,
    env_key TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1,
    requests_today INTEGER NOT NULL DEFAULT 0,
    tokens_today INTEGER NOT NULL DEFAULT 0,
    daily_limit INTEGER NOT NULL DEFAULT 1000,
    status TEXT NOT NULL DEFAULT 'beschikbaar',
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS cooldown (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    entity_type TEXT NOT NULL,
    entity_name TEXT NOT NULL,
    reason TEXT NOT NULL,
    until_ts TEXT NOT NULL,
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL,
    title TEXT NOT NULL,
    route_type TEXT NOT NULL,
    status TEXT NOT NULL,
    steps_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS scores (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    candidate_model TEXT NOT NULL,
    judge_model TEXT NOT NULL,
    judge_family TEXT NOT NULL,
    task_type TEXT NOT NULL,
    score REAL NOT NULL,
    calibration_ok INTEGER NOT NULL DEFAULT 1,
    jury_weight REAL NOT NULL DEFAULT 1.0,
    hard_facts_score REAL NOT NULL DEFAULT 4.2,
    latency_ms INTEGER NOT NULL DEFAULT 850,
    failed INTEGER NOT NULL DEFAULT 0,
    user_thumb INTEGER NOT NULL DEFAULT 0,
    reason TEXT NOT NULL,
    answer_excerpt TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS citrep_rounds (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    dag TEXT NOT NULL,
    bron TEXT NOT NULL DEFAULT 'handmatig',
    gestart TEXT NOT NULL,
    afgerond TEXT,
    uitkomst TEXT NOT NULL DEFAULT 'bezig'
  );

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

  CREATE TABLE IF NOT EXISTS memory (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    category TEXT NOT NULL DEFAULT 'Voorkeur',
    content TEXT NOT NULL,
    source TEXT NOT NULL DEFAULT 'gebruiker',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS manager_calls (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    seat INTEGER NOT NULL,
    manager_name TEXT NOT NULL,
    is_invaller INTEGER NOT NULL DEFAULT 0,
    action_type TEXT NOT NULL,
    status TEXT NOT NULL,
    latency_ms INTEGER NOT NULL DEFAULT 0,
    error_msg TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS manager_verbruik (
    manager TEXT NOT NULL,
    datum TEXT NOT NULL,
    aantal INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (manager, datum)
  );

  CREATE TABLE IF NOT EXISTS manager_cooldown (
    manager TEXT PRIMARY KEY,
    tot TEXT NOT NULL,
    reden TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS apps (
    id TEXT PRIMARY KEY,
    naam TEXT NOT NULL,
    uitleg TEXT NOT NULL DEFAULT '',
    versie TEXT NOT NULL DEFAULT '',
    soort TEXT NOT NULL,
    adres TEXT NOT NULL,
    argumenten TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS audit_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    action TEXT NOT NULL,
    actor TEXT NOT NULL,
    outcome TEXT NOT NULL,
    detail TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
`);

export const STANDAARD_PROGRAMMAS: ProgrammaInstelling[] = [
  { id: 'kilo', naam: 'Kilo', commando: 'kilo', model: 'free', aan: false },
  { id: 'opencode', naam: 'OpenCode', commando: 'opencode', model: 'free', aan: false },
];

export const DEFAULT_SETTINGS: LolaSettings = {
  theme: 'lola',
  reducedMotion: false,
  showMascot: true,
  voiceSpeed: 1.0,
  voiceId: null,
  pauseMs: 1200,
  wakeWordEnabled: false,
  ttsEnabled: true,
  citrepBackground: false,
  language: 'nl-BE',
  activeProject: 'Persoonlijk',
  projects: ['Persoonlijk', 'Sollicitaties', 'Huis & Admin'],
  skills: [
    {
      id: 'samenvatten',
      name: 'Kort samenvatten',
      description: 'Vat lange teksten en vergaderingen samen in maximaal 4 regels.',
      enabled: false,
    },
    {
      id: 'denktank',
      name: 'Denktank vergelijker',
      description: 'Zet 3 AI-perspectieven naast elkaar en maakt één Nederlands overzicht.',
      enabled: false,
    },
    {
      id: 'concept-mail',
      name: 'Veilige concept-mail',
      description: 'Schrijft een concept-mail maar wacht altijd op jouw goedkeuring vóór verzenden.',
      enabled: false,
    },
    {
      id: 'planning',
      name: 'Stappenplan & risico-check',
      description: 'Splits grote opdrachten op via Stoel 1 (plan) en Stoel 2 (verdelen).',
      enabled: false,
    },
  ],
  managerInstelling: { enabled: false, dagMaximum: 10 },
  werkmap: null,
  programmas: STANDAARD_PROGRAMMAS.map((p) => ({ ...p })),
};

function nowIso(): string {
  return new Date().toISOString();
}

export function appendAudit(action: string, actor: string, outcome: string, detail: string) {
  const ts = nowIso();
  // Never store secrets or keys in audit log
  const safeDetail = detail.replace(/(AIza[0-9A-Za-z\-_]{20,}|sk-[0-9A-Za-z\-_]{16,}|gsk_[0-9A-Za-z\-_]{16,})/g, '[VERBORGEN]');
  db.prepare(
    'INSERT INTO audit_log (action, actor, outcome, detail, created_at) VALUES (?, ?, ?, ?, ?)'
  ).run(action, actor, outcome, safeDetail, ts);
  try {
    fs.appendFileSync(AUDIT_LOG_PATH, `${ts} | ${actor} | ${action} | ${outcome} | ${safeDetail}\n`, 'utf8');
  } catch {
    // Non-fatal if filesystem is read-only
  }
}

export function syncMemoryMarkdown() {
  const rows = db.prepare('SELECT category, content, created_at FROM memory ORDER BY id DESC').all() as Array<{
    category: string;
    content: string;
    created_at: string;
  }>;
  const lines = ['# Hey Lola — Geheugen', ''];
  for (const r of rows) {
    lines.push(`- [${r.category}] ${r.content} (${r.created_at.slice(0, 10)})`);
  }
  try {
    fs.writeFileSync(MEMORY_MD_PATH, lines.join('\n') + '\n', 'utf8');
  } catch {
    // ignore
  }
}

export function isKillSwitchActive(): boolean {
  if (fs.existsSync(KILL_SWITCH_PATH)) return true;
  const row = db.prepare("SELECT value FROM settings WHERE key = 'kill_switch'").get() as { value: string } | undefined;
  return row?.value === 'true';
}

export function setKillSwitch(active: boolean) {
  db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('kill_switch', ?)").run(active ? 'true' : 'false');
  try {
    if (active) {
      fs.writeFileSync(KILL_SWITCH_PATH, `NOODSTOP geactiveerd op ${nowIso()}\n`, 'utf8');
    } else if (fs.existsSync(KILL_SWITCH_PATH)) {
      fs.unlinkSync(KILL_SWITCH_PATH);
    }
  } catch {
    // ignore
  }
  appendAudit('kill_switch', 'gebruiker', active ? 'GEACTIVEERD' : 'HERSTELD', active ? 'Alle acties geblokkeerd via NOODSTOP' : 'Werkplek opnieuw ingeschakeld');
}

/** Gratis modellen, nagekeken op 28-12-2026. Namen veranderen vaak: aanpassen kan in Instellingen > AI's. */
const DEFAULT_PROVIDERS: Array<[string, string, string, string, string, number]> = [
  ['Google AI Studio', 'gemini-flash-lite-latest', 'gemini', 'lola-fast', 'GEMINI_API_KEY', 200],
  ['Groq', 'openai/gpt-oss-120b', 'gpt-oss', 'lola-fast', 'GROQ_API_KEY', 200],
  ['OpenRouter :free', 'z-ai/glm-5.3:free', 'glm', 'lola-long', 'OPENROUTER_API_KEY', 40],
  ['OpenRouter :free', 'nvidia/nemotron-3-ultra-550b-a55b:free', 'nemotron', 'lola-long', 'OPENROUTER_API_KEY', 40],
  ['OpenRouter :free', 'google/gemma-4-31b-it:free', 'gemma', 'lola-fast', 'OPENROUTER_API_KEY', 40],
];

function insertDefaultProviders() {
  const insert = db.prepare(
    `INSERT OR IGNORE INTO usage (provider, model, family, alias, env_key, enabled, requests_today, tokens_today, daily_limit, status, updated_at)
     VALUES (?, ?, ?, ?, ?, 1, 0, 0, ?, 'beschikbaar', ?)`
  );
  for (const p of DEFAULT_PROVIDERS) insert.run(...p, nowIso());
}

function seedIfEmpty() {
  const countRow = db.prepare('SELECT COUNT(*) as c FROM usage').get() as { c: number };
  if (countRow.c > 0) return;

  const ts = nowIso();

  // Seed default settings
  db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('app_settings', ?)").run(
    JSON.stringify(DEFAULT_SETTINGS)
  );

  // Seed default session
  const sessionId = 'sessie-welkom';
  db.prepare('INSERT INTO sessions (id, title, project, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(
    sessionId,
    'Welkom bij Hey Lola',
    'Persoonlijk',
    ts,
    ts
  );

  const welcome =
    'Hoi! Ik ben Lola. Stel een snelle vraag, laat de denktank vergelijken, of geef groot werk door. Mailen, betalen of verwijderen kan ik nog niet: ik maak alleen het concept.';
  db.prepare(
    `INSERT INTO messages (session_id, role, content, short_content, route_type, source_model, tokens_in, tokens_out, latency_ms, thumb, created_at)
     VALUES (?, 'assistant', ?, ?, NULL, NULL, 0, 0, 0, 0, ?)`
  ).run(sessionId, welcome, welcome, ts);

  insertDefaultProviders();

  // Seed initial memory
  const insertMem = db.prepare('INSERT INTO memory (category, content, source, created_at) VALUES (?, ?, ?, ?)');
  insertMem.run('Voorkeur', 'Antwoord standaard kort in het Nederlands (max 4 regels), met knop Meer voor uitleg.', 'systeem', ts);
  insertMem.run('Veiligheid', 'Nooit mails versturen, solliciteren, betalen, publiceren of verwijderen zonder klik op Goed.', 'policy.yaml', ts);
  insertMem.run('Werkplek', 'Actief thema standaard op Lola (donkerblauw met teal en keeshond-mascotte).', 'systeem', ts);
  syncMemoryMarkdown();

  // Seed one initial completed task in activity history
  const initialSteps: WorkflowStep[] = [
    {
      id: 'init-1',
      column: 'Jij',
      label: 'Werkplek geopend',
      who: 'Gebruiker',
      status: 'done',
      durationMs: 12,
      tokens: 0,
      inputSummary: 'Hey Lola opgestart',
      outputSummary: 'Sessie klaar voor spraak en tekst',
      timestamp: ts,
    },
    {
      id: 'init-2',
      column: 'Router',
      label: 'Regels geladen',
      who: 'Lola Router',
      status: 'done',
      durationMs: 8,
      tokens: 0,
      inputSummary: 'Policy & providers geladen uit SQLite (WAL)',
      outputSummary: 'Router, goedkeuringen en noodstop geladen',
      timestamp: ts,
    },
    {
      id: 'init-3',
      column: 'Antwoord',
      label: 'Lola staat klaar',
      who: 'Lola',
      status: 'done',
      durationMs: 0,
      tokens: 0,
      inputSummary: 'Welkomstgroet',
      outputSummary: 'Klaar om te luisteren of te typen.',
      timestamp: ts,
    },
  ];

  db.prepare(
    `INSERT INTO tasks (session_id, title, route_type, status, steps_json, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(sessionId, 'Werkplek opgestart', 'simple', 'done', JSON.stringify(initialSteps), ts, ts);

  appendAudit('startup', 'systeem', 'OK', 'Hey Lola SQLite WAL database geïnitialiseerd met 8 kerntabellen');
}

/**
 * Versie 1: de eerste versie van de app vulde de database met verzonnen scores en
 * verbruik, en liet één model zichzelf beoordelen onder andere namen. Die cijfers gaan
 * weg. Gesprekken, geheugen, goedkeuringen en het auditlog blijven staan. Er wordt eerst
 * een kopie gemaakt.
 */
function cleanDemoData() {
  const version = (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;
  if (version >= 1) return;

  const isOld = (db.prepare('SELECT COUNT(*) as c FROM usage').get() as { c: number }).c > 0;
  if (isOld) {
    const backup = path.join(DATA_DIR, `lola-voor-opschoning-${Date.now()}.db`);
    db.prepare('VACUUM INTO ?').run(backup);
    db.exec(`
      DELETE FROM scores;
      DELETE FROM manager_calls;
      DELETE FROM settings WHERE key = 'last_citrep_round';
      UPDATE usage SET requests_today = 0, tokens_today = 0;
      DELETE FROM usage WHERE model IN
        ('llama-3.3-70b-versatile', 'qwen-2.5-72b:free', 'deepseek-r1:free', 'mistral-small-3.1:free');
    `);
    insertDefaultProviders();
    const { wakeWordEnabled, citrepBackground } = DEFAULT_SETTINGS;
    saveSettings({ wakeWordEnabled, citrepBackground });
    appendAudit('opschoning', 'systeem', 'OK', `Verzonnen scores en verbruik verwijderd; kopie: ${path.basename(backup)}`);
  }
  db.exec('PRAGMA user_version = 1');
}

cleanDemoData();
seedIfEmpty();

function migrateGeminiHelium() {
  db.exec(`
    DELETE FROM usage WHERE model = 'gemini-helium';
    DELETE FROM scores WHERE candidate_model = 'gemini-helium';
  `);
  insertDefaultProviders();
}
migrateGeminiHelium();

// ── Query helpers ──

/**
 * De skills zijn nog niet gebouwd: het scherm zet ze hard op uit. De server zegt
 * hetzelfde, ook als een oude bewaarde instelling "aan" zei. Zo kan /api/status
 * nooit iets beloven wat er niet is.
 */
function metSkillsUit(instellingen: LolaSettings): LolaSettings {
  return { ...instellingen, skills: (instellingen.skills ?? []).map((s) => ({ ...s, enabled: false })) };
}

export function getSettings(): LolaSettings {
  const row = db.prepare("SELECT value FROM settings WHERE key = 'app_settings'").get() as { value: string } | undefined;
  if (!row) return { ...DEFAULT_SETTINGS };
  try {
    return metSkillsUit({ ...DEFAULT_SETTINGS, ...(JSON.parse(row.value) as Partial<LolaSettings>) });
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(partial: Partial<LolaSettings>): LolaSettings {
  const huidig = getSettings();
  const merged: LolaSettings = { ...huidig, ...partial };
  if (partial.managerInstelling) {
    const bestaand = (huidig.managerInstelling ?? { enabled: false, dagMaximum: 10 }) as ManagerInstelling & {
      antigravity?: ManagerInstelling;
    };
    const meegeleverd = partial.managerInstelling as ManagerInstelling & { antigravity?: ManagerInstelling };
    const anti = meegeleverd.antigravity ?? bestaand.antigravity;
    const nieuweClaude: ManagerInstelling = {
      enabled: partial.managerInstelling.enabled ?? bestaand.enabled,
      dagMaximum: normaliseerMaximum(partial.managerInstelling.dagMaximum ?? bestaand.dagMaximum),
    };
    merged.managerInstelling = {
      ...nieuweClaude,
      ...(anti ? { antigravity: {
        enabled: anti.enabled === true,
        dagMaximum: normaliseerMaximum(anti.dagMaximum),
      } } : {}),
    } as ManagerInstelling;
  }
  if ('werkmap' in partial) {
    const pad = partial.werkmap;
    merged.werkmap = typeof pad === 'string' && pad.trim() ? path.resolve(pad.trim()) : null;
  }
  if ('programmas' in partial) {
    const lijst = Array.isArray(partial.programmas) ? partial.programmas : [];
    merged.programmas = STANDAARD_PROGRAMMAS.map((standaard) => {
      const gevonden = lijst.find((p) => p && p.id === standaard.id);
      return {
        ...standaard,
        commando: typeof gevonden?.commando === 'string' && gevonden.commando.trim()
          ? gevonden.commando.trim().slice(0, 300)
          : standaard.commando,
        model: typeof gevonden?.model === 'string' && gevonden.model.trim()
          ? gevonden.model.trim().slice(0, 100)
          : standaard.model,
        aan: gevonden?.aan === true,
      };
    });
  }
  const eerlijk = metSkillsUit(merged);
  db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('app_settings', ?)").run(JSON.stringify(eerlijk));
  appendAudit('settings_update', 'gebruiker', 'OK', `Instellingen bijgewerkt: ${Object.keys(partial).join(', ')}`);
  return eerlijk;
}

function normaliseerMaximum(gegeven: number | undefined): number {
  if (typeof gegeven !== 'number' || !Number.isFinite(gegeven) || gegeven < 1) return 10;
  return Math.min(10_000, Math.trunc(gegeven));
}

export function getManagerInstellingen(): ManagerInstellingen & { antigravity: ManagerInstelling } {
  const instelling = (getSettings().managerInstelling ?? { enabled: false, dagMaximum: 10 }) as ManagerInstelling & {
    antigravity?: ManagerInstelling;
  };
  const antigravity = instelling.antigravity ?? { enabled: false, dagMaximum: 10 };
  return {
    claude: {
      enabled: Boolean(instelling.enabled),
      dagMaximum: normaliseerMaximum(instelling.dagMaximum),
    },
    antigravity: {
      enabled: antigravity.enabled === true,
      dagMaximum: normaliseerMaximum(antigravity.dagMaximum),
    },
  };
}

export function saveManagerInstellingen(partial: Partial<ManagerInstelling>): ManagerInstelling {
  const bestaand = getManagerInstellingen().claude;
  const volgende: ManagerInstelling = {
    enabled: partial.enabled ?? bestaand.enabled,
    dagMaximum: normaliseerMaximum(partial.dagMaximum ?? bestaand.dagMaximum),
  };
  saveSettings({ managerInstelling: volgende });
  return volgende;
}

export function saveAntigravityInstellingen(partial: Partial<ManagerInstelling>): ManagerInstelling {
  const bestaand = getManagerInstellingen().antigravity;
  const volgende: ManagerInstelling = {
    enabled: partial.enabled ?? bestaand.enabled,
    dagMaximum: normaliseerMaximum(partial.dagMaximum ?? bestaand.dagMaximum),
  };
  const huidig = getSettings().managerInstelling ?? { enabled: false, dagMaximum: 10 };
  saveSettings({
    managerInstelling: {
      ...(huidig as ManagerInstelling & { antigravity?: ManagerInstelling }),
      antigravity: volgende,
    } as ManagerInstelling,
  });
  return volgende;
}

export function managerGebruik(manager: string, nu: Date = new Date()): number {
  const rij = db
    .prepare('SELECT aantal FROM manager_verbruik WHERE manager = ? AND datum = ?')
    .get(manager, nu.toISOString().slice(0, 10)) as { aantal: number } | undefined;
  return Number(rij?.aantal ?? 0);
}

export function managerCooldownTot(manager: string, nu: Date = new Date()): string | null {
  const rij = db
    .prepare('SELECT tot FROM manager_cooldown WHERE manager = ? AND tot > ?')
    .get(manager, nu.toISOString()) as { tot: string } | undefined;
  return rij?.tot ?? null;
}

export function setManagerCooldownTot(manager: string, tot: string, reden: string, nu: Date = new Date()): void {
  db.prepare(
    'INSERT OR REPLACE INTO manager_cooldown (manager, tot, reden, updated_at) VALUES (?, ?, ?, ?)'
  ).run(manager, tot, reden, nu.toISOString());
}

export function reserveManager(
  manager: string,
  maximum: number,
  moment: Date = new Date(),
): { ok: boolean; gebruikt: number; maximum: number; cooldownTot: string | null } {
  const nu = moment.toISOString();
  const vandaag = nu.slice(0, 10);
  db.exec('BEGIN IMMEDIATE');
  try {
    const cooldown = db
      .prepare('SELECT tot FROM manager_cooldown WHERE manager = ? AND tot > ?')
      .get(manager, nu) as { tot: string } | undefined;
    if (cooldown) {
      db.exec('COMMIT');
      return { ok: false, gebruikt: managerGebruik(manager, moment), maximum, cooldownTot: cooldown.tot };
    }

    const bestaand = db
      .prepare('SELECT aantal FROM manager_verbruik WHERE manager = ? AND datum = ?')
      .get(manager, vandaag) as { aantal: number } | undefined;
    const gebruikt = Number(bestaand?.aantal ?? 0);
    if (gebruikt >= maximum) {
      db.exec('COMMIT');
      return { ok: false, gebruikt, maximum, cooldownTot: null };
    }

    if (bestaand) {
      db.prepare('UPDATE manager_verbruik SET aantal = ?, updated_at = ? WHERE manager = ? AND datum = ?')
        .run(gebruikt + 1, nu, manager, vandaag);
    } else {
      db.prepare('INSERT INTO manager_verbruik (manager, datum, aantal, updated_at) VALUES (?, ?, 1, ?)')
        .run(manager, vandaag, nu);
    }
    db.exec('COMMIT');
    return { ok: true, gebruikt: gebruikt + 1, maximum, cooldownTot: null };
  } catch (fout) {
    try {
      db.exec('ROLLBACK');
    } catch {
      throw fout;
    }
    throw fout;
  }
}

export function logManagerCall(
  seat: number,
  manager: string,
  isInvaller: boolean,
  actionType: 'plan' | 'controle',
  status: string,
  latencyMs: number,
  errorMsg: string | null,
  nu: Date = new Date(),
): void {
  db.prepare(
    'INSERT INTO manager_calls (seat, manager_name, is_invaller, action_type, status, latency_ms, error_msg, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(seat, manager, isInvaller ? 1 : 0, actionType, status, latencyMs, errorMsg, nu.toISOString());
}

export function getSessions(search?: string): SessionSummary[] {
  const rows = db.prepare(`
    SELECT s.id, s.title, s.project, s.created_at, s.updated_at,
           (SELECT COUNT(*) FROM messages m WHERE m.session_id = s.id) as message_count
    FROM sessions s
    ORDER BY s.updated_at DESC
  `).all() as unknown as SessionSummary[];

  if (!search || !search.trim()) return rows;
  const q = search.trim().toLowerCase();
  return rows.filter(
    (r) => r.title.toLowerCase().includes(q) || r.project.toLowerCase().includes(q)
  );
}

export function createSession(title: string, project: string): SessionSummary {
  const id = `sessie-${Date.now()}`;
  const ts = nowIso();
  db.prepare('INSERT INTO sessions (id, title, project, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(
    id,
    title || 'Nieuwe sessie',
    project || 'Persoonlijk',
    ts,
    ts
  );
  return { id, title: title || 'Nieuwe sessie', project: project || 'Persoonlijk', message_count: 0, created_at: ts, updated_at: ts };
}

export function deleteSession(id: string) {
  db.prepare('DELETE FROM messages WHERE session_id = ?').run(id);
  db.prepare('DELETE FROM tasks WHERE session_id = ?').run(id);
  db.prepare('DELETE FROM sessions WHERE id = ?').run(id);
}

export function getMessages(sessionId: string): ChatMessage[] {
  return db.prepare('SELECT * FROM messages WHERE session_id = ? ORDER BY id ASC').all(sessionId) as unknown as ChatMessage[];
}

export function getRecentTasks(limit = 5): TaskRecord[] {
  const rows = db.prepare('SELECT * FROM tasks ORDER BY id DESC LIMIT ?').all(limit) as Array<{
    id: number;
    session_id: string;
    title: string;
    route_type: 'simple' | 'denktank' | 'big_work';
    status: 'waiting' | 'busy' | 'done' | 'approval' | 'error';
    steps_json: string;
    created_at: string;
    updated_at: string;
  }>;
  return rows.map((r) => ({
    id: r.id,
    session_id: r.session_id,
    title: r.title,
    route_type: r.route_type,
    status: r.status,
    steps: leesStappen(r.steps_json),
    created_at: r.created_at,
    updated_at: r.updated_at,
  }));
}

/**
 * Stappen uit de database lezen. Is de tekst beschadigd, dan geven we een lege
 * lijst terug in plaats van het hele scherm te laten crashen.
 */
function leesStappen(stepsJson: string): WorkflowStep[] {
  try {
    const gelezen = JSON.parse(stepsJson);
    return Array.isArray(gelezen) ? (gelezen as WorkflowStep[]) : [];
  } catch {
    return [];
  }
}

let takenWinkel: Taken | null = null;

/** De tabel `taken` uit stap 5, voor het scherm Meekijken en de API. */
export function getTaken(): Taken {
  takenWinkel ??= new Taken(db);
  return takenWinkel;
}

export const ALLOWED_ENV_KEYS = ['GEMINI_API_KEY', 'GROQ_API_KEY', 'OPENROUTER_API_KEY'];

export function hasKey(envKey: string): boolean {
  const value = ALLOWED_ENV_KEYS.includes(envKey) ? process.env[envKey]?.trim() : '';
  return Boolean(value) && !value!.startsWith('MY_');
}

/** Zet de dagtellers op nul zodra er een nieuwe dag begint. */
function resetDailyUsage() {
  const now = nowIso();
  db.prepare(
    'UPDATE usage SET requests_today = 0, tokens_today = 0, updated_at = ? WHERE substr(updated_at, 1, 10) < ?'
  ).run(now, now.slice(0, 10));
}

export function recordUsage(model: string, charsIn: number, charsOut: number) {
  resetDailyUsage();
  db.prepare(
    'UPDATE usage SET requests_today = requests_today + 1, tokens_today = tokens_today + ?, updated_at = ? WHERE model = ?'
  ).run(Math.ceil((charsIn + charsOut) / 4), nowIso(), model);
}

export function setProviderCooldown(model: string, reason: string, minutes: number) {
  db.prepare("UPDATE cooldown SET active = 0 WHERE entity_type = 'provider' AND entity_name = ?").run(model);
  db.prepare(
    "INSERT INTO cooldown (entity_type, entity_name, reason, until_ts, active, created_at) VALUES ('provider', ?, ?, ?, 1, ?)"
  ).run(model, reason, new Date(Date.now() + minutes * 60_000).toISOString(), nowIso());
}

export function getProviders(): ProviderUsage[] {
  resetDailyUsage();
  const now = nowIso();
  const rows = db.prepare('SELECT * FROM usage ORDER BY id ASC').all() as Array<Omit<ProviderUsage, 'cooldown_until'>>;
  const cooldowns = db.prepare(
    "SELECT entity_name, until_ts FROM cooldown WHERE entity_type = 'provider' AND active = 1 AND until_ts > ?"
  ).all(now) as Array<{ entity_name: string; until_ts: string }>;
  const cdMap = new Map(cooldowns.map((c) => [c.entity_name, c.until_ts]));
  return rows.map((r) => ({
    ...r,
    cooldown_until: cdMap.get(r.model) || null,
    status: !r.enabled ? 'uit' : !hasKey(r.env_key) ? 'geen sleutel' : cdMap.has(r.model) ? 'cooldown' : r.requests_today >= r.daily_limit ? 'limiet bereikt' : 'beschikbaar',
  }));
}

export type RondeBron = 'handmatig' | 'achtergrond';
export type RondeUitkomst = 'ok' | 'afgebroken' | 'fout';

/** Legt vast dat er echt een ronde begint. Eén rij per ronde, niet per score. */
export function beginCitrepRonde(nu = new Date(), bron: RondeBron = 'handmatig'): number {
  const result = db
    .prepare("INSERT INTO citrep_rounds (dag, bron, gestart, uitkomst) VALUES (?, ?, ?, 'bezig')")
    .run(lokaleDag(nu), bron, nu.toISOString());
  return Number(result.lastInsertRowid);
}

export function eindigCitrepRonde(id: number, uitkomst: RondeUitkomst, nu = new Date()): void {
  db.prepare('UPDATE citrep_rounds SET afgerond = ?, uitkomst = ? WHERE id = ?').run(nu.toISOString(), uitkomst, id);
}

/** Aantal echte ronde-uitvoeringen op de plaatselijke dag van `nu`. */
export function aantalRondesVandaag(nu = new Date()): number {
  const rij = db.prepare('SELECT COUNT(*) as c FROM citrep_rounds WHERE dag = ?').get(lokaleDag(nu)) as { c: number };
  return rij.c;
}

export function laatsteGebruikersvraag(): Date | null {
  const rij = db.prepare("SELECT MAX(created_at) as ts FROM messages WHERE role = 'user'").get() as
    | { ts: string | null }
    | undefined;
  if (!rij?.ts) return null;
  const datum = new Date(rij.ts);
  return Number.isNaN(datum.getTime()) ? null : datum;
}

export function getRondeStand(nu: Date): RondeStand {
  const families = new Set(
    getProviders()
      .filter((p) => p.status === 'beschikbaar')
      .map((p) => p.family)
  );
  return {
    schakelaar: getSettings().citrepBackground,
    dag: lokaleDag(nu),
    rondesVandaag: aantalRondesVandaag(nu),
    laatsteVraag: laatsteGebruikersvraag(),
    bruikbareFamilies: families.size,
    noodstop: isKillSwitchActive(),
    rondeBezig: false,
  };
}

type ScoreRij = {
  candidate_model: string;
  judge_model: string;
  judge_family: string;
  score: number;
};

/**
 * Jury-controle: gemiddelde, spreiding en voorkeur per beoordelaar.
 * Het adviesgewicht (0,5 bij opvallend gedrag, anders 1,0) telt mee in de score.
 */
function berekenJuryControl(scores: ScoreRij[]): JuryEvaluator[] {
  const judgesMap = new Map<string, ScoreRij[]>();
  for (const s of scores) {
    const list = judgesMap.get(s.judge_model) || [];
    list.push(s);
    judgesMap.set(s.judge_model, list);
  }

  const juryControl: JuryEvaluator[] = [];
  for (const [judgeModel, list] of judgesMap.entries()) {
    const vals = list.map((x) => x.score);
    const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
    const variance = vals.reduce((a, b) => a + (b - avg) ** 2, 0) / vals.length;
    const spread = Math.sqrt(variance);
    const warnings: string[] = [];
    let weight = 1.0;

    if (spread < 0.25 && list.length >= 4) {
      warnings.push('Geeft bijna altijd dezelfde score (lage spreiding)');
      weight = Math.min(weight, 0.5);
    }
    if (avg > 4.65 && list.length >= 4) {
      warnings.push('Lijkt structureel te mild bij beoordelen');
      weight = Math.min(weight, 0.5);
    }

    // Voorkeur voor één kandidaat: meer dan 1 punt hoger dan andere juryleden.
    const perCand = new Map<string, number[]>();
    for (const s of list) {
      const arr = perCand.get(s.candidate_model) || [];
      arr.push(s.score);
      perCand.set(s.candidate_model, arr);
    }
    for (const [cand, cScores] of perCand.entries()) {
      const jAvg = cScores.reduce((a, b) => a + b, 0) / cScores.length;
      const otherScores = scores.filter((s) => s.candidate_model === cand && s.judge_model !== judgeModel).map((s) => s.score);
      if (otherScores.length >= 2) {
        const oAvg = otherScores.reduce((a, b) => a + b, 0) / otherScores.length;
        if (jAvg - oAvg > 1.0) {
          warnings.push(`Lijkt opvallend mild voor ${cand.split(':')[0]} (+${(jAvg - oAvg).toFixed(1)} pt)`);
          weight = Math.min(weight, 0.5);
        }
      }
    }

    juryControl.push({
      judgeModel,
      judgeFamily: list[0]?.judge_family || 'onbekend',
      judgements: list.length,
      averageScore: Number(avg.toFixed(2)),
      spread: Number(spread.toFixed(2)),
      weight,
      warnings,
    });
  }
  return juryControl;
}

export function getCitrepData(): CitrepResponse {
  const providers = getProviders();
  const scores = db.prepare('SELECT * FROM scores ORDER BY created_at DESC').all() as Array<{
    id: number;
    candidate_model: string;
    judge_model: string;
    judge_family: string;
    task_type: string;
    score: number;
    calibration_ok: number;
    jury_weight: number;
    hard_facts_score: number;
    latency_ms: number;
    failed: number;
    user_thumb: number;
    reason: string;
    answer_excerpt: string;
    created_at: string;
  }>;

  const providerModels = new Set(providers.map((p) => p.model));
  const effectiveProviders: ProviderUsage[] = [...providers];
  for (const s of scores) {
    if (!providerModels.has(s.candidate_model)) {
      providerModels.add(s.candidate_model);
      effectiveProviders.push({
        id: effectiveProviders.length + 1,
        provider: 'Test',
        model: s.candidate_model,
        family: s.candidate_model,
        alias: 'lola-fast',
        env_key: 'GEMINI_API_KEY',
        enabled: 1,
        requests_today: 0,
        tokens_today: 0,
        daily_limit: 1000,
        status: 'beschikbaar',
        cooldown_until: null,
        updated_at: nowIso(),
      });
    }
  }

  // Een duim telt alleen mee als één bekend model het antwoord schreef.
  const thumbs = new Map(
    (
      db.prepare('SELECT source_model as m, COUNT(*) as n, SUM(thumb > 0) as up FROM messages WHERE thumb != 0 GROUP BY source_model').all() as Array<{
        m: string | null;
        n: number;
        up: number;
      }>
    ).map((t) => [t.m, t])
  );

  const weights = { jury: 60, facts: 25, thumbs: 15 };
  const fourteenDaysAgo = Date.now() - 14 * 86400_000;

  // Eerst het adviesgewicht per jurylid bepalen; dat gewicht telt daarna echt mee in de score.
  const juryControl = berekenJuryControl(scores);
  const juryWeights = new Map(juryControl.map((j) => [j.judgeModel, j.weight]));

  // Build candidate stats
  const candidates: CitrepCandidate[] = effectiveProviders.map((p) => {
    const modelScores = scores.filter((s) => s.candidate_model === p.model).slice(0, 30);
    const count = modelScores.length;

    let juryWeightedSum = 0;
    let juryWeightTotal = 0;
    let factsSum = 0;
    let latencySum = 0;
    let failedCount = 0;

    const byTaskAccum: Record<string, { sum: number; weight: number }> = {};

    for (const s of modelScores) {
      const ageMs = new Date(s.created_at).getTime();
      const recencyWeight = ageMs < fourteenDaysAgo ? 0.5 : 1.0;
      const adviesWeight = juryWeights.get(s.judge_model) ?? 1.0;
      const w = recencyWeight * (s.jury_weight || 1.0) * adviesWeight;
      juryWeightedSum += s.score * w;
      juryWeightTotal += w;
      factsSum += s.hard_facts_score;
      latencySum += s.latency_ms;
      if (s.failed) failedCount += 1;

      if (!byTaskAccum[s.task_type]) byTaskAccum[s.task_type] = { sum: 0, weight: 0 };
      byTaskAccum[s.task_type].sum += s.score * w;
      byTaskAccum[s.task_type].weight += w;
    }

    const juryAvg = juryWeightTotal > 0 ? Number((juryWeightedSum / juryWeightTotal).toFixed(2)) : null;
    const factsScore = count > 0 ? Number((factsSum / count).toFixed(2)) : null;
    const t = thumbs.get(p.model);
    // Allemaal omhoog = 5, allemaal omlaag = 1. Zonder duimen telt dit deel niet mee.
    const thumbsScore = t ? Number((1 + 4 * (t.up / t.n)).toFixed(2)) : null;

    // Rule: < 5 judgements => N/B (null)
    let totalScore: number | null = null;
    if (count >= 5 && juryAvg !== null && factsScore !== null) {
      totalScore = Number(
        (
          (juryAvg * weights.jury + factsScore * weights.facts + (thumbsScore ?? 0) * weights.thumbs) /
          (weights.jury + weights.facts + (thumbsScore === null ? 0 : weights.thumbs))
        ).toFixed(2)
      );
    }

    const byTaskType: Record<string, number | null> = {};
    for (const [taskType, acc] of Object.entries(byTaskAccum)) {
      byTaskType[taskType] = acc.weight > 0 ? Number((acc.sum / acc.weight).toFixed(2)) : null;
    }

    // Build simple 7-day & 30-day trend series from recent scores
    const orderedAsc = [...modelScores].reverse();
    const trend7d = orderedAsc.slice(-7).map((s) => Number(s.score.toFixed(1)));
    const trend30d = orderedAsc.slice(-12).map((s) => Number(s.score.toFixed(1)));

    const sortedBest = [...modelScores].sort((a, b) => b.score - a.score);
    const strongAnswers = sortedBest.slice(0, 2).map((s) => ({
      score: s.score,
      taskType: s.task_type,
      excerpt: s.answer_excerpt,
      reason: s.reason,
      judgeModel: s.judge_model,
      weight: s.jury_weight,
      createdAt: s.created_at,
    }));
    const weakAnswers = sortedBest.slice(-2).reverse().map((s) => ({
      score: s.score,
      taskType: s.task_type,
      excerpt: s.answer_excerpt,
      reason: s.reason,
      judgeModel: s.judge_model,
      weight: s.jury_weight,
      createdAt: s.created_at,
    }));

    return {
      model: p.model,
      provider: p.provider,
      family: p.family,
      totalScore,
      judgementCount: count,
      status: p.status,
      trend7d,
      trend30d,
      byTaskType,
      avgLatencyMs: count > 0 ? Math.round(latencySum / count) : 0,
      failureRatePct: count > 0 ? Math.round((failedCount / count) * 100) : 0,
      juryAvg,
      factsScore,
      thumbsScore,
      strongAnswers,
      weakAnswers,
    };
  });

  // Sort best score first, N/B at bottom
  candidates.sort((a, b) => {
    if (a.totalScore === null && b.totalScore === null) return b.judgementCount - a.judgementCount;
    if (a.totalScore === null) return 1;
    if (b.totalScore === null) return -1;
    return b.totalScore - a.totalScore;
  });

  const lastRoundRow = db.prepare("SELECT value FROM settings WHERE key = 'last_citrep_round'").get() as { value: string } | undefined;
  const settings = getSettings();

  return {
    candidates,
    juryControl,
    weights,
    backgroundEnabled: settings.citrepBackground,
    lastRoundAt: lastRoundRow?.value || null,
    sitrep: [
      {
        id: 'sitrep-1',
        date: nowIso().slice(0, 10),
        summary: `${providers.filter((p) => hasKey(p.env_key)).length} van ${providers.length} AI's hebben een sleutel; ${providers.filter((p) => p.status === 'beschikbaar').length} nu beschikbaar.`,
        highlights: [
          `${scores.length} echte oordelen in het scorebord.`,
          'Claude maakt het plan en Antigravity controleert. Beide staan standaard uit.',
        ],
      },
    ],
  };
}

/**
 * De twee stoelen. Claude staat op stoel 1 (plan) en Antigravity op stoel 2
 * (controle). Elke manager staat standaard uit. Staat hij uit, zit hij op pauze
 * of is zijn dagmaximum bereikt, dan neemt de invaller over: eerst de andere
 * manager als die mag, anders de beste gratis AI. Het scherm ziet wie er echt
 * antwoordde.
 */
export function getManagerSeats(): ManagerSeatStatus[] {
  const instellingen = getManagerInstellingen();
  const nu = new Date();

  const claudeInstelling = instellingen.claude;
  const claudeMaximum = normaliseerMaximum(claudeInstelling.dagMaximum);
  const claudeGebruik = managerGebruik('claude', nu);
  const claudeCooldown = managerCooldownTot('claude', nu);
  const claudeToegestaan =
    claudeInstelling.enabled && !claudeCooldown && claudeGebruik < claudeMaximum;

  const antiInstelling = instellingen.antigravity;
  const antiMaximum = normaliseerMaximum(antiInstelling.dagMaximum);
  const antiGebruik = managerGebruik('antigravity', nu);
  const antiCooldown = managerCooldownTot('antigravity', nu);
  const antiToegestaan = antiInstelling.enabled && !antiCooldown && antiGebruik < antiMaximum;

  const free = getCitrepData().candidates.filter((c) => c.status === 'beschikbaar');
  const eerste = free[0];
  const tweede = free.find((c) => c.family !== eerste?.family) || eerste;
  const modelOf = (stand?: CitrepCandidate): string => stand?.model ?? 'niemand';
  // Zonder één AI met een sleutel is er geen invaller: de stoel is gewoon leeg.
  // "Invaller actief" zou dan liegen, want er is niemand die het werk doet.
  const geenAi = free.length === 0;
  const leegReden = 'Er is nog geen AI gekoppeld; deze stoel is leeg.';

  const claudeReden = (): string => {
    if (!claudeInstelling.enabled) return 'Claude staat uit; de beste gratis AI valt in.';
    if (claudeCooldown) return `Claude staat op pauze tot ${claudeCooldown}; de beste gratis AI valt in.`;
    return `Claude heeft vandaag ${claudeGebruik} van ${claudeMaximum} gebruikt; de beste gratis AI valt in.`;
  };

  const antiReden = (): string => {
    const invaller = claudeToegestaan ? 'Claude valt in.' : 'de beste gratis AI valt in.';
    if (!antiInstelling.enabled) return `Antigravity staat uit; ${invaller}`;
    if (antiCooldown) return `Antigravity staat op pauze tot ${antiCooldown}; ${invaller}`;
    return `Antigravity heeft vandaag ${antiGebruik} van ${antiMaximum} gebruikt; ${invaller}`;
  };

  const antiActiveert = antiToegestaan;
  const claudeAlsInvaller = !antiActiveert && claudeToegestaan;
  const seat2Gebruik = antiActiveert ? antiGebruik : claudeAlsInvaller ? claudeGebruik : antiGebruik;
  const seat2Maximum = antiActiveert ? antiMaximum : claudeAlsInvaller ? claudeMaximum : antiMaximum;
  const seat2Cooldown = antiActiveert ? antiCooldown : claudeAlsInvaller ? claudeCooldown : antiCooldown;

  return [
    {
      seat: 1,
      role: 'Plan',
      primaryName: 'Claude',
      activeName: claudeToegestaan ? 'claude' : modelOf(eerste),
      isInvaller: !claudeToegestaan && !geenAi,
      invallerReason: claudeToegestaan ? undefined : geenAi ? leegReden : claudeReden(),
      callsToday: claudeGebruik,
      verbruikToday: claudeGebruik,
      dagMaximum: claudeMaximum,
      cooldownTot: claudeCooldown,
    },
    {
      seat: 2,
      role: 'Controle',
      primaryName: 'Antigravity',
      activeName: antiActiveert ? 'antigravity' : claudeAlsInvaller ? 'claude' : modelOf(tweede),
      isInvaller: !antiActiveert && (claudeAlsInvaller || !geenAi),
      invallerReason: antiActiveert ? undefined : geenAi && !claudeAlsInvaller ? leegReden : antiReden(),
      callsToday: seat2Gebruik,
      verbruikToday: seat2Gebruik,
      dagMaximum: seat2Maximum,
      cooldownTot: seat2Cooldown,
    },
  ];
}

export function getApprovals(): ApprovalRecord[] {
  return db.prepare('SELECT * FROM approvals ORDER BY id DESC LIMIT 50').all() as unknown as ApprovalRecord[];
}

export function getMemories(): MemoryItem[] {
  return db.prepare('SELECT * FROM memory ORDER BY id DESC').all() as unknown as MemoryItem[];
}

export function getAuditLogs(limit = 30): AuditEntry[] {
  return db.prepare('SELECT * FROM audit_log ORDER BY id DESC LIMIT ?').all(limit) as unknown as AuditEntry[];
}
