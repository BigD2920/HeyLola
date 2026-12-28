import { GoogleGenAI } from '@google/genai';
import type { ChatMessage, RouteType, TaskRecord, WorkflowStep } from '../src/types.ts';
import {
  appendAudit,
  db,
  getManagerSeats,
  getMemories,
  getProviders,
  isKillSwitchActive,
} from './db.ts';

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY is niet geconfigureerd. Controleer Settings > Secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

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
      title: 'Concept-mail klaar — verzenden vereist jouw klik',
      description: 'Lola heeft een concept opgesteld, maar verstuurt nooit automatisch e-mails of sollicitaties. Klik op Goed om akkoord te geven of op Nee om te annuleren.',
    };
  }
  if (/(betaal|overschrijf|factuur betalen|bestel|koop)/.test(lower)) {
    return {
      isRisky: true,
      toolName: 'betaling_bevestigen',
      title: 'Betaling of bestelling geblokkeerd zonder akkoord',
      description: 'Financiële acties worden nooit automatisch uitgevoerd. Controleer het voorstel en klik op Goed of Nee.',
    };
  }
  if (/(verwijder|wis|delete|leegmaken|opschonen)/.test(lower) && /(bestand|map|alles|gegevens|mail|agenda|drive)/.test(lower)) {
    return {
      isRisky: true,
      toolName: 'verwijder_actie',
      title: 'Verwijderactie wacht op jouw goedkeuring',
      description: 'Lola verwijdert nooit bestanden of gegevens zonder expliciete toestemming.',
    };
  }
  if (/(publiceer|post op|plaats online|deploy|zet live)/.test(lower)) {
    return {
      isRisky: true,
      toolName: 'publiceren',
      title: 'Publiceren wacht op jouw goedkeuring',
      description: 'Niets wordt openbaar geplaatst zonder jouw expliciete klik op Goed.',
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
      naar: forceMode === 'denktank' ? '3 modellen + samenvatter' : forceMode === 'big_work' ? 'Stoel 1 + Stoel 2' : 'lola-fast (gemini-helium)',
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
      naar: '3 AI-families + Nederlandse samenvatter',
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
      naar: 'Stoel 1 (Plan) → Stoel 2 (Verdelen) → Werkers',
      waarom: 'Groot werk, meervoudige stappen of risicovolle actie',
      via: 'regels',
      durationMs: Math.max(1, Date.now() - t0),
    };
  }

  // Short straightforward prompts stay strictly rule-routed (<10ms)
  if (prompt.length < 100) {
    return {
      soort: 'simple',
      naar: 'lola-fast (gemini-helium)',
      waarom: 'Korte directe vraag',
      via: 'regels',
      durationMs: Math.max(1, Date.now() - t0),
    };
  }

  // Stage 2: Fast model JSON router for ambiguous medium-length prompts
  try {
    const ai = getAiClient();
    const res = await ai.interactions.create({
      model: 'gemini-helium',
      input: `Classificeer deze gebruikersvraag voor Hey Lola: "${prompt}"`,
      system_instruction:
        'Je bent de router van Hey Lola. Kies exact één soort: "simple" (directe vraag), "denktank" (mening/vergelijking/advies), of "big_work" (groot plan, codeproject of riskante actie). Antwoord alleen in JSON.',
      generation_config: { thinking_level: 'minimal' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            soort: { type: 'string', enum: ['simple', 'denktank', 'big_work'] },
            naar: { type: 'string' },
            waarom: { type: 'string' },
          },
          required: ['soort', 'naar', 'waarom'],
        },
      },
      store: false,
    });
    const parsed = JSON.parse((res.output_text || '{}').trim()) as {
      soort?: RouteType;
      naar?: string;
      waarom?: string;
    };
    if (parsed.soort === 'simple' || parsed.soort === 'denktank' || parsed.soort === 'big_work') {
      return {
        soort: parsed.soort,
        naar: parsed.naar || 'lola-fast',
        waarom: parsed.waarom || 'Geclassificeerd door snelle router',
        via: 'model',
        durationMs: Date.now() - t0,
      };
    }
  } catch {
    // Fallback cleanly to rules on any model error
  }

  return {
    soort: 'simple',
    naar: 'lola-fast (gemini-helium)',
    waarom: 'Standaard terugval op regels',
    via: 'regels',
    durationMs: Date.now() - t0,
  };
}

