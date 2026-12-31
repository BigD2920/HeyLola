import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Mic,
  Square,
  Settings,
  Search,
  GitBranch,
  ShieldAlert,
  Send,
  ThumbsUp,
  ThumbsDown,
  RotateCcw,
  ChevronDown,
  ChevronUp,
  Home,
  MessageSquare,
  Volume2,
  ListChecks,
  AppWindow,
  ArrowLeft,
  Dog,
} from 'lucide-react';
import type {
  AppInvoer,
  AppWeergave,
  ApprovalRecord,
  AuditEntry,
  ChatMessage,
  CitrepResponse,
  LolaSettings,
  ManagerSeatStatus,
  MascotState,
  MemoryItem,
  MeekijkenGegevens,
  ProviderUsage,
  RouteType,
  SessionSummary,
  Taak,
  TaskRecord,
  WorkflowStep,
} from './types';
import { kiesStem, nederlandseStemmen, voorlezen, type BrowserStem } from './stemmen';
import { beslisHerkenning, beslisMicrofoonFout, beslisSpraakToestemming, moetZwijgen } from './spraak';
import { applyThemeToDocument } from './themes/themes';
import { KeeshondMascot, VoiceWaveBars, getMascotLabel } from './components/KeeshondMascot';
import { NoodstopScreen } from './components/NoodstopScreen';
import { ApprovalCard } from './components/ApprovalCard';
import { WorkflowActivity } from './components/WorkflowActivity';
import { NuBezig } from './components/NuBezig';
import { TakenLijst } from './components/TakenLijst';
import { maakMeekijkenLijst, type MeekijkenLijst } from './meekijken';
import { type SettingsTab } from './components/SettingsView';
const SettingsView = lazy(() => import('./components/SettingsView').then((m) => ({ default: m.SettingsView })));
const AgentsCitrepView = lazy(() => import('./components/AgentsCitrepView').then((m) => ({ default: m.AgentsCitrepView })));
import { SessionsView } from './components/SessionsView';
import { AppsView } from './components/AppsView';
import { openKleineLola } from './kleineLola';

type MainView = 'home' | 'sessies' | 'workflow' | 'apps' | 'instellingen';

interface SpeechRecognitionInstance {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<{
    isFinal: boolean;
    0: { transcript: string };
  }>;
}

const DEFAULT_LOCAL_SETTINGS: LolaSettings = {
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
  skills: [],
  werkmap: null,
  programmas: [],
};

