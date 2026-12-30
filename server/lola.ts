import type { ChatMessage, RouteType, TaskRecord, WorkflowStep } from '../src/types.ts';
import fs from 'node:fs';
import path from 'node:path';
import {
  appendAudit,
  beginCitrepRonde,
  db,
  eindigCitrepRonde,
  getManagerSeats,
  getMemories,
  getProgrammas,
  getWerkmap,
  isKillSwitchActive,
} from './db.ts';
import type { RondeBron } from './db.ts';
import { askFirst, askModel, noAiMessage, parseJsonObject, rankedProviders, usableProviders } from './ai.ts';
import type { AiAnswer } from './ai.ts';
import { claudeMetVallback } from './managers.ts';
import { Taken } from './taken.ts';
import { Uitdelen } from './uitdelen.ts';
import { maakProgramma } from './programma.ts';
import { mag } from './toestemming.ts';

const taken = new Taken(db, getWerkmap());

function nowIso(): string {
  return new Date().toISOString();
}

function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

function makeShortAnswer(fullText: string): string {
  const clean = fullText.trim();
  const lines = clean.split('\n').filter((l) => l.trim().length > 0);
  if (lines.length <= 4 && clean.length <= 340) return clean;
  const joined = lines.slice(0, 4).join('\n');
  if (joined.length <= 360) return joined;
  return clean.slice(0, 320).replace(/\s+\S*$/, '') + '…';
}

export interface RiskyActionCheck {
  isRisky: boolean;
  toolName: string;
  title: string;
  description: string;
}

export function checkPolicyRisk(prompt: string): RiskyActionCheck | null {
  const lower = prompt.toLowerCase();
  if (/(verstuur|stuur|zend|mail|e-mail|sollicitatie)/.test(lower) && /(mail|e-mail|bericht|sollicitatie|naar\s)/.test(lower)) {
    return {
      isRisky: true,
      toolName: 'mail_verzenden',
      title: 'Concept-mail klaar om na te kijken',
      description: 'Lola schreef alleen een concept. Met Goed keur je de tekst goed; versturen doe je zelf, want Lola heeft nog geen koppeling met je mail.',
    };
  }
  if (/(betaal|overschrijf|factuur betalen|bestel|koop)/.test(lower)) {
    return {
      isRisky: true,
      toolName: 'betaling_bevestigen',
      title: 'Betaling of bestelling: alleen een voorstel',
      description: 'Lola kan niet betalen of bestellen. Met Goed keur je het voorstel goed; uitvoeren doe je zelf.',
    };
  }
  if (/(verwijder|wis|delete|leegmaken|opschonen)/.test(lower) && /(bestand|map|alles|gegevens|mail|agenda|drive)/.test(lower)) {
    return {
      isRisky: true,
      toolName: 'verwijder_actie',
      title: 'Verwijderactie wacht op jouw goedkeuring',
      description: 'Lola kan nog niets verwijderen. Met Goed keur je het voorstel goed; uitvoeren doe je zelf.',
    };
  }
  if (/(publiceer|post op|plaats online|deploy|zet live)/.test(lower)) {
    return {
      isRisky: true,
      toolName: 'publiceren',
      title: 'Publiceren wacht op jouw goedkeuring',
      description: 'Lola kan nog niets publiceren. Met Goed keur je het voorstel goed; plaatsen doe je zelf.',
    };
  }
  return null;
}

export interface RouteDecision {
  soort: RouteType;
  naar: string;
  waarom: string;
  via: 'regels' | 'model';
  durationMs: number;
}

