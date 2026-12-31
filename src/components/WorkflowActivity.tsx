import React from 'react';
import { ArrowRight, ChevronRight, Clock, Cpu, X, Check, AlertTriangle, RotateCcw } from 'lucide-react';
import type { ApprovalRecord, StepStatus, TaskRecord, WorkflowStep, WorkflowWeergave } from '../types';
import {
  STAP_STATUS_META,
  beschrijfStapVoorSchermlezer,
  echteStappen,
  heeftAnimatie,
  normaliseerWorkflowWeergave,
  tijdlijnRijen,
  weergaveTabLabel,
} from '../workflow-weergave';

interface WorkflowActivityProps {
  tasks: TaskRecord[];
  viewMode: 'lijst' | 'stroom';
  onViewModeChange: (mode: 'lijst' | 'stroom') => void;
  workflowView?: WorkflowWeergave;
  reducedMotion?: boolean;
  activeTaskId: number | null;
  onSelectTask: (taskId: number) => void;
  selectedStep: WorkflowStep | null;
  onSelectStep: (step: WorkflowStep | null) => void;
  pendingApprovals: ApprovalRecord[];
  onDecideApproval: (id: number, decision: 'approved' | 'rejected') => void;
  onRetryLast?: () => void;
  isBusy: boolean;
}

