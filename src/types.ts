export type MascotState =
  | 'idle'
  | 'listening'
  | 'thinking'
  | 'speaking'
  | 'waiting'
  | 'sleeping'
  | 'noodstop';

export type StepStatus = 'waiting' | 'busy' | 'done' | 'approval' | 'error';

export type RouteType = 'simple' | 'denktank' | 'big_work';

export interface WorkflowStep {
  id: string;
  column: 'Jij' | 'Router' | 'Management' | 'Werkers' | 'Controle' | 'Antwoord';
  label: string;
  who: string;
  status: StepStatus;
  durationMs: number;
  tokens: number;
  inputSummary: string;
  outputSummary: string;
  toolName?: string;
  approvalId?: number;
  errorMsg?: string;
  timestamp: string;
}

export interface ChatMessage {
  id: number;
  session_id: string;
  role: 'user' | 'assistant' | 'error';
  content: string;
  short_content: string;
  route_type: RouteType | null;
  source_model: string | null;
  tokens_in: number;
  tokens_out: number;
  latency_ms: number;
  thumb: number; // 0 = none, 1 = up, -1 = down
  approval_id?: number | null;
  created_at: string;
}

export interface SessionSummary {
  id: string;
  title: string;
  project: string;
  message_count: number;
  updated_at: string;
  created_at: string;
}

export interface TaskRecord {
  id: number;
  session_id: string;
  title: string;
  route_type: RouteType;
  status: StepStatus;
  steps: WorkflowStep[];
  created_at: string;
  updated_at: string;
}

export interface ProviderUsage {
  id: number;
  provider: string;
  model: string;
  family: string;
  alias: string;
  env_key: string;
  enabled: number;
  requests_today: number;
  tokens_today: number;
  daily_limit: number;
  status: string;
  cooldown_until: string | null;
  updated_at: string;
}

export interface ManagerSeatStatus {
  seat: 1 | 2;
  role: string;
  primaryName: string;
  activeName: string;
  isInvaller: boolean;
  invallerReason?: string;
  callsToday: number;
  verbruikToday?: number;
  dagMaximum?: number;
  cooldownTot?: string | null;
}

export interface ManagerInstelling {
  enabled: boolean;
  dagMaximum: number;
}

export interface ManagerInstellingen {
  claude: ManagerInstelling;
}

export interface ApprovalRecord {
  id: number;
  task_id: number | null;
  title: string;
  description: string;
  tool_name: string;
  payload_json: string;
  status: 'pending' | 'approved' | 'rejected';
  decided_at: string | null;
  created_at: string;
}

export interface MemoryItem {
  id: number;
  category: string;
  content: string;
  source: string;
  created_at: string;
}

export interface AuditEntry {
  id: number;
  action: string;
  actor: string;
  outcome: string;
  detail: string;
  created_at: string;
}

export interface CitrepExample {
  score: number;
  taskType: string;
  excerpt: string;
  reason: string;
  judgeModel: string;
  weight: number;
  createdAt: string;
}

export interface CitrepCandidate {
  model: string;
  provider: string;
  family: string;
  totalScore: number | null; // null => "N/B" (< 5 judgements)
  judgementCount: number;
  status: string;
  trend7d: number[];
  trend30d: number[];
  byTaskType: Record<string, number | null>;
  avgLatencyMs: number;
  failureRatePct: number;
  juryAvg: number | null;
  factsScore: number | null;
  thumbsScore: number | null;
  strongAnswers: CitrepExample[];
  weakAnswers: CitrepExample[];
}

export interface JuryEvaluator {
  judgeModel: string;
  judgeFamily: string;
  judgements: number;
  averageScore: number;
  spread: number;
  weight: number;
  warnings: string[];
}

export interface SitrepEntry {
  id: string;
  date: string;
  summary: string;
  highlights: string[];
}

export interface CitrepResponse {
  candidates: CitrepCandidate[];
  juryControl: JuryEvaluator[];
  weights: { jury: number; facts: number; thumbs: number };
  backgroundEnabled: boolean;
  lastRoundAt: string | null;
  sitrep: SitrepEntry[];
}

export interface ProgrammaInstelling {
  id: string;
  naam: string;
  commando: string;
  model: string;
  aan: boolean;
  gevonden?: boolean;
}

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

export type MeekijkenToestand = 'beschikbaar' | 'op-daglimiet' | 'op-pauze' | 'geen-sleutel' | 'uit';

export interface MeekijkenLimiet {
  naam: string;
  toestand: MeekijkenToestand;
  verbruik: number;
  maximum: number | null;
  tot: string | null;
  zonderVerbruik?: boolean;
}

export interface MeekijkenGegevens {
  taken: Taak[];
  limieten: MeekijkenLimiet[];
}

export type AppSoort = 'programma' | 'pagina';

export interface AppInvoer {
  naam: string;
  uitleg?: string;
  versie?: string;
  soort: AppSoort;
  adres: string;
  argumenten?: string[];
}

export interface AppWeergave {
  id: string;
  naam: string;
  uitleg: string;
  versie: string;
  soort: AppSoort;
  adres: string;
  argumenten: string[];
  loopt: boolean;
}

export interface AppStartResultaat {
  ok: boolean;
  bericht: string;
  looptAl?: boolean;
  app?: AppWeergave;
  reden?: 'onbekend' | 'niet-toegestaan' | 'pad-bestaat-niet' | 'soort-niet-toegestaan' | 'fout';
}

export type WorkflowWeergave = 'kaartketen' | 'cirkel' | 'tijdlijn';

export interface LolaSettings {
  theme: string;
  reducedMotion: boolean;
  showMascot: boolean;
  workflowView?: WorkflowWeergave;
  voiceSpeed: number;
  voiceId: string | null;
  pauseMs: number;
  wakeWordEnabled: boolean;
  ttsEnabled: boolean;
  citrepBackground: boolean;
  language: string;
  activeProject: string;
  projects: string[];
  skills: Array<{ id: string; name: string; description: string; enabled: boolean }>;
  managerInstelling?: ManagerInstelling;
  werkmap: string | null;
  programmas: ProgrammaInstelling[];
}

export interface StatusResponse {
  killSwitch: boolean;
  aiConfigured: boolean;
  autostart: { supported: boolean; enabled: boolean };
  settings: LolaSettings;
  managers: ManagerSeatStatus[];
  pendingApprovalsCount: number;
  activeSessionId: string;
}