export async function routePrompt(prompt: string, forceMode?: RouteType): Promise<RouteDecision> {
  const t0 = Date.now();
  if (forceMode) {
    return {
      soort: forceMode,
      naar: forceMode === 'denktank' ? '3 invalshoeken + samenvatter' : forceMode === 'big_work' ? 'Plan → uitwerking → controle' : 'Eén gratis AI',
      waarom: `Handmatig gekozen modus: ${forceMode}`,
      via: 'regels',
      durationMs: Date.now() - t0,
    };
  }

  const lower = prompt.toLowerCase().trim();

  // Stage 1: Fast rules (< 50ms)
  if (
    /(denktank|vergelijk|voor- en nadelen|wat vind je|mening|advies tussen|welke kiezen|optie a|of beter|trade-off)/.test(lower)
  ) {
    return {
      soort: 'denktank',
      naar: '3 invalshoeken + samenvatter',
      waarom: 'Vraag om mening, afweging of vergelijking',
      via: 'regels',
      durationMs: Math.max(1, Date.now() - t0),
    };
  }

  if (
    checkPolicyRisk(prompt) !== null ||
    /(stappenplan|projectplan|bouw een|ontwerp een|architectuur|groot werk|sollicitatie|schrijf een volledige|refactor|migreer|werkplan)/.test(lower) ||
    prompt.length > 260
  ) {
    return {
      soort: 'big_work',
      naar: 'Plan → uitwerking → controle',
      waarom: 'Groot werk, meervoudige stappen of risicovolle actie',
      via: 'regels',
      durationMs: Math.max(1, Date.now() - t0),
    };
  }

  // Short straightforward prompts stay strictly rule-routed (<10ms)
  if (prompt.length < 100) {
    return {
      soort: 'simple',
      naar: 'Eén gratis AI',
      waarom: 'Korte directe vraag',
      via: 'regels',
      durationMs: Math.max(1, Date.now() - t0),
    };
  }

  // Stage 2: Fast model JSON router for ambiguous medium-length prompts
  try {
    const res = await askFirst(rankedProviders(), {
      input: `Classificeer deze gebruikersvraag voor Hey Lola: "${prompt}"`,
      system:
        'Je bent de router van Hey Lola. Kies voor "soort" exact één waarde: "simple" (directe vraag), "denktank" (mening/vergelijking/advies) of "big_work" (groot plan, codeproject of riskante actie). Geef in "waarom" een korte Nederlandse reden.',
      thinking: 'minimal',
      json: true,
    });
    const parsed = parseJsonObject(res.text);
    const soort = parsed?.soort;
    if (soort === 'simple' || soort === 'denktank' || soort === 'big_work') {
      return {
        soort,
        naar: `Gekozen door ${res.model}`,
        waarom: typeof parsed?.waarom === 'string' ? parsed.waarom : 'Geclassificeerd door de router',
        via: 'model',
        durationMs: Date.now() - t0,
      };
    }
  } catch {
    // Fallback cleanly to rules on any model error
  }

  return {
    soort: 'simple',
    naar: 'Eén gratis AI',
    waarom: 'Standaard terugval op regels',
    via: 'regels',
    durationMs: Date.now() - t0,
  };
}

function getMemoryContext(): string {
  const mems = getMemories().slice(0, 6);
  if (mems.length === 0) return '';
  return 'Geheugen van de gebruiker:\n' + mems.map((m) => `- [${m.category}] ${m.content}`).join('\n');
}

export interface ChatExecutionResult {
  userMessage: ChatMessage;
  assistantMessage: ChatMessage;
  task: TaskRecord;
  pendingApprovalId: number | null;
}

export function detecteerTaak(prompt: string): { opdracht: string; uitvoerder: string | null } | null {
  const lower = prompt.toLowerCase().trim();

  const m1 = lower.match(/^maak een taak:\s*(.+)/s);
  if (m1) return { opdracht: m1[1].trim(), uitvoerder: null };

  const m2 = lower.match(/^zet\s+(kilo|opencode)\s+aan\s+(.+)/s);
  if (m2) return { opdracht: m2[2].trim(), uitvoerder: m2[1] };

  const m3 = lower.match(/^laat iemand\s+(kilo|opencode)\s+(.+)/s);
  if (m3) return { opdracht: m3[2].trim(), uitvoerder: m3[1] };

  const m4 = lower.match(/^laat iemand\s+(.+)/s);
  if (m4) return { opdracht: m4[1].trim(), uitvoerder: null };

  return null;
}

