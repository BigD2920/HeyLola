import React from 'react';
import { ChevronRight, Clock, Cpu, X, Check, AlertTriangle, RotateCcw } from 'lucide-react';
import type { ApprovalRecord, StepStatus, TaskRecord, WorkflowStep } from '../types';

interface WorkflowActivityProps {
  tasks: TaskRecord[];
  viewMode: 'lijst' | 'stroom';
  onViewModeChange: (mode: 'lijst' | 'stroom') => void;
  activeTaskId: number | null;
  onSelectTask: (taskId: number) => void;
  selectedStep: WorkflowStep | null;
  onSelectStep: (step: WorkflowStep | null) => void;
  pendingApprovals: ApprovalRecord[];
  onDecideApproval: (id: number, decision: 'approved' | 'rejected') => void;
  onRetryLast?: () => void;
  isBusy: boolean;
}

const STATUS_META: Record<StepStatus, { color: string; label: string; pulse?: boolean }> = {
  waiting: { color: '#64748B', label: 'Wacht' },
  busy: { color: '#38BDF8', label: 'Bezig', pulse: true },
  done: { color: '#22C55E', label: 'Klaar' },
  approval: { color: '#F97316', label: 'Goedkeuring' },
  error: { color: '#EF4444', label: 'Mislukt' },
};

const COLUMNS: WorkflowStep['column'][] = [
  'Jij',
  'Router',
  'Management',
  'Werkers',
  'Controle',
  'Antwoord',
];

function formatShortTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString('nl-BE', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '--:--';
  }
}

