import React, { useState } from 'react';
import { HelpCircle, Play, AlertTriangle, ChevronRight, ArrowLeft } from 'lucide-react';
import type { CitrepCandidate, CitrepResponse } from '../types';

interface AgentsCitrepViewProps {
  citrep: CitrepResponse | null;
  onRunRound: () => Promise<void>;
  runningRound: boolean;
}

const Sparkline: React.FC<{ values: number[] }> = ({ values }) => {
  if (!values || values.length === 0) {
    return <span className="text-xs font-mono-tabular" style={{ color: 'var(--lola-text-muted)' }}>—</span>;
  }
  const w = 68;
  const h = 22;
  const max = 5;
  const min = 1;
  const pts = values.map((v, i) => {
    const x = values.length === 1 ? w / 2 : (i / (values.length - 1)) * (w - 4) + 2;
    const y = h - 3 - ((Math.max(min, Math.min(max, v)) - min) / (max - min)) * (h - 6);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-label="Scoreverloop">
      <polyline
        fill="none"
        stroke="var(--lola-accent)"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={pts.join(' ')}
      />
    </svg>
  );
};

export const AgentsCitrepView: React.FC<AgentsCitrepViewProps> = ({
  citrep,
  onRunRound,
  runningRound,
}) => {
  const [selectedModel, setSelectedModel] = useState<string | null>(null);
  const [showFairness, setShowFairness] = useState(false);
  const [trendWindow, setTrendWindow] = useState<'7d' | '30d'>('7d');

  if (!citrep) {
    return (
      <div className="p-6 text-sm" style={{ color: 'var(--lola-text-muted)' }}>
        Citrep-gegevens laden…
      </div>
    );
  }

  const deepDiveCandidate: CitrepCandidate | null = selectedModel
    ? citrep.candidates.find((c) => c.model === selectedModel) || null
    : null;

  // ── Deep Dive View for a single AI ──
  if (deepDiveCandidate) {
    const trendData = trendWindow === '7d' ? deepDiveCandidate.trend7d : deepDiveCandidate.trend30d;
    const taskEntries = Object.entries(deepDiveCandidate.byTaskType);

    return (
      <div className="space-y-6">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <button
            type="button"
            onClick={() => setSelectedModel(null)}
            className="inline-flex items-center gap-2 text-sm font-medium cursor-pointer hover:opacity-80"
            style={{ color: 'var(--lola-accent)' }}
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Terug naar Citrep-scorebord</span>
          </button>
          <span className="text-xs font-mono-tabular" style={{ color: 'var(--lola-text-muted)' }}>
            {deepDiveCandidate.provider} · familie {deepDiveCandidate.family}
          </span>
        </div>

        <div
          className="rounded-2xl p-5 border space-y-5"
          style={{ backgroundColor: 'var(--lola-surface)', borderColor: 'var(--lola-border)' }}
        >
          <div className="flex items-start justify-between gap-4 flex-wrap">
            <div>
              <h3 className="font-display text-xl font-bold" style={{ color: 'var(--lola-text)' }}>
                {deepDiveCandidate.model}
              </h3>
              <p className="text-sm mt-0.5" style={{ color: 'var(--lola-text-muted)' }}>
                {deepDiveCandidate.judgementCount} oordelen · gemiddeld {deepDiveCandidate.avgLatencyMs} ms · foutpercentage {deepDiveCandidate.failureRatePct}%
              </p>
            </div>
            <div className="text-right">
              <div className="text-xs" style={{ color: 'var(--lola-text-muted)' }}>
                Totaalscore
              </div>
              <div className="font-mono-tabular text-3xl font-bold" style={{ color: 'var(--lola-accent)' }}>
                {deepDiveCandidate.totalScore !== null ? deepDiveCandidate.totalScore.toFixed(2) : 'N/B'}
                {deepDiveCandidate.totalScore !== null && (
                  <span className="text-sm font-normal" style={{ color: 'var(--lola-text-muted)' }}>
                    /5
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Weighted formula breakdown */}
          <div
            className="grid grid-cols-3 gap-3 pt-4 border-t text-sm"
            style={{ borderColor: 'var(--lola-border)' }}
          >
            <div>
              <div className="text-xs" style={{ color: 'var(--lola-text-muted)' }}>
                Jury ({citrep.weights.jury}%)
              </div>
              <div className="font-mono-tabular font-semibold mt-0.5">
                {deepDiveCandidate.juryAvg !== null ? deepDiveCandidate.juryAvg.toFixed(2) : 'N/B'}
              </div>
            </div>
            <div>
              <div className="text-xs" style={{ color: 'var(--lola-text-muted)' }}>
                Harde feiten ({citrep.weights.facts}%)
              </div>
              <div className="font-mono-tabular font-semibold mt-0.5">
                {deepDiveCandidate.factsScore !== null ? deepDiveCandidate.factsScore.toFixed(2) : 'N/B'}
              </div>
            </div>
            <div>
              <div className="text-xs" style={{ color: 'var(--lola-text-muted)' }}>
                Jouw duim ({citrep.weights.thumbs}%)
              </div>
              <div className="font-mono-tabular font-semibold mt-0.5">
                {deepDiveCandidate.thumbsScore !== null ? deepDiveCandidate.thumbsScore.toFixed(2) : 'Geen'}
              </div>
            </div>
          </div>

          {/* Category bars */}
          <div className="space-y-3 pt-4 border-t" style={{ borderColor: 'var(--lola-border)' }}>
            <h4 className="font-display text-sm font-semibold">Score per taaktype</h4>
            <div className="space-y-2.5">
              {taskEntries.map(([task, val]) => {
                const pct = val !== null ? Math.round((val / 5) * 100) : 0;
                return (
                  <div key={task} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span>{task}</span>
                      <span className="font-mono-tabular" style={{ color: 'var(--lola-text-muted)' }}>
                        {val !== null ? `${val.toFixed(2)} / 5` : 'N/B'}
                      </span>
                    </div>
                    <div className="h-2 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--lola-bg)' }}>
                      <div
                        className="h-full rounded-full"
                        style={{ width: `${pct}%`, backgroundColor: 'var(--lola-accent)' }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* 7 / 30 day trend */}
          <div className="space-y-2 pt-4 border-t" style={{ borderColor: 'var(--lola-border)' }}>
            <div className="flex items-center justify-between">
              <h4 className="font-display text-sm font-semibold">Verloop</h4>
              <div className="inline-flex rounded-lg border p-0.5" style={{ borderColor: 'var(--lola-border)' }}>
                <button
                  type="button"
                  onClick={() => setTrendWindow('7d')}
                  className="px-2.5 py-1 text-xs rounded-md cursor-pointer"
                  style={{
                    backgroundColor: trendWindow === '7d' ? 'var(--lola-accent)' : 'transparent',
                    color: trendWindow === '7d' ? 'var(--lola-accent-contrast)' : 'var(--lola-text-muted)',
                  }}
                >
                  7 dagen
                </button>
                <button
                  type="button"
                  onClick={() => setTrendWindow('30d')}
                  className="px-2.5 py-1 text-xs rounded-md cursor-pointer"
                  style={{
                    backgroundColor: trendWindow === '30d' ? 'var(--lola-accent)' : 'transparent',
                    color: trendWindow === '30d' ? 'var(--lola-accent-contrast)' : 'var(--lola-text-muted)',
                  }}
                >
                  30 dagen
                </button>
              </div>
            </div>
            <div className="flex items-end gap-2 h-16 pt-2">
              {trendData.map((val, i) => (
                <div key={i} className="flex-1 flex flex-col items-center gap-1">
                  <div
                    className="w-full max-w-[28px] rounded-t"
                    style={{
                      height: `${Math.max(12, Math.round((val / 5) * 44))}px`,
                      backgroundColor: 'var(--lola-accent)',
                      opacity: 0.85,
                    }}
                    title={`${val} / 5`}
                  />
                  <span className="text-[10px] font-mono-tabular" style={{ color: 'var(--lola-text-muted)' }}>
                    {val.toFixed(1)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* 2 Strong + 2 Weak Answers with jury reason */}
        <div className="grid md:grid-cols-2 gap-4">
          <div
            className="rounded-2xl p-4 border space-y-3"
            style={{ backgroundColor: 'var(--lola-surface)', borderColor: 'var(--lola-border)' }}
          >
            <h4 className="font-display text-sm font-semibold" style={{ color: '#22C55E' }}>
              Sterkste antwoorden (top 2)
            </h4>
            {deepDiveCandidate.strongAnswers.map((ex, i) => (
              <div
                key={i}
                className="pt-3 first:pt-0 border-t first:border-t-0 space-y-1 text-xs"
                style={{ borderColor: 'var(--lola-border)' }}
              >
                <div className="flex items-center justify-between font-mono-tabular">
                  <span className="font-semibold">{ex.taskType}</span>
                  <span style={{ color: '#22C55E' }}>{ex.score.toFixed(1)} / 5</span>
                </div>
                <p style={{ color: 'var(--lola-text)' }}>{ex.excerpt}</p>
                <p style={{ color: 'var(--lola-text-muted)' }}>
                  Jury ({ex.judgeModel}, gewicht {ex.weight}): {ex.reason}
                </p>
              </div>
            ))}
          </div>

          <div
            className="rounded-2xl p-4 border space-y-3"
            style={{ backgroundColor: 'var(--lola-surface)', borderColor: 'var(--lola-border)' }}
          >
            <h4 className="font-display text-sm font-semibold" style={{ color: '#F97316' }}>
              Zwakste antwoorden (laagste 2)
            </h4>
            {deepDiveCandidate.weakAnswers.map((ex, i) => (
              <div
                key={i}
                className="pt-3 first:pt-0 border-t first:border-t-0 space-y-1 text-xs"
                style={{ borderColor: 'var(--lola-border)' }}
              >
                <div className="flex items-center justify-between font-mono-tabular">
                  <span className="font-semibold">{ex.taskType}</span>
                  <span style={{ color: '#F97316' }}>{ex.score.toFixed(1)} / 5</span>
                </div>
                <p style={{ color: 'var(--lola-text)' }}>{ex.excerpt}</p>
                <p style={{ color: 'var(--lola-text-muted)' }}>
                  Jury ({ex.judgeModel}, gewicht {ex.weight}): {ex.reason}
                </p>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  // ── Main Agents Page: 1. Citrep Scoreboard, 2. Jury Control, 3. Sitrep ──
  return (
    <div className="space-y-6">
      {/* 1. CITREP SCOREBOARD */}
      <div
        className="rounded-2xl p-5 border space-y-4"
        style={{ backgroundColor: 'var(--lola-surface)', borderColor: 'var(--lola-border)' }}
      >
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div>
            <h3 className="font-display text-lg font-bold">Citrep-scorebord</h3>
            <p className="text-xs mt-1" style={{ color: 'var(--lola-text-muted)' }}>
              Hoogste gratis AI wordt automatisch invaller als een manager op cooldown staat. Onder 5 oordelen blijft de score N/B.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowFairness((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border cursor-pointer"
              style={{ borderColor: 'var(--lola-border)', color: 'var(--lola-text)' }}
            >
              <HelpCircle className="w-3.5 h-3.5" />
              <span>Hoe eerlijk is dit?</span>
            </button>
            <button
              type="button"
              disabled={runningRound}
              onClick={onRunRound}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-60"
              style={{ backgroundColor: 'var(--lola-accent)', color: 'var(--lola-accent-contrast)' }}
            >
              <Play className="w-3.5 h-3.5" />
              <span>{runningRound ? 'Ronde bezig…' : 'Start blinde ronde'}</span>
            </button>
          </div>
        </div>

        {showFairness && (
          <div
            className="rounded-xl p-3.5 text-xs space-y-1.5 border"
            style={{ backgroundColor: 'var(--lola-bg)', borderColor: 'var(--lola-border)', color: 'var(--lola-text-muted)' }}
          >
            <p className="font-semibold" style={{ color: 'var(--lola-text)' }}>
              Eerlijkheidsregels van Citrep
            </p>
            <p>
              • Blind beoordelen: de jury ziet nooit welk model het antwoord schreef en beoordeelt nooit de eigen modelfamilie.
            </p>
            <p>
              • Gewogen formule: Jury {citrep.weights.jury}% · Harde feiten (snelheid & fouten) {citrep.weights.facts}% · Jouw duim {citrep.weights.thumbs}%. Oordelen ouder dan 14 dagen tellen half mee.
            </p>
            <p>
              • Voorkeurscontrole: wijkt een jurylid sterk af voor één kandidaat of geeft het altijd dezelfde score, dan zakt het jurygewicht automatisch naar 0,5 of 0.
            </p>
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b text-xs" style={{ borderColor: 'var(--lola-border)', color: 'var(--lola-text-muted)' }}>
                <th className="py-2.5 pr-3 font-medium">AI-model</th>
                <th className="py-2.5 px-3 font-medium text-right">Score</th>
                <th className="py-2.5 px-3 font-medium text-right">Oordelen</th>
                <th className="py-2.5 px-3 font-medium hidden sm:table-cell">Sterkste taak</th>
                <th className="py-2.5 px-3 font-medium">Status</th>
                <th className="py-2.5 px-3 font-medium hidden md:table-cell">7d trend</th>
                <th className="py-2.5 pl-2 font-medium text-right">Blad</th>
              </tr>
            </thead>
            <tbody>
              {citrep.candidates.map((c) => {
                const bestTask = Object.entries(c.byTaskType)
                  .filter(([, v]) => v !== null)
                  .sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0))[0];

                return (
                  <tr
                    key={c.model}
                    onClick={() => setSelectedModel(c.model)}
                    className="border-b last:border-b-0 cursor-pointer transition-colors hover:opacity-90"
                    style={{ borderColor: 'var(--lola-border)' }}
                  >
                    <td className="py-3 pr-3">
                      <div className="font-semibold text-sm">{c.model}</div>
                      <div className="text-xs" style={{ color: 'var(--lola-text-muted)' }}>
                        {c.provider} · {c.avgLatencyMs} ms
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right font-mono-tabular font-bold">
                      {c.totalScore !== null ? (
                        <span style={{ color: 'var(--lola-accent)' }}>{c.totalScore.toFixed(2)}</span>
                      ) : (
                        <span style={{ color: 'var(--lola-text-muted)' }}>N/B</span>
                      )}
                    </td>
                    <td className="py-3 px-3 text-right font-mono-tabular" style={{ color: 'var(--lola-text-muted)' }}>
                      {c.judgementCount}
                    </td>
                    <td className="py-3 px-3 text-xs hidden sm:table-cell" style={{ color: 'var(--lola-text-muted)' }}>
                      {bestTask ? `${bestTask[0]} (${bestTask[1]?.toFixed(1)})` : '—'}
                    </td>
                    <td className="py-3 px-3 text-xs">
                      <span
                        style={{
                          color:
                            c.status === 'beschikbaar'
                              ? '#22C55E'
                              : c.status === 'cooldown'
                                ? '#F97316'
                                : 'var(--lola-text-muted)',
                        }}
                      >
                        {c.status}
                      </span>
                    </td>
                    <td className="py-3 px-3 hidden md:table-cell">
                      <Sparkline values={c.trend7d} />
                    </td>
                    <td className="py-3 pl-2 text-right">
                      <ChevronRight className="w-4 h-4 inline-block" style={{ color: 'var(--lola-text-muted)' }} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* 2. JURY CONTROL */}
      <div
        className="rounded-2xl p-5 border space-y-4"
        style={{ backgroundColor: 'var(--lola-surface)', borderColor: 'var(--lola-border)' }}
      >
        <div>
          <h3 className="font-display text-base font-bold">Jury-controle</h3>
          <p className="text-xs mt-0.5" style={{ color: 'var(--lola-text-muted)' }}>
            Controleert gemiddelde, spreiding, ijkvragen en mogelijke voorkeur per beoordelaar.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b" style={{ borderColor: 'var(--lola-border)', color: 'var(--lola-text-muted)' }}>
                <th className="py-2 pr-3 font-medium">Beoordelaar</th>
                <th className="py-2 px-2 font-medium text-right">Gem.</th>
                <th className="py-2 px-2 font-medium text-right">Spreiding</th>
                <th className="py-2 px-2 font-medium text-right">Ijkscore</th>
                <th className="py-2 px-2 font-medium text-right">Gewicht</th>
                <th className="py-2 pl-3 font-medium">Waarschuwingen</th>
              </tr>
            </thead>
            <tbody>
              {citrep.juryControl.map((j) => (
                <tr key={j.judgeModel} className="border-b last:border-b-0" style={{ borderColor: 'var(--lola-border)' }}>
                  <td className="py-2.5 pr-3 font-medium">
                    {j.judgeModel}{' '}
                    <span style={{ color: 'var(--lola-text-muted)' }}>({j.judgements})</span>
                  </td>
                  <td className="py-2.5 px-2 text-right font-mono-tabular">{j.averageScore.toFixed(2)}</td>
                  <td className="py-2.5 px-2 text-right font-mono-tabular">{j.spread.toFixed(2)}</td>
                  <td className="py-2.5 px-2 text-right font-mono-tabular">{j.calibrationScore}%</td>
                  <td className="py-2.5 px-2 text-right font-mono-tabular font-semibold">{j.weight.toFixed(1)}×</td>
                  <td className="py-2.5 pl-3">
                    {j.warnings.length === 0 ? (
                      <span style={{ color: '#22C55E' }}>Eerlijk en in balans</span>
                    ) : (
                      <div className="space-y-1">
                        {j.warnings.map((w, idx) => (
                          <div key={idx} className="inline-flex items-center gap-1.5" style={{ color: '#F97316' }}>
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                            <span>{w}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* 3. SITREP (read-only, hidden if empty) */}
      {citrep.sitrep && citrep.sitrep.length > 0 && (
        <div
          className="rounded-2xl p-5 border space-y-3"
          style={{ backgroundColor: 'var(--lola-surface)', borderColor: 'var(--lola-border)' }}
        >
          <div className="flex items-center justify-between">
            <h3 className="font-display text-base font-bold">Sitrep (alleen-lezen)</h3>
            <span className="text-xs font-mono-tabular" style={{ color: 'var(--lola-text-muted)' }}>
              {citrep.sitrep[0].date}
            </span>
          </div>
          <p className="text-sm" style={{ color: 'var(--lola-text)' }}>
            {citrep.sitrep[0].summary}
          </p>
          <ul className="space-y-1.5 text-xs" style={{ color: 'var(--lola-text-muted)' }}>
            {citrep.sitrep[0].highlights.map((h, i) => (
              <li key={i}>• {h}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};
