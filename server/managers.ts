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
export const ANTIGRAVITY_ARGUMENTEN = ['--sandbox', '--disable-slash-commands', '--output-format', 'text', '--print'] as const;
export const MANAGER_TIJDSLIMIET_MS = 90_000;
export const MANAGER_DAGMAXIMUM_STANDAARD = 10;
export const MANAGER_MAXIMUM_MAX = 10_000;

export type ManagerId = 'claude' | 'antigravity';
export type ManagerBron = ManagerId | 'gratis';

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
  bron?: ManagerBron;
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

export function antigravityProgrammaOpties(commando = 'agy') {
  return { commando, vasteArgumenten: [...ANTIGRAVITY_ARGUMENTEN] };
}

export function maakAntigravityProgramma(commando = 'agy'): Programma {
  return maakProgramma({ id: 'antigravity', ...antigravityProgrammaOpties(commando) });
}

function normaliseerMaximum(gegeven: number | undefined): number {
  if (typeof gegeven !== 'number' || !Number.isFinite(gegeven) || gegeven < 1) return MANAGER_DAGMAXIMUM_STANDAARD;
  return Math.min(MANAGER_MAXIMUM_MAX, Math.trunc(gegeven));
}

export function claudeMetVallback(
  stoel: 1 | 2,
  actie: 'plan' | 'controle',
  input: string,
  systeem: string,
  opties: ManagerOpties,
): Promise<ManagerUitkomst> {
  return managerMetVallback('claude', stoel, actie, input, systeem, opties);
}

export function antigravityMetVallback(
  stoel: 1 | 2,
  actie: 'plan' | 'controle',
  input: string,
  systeem: string,
  opties: ManagerOpties,
): Promise<ManagerUitkomst> {
  return managerMetVallback('antigravity', stoel, actie, input, systeem, opties);
}

async function managerMetVallback(
  manager: ManagerId,
  stoel: 1 | 2,
  actie: 'plan' | 'controle',
  input: string,
  systeem: string,
  opties: ManagerOpties,
): Promise<ManagerUitkomst> {
  const nu = opties.nu ?? (() => new Date());
  const begin = Date.now();
  const instellingen = getManagerInstellingen();
  const instelling = instellingen[manager];
  const naam = manager === 'claude' ? 'Claude' : 'Antigravity';
  const maximum = normaliseerMaximum(instelling.dagMaximum);
  const cooldown = managerCooldownTot(manager, nu());
  const programma = opties.programma ?? (manager === 'claude' ? maakClaudeProgramma() : maakAntigravityProgramma());

  const gestopt = (): ManagerUitkomst => ({
    ok: false, invaller: false, duurMs: Date.now() - begin, fout: 'De noodstop staat aan.',
  });
  if (isKillSwitchActive()) return gestopt();
  const valTerug = async (reden: string): Promise<ManagerUitkomst> => {
    if (isKillSwitchActive()) return gestopt();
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
        gebruikt: managerGebruik(manager, nu()),
        maximum,
        cooldownTot: managerCooldownTot(manager, nu()),
      };
    } catch (fout) {
      const melding = fout instanceof Error ? fout.message : String(fout);
      logManagerCall(stoel, 'gratis', true, actie, 'fout', duur, melding, nu());
      return {
        ok: false,
        invaller: true,
        duurMs: duur,
        fout: melding,
        gebruikt: managerGebruik(manager, nu()),
        maximum,
        cooldownTot: managerCooldownTot(manager, nu()),
      };
    }
  };

  if (!instelling.enabled) return valTerug(`${naam} staat uit`);

  if (cooldown) {
    logManagerCall(stoel, manager, false, actie, 'overgeslagen', 0, `limiet tot ${cooldown}`, nu());
    return valTerug(`limiet tot ${cooldown}`);
  }

  if (managerGebruik(manager, nu()) >= maximum) {
    logManagerCall(stoel, manager, false, actie, 'overgeslagen', 0, 'daglimiet bereikt', nu());
    return valTerug('daglimiet bereikt');
  }

  if (!(await programma.beschikbaar())) {
    logManagerCall(stoel, manager, false, actie, 'overgeslagen', 0, 'niet geinstalleerd', nu());
    return valTerug('niet geinstalleerd');
  }

  if (isKillSwitchActive()) return gestopt();
  const reservatie = reserveManager(manager, maximum, nu());
  if (!reservatie.ok) {
    const reden = reservatie.cooldownTot ? `limiet tot ${reservatie.cooldownTot}` : 'daglimiet bereikt';
    logManagerCall(stoel, manager, false, actie, 'overgeslagen', 0, reden, nu());
    return valTerug(reden);
  }

  // De noodstop moet een lopende manager-aanroep echt kunnen afbreken. Een kale
  // AbortController wordt nooit afgebroken; daarom kijken we tijdens de aanroep
  // of de noodstop aan staat en breken we dan af. Zo stopt de knop het werk ook
  // als de manager al bezig is.
  const stop = new AbortController();
  const waker = setInterval(() => {
    if (isKillSwitchActive()) stop.abort();
  }, 250);
  let uit: Uitkomst;
  try {
    const vraag = manager === 'antigravity' ? [systeem, input].join('\n\n') : input;
    uit = await programma.vraag(vraag, {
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

  if (stop.signal.aborted || isKillSwitchActive()) return gestopt();
  if (uit.soort === 'antwoord') {
    logManagerCall(stoel, manager, false, actie, 'ok', duur, null, nu());
    return {
      ok: true,
      tekst: uit.tekst,
      model: manager,
      bron: manager,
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
    setManagerCooldownTot(manager, pause, 'limiet herkend', nu());
    logManagerCall(stoel, manager, false, actie, 'limiet', duur, `limiet tot ${pause}`, nu());
    return valTerug(`limiet tot ${pause}`);
  }

  if (uit.soort === 'gestopt') {
    // De noodstop is geen gewone tegenslag: er mag dan ook geen andere AI
    // inspringen. Het werk stopt en de gebruiker ziet waarom.
    logManagerCall(stoel, manager, false, actie, 'gestopt', duur, 'noodstop');
    return {
      ok: false,
      invaller: false,
      duurMs: duur,
      fout: `De noodstop heeft ${naam} gestopt.`,
      gebruikt: managerGebruik(manager),
      maximum,
      cooldownTot: managerCooldownTot(manager, nu()),
    };
  }

  const melding = uit.soort === 'fout' ? uit.melding : `Het programma stopte met ${uit.soort}.`;
  logManagerCall(stoel, manager, false, actie, 'fout', duur, melding, nu());
  return valTerug(melding);
}

export {
  getManagerInstellingen,
  saveManagerInstellingen,
  saveAntigravityInstellingen,
} from './db.ts';