export const WorkflowActivity: React.FC<WorkflowActivityProps> = ({
  tasks,
  viewMode,
  onViewModeChange,
  activeTaskId,
  onSelectTask,
  selectedStep,
  onSelectStep,
  pendingApprovals,
  onDecideApproval,
  onRetryLast,
  isBusy,
}) => {
  const activeTask = tasks.find((t) => t.id === activeTaskId) || tasks[0] || null;
  const visibleRows = tasks.slice(0, 5);

  const flowStyle =
    typeof document !== 'undefined'
      ? document.documentElement.getAttribute('data-flow-style') || 'standard'
      : 'standard';

  return (
    <section
      aria-label="Activiteitenbalk en werkstroom"
      className="border-t"
      style={{
        borderColor: 'var(--lola-border)',
        backgroundColor: 'var(--lola-surface)',
      }}
    >
      {/* Header strip with Lijst / Stroom switch */}
      <div className="px-4 py-2 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-xs font-medium whitespace-nowrap" style={{ color: 'var(--lola-text-muted)' }}>
            Activiteit
          </span>
          {isBusy && (
            <span className="inline-flex items-center gap-1.5 text-xs" style={{ color: '#38BDF8' }}>
              <span className="w-2 h-2 rounded-full bg-sky-400 animate-lola-pulse" />
              <span>Bezig met verwerken…</span>
            </span>
          )}
        </div>

        <div
          role="tablist"
          aria-label="Weergave activiteitenbalk"
          className="inline-flex items-center p-0.5 rounded-lg border shrink-0"
          style={{
            borderColor: 'var(--lola-border)',
            backgroundColor: 'var(--lola-bg)',
          }}
        >
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'lijst'}
            onClick={() => onViewModeChange('lijst')}
            className="px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap"
            style={{
              backgroundColor: viewMode === 'lijst' ? 'var(--lola-accent)' : 'transparent',
              color: viewMode === 'lijst' ? 'var(--lola-accent-contrast)' : 'var(--lola-text-muted)',
            }}
          >
            Lijst
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'stroom'}
            onClick={() => onViewModeChange('stroom')}
            className="px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap"
            style={{
              backgroundColor: viewMode === 'stroom' ? 'var(--lola-accent)' : 'transparent',
              color: viewMode === 'stroom' ? 'var(--lola-accent-contrast)' : 'var(--lola-text-muted)',
            }}
          >
            Stroom
          </button>
        </div>
      </div>

      {/* LIJST VIEW: quiet dots, max 5 rows, 2–4 words + tabular time */}
      {viewMode === 'lijst' && (
        <ul className="px-3 pb-2 space-y-1 max-h-36 overflow-y-auto" aria-label="Recente stappen">
          {visibleRows.length === 0 ? (
            <li className="px-2 py-1.5 text-xs" style={{ color: 'var(--lola-text-muted)' }}>
              Nog geen activiteit. Stel een vraag om te starten.
            </li>
          ) : (
            visibleRows.map((task) => {
              const meta = STATUS_META[task.status] || STATUS_META.waiting;
              const words = task.title.split(/\s+/).slice(0, 4).join(' ');
              return (
                <li key={task.id}>
                  <button
                    type="button"
                    onClick={() => {
                      onSelectTask(task.id);
                      onViewModeChange('stroom');
                      if (task.steps.length > 0) {
                        onSelectStep(task.steps[task.steps.length - 1]);
                      }
                    }}
                    className="w-full flex items-center justify-between gap-3 px-2.5 py-1.5 rounded-lg text-left transition-colors hover:opacity-90 cursor-pointer"
                    style={{ backgroundColor: 'var(--lola-bg)' }}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`w-2.5 h-2.5 rounded-full shrink-0 ${meta.pulse ? 'animate-lola-pulse' : ''}`}
                        style={{ backgroundColor: meta.color }}
                        aria-hidden="true"
                      />
                      <span className="text-xs font-medium truncate" style={{ color: 'var(--lola-text)' }}>
                        {words}
                      </span>
                      <span className="text-xs shrink-0 hidden sm:inline" style={{ color: 'var(--lola-text-muted)' }}>
                        · {meta.label}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="text-xs font-mono-tabular" style={{ color: 'var(--lola-text-muted)' }}>
                        {formatShortTime(task.updated_at)}
                      </span>
                      <ChevronRight className="w-3.5 h-3.5" style={{ color: 'var(--lola-text-muted)' }} />
                    </div>
                  </button>
                </li>
              );
            })
          )}
        </ul>
      )}

      {/* STROOM VIEW: 6-column card chain Jij → Router → Management → Werkers → Controle → Antwoord */}
      {viewMode === 'stroom' && (
        <div className="px-4 pb-3 space-y-2.5">
          {activeTask ? (
            <>
              <div className="flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="font-medium truncate" style={{ color: 'var(--lola-text)' }}>
                    {activeTask.title}
                  </span>
                  <span style={{ color: 'var(--lola-text-muted)' }}>
                    · {activeTask.route_type === 'denktank' ? 'Denktank' : activeTask.route_type === 'big_work' ? 'Groot werk' : 'Direct'}
                  </span>
                </div>
                {tasks.length > 1 && (
                  <div className="flex items-center gap-1 shrink-0">
                    {tasks.slice(0, 3).map((t, idx) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => {
                          onSelectTask(t.id);
                          onSelectStep(null);
                        }}
                        className="px-2 py-0.5 rounded text-xs cursor-pointer"
                        style={{
                          backgroundColor: t.id === activeTask.id ? 'var(--lola-accent)' : 'var(--lola-bg)',
                          color: t.id === activeTask.id ? 'var(--lola-accent-contrast)' : 'var(--lola-text-muted)',
                        }}
                      >
                        #{idx + 1}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <ol
                aria-label="Werkstroom stappenketen"
                className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2"
              >
                {COLUMNS.map((col) => {
                  const step = activeTask.steps.find((s) => s.column === col);
                  const status: StepStatus = step ? step.status : 'waiting';
                  const meta = STATUS_META[status];
                  const isSelected = selectedStep?.id && step?.id === selectedStep.id;
                  const cardRadius =
                    flowStyle === 'nature' ? '16px' : flowStyle === 'hud' ? '4px' : '10px';

                  return (
                    <li key={col}>
                      <button
                        type="button"
                        disabled={!step}
                        onClick={() => step && onSelectStep(isSelected ? null : step)}
                        className={`w-full text-left p-2.5 border transition-all ${
                          step ? 'cursor-pointer hover:opacity-95' : 'opacity-45 cursor-default'
                        }`}
                        style={{
                          borderRadius: cardRadius,
                          backgroundColor: 'var(--lola-bg)',
                          borderColor: isSelected
                            ? 'var(--lola-accent)'
                            : status === 'approval'
                              ? '#F97316'
                              : status === 'error'
                                ? '#EF4444'
                                : 'var(--lola-border)',
                        }}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-[11px] font-medium" style={{ color: 'var(--lola-text-muted)' }}>
                            {col}
                          </span>
                          <span
                            className={`w-2 h-2 rounded-full shrink-0 ${meta.pulse ? 'animate-lola-pulse' : ''}`}
                            style={{ backgroundColor: meta.color }}
                            title={meta.label}
                          />
                        </div>
                        <p
                          className="mt-1 text-xs font-semibold truncate"
                          style={{ color: 'var(--lola-text)' }}
                        >
                          {step ? step.label : 'Overgeslagen'}
                        </p>
                        <p
                          className="mt-0.5 text-[11px] truncate font-mono-tabular"
                          style={{ color: 'var(--lola-text-muted)' }}
                        >
                          {step ? `${step.durationMs} ms · ${meta.label}` : '—'}
                        </p>
                      </button>
                    </li>
                  );
                })}
              </ol>
            </>
          ) : (
            <p className="text-xs py-2" style={{ color: 'var(--lola-text-muted)' }}>
              Nog geen stroom beschikbaar.
            </p>
          )}

          {/* DETAIL PANEL when a step card is clicked */}
          {selectedStep && (
            <div
              role="region"
              aria-label={`Stapdetail: ${selectedStep.label}`}
              className="rounded-xl p-3.5 border text-xs space-y-2.5"
              style={{
                backgroundColor: 'var(--lola-bg)',
                borderColor: 'var(--lola-border)',
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <span
                    className="w-2.5 h-2.5 rounded-full"
                    style={{ backgroundColor: STATUS_META[selectedStep.status].color }}
                  />
                  <span className="font-semibold text-sm" style={{ color: 'var(--lola-text)' }}>
                    {selectedStep.column}: {selectedStep.label}
                  </span>
                  <span style={{ color: 'var(--lola-text-muted)' }}>
                    · {selectedStep.who}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => onSelectStep(null)}
                  aria-label="Sluit detailpaneel"
                  className="p-1 rounded-md hover:opacity-80 cursor-pointer"
                  style={{ color: 'var(--lola-text-muted)' }}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <div className="font-medium mb-0.5" style={{ color: 'var(--lola-text-muted)' }}>
                    Invoer
                  </div>
                  <p style={{ color: 'var(--lola-text)' }}>{selectedStep.inputSummary}</p>
                </div>
                <div>
                  <div className="font-medium mb-0.5" style={{ color: 'var(--lola-text-muted)' }}>
                    Uitvoer
                  </div>
                  <p style={{ color: 'var(--lola-text)' }}>{selectedStep.outputSummary}</p>
                </div>
              </div>

              <div className="flex items-center gap-4 flex-wrap font-mono-tabular" style={{ color: 'var(--lola-text-muted)' }}>
                <span className="inline-flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5" />
                  {selectedStep.durationMs} ms
                </span>
                <span className="inline-flex items-center gap-1">
                  <Cpu className="w-3.5 h-3.5" />
                  {selectedStep.tokens} tokens
                </span>
                {selectedStep.toolName && <span>Tool: {selectedStep.toolName}</span>}
              </div>

              {/* Inline approval action if step is orange */}
              {selectedStep.status === 'approval' && selectedStep.approvalId && (
                (() => {
                  const appr = pendingApprovals.find((a) => a.id === selectedStep.approvalId && a.status === 'pending');
                  if (!appr) return null;
                  return (
                    <div className="pt-2 border-t flex items-center gap-2" style={{ borderColor: 'var(--lola-border)' }}>
                      <button
                        type="button"
                        onClick={() => onDecideApproval(appr.id, 'approved')}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg font-semibold cursor-pointer"
                        style={{ backgroundColor: '#22C55E', color: '#052E16' }}
                      >
                        <Check className="w-3.5 h-3.5" />
                        Goed
                      </button>
                      <button
                        type="button"
                        onClick={() => onDecideApproval(appr.id, 'rejected')}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg font-semibold border cursor-pointer"
                        style={{ borderColor: 'var(--lola-border)', color: 'var(--lola-text)' }}
                      >
                        <X className="w-3.5 h-3.5" />
                        Nee
                      </button>
                    </div>
                  );
                })()
              )}

              {/* Error details & retry if red */}
              {selectedStep.status === 'error' && (
                <div className="pt-2 border-t flex items-center justify-between gap-2" style={{ borderColor: 'var(--lola-border)' }}>
                  <span className="inline-flex items-center gap-1.5 text-red-400">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    {selectedStep.errorMsg || 'Stap gestopt of geweigerd.'}
                  </span>
                  {onRetryLast && (
                    <button
                      type="button"
                      onClick={onRetryLast}
                      className="inline-flex items-center gap-1 px-3 py-1 rounded-lg border cursor-pointer"
                      style={{ borderColor: 'var(--lola-border)', color: 'var(--lola-text)' }}
                    >
                      <RotateCcw className="w-3 h-3" />
                      Opnieuw
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
