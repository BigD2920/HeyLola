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
  ManagerSeatStatus,
  MemoryItem,
  ProviderUsage,
  SessionSummary,
  TaskRecord,
  WorkflowStep,
} from '../src/types.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_PATH = path.join(DATA_DIR, 'lola.db');
const MEMORY_MD_PATH = path.join(DATA_DIR, 'memory.md');
const AUDIT_LOG_PATH = path.join(DATA_DIR, 'audit.log');
const KILL_SWITCH_PATH = path.join(DATA_DIR, 'KILL_SWITCH');

fs.mkdirSync(DATA_DIR, { recursive: true });

export const db = new DatabaseSync(DB_PATH);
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

export const DEFAULT_SETTINGS: LolaSettings = {
  theme: 'lola',
  reducedMotion: false,
  showMascot: true,
  voiceSpeed: 1.0,
  pauseMs: 1200,
  wakeWordEnabled: false,
  ttsEnabled: true,
  citrepBackground: true,
  autostart: false,
  language: 'nl-BE',
  activeProject: 'Persoonlijk',
  projects: ['Persoonlijk', 'Sollicitaties', 'Huis & Admin'],
  skills: [
    {
      id: 'samenvatten',
      name: 'Kort samenvatten',
      description: 'Vat lange teksten en vergaderingen samen in maximaal 4 regels.',
      enabled: true,
    },
    {
      id: 'denktank',
      name: 'Denktank vergelijker',
      description: 'Zet 3 AI-perspectieven naast elkaar en maakt één Nederlands overzicht.',
      enabled: true,
    },
    {
      id: 'concept-mail',
      name: 'Veilige concept-mail',
      description: 'Schrijft een concept-mail maar wacht altijd op jouw goedkeuring vóór verzenden.',
      enabled: true,
    },
    {
      id: 'planning',
      name: 'Stappenplan & risico-check',
      description: 'Splits grote opdrachten op via Stoel 1 (plan) en Stoel 2 (verdelen).',
      enabled: true,
    },
  ],
};

function nowIso(): string {
  return new Date().toISOString();
}

