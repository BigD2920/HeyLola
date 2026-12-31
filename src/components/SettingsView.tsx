import React, { useEffect, useState } from 'react';
import {
  Palette,
  Volume2,
  Cpu,
  Users,
  BarChart3,
  Puzzle,
  Brain,
  ShieldCheck,
  Sliders,
  Award,
  Plus,
  Trash2,
  RotateCcw,
  ShieldAlert,
  FolderOpen,
} from 'lucide-react';
import type {
  ApprovalRecord,
  AuditEntry,
  CitrepResponse,
  LolaSettings,
  ManagerSeatStatus,
  MemoryItem,
  ProgrammaInstelling,
  ProviderUsage,
  Taak,
} from '../types';
import { LOLA_THEMES } from '../themes/themes';
import type { NederlandseStem } from '../stemmen';
import { AgentsCitrepView } from './AgentsCitrepView';
import { GsmView } from './GsmView';
import { WORKFLOW_WEERGAVE_OPTIES, normaliseerWorkflowWeergave } from '../workflow-weergave';

export type SettingsTab =
  | 'thema'
  | 'stem'
  | 'ais'
  | 'managers'
  | 'citrep'
  | 'skills'
  | 'geheugen'
  | 'goedkeuringen'
  | 'algemeen'
  | 'agents'
  | 'taken';

interface SettingsViewProps {
  activeTab: SettingsTab;
  onTabChange: (tab: SettingsTab) => void;
  settings: LolaSettings;
  onUpdateSettings: (partial: Partial<LolaSettings>) => Promise<void>;
  onPreviewTheme: (themeId: string | null) => void;
  providers: ProviderUsage[];
  onToggleProvider: (id: number, enabled: boolean) => Promise<void>;
  onAddProvider: (payload: {
    provider: string;
    model: string;
    family: string;
    alias: string;
    env_key: string;
    daily_limit: number;
  }) => Promise<void>;
  managers: ManagerSeatStatus[];
  citrep: CitrepResponse | null;
  onRunCitrepRound: () => Promise<void>;
  runningCitrepRound: boolean;
  citrepError: string | null;
  autostart: { supported: boolean; enabled: boolean };
  onToggleAutostart: (enabled: boolean) => Promise<void>;
  memories: MemoryItem[];
  onAddMemory: (category: string, content: string) => Promise<void>;
  onDeleteMemory: (id: number) => Promise<void>;
  approvals: ApprovalRecord[];
  auditLogs: AuditEntry[];
  onTriggerNoodstop: () => Promise<void>;
  onTestSpeak: () => void;
  stemmen: NederlandseStem[];
  gekozenStemId: string | null;
  stemMelding: string | null;
  onKiesStem: (id: string) => Promise<void> | void;
  onLuisterStem: (id: string) => void;
  taken: Taak[];
  onStopTaak: (id: string) => Promise<void>;
}

const SETTINGS_ITEMS: Array<{ id: SettingsTab; label: string; icon: React.ReactNode }> = [
  { id: 'thema', label: '1. Thema', icon: <Palette className="w-4 h-4" /> },
  { id: 'stem', label: '2. Stem', icon: <Volume2 className="w-4 h-4" /> },
  { id: 'ais', label: "3. AI's", icon: <Cpu className="w-4 h-4" /> },
  { id: 'managers', label: '4. Managers', icon: <Users className="w-4 h-4" /> },
  { id: 'citrep', label: '5. Citrep', icon: <BarChart3 className="w-4 h-4" /> },
  { id: 'skills', label: '6. Skills & plugins', icon: <Puzzle className="w-4 h-4" /> },
  { id: 'geheugen', label: '7. Geheugen', icon: <Brain className="w-4 h-4" /> },
  { id: 'goedkeuringen', label: '8. Goedkeuringen', icon: <ShieldCheck className="w-4 h-4" /> },
  { id: 'algemeen', label: '9. Algemeen', icon: <Sliders className="w-4 h-4" /> },
  { id: 'agents', label: '10. Agents', icon: <Award className="w-4 h-4" /> },
  { id: 'taken', label: "11. Taken & programma's", icon: <FolderOpen className="w-4 h-4" /> },
];

