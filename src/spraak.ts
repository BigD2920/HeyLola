import { kiesStem, type BrowserStem, type StemKeuze } from './stemmen';
import { matchWake } from './wakeWord';

export type SpraakActie = 'negeer' | 'zwijg' | 'behandel';

export interface SpraakBeslissing {
  actie: SpraakActie;
  tekst: string;
  waakwoord: boolean;
}

const STOPWOORDEN = new Set(['stop', 'stil', 'stoppen', 'pauze', 'pauzeer', 'hou op', 'stop lola', 'stil lola']);

function schoon(tekst: unknown): string {
  return typeof tekst === 'string' ? tekst.trim() : '';
}

function normaliseer(tekst: string): string {
  return tekst
    .toLowerCase()
    .replace(/[.,!?;:'"()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Moet Lola haar voorlezen meteen stoppen? Ja als ze praat en er klinkt spraak. */
export function moetZwijgen(lolaPraat: boolean, herkend: string): boolean {
  return lolaPraat && schoon(herkend).length > 0;
}

/** Is dit een kort bevel om te stoppen, zoals "stop" of "stil"? */
export function isStopOpdracht(herkend: string): boolean {
  return STOPWOORDEN.has(normaliseer(herkend));
}

/**
 * Bepaalt wat er met een herkende zin gebeurt.
 * - Terwijl Lola praat: elke spraak laat haar zwijgen. Alleen het waakwoord of "stop"
 *   mag daarna nog iets doen; de rest wordt niet als vraag verstuurd (Lola hoort zichzelf).
 * - Terwijl Lola stil is: "Hey Lola" en gewone spraak worden behandeld.
 */
export function beslisHerkenning(herkend: string, lolaPraat: boolean): SpraakBeslissing {
  const tekst = schoon(herkend);
  if (!tekst) return { actie: 'negeer', tekst: '', waakwoord: false };

  const waak = matchWake(tekst);

  if (!lolaPraat) {
    if (waak) return { actie: 'behandel', tekst: waak.rest, waakwoord: true };
    return { actie: 'behandel', tekst, waakwoord: false };
  }

  if (moetZwijgen(lolaPraat, tekst) && isStopOpdracht(tekst)) {
    return { actie: 'zwijg', tekst: '', waakwoord: false };
  }
  if (waak) {
    return { actie: 'zwijg', tekst: waak.rest, waakwoord: true };
  }
  return { actie: 'zwijg', tekst: '', waakwoord: false };
}

/** Geeft de melding voor de gebruiker bij een microfoonfout, of null als het geen echte fout is. */
export function beslisMicrofoonFout(fout: string | null | undefined): string | null {
  const code = schoon(fout);
  if (code === 'no-speech' || code === 'aborted') return null;
  if (code === 'not-allowed' || code === 'service-not-allowed') {
    return 'Microfoon geweigerd. Geef toestemming in je browser of typ je vraag.';
  }
  if (code === 'audio-capture' || code === 'microfoon-weg') {
    return 'Geen microfoon gevonden. Sluit er een aan of typ je vraag.';
  }
  return 'Microfoon niet bereikbaar. Controleer je browsertoestemming of typ je vraag.';
}

/** Kiest de bewaarde stem, of een veilige vervanger als die stem verdwenen is. */
export function kiesSpraakStem(stemmen: BrowserStem[], bewaardeId: string | null | undefined): StemKeuze {
  return kiesStem(stemmen, bewaardeId);
}