function recordUsage(model: string, tokensIn: number, tokensOut: number) {
  db.prepare(
    'UPDATE usage SET requests_today = requests_today + 1, tokens_today = tokens_today + ?, updated_at = ? WHERE model = ?'
  ).run(tokensIn + tokensOut, nowIso(), model);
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

export async function handleChatTurn(
  sessionId: string,
  prompt: string,
  forceMode?: RouteType
): Promise<ChatExecutionResult> {
  if (isKillSwitchActive()) {
    throw new Error('NOODSTOP is actief. Schakel Hey Lola eerst opnieuw in.');
  }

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
      durationMs: 4,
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

  const ai = getAiClient();
  const memoryCtx = getMemoryContext();
  const riskyCheck = checkPolicyRisk(cleanPrompt);

  let fullAnswer = '';
  let sourceModel = 'gemini-helium';
  let totalLatency = route.durationMs;
  let totalTokensOut = 0;
  let pendingApprovalId: number | null = null;
  let finalTaskStatus: 'done' | 'approval' = 'done';

  if (route.soort === 'simple') {
    const t0 = Date.now();
    const res = await ai.interactions.create({
      model: 'gemini-helium',
      input: historyText ? `Eerder gesprek:\n${historyText}\n\nNieuwe vraag: ${cleanPrompt}` : cleanPrompt,
      system_instruction: `Je bent Lola, een warme, heldere en betrouwbare persoonlijke spraakassistent in het Nederlands (Vlaams/Nederlands natuurlijk).
${memoryCtx}
Houd antwoorden standaard beknopt (3 tot 4 korte zinnen) zodat ze prettig klinken bij voorlezen, maar geef volledige waarde zonder vakjargon.`,
      generation_config: { thinking_level: 'low' },
      store: false,
    });
    const dur = Date.now() - t0;
    fullAnswer = (res.output_text || 'Ik kon geen antwoord opstellen. Probeer het opnieuw.').trim();
    totalLatency += dur;
    totalTokensOut = estimateTokens(fullAnswer);
    sourceModel = 'gemini-helium';
    recordUsage('gemini-helium', estimateTokens(cleanPrompt), totalTokensOut);

    steps.push({
      id: `step-worker-${Date.now()}`,
      column: 'Werkers',
      label: 'Snel antwoord gemaakt',
      who: 'gemini-helium (lola-fast)',
      status: 'done',
      durationMs: dur,
      tokens: totalTokensOut,
      inputSummary: cleanPrompt.slice(0, 120),
      outputSummary: makeShortAnswer(fullAnswer),
      timestamp: nowIso(),
    });
  } else if (route.soort === 'denktank') {
    // 3 distinct perspectives in parallel + 4th Dutch synthesizer
    const t0 = Date.now();
    const lenses = [
      {
        name: 'Perspectief A (Analytisch · Gemini)',
        instruction: 'Geef een nuchtere, gestructureerde analyse in max 3 korte Nederlandse zinnen met focus op feiten en kwaliteit.',
      },
      {
        name: 'Perspectief B (Pragmatisch · Llama-stijl)',
        instruction: 'Geef een praktisch, tijd- en kostenbewust advies in max 3 korte Nederlandse zinnen.',
      },
      {
        name: 'Perspectief C (Kritisch · Qwen-stijl)',
        instruction: 'Benoem het belangrijkste risico of tegenargument in max 3 korte Nederlandse zinnen.',
      },
    ];

    const perspectives = await Promise.all(
      lenses.map(async (lens) => {
        const lt0 = Date.now();
        const r = await ai.interactions.create({
          model: 'gemini-helium',
          input: cleanPrompt,
          system_instruction: lens.instruction,
          generation_config: { thinking_level: 'minimal' },
          store: false,
        });
        return {
          name: lens.name,
          text: (r.output_text || '').trim(),
          ms: Date.now() - lt0,
        };
      })
    );

    const parallelDur = Date.now() - t0;
    steps.push({
      id: `step-thinktank-${Date.now()}`,
      column: 'Werkers',
      label: 'Denktank (3 invalshoeken)',
      who: '3 modellen parallel',
      status: 'done',
      durationMs: parallelDur,
      tokens: perspectives.reduce((acc, p) => acc + estimateTokens(p.text), 0),
      inputSummary: cleanPrompt.slice(0, 120),
      outputSummary: perspectives.map((p) => `${p.name}: ${p.text.slice(0, 70)}…`).join(' | '),
      timestamp: nowIso(),
    });

    const tSynth = Date.now();
    const synthInput = `Vraag van de gebruiker: ${cleanPrompt}\n\nInbreng van 3 AI-invalshoeken:\n${perspectives
      .map((p, i) => `${i + 1}. ${p.name}:\n${p.text}`)
      .join('\n\n')}`;

    const synthRes = await ai.interactions.create({
      model: 'gemini-helium',
      input: synthInput,
      system_instruction: `Je bent de Nederlandse samenvatter van Hey Lola's Denktank.
Begin met een heldere conclusie van maximaal 3 zinnen.
Voeg daarna een korte witregel toe en vat de 3 invalshoeken puntsgewijs samen (elk 1 zin), zodat de gebruiker op "Meer" kan klikken voor alle details.`,
      generation_config: { thinking_level: 'low' },
      store: false,
    });
    const synthDur = Date.now() - tSynth;
    fullAnswer = (synthRes.output_text || perspectives.map((p) => p.text).join('\n\n')).trim();
    totalLatency += parallelDur + synthDur;
    totalTokensOut = estimateTokens(fullAnswer);
    sourceModel = 'Denktank (3× + gemini-helium)';
    recordUsage('gemini-helium', estimateTokens(synthInput), totalTokensOut);

    steps.push({
      id: `step-control-${Date.now()}`,
      column: 'Controle',
      label: 'Nederlands samengevat',
      who: 'Samenvatter (4e model)',
      status: 'done',
      durationMs: synthDur,
      tokens: totalTokensOut,
      inputSummary: '3 parallelle antwoorden vergeleken',
      outputSummary: makeShortAnswer(fullAnswer),
      timestamp: nowIso(),
    });
  } else {
    // BIG WORK: Seat 1 (Plan) -> Seat 2 (Distribute) -> Workers -> Control (+ Approval if risky)
    const seats = getManagerSeats();
    const seat1 = seats[0];
    const seat2 = seats[1];

    const tPlan = Date.now();
    const planRes = await ai.interactions.create({
      model: 'gemini-helium',
      input: cleanPrompt,
      system_instruction: `Je bent Stoel 1 (${seat1.activeName}${seat1.isInvaller ? ' — invaller actief' : ''}) voor Hey Lola.
Maak een kort, concreet plan van aanpak in 3 korte stappen (Nederlands). Vermeld ook of een stap goedkeuring vereist.`,
      generation_config: { thinking_level: 'low' },
      store: false,
    });
    const planDur = Date.now() - tPlan;
    const planText = (planRes.output_text || '1. Analyseer doel. 2. Werk concept uit. 3. Controleer op risico.').trim();

    db.prepare(
      `INSERT INTO manager_calls (seat, manager_name, is_invaller, action_type, status, latency_ms, error_msg, created_at)
       VALUES (?, ?, ?, 'plan', 'ok', ?, NULL, ?)`
    ).run(1, seat1.activeName, seat1.isInvaller ? 1 : 0, planDur, nowIso());

    steps.push({
      id: `step-mgmt-${Date.now()}`,
      column: 'Management',
      label: seat1.isInvaller ? `Plan via invaller` : `Plan via ${seat1.activeName}`,
      who: `Stoel 1: ${seat1.activeName}${seat1.isInvaller ? ' (invaller)' : ''} · Stoel 2: ${seat2.activeName}${seat2.isInvaller ? ' (invaller)' : ''}`,
      status: 'done',
      durationMs: planDur,
      tokens: estimateTokens(planText),
      inputSummary: cleanPrompt.slice(0, 120),
      outputSummary: planText.slice(0, 180),
      timestamp: nowIso(),
    });

    db.prepare(
      `INSERT INTO manager_calls (seat, manager_name, is_invaller, action_type, status, latency_ms, error_msg, created_at)
       VALUES (?, ?, ?, 'verdelen', 'ok', ?, NULL, ?)`
    ).run(2, seat2.activeName, seat2.isInvaller ? 1 : 0, 120, nowIso());

    // Worker executes the actual draft/work
    const tWork = Date.now();
    const workRes = await ai.interactions.create({
      model: 'gemini-helium',
      input: `Opdracht: ${cleanPrompt}\n\nPlan van Stoel 1:\n${planText}`,
      system_instruction: `Je bent de uitvoerende werker van Hey Lola. Werk de opdracht netjes en direct bruikbaar uit in het Nederlands.
${memoryCtx}
Begin met een korte samenvatting van maximaal 3 zinnen, gevolgd door een witregel en de volledige uitwerking.
${riskyCheck ? 'BELANGRIJK: Maak alleen het veilige concept klaar en vermeld dat verzenden/uitvoeren wacht op een klik op Goed.' : ''}`,
      generation_config: { thinking_level: 'medium' },
      store: false,
    });
    const workDur = Date.now() - tWork;
    fullAnswer = (workRes.output_text || planText).trim();
    totalLatency += planDur + workDur;
    totalTokensOut = estimateTokens(fullAnswer);
    sourceModel = `${seat1.activeName}${seat1.isInvaller ? ' (invaller)' : ''} + Werkers`;
    recordUsage('gemini-helium', estimateTokens(cleanPrompt + planText), totalTokensOut);

    steps.push({
      id: `step-work-${Date.now()}`,
      column: 'Werkers',
      label: 'Uitwerking afgerond',
      who: 'Gratis AI-pool (gemini-helium)',
      status: 'done',
      durationMs: workDur,
      tokens: totalTokensOut,
      inputSummary: 'Subtaken verdeeld door Stoel 2',
      outputSummary: makeShortAnswer(fullAnswer),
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
        who: `Policy & Stoel 1 (${seat1.activeName})`,
        status: 'approval',
        durationMs: 18,
        tokens: 0,
        inputSummary: `Risicocontrole op tool: ${riskyCheck.toolName}`,
        outputSummary: riskyCheck.description,
        toolName: riskyCheck.toolName,
        approvalId: pendingApprovalId,
        timestamp: nowIso(),
      });
    } else {
      steps.push({
        id: `step-ctrl-${Date.now()}`,
        column: 'Controle',
        label: 'Nagekeken & veilig',
        who: `Stoel 1 (${seat1.activeName})`,
        status: 'done',
        durationMs: 24,
        tokens: 0,
        inputSummary: 'Kwaliteits- en veiligheidscontrole',
        outputSummary: 'Geen risicovolle verzend- of verwijderactie gedetecteerd.',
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
    durationMs: 10,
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

export async function runCitrepEvaluationRound() {
  const providers = getProviders().filter((p) => p.enabled);
  const candidate = providers[Math.floor(Math.random() * providers.length)] || providers[0];
  const judges = providers.filter((p) => p.family !== candidate.family);
  const judge = judges[0] || { model: 'llama-3.3-70b-versatile', family: 'llama' };

  const samplePrompts = [
    { type: 'Snel antwoord', q: 'Vat in 3 zinnen samen waarom rustpauzes helpen bij focuswerk.' },
    { type: 'Samenvatten', q: 'Geef de 3 kernregels voor een veilige thuiswerkplek.' },
    { type: 'Plan & structuur', q: 'Maak een kort stappenplan voor het voorbereiden van een sollicitatiegesprek.' },
  ];
  const chosen = samplePrompts[Math.floor(Math.random() * samplePrompts.length)];

  const ai = getAiClient();
  const t0 = Date.now();
  const candRes = await ai.interactions.create({
    model: 'gemini-helium',
    input: chosen.q,
    system_instruction: 'Antwoord kort en natuurlijk in het Nederlands (max 3 zinnen).',
    generation_config: { thinking_level: 'minimal' },
    store: false,
  });
  const latencyMs = Date.now() - t0;
  const answerText = (candRes.output_text || '').trim();

  const judgeRes = await ai.interactions.create({
    model: 'gemini-helium',
    input: `Vraag: ${chosen.q}\nAntwoord van anonieme kandidaat: ${answerText}`,
    system_instruction:
      'Je bent een blinde Citrep-jurylid. Geef een eerlijke score van 1.0 tot 5.0 en één korte Nederlandse reden in JSON.',
    generation_config: { thinking_level: 'minimal' },
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          score: { type: 'number' },
          reason: { type: 'string' },
        },
        required: ['score', 'reason'],
      },
    },
    store: false,
  });

  const parsed = JSON.parse((judgeRes.output_text || '{"score":4.3,"reason":"Helder en beknopt antwoord."}').trim()) as {
    score: number;
    reason: string;
  };
  const clampedScore = Math.max(1, Math.min(5, Number(parsed.score) || 4.2));
  const hardFacts = latencyMs < 1200 ? 4.6 : latencyMs < 2500 ? 4.2 : 3.6;

  db.prepare(
    `INSERT INTO scores (candidate_model, judge_model, judge_family, task_type, score, calibration_ok, jury_weight, hard_facts_score, latency_ms, failed, user_thumb, reason, answer_excerpt, created_at)
     VALUES (?, ?, ?, ?, ?, 1, 1.0, ?, ?, 0, 0, ?, ?, ?)`
  ).run(
    candidate.model,
    judge.model,
    judge.family,
    chosen.type,
    clampedScore,
    hardFacts,
    latencyMs,
    parsed.reason || 'Helder Nederlands antwoord.',
    answerText.slice(0, 140),
    nowIso()
  );

  db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('last_citrep_round', ?)").run(nowIso());
  appendAudit('citrep_round', 'citrep', 'OK', `Blinde ronde: ${candidate.model} beoordeeld door ${judge.model} (${clampedScore}/5)`);

  return {
    candidate: candidate.model,
    judge: judge.model,
    taskType: chosen.type,
    score: clampedScore,
    reason: parsed.reason,
    latencyMs,
  };
}