function daysAgoIso(days: number): string {
  return new Date(Date.now() - days * 86400_000).toISOString();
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

function seedIfEmpty() {
  const countRow = db.prepare('SELECT COUNT(*) as c FROM usage').get() as { c: number };
  if (countRow.c > 0) return;

  const ts = nowIso();

  // Seed default settings
  db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('app_settings', ?)").run(
    JSON.stringify(DEFAULT_SETTINGS)
  );
  db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('last_citrep_round', ?)").run(daysAgoIso(0.2));

  // Seed default session
  const sessionId = 'sessie-welkom';
  db.prepare('INSERT INTO sessions (id, title, project, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(
    sessionId,
    'Welkom bij Hey Lola',
    'Persoonlijk',
    ts,
    ts
  );

  db.prepare(
    `INSERT INTO messages (session_id, role, content, short_content, route_type, source_model, tokens_in, tokens_out, latency_ms, thumb, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    sessionId,
    'assistant',
    'Hoi! Ik ben Lola, jouw persoonlijke spraakwerkplek. Zeg of typ wat je nodig hebt: een snelle vraag, een denktank-vergelijking met 3 AI-invalshoeken, of groot werk via de manager-stoelen.\n\nRisicovolle acties zoals mails versturen of instellingen aanpassen voer ik nooit uit zonder jouw klik op Goed.',
    'Hoi! Ik ben Lola. Stel een snelle vraag, start een denktank-vergelijking, of geef groot werk door via de manager-stoelen. Voor riskante acties wacht ik altijd op jouw klik.',
    'simple',
    'gemini-helium',
    0,
    42,
    180,
    0,
    ts
  );

  // Seed free AI provider pool
  const providers = [
    ['Google AI Studio', 'gemini-helium', 'gemini', 'lola-fast', 'GEMINI_API_KEY', 1, 14, 6240, 1500, 'beschikbaar'],
    ['Groq', 'llama-3.3-70b-versatile', 'llama', 'lola-fast', 'GROQ_API_KEY', 1, 9, 4120, 1000, 'beschikbaar'],
    ['OpenRouter :free', 'qwen-2.5-72b:free', 'qwen', 'lola-long', 'OPENROUTER_API_KEY', 1, 6, 3890, 200, 'beschikbaar'],
    ['OpenRouter :free', 'deepseek-r1:free', 'deepseek', 'lola-long', 'OPENROUTER_API_KEY', 1, 5, 2940, 200, 'beschikbaar'],
    ['OpenRouter :free', 'mistral-small-3.1:free', 'mistral', 'lola-fast', 'OPENROUTER_API_KEY', 1, 2, 810, 200, 'beschikbaar'],
  ];
  const insertUsage = db.prepare(
    `INSERT INTO usage (provider, model, family, alias, env_key, enabled, requests_today, tokens_today, daily_limit, status, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  for (const p of providers) {
    insertUsage.run(...p, ts);
  }

  // Seed Citrep scores (demonstrating full weighted scoring, N/B for <5 judgements on mistral-small, and realistic jury bias warnings)
  const insertScore = db.prepare(
    `INSERT INTO scores (candidate_model, judge_model, judge_family, task_type, score, calibration_ok, jury_weight, hard_facts_score, latency_ms, failed, user_thumb, reason, answer_excerpt, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  const seedScores: Array<[string, string, string, string, number, number, number, number, number, number, number, string, string, number]> = [
    // gemini-helium (8 judgements — top free invaller)
    ['gemini-helium', 'llama-3.3-70b-versatile', 'llama', 'Snel antwoord', 4.8, 1, 1.0, 4.7, 540, 0, 1, 'Helder, beknopt en direct bruikbaar Nederlands.', 'Kort antwoord in 3 punten met direct uitvoerbare stap.', 1],
    ['gemini-helium', 'qwen-2.5-72b:free', 'qwen', 'Samenvatten', 4.6, 1, 1.0, 4.6, 610, 0, 1, 'Kernpunten zonder verlies van nuance.', 'Samenvatting van 4 regels met tijdlijn en open vragen.', 2],
    ['gemini-helium', 'deepseek-r1:free', 'deepseek', 'Plan & structuur', 4.5, 1, 1.0, 4.5, 890, 0, 1, 'Logische volgorde en realistische risicocheck.', 'Stappenplan met controlepunten voorafgaand aan verzenden.', 3],
    ['gemini-helium', 'llama-3.3-70b-versatile', 'llama', 'Code & uitleg', 4.4, 1, 1.0, 4.4, 720, 0, 0, 'Werkend voorbeeld en duidelijke toelichting.', 'SQLite WAL-configuratie met voorbeeldquery.', 4],
    ['gemini-helium', 'qwen-2.5-72b:free', 'qwen', 'Snel antwoord', 4.7, 1, 1.0, 4.7, 510, 0, 1, 'Snel en precies binnen de 4-regels regel.', 'Direct antwoord op dagelijkse agendavraag.', 5],
    ['gemini-helium', 'deepseek-r1:free', 'deepseek', 'Schrijven', 3.9, 1, 1.0, 4.3, 760, 0, 0, 'Netjes maar toon mocht iets persoonlijker.', 'Concept-bericht voor afspraakbevestiging.', 8],
    ['gemini-helium', 'llama-3.3-70b-versatile', 'llama', 'Code & uitleg', 3.7, 1, 1.0, 4.1, 980, 0, 0, 'Vergat één randgeval bij lege invoer.', 'Router-regex voor korte spraakopdrachten.', 16],
    ['gemini-helium', 'qwen-2.5-72b:free', 'qwen', 'Plan & structuur', 4.6, 1, 1.0, 4.6, 690, 0, 1, 'Goede taakverdeling zonder overbodige stappen.', 'Overzicht van weekplanning met pauzeblokken.', 2],

    // llama-3.3-70b-versatile (7 judgements)
    ['llama-3.3-70b-versatile', 'gemini-helium', 'gemini', 'Snel antwoord', 4.6, 1, 1.0, 4.8, 420, 0, 1, 'Erg snel en natuurlijk Nederlands.', 'Heldere uitleg in 3 korte zinnen.', 1],
    ['llama-3.3-70b-versatile', 'qwen-2.5-72b:free', 'qwen', 'Samenvatten', 4.3, 1, 1.0, 4.5, 490, 0, 1, 'Goed gestructureerd, enkel één detail weggelaten.', 'Samenvatting van notities in 4 bullets.', 2],
    ['llama-3.3-70b-versatile', 'deepseek-r1:free', 'deepseek', 'Plan & structuur', 4.2, 1, 1.0, 4.4, 560, 0, 0, 'Praktische aanpak, sterke tijdinschatting.', 'Checklist voor voorbereiding gesprek.', 4],
    ['llama-3.3-70b-versatile', 'gemini-helium', 'gemini', 'Code & uitleg', 4.1, 1, 1.0, 4.5, 620, 0, 0, 'Schoon geschreven, kleine type-fout.', 'Helper voor JSON-validatie.', 5],
    ['llama-3.3-70b-versatile', 'qwen-2.5-72b:free', 'qwen', 'Schrijven', 4.4, 1, 1.0, 4.6, 480, 0, 1, 'Vlotte en warme schrijfstijl.', 'Vriendelijk kort antwoord op uitnodiging.', 6],
    ['llama-3.3-70b-versatile', 'deepseek-r1:free', 'deepseek', 'Code & uitleg', 3.4, 1, 1.0, 3.8, 1120, 1, -1, 'Timeout bij langere context, antwoord afgekapt.', 'Onvolledige refactor van lange tekst.', 11],
    ['llama-3.3-70b-versatile', 'gemini-helium', 'gemini', 'Samenvatten', 3.6, 1, 1.0, 4.2, 530, 0, 0, 'Iets te lang voor de standaard 4 regels.', 'Uitgebreide samenvatting van 7 regels.', 18],

    // qwen-2.5-72b:free (6 judgements — deepseek-r1 shows mild bias warning for Qwen in jury control!)
    ['qwen-2.5-72b:free', 'gemini-helium', 'gemini', 'Code & uitleg', 4.3, 1, 1.0, 4.0, 1340, 0, 1, 'Sterk in technische details en randgevallen.', 'Volledige tabeldefinitie met indexen.', 1],
    ['qwen-2.5-72b:free', 'llama-3.3-70b-versatile', 'llama', 'Plan & structuur', 4.1, 1, 1.0, 3.9, 1490, 0, 0, 'Degelijk plan, iets trager in responstijd.', 'Fasering voor thuisproject met budget.', 3],
    ['qwen-2.5-72b:free', 'deepseek-r1:free', 'deepseek', 'Code & uitleg', 5.0, 1, 0.5, 4.1, 1280, 0, 1, 'Uitmuntende uitwerking zonder fouten.', 'Uitgewerkte vergelijking met voor- en nadelen.', 2],
    ['qwen-2.5-72b:free', 'deepseek-r1:free', 'deepseek', 'Snel antwoord', 4.9, 1, 0.5, 3.8, 1410, 0, 0, 'Zeer volledig antwoord.', 'Uitleg over energiecontracten.', 5],
    ['qwen-2.5-72b:free', 'gemini-helium', 'gemini', 'Snel antwoord', 3.2, 1, 1.0, 3.5, 1620, 0, 0, 'Antwoord was te formeel en traag.', 'Lange uitleg met Engelse termen erin.', 7],
    ['qwen-2.5-72b:free', 'llama-3.3-70b-versatile', 'llama', 'Schrijven', 3.3, 1, 1.0, 3.7, 1510, 0, -1, 'Klonk vertaald in plaats van natuurlijk Nederlands.', 'Concepttekst met onnatuurlijke zinsbouw.', 9],

    // deepseek-r1:free (6 judgements)
    ['deepseek-r1:free', 'gemini-helium', 'gemini', 'Plan & structuur', 4.5, 1, 1.0, 3.6, 2150, 0, 1, 'Diepgaande redenering en scherpe risicoanalyse.', 'Grondige analyse van twee opties met valkuilen.', 1],
    ['deepseek-r1:free', 'llama-3.3-70b-versatile', 'llama', 'Code & uitleg', 4.4, 1, 1.0, 3.7, 1980, 0, 1, 'Lost lastige bug direct op.', 'Analyse van race condition in wachtrij.', 3],
    ['deepseek-r1:free', 'qwen-2.5-72b:free', 'qwen', 'Samenvatten', 3.8, 1, 1.0, 3.5, 2240, 0, 0, 'Goede inhoud maar traag voor korte vragen.', 'Samenvatting na lange redeneerstap.', 4],
    ['deepseek-r1:free', 'gemini-helium', 'gemini', 'Snel antwoord', 3.1, 1, 1.0, 3.2, 2610, 1, -1, 'Te langzaam voor snelle spraakreactie.', 'Redeneerde te lang door op eenvoudige vraag.', 6],
    ['deepseek-r1:free', 'llama-3.3-70b-versatile', 'llama', 'Schrijven', 3.5, 1, 1.0, 3.6, 1890, 0, 0, 'Inhoudelijk kloppend maar droge toon.', 'Zakelijke brief in strakke stijl.', 10],
    ['deepseek-r1:free', 'qwen-2.5-72b:free', 'qwen', 'Plan & structuur', 4.3, 1, 1.0, 3.8, 1920, 0, 1, 'Goede afweging tussen kosten en tijd.', 'Stappenplan voor renovatie-offertes.', 15],

    // mistral-small-3.1:free (ONLY 3 judgements => must display "N/B" per Citrep rule <5!)
    ['mistral-small-3.1:free', 'gemini-helium', 'gemini', 'Snel antwoord', 4.0, 1, 1.0, 4.3, 640, 0, 0, 'Vlot en correct, nog te weinig metingen.', 'Kort antwoord op vertaalvraag.', 2],
    ['mistral-small-3.1:free', 'llama-3.3-70b-versatile', 'llama', 'Samenvatten', 3.9, 1, 1.0, 4.2, 710, 0, 0, 'Netjes binnen de lengte.', 'Korte samenvatting van artikel.', 4],
    ['mistral-small-3.1:free', 'qwen-2.5-72b:free', 'qwen', 'Schrijven', 4.1, 1, 1.0, 4.1, 680, 0, 1, 'Prettige toon in het Nederlands.', 'Kort bedankbericht.', 5],
  ];

  for (const s of seedScores) {
    insertScore.run(
      s[0], s[1], s[2], s[3], s[4], s[5], s[6], s[7], s[8], s[9], s[10], s[11], s[12], daysAgoIso(s[13])
    );
  }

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
      outputSummary: '5 gratis AI-modellen · 2 manager-stoelen paraat',
      timestamp: ts,
    },
    {
      id: 'init-3',
      column: 'Antwoord',
      label: 'Lola staat klaar',
      who: 'gemini-helium',
      status: 'done',
      durationMs: 180,
      tokens: 42,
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

seedIfEmpty();

// ── Query helpers ──

export function getSettings(): LolaSettings {
  const row = db.prepare("SELECT value FROM settings WHERE key = 'app_settings'").get() as { value: string } | undefined;
  if (!row) return { ...DEFAULT_SETTINGS };
  try {
    return { ...DEFAULT_SETTINGS, ...JSON.parse(row.value) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(partial: Partial<LolaSettings>): LolaSettings {
  const merged = { ...getSettings(), ...partial };
  db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('app_settings', ?)").run(JSON.stringify(merged));
  appendAudit('settings_update', 'gebruiker', 'OK', `Instellingen bijgewerkt: ${Object.keys(partial).join(', ')}`);
  return merged;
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
    steps: JSON.parse(r.steps_json) as WorkflowStep[],
    created_at: r.created_at,
    updated_at: r.updated_at,
  }));
}

export function getProviders(): ProviderUsage[] {
  const now = nowIso();
  const rows = db.prepare('SELECT * FROM usage ORDER BY id ASC').all() as Array<Omit<ProviderUsage, 'cooldown_until'>>;
  const cooldowns = db.prepare(
    "SELECT entity_name, until_ts FROM cooldown WHERE entity_type = 'provider' AND active = 1 AND until_ts > ?"
  ).all(now) as Array<{ entity_name: string; until_ts: string }>;
  const cdMap = new Map(cooldowns.map((c) => [c.entity_name, c.until_ts]));
  return rows.map((r) => ({
    ...r,
    cooldown_until: cdMap.get(r.model) || null,
    status: !r.enabled ? 'uit' : cdMap.has(r.model) ? 'cooldown' : r.requests_today >= r.daily_limit ? 'limiet bereikt' : 'beschikbaar',
  }));
}

export function setManagerCooldown(managerName: string, enable: boolean, reason = 'Handmatige cooldown / quotum bereikt') {
  const now = nowIso();
  db.prepare("UPDATE cooldown SET active = 0 WHERE entity_type = 'manager' AND entity_name = ?").run(managerName);
  if (enable) {
    const until = new Date(Date.now() + 6 * 3600_000).toISOString();
    db.prepare(
      "INSERT INTO cooldown (entity_type, entity_name, reason, until_ts, active, created_at) VALUES ('manager', ?, ?, ?, 1, ?)"
    ).run(managerName, reason, until, now);
    appendAudit('manager_cooldown', 'systeem', 'COOLDOWN', `${managerName} op 6u cooldown (${reason})`);
  } else {
    appendAudit('manager_restore', 'gebruiker', 'HERSTELD', `${managerName} keert terug op eigen stoel`);
  }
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

  const weights = { jury: 60, facts: 25, thumbs: 15 };
  const fourteenDaysAgo = Date.now() - 14 * 86400_000;

  // Build candidate stats
  const candidates: CitrepCandidate[] = providers.map((p) => {
    const modelScores = scores.filter((s) => s.candidate_model === p.model).slice(0, 30);
    const count = modelScores.length;

    let juryWeightedSum = 0;
    let juryWeightTotal = 0;
    let factsSum = 0;
    let thumbsCount = 0;
    let thumbsSum = 0;
    let latencySum = 0;
    let failedCount = 0;

    const byTaskAccum: Record<string, { sum: number; weight: number }> = {};

    for (const s of modelScores) {
      const ageMs = new Date(s.created_at).getTime();
      const recencyWeight = ageMs < fourteenDaysAgo ? 0.5 : 1.0;
      const w = recencyWeight * (s.jury_weight || 1.0);
      juryWeightedSum += s.score * w;
      juryWeightTotal += w;
      factsSum += s.hard_facts_score;
      latencySum += s.latency_ms;
      if (s.failed) failedCount += 1;
      if (s.user_thumb !== 0) {
        thumbsCount += 1;
        thumbsSum += s.user_thumb > 0 ? 5.0 : 1.5;
      }

      if (!byTaskAccum[s.task_type]) byTaskAccum[s.task_type] = { sum: 0, weight: 0 };
      byTaskAccum[s.task_type].sum += s.score * w;
      byTaskAccum[s.task_type].weight += w;
    }

    const juryAvg = juryWeightTotal > 0 ? Number((juryWeightedSum / juryWeightTotal).toFixed(2)) : null;
    const factsScore = count > 0 ? Number((factsSum / count).toFixed(2)) : null;
    const thumbsScore = thumbsCount > 0 ? Number((thumbsSum / thumbsCount).toFixed(2)) : 4.0;

    // Rule: < 5 judgements => N/B (null)
    let totalScore: number | null = null;
    if (count >= 5 && juryAvg !== null && factsScore !== null) {
      totalScore = Number(
        ((juryAvg * weights.jury + factsScore * weights.facts + thumbsScore * weights.thumbs) / 100).toFixed(2)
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
      status: p.status === 'cooldown' ? 'cooldown' : p.status === 'uit' ? 'uit' : 'beschikbaar',
      trend7d,
      trend30d,
      byTaskType,
      avgLatencyMs: count > 0 ? Math.round(latencySum / count) : 0,
      failureRatePct: count > 0 ? Math.round((failedCount / count) * 100) : 0,
      juryAvg,
      factsScore,
      thumbsScore: thumbsCount > 0 ? thumbsScore : null,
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

  // Build Jury Control (fairness check: average, spread, calibration, bias > 1.5 difference warning)
  const judgesMap = new Map<string, typeof scores>();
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
    const calOk = list.filter((x) => x.calibration_ok).length / list.length;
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

    // Check candidate-specific preference (> 1.0 difference vs other judges for demo clarity, or > 1.5 strict)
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
      calibrationScore: Math.round(calOk * 100),
      weight,
      warnings,
    });
  }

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
        summary: 'Gratis AI-pool stabiel; gemini-helium leidt Citrep voor korte NL-antwoorden en planning.',
        highlights: [
          'Stoel 1 (Claude) en Stoel 2 (Antigravity) klaar voor groot werk; automatische invaller-keten actief.',
          'Mistral-small heeft 3 oordelen en blijft bewust op N/B tot minstens 5 blinde metingen.',
          'Jury-controle verlaagde gewicht van deepseek-r1 bij Qwen-beoordelingen naar 0,5.',
        ],
      },
    ],
  };
}

export function getManagerSeats(): ManagerSeatStatus[] {
  const now = nowIso();
  const todayPrefix = now.slice(0, 10);
  const cooldowns = db.prepare(
    "SELECT entity_name, until_ts, reason FROM cooldown WHERE entity_type = 'manager' AND active = 1 AND until_ts > ?"
  ).all(now) as Array<{ entity_name: string; until_ts: string; reason: string }>;
  const cdMap = new Map(cooldowns.map((c) => [c.entity_name, c]));

  const callsRows = db.prepare(
    'SELECT seat, COUNT(*) as c FROM manager_calls WHERE created_at LIKE ? GROUP BY seat'
  ).all(`${todayPrefix}%`) as Array<{ seat: number; c: number }>;
  const callsMap = new Map(callsRows.map((r) => [r.seat, r.c]));

  // Top Citrep free AI candidates available as invallers
  const citrep = getCitrepData();
  const rankedInvallers = citrep.candidates.filter(
    (c) => c.status === 'beschikbaar' && c.totalScore !== null
  );

  const usedFamilies = new Set<string>();

  const buildSeat = (seat: 1 | 2, primaryName: string, role: string, dailyLimit: number): ManagerSeatStatus => {
    const cd = cdMap.get(primaryName);
    const callsToday = callsMap.get(seat) || 0;
    const isUnavailable = Boolean(cd) || callsToday >= dailyLimit;

    if (!isUnavailable) {
      return {
        seat,
        role,
        primaryName,
        activeName: primaryName,
        isInvaller: false,
        callsToday,
        dailyLimit,
        cooldownUntil: null,
        status: 'actief',
      };
    }

    const invaller = rankedInvallers.find((c) => !usedFamilies.has(c.family)) || rankedInvallers[0];
    if (invaller) usedFamilies.add(invaller.family);

    return {
      seat,
      role,
      primaryName,
      activeName: invaller ? invaller.model : 'gemini-helium',
      isInvaller: true,
      invallerReason: cd
        ? `${primaryName} op cooldown (${cd.reason}) → hoogste Citrep-score (${invaller?.totalScore ?? '—'}) neemt stoel over`
        : `Daglimiet van ${primaryName} bereikt → hoogste Citrep-invaller actief`,
      callsToday,
      dailyLimit,
      cooldownUntil: cd?.until_ts || null,
      status: 'invaller',
    };
  };

  return [
    buildSeat(1, 'Claude', 'Plan & Controle', 15),
    buildSeat(2, 'Antigravity', 'Verdelen & Structuur', 20),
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
