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
const TIJDELIJKE_FOUTEN = new Set([500, 502, 503, 504]);
const REDEN_SLEUTEL = 'sleutel geweigerd';
const REDEN_VERBINDING = 'geen verbinding of leeg antwoord';

/** Laatste reden van uitval per model, zodat de melding eerlijk kan zijn. */
const laatsteReden = new Map<string, string>();

class AiHttpError extends Error {
  status: number;
  retryAfterSec?: number;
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
  if (!res.ok) {
    const fout = new AiHttpError(res.status, `HTTP ${res.status}`);
    const wacht = Number(res.headers.get('retry-after'));
    if (Number.isFinite(wacht) && wacht > 0) fout.retryAfterSec = wacht;
    throw fout;
  }
  const data = (await res.json()) as { choices?: Array<{ message?: { content?: string | null } }> };
  return data.choices?.[0]?.message?.content || '';
}

let geminiClient: GoogleGenAI | null = null;
let geminiSleutel = '';

function gemini(): GoogleGenAI {
  const sleutel = process.env.GEMINI_API_KEY ?? '';
  if (!geminiClient || sleutel !== geminiSleutel) {
    geminiSleutel = sleutel;
    geminiClient = new GoogleGenAI({
      apiKey: sleutel,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' }, timeout: TIMEOUT_MS },
    });
  }
  return geminiClient;
}

async function callGemini(p: ProviderUsage, req: AiRequest): Promise<string> {
  const res = await gemini().interactions.create({
    model: p.model,
    input: req.input,
    system_instruction: req.system,
    generation_config: { thinking_level: req.thinking || 'low' },
    store: false,
  });
  return res.output_text || '';
}

/** Eén herkansing na een korte pauze bij een tijdelijke serverfout (500, 502, 503, 504). */
async function metHerkansing(
  call: (p: ProviderUsage, req: AiRequest) => Promise<string>,
  p: ProviderUsage,
  req: AiRequest,
): Promise<string> {
  try {
    return await call(p, req);
  } catch (err) {
    const status = (err as { status?: number }).status;
    if (status !== undefined && TIJDELIJKE_FOUTEN.has(status)) {
      await new Promise((klaar) => setTimeout(klaar, 1000));
      return call(p, req);
    }
    throw err;
  }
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

/** Pauze in minuten: bij een limiet de wachttijd die de dienst noemt (1 tot 60 minuten), anders 15. */
export function pauzeMinuten(status: number | undefined, retryAfterSec?: number): number {
  if (status === 429) {
    if (retryAfterSec && retryAfterSec > 0) return Math.min(60, Math.max(1, Math.ceil(retryAfterSec / 60)));
    return 15;
  }
  return status === 401 || status === 403 || status === 404 ? 15 : 1;
}

export async function askModel(p: ProviderUsage, req: AiRequest): Promise<AiAnswer> {
  const t0 = Date.now();
  const system = req.json ? `${req.system}\nAntwoord met precies één JSON-object, zonder andere tekst.` : req.system;
  try {
    const call = p.env_key === 'GEMINI_API_KEY' ? callGemini : callOpenAiCompatible;
    const text = (await metHerkansing(call, p, { ...req, system })).trim();
    if (!text) throw new Error('leeg antwoord');
    recordUsage(p.model, req.input.length + system.length, text.length);
    laatsteReden.delete(p.model);
    return { text, model: p.model, family: p.family, provider: p.provider, latencyMs: Date.now() - t0 };
  } catch (err) {
    recordUsage(p.model, 0, 0);
    const status = (err as { status?: number }).status;
    const reason =
      status === 429
        ? 'limiet bereikt'
        : status === 401 || status === 403
          ? REDEN_SLEUTEL
          : status === 404
            ? 'model bestaat niet (meer)'
            : (err as Error).name === 'TimeoutError'
              ? 'geen antwoord binnen 45 seconden'
              : status
                ? `fout ${status}`
                : REDEN_VERBINDING;
    // Een limiet of blijvende fout: lang overslaan (bij een limiet zo lang als de dienst vraagt). Een losse storing: 1 minuut.
    const minutes = pauzeMinuten(status, (err as { retryAfterSec?: number }).retryAfterSec);
    laatsteReden.set(p.model, reason);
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
  const actief = all.filter((p) => p.status !== 'geen sleutel' && p.status !== 'uit');
  const redenen = actief.map((p) => laatsteReden.get(p.model));
  if (redenen.length > 0 && redenen.every((r) => r === REDEN_SLEUTEL)) {
    return 'Geen enkele sleutel werd geaccepteerd. Controleer de sleutels in het bestand .env en start Hey Lola opnieuw.';
  }
  if (redenen.length > 0 && redenen.every((r) => r === REDEN_VERBINDING)) {
    return 'Er is geen verbinding met de AI-diensten. Controleer je internet en probeer opnieuw.';
  }
  return 'Alle gekoppelde AI\'s zijn nu op pauze of aan hun limiet. Probeer het later opnieuw.';
}