const STATUS_META = STAP_STATUS_META;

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
  workflowView,
  reducedMotion = false,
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
  const actieveWeergave = normaliseerWorkflowWeergave(workflowView);
  const echteTaskStappen = activeTask ? echteStappen(activeTask.steps) : [];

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
              <span
                className={`w-2 h-2 rounded-full bg-sky-400 ${heeftAnimatie('busy', reducedMotion) ? 'animate-lola-pulse' : ''}`}
                aria-hidden="true"
              />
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
            {weergaveTabLabel(actieveWeergave)}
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
              const taskStappen = echteStappen(task.steps);
              return (
                <li key={task.id}>
                  <button
                    type="button"
                    onClick={() => {
                      onSelectTask(task.id);
                      onViewModeChange('stroom');
                      if (taskStappen.length > 0) {
                        onSelectStep(taskStappen[taskStappen.length - 1]);
                      }
                    }}
                    className="w-full flex items-center justify-between gap-3 px-2.5 py-1.5 rounded-lg text-left transition-colors hover:opacity-90 cursor-pointer"
                    style={{ backgroundColor: 'var(--lola-bg)' }}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`w-2.5 h-2.5 rounded-full shrink-0 ${heeftAnimatie(task.status, reducedMotion) ? 'animate-lola-pulse' : ''}`}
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

      {/* KAARTKETEN VIEW (#541): alleen stappen die echt gebeurd zijn, met echte AI en status */}
      {viewMode === 'stroom' && (
        <div className="px-3 sm:px-4 pb-3 space-y-2.5" data-workflow-view={actieveWeergave}>
          {activeTask && echteTaskStappen.length > 0 ? (
            <>
              <div className="flex items-center justify-between gap-2 text-xs flex-wrap">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="font-medium truncate" style={{ color: 'var(--lola-text)' }}>
                    {activeTask.title}
                  </span>
                  <span className="shrink-0" style={{ color: 'var(--lola-text-muted)' }}>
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

              {actieveWeergave === 'tijdlijn' ? (
                <ol
                  role="list"
                  aria-label="Werkstroom tijdlijn"
                  className="space-y-2 list-none p-0 m-0"
                >
                  {tijdlijnRijen(echteTaskStappen).map(({ step, aandeelPct }, idx) => {
                    const status: StepStatus = step.status;
                    const meta = STATUS_META[status] || STATUS_META.waiting;
                    const isSelected = Boolean(selectedStep?.id && step.id === selectedStep.id);
                    const ariaLabel = beschrijfStapVoorSchermlezer(step, idx, echteTaskStappen.length);

                    return (
                      <li key={step.id || `${step.column}-${idx}`} className="flex items-stretch gap-2.5 min-w-0">
                        <div className="flex flex-col items-center pt-2 shrink-0" aria-hidden="true">
                          <span
                            className={`w-2.5 h-2.5 rounded-full ${heeftAnimatie(status, reducedMotion) ? 'animate-lola-pulse' : ''}`}
                            style={{ backgroundColor: meta.color }}
                          />
                          {idx < echteTaskStappen.length - 1 && (
                            <span
                              className="w-px flex-1 mt-1"
                              style={{ backgroundColor: 'var(--lola-border)' }}
                            />
                          )}
                        </div>
                        <button
                          type="button"
                          aria-label={ariaLabel}
                          aria-pressed={isSelected}
                          onClick={() => onSelectStep(isSelected ? null : step)}
                          className="w-full min-w-0 text-left p-2.5 rounded-xl border transition-colors cursor-pointer hover:opacity-95"
                          style={{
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
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <span className="text-[11px] font-medium" style={{ color: 'var(--lola-text-muted)' }}>
                              {formatShortTime(step.timestamp)} · {step.column} · {step.who}
                            </span>
                            <span className="text-[11px] font-mono-tabular shrink-0" style={{ color: meta.color }}>
                              {meta.label} · {step.durationMs} ms
                            </span>
                          </div>
                          <p className="mt-1 text-xs font-semibold truncate" style={{ color: 'var(--lola-text)' }}>
                            {step.label}
                          </p>
                          <div
                            className="mt-1.5 h-1.5 w-full rounded-full overflow-hidden"
                            style={{ backgroundColor: 'var(--lola-surface)' }}
                            aria-hidden="true"
                          >
                            <div
                              className="h-full rounded-full"
                              style={{
                                width: `${aandeelPct > 0 ? Math.max(8, aandeelPct) : 0}%`,
                                backgroundColor: meta.color,
                              }}
                            />
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ol>
              ) : (
                <ol
                  role="list"
                  aria-label="Werkstroom kaartketen"
                  className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 list-none p-0 m-0"
                >
                  {echteTaskStappen.map((step, idx) => {
                    const status: StepStatus = step.status;
                    const meta = STATUS_META[status] || STATUS_META.waiting;
                    const isSelected = Boolean(selectedStep?.id && step.id === selectedStep.id);
                    const cardRadius =
                      flowStyle === 'nature' ? '16px' : flowStyle === 'hud' ? '4px' : '10px';
                    const ariaLabel = beschrijfStapVoorSchermlezer(step, idx, echteTaskStappen.length);

                    return (
                      <li key={step.id || `${step.column}-${idx}`} className="flex items-stretch gap-1.5 min-w-0">
                        <button
                          type="button"
                          aria-label={ariaLabel}
                          aria-pressed={isSelected}
                          onClick={() => onSelectStep(isSelected ? null : step)}
                          className="w-full min-w-0 text-left p-2.5 border transition-colors cursor-pointer hover:opacity-95"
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
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-medium truncate" style={{ color: 'var(--lola-text-muted)' }}>
                              {idx + 1}. {step.column}
                            </span>
                            <span className="inline-flex items-center gap-1 shrink-0 text-[11px]" style={{ color: meta.color }}>
                              <span
                                className={`w-2 h-2 rounded-full ${heeftAnimatie(status, reducedMotion) ? 'animate-lola-pulse' : ''}`}
                                style={{ backgroundColor: meta.color }}
                                aria-hidden="true"
                              />
                              <span>{meta.label}</span>
                            </span>
                          </div>
                          <p
                            className="mt-1 text-xs font-semibold truncate"
                            style={{ color: 'var(--lola-text)' }}
                          >
                            {step.label}
                          </p>
                          <p
                            className="mt-0.5 text-[11px] truncate font-mono-tabular"
                            style={{ color: 'var(--lola-text-muted)' }}
                          >
                            {step.who} · {step.durationMs} ms
                          </p>
                        </button>
                        {idx < echteTaskStappen.length - 1 && (
                          <ArrowRight
                            className="hidden lg:block w-3.5 h-3.5 self-center shrink-0"
                            style={{ color: 'var(--lola-text-muted)' }}
                            aria-hidden="true"
                          />
                        )}
                      </li>
                    );
                  })}
                </ol>
              )}
            </>
          ) : (
            <p className="text-xs py-2" style={{ color: 'var(--lola-text-muted)' }}>
              Nog geen echte stappen uitgevoerd.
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
