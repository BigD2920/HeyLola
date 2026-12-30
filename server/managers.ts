import os from 'node:os';
import { maakProgramma } from './programma.ts';
import type { Programma, Uitkomst } from './programma.ts';
import {
  getManagerInstellingen,
  isKillSwitchActive,
  logManagerCall,
  managerCooldownTot,
  managerGebruik,
  reserveManager,
  setManagerCooldownTot,
} from './db.ts';

export const CLAUDE_ARGUMENTEN = ['-p', '--output-format', 'text', '--tools', ''] as const;
export const MANAGER_TIJDSLIMIET_MS = 90_000;
export const MANAGER_DAGMAXIMUM_STANDAARD = 10;
export const MANAGER_MAXIMUM_MAX = 10_000;

export interface ManagerOpties {
  programma?: Programma;
  gratisVraag: (
    tekst: string,
    systeem: string,
  ) => Promise<{ tekst: string; model: string; familie: string }>;
  tijdslimietMs?: number;
  nu?: () => Date;
}

export interface ManagerUitkomst {
  ok: boolean;
  tekst?: string;
  model?: string;
  bron?: 'claude' | 'gratis';
  invaller: boolean;
  duurMs: number;
  fout?: string;
  gebruikt?: number;
  maximum?: number;
  cooldownTot?: string | null;
}

export function claudeProgrammaOpties(commando = 'claude') {
  return { commando, vasteArgumenten: [...CLAUDE_ARGUMENTEN] };
}

export function maakClaudeProgramma(commando = 'claude'): Programma {
  return maakProgramma({ id: 'claude', ...claudeProgrammaOpties(commando) });
}

function normaliseerMaximum(gegeven: number | undefined): number {
  if (typeof gegeven !== 'number' || !Number.isFinite(gegeven) || gegeven < 1) return MANAGER_DAGMAXIMUM_STANDAARD;
  return Math.min(MANAGER_MAXIMUM_MAX, Math.trunc(gegeven));
}

export async function claudeMetVallback(
  stoel: 1 | 2,
  actie: 'plan' | 'controle',
  input: string,
  systeem: string,
  opties: ManagerOpties,
): Promise<ManagerUitkomst> {
  const nu = opties.nu ?? (() => new Date());
  const begin = Date.now();
  const instellingen = getManagerInstellingen();
  const maximum = normaliseerMaximum(instellingen.claude.dagMaximum);
  const cooldown = managerCooldownTot('claude', nu());
  const programma = opties.programma ?? maakClaudeProgramma();

  const valTerug = async (reden: string): Promise<ManagerUitkomst> => {
    const duur = Date.now() - begin;
    try {
      const antwoord = await opties.gratisVraag(input, systeem);
      logManagerCall(stoel, 'gratis', true, actie, 'ok', duur, reden, nu());
      return {
        ok: true,
        tekst: antwoord.tekst,
        model: antwoord.model,
        bron: 'gratis',
        invaller: true,
        duurMs: duur,
        gebruikt: managerGebruik('claude', nu()),
        maximum,
        cooldownTot: managerCooldownTot('claude', nu()),
      };
    } catch (fout) {
      const melding = fout instanceof Error ? fout.message : String(fout);
      logManagerCall(stoel, 'gratis', true, actie, 'fout', duur, melding, nu());
      return {
        ok: false,
        invaller: true,
        duurMs: duur,
        fout: melding,
        gebruikt: managerGebruik('claude', nu()),
        maximum,
        cooldownTot: managerCooldownTot('claude', nu()),
      };
    }
  };

  if (!instellingen.claude.enabled) return valTerug('Claude staat uit');

  if (cooldown) {
    logManagerCall(stoel, 'claude', false, actie, 'overgeslagen', 0, `limiet tot ${cooldown}`, nu());
    return valTerug(`limiet tot ${cooldown}`);
  }

  if (managerGebruik('claude', nu()) >= maximum) {
    logManagerCall(stoel, 'claude', false, actie, 'overgeslagen', 0, 'daglimiet bereikt', nu());
    return valTerug('daglimiet bereikt');
  }

  if (!(await programma.beschikbaar())) {
    logManagerCall(stoel, 'claude', false, actie, 'overgeslagen', 0, 'niet geinstalleerd', nu());
    return valTerug('niet geinstalleerd');
  }

  const reservatie = reserveManager('claude', maximum, nu());
  if (!reservatie.ok) {
    const reden = reservatie.cooldownTot ? `limiet tot ${reservatie.cooldownTot}` : 'daglimiet bereikt';
    logManagerCall(stoel, 'claude', false, actie, 'overgeslagen', 0, reden, nu());
    return valTerug(reden);
  }

  // De noodstop moet een lopende Claude-aanroep echt kunnen afbreken. Een kale
  // AbortController wordt nooit afgebroken; daarom kijken we tijdens de aanroep
  // of de noodstop aan staat en breken we dan af. Zo stopt de knop het werk ook
  // als Claude al bezig is.
  const stop = new AbortController();
  const waker = setInterval(() => {
    if (isKillSwitchActive()) stop.abort();
  }, 250);
  let uit: Uitkomst;
  try {
    uit = await programma.vraag(input, {
      tijdslimietMs: opties.tijdslimietMs ?? MANAGER_TIJDSLIMIET_MS,
      map: os.tmpdir(),
      stop: stop.signal,
    });
  } catch (fout) {
    uit = { soort: 'fout', melding: fout instanceof Error ? fout.message : String(fout) };
  } finally {
    clearInterval(waker);
  }

  const duur = Date.now() - begin;

  if (uit.soort === 'antwoord') {
    logManagerCall(stoel, 'claude', false, actie, 'ok', duur, null, nu());
    return {
      ok: true,
      tekst: uit.tekst,
      model: 'claude',
      bron: 'claude',
      invaller: false,
      duurMs: duur,
      gebruikt: reservatie.gebruikt,
      maximum,
      cooldownTot: null,
    };
  }

  if (uit.soort === 'limiet') {
    const genoemd = uit.tot && !Number.isNaN(Date.parse(uit.tot)) ? uit.tot : null;
    const pause = genoemd && Date.parse(genoemd) > nu().getTime()
      ? genoemd
      : new Date(nu().getTime() + 3_600_000).toISOString();
    setManagerCooldownTot('claude', pause, 'limiet herkend', nu());
    logManagerCall(stoel, 'claude', false, actie, 'limiet', duur, `limiet tot ${pause}`, nu());
    return valTerug(`limiet tot ${pause}`);
  }

  if (uit.soort === 'gestopt') {
    // De noodstop is geen gewone tegenslag: er mag dan ook geen andere AI
    // inspringen. Het werk stopt en de gebruiker ziet waarom.
    logManagerCall(stoel, 'claude', false, actie, 'gestopt', duur, 'noodstop');
    return {
      ok: false,
      invaller: false,
      duurMs: duur,
      fout: 'De noodstop heeft Claude gestopt.',
      gebruikt: managerGebruik('claude'),
      maximum,
      cooldownTot: managerCooldownTot('claude', nu()),
    };
  }

  const melding = uit.soort === 'fout' ? uit.melding : `Het programma stopte met ${uit.soort}.`;
  logManagerCall(stoel, 'claude', false, actie, 'fout', duur, melding, nu());
  return valTerug(melding);
}

export { getManagerInstellingen, saveManagerInstellingen } from './db.ts';