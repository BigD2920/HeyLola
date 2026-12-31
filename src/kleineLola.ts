import type { MeekijkenGegevens } from './types';
import { maakMeekijkenLijst } from './meekijken';

/**
 * Kleine Lola op het bureaublad (stap 11). Geen eigen programma en geen installatie:
 * het gebruikt het kleine venster dat Chrome en Edge kunnen openen
 * (Document Picture-in-Picture). Het blijft boven andere vensters staan en toont
 * alleen wat echt gebeurd is: dezelfde gegevens als Meekijken. Het keurt niets goed.
 */
export interface KleineLolaStand {
  titel: string;
  regels: string[];
  kleur: 'rust' | 'werk' | 'rood';
}

export function escapeer(tekst: string): string {
  return tekst
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function kort(tekst: string, max = 46): string {
  const schoon = tekst.replace(/\s+/g, ' ').trim();
  return schoon.length <= max ? schoon : `${schoon.slice(0, max).replace(/\s+\S*$/, '')}…`;
}

export function kleineLolaStand(gegevens: MeekijkenGegevens, killSwitch: boolean, nu: Date = new Date(), openGoedkeuringen = 0): KleineLolaStand {
  if (killSwitch) {
    return { titel: 'Noodstop actief', regels: ['Lola doet niets tot je de noodstop uitzet.'], kleur: 'rood' };
  }
  const lijst = maakMeekijkenLijst(gegevens.taken, gegevens.limieten, nu);
  // Een kaart 'Taak uitdelen' heeft nog geen taakrij; tel daarom ook de open goedkeuringen.
  const wacht = Math.max(lijst.wachtOpGebruiker.length, openGoedkeuringen);
  const actief = lijst.taken.filter((r) => r.stand === 'bezig' || r.stand === 'nakijken');
  const wachtrij = lijst.taken.filter((r) => r.stand === 'klaargezet');

  const regels: string[] = [];
  if (wacht > 0) {
    regels.push(`Wacht op jouw ja: ${wacht} ${wacht === 1 ? 'taak' : 'taken'}`);
  }
  if (actief.length > 0) {
    regels.push(`Aan het werk: ${actief.length}`);
    const eerste = actief[0];
    regels.push(`${eerste.uitvoerder ?? 'nog geen uitvoerder'} · ${kort(eerste.opdracht)}`);
  } else if (wachtrij.length > 0) {
    regels.push(`In de wachtrij: ${wachtrij.length}`);
  }
  if (wacht === 0 && actief.length === 0 && wachtrij.length === 0) {
    regels.push('Lola is rustig.');
  }
  const titel = wacht > 0 ? 'Lola wacht op jou' : actief.length > 0 ? 'Lola werkt' : 'Lola';
  const kleur: KleineLolaStand['kleur'] = wacht > 0 || actief.length > 0 ? 'werk' : 'rust';
  return { titel, regels: regels.slice(0, 3), kleur };
}

export function kleineLolaInhoud(stand: KleineLolaStand): string {
  const kleur = stand.kleur === 'rood' ? '#f87171' : stand.kleur === 'werk' ? '#2dd4bf' : '#9aa1b2';
  const regels = stand.regels.map((r) => `<div class="regel">${escapeer(r)}</div>`).join('');
  return `<div class="kop" style="border-color:${kleur}"><span class="hond" aria-hidden="true">🐶</span><span class="titel">${escapeer(stand.titel)}</span></div>${regels}`;
}

export function kleineLolaDocument(): string {
  return `<!doctype html><html lang="nl"><head><meta charset="utf-8"><title>Kleine Lola</title>
<style>
html,body{margin:0;height:100%;background:#12141a;color:#e8eaf0;font-family:system-ui,sans-serif;overflow:hidden}
#kleine-lola{box-sizing:border-box;height:100%;padding:12px 14px;display:flex;flex-direction:column;gap:6px}
.kop{display:flex;align-items:center;gap:8px;font-weight:700;font-size:1rem;padding-bottom:7px;border-bottom:2px solid #9aa1b2}
.hond{font-size:1.4rem;line-height:1}
.regel{font-size:.9rem;line-height:1.35;color:#cbd2e0}
</style></head><body><div id="kleine-lola" role="status" aria-live="polite"></div></body></html>`;
}

export function pipMogelijk(obj: unknown): boolean {
  if (typeof obj !== 'object' || obj === null) return false;
  return typeof (obj as { requestWindow?: unknown }).requestWindow === 'function';
}

interface PipVenster extends Window {
  document: Document;
}

export type OpenUitkomst = { ok: true; sluit: () => void } | { ok: false; fout: string };

export const PIP_NIET_MOGELIJK = 'Deze browser kan geen klein venster openen. Gebruik Chrome of Edge.';

/** Opent het kleine venster en houdt het bij met de echte stand van Lola. */
export async function openKleineLola(): Promise<OpenUitkomst> {
  const dpip = (window as unknown as { documentPictureInPicture?: { requestWindow?: (o: { width: number; height: number }) => Promise<PipVenster> } })
    .documentPictureInPicture;
  if (!dpip || !pipMogelijk(dpip) || typeof dpip.requestWindow !== 'function') {
    return { ok: false, fout: PIP_NIET_MOGELIJK };
  }
  let pip: PipVenster;
  try {
    pip = await dpip.requestWindow({ width: 300, height: 190 });
  } catch {
    return { ok: false, fout: 'Het kleine venster kon niet openen.' };
  }
  pip.document.write(kleineLolaDocument());
  pip.document.close();

  const toon = (stand: KleineLolaStand) => {
    const el = pip.document.getElementById('kleine-lola');
    if (el) el.innerHTML = kleineLolaInhoud(stand);
  };
  const ververs = async () => {
    try {
      const [statusRes, meekijkenRes, okRes] = await Promise.all([fetch('/api/status'), fetch('/api/meekijken'), fetch('/api/approvals')]);
      if (!statusRes.ok || !meekijkenRes.ok || !okRes.ok) throw new Error('geen antwoord');
      const status = (await statusRes.json()) as { killSwitch?: boolean };
      const gegevens = (await meekijkenRes.json()) as MeekijkenGegevens;
      const { approvals = [] } = (await okRes.json()) as { approvals?: { status: string }[] };
      const open = approvals.filter((a) => a.status === 'pending').length;
      toon(kleineLolaStand(gegevens, Boolean(status.killSwitch), new Date(), open));
    } catch {
      toon({ titel: 'Geen verbinding', regels: ['Lola is even niet bereikbaar.'], kleur: 'rood' });
    }
  };
  // Eerst de timer en de sluit-luisteraar, zodat snel sluiten geen timer achterlaat.
  const timer = setInterval(ververs, 3000);
  const stop = () => clearInterval(timer);
  pip.addEventListener('pagehide', stop);
  await ververs();
  return { ok: true, sluit: () => { stop(); pip.close(); } };
}
