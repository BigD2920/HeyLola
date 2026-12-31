import type { TaskRecord, WorkflowStep } from './types';

export interface KetenKaart {
  stap: string;
  ai: string;
  stand: string;
  titel?: string;
  durationMs: number;
  timestamp: string;
}

export const VALID_COLUMNS = ['Jij', 'Router', 'Management', 'Werkers', 'Controle', 'Antwoord'] as const;
export const VALID_STATUSES = ['waiting', 'busy', 'done', 'approval', 'error'] as const;

export function isWorkflowStep(step: unknown): step is WorkflowStep {
  if (!step || typeof step !== 'object') return false;
  const s = step as Record<string, unknown>;
  return (
    typeof s.id === 'string' &&
    s.id.trim() !== '' &&
    typeof s.column === 'string' &&
    (VALID_COLUMNS as readonly string[]).includes(s.column) &&
    typeof s.who === 'string' &&
    s.who.trim() !== '' &&
    typeof s.status === 'string' &&
    (VALID_STATUSES as readonly string[]).includes(s.status) &&
    typeof s.timestamp === 'string' &&
    s.timestamp.trim() !== '' &&
    typeof s.durationMs === 'number' &&
    Number.isFinite(s.durationMs)
  );
}

export function isTaskRecord(task: unknown): task is TaskRecord {
  if (!task || typeof task !== 'object') return false;
  const t = task as Record<string, unknown>;
  return (
    (typeof t.id === 'number' || typeof t.id === 'string') &&
    typeof t.title === 'string' &&
    Array.isArray(t.steps)
  );
}

export function maakKaartketen(input: unknown): KetenKaart[] {
  let tasks: unknown[] = [];
  if (Array.isArray(input)) {
    tasks = input;
  } else if (isTaskRecord(input)) {
    tasks = [input];
  } else {
    return [];
  }

  const kaarten: KetenKaart[] = [];

  for (const task of tasks) {
    if (!isTaskRecord(task)) continue;
    if (!Array.isArray(task.steps)) continue;

    for (const step of task.steps) {
      if (!isWorkflowStep(step)) continue;

      kaarten.push({
        stap: step.column,
        ai: step.who,
        stand: step.status,
        titel: task.title,
        durationMs: step.durationMs,
        timestamp: step.timestamp,
      });
    }
  }

  kaarten.sort((a, b) => {
    const timeA = new Date(a.timestamp).getTime();
    const timeB = new Date(b.timestamp).getTime();
    if (Number.isNaN(timeA) || Number.isNaN(timeB)) return 0;
    return timeA - timeB;
  });

  return kaarten;
}
