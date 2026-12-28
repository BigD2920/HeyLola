import { GoogleGenAI } from '@google/genai';
import { appendAudit, getCitrepData, getProviders, recordUsage, setProviderCooldown } from './db.ts';
import type { ProviderUsage } from '../src/types.ts';

/**
 * Eén plek voor alle echte AI-aanroepen. De naam die het scherm toont is altijd
 * het model dat echt antwoordde: deze module geeft dat model terug.
 */

export interface AiRequest {
  input: string;
  system: string;
  /** Vraagt om een JSON-object. De aanroeper controleert zelf de velden. */
  json?: boolean;
  thinking?: 'minimal' | 'low' | 'medium';
}

export interface AiAnswer {
  text: string;
  model: string;
  family: string;
  provider: string;
  latencyMs: number;
}

const TIMEOUT_MS = 45_000;

class AiHttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function callOpenAiCompatible(p: ProviderUsage, req: AiRequest): Promise<string> {
  const groq = p.env_key === 'GROQ_API_KEY';
  const base = groq
    ? process.env.GROQ_BASE_URL || 'https://api.groq.com/openai/v1'
    : process.env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1';

  const res = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env[p.env_key]}` },
    body: JSON.stringify({
      model: p.model,
      messages: [
        { role: 'system', content: req.system },
        { role: 'user', content: req.input },
      ],
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new AiHttpError(res.status, `HTTP ${res.status}`);
  const data = (await res.json()) as { choices?: Array<{ message?: { content?: string | null } }> };
  return data.choices?.[0]?.message?.content || '';
}

async function callGemini(p: ProviderUsage, req: AiRequest): Promise<string> {
  const ai = new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' }, timeout: TIMEOUT_MS },
  });
  const res = await ai.interactions.create({
    model: p.model,
    input: req.input,
    system_instruction: req.system,
    generation_config: { thinking_level: req.thinking || 'low' },
    store: false,
  });
  return res.output_text || '';
}

/** Leest het JSON-object uit een antwoord, ook als het model er tekst of een codeblok omheen zet. */
export function parseJsonObject(text: string): Record<string, unknown> | null {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    const value: unknown = JSON.parse(text.slice(start, end + 1));
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Modellen die nu echt bruikbaar zijn: aan, sleutel aanwezig, niet op pauze, onder de daglimiet. */
export function usableProviders(): ProviderUsage[] {
  return getProviders().filter((p) => p.status === 'beschikbaar');
}

/** Bruikbare modellen, hoogste Citrep-score eerst. Zonder score blijft de vaste volgorde gelden. */
export function rankedProviders(): ProviderUsage[] {
  const score = new Map(getCitrepData().candidates.map((c) => [c.model, c.totalScore ?? -1]));
  return usableProviders().sort((a, b) => (score.get(b.model) ?? -1) - (score.get(a.model) ?? -1) || a.id - b.id);
}

export async function askModel(p: ProviderUsage, req: AiRequest): Promise<AiAnswer> {
  const t0 = Date.now();
  const system = req.json ? `${req.system}\nAntwoord met precies één JSON-object, zonder andere tekst.` : req.system;
  try {
    const call = p.env_key === 'GEMINI_API_KEY' ? callGemini : callOpenAiCompatible;
    const text = (await call(p, { ...req, system })).trim();
    if (!text) throw new Error('leeg antwoord');
    recordUsage(p.model, req.input.length + system.length, text.length);
    return { text, model: p.model, family: p.family, provider: p.provider, latencyMs: Date.now() - t0 };
  } catch (err) {
    recordUsage(p.model, 0, 0);
    const status = (err as { status?: number }).status;
    const reason =
      status === 429
        ? 'limiet bereikt'
        : status === 401 || status === 403
          ? 'sleutel geweigerd'
          : status === 404
            ? 'model bestaat niet (meer)'
            : (err as Error).name === 'TimeoutError'
              ? 'geen antwoord binnen 45 seconden'
              : status
                ? `fout ${status}`
                : 'geen verbinding of leeg antwoord';
    // Een limiet of blijvende fout: 15 minuten overslaan. Een losse storing: 1 minuut.
    const minutes = status === 429 || status === 401 || status === 403 || status === 404 ? 15 : 1;
    setProviderCooldown(p.model, reason, minutes);
    appendAudit('ai_fout', p.model, 'OVERGESLAGEN', `${reason}; ${minutes} min pauze`);
    throw new Error(`${p.model}: ${reason}`);
  }
}

/** Vraagt het eerste model dat lukt en schuift bij een fout door naar het volgende. */
export async function askFirst(list: ProviderUsage[], req: AiRequest): Promise<AiAnswer> {
  const errors: string[] = [];
  for (const p of list) {
    try {
      return await askModel(p, req);
    } catch (err) {
      errors.push((err as Error).message);
    }
  }
  if (errors.length > 0) throw new Error(`Geen enkele AI kon antwoorden. ${errors.join(' · ')}`);
  throw new Error(noAiMessage());
}

export function noAiMessage(): string {
  const all = getProviders();
  if (all.every((p) => p.status === 'geen sleutel' || p.status === 'uit')) {
    return 'Er is nog geen AI gekoppeld. Zet minstens één gratis sleutel in het bestand .env en start Hey Lola opnieuw.';
  }
  return 'Alle gekoppelde AI\'s zijn nu op pauze of aan hun limiet. Probeer het later opnieuw.';
}