export default function App() {
  const [view, setView] = useState<MainView>('home');
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('thema');

  const [killSwitch, setKillSwitch] = useState(false);
  const [killSwitchBusy, setKillSwitchBusy] = useState(false);
  const [settings, setSettings] = useState<LolaSettings>(DEFAULT_LOCAL_SETTINGS);
  const [previewThemeId, setPreviewThemeId] = useState<string | null>(null);

  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string>('sessie-welkom');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [expandedMsgIds, setExpandedMsgIds] = useState<Record<number, boolean>>({});

  const [tasks, setTasks] = useState<TaskRecord[]>([]);
  const [activityViewMode, setActivityViewMode] = useState<'lijst' | 'stroom'>('lijst');
  const [kleineFout, setKleineFout] = useState<string | null>(null);
  const [activeTaskId, setActiveTaskId] = useState<number | null>(null);
  const [selectedStep, setSelectedStep] = useState<WorkflowStep | null>(null);

  const [managers, setManagers] = useState<ManagerSeatStatus[]>([]);
  const [providers, setProviders] = useState<ProviderUsage[]>([]);
  const [citrep, setCitrep] = useState<CitrepResponse | null>(null);
  const [runningCitrepRound, setRunningCitrepRound] = useState(false);
  const [aiConfigured, setAiConfigured] = useState(true);
  const [autostart, setAutostart] = useState({ supported: false, enabled: false });
  const [citrepError, setCitrepError] = useState<string | null>(null);
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [approvals, setApprovals] = useState<ApprovalRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditEntry[]>([]);
  const [lolaTaken, setLolaTaken] = useState<Taak[]>([]);
  const [apps, setApps] = useState<AppWeergave[]>([]);
  const [meekijken, setMeekijken] = useState<MeekijkenGegevens>({ taken: [], limieten: [] });
  const meekijkenData: MeekijkenLijst = useMemo(
    () => maakMeekijkenLijst(meekijken.taken, meekijken.limieten),
    [meekijken]
  );

  const [input, setInput] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [chatError, setChatError] = useState<{ message: string; retryPrompt: string } | null>(null);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const [isListening, setIsListening] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [showMascotStatusBar, setShowMascotStatusBar] = useState(false);
  const [approvalBusy, setApprovalBusy] = useState(false);

  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const silenceTimerRef = useRef<number | null>(null);
  const transcriptBufferRef = useRef<string>('');
  const abortCtrlRef = useRef<AbortController | null>(null);
  const isSpeakingRef = useRef(false);
  isSpeakingRef.current = isSpeaking;
  const [browserStemmen, setBrowserStemmen] = useState<BrowserStem[]>([]);

  // De browser laadt stemmen soms pas later: luister naar voiceschanged.
  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const laden = () => {
      const lijst = window.speechSynthesis.getVoices().map((v) => ({
        name: v.name,
        lang: v.lang,
        localService: v.localService,
        voiceURI: v.voiceURI,
      }));
      setBrowserStemmen(lijst);
    };
    laden();
    window.speechSynthesis.addEventListener('voiceschanged', laden);
    return () => window.speechSynthesis.removeEventListener('voiceschanged', laden);
  }, []);

  const nederlandseLijst = useMemo(() => nederlandseStemmen(browserStemmen), [browserStemmen]);
  const stemKeuze = useMemo(
    () => kiesStem(browserStemmen, settings.voiceId),
    [browserStemmen, settings.voiceId]
  );

  // Apply theme (live hover preview takes precedence without saving)
  useEffect(() => {
    applyThemeToDocument(previewThemeId || settings.theme, settings.reducedMotion);
  }, [previewThemeId, settings.theme, settings.reducedMotion]);

  // ── Data fetching ──
  const refreshAll = useCallback(async (sessionIdOverride?: string) => {
    try {
      const [statusRes, sessRes, actRes, apprRes, provRes, citrepRes, memRes, takenRes, meekijkenRes, appsRes] = await Promise.all([
        fetch('/api/status'),
        fetch('/api/sessions'),
        fetch('/api/activity'),
        fetch('/api/approvals'),
        fetch('/api/providers'),
        fetch('/api/citrep'),
        fetch('/api/memory'),
        fetch('/api/taken'),
        fetch('/api/meekijken'),
        fetch('/api/apps'),
      ]);

      if (statusRes.ok) {
        const st = await statusRes.json();
        setKillSwitch(Boolean(st.killSwitch));
        if (st.settings) setSettings(st.settings);
        if (st.managers) setManagers(st.managers);
        setAiConfigured(Boolean(st.aiConfigured));
        if (st.autostart) setAutostart(st.autostart);
        const sid = sessionIdOverride || st.activeSessionId;
        if (sid) {
          setActiveSessionId(sid);
          const msgRes = await fetch(`/api/sessions/${encodeURIComponent(sid)}/messages`);
          if (msgRes.ok) {
            const md = await msgRes.json();
            setMessages(md.messages || []);
          }
        }
      }
      if (sessRes.ok) {
        const sd = await sessRes.json();
        setSessions(sd.sessions || []);
      }
      if (actRes.ok) {
        const ad = await actRes.json();
        setTasks(ad.tasks || []);
      }
      if (apprRes.ok) {
        const ap = await apprRes.json();
        setApprovals(ap.approvals || []);
        setAuditLogs(ap.audit || []);
      }
      if (provRes.ok) {
        const pd = await provRes.json();
        setProviders(pd.providers || []);
        if (pd.managers) setManagers(pd.managers);
      }
      if (citrepRes.ok) {
        setCitrep(await citrepRes.json());
      }
      if (memRes.ok) {
        const mm = await memRes.json();
        setMemories(mm.memory || []);
      }
      if (takenRes.ok) {
        const td = await takenRes.json();
        setLolaTaken(td.taken || []);
      }
      if (meekijkenRes.ok) {
        setMeekijken(await meekijkenRes.json());
      }
      if (appsRes.ok) {
        const ad = await appsRes.json();
        setApps(ad.apps || []);
      }
    } catch {
      // Keep UI resilient
    }
  }, []);

  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

  // Op het scherm Workflow en Apps twintig seconden frisse gegevens, zodat de lijst meelop.
  useEffect(() => {
    if (view !== 'workflow' && view !== 'apps') return;
    const timer = window.setInterval(() => {
      void refreshAll();
    }, 20_000);
    return () => window.clearInterval(timer);
  }, [view, refreshAll]);

  // Houd 'Nu bezig' op Home actueel (taken en goedkeuringen, de chat blijft ongemoeid).
  useEffect(() => {
    if (view !== 'home') return;
    const timer = window.setInterval(async () => {
      try {
        const [res, appr] = await Promise.all([fetch('/api/taken'), fetch('/api/approvals')]);
        if (res.ok) setLolaTaken((await res.json()).taken || []);
        if (appr.ok) setApprovals((await appr.json()).approvals || []);
      } catch {
        // laat de lijst staan
      }
    }, 20_000);
    return () => window.clearInterval(timer);
  }, [view]);

  // Scroll chat smoothly to latest message (een vers gesprek blijft bovenaan beginnen)
  useEffect(() => {
    if (view === 'home' && messages.length > 1) {
      chatEndRef.current?.scrollIntoView({ behavior: settings.reducedMotion ? 'auto' : 'smooth' });
    }
  }, [messages.length, approvals.length, view, settings.reducedMotion]);

  // ── Dutch Speech Synthesis (TTS) ──
  const stopSpeaking = useCallback(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setIsSpeaking(false);
  }, []);

  const speakText = useCallback(
    (text: string, stemIdOverride?: string | null) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
      const voor = voorlezen(text);
      if (!voor.tekst) return;
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(voor.tekst);
      utter.lang = settings.language || 'nl-BE';
      utter.rate = settings.voiceSpeed || 1.0;

      const voices = window.speechSynthesis.getVoices();
      const browserLijst: BrowserStem[] = voices.map((v) => ({
        name: v.name,
        lang: v.lang,
        localService: v.localService,
        voiceURI: v.voiceURI,
      }));
      const keuze = kiesStem(browserLijst, stemIdOverride !== undefined ? stemIdOverride : settings.voiceId);
      const gekozen = keuze.stem
        ? voices.find((v) => v.voiceURI === keuze.stem?.id || v.name === keuze.stem?.id)
        : undefined;
      const dutchVoice =
        gekozen ||
        voices.find((v) => v.lang.toLowerCase().startsWith('nl-be')) ||
        voices.find((v) => v.lang.toLowerCase().startsWith('nl'));
      if (dutchVoice) utter.voice = dutchVoice;

      utter.onstart = () => setIsSpeaking(true);
      utter.onend = () => setIsSpeaking(false);
      utter.onerror = () => setIsSpeaking(false);
      window.speechSynthesis.speak(utter);
    },
    [settings.language, settings.voiceSpeed, settings.voiceId]
  );

  // ── Send Prompt to Server ──
  const sendMessage = useCallback(
    async (promptText: string, forceMode?: RouteType) => {
      const trimmed = promptText.trim();
      if (!trimmed || isSending || killSwitch) return;

      stopSpeaking();
      setChatError(null);
      setInput('');
      setIsSending(true);

      // Optimistic user bubble
      const tempId = -Date.now();
      const optimisticUser: ChatMessage = {
        id: tempId,
        session_id: activeSessionId,
        role: 'user',
        content: trimmed,
        short_content: trimmed,
        route_type: null,
        source_model: null,
        tokens_in: 0,
        tokens_out: 0,
        latency_ms: 0,
        thumb: 0,
        created_at: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, optimisticUser]);

      const controller = new AbortController();
      abortCtrlRef.current = controller;

      try {
        const res = await fetch('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sessionId: activeSessionId,
            prompt: trimmed,
            forceMode,
          }),
          signal: controller.signal,
        });

        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Lola kon je vraag nu niet beantwoorden.');
        }

        setMessages((prev) => [
          ...prev.filter((m) => m.id !== tempId),
          data.userMessage,
          data.assistantMessage,
        ]);

        if (data.task) {
          setTasks((prev) => [data.task, ...prev.filter((t) => t.id !== data.task.id)].slice(0, 5));
          setActiveTaskId(data.task.id);
          // Auto-open Stroom view when big work runs
          if (data.task.route_type === 'big_work') {
            setActivityViewMode('stroom');
          }
        }

        if (settings.ttsEnabled && data.assistantMessage?.short_content) {
          speakText(data.assistantMessage.short_content);
        }

        // Refresh approvals, managers & providers quietly
        const [apprRes, provRes, sessRes, takenRes, meekijkenRes] = await Promise.all([
          fetch('/api/approvals'),
          fetch('/api/providers'),
          fetch('/api/sessions'),
          fetch('/api/taken'),
          fetch('/api/meekijken'),
        ]);
        if (apprRes.ok) {
          const ap = await apprRes.json();
          setApprovals(ap.approvals || []);
          setAuditLogs(ap.audit || []);
        }
        if (provRes.ok) {
          const pd = await provRes.json();
          setProviders(pd.providers || []);
          if (pd.managers) setManagers(pd.managers);
        }
        if (sessRes.ok) {
          const sd = await sessRes.json();
          setSessions(sd.sessions || []);
        }
        if (takenRes.ok) {
          const td = await takenRes.json();
          setLolaTaken(td.taken || []);
        }
        if (meekijkenRes.ok) {
          setMeekijken(await meekijkenRes.json());
        }
      } catch (err) {
        if ((err as Error).name === 'AbortError') {
          setMessages((prev) => prev.filter((m) => m.id !== tempId));
        } else {
          setMessages((prev) => prev.filter((m) => m.id !== tempId));
          setChatError({
            message: err instanceof Error ? err.message : 'Verbinding met Lola onderbroken.',
            retryPrompt: trimmed,
          });
        }
      } finally {
        setIsSending(false);
        abortCtrlRef.current = null;
      }
    },
    [activeSessionId, isSending, killSwitch, settings.ttsEnabled, speakText, stopSpeaking]
  );

  // ── Voice Listening Loop (Web Speech API, hands-free silence auto-send) ──
  const stopListening = useCallback(() => {
    if (silenceTimerRef.current) {
      window.clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }
    setIsListening(false);
  }, []);

  const voiceApprovalRef = useRef<(tekst: string) => boolean>(() => false);

  const startListening = useCallback(() => {
    if (killSwitch) return;
    // Interrupting Lola speaking stops audio immediately
    stopSpeaking();
    setVoiceNotice(null);

    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => SpeechRecognitionInstance }).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => SpeechRecognitionInstance }).webkitSpeechRecognition;

    if (!SpeechRec) {
      setVoiceNotice('Spraakherkenning wordt in deze browser niet ondersteund; typ je vraag hieronder.');
      return;
    }

    try {
      const rec = new SpeechRec();
      rec.lang = settings.language || 'nl-BE';
      rec.continuous = true;
      rec.interimResults = true;
      transcriptBufferRef.current = '';

      rec.onresult = (event) => {
        let combined = '';
        for (let i = 0; i < event.results.length; i += 1) {
          combined += event.results[i][0].transcript;
        }
        transcriptBufferRef.current = combined.trim();
        setInput(transcriptBufferRef.current);

        // Reset silence auto-send timer (default 1.2s)
        if (silenceTimerRef.current) window.clearTimeout(silenceTimerRef.current);
        silenceTimerRef.current = window.setTimeout(() => {
          const finalText = transcriptBufferRef.current.trim();
          stopListening();
          if (finalText && !voiceApprovalRef.current(finalText)) {
            sendMessage(finalText);
          }
        }, settings.pauseMs || 1200);
      };

      rec.onerror = (ev) => {
        const melding = beslisMicrofoonFout(ev.error);
        if (melding) setVoiceNotice(melding);
        stopListening();
      };

      rec.onend = () => {
        setIsListening(false);
      };

      recognitionRef.current = rec;
      setIsListening(true);
      rec.start();
    } catch {
      setVoiceNotice('Microfoon kon niet starten.');
      setIsListening(false);
    }
  }, [killSwitch, sendMessage, settings.language, settings.pauseMs, stopListening, stopSpeaking]);

  const toggleMic = useCallback(() => {
    if (isListening) {
      const pending = transcriptBufferRef.current.trim();
      stopListening();
      if (pending && !voiceApprovalRef.current(pending)) sendMessage(pending);
    } else {
      startListening();
    }
  }, [isListening, sendMessage, startListening, stopListening]);

  const handleStopAll = useCallback(() => {
    stopSpeaking();
    stopListening();
    if (abortCtrlRef.current) {
      abortCtrlRef.current.abort();
      abortCtrlRef.current = null;
    }
    setSelectedStep(null);
  }, [stopListening, stopSpeaking]);

  // ── Waakwoord "Hey Lola": luistert zolang de schakelaar aan staat, ook om Lola te onderbreken ──
  const wakeActive = settings.wakeWordEnabled && !killSwitch && !isListening && !isSending;
  const wakeHandlerRef = useRef<(rest: string) => void>(() => {});
  wakeHandlerRef.current = (rest) => {
    if (!rest) {
      startListening();
      return;
    }
    if (!voiceApprovalRef.current(rest)) sendMessage(rest);
  };

  useEffect(() => {
    if (!wakeActive) return;
    const w = window as unknown as Record<string, (new () => SpeechRecognitionInstance) | undefined>;
    const SpeechRec = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!SpeechRec) {
      setVoiceNotice('Het waakwoord werkt niet in deze browser. Gebruik Chrome of Edge.');
      return;
    }

    let stopped = false;
    let heard: { rest: string } | null = null;
    let timer = 0;
    const rec = new SpeechRec();
    rec.lang = settings.language || 'nl-BE';
    rec.continuous = true;
    rec.interimResults = false;
    rec.onresult = (event) => {
      if (heard) return;
      const transcript = event.results[event.results.length - 1][0].transcript;
      const beslissing = beslisHerkenning(transcript, isSpeakingRef.current);
      if (beslissing.actie === 'negeer') return;
      if (beslissing.actie === 'zwijg') {
        if (moetZwijgen(isSpeakingRef.current, transcript)) stopSpeaking();
        // Alleen het waakwoord gaat verder; "stop" of gewone spraak laat Lola enkel zwijgen.
        if (!beslissing.waakwoord) return;
      } else if (!beslissing.waakwoord) {
        return;
      }
      heard = { rest: beslissing.tekst };
      rec.stop();
    };
    rec.onerror = (ev) => {
      if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed' || ev.error === 'audio-capture') {
        stopped = true;
        setVoiceNotice('Het waakwoord kan de microfoon niet gebruiken. Geef toestemming in je browser.');
      }
    };
    // De browser stopt zelf na een tijdje stilte: dan gewoon opnieuw beginnen.
    rec.onend = () => {
      if (stopped) return;
      if (heard) {
        stopped = true;
        wakeHandlerRef.current(heard.rest);
        return;
      }
      timer = window.setTimeout(begin, 400);
    };
    const begin = () => {
      try {
        rec.start();
      } catch {
        timer = window.setTimeout(begin, 1000);
      }
    };
    begin();

    return () => {
      stopped = true;
      window.clearTimeout(timer);
      rec.stop();
    };
  }, [wakeActive, settings.language]);

  // ── Keyboard Shortcuts: Esc=stop, Ctrl+K=sessions, Ctrl+,=settings, Space=talk ──
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleStopAll();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setView('sessies');
        setTimeout(() => searchInputRef.current?.focus(), 60);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === ',') {
        e.preventDefault();
        setView('instellingen');
        return;
      }
      if (e.code === 'Space' && view === 'home' && !killSwitch) {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT' && tag !== 'BUTTON') {
          e.preventDefault();
          toggleMic();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleStopAll, killSwitch, toggleMic, view]);

  // ── Mutations ──
  const pendingApprovals = useMemo(
    () => approvals.filter((a) => a.status === 'pending'),
    [approvals]
  );

  const mascotState: MascotState = useMemo(() => {
    if (killSwitch) return 'noodstop';
    if (isListening) return 'listening';
    if (isSending) return 'thinking';
    if (isSpeaking) return 'speaking';
    if (pendingApprovals.length > 0) return 'waiting';
    return 'idle';
  }, [killSwitch, isListening, isSending, isSpeaking, pendingApprovals.length]);

  const handleUpdateSettings = async (partial: Partial<LolaSettings>) => {
    setSettings((prev) => ({ ...prev, ...partial }));
    const res = await fetch('/api/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(partial),
    });
    if (res.ok) {
      const data = await res.json();
      setSettings(data.settings);
    }
  };

  const handleDecideApproval = async (id: number, decision: 'approved' | 'rejected') => {
    setApprovalBusy(true);
    try {
      const res = await fetch(`/api/approvals/${id}/decide`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision }),
      });
        if (res.ok) {
          const data = await res.json();
          if (data.bericht) setVoiceNotice(data.bericht);
          setApprovals(data.approvals || []);
        if (data.tasks) setTasks(data.tasks);
        const apprRes = await fetch('/api/approvals');
        if (apprRes.ok) {
          const ap = await apprRes.json();
          setAuditLogs(ap.audit || []);
        }
      }
    } finally {
      setApprovalBusy(false);
    }
  };

  const announcedApprovalsRef = useRef<Set<number>>(new Set());
  const approvalPromptAtRef = useRef<Record<number, number>>({});

  useEffect(() => {
    if (killSwitch || pendingApprovals.length === 0) return;
    const nieuw = pendingApprovals.find((a) => !announcedApprovalsRef.current.has(a.id));
    if (!nieuw) return;
    announcedApprovalsRef.current.add(nieuw.id);
    approvalPromptAtRef.current[nieuw.id] = Date.now();
    if (settings.ttsEnabled) {
      speakText(`Toestemming nodig: ${nieuw.title}. Zeg ja of nee, of klik op het scherm.`);
    }
  }, [killSwitch, pendingApprovals, settings.ttsEnabled, speakText]);

  voiceApprovalRef.current = (tekst: string): boolean => {
    if (killSwitch || approvalBusy || pendingApprovals.length !== 1) return false;
    const appr = pendingApprovals[0];
    const gevraagdOpMs =
      approvalPromptAtRef.current[appr.id] ?? (Number.isFinite(Date.parse(appr.created_at)) ? Date.parse(appr.created_at) : null);
    const besluit = beslisSpraakToestemming(tekst, {
      lolaPraat: isSpeakingRef.current,
      gevraagdOpMs,
    });
    if (!besluit) return false;
    setInput('');
    setVoiceNotice(besluit === 'approved' ? `Via spraak goedgekeurd: ${appr.title}` : `Via spraak afgewezen: ${appr.title}`);
    void handleDecideApproval(appr.id, besluit);
    return true;
  };

  const handleThumb = async (messageId: number, thumb: 1 | -1) => {
    setMessages((prev) => prev.map((m) => (m.id === messageId ? { ...m, thumb } : m)));
    await fetch('/api/citrep/thumb', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messageId, thumb }),
    });
    const citRes = await fetch('/api/citrep');
    if (citRes.ok) setCitrep(await citRes.json());
  };

  const handleToggleKillSwitch = async (active: boolean) => {
    setKillSwitchBusy(true);
    try {
      if (active) handleStopAll();
      const res = await fetch('/api/kill-switch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ active }),
      });
      if (res.ok) {
        const data = await res.json();
        setKillSwitch(Boolean(data.killSwitch));
      }
    } finally {
      setKillSwitchBusy(false);
    }
  };

  const handleSelectSession = async (id: string) => {
    setActiveSessionId(id);
    setView('home');
    const res = await fetch(`/api/sessions/${encodeURIComponent(id)}/messages`);
    if (res.ok) {
      const data = await res.json();
      setMessages(data.messages || []);
    }
  };

  const handleCreateSession = async (title: string, project: string) => {
    const res = await fetch('/api/sessions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, project }),
    });
    if (res.ok) {
      const data = await res.json();
      setSessions((prev) => [data.session, ...prev]);
      setActiveSessionId(data.session.id);
      setMessages([]);
      setView('home');
    }
  };

  const handleDeleteSession = async (id: string) => {
    await fetch(`/api/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' });
    const remaining = sessions.filter((s) => s.id !== id);
    setSessions(remaining);
    if (activeSessionId === id && remaining[0]) {
      handleSelectSession(remaining[0].id);
    }
  };

  const haalAppsOp = async () => {
    try {
      const res = await fetch('/api/apps');
      if (res.ok) {
        const data = await res.json();
        setApps(data.apps || []);
      }
    } catch {
      // laat de lijst staan
    }
  };

  const handleStartApp = async (id: string): Promise<string> => {
    const res = await fetch(`/api/apps/${encodeURIComponent(id)}/start`, { method: 'POST' });
    let data: { bericht?: string; error?: string } = {};
    try {
      data = await res.json();
    } catch {
      data = {};
    }
    await haalAppsOp();
    return data.bericht || data.error || 'Starten mislukt.';
  };

  const handleAddApp = async (invoer: AppInvoer): Promise<string> => {
    const res = await fetch('/api/apps', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(invoer),
    });
    let data: { bericht?: string; error?: string } = {};
    try {
      data = await res.json();
    } catch {
      data = {};
    }
    await haalAppsOp();
    return data.bericht || data.error || 'Toevoegen mislukt.';
  };

  const handleEditApp = async (id: string, invoer: AppInvoer): Promise<string> => {
    const res = await fetch(`/api/apps/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(invoer),
    });
    let data: { bericht?: string; error?: string } = {};
    try {
      data = await res.json();
    } catch {
      data = {};
    }
    await haalAppsOp();
    return data.bericht || data.error || 'Wijzigen mislukt.';
  };

  const handleStopTaak = async (id: string) => {
    const res = await fetch(`/api/taken/${encodeURIComponent(id)}/stop`, { method: 'POST' });
    if (res.ok) {
      const td = await (await fetch('/api/taken')).json();
      setLolaTaken(td.taken || []);
      const md = await (await fetch('/api/meekijken')).json();
      setMeekijken(md);
    }
  };

  const handleToggleProvider = async (id: number, enabled: boolean) => {
    const res = await fetch(`/api/providers/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled }),
    });
    if (res.ok) {
      const data = await res.json();
      setProviders(data.providers || []);
    }
  };

  const handleAddProvider = async (payload: {
    provider: string;
    model: string;
    family: string;
    alias: string;
    env_key: string;
    daily_limit: number;
  }) => {
    const res = await fetch('/api/providers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Toevoegen mislukt.');
    setProviders(data.providers || []);
  };

  const handleToggleAutostart = async (enabled: boolean) => {
    const res = await fetch('/api/autostart', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled }),
    });
    if (res.ok) setAutostart((await res.json()).autostart);
  };

  const handleRunCitrepRound = async () => {
    setRunningCitrepRound(true);
    try {
      const res = await fetch('/api/citrep/run-round', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'De ronde is mislukt.');
      if (data.citrep) setCitrep(data.citrep);
      setCitrepError(null);
    } catch (err) {
      setCitrepError(err instanceof Error ? err.message : 'De ronde is mislukt.');
    } finally {
      setRunningCitrepRound(false);
    }
  };

  const handleAddMemory = async (category: string, content: string) => {
    const res = await fetch('/api/memory', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ category, content }),
    });
    if (res.ok) {
      const data = await res.json();
      setMemories(data.memory || []);
    }
  };

  const handleDeleteMemory = async (id: number) => {
    const res = await fetch(`/api/memory/${id}`, { method: 'DELETE' });
    if (res.ok) {
      const data = await res.json();
      setMemories(data.memory || []);
    }
  };

  const anyInvallerActive = managers.some((m) => m.isInvaller);

  // Grote Lola bij een vers gesprek of tijdens het luisteren; anders een smalle strook zodat de chat ruimte houdt.
  const grootBeeld =
    (messages.length <= 1 || isListening) && !chatError && pendingApprovals.length === 0 && !showMascotStatusBar;

  const navItems = [
    { id: 'home' as const, label: 'Home', titel: 'Home', Icoon: Home },
    { id: 'sessies' as const, label: 'Sessies', titel: 'Sessies', Icoon: MessageSquare },
    { id: 'workflow' as const, label: 'Workflow', titel: 'Workflow: wie doet wat', Icoon: ListChecks },
    { id: 'apps' as const, label: 'Apps', titel: 'Apps', Icoon: AppWindow },
    { id: 'instellingen' as const, label: 'Instellingen', titel: 'Instellingen', Icoon: Settings },
  ];

  return (
    <div className="h-full flex flex-col overflow-hidden" style={{ color: 'var(--lola-text)' }}>
      {/* FULL-SCREEN RED NOODSTOP OVERLAY */}
      {killSwitch && (
        <NoodstopScreen
          busy={killSwitchBusy}
          onReenable={() => handleToggleKillSwitch(false)}
        />
      )}

      {/* TOP BAR: "Hey Lola" left · Project selector center · 3 small functional icons right */}
      <header
        className="h-16 px-3 sm:px-6 border-b flex items-center justify-between gap-2 sm:gap-4 shrink-0"
        style={{
          backgroundColor: 'var(--lola-surface)',
          borderColor: 'var(--lola-border)',
        }}
      >
        <button
          type="button"
          onClick={() => setView('home')}
          aria-label="Hey Lola"
          className="inline-flex items-center gap-2 sm:gap-2.5 font-display text-base sm:text-lg font-bold tracking-tight whitespace-nowrap shrink-0 cursor-pointer"
          style={{ color: 'var(--lola-text)' }}
        >
          <img src="/icoon-192.png" alt="" className="w-8 h-8 sm:w-9 sm:h-9 rounded-full" />
          <span className="hidden min-[360px]:inline">Hey Lola</span>
        </button>

        <div className="flex items-center justify-center min-w-0">
          <select
            aria-label="Actief project"
            value={settings.activeProject}
            onChange={(e) => handleUpdateSettings({ activeProject: e.target.value })}
            className="text-sm font-medium px-3 py-1.5 rounded-lg border cursor-pointer truncate w-full max-w-[130px] sm:max-w-[180px]"
            style={{
              backgroundColor: 'var(--lola-bg)',
              borderColor: 'var(--lola-border)',
              color: 'var(--lola-text)',
            }}
          >
            {settings.projects.map((proj) => (
              <option key={proj} value={proj}>
                {proj}
              </option>
            ))}
          </select>
        </div>

        {/* 3 small functional icons right */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={async () => {
              setKleineFout(null);
              const uit = await openKleineLola();
              if (!uit.ok) setKleineFout(uit.fout);
            }}
            aria-label="Kleine Lola op het bureaublad"
            title="Kleine Lola: klein venster dat boven andere vensters blijft"
            className="p-2 rounded-lg transition-colors hover:opacity-80 cursor-pointer"
            style={{ color: 'var(--lola-text-muted)' }}
          >
            <Dog className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => {
              setView('sessies');
              setTimeout(() => searchInputRef.current?.focus(), 60);
            }}
            aria-label="Zoek sessies (Ctrl+K)"
            title="Zoek sessies (Ctrl+K)"
            className="p-2 rounded-lg transition-colors hover:opacity-80 cursor-pointer"
            style={{ color: 'var(--lola-text-muted)' }}
          >
            <Search className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => {
              setView('home');
              setActivityViewMode((m) => (m === 'lijst' ? 'stroom' : 'lijst'));
            }}
            aria-label="Wissel Stroom weergave"
            title="Stroom werkweergave"
            className="relative p-2 rounded-lg transition-colors hover:opacity-80 cursor-pointer"
            style={{
              color: activityViewMode === 'stroom' ? 'var(--lola-accent)' : 'var(--lola-text-muted)',
            }}
          >
            <GitBranch className="w-4 h-4" />
            {pendingApprovals.length > 0 && (
              <span
                className="absolute top-1 right-1 w-2 h-2 rounded-full"
                style={{ backgroundColor: '#F97316' }}
              />
            )}
          </button>

          <button
            type="button"
            onClick={() => handleToggleKillSwitch(true)}
            aria-label="Noodstop activeren"
            title="Noodstop (KILL_SWITCH)"
            className="p-2 rounded-lg transition-colors hover:opacity-90 cursor-pointer"
            style={{ color: '#EF4444' }}
          >
            <ShieldAlert className="w-4 h-4" />
          </button>
        </div>
      </header>

      {kleineFout && (
        <div
          role="alert"
          className="px-4 py-2 text-xs flex items-center justify-between gap-3 shrink-0"
          style={{ backgroundColor: 'var(--lola-surface)', color: 'var(--lola-text-muted)' }}
        >
          <span>{kleineFout}</span>
          <button type="button" onClick={() => setKleineFout(null)} className="underline cursor-pointer">
            Sluiten
          </button>
        </div>
      )}
      <div className="flex-1 min-h-0 flex">
      {/* ZIJBALK (breed scherm) */}
      <nav
        aria-label="Hoofdnavigatie"
        className="hidden md:flex w-56 shrink-0 flex-col gap-1.5 py-6 pr-3 border-r"
        style={{ backgroundColor: 'var(--lola-surface)', borderColor: 'var(--lola-border)' }}
      >
        {navItems.map(({ id, label, titel, Icoon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setView(id)}
            title={titel}
            aria-current={view === id ? 'page' : undefined}
            className={`lola-nav ${view === id ? 'lola-nav-actief' : ''}`}
          >
            <Icoon className="w-5 h-5 shrink-0" />
            <span>{label}</span>
          </button>
        ))}
      </nav>

      {/* MAIN CONTENT VIEWPORT */}
      <main className="relative flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
        {view === 'home' && (
          <div className="flex-1 min-h-0 flex flex-col">
            <NuBezig compact={!grootBeeld} verwerkt={isSending} goedkeuringen={pendingApprovals} taken={lolaTaken} />

            {/* LOLA: houding, toestand, golfvorm en microfoon */}
            <section
              aria-label="Lola"
              className={
                grootBeeld
                  ? 'shrink-0 flex flex-col items-center text-center px-4 pt-3 pb-1 gap-1.5'
                  : 'shrink-0 flex items-center gap-3 px-4 sm:px-6 py-2.5 border-b xl:pr-80'
              }
              style={{ borderColor: 'var(--lola-border)' }}
            >
              {settings.showMascot && (
                <KeeshondMascot
                  state={mascotState}
                  size={grootBeeld ? 'clamp(88px, 15vh, 240px)' : 64}
                  onClick={() => setShowMascotStatusBar((v) => !v)}
                />
              )}
              <div className={grootBeeld ? '' : 'min-w-0'}>
                <h1
                  className={`font-display font-bold tracking-tight ${grootBeeld ? 'text-3xl [@media(min-height:960px)]:text-5xl' : 'text-base truncate'}`}
                >
                  {getMascotLabel(mascotState)}
                </h1>
                <p
                  className={grootBeeld ? 'text-xs sm:text-sm' : 'text-xs truncate'}
                  style={{ color: 'var(--lola-text-muted)' }}
                >
                  {isListening
                    ? 'Zeg het maar.'
                    : anyInvallerActive
                      ? 'Invaller actief op manager-stoel · klik op de keeshond voor details'
                      : 'Klik op de microfoon of druk Spatie om handsfree te spreken'}
                </p>
              </div>
              {/* Groot beeld: de microfoon staat midden op de golf, zodat alles zonder scrollen past. */}
              <div className={grootBeeld ? 'relative w-full max-w-2xl shrink-0 flex justify-center' : 'contents'}>
              <VoiceWaveBars
                active={isListening || isSpeaking}
                className={grootBeeld ? 'absolute inset-0 w-full h-full' : 'hidden sm:block flex-1 min-w-0 h-10'}
              />

              {/* Big Round Mic Button (>= 56px, flat icon, Spacebar shortcut) */}
              <button
                type="button"
                onClick={toggleMic}
                disabled={isSending}
                aria-label={isListening ? 'Stop met luisteren en verstuur' : 'Praten (Spatiebalk)'}
                title={isListening ? 'Klik om te versturen' : 'Praten (Spatiebalk)'}
                className={`lola-micro rounded-full flex items-center justify-center shrink-0 transition-transform active:scale-95 cursor-pointer disabled:opacity-50 ${
                  grootBeeld ? 'relative w-16 h-16 my-1' : 'w-14 h-14 ml-auto mr-1.5'
                } ${isListening ? 'lola-micro-luistert' : ''}`}
              >
                <Mic className="w-7 h-7" />
              </button>
              </div>

              {isSpeaking && (
                <button
                  type="button"
                  onClick={stopSpeaking}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs border cursor-pointer shrink-0"
                  style={{ borderColor: 'var(--lola-border)', color: 'var(--lola-text)' }}
                >
                  <Volume2 className="w-3.5 h-3.5" />
                  <span>Stil</span>
                </button>
              )}
            </section>

            {/* Collapsible Mascot Status Bar (opened by clicking the Keeshond) */}
            {showMascotStatusBar && (
              <div
                className="px-4 sm:px-6 py-2.5 border-b text-xs flex flex-wrap items-center justify-between gap-3 shrink-0"
                style={{
                  backgroundColor: 'var(--lola-surface)',
                  borderColor: 'var(--lola-border)',
                  color: 'var(--lola-text-muted)',
                }}
              >
                <div className="flex items-center gap-4 flex-wrap">
                  {managers.map((m) => (
                    <span key={m.seat}>
                      Stoel {m.seat}:{' '}
                      <strong style={{ color: m.isInvaller ? '#F97316' : 'var(--lola-text)' }}>
                        {m.activeName}
                        {m.isInvaller ? ' (invaller actief)' : ''}
                      </strong>
                    </span>
                  ))}
                  {citrep?.candidates[0] && (
                    <span>
                      Citrep #1:{' '}
                      <strong style={{ color: 'var(--lola-accent)' }}>
                        {citrep.candidates[0].model} ({citrep.candidates[0].totalScore?.toFixed(2) ?? 'N/B'})
                      </strong>
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSettingsTab('agents');
                    setView('instellingen');
                  }}
                  className="underline cursor-pointer"
                  style={{ color: 'var(--lola-accent)' }}
                >
                  Open Agents & Citrep
                </button>
              </div>
            )}

            {/* CHAT STREAM */}
            <div className={`flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 ${grootBeeld ? 'py-2' : 'py-5 xl:pr-80'}`}>
              <div className={`max-w-3xl mx-auto ${grootBeeld ? 'space-y-2' : 'space-y-4'}`} aria-live="polite">
                {messages.map((msg) => {
                  const isUser = msg.role === 'user';
                  const hasMore = !isUser && msg.content.length > msg.short_content.length + 10;
                  const isExpanded = Boolean(expandedMsgIds[msg.id]);
                  const shownText = isUser || isExpanded ? msg.content : msg.short_content;

                  return (
                    <article
                      key={msg.id}
                      className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                    >
                      <div
                        className="max-w-[88%] sm:max-w-[80%] px-4 py-3 text-[15px] leading-relaxed whitespace-pre-wrap border"
                        style={{
                          borderRadius: 'var(--lola-radius)',
                          backgroundColor: isUser ? 'var(--lola-accent)' : 'var(--lola-surface)',
                          color: isUser ? 'var(--lola-accent-contrast)' : 'var(--lola-text)',
                          borderColor: isUser ? 'transparent' : 'var(--lola-border)',
                        }}
                      >
                        {shownText}

                        {hasMore && (
                          <div className="mt-2.5">
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedMsgIds((prev) => ({ ...prev, [msg.id]: !prev[msg.id] }))
                              }
                              className="inline-flex items-center gap-1 text-xs font-semibold cursor-pointer hover:opacity-80"
                              style={{ color: 'var(--lola-accent)' }}
                            >
                              {isExpanded ? (
                                <>
                                  <ChevronUp className="w-3.5 h-3.5" />
                                  <span>Minder</span>
                                </>
                              ) : (
                                <>
                                  <ChevronDown className="w-3.5 h-3.5" />
                                  <span>Meer</span>
                                </>
                              )}
                            </button>
                          </div>
                        )}
                      </div>

                      {/* Quiet unboxed metadata + Citrep thumb feedback */}
                      {!isUser && msg.source_model && (
                        <div
                          className="mt-1.5 px-1 flex items-center gap-2 text-xs font-mono-tabular"
                          style={{ color: 'var(--lola-text-muted)' }}
                        >
                          <span>{msg.source_model}</span>
                          {msg.route_type && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>
                                {msg.route_type === 'denktank'
                                  ? 'Denktank'
                                  : msg.route_type === 'big_work'
                                    ? 'Groot werk'
                                    : 'Direct'}
                              </span>
                            </>
                          )}
                          {msg.latency_ms > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{(msg.latency_ms / 1000).toFixed(1)} s</span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <button
                            type="button"
                            onClick={() => handleThumb(msg.id, 1)}
                            aria-label="Goed antwoord (Citrep duim omhoog)"
                            className="p-0.5 hover:opacity-100 cursor-pointer"
                            style={{
                              color: msg.thumb === 1 ? '#22C55E' : 'var(--lola-text-muted)',
                            }}
                          >
                            <ThumbsUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleThumb(msg.id, -1)}
                            aria-label="Minder goed antwoord (Citrep duim omlaag)"
                            className="p-0.5 hover:opacity-100 cursor-pointer"
                            style={{
                              color: msg.thumb === -1 ? '#EF4444' : 'var(--lola-text-muted)',
                            }}
                          >
                            <ThumbsDown className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </article>
                  );
                })}

                {/* Quick starter examples on a fresh conversation */}
                {messages.length <= 1 && !isSending && (
                  <div className="grid sm:grid-cols-3 gap-2.5">
                    <button
                      type="button"
                      onClick={() => sendMessage('Geef 3 korte tips om vandaag gefocust te werken.', 'simple')}
                      className="p-3.5 text-left rounded-xl border text-xs transition-colors hover:opacity-90 cursor-pointer"
                      style={{
                        backgroundColor: 'var(--lola-surface)',
                        borderColor: 'var(--lola-border)',
                      }}
                    >
                      <div className="font-semibold text-sm" style={{ color: 'var(--lola-accent)' }}>
                        Snelle vraag
                      </div>
                      <p className="mt-1" style={{ color: 'var(--lola-text-muted)' }}>
                        Direct kort antwoord via één gratis AI
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        sendMessage(
                          'Vergelijk elektrische fiets vs. vouwfiets voor woon-werkverkeer in België.',
                          'denktank'
                        )
                      }
                      className="p-3.5 text-left rounded-xl border text-xs transition-colors hover:opacity-90 cursor-pointer"
                      style={{
                        backgroundColor: 'var(--lola-surface)',
                        borderColor: 'var(--lola-border)',
                      }}
                    >
                      <div className="font-semibold text-sm" style={{ color: 'var(--lola-accent)' }}>
                        Denktank
                      </div>
                      <p className="mt-1" style={{ color: 'var(--lola-text-muted)' }}>
                        3 invalshoeken parallel + Nederlandse samenvatter
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        sendMessage(
                          'Schrijf en verstuur een korte sollicitatiemail voor een functie als projectcoördinator.',
                          'big_work'
                        )
                      }
                      className="p-3.5 text-left rounded-xl border text-xs transition-colors hover:opacity-90 cursor-pointer"
                      style={{
                        backgroundColor: 'var(--lola-surface)',
                        borderColor: 'var(--lola-border)',
                      }}
                    >
                      <div className="font-semibold text-sm" style={{ color: '#F97316' }}>
                        Groot werk + Goedkeuring
                      </div>
                      <p className="mt-1" style={{ color: 'var(--lola-text-muted)' }}>
                        Plan, uitwerking en controle; jij keurt het concept
                      </p>
                    </button>
                  </div>
                )}

                {/* Pending Approval Cards (orange border, Goed / Nee) */}
                {pendingApprovals.map((appr) => (
                  <ApprovalCard
                    key={appr.id}
                    approval={appr}
                    busy={approvalBusy}
                    onDecide={handleDecideApproval}
                  />
                ))}

                {/* Clean 1-sentence Error Card with Retry */}
                {!aiConfigured && (
                  <div
                    className={`rounded-2xl border ${grootBeeld ? 'px-3 py-2 text-xs' : 'p-4 text-sm space-y-2'}`}
                    style={{ backgroundColor: 'var(--lola-surface)', borderColor: '#F97316' }}
                  >
                    <p className="font-semibold">Nog één stap: koppel een gratis AI</p>
                    <p style={{ color: 'var(--lola-text-muted)' }}>
                      Maak een gratis sleutel bij{' '}
                      <a className="underline" href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">Google AI Studio</a>,{' '}
                      <a className="underline" href="https://console.groq.com/keys" target="_blank" rel="noreferrer">Groq</a> of{' '}
                      <a className="underline" href="https://openrouter.ai/settings/keys" target="_blank" rel="noreferrer">OpenRouter</a>.
                      Plak ze in het bestand .env in de map van Hey Lola en start opnieuw. Met twee verschillende werkt ook het scorebord.
                    </p>
                  </div>
                )}

                {chatError && (
                  <div
                    role="alert"
                    className="rounded-xl p-4 border flex items-center justify-between gap-3 flex-wrap text-sm"
                    style={{
                      backgroundColor: 'var(--lola-surface)',
                      borderColor: '#EF4444',
                    }}
                  >
                    <span className="text-red-300">{chatError.message}</span>
                    <button
                      type="button"
                      onClick={() => sendMessage(chatError.retryPrompt)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
                      style={{ backgroundColor: '#EF4444', color: '#FFFFFF' }}
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Opnieuw</span>
                    </button>
                  </div>
                )}

                {voiceNotice && (
                  <p className="text-xs text-center" style={{ color: 'var(--lola-text-muted)' }}>
                    {voiceNotice}
                  </p>
                )}

                <div ref={chatEndRef} />
              </div>
            </div>

            {/* ACTIVITY BAR (Lijst / Stroom + Detail Panel) */}
            <WorkflowActivity
              tasks={tasks}
              viewMode={activityViewMode}
              onViewModeChange={setActivityViewMode}
              workflowView={settings.workflowView}
              reducedMotion={settings.reducedMotion}
              activeTaskId={activeTaskId}
              onSelectTask={setActiveTaskId}
              selectedStep={selectedStep}
              onSelectStep={setSelectedStep}
              pendingApprovals={approvals}
              onDecideApproval={handleDecideApproval}
              onRetryLast={chatError ? () => sendMessage(chatError.retryPrompt) : undefined}
              isBusy={isSending}
            />

            {/* COMPOSER: Text input + Big round Mic button + Stop button */}
            <div
              className="px-4 sm:px-6 py-3 border-t shrink-0"
              style={{
                backgroundColor: 'var(--lola-surface)',
                borderColor: 'var(--lola-border)',
              }}
            >
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  sendMessage(input);
                }}
                className="max-w-3xl mx-auto flex items-center gap-3"
              >
                <div className="relative flex-1 min-w-0">
                  <input
                    type="text"
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    disabled={isSending}
                    placeholder={isListening ? 'Lola luistert… spreek rustig door' : 'Typ een vraag…'}
                    aria-label="Typ een bericht aan Lola"
                    className="w-full pl-4 pr-11 py-3.5 rounded-2xl border text-[15px]"
                    style={{
                      backgroundColor: 'var(--lola-bg)',
                      borderColor: isListening ? 'var(--lola-accent)' : 'var(--lola-border)',
                      color: 'var(--lola-text)',
                    }}
                  />
                  {input.trim() && !isSending && (
                    <button
                      type="submit"
                      aria-label="Verstuur bericht"
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-2 rounded-xl cursor-pointer"
                      style={{ color: 'var(--lola-accent)' }}
                    >
                      <Send className="w-4 h-4" />
                    </button>
                  )}
                </div>

                {/* Stop Button (Esc) */}
                <button
                  type="button"
                  onClick={handleStopAll}
                  aria-label="Stop (Esc)"
                  title="Stop (Esc)"
                  className="w-12 h-12 rounded-2xl border flex items-center justify-center shrink-0 transition-colors hover:opacity-90 cursor-pointer"
                  style={{
                    backgroundColor: 'var(--lola-bg)',
                    borderColor: isSending || isListening || isSpeaking ? '#EF4444' : 'var(--lola-border)',
                    color: isSending || isListening || isSpeaking ? '#EF4444' : 'var(--lola-text-muted)',
                  }}
                >
                  <Square className="w-4 h-4 fill-current" />
                </button>
              </form>
            </div>
          </div>
        )}

        {view === 'workflow' && (
          <div className="flex-1 min-h-0 overflow-y-auto">
            <TakenLijst data={meekijkenData} onStopTaak={handleStopTaak} />
          </div>
        )}

        {view === 'apps' && (
          <div className="flex-1 min-h-0 overflow-y-auto">
            <AppsView
              apps={apps}
              onStart={handleStartApp}
              onAdd={handleAddApp}
              onEdit={handleEditApp}
              onRefresh={haalAppsOp}
            />
          </div>
        )}

        {view === 'sessies' && (
          <div className="flex-1 overflow-y-auto">
            <SessionsView
              sessions={sessions}
              activeSessionId={activeSessionId}
              activeProject={settings.activeProject}
              onSelectSession={handleSelectSession}
              onCreateSession={handleCreateSession}
              onDeleteSession={handleDeleteSession}
              searchInputRef={searchInputRef}
            />
          </div>
        )}

        {view === 'instellingen' && settingsTab === 'agents' && (
          <div className="flex-1 overflow-y-auto">
            <Suspense fallback={<div className="p-6 text-sm" style={{ color: 'var(--lola-text-muted)' }}>Even geduld...</div>}>
              <div className="max-w-5xl mx-auto w-full px-4 py-6 space-y-4">
                <button
                  type="button"
                  onClick={() => setSettingsTab('thema')}
                  className="inline-flex items-center gap-2 text-sm font-medium cursor-pointer hover:opacity-80"
                  style={{ color: 'var(--lola-accent)' }}
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Terug naar instellingen</span>
                </button>
                <AgentsCitrepView
                  citrep={citrep}
                  onRunRound={handleRunCitrepRound}
                  runningRound={runningCitrepRound}
                  error={citrepError}
                />
              </div>
            </Suspense>
          </div>
        )}

        {view === 'instellingen' && settingsTab !== 'agents' && (
          <div className="flex-1 overflow-y-auto">
            <Suspense fallback={<div className="p-6 text-sm" style={{ color: 'var(--lola-text-muted)' }}>Even geduld...</div>}>
              <SettingsView
                activeTab={settingsTab}
                onTabChange={setSettingsTab}
                settings={settings}
                onUpdateSettings={handleUpdateSettings}
                onPreviewTheme={setPreviewThemeId}
                providers={providers}
                onToggleProvider={handleToggleProvider}
                onAddProvider={handleAddProvider}
                managers={managers}
                citrep={citrep}
                onRunCitrepRound={handleRunCitrepRound}
                runningCitrepRound={runningCitrepRound}
                citrepError={citrepError}
                autostart={autostart}
                onToggleAutostart={handleToggleAutostart}
                memories={memories}
                onAddMemory={handleAddMemory}
                onDeleteMemory={handleDeleteMemory}
                approvals={approvals}
                auditLogs={auditLogs}
                onTriggerNoodstop={() => handleToggleKillSwitch(true)}
                onTestSpeak={() => speakText('Ja, ik luister.')}
                stemmen={nederlandseLijst}
                gekozenStemId={stemKeuze.stem?.id ?? null}
                stemMelding={browserStemmen.length > 0 ? stemKeuze.melding : null}
                onKiesStem={(id) => handleUpdateSettings({ voiceId: id })}
                onLuisterStem={(id) => speakText('Hallo, ik ben Lola. Zo klinkt deze stem.', id)}
                taken={lolaTaken}
                onStopTaak={handleStopTaak}
              />
            </Suspense>
          </div>
        )}
      </main>

      </div>

      {/* ONDERBALK (smal scherm) */}
      <nav
        aria-label="Hoofdnavigatie"
        className="md:hidden h-14 px-2 border-t flex items-center justify-around shrink-0"
        style={{ backgroundColor: 'var(--lola-surface)', borderColor: 'var(--lola-border)' }}
      >
        {navItems.map(({ id, label, titel, Icoon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setView(id)}
            aria-label={titel}
            aria-current={view === id ? 'page' : undefined}
            className="inline-flex flex-col items-center gap-0.5 py-1 text-[11px] font-medium cursor-pointer whitespace-nowrap"
            style={{ color: view === id ? 'var(--lola-accent)' : 'var(--lola-text-muted)' }}
          >
            <Icoon className="w-5 h-5" />
            <span>{label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}
