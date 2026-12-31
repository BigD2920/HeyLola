import crypto from 'node:crypto';
import { db } from './db.ts';

/**
 * Gsm koppelen: op de pc vraag je een eenmalige code van 6 cijfers. De gsm stuurt die
 * code naar de server en krijgt een eigen sleutel terug. Zonder geldige sleutel weigert
 * de server elk verzoek van buiten deze pc, ook de noodstop.
 */
export const CODE_GELDIG_MS = 5 * 60_000;
export const MAX_FOUTE_CODES = 5;
export const PAUZE_MS = 15 * 60_000;

export function isLokaalAdres(adres: string | undefined): boolean {
  if (!adres) return false;
  const a = adres.startsWith('::ffff:') ? adres.slice(7) : adres;
  return a === '127.0.0.1' || a === '::1';
}

/** Leest de sleutel van een gsm uit de kopjes: Bearer-token of het koekje lola_gsm. */
export function sleutelUitVerzoek(koppen: { authorization?: string; cookie?: string }): string | null {
  const auth = koppen.authorization;
  if (auth?.startsWith('Bearer ')) {
    const s = auth.slice(7).trim();
    if (s) return s;
  }
  for (const deel of (koppen.cookie || '').split(';')) {
    const [naam, ...rest] = deel.trim().split('=');
    if (naam === 'lola_gsm') {
      try {
        return decodeURIComponent(rest.join('=')) || null;
      } catch {
        return null;
      }
    }
  }
  return null;
}

export function hashSleutel(sleutel: string): string {
  return crypto.createHash('sha256').update(sleutel).digest('hex');
}

let actieveCode: { code: string; verloopt: number } | null = null;
let fouten = 0;
let pauzeTot = 0;

export function resetKoppelState(): void {
  actieveCode = null;
  fouten = 0;
  pauzeTot = 0;
}

export function maakCode(nu = Date.now()): string {
  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
  actieveCode = { code, verloopt: nu + CODE_GELDIG_MS };
  return code;
}

function codeGelijk(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

export type KoppelUitkomst =
  | { ok: true; naam: string; sleutel: string }
  | { ok: false; soort: 'pauze' | 'fout'; bericht: string };

export function koppel(invoerCode: unknown, invoerNaam: unknown, nu = Date.now()): KoppelUitkomst {
  if (pauzeTot > nu) {
    const min = Math.ceil((pauzeTot - nu) / 60_000);
    return { ok: false, soort: 'pauze', bericht: `Te veel foute codes. Probeer het over ${min} minuten opnieuw.` };
  }
  if (pauzeTot && pauzeTot <= nu) {
    pauzeTot = 0;
    fouten = 0;
  }
  const code = typeof invoerCode === 'string' ? invoerCode.trim() : '';
  const klopt =
    actieveCode !== null && actieveCode.verloopt > nu && /^\d{6}$/.test(code) && codeGelijk(code, actieveCode.code);
  if (!klopt) {
    fouten += 1;
    if (fouten >= MAX_FOUTE_CODES) {
      fouten = 0;
      pauzeTot = nu + PAUZE_MS;
      actieveCode = null;
      return { ok: false, soort: 'pauze', bericht: 'Te veel foute codes. Een kwartier geen nieuwe pogingen.' };
    }
    return {
      ok: false,
      soort: 'fout',
      bericht:
        actieveCode && actieveCode.verloopt > nu
          ? 'De code klopt niet.'
          : 'De code is verlopen. Vraag op de pc een nieuwe code.',
    };
  }
  actieveCode = null;
  fouten = 0;
  const naam = (typeof invoerNaam === 'string' ? invoerNaam.trim() : '').slice(0, 40) || 'Gsm';
  const sleutel = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT INTO gsm_sleutels (naam, hash, gemaakt) VALUES (?, ?, ?)').run(
    naam,
    hashSleutel(sleutel),
    new Date(nu).toISOString()
  );
  return { ok: true, naam, sleutel };
}

export function isGeldigeSleutel(sleutel: string | null, nu = Date.now()): boolean {
  if (!sleutel) return false;
  const rij = db.prepare('SELECT id FROM gsm_sleutels WHERE hash = ? AND ingetrokken IS NULL').get(
    hashSleutel(sleutel)
  ) as { id: number } | undefined;
  if (!rij) return false;
  db.prepare('UPDATE gsm_sleutels SET laatst_gezien = ? WHERE id = ?').run(new Date(nu).toISOString(), rij.id);
  return true;
}

export interface GsmSleutel {
  id: number;
  naam: string;
  gemaakt: string;
  laatst_gezien: string | null;
}

export function lijstSleutels(): GsmSleutel[] {
  return db
    .prepare('SELECT id, naam, gemaakt, laatst_gezien FROM gsm_sleutels WHERE ingetrokken IS NULL ORDER BY id DESC')
    .all() as unknown as GsmSleutel[];
}

export function trekSleutelIn(id: number, nu = Date.now()): boolean {
  if (!Number.isInteger(id) || id <= 0) return false;
  const r = db
    .prepare('UPDATE gsm_sleutels SET ingetrokken = ? WHERE id = ? AND ingetrokken IS NULL')
    .run(new Date(nu).toISOString(), id);
  return Number(r.changes) > 0;
}

/** Kleine koppelpagina voor de gsm. Zonder code doet ze niets. */
export function gsmPagina(): string {
  return `<!doctype html>
<html lang="nl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Hey Lola · gsm koppelen</title>
<style>body{font-family:system-ui,sans-serif;background:#12141a;color:#e8eaf0;margin:0;padding:24px;line-height:1.5}
main{max-width:420px;margin:0 auto}h1{font-size:1.4rem}label{display:block;margin:16px 0 4px}
input{width:100%;box-sizing:border-box;font-size:1.3rem;padding:10px;border-radius:10px;border:1px solid #3a3f4d;background:#1c1f28;color:#e8eaf0}
button{margin-top:18px;width:100%;font-size:1.05rem;padding:12px;border-radius:10px;border:0;background:#2dd4bf;color:#08221f;font-weight:700}
#melding{margin-top:14px;color:#fca5a5}p.klein{color:#9aa1b2;font-size:.9rem}</style></head>
<body><main><h1>Hey Lola · gsm koppelen</h1>
<p>Vraag op de pc een code: Instellingen → 9. Algemeen → Gsm → Koppel gsm.</p>
<label for="code">Code van 6 cijfers</label><input id="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="000000">
<label for="naam">Naam van deze gsm (mag leeg)</label><input id="naam" maxlength="40" placeholder="Mijn gsm">
<button id="knop" type="button">Koppelen</button><div id="melding" role="alert"></div>
<p class="klein">Alleen op je eigen wifi. Zonder koppeling antwoordt Lola op deze gsm niets.</p></main>
<script>
document.getElementById('knop').onclick = async () => {
  const melding = document.getElementById('melding'); melding.textContent = '';
  const knop = document.getElementById('knop'); knop.disabled = true;
  try {
    const r = await fetch('/api/gsm/koppel', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: document.getElementById('code').value, naam: document.getElementById('naam').value }) });
    const d = await r.json().catch(() => ({}));
    if (r.ok) { location.href = '/'; return; }
    melding.textContent = d.error || 'Koppelen lukte niet.';
  } catch { melding.textContent = 'Geen verbinding met Lola.'; }
  knop.disabled = false;
};
</script></body></html>`;
}
