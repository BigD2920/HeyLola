import type { StepStatus, WorkflowStep, WorkflowWeergave } from './types';

export interface WorkflowWeergaveOptie {
  id: WorkflowWeergave;
  naam: string;
  uitleg: string;
  beschikbaar: boolean;
}

export const WORKFLOW_WEERGAVE_OPTIES: readonly WorkflowWeergaveOptie[] = [
  {
    id: 'kaartketen',
    naam: 'Kaartketen',
    uitleg: 'Kaarten van links naar rechts met alleen echte stappen (aanbevolen).',
    beschikbaar: true,
  },
  {
    id: 'cirkel',
    naam: 'Cirkel',
    uitleg: 'Volgt in een aparte PR.',
    beschikbaar: false,
  },
  {
    id: 'tijdlijn',
    naam: 'Tijdlijn',
    uitleg: 'Volgt in een aparte PR.',
    beschikbaar: false,
  },
];

export const STAP_STATUS_META: Record<StepStatus, { color: string; label: string; pulse?: boolean }> = {
  waiting: { color: '#64748B', label: 'Wacht' },
  busy: { color: '#38BDF8', label: 'Bezig', pulse: true },
  done: { color: '#22C55E', label: 'Klaar' },
  approval: { color: '#F97316', label: 'Goedkeuring' },
  error: { color: '#EF4444', label: 'Mislukt' },
};

const GELDIGE_WEERGAVEN = new Set<WorkflowWeergave>(['kaartketen', 'cirkel', 'tijdlijn']);

export function normaliseerWorkflowWeergave(waarde: unknown): WorkflowWeergave {
  if (typeof waarde === 'string' && GELDIGE_WEERGAVEN.has(waarde as WorkflowWeergave)) {
    return waarde as WorkflowWeergave;
  }
  return 'kaartketen';
}

/** Filtert tot uitsluitend stappen die echt gebeurd zijn, zonder lege of nepkolommen. */
export function echteStappen(stappen: WorkflowStep[] | null | undefined): WorkflowStep[] {
  if (!Array.isArray(stappen)) return [];
  return stappen.filter(
    (s): s is WorkflowStep =>
      Boolean(s) &&
      typeof s.label === 'string' &&
      s.label.trim().length > 0 &&
      typeof s.who === 'string' &&
      s.who.trim().length > 0
  );
}

/** Duidelijke Nederlandse tekst voor schermlezers per echte stap. */
export function beschrijfStapVoorSchermlezer(step: WorkflowStep, index: number, totaal: number): string {
  const statusLabel = STAP_STATUS_META[step.status]?.label ?? 'Onbekend';
  const duur = Number.isFinite(step.durationMs) ? `${step.durationMs} ms` : '0 ms';
  return `Stap ${index + 1} van ${totaal}: ${step.column}, ${step.who} — ${step.label}, status ${statusLabel}, ${duur}`;
}

/** Zet pulserende animatie volledig uit wanneer Minder beweging aan staat. */
export function heeftAnimatie(status: StepStatus, reducedMotion: boolean): boolean {
  if (reducedMotion) return false;
  return Boolean(STAP_STATUS_META[status]?.pulse);
}