export const SettingsView: React.FC<SettingsViewProps> = ({
  activeTab,
  onTabChange,
  settings,
  onUpdateSettings,
  onPreviewTheme,
  providers,
  onToggleProvider,
  onAddProvider,
  managers,
  citrep,
  onRunCitrepRound,
  runningCitrepRound,
  citrepError,
  autostart,
  onToggleAutostart,
  memories,
  onAddMemory,
  onDeleteMemory,
  approvals,
  auditLogs,
  onTriggerNoodstop,
  onTestSpeak,
  stemmen,
  gekozenStemId,
  stemMelding,
  onKiesStem,
  onLuisterStem,
  taken,
  onStopTaak,
}) => {
  const [memCategory, setMemCategory] = useState('Voorkeur');
  const [memText, setMemText] = useState('');

  // Add AI wizard state (stores env var reference name, never raw API secrets)
  const [showAddAi, setShowAddAi] = useState(false);
  const [newProvider, setNewProvider] = useState('OpenRouter :free');
  const [newModel, setNewModel] = useState('');
  const [newFamily, setNewFamily] = useState('llama');
  const [newEnvKey, setNewEnvKey] = useState('OPENROUTER_API_KEY');
  const [newLimit, setNewLimit] = useState(200);
  const [addError, setAddError] = useState<string | null>(null);

  const claudeInstelling = settings.managerInstelling ?? { enabled: false, dagMaximum: 10 };
  const [dagMaximum, setDagMaximum] = useState(claudeInstelling.dagMaximum);
  const [werkmapTekst, setWerkmapTekst] = useState(settings.werkmap ?? '');

  useEffect(() => {
    setDagMaximum(claudeInstelling.dagMaximum);
  }, [claudeInstelling.dagMaximum]);

  useEffect(() => {
    setWerkmapTekst(settings.werkmap ?? '');
  }, [settings.werkmap]);

  const zetProgramma = (id: string, deel: Partial<ProgrammaInstelling>) =>
    onUpdateSettings({
      programmas: settings.programmas.map((p) => (p.id === id ? { ...p, ...deel } : p)),
    });

  const zetClaude = (deel: Partial<typeof claudeInstelling>) =>
    onUpdateSettings({ managerInstelling: { ...claudeInstelling, ...deel } });

  const styleThemes = LOLA_THEMES.filter((t) => t.group === 'style');
  const colorThemes = LOLA_THEMES.filter((t) => t.group === 'color');

  const handleSaveNewAi = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddError(null);
    if (!newModel.trim()) {
      setAddError('Vul een modelnaam in.');
      return;
    }
    try {
      await onAddProvider({
        provider: newProvider,
        model: newModel.trim(),
        family: newFamily.trim() || 'custom',
        alias: 'lola-fast',
        env_key: newEnvKey,
        daily_limit: newLimit,
      });
      setNewModel('');
      setShowAddAi(false);
    } catch (err) {
      setAddError(err instanceof Error ? err.message : 'Toevoegen mislukt.');
    }
  };

  return (
    <div className="max-w-5xl mx-auto w-full px-4 py-6 grid md:grid-cols-[230px_1fr] gap-6 items-start">
      {/* One-column 10-item Settings navigation */}
      <nav
        aria-label="Instellingen overzicht"
        className="rounded-2xl p-2 border space-y-0.5"
        style={{ backgroundColor: 'var(--lola-surface)', borderColor: 'var(--lola-border)' }}
      >
        {SETTINGS_ITEMS.map((item) => {
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onTabChange(item.id)}
              className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-sm font-medium text-left transition-colors cursor-pointer whitespace-nowrap"
              style={{
                backgroundColor: active ? 'var(--lola-accent)' : 'transparent',
                color: active ? 'var(--lola-accent-contrast)' : 'var(--lola-text)',
              }}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Active Settings Content */}
      <div className="min-w-0 space-y-5">
        {/* 1. THEMA */}
        {activeTab === 'thema' && (
          <div className="space-y-6">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div>
                <h2 className="font-display text-xl font-bold">Thema & uitstraling</h2>
                <p className="text-sm mt-0.5" style={{ color: 'var(--lola-text-muted)' }}>
                  Beweeg over een thema voor een live voorbeeld. Klik om op te slaan.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  onPreviewTheme(null);
                  onUpdateSettings({ theme: 'lola', reducedMotion: false, showMascot: true });
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium border cursor-pointer"
                style={{ borderColor: 'var(--lola-border)', color: 'var(--lola-text)' }}
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Terug naar standaard</span>
              </button>
            </div>

            {/* Motion & Mascot switches */}
            <div
              className="rounded-2xl p-4 border flex flex-wrap items-center justify-between gap-4"
              style={{ backgroundColor: 'var(--lola-surface)', borderColor: 'var(--lola-border)' }}
            >
              <label className="flex items-center gap-3 cursor-pointer text-sm">
                <input
                  type="checkbox"
                  checked={settings.reducedMotion}
                  onChange={(e) => onUpdateSettings({ reducedMotion: e.target.checked })}
                  className="w-4 h-4 accent-[var(--lola-accent)]"
                />
                <span>Minder beweging (schakelt alle animaties uit)</span>
              </label>

              <label className="flex items-center gap-3 cursor-pointer text-sm">
                <input
                  type="checkbox"
                  checked={settings.showMascot}
                  onChange={(e) => onUpdateSettings({ showMascot: e.target.checked })}
                  className="w-4 h-4 accent-[var(--lola-accent)]"
                />
                <span>Keeshond-mascotte tonen</span>
              </label>
            </div>

            {/* Workflow view switcher (#541) */}
            <div
              className="rounded-2xl p-4 border space-y-2.5"
              style={{ backgroundColor: 'var(--lola-surface)', borderColor: 'var(--lola-border)' }}
            >
              <div>
                <div className="font-semibold text-sm">Werkstroom-weergave</div>
                <p className="text-xs" style={{ color: 'var(--lola-text-muted)' }}>
                  Kies hoe de activiteitenbalk echte stappen toont. Cirkel en Tijdlijn volgen in aparte PR's.
                </p>
              </div>
              <div role="radiogroup" aria-label="Werkstroom-weergave" className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {WORKFLOW_WEERGAVE_OPTIES.map((optie) => {
                  const actief = normaliseerWorkflowWeergave(settings.workflowView) === optie.id;
                  return (
                    <button
                      key={optie.id}
                      type="button"
                      role="radio"
                      aria-checked={actief}
                      disabled={!optie.beschikbaar}
                      onClick={() => optie.beschikbaar && onUpdateSettings({ workflowView: optie.id })}
                      className={`p-2.5 rounded-xl border text-left transition-colors ${
                        optie.beschikbaar ? 'cursor-pointer hover:opacity-95' : 'opacity-50 cursor-not-allowed'
                      }`}
                      style={{
                        backgroundColor: 'var(--lola-bg)',
                        borderColor: actief ? 'var(--lola-accent)' : 'var(--lola-border)',
                      }}
                    >
                      <div className="text-xs font-semibold" style={{ color: 'var(--lola-text)' }}>
                        {optie.naam}
                      </div>
                      <div className="text-[11px] mt-0.5" style={{ color: 'var(--lola-text-muted)' }}>
                        {optie.uitleg}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 11 Style Themes */}
            <div className="space-y-3">
              <h3 className="font-display text-sm font-semibold" style={{ color: 'var(--lola-text-muted)' }}>
                Stijlthema's ({styleThemes.length})
              </h3>
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {styleThemes.map((t) => {
                  const selected = settings.theme === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onMouseEnter={() => onPreviewTheme(t.id)}
                      onMouseLeave={() => onPreviewTheme(null)}
                      onFocus={() => onPreviewTheme(t.id)}
                      onBlur={() => onPreviewTheme(null)}
                      onClick={() => {
                        onPreviewTheme(null);
                        onUpdateSettings({ theme: t.id });
                      }}
                      className="text-left p-3.5 rounded-xl border-2 transition-all cursor-pointer"
                      style={{
                        backgroundColor: t.vars.surface,
                        borderColor: selected ? t.vars.accent : t.vars.border,
                        color: t.vars.text,
                      }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-display font-semibold text-sm">{t.name}</span>
                        <span className="inline-flex items-center gap-1">
                          <span className="w-3.5 h-3.5 rounded-full border border-white/20" style={{ backgroundColor: t.vars.bg }} />
                          <span className="w-3.5 h-3.5 rounded-full" style={{ backgroundColor: t.vars.accent }} />
                        </span>
                      </div>
                      <p className="text-xs mt-1.5 leading-snug" style={{ color: t.vars.textMuted }}>
                        {t.description}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 7 Color Themes */}
            <div className="space-y-3">
              <h3 className="font-display text-sm font-semibold" style={{ color: 'var(--lola-text-muted)' }}>
                Kleurthema's ({colorThemes.length})
              </h3>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                {colorThemes.map((t) => {
                  const selected = settings.theme === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onMouseEnter={() => onPreviewTheme(t.id)}
                      onMouseLeave={() => onPreviewTheme(null)}
                      onFocus={() => onPreviewTheme(t.id)}
                      onBlur={() => onPreviewTheme(null)}
                      onClick={() => {
                        onPreviewTheme(null);
                        onUpdateSettings({ theme: t.id });
                      }}
                      className="text-left p-3 rounded-xl border-2 transition-all cursor-pointer"
                      style={{
                        backgroundColor: t.vars.surface,
                        borderColor: selected ? t.vars.accent : t.vars.border,
                        color: t.vars.text,
                      }}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-sm">{t.name}</span>
                        <span className="w-3.5 h-3.5 rounded-full" style={{ backgroundColor: t.vars.accent }} />
                      </div>
                      <p className="text-[11px] mt-1 line-clamp-2" style={{ color: t.vars.textMuted }}>
                        {t.description}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* 2. STEM */}
        {activeTab === 'stem' && (
          <div
            className="rounded-2xl p-5 border space-y-5"
            style={{ backgroundColor: 'var(--lola-surface)', borderColor: 'var(--lola-border)' }}
          >
            <div>
              <h2 className="font-display text-xl font-bold">Stem & spraaklus</h2>
              <p className="text-sm mt-0.5" style={{ color: 'var(--lola-text-muted)' }}>
                Audio wordt nooit bewaard. Microfoon staat alleen aan tijdens Praten of wanneer waakwoord actief is.
              </p>
            </div>

            <div className="space-y-4">
              <label className="flex items-center justify-between gap-4 text-sm cursor-pointer">
                <span>Antwoorden automatisch voorlezen (Nederlands)</span>
                <input
                  type="checkbox"
                  checked={settings.ttsEnabled}
                  onChange={(e) => onUpdateSettings({ ttsEnabled: e.target.checked })}
                  className="w-4 h-4 accent-[var(--lola-accent)]"
                />
              </label>

              <div className="space-y-1.5">
                <div className="flex justify-between text-sm">
                  <span>Spreeksnelheid</span>
                  <span className="font-mono-tabular">{settings.voiceSpeed.toFixed(1)}×</span>
                </div>
                <input
                  type="range"
                  min="0.7"
                  max="1.4"
                  step="0.1"
                  value={settings.voiceSpeed}
                  onChange={(e) => onUpdateSettings({ voiceSpeed: Number(e.target.value) })}
                  className="w-full accent-[var(--lola-accent)]"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex justify-between text-sm">
                  <span>Stiltepauze voor automatisch versturen</span>
                  <span className="font-mono-tabular">{(settings.pauseMs / 1000).toFixed(1)} s</span>
                </div>
                <input
                  type="range"
                  min="800"
                  max="2500"
                  step="100"
                  value={settings.pauseMs}
                  onChange={(e) => onUpdateSettings({ pauseMs: Number(e.target.value) })}
                  className="w-full accent-[var(--lola-accent)]"
                />
              </div>

              <label className="flex items-center justify-between gap-4 text-sm cursor-pointer pt-2 border-t" style={{ borderColor: 'var(--lola-border)' }}>
                <div>
                  <div>Waakwoord "Hey Lola"</div>
                  <div className="text-xs" style={{ color: 'var(--lola-text-muted)' }}>
                    Luistert zolang dit tabblad open is. Je microfoon staat dan open en de browser kan het geluid naar zijn eigen spraakdienst sturen.
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={settings.wakeWordEnabled}
                  onChange={(e) => onUpdateSettings({ wakeWordEnabled: e.target.checked })}
                  className="w-4 h-4 accent-[var(--lola-accent)]"
                />
              </label>

              <div className="pt-2 space-y-2 border-t" style={{ borderColor: 'var(--lola-border)' }}>
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <div>
                    <div className="text-sm font-semibold">Nederlandse stemmen</div>
                    <div className="text-xs" style={{ color: 'var(--lola-text-muted)' }}>
                      Kies de stem waarmee Lola voorleest. Je keuze blijft bewaard.
                    </div>
                  </div>
                  <span className="text-xs" style={{ color: 'var(--lola-text-muted)' }}>
                    {stemmen.length} stem{stemmen.length === 1 ? '' : 'men'} gevonden
                  </span>
                </div>

                {stemMelding && (
                  <p className="text-xs" style={{ color: '#F97316' }}>
                    {stemMelding}
                  </p>
                )}

                {stemmen.length > 0 && (
                  <ul className="space-y-2">
                    {stemmen.map((stem) => {
                      const gekozen = gekozenStemId === stem.id;
                      return (
                        <li
                          key={stem.id}
                          className="flex items-center justify-between gap-3 flex-wrap p-3 rounded-xl border"
                          style={{
                            borderColor: gekozen ? 'var(--lola-accent)' : 'var(--lola-border)',
                            backgroundColor: 'var(--lola-bg)',
                          }}
                        >
                          <label className="flex items-center gap-3 min-w-0 cursor-pointer">
                            <input
                              type="radio"
                              name="lola-stem"
                              checked={gekozen}
                              onChange={() => onKiesStem(stem.id)}
                              className="w-4 h-4 accent-[var(--lola-accent)]"
                            />
                            <span className="min-w-0">
                              <span className="block text-sm font-medium truncate">{stem.naam}</span>
                              <span className="block text-xs" style={{ color: 'var(--lola-text-muted)' }}>
                                {stem.streek} · {stem.geslacht} · {stem.geluid}
                              </span>
                            </span>
                          </label>
                          <button
                            type="button"
                            onClick={() => onLuisterStem(stem.id)}
                            className="px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer shrink-0"
                            style={{
                              borderColor: 'var(--lola-border)',
                              color: 'var(--lola-accent)',
                            }}
                          >
                            Luister
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              <div className="pt-2 flex items-center justify-between flex-wrap gap-3">
                <span className="text-xs" style={{ color: 'var(--lola-text-muted)' }}>
                  Sneltoetsen: Spatie = Praten · Esc = Stop · Ctrl+K = Sessies · Ctrl+, = Instellingen
                </span>
                <button
                  type="button"
                  onClick={onTestSpeak}
                  className="px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer"
                  style={{ backgroundColor: 'var(--lola-accent)', color: 'var(--lola-accent-contrast)' }}
                >
                  Test stem: "Ja, ik luister."
                </button>
              </div>
            </div>
          </div>
        )}

        {/* 3. AI'S */}
        {activeTab === 'ais' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div>
                <h2 className="font-display text-xl font-bold">Gratis AI-pool</h2>
                <p className="text-sm mt-0.5" style={{ color: 'var(--lola-text-muted)' }}>
                  Alleen gratis providers. Sleutels staan in .env / Secrets en worden nooit in de interface getoond.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAddAi((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer"
                style={{ backgroundColor: 'var(--lola-accent)', color: 'var(--lola-accent-contrast)' }}
              >
                <Plus className="w-4 h-4" />
                <span>AI toevoegen</span>
              </button>
            </div>

            {showAddAi && (
              <form
                onSubmit={handleSaveNewAi}
                className="rounded-2xl p-4 border space-y-3"
                style={{ backgroundColor: 'var(--lola-surface)', borderColor: 'var(--lola-border)' }}
              >
                <h3 className="font-display text-sm font-semibold">Nieuwe gratis AI koppelen</h3>
                <div className="grid sm:grid-cols-2 gap-3 text-sm">
                  <label className="space-y-1">
                    <span className="text-xs" style={{ color: 'var(--lola-text-muted)' }}>Provider</span>
                    <select
                      value={newProvider}
                      onChange={(e) => setNewProvider(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border text-sm"
                      style={{ backgroundColor: 'var(--lola-bg)', borderColor: 'var(--lola-border)', color: 'var(--lola-text)' }}
                    >
                      <option value="OpenRouter :free">OpenRouter :free</option>
                      <option value="Groq">Groq</option>
                      <option value="Google AI Studio">Google AI Studio</option>
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="text-xs" style={{ color: 'var(--lola-text-muted)' }}>Modelnaam</span>
                    <input
                      type="text"
                      value={newModel}
                      onChange={(e) => setNewModel(e.target.value)}
                      placeholder="bv. gemma-3-27b:free"
                      className="w-full px-3 py-2 rounded-lg border text-sm"
                      style={{ backgroundColor: 'var(--lola-bg)', borderColor: 'var(--lola-border)', color: 'var(--lola-text)' }}
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-xs" style={{ color: 'var(--lola-text-muted)' }}>Modelfamilie (voor blinde jury)</span>
                    <input
                      type="text"
                      value={newFamily}
                      onChange={(e) => setNewFamily(e.target.value)}
                      placeholder="bv. gemma"
                      className="w-full px-3 py-2 rounded-lg border text-sm"
                      style={{ backgroundColor: 'var(--lola-bg)', borderColor: 'var(--lola-border)', color: 'var(--lola-text)' }}
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-xs" style={{ color: 'var(--lola-text-muted)' }}>Omgevingsvariabele (.env naam)</span>
                    <select
                      value={newEnvKey}
                      onChange={(e) => setNewEnvKey(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border text-sm"
                      style={{ backgroundColor: 'var(--lola-bg)', borderColor: 'var(--lola-border)', color: 'var(--lola-text)' }}
                    >
                      <option value="OPENROUTER_API_KEY">OPENROUTER_API_KEY</option>
                      <option value="GROQ_API_KEY">GROQ_API_KEY</option>
                      <option value="GEMINI_API_KEY">GEMINI_API_KEY</option>
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="text-xs" style={{ color: 'var(--lola-text-muted)' }}>Daglimiet (aanroepen)</span>
                    <input
                      type="number"
                      min={10}
                      max={10000}
                      value={newLimit}
                      onChange={(e) => setNewLimit(Number(e.target.value))}
                      className="w-full px-3 py-2 rounded-lg border text-sm font-mono-tabular"
                      style={{ backgroundColor: 'var(--lola-bg)', borderColor: 'var(--lola-border)', color: 'var(--lola-text)' }}
                    />
                  </label>
                </div>
                {addError && <p className="text-xs text-red-400">{addError}</p>}
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer"
                    style={{ backgroundColor: 'var(--lola-accent)', color: 'var(--lola-accent-contrast)' }}
                  >
                    Toevoegen aan pool
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowAddAi(false)}
                    className="px-4 py-2 rounded-lg text-xs border cursor-pointer"
                    style={{ borderColor: 'var(--lola-border)', color: 'var(--lola-text-muted)' }}
                  >
                    Annuleren
                  </button>
                </div>
              </form>
            )}

            <div
              className="rounded-2xl border divide-y"
              style={{ backgroundColor: 'var(--lola-surface)', borderColor: 'var(--lola-border)' }}
            >
              {providers.map((p) => {
                const pct = Math.min(100, Math.round((p.requests_today / Math.max(1, p.daily_limit)) * 100));
                return (
                  <div
                    key={p.id}
                    className="p-4 flex items-center justify-between gap-4 flex-wrap"
                    style={{ borderColor: 'var(--lola-border)' }}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-sm">{p.model}</span>
                        <span className="text-xs" style={{ color: 'var(--lola-text-muted)' }}>
                          · {p.provider} · {p.alias}
                        </span>
                      </div>
                      <div className="mt-1.5 flex items-center gap-3 text-xs font-mono-tabular" style={{ color: 'var(--lola-text-muted)' }}>
                        <span>
                          {p.requests_today} / {p.daily_limit} vandaag ({pct}%)
                        </span>
                        <span>·</span>
                        <span style={{ color: p.status === 'beschikbaar' ? '#22C55E' : '#F97316' }}>
                          {p.status}
                        </span>
                      </div>
                    </div>
                    <label className="inline-flex items-center gap-2 text-xs cursor-pointer shrink-0">
                      <input
                        type="checkbox"
                        checked={Boolean(p.enabled)}
                        onChange={(e) => onToggleProvider(p.id, e.target.checked)}
                        className="w-4 h-4 accent-[var(--lola-accent)]"
                      />
                      <span>{p.enabled ? 'Aan' : 'Uit'}</span>
                    </label>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* 4. MANAGERS */}
        {activeTab === 'managers' && (
          <div className="space-y-4">
            <div>
              <h2 className="font-display text-xl font-bold">Manager-stoelen & invallers</h2>
              <p className="text-sm mt-0.5" style={{ color: 'var(--lola-text-muted)' }}>
                Claude doet het plan en, omdat Antigravity nog niet gebouwd is, de controle. Hij staat standaard uit. Bij een uitval of limiet neemt de beste gratis AI dezelfde vraag over; het scherm noemt wie echt antwoordde.
              </p>
            </div>

            <div className="rounded-2xl p-5 border space-y-3" style={{ backgroundColor: 'var(--lola-surface)', borderColor: 'var(--lola-border)' }}>
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="font-display text-lg font-bold">Claude · plan en controle</div>
                  <p className="text-xs mt-1" style={{ color: 'var(--lola-text-muted)' }}>
                    Standaard uit. Alleen plan en controle; het schrijfwerk doet nooit Claude. 90 seconden per vraag.
                  </p>
                </div>
                <label className="flex items-center gap-2 text-sm whitespace-nowrap">
                  <input
                    type="checkbox"
                    checked={claudeInstelling.enabled}
                    onChange={(e) => zetClaude({ enabled: e.target.checked })}
                    className="w-4 h-4 accent-[var(--lola-accent)]"
                  />
                  Aan
                </label>
              </div>

              <div className="flex items-center gap-3 text-sm">
                <label htmlFor="claude-dagmaximum">Dagmaximum</label>
                <input
                  id="claude-dagmaximum"
                  type="number"
                  min={1}
                  max={10000}
                  value={Number.isFinite(dagMaximum) ? dagMaximum : ''}
                  onChange={(e) => setDagMaximum(Number(e.target.value))}
                  onBlur={() => {
                    if (Number.isFinite(dagMaximum) && dagMaximum >= 1) zetClaude({ dagMaximum });
                    else setDagMaximum(claudeInstelling.dagMaximum);
                  }}
                  className="w-24 rounded-lg border px-2 py-1"
                  style={{ backgroundColor: 'var(--lola-bg)', borderColor: 'var(--lola-border)', color: 'var(--lola-text)' }}
                />
                <span>aanroepen per dag</span>
              </div>

              <div className="text-xs" style={{ color: 'var(--lola-text-muted)' }}>
                Vandaag: {managers[0]?.verbruikToday ?? 0} van {claudeInstelling.dagMaximum} aanroepen
                {managers[0]?.cooldownTot ? ` · pauze tot ${managers[0].cooldownTot}` : ' · geen pauze'}
              </div>
              <p className="text-xs" style={{ color: 'var(--lola-text-muted)' }}>
                Limiet herkend? Pauze tot de genoemde tijd, anders 1 uur. De teller blijft staan na een herstart; twee tabbladen tellen samen.
              </p>
            </div>

            <div className="grid sm:grid-cols-2 gap-4">
              {managers.map((m) => (
                <div
                  key={m.seat}
                  className="rounded-2xl p-5 border space-y-3"
                  style={{
                    backgroundColor: 'var(--lola-surface)',
                    borderColor: m.isInvaller ? '#F97316' : 'var(--lola-border)',
                  }}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium" style={{ color: 'var(--lola-text-muted)' }}>
                      Stoel {m.seat} · {m.role}
                    </span>
                    <span
                      className="text-xs font-semibold"
                      style={{ color: m.isInvaller ? '#F97316' : '#22C55E' }}
                    >
                      {m.isInvaller ? 'Invaller actief' : 'Actief'}
                    </span>
                  </div>

                  <div>
                    <div className="font-display text-lg font-bold">{m.activeName}</div>
                    {m.isInvaller && (
                      <p className="text-xs mt-1" style={{ color: '#F97316' }}>
                        {m.invallerReason}
                      </p>
                    )}
                  </div>

                  <div className="text-xs font-mono-tabular" style={{ color: 'var(--lola-text-muted)' }}>
                    Vandaag: {m.verbruikToday ?? m.callsToday} van {m.dagMaximum ?? claudeInstelling.dagMaximum} aanroepen
                  </div>
                  {m.seat === 2 && (
                    <p className="text-xs" style={{ color: 'var(--lola-text-muted)' }}>
                      Antigravity is nog niet gebouwd; Claude doet de controle zolang hij aan staat.
                    </p>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 5. CITREP SUMMARY */}
        {activeTab === 'citrep' && (
          <div
            className="rounded-2xl p-5 border space-y-4"
            style={{ backgroundColor: 'var(--lola-surface)', borderColor: 'var(--lola-border)' }}
          >
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div>
                <h2 className="font-display text-xl font-bold">Citrep instellingen</h2>
                <p className="text-sm mt-0.5" style={{ color: 'var(--lola-text-muted)' }}>
                  Scores komen van rondes die je zelf start op het scorebord en van je duimen bij antwoorden.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onTabChange('agents')}
                className="px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer"
                style={{ backgroundColor: 'var(--lola-accent)', color: 'var(--lola-accent-contrast)' }}
              >
                Open volledig Citrep-scorebord
              </button>
            </div>

            <label className="flex items-center justify-between gap-4 text-sm cursor-pointer pt-3 border-t" style={{ borderColor: 'var(--lola-border)' }}>
              <span>
                Achtergrondrondjes
                <span className="block text-xs mt-0.5" style={{ color: 'var(--lola-text-muted)' }}>
                  Maximaal 3 rondes per dag tussen 07:00 en 23:00, niet binnen 5 minuten na je vraag en nooit bij de noodstop.
                </span>
              </span>
              <input
                type="checkbox"
                checked={settings.citrepBackground}
                onChange={(e) => void onUpdateSettings({ citrepBackground: e.target.checked })}
                className="w-4 h-4 accent-[var(--lola-accent)]"
              />
            </label>

            {citrep && (
              <div className="pt-3 border-t space-y-2 text-sm" style={{ borderColor: 'var(--lola-border)' }}>
                <div className="text-xs font-medium" style={{ color: 'var(--lola-text-muted)' }}>
                  Huidige top 3 invallers
                </div>
                {citrep.candidates.slice(0, 3).map((c, i) => (
                  <div key={c.model} className="flex items-center justify-between font-mono-tabular">
                    <span>
                      {i + 1}. {c.model}
                    </span>
                    <span style={{ color: 'var(--lola-accent)' }}>
                      {c.totalScore !== null ? `${c.totalScore.toFixed(2)} / 5` : 'N/B'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* 6. SKILLS & PLUGINS */}
        {activeTab === 'skills' && (
          <div
            className="rounded-2xl border divide-y"
            style={{ backgroundColor: 'var(--lola-surface)', borderColor: 'var(--lola-border)' }}
          >
            <p className="p-4 text-sm" style={{ color: 'var(--lola-text-muted)' }}>
              Deze skills zijn nog niet gebouwd. Denktank en concepten werken al via het gesprek zelf.
            </p>
            {settings.skills.map((skill) => (
              <label
                key={skill.id}
                className="p-4 flex items-center justify-between gap-4 cursor-pointer"
                style={{ borderColor: 'var(--lola-border)' }}
              >
                <div>
                  <div className="font-semibold text-sm">{skill.name}</div>
                  <div className="text-xs mt-0.5" style={{ color: 'var(--lola-text-muted)' }}>
                    {skill.description}
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={false}
                  disabled
                  className="w-4 h-4 accent-[var(--lola-accent)] shrink-0"
                />
              </label>
            ))}
          </div>
        )}

        {/* 7. GEHEUGEN */}
        {activeTab === 'geheugen' && (
          <div className="space-y-4">
            <div>
              <h2 className="font-display text-xl font-bold">Geheugen</h2>
              <p className="text-sm mt-0.5" style={{ color: 'var(--lola-text-muted)' }}>
                Opgeslagen in SQLite (lola.db) en gesynchroniseerd naar data/memory.md. Verwijder op elk moment.
              </p>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!memText.trim()) return;
                await onAddMemory(memCategory, memText.trim());
                setMemText('');
              }}
              className="rounded-2xl p-4 border flex flex-col sm:flex-row gap-2.5"
              style={{ backgroundColor: 'var(--lola-surface)', borderColor: 'var(--lola-border)' }}
            >
              <select
                value={memCategory}
                onChange={(e) => setMemCategory(e.target.value)}
                className="px-3 py-2 rounded-xl border text-sm"
                style={{ backgroundColor: 'var(--lola-bg)', borderColor: 'var(--lola-border)', color: 'var(--lola-text)' }}
              >
                <option value="Voorkeur">Voorkeur</option>
                <option value="Project">Project</option>
                <option value="Afspraak">Afspraak</option>
                <option value="Veiligheid">Veiligheid</option>
              </select>
              <input
                type="text"
                value={memText}
                onChange={(e) => setMemText(e.target.value)}
                placeholder="Wat mag Lola onthouden?"
                className="flex-1 px-3 py-2 rounded-xl border text-sm"
                style={{ backgroundColor: 'var(--lola-bg)', borderColor: 'var(--lola-border)', color: 'var(--lola-text)' }}
              />
              <button
                type="submit"
                className="px-4 py-2 rounded-xl text-sm font-semibold cursor-pointer whitespace-nowrap"
                style={{ backgroundColor: 'var(--lola-accent)', color: 'var(--lola-accent-contrast)' }}
              >
                Onthoud
              </button>
            </form>

            <div
              className="rounded-2xl border divide-y"
              style={{ backgroundColor: 'var(--lola-surface)', borderColor: 'var(--lola-border)' }}
            >
              {memories.length === 0 ? (
                <p className="p-4 text-sm" style={{ color: 'var(--lola-text-muted)' }}>
                  Geen geheugenitems opgeslagen.
                </p>
              ) : (
                memories.map((m) => (
                  <div
                    key={m.id}
                    className="p-4 flex items-start justify-between gap-3"
                    style={{ borderColor: 'var(--lola-border)' }}
                  >
                    <div>
                      <div className="text-xs font-medium" style={{ color: 'var(--lola-accent)' }}>
                        {m.category} · {m.created_at.slice(0, 10)}
                      </div>
                      <p className="text-sm mt-1">{m.content}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onDeleteMemory(m.id)}
                      aria-label="Verwijder geheugenitem"
                      className="p-2 rounded-lg hover:opacity-80 cursor-pointer shrink-0"
                      style={{ color: 'var(--lola-text-muted)' }}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* 8. GOEDKEURINGEN */}
        {activeTab === 'goedkeuringen' && (
          <div className="space-y-5">
            <div
              className="rounded-2xl p-5 border space-y-3"
              style={{ backgroundColor: 'var(--lola-surface)', borderColor: 'var(--lola-border)' }}
            >
              <h2 className="font-display text-lg font-bold">Goedkeuringsgeschiedenis</h2>
              {approvals.length === 0 ? (
                <p className="text-sm" style={{ color: 'var(--lola-text-muted)' }}>
                  Nog geen risicovolle acties aangevraagd. Probeer bijvoorbeeld: "Schrijf en verstuur een sollicitatiemail".
                </p>
              ) : (
                <div className="divide-y" style={{ borderColor: 'var(--lola-border)' }}>
                  {approvals.map((a) => (
                    <div key={a.id} className="py-3 flex items-center justify-between gap-3 text-sm">
                      <div>
                        <div className="font-semibold">{a.title}</div>
                        <div className="text-xs font-mono-tabular" style={{ color: 'var(--lola-text-muted)' }}>
                          {a.tool_name} · {a.created_at.slice(0, 16).replace('T', ' ')}
                        </div>
                      </div>
                      <span
                        className="text-xs font-semibold shrink-0"
                        style={{
                          color:
                            a.status === 'approved'
                              ? '#22C55E'
                              : a.status === 'rejected'
                                ? '#EF4444'
                                : '#F97316',
                        }}
                      >
                        {a.status === 'approved' ? 'Goedgekeurd' : a.status === 'rejected' ? 'Geweigerd' : 'Wacht'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div
              className="rounded-2xl p-5 border space-y-3"
              style={{ backgroundColor: 'var(--lola-surface)', borderColor: 'var(--lola-border)' }}
            >
              <h3 className="font-display text-base font-bold">Auditlog (zonder sleutels)</h3>
              <div className="space-y-2 max-h-64 overflow-y-auto text-xs font-mono-tabular">
                {auditLogs.map((log) => (
                  <div key={log.id} className="flex items-start justify-between gap-3 py-1.5 border-b last:border-b-0" style={{ borderColor: 'var(--lola-border)' }}>
                    <div>
                      <span style={{ color: 'var(--lola-accent)' }}>{log.action}</span> · {log.detail}
                    </div>
                    <span className="shrink-0" style={{ color: 'var(--lola-text-muted)' }}>
                      {log.outcome}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* 9. ALGEMEEN */}
        {activeTab === 'algemeen' && (
          <div
            className="rounded-2xl p-5 border space-y-5"
            style={{ backgroundColor: 'var(--lola-surface)', borderColor: 'var(--lola-border)' }}
          >
            <h2 className="font-display text-xl font-bold">Algemeen & veiligheid</h2>

            <label className="flex items-center justify-between gap-4 text-sm cursor-pointer">
              <div>
                <div>Automatisch opstarten met Windows</div>
                <div className="text-xs" style={{ color: 'var(--lola-text-muted)' }}>
                  {autostart.supported
                    ? 'Lola start mee op als jij je aanmeldt.'
                    : 'Dit werkt alleen op Windows.'}
                </div>
              </div>
              <input
                type="checkbox"
                checked={autostart.enabled}
                disabled={!autostart.supported}
                onChange={(e) => onToggleAutostart(e.target.checked)}
                className="w-4 h-4 accent-[var(--lola-accent)]"
              />
            </label>

            <GsmView />

            <div className="pt-4 border-t flex items-center justify-between gap-4 flex-wrap" style={{ borderColor: 'var(--lola-border)' }}>
              <div>
                <div className="font-semibold text-sm text-red-400">Noodstop (data/KILL_SWITCH)</div>
                <div className="text-xs" style={{ color: 'var(--lola-text-muted)' }}>
                  Blokkeert direct alle AI-aanroepen, spraak en tools en toont het rode noodstopscherm.
                </div>
              </div>
              <button
                type="button"
                onClick={onTriggerNoodstop}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold cursor-pointer"
                style={{ backgroundColor: '#DC2626', color: '#FFFFFF' }}
              >
                <ShieldAlert className="w-4 h-4" />
                <span>Activeer NOODSTOP</span>
              </button>
            </div>

            <div className="pt-4 border-t text-xs space-y-1" style={{ borderColor: 'var(--lola-border)', color: 'var(--lola-text-muted)' }}>
              <div className="font-semibold" style={{ color: 'var(--lola-text)' }}>Over Hey Lola</div>
              <p>Taal: Nederlands ({settings.language}) · Opslag: SQLite WAL (data/lola.db)</p>
              <p>Regels: geen betaalde sleutels in de UI, geen opgeslagen audio, altijd goedkeuring vóór verzenden of verwijderen.</p>
            </div>
          </div>
        )}

        {/* 10. AGENTS (Citrep Scoreboard + Deep Dive + Jury Control + Sitrep) */}
        {activeTab === 'agents' && (
          <AgentsCitrepView
            citrep={citrep}
            onRunRound={onRunCitrepRound}
            runningRound={runningCitrepRound}
            error={citrepError}
          />
        )}

        {/* 11. TAKEN & PROGRAMMA'S */}
        {activeTab === 'taken' && (
          <div className="space-y-5">
            <div
              className="rounded-2xl p-5 border space-y-3"
              style={{ backgroundColor: 'var(--lola-surface)', borderColor: 'var(--lola-border)' }}
            >
              <div>
                <h2 className="font-display text-xl font-bold">Werkmap</h2>
                <p className="text-sm mt-0.5" style={{ color: 'var(--lola-text-muted)' }}>
                  Standaard geen. Zonder werkmap deelt Lola niets uit en zegt ze dat. Alleen bestanden in het echte pad van deze map worden geopend.
                </p>
              </div>
              <div className="flex flex-col sm:flex-row gap-2.5">
                <input
                  type="text"
                  value={werkmapTekst}
                  onChange={(e) => setWerkmapTekst(e.target.value)}
                  placeholder="Pad naar je projectmap"
                  aria-label="Werkmap"
                  className="flex-1 px-3 py-2 rounded-xl border text-sm"
                  style={{ backgroundColor: 'var(--lola-bg)', borderColor: 'var(--lola-border)', color: 'var(--lola-text)' }}
                />
                <button
                  type="button"
                  onClick={() => void onUpdateSettings({ werkmap: werkmapTekst.trim() || null })}
                  className="px-4 py-2 rounded-xl text-sm font-semibold cursor-pointer whitespace-nowrap"
                  style={{ backgroundColor: 'var(--lola-accent)', color: 'var(--lola-accent-contrast)' }}
                >
                  Opslaan
                </button>
                {settings.werkmap && (
                  <button
                    type="button"
                    onClick={() => void onUpdateSettings({ werkmap: null })}
                    className="px-4 py-2 rounded-xl text-sm border cursor-pointer whitespace-nowrap"
                    style={{ borderColor: 'var(--lola-border)', color: 'var(--lola-text-muted)' }}
                  >
                    Geen werkmap
                  </button>
                )}
              </div>
            </div>

            <div
              className="rounded-2xl p-5 border space-y-3"
              style={{ backgroundColor: 'var(--lola-surface)', borderColor: 'var(--lola-border)' }}
            >
              <div>
                <h2 className="font-display text-lg font-bold">Programma&apos;s</h2>
                <p className="text-xs mt-0.5" style={{ color: 'var(--lola-text-muted)' }}>
                  Standaard uit. Zet minimaal twee gevonden programma&apos;s aan: één werkt, één kijkt na.
                </p>
              </div>
              <div className="divide-y" style={{ borderColor: 'var(--lola-border)' }}>
                {settings.programmas.map((p) => (
                  <label
                    key={p.id}
                    className="py-3 flex items-center justify-between gap-4 flex-wrap cursor-pointer"
                    style={{ borderColor: 'var(--lola-border)' }}
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-sm">{p.naam}</div>
                      <div className="text-xs" style={{ color: 'var(--lola-text-muted)' }}>
                        {p.commando} {p.model ? `-m ${p.model}` : ''} ·{' '}
                        <span style={{ color: p.gevonden ? '#22C55E' : '#F97316' }}>
                          {p.gevonden ? 'Gevonden' : 'Niet gevonden'}
                        </span>
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={p.aan}
                      onChange={(e) => void zetProgramma(p.id, { aan: e.target.checked })}
                      className="w-4 h-4 accent-[var(--lola-accent)]"
                    />
                  </label>
                ))}
              </div>
            </div>

            <div
              className="rounded-2xl p-5 border space-y-3"
              style={{ backgroundColor: 'var(--lola-surface)', borderColor: 'var(--lola-border)' }}
            >
              <div>
                <h2 className="font-display text-lg font-bold">Taken</h2>
                <p className="text-xs mt-0.5" style={{ color: 'var(--lola-text-muted)' }}>
                  Zeg bijvoorbeeld: &quot;laat iemand de tests nakijken&quot;.
                </p>
              </div>
              {taken.length === 0 ? (
                <p className="text-sm" style={{ color: 'var(--lola-text-muted)' }}>
                  Nog geen taken.
                </p>
              ) : (
                <div className="divide-y" style={{ borderColor: 'var(--lola-border)' }}>
                  {taken.map((t) => (
                    <div key={t.id} className="py-3 flex items-start justify-between gap-3 text-sm" style={{ borderColor: 'var(--lola-border)' }}>
                      <div className="min-w-0">
                        <div className="font-medium break-words">{t.opdracht}</div>
                        <div className="text-xs mt-1 font-mono-tabular" style={{ color: 'var(--lola-text-muted)' }}>
                          {t.stand} · {t.uitvoerder ?? 'niemand'}
                          {t.nakijker ? ` → ${t.nakijker}` : ''} · {t.pogingen} poging{t.pogingen === 1 ? '' : 'en'}
                        </div>
                        {t.bewijs && (
                          <div className="text-xs mt-1" style={{ color: '#22C55E' }}>
                            {t.bewijs}
                          </div>
                        )}
                      </div>
                      {(t.stand === 'klaargezet' || t.stand === 'wacht-op-ja' || t.stand === 'bezig') && (
                        <button
                          type="button"
                          onClick={() => void onStopTaak(t.id)}
                          className="px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer shrink-0"
                          style={{ borderColor: '#EF4444', color: '#EF4444' }}
                        >
                          Stop
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