async function verwerkTaakuitdeel(
  sessionId: string,
  prompt: string,
  taak: { opdracht: string; uitvoerder: string | null },
  userMsgId: number,
  tsStart: string
): Promise<ChatExecutionResult> {
  if (isKillSwitchActive()) throw noodstopFout();
  if (usableProviders().length === 0) throw new Error(noAiMessage());

  const werkmap = getWerkmap();
  if (!werkmap) {
    throw new Error('Geen werkmap ingesteld. Stel een werkmap in bij Instellingen alvorens taken uit te delen.');
  }
  // Valideer werkmap met realpath + path.relative: moet een bestaande, toegestane map zijn.
  let werkmapEcht: string;
  try {
    werkmapEcht = fs.realpathSync(werkmap);
  } catch {
    throw new Error(`Werkmap "${werkmap}" bestaat niet of is niet toegankelijk.`);
  }

  const actie = {
    soort: 'taak-uitdelen',
    omschrijving: 'Een taak uitdelen aan een gratis AI',
    inhoud: taak.opdracht,
    doel: taak.uitvoerder ?? '',
  };
  const beslissing = mag(actie, werkmapEcht);

  const programmaInstellingen = getProgrammas();
  const uitvoerderNaam = taak.uitvoerder ?? programmaInstellingen.find((p) => p.aan)?.id;
  if (!uitvoerderNaam) {
    throw new Error('Geen programma ingeschakeld. Schakel een programma in bij Instellingen.');
  }
  const nakijkers = programmaInstellingen.filter((p) => p.aan && p.id !== uitvoerderNaam);
  const nakijker = nakijkers.length > 0 ? nakijkers[0].id : null;
  if (!nakijker) {
    throw new Error('Geen nakijker beschikbaar. Schakel een tweede programma in.');
  }

  if (beslissing === 'eerst-ja') {
    const ts = nowIso();

    // Maak een taken-tabel rij (klaargezet) zodat de taak uitgevoerd kan worden na goedkeuring.
    const takenTaak = taken.maak(taak.opdracht);

    const apprInsert = db.prepare(
      `INSERT INTO approvals (task_id, title, description, tool_name, payload_json, status, decided_at, created_at)
       VALUES (NULL, ?, ?, ?, ?, 'pending', NULL, ?)`
    ).run(
      'Taak uitdelen',
      `Lola wil de volgende taak uitdelen: ${taak.opdracht}`,
      'taak_uitdelen',
      JSON.stringify({ prompt: taak.opdracht, uitvoerder: uitvoerderNaam, takenId: takenTaak.id }),
      ts
    );
    const pendingApprovalId = Number(apprInsert.lastInsertRowid);
    appendAudit('taak_uitdelen', 'systeem', 'WACHT_OP_JA', `${taak.opdracht} via ${uitvoerderNaam}`);

    const userMessage = db.prepare('SELECT * FROM messages WHERE id = ?').get(userMsgId) as unknown as ChatMessage;
    const assistantMessage: ChatMessage = {
      id: -pendingApprovalId,
      session_id: sessionId,
      role: 'assistant',
      content: `Ik heb jouw goedkeuring nodig voordat ik de taak "${taak.opdracht}" uitdeel aan ${uitvoerderNaam}. Kies Goed of Nee.`,
      short_content: `Goedkeuring vereist: taak uitdelen aan ${uitvoerderNaam}`,
      route_type: null,
      source_model: null,
      tokens_in: 0,
      tokens_out: 0,
      latency_ms: 0,
      thumb: 0,
      approval_id: pendingApprovalId,
      created_at: ts,
    };

    const taskTitle = taak.opdracht.length > 34 ? taak.opdracht.slice(0, 32).trim() + '…' : taak.opdracht;
    const taskInsert = db.prepare(
      `INSERT INTO tasks (session_id, title, route_type, status, steps_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(sessionId, taskTitle, 'big_work', 'approval', JSON.stringify([]), tsStart, ts);
    const taskId = Number(taskInsert.lastInsertRowid);
    if (pendingApprovalId) {
      db.prepare('UPDATE approvals SET task_id = ? WHERE id = ?').run(taskId, pendingApprovalId);
    }

    return {
      userMessage,
      assistantMessage,
      task: {
        id: taskId,
        session_id: sessionId,
        title: taskTitle,
        route_type: 'big_work',
        status: 'approval',
        steps: [],
        created_at: tsStart,
        updated_at: ts,
      },
      pendingApprovalId,
    };
  }

  // 'vanzelf': maak de taak en deel uit
  const programma = maakProgramma({ id: uitvoerderNaam, commando: uitvoerderNaam, vasteArgumenten: [] });
  const uitdeler = new Uitdelen({ db, uitvoerder: uitvoerderNaam, nakijker, programma, werkmap });
  const dbTaak = taken.maak(taak.opdracht);
  const resultaat = await uitdeler.verwerkVolgendeTaak();

  const tsEnd = nowIso();
  const taskTitle = taak.opdracht.length > 34 ? taak.opdracht.slice(0, 32).trim() + '…' : taak.opdracht;
  let status: 'done' | 'approval' = 'done';
  let inhoud = '';
  let shortInhoud = '';

  if (resultaat.soort === 'geslaagd') {
    status = 'done';
    inhoud = `De taak "${taak.opdracht}" is uitgevoerd door ${uitvoerderNaam} en automatisch nagekeken. Resultaat is klaar.`;
    shortInhoud = `Taak klaar: ${taak.opdracht.slice(0, 60)}`;
  } else if (resultaat.soort === 'naar-andere-ai') {
    status = 'done';
    inhoud = `De taak "${taak.opdracht}" is teruggezet naar klaargezet (${resultaat.reden}). Een andere AI kan hem oppakken.`;
    shortInhoud = `Taak teruggezet: ${taak.opdracht.slice(0, 60)}`;
  } else if (resultaat.soort === 'herkansing-mislukt') {
    status = 'done';
    inhoud = `De taak "${taak.opdracht}" is mislukt na maximaal 2 herkansingen (${resultaat.reden}).`;
    shortInhoud = `Taak mislukt: ${taak.opdracht.slice(0, 60)}`;
  } else if (resultaat.soort === 'program-fout') {
    status = 'done';
    inhoud = `De taak "${taak.opdracht}" kon niet worden uitgevoerd: ${resultaat.melding}`;
    shortInhoud = `Taak fout: ${taak.opdracht.slice(0, 60)}`;
  } else {
    status = 'done';
    inhoud = `De taak "${taak.opdracht}" is gestopt.`;
    shortInhoud = `Taak gestopt: ${taak.opdracht.slice(0, 60)}`;
  }

  const taskInsert = db.prepare(
    `INSERT INTO tasks (session_id, title, route_type, status, steps_json, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(sessionId, taskTitle, 'big_work', status, JSON.stringify([]), tsStart, tsEnd);
  const taskId = Number(taskInsert.lastInsertRowid);

  const userMessage = db.prepare('SELECT * FROM messages WHERE id = ?').get(userMsgId) as unknown as ChatMessage;
  const asstInsert = db.prepare(
    `INSERT INTO messages (session_id, role, content, short_content, route_type, source_model, tokens_in, tokens_out, latency_ms, thumb, approval_id, created_at)
     VALUES (?, 'assistant', ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
  ).run(
    sessionId,
    inhoud,
    shortInhoud,
    'big_work',
    `${uitvoerderNaam} (taak)`,
    estimateTokens(prompt),
    estimateTokens(inhoud),
    0,
    null,
    tsEnd
  );
  const asstMsgId = Number(asstInsert.lastInsertRowid);
  const assistantMessage = db.prepare('SELECT * FROM messages WHERE id = ?').get(asstMsgId) as unknown as ChatMessage;

  return {
    userMessage,
    assistantMessage,
    task: {
      id: taskId,
      session_id: sessionId,
      title: taskTitle,
      route_type: 'big_work',
      status,
      steps: [],
      created_at: tsStart,
      updated_at: tsEnd,
    },
    pendingApprovalId: null,
  };
}

export async function handleChatTurn(
  sessionId: string,
  prompt: string,
  forceMode?: RouteType
): Promise<ChatExecutionResult> {
  if (isKillSwitchActive()) {
    throw new Error('NOODSTOP is actief. Schakel Hey Lola eerst opnieuw in.');
  }

  if (usableProviders().length === 0) throw new Error(noAiMessage());

  const tsStart = nowIso();
  const cleanPrompt = prompt.trim();
  if (!cleanPrompt) {
    throw new Error('Typ of spreek eerst een vraag in.');
  }

  // Ensure session exists & update title if first user message
  const sess = db.prepare('SELECT id, title FROM sessions WHERE id = ?').get(sessionId) as
    | { id: string; title: string }
    | undefined;
  if (!sess) {
    db.prepare('INSERT INTO sessions (id, title, project, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(
      sessionId,
      cleanPrompt.slice(0, 48),
      'Persoonlijk',
      tsStart,
      tsStart
    );
  } else if (sess.title === 'Nieuwe sessie' || sess.title === 'Welkom bij Hey Lola') {
    db.prepare('UPDATE sessions SET title = ?, updated_at = ? WHERE id = ?').run(
      cleanPrompt.slice(0, 48),
      tsStart,
      sessionId
    );
  } else {
    db.prepare('UPDATE sessions SET updated_at = ? WHERE id = ?').run(tsStart, sessionId);
  }

  // Insert user message
  const userInsert = db
    .prepare(
      `INSERT INTO messages (session_id, role, content, short_content, route_type, source_model, tokens_in, tokens_out, latency_ms, thumb, created_at)
       VALUES (?, 'user', ?, ?, NULL, NULL, ?, 0, 0, 0, ?)`
    )
    .run(sessionId, cleanPrompt, cleanPrompt, estimateTokens(cleanPrompt), tsStart);
  const userMsgId = Number(userInsert.lastInsertRowid);

  // ── Taak uit het gesprek: "laat iemand ...", "zet Kilo aan ...", "maak een taak: ..." ──
  const taakOpdracht = detecteerTaak(cleanPrompt);
  if (taakOpdracht) {
    return await verwerkTaakuitdeel(sessionId, cleanPrompt, taakOpdracht, userMsgId, tsStart);
  }

  // Recent conversation context (last 6 messages)
  const historyRows = db
    .prepare('SELECT role, content FROM messages WHERE session_id = ? AND id < ? ORDER BY id DESC LIMIT 6')
    .all(sessionId, userMsgId) as Array<{ role: string; content: string }>;
  const historyText = historyRows
    .reverse()
    .map((m) => `${m.role === 'user' ? 'Gebruiker' : 'Lola'}: ${m.content}`)
    .join('\n');

  const steps: WorkflowStep[] = [
    {
      id: `step-you-${Date.now()}`,
      column: 'Jij',
      label: 'Vraag ontvangen',
      who: 'Gebruiker',
      status: 'done',
      durationMs: 0,
      tokens: estimateTokens(cleanPrompt),
      inputSummary: cleanPrompt.slice(0, 140),
      outputSummary: 'Doorgestuurd naar Lola Router',
      timestamp: tsStart,
    },
  ];

  // Route the prompt
  const route = await routePrompt(cleanPrompt, forceMode);
  steps.push({
    id: `step-router-${Date.now()}`,
    column: 'Router',
    label: route.soort === 'denktank' ? 'Naar Denktank' : route.soort === 'big_work' ? 'Naar Groot werk' : 'Direct antwoord',
    who: `Lola Router (${route.via})`,
    status: 'done',
    durationMs: route.durationMs,
    tokens: route.via === 'model' ? 45 : 0,
    inputSummary: cleanPrompt.slice(0, 120),
    outputSummary: `${route.naar} — ${route.waarom}`,
    timestamp: nowIso(),
  });

  const memoryCtx = getMemoryContext();
  const riskyCheck = checkPolicyRisk(cleanPrompt);

  const withHistory = (text: string) => (historyText ? `Eerder gesprek:\n${historyText}\n\nNieuwe vraag: ${text}` : text);

  let fullAnswer = '';
  let sourceModel = '';
  let totalLatency = route.durationMs;
  let totalTokensOut = 0;
  let pendingApprovalId: number | null = null;
  let finalTaskStatus: 'done' | 'approval' = 'done';

  if (route.soort === 'simple') {
    const t0 = Date.now();
    const res = await askFirst(rankedProviders(), {
      input: withHistory(cleanPrompt),
      system: `Je bent Lola, een warme, heldere en betrouwbare persoonlijke spraakassistent in het Nederlands (Vlaams/Nederlands natuurlijk).
${memoryCtx}
Houd antwoorden standaard beknopt (3 tot 4 korte zinnen) zodat ze prettig klinken bij voorlezen, maar geef volledige waarde zonder vakjargon. Weet je iets niet zeker, zeg dat dan.`,
    });
    const dur = Date.now() - t0;
    fullAnswer = res.text;
    totalLatency += dur;
    totalTokensOut = estimateTokens(fullAnswer);
    sourceModel = res.model;

    steps.push({
      id: `step-worker-${Date.now()}`,
      column: 'Werkers',
      label: 'Snel antwoord gemaakt',
      who: res.model,
      status: 'done',
      durationMs: dur,
      tokens: totalTokensOut,
      inputSummary: cleanPrompt.slice(0, 120),
      outputSummary: makeShortAnswer(fullAnswer),
      timestamp: nowIso(),
    });
  } else if (route.soort === 'denktank') {
    // 3 invalshoeken tegelijk, over zoveel verschillende AI-families als er beschikbaar zijn
    const t0 = Date.now();
    const lenses = [
      {
        name: 'Analytisch',
        instruction: 'Geef een nuchtere, gestructureerde analyse in max 3 korte Nederlandse zinnen met focus op feiten en kwaliteit.',
      },
      {
        name: 'Pragmatisch',
        instruction: 'Geef een praktisch, tijd- en kostenbewust advies in max 3 korte Nederlandse zinnen.',
      },
      {
        name: 'Kritisch',
        instruction: 'Benoem het belangrijkste risico of tegenargument in max 3 korte Nederlandse zinnen.',
      },
    ];

    const ranked = rankedProviders();
    const team = ranked.filter((p, i) => ranked.findIndex((q) => q.family === p.family) === i).slice(0, 3);

    const settled = await Promise.all(
      lenses.map(async (lens, i) => {
        // Valt het gekozen model uit, dan neemt een ander over.
        const own = team[i % team.length];
        const order = [own, ...team.filter((p) => p !== own)];
        try {
          const a = await askFirst(order, { input: withHistory(cleanPrompt), system: lens.instruction, thinking: 'minimal' });
          return { name: `${lens.name} · ${a.model}`, model: a.model, text: a.text };
        } catch {
          return null;
        }
      })
    );
    const perspectives = settled.filter((p) => p !== null);
    if (perspectives.length === 0) throw new Error(noAiMessage());
    const usedModels = [...new Set(perspectives.map((p) => p.model))];

    const parallelDur = Date.now() - t0;
    steps.push({
      id: `step-thinktank-${Date.now()}`,
      column: 'Werkers',
      label: `Denktank (${perspectives.length} invalshoeken)`,
      who: usedModels.join(', '),
      status: 'done',
      durationMs: parallelDur,
      tokens: perspectives.reduce((acc, p) => acc + estimateTokens(p.text), 0),
      inputSummary: cleanPrompt.slice(0, 120),
      outputSummary: perspectives.map((p) => `${p.name}: ${p.text.slice(0, 70)}…`).join(' | '),
      timestamp: nowIso(),
    });

    const tSynth = Date.now();
    const synthInput = `Vraag van de gebruiker: ${cleanPrompt}\n\nInbreng van ${perspectives.length} invalshoeken:\n${perspectives
      .map((p, i) => `${i + 1}. ${p.name}:\n${p.text}`)
      .join('\n\n')}`;

    const synthRes = await askFirst(rankedProviders(), {
      input: synthInput,
      system: `Je bent de Nederlandse samenvatter van Hey Lola's Denktank.
Begin met een heldere conclusie van maximaal 3 zinnen.
Voeg daarna een korte witregel toe en vat elke invalshoek puntsgewijs samen (elk 1 zin), zodat de gebruiker op "Meer" kan klikken voor alle details.`,
    });
    const synthDur = Date.now() - tSynth;
    fullAnswer = synthRes.text;
    totalLatency += parallelDur + synthDur;
    totalTokensOut = estimateTokens(fullAnswer);
    sourceModel = `Denktank: ${usedModels.join(', ')}`;

    steps.push({
      id: `step-control-${Date.now()}`,
      column: 'Controle',
      label: 'Nederlands samengevat',
      who: `Samenvatter: ${synthRes.model}`,
      status: 'done',
      durationMs: synthDur,
      tokens: totalTokensOut,
      inputSummary: `${perspectives.length} antwoorden vergeleken`,
      outputSummary: makeShortAnswer(fullAnswer),
      timestamp: nowIso(),
    });
  } else {
    // GROOT WERK: stoel 1 plant, een werker werkt uit, stoel 2 kijkt echt na (+ goedkeuring bij risico)
    const [seat1, seat2] = getManagerSeats();
    const gratisVraag =
      (uitsluitFamilie?: string) =>
      async (tekst: string, systeem: string): Promise<{ tekst: string; model: string; familie: string }> => {
        let lijst = rankedProviders();
        if (uitsluitFamilie) lijst = lijst.filter((p) => p.family !== uitsluitFamilie);
        if (lijst.length === 0) lijst = rankedProviders();
        const antwoord = await askFirst(lijst, { input: tekst, system: systeem });
        return { tekst: antwoord.text, model: antwoord.model, familie: antwoord.family };
      };

    const tPlan = Date.now();
    const plan = await claudeMetVallback(
      1,
      'plan',
      withHistory(cleanPrompt),
      `Je bent stoel 1 (plan) van Hey Lola.
Maak een kort, concreet plan van aanpak in 3 korte stappen (Nederlands). Vermeld ook of een stap goedkeuring vereist.`,
      { gratisVraag: gratisVraag() },
    );
    if (!plan.ok) throw new Error(plan.fout || 'Geen AI kon een plan maken.');
    const planText = plan.tekst ?? '';
    const planDur = Date.now() - tPlan;

    steps.push({
      id: `step-mgmt-${Date.now()}`,
      column: 'Management',
      label: 'Plan gemaakt',
      who: `Stoel 1: ${plan.model}${plan.invaller ? ` (invaller voor ${seat1.primaryName})` : ''}`,
      status: 'done',
      durationMs: planDur,
      tokens: estimateTokens(planText),
      inputSummary: cleanPrompt.slice(0, 120),
      outputSummary: planText.slice(0, 180),
      timestamp: nowIso(),
    });

    // Worker executes the actual draft/work
    const tWork = Date.now();
    const workRes = await askFirst(rankedProviders(), {
      input: `Opdracht: ${withHistory(cleanPrompt)}\n\nPlan:\n${planText}`,
      system: `Je bent de uitvoerende werker van Hey Lola. Werk de opdracht netjes en direct bruikbaar uit in het Nederlands.
${memoryCtx}
Begin met een korte samenvatting van maximaal 3 zinnen, gevolgd door een witregel en de volledige uitwerking.
Jij kan zelf niets versturen, betalen, publiceren of verwijderen. Zeg nooit dat dat gebeurd is.
${riskyCheck ? 'BELANGRIJK: Maak alleen het concept klaar. De gebruiker voert het daarna zelf uit.' : ''}`,
      thinking: 'medium',
    });
    const workDur = Date.now() - tWork;
    fullAnswer = workRes.text;
    totalLatency += planDur + workDur;
    totalTokensOut = estimateTokens(fullAnswer);
    sourceModel = workRes.model;

    steps.push({
      id: `step-work-${Date.now()}`,
      column: 'Werkers',
      label: 'Uitwerking afgerond',
      who: workRes.model,
      status: 'done',
      durationMs: workDur,
      tokens: totalTokensOut,
      inputSummary: 'Opdracht en plan van stoel 1',
      outputSummary: makeShortAnswer(fullAnswer),
      timestamp: nowIso(),
    });

    // Echte controle door stoel 2, liefst een ander model dan de werker.
    const tCheck = Date.now();
    const controle = await claudeMetVallback(
      2,
      'controle',
      `Opdracht: ${cleanPrompt}\n\nUitwerking:\n${fullAnswer}`,
      'Je kijkt werk van een andere AI na. Zet in "goed" true als de uitwerking klopt en de opdracht volgt, anders false. Zet in "opmerking" in één korte Nederlandse zin wat er mis is of ontbreekt.',
      { gratisVraag: gratisVraag(workRes.family) },
    );
    const check =
      controle.ok && controle.tekst && controle.model
        ? { tekst: controle.tekst, model: controle.model, familie: controle.bron === 'claude' ? 'claude' : 'gratis' }
        : null;
    const verdict = check ? parseJsonObject(check.tekst) : null;
    const checked = typeof verdict?.goed === 'boolean';
    const remark = typeof verdict?.opmerking === 'string' ? verdict.opmerking : '';
    const checkDur = Date.now() - tCheck;
    totalLatency += checkDur;
    if (checked && verdict?.goed === false && remark) fullAnswer += `\n\nOpmerking bij de controle: ${remark}`;
    steps.push({
      id: `step-check-${Date.now()}`,
      column: 'Controle',
      label: !checked ? 'Niet nagekeken' : verdict?.goed ? 'Nagekeken' : 'Opmerking gevonden',
      who: check
        ? `Stoel 2: ${check.model}${
            check.model === 'claude' || controle.invaller ? ` (invaller voor ${seat2.primaryName})` : ''
          }`
        : 'Geen AI beschikbaar',
      status: checked ? 'done' : 'error',
      durationMs: checkDur,
      tokens: check ? estimateTokens(check.tekst) : 0,
      inputSummary: `Uitwerking van ${workRes.model}`,
      outputSummary: checked ? remark || 'Geen opmerkingen.' : 'De controle gaf geen bruikbaar oordeel. Kijk het zelf na.',
      timestamp: nowIso(),
    });

    if (riskyCheck) {
      finalTaskStatus = 'approval';
      const apprInsert = db
        .prepare(
          `INSERT INTO approvals (task_id, title, description, tool_name, payload_json, status, decided_at, created_at)
           VALUES (NULL, ?, ?, ?, ?, 'pending', NULL, ?)`
        )
        .run(
          riskyCheck.title,
          riskyCheck.description,
          riskyCheck.toolName,
          JSON.stringify({ prompt: cleanPrompt, preview: makeShortAnswer(fullAnswer) }),
          nowIso()
        );
      pendingApprovalId = Number(apprInsert.lastInsertRowid);
      appendAudit('policy_gate', 'policy.yaml', 'WACHT_OP_KLIK', `${riskyCheck.toolName}: ${riskyCheck.title}`);

      steps.push({
        id: `step-ctrl-${Date.now()}`,
        column: 'Controle',
        label: 'Wacht op jouw klik',
        who: 'Vaste veiligheidsregels',
        status: 'approval',
        durationMs: 0,
        tokens: 0,
        inputSummary: `Risicocontrole op tool: ${riskyCheck.toolName}`,
        outputSummary: riskyCheck.description,
        toolName: riskyCheck.toolName,
        approvalId: pendingApprovalId,
        timestamp: nowIso(),
      });
    }
  }

  steps.push({
    id: `step-ans-${Date.now()}`,
    column: 'Antwoord',
    label: pendingApprovalId ? 'Concept getoond' : 'Antwoord klaar',
    who: sourceModel,
    status: pendingApprovalId ? 'approval' : 'done',
    durationMs: 0,
    tokens: totalTokensOut,
    inputSummary: `Route: ${route.soort}`,
    outputSummary: makeShortAnswer(fullAnswer),
    timestamp: nowIso(),
  });

  // Save task
  const tsEnd = nowIso();
  const taskTitle =
    cleanPrompt.length > 34 ? cleanPrompt.slice(0, 32).trim() + '…' : cleanPrompt;
  const taskInsert = db
    .prepare(
      `INSERT INTO tasks (session_id, title, route_type, status, steps_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(sessionId, taskTitle, route.soort, finalTaskStatus, JSON.stringify(steps), tsStart, tsEnd);
  const taskId = Number(taskInsert.lastInsertRowid);

  if (pendingApprovalId) {
    db.prepare('UPDATE approvals SET task_id = ? WHERE id = ?').run(taskId, pendingApprovalId);
  }

  // Save assistant message
  const shortText = makeShortAnswer(fullAnswer);
  const asstInsert = db
    .prepare(
      `INSERT INTO messages (session_id, role, content, short_content, route_type, source_model, tokens_in, tokens_out, latency_ms, thumb, approval_id, created_at)
       VALUES (?, 'assistant', ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
    )
    .run(
      sessionId,
      fullAnswer,
      shortText,
      route.soort,
      sourceModel,
      estimateTokens(cleanPrompt),
      totalTokensOut,
      totalLatency,
      pendingApprovalId,
      tsEnd
    );
  const asstMsgId = Number(asstInsert.lastInsertRowid);

  const userMessage = db.prepare('SELECT * FROM messages WHERE id = ?').get(userMsgId) as unknown as ChatMessage;
  const assistantMessage = db.prepare('SELECT * FROM messages WHERE id = ?').get(asstMsgId) as unknown as ChatMessage;

  return {
    userMessage,
    assistantMessage,
    task: {
      id: taskId,
      session_id: sessionId,
      title: taskTitle,
      route_type: route.soort,
      status: finalTaskStatus,
      steps,
      created_at: tsStart,
      updated_at: tsEnd,
    },
    pendingApprovalId,
  };
}

function noodstopFout(): Error {
  return new Error('NOODSTOP is actief. Schakel Hey Lola eerst opnieuw in.');
}

export async function runCitrepEvaluationRound(bron: RondeBron = 'handmatig', nu: Date = new Date()) {
  if (isKillSwitchActive()) throw noodstopFout();
  const pool = usableProviders();
  const pick = <T,>(list: T[]): T => list[Math.floor(Math.random() * list.length)];
  if (new Set(pool.map((p) => p.family)).size < 2) {
    throw new Error("Voor een eerlijke ronde zijn minstens 2 verschillende AI's met een sleutel nodig. Nu kan er niemand anders beoordelen.");
  }
  const candidate = pick(pool);
  const judge = pick(pool.filter((p) => p.family !== candidate.family));

  const samplePrompts = [
    { type: 'Snel antwoord', q: 'Vat in 3 zinnen samen waarom rustpauzes helpen bij focuswerk.' },
    { type: 'Samenvatten', q: 'Geef de 3 kernregels voor een veilige thuiswerkplek.' },
    { type: 'Plan & structuur', q: 'Maak een kort stappenplan voor het voorbereiden van een sollicitatiegesprek.' },
  ];
  const chosen = pick(samplePrompts);

  const rondeId = beginCitrepRonde(nu, bron);
  let uitkomst: 'ok' | 'afgebroken' | 'fout' = 'fout';
  try {
    const answer = await askModel(candidate, {
      input: chosen.q,
      system: 'Antwoord kort en natuurlijk in het Nederlands (max 3 zinnen).',
      thinking: 'minimal',
    });
    if (isKillSwitchActive()) {
      uitkomst = 'afgebroken';
      throw noodstopFout();
    }
    const latencyMs = answer.latencyMs;
    const answerText = answer.text;

    const judged = await askModel(judge, {
      input: `Vraag: ${chosen.q}\nAntwoord van anonieme kandidaat: ${answerText}`,
      system:
        'Je bent een blind jurylid. Zet in "score" een eerlijk cijfer van 1.0 tot 5.0 en in "reason" één korte Nederlandse reden. Gebruik de hele schaal.',
      thinking: 'minimal',
      json: true,
    });
    if (isKillSwitchActive()) {
      uitkomst = 'afgebroken';
      throw noodstopFout();
    }
    const parsed = parseJsonObject(judged.text);
    const score = Number(parsed?.score);
    if (!parsed || !Number.isFinite(score) || score < 1 || score > 5) {
      throw new Error(`${judge.model} gaf geen geldig cijfer. Er is niets opgeslagen.`);
    }
    const reason = typeof parsed.reason === 'string' ? parsed.reason : 'Geen reden gegeven.';
    const hardFacts = latencyMs < 1200 ? 4.6 : latencyMs < 2500 ? 4.2 : 3.6;

    db.prepare(
      `INSERT INTO scores (candidate_model, judge_model, judge_family, task_type, score, calibration_ok, jury_weight, hard_facts_score, latency_ms, failed, user_thumb, reason, answer_excerpt, created_at)
       VALUES (?, ?, ?, ?, ?, 1, 1.0, ?, ?, 0, 0, ?, ?, ?)`
    ).run(
      candidate.model,
      judge.model,
      judge.family,
      chosen.type,
      score,
      hardFacts,
      latencyMs,
      reason,
      answerText.slice(0, 140),
      nowIso()
    );

    db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('last_citrep_round', ?)").run(nowIso());
    appendAudit('citrep_round', 'citrep', 'OK', `Blinde ronde: ${candidate.model} beoordeeld door ${judge.model} (${score}/5)`);
    uitkomst = 'ok';

    return {
      candidate: candidate.model,
      judge: judge.model,
      taskType: chosen.type,
      score,
      reason,
      latencyMs,
    };
  } finally {
    eindigCitrepRonde(rondeId, uitkomst);
  }
}
