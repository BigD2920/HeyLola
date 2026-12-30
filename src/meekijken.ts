import type {
  ManagerSeatStatus,
  MeekijkOverzicht,
  MeekijkStand,
  MeekijkTaak,
  MeekijkTaakRij,
  MeekijkZonderVerbruik,
  ProviderUsage,
} from './types';

/**
 * Stap 7: Meekijken. Alleen vormgeven van echte gegevens: de tabel `taken` en de
 * limieten. Geen AI-aanroep en geen verzonnen regels. Later komen er andere
 * weergaven op dezelfde gegevens.
 */

export const MEEKIJK_STAND_LABEL: Record<MeekijkStand, string> = {
  klaargezet: 'Klaargezet',
  'wacht-op-ja': 'Wacht op jou',
  bezig: 'Bezig',
  nakijken: 'Wordt nagekeken',
  klaar: 'Klaar',
  mislukt: 'Mislukt',
  gestopt: 'Gestopt',
};

const VOLGORDE: Record<MeekijkStand, number> = {
  'wacht-op-ja': 0,
  bezig: 1,
  nakijken: 2,
  klaargezet: 3,
  mislukt: 4,
  gestopt: 5,
  klaar: 6,
};

export function duurTekst(ms: number): string {
  const seconden = Math.max(0, Math.round(ms / 1000));
  if (seconden < 60) return `${seconden} sec`;
  const minuten = Math.floor(seconden / 60);
  if (minuten < 60) return `${minuten} min`;
  const uren = Math.floor(minuten / 60);
  if (uren < 24) return `${uren} u`;
  return `${Math.floor(uren / 24)} d`;
}

/** Herkent de vragen waarop Lola zonder AI-aanroep antwoordt uit dezelfde gegevens. */
export function isMeekijkVraag(tekst: string): boolean {
  return /\b(wie doet wat|wie werkt waaraan|waar wacht (je|u) op)\b/i.test(tekst);
}

function sindsMs(taak: MeekijkTaak, nu: Date): number {
  const ts = taak.stand === 'klaargezet' || taak.stand === 'wacht-op-ja' ? taak.gemaakt : taak.gewijzigd;
  const t = Date.parse(ts);
  return Number.isFinite(t) ? Math.max(0, nu.getTime() - t) : 0;
}

export function bouwMeekijken(
  taken: MeekijkTaak[],
  providers: ProviderUsage[],
  managers: ManagerSeatStatus[],
  nu: Date = new Date()
): MeekijkOverzicht {
  const rijen: MeekijkTaakRij[] = taken.map((t) => ({
    id: t.id,
    opdracht: t.opdracht,
    uitvoerder: t.uitvoerder,
    nakijker: t.nakijker,
    stand: t.stand,
    standLabel: MEEKIJK_STAND_LABEL[t.stand] ?? t.stand,
    sindsMs: sindsMs(t, nu),
  }));
  rijen.sort((a, b) => VOLGORDE[a.stand] - VOLGORDE[b.stand] || b.sindsMs - a.sindsMs);

  const zonderVerbruik: MeekijkZonderVerbruik[] = [];
  for (const p of providers) {
    if (p.status === 'cooldown' && p.cooldown_until && Date.parse(p.cooldown_until) > nu.getTime()) {
      zonderVerbruik.push({ naam: p.model, reden: 'pauze', tot: p.cooldown_until });
    } else if (p.status === 'limiet bereikt') {
      zonderVerbruik.push({ naam: p.model, reden: 'limiet', tot: null });
    }
  }
  for (const m of managers) {
    if (m.cooldownTot && Date.parse(m.cooldownTot) > nu.getTime()) {
      zonderVerbruik.push({ naam: m.primaryName, reden: 'pauze', tot: m.cooldownTot });
    }
  }

  return {
    wachtOpJou: rijen.filter((r) => r.stand === 'wacht-op-ja'),
    taken: rijen,
    zonderVerbruik,
  };
}

function kort(tekst: string, max = 60): string {
  const schoon = tekst.replace(/\s+/g, ' ').trim();
  return schoon.length > max ? schoon.slice(0, max - 1).trimEnd() + '…' : schoon;
}

function totTekst(tot: string | null): string {
  if (!tot) return '';
  const datum = new Date(tot);
  if (Number.isNaN(datum.getTime())) return '';
  return ` tot ${datum.toLocaleTimeString('nl-BE', { hour: '2-digit', minute: '2-digit' })}`;
}

/** Antwoord in hoogstens drie zinnen, uit dezelfde gegevens, zonder AI-aanroep. */
export function meekijkenZin(overzicht: MeekijkOverzicht): string {
  const zinnen: string[] = [];
  const bezig = overzicht.taken.filter((r) => r.stand === 'bezig');
  const nakijken = overzicht.taken.filter((r) => r.stand === 'nakijken');

  if (bezig.length > 0) {
    const stukken = bezig
      .slice(0, 3)
      .map((r) => `${r.uitvoerder ?? 'Nog niemand'} werkt aan "${kort(r.opdracht)}" (${duurTekst(r.sindsMs)} bezig)`);
    zinnen.push(
      `${stukken.join('; ')}${bezig.length > 3 ? `; en nog ${bezig.length - 3} andere` : ''}.`
    );
  } else if (nakijken.length > 0) {
    zinnen.push(
      `Er is nu niemand aan het werk; ${nakijken.length === 1 ? 'één taak wordt nagekeken' : `${nakijken.length} taken worden nagekeken`}.`
    );
  } else {
    zinnen.push('Er is nu geen AI aan het werk.');
  }

  const wacht = overzicht.wachtOpJou;
  if (wacht.length > 0) {
    zinnen.push(
      `Op jou ${wacht.length === 1 ? 'wacht' : 'wachten'} ${wacht.length} ${wacht.length === 1 ? 'taak' : 'taken'}: ${wacht
        .slice(0, 3)
        .map((r) => `"${kort(r.opdracht)}"`)
        .join(', ')}${wacht.length > 3 ? ', en meer' : ''}.`
    );
  } else {
    zinnen.push('Er wacht niets op jou.');
  }

  if (overzicht.zonderVerbruik.length > 0) {
    const stukken = overzicht.zonderVerbruik
      .slice(0, 4)
      .map((z) => `${z.naam} (${z.reden === 'limiet' ? 'daglimiet bereikt' : `pauze${totTekst(z.tot)}`})`);
    zinnen.push(
      `Zonder verbruik: ${stukken.join(', ')}${overzicht.zonderVerbruik.length > 4 ? ', en meer' : ''}.`
    );
  } else {
    zinnen.push('Iedereen heeft nog verbruik.');
  }

  return zinnen.slice(0, 3).join(' ');
}
