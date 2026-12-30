import type { MeekijkenLimiet, Taak, TaakStand } from './types';

export type { MeekijkenLimiet } from './types';

export interface MeekijkenRegel {
  id: string;
  opdracht: string;
  uitvoerder: string | null;
  nakijker: string | null;
  stand: TaakStand;
  standLabel: string;
  pogingen: number;
  gemaakt: string;
  gewijzigd: string;
  duurMs: number;
  duurTekst: string;
  bewijs: string | null;
  opGebruiker: boolean;
}

export interface MeekijkenLijst {
  taken: MeekijkenRegel[];
  wachtOpGebruiker: MeekijkenRegel[];
  limieten: MeekijkenLimiet[];
  zonderVerbruik: MeekijkenLimiet[];
  leeg: boolean;
}

export type VraagWorkflow = 'wie' | 'waar';

const STAND_LABEL: Record<TaakStand, string> = {
  klaargezet: 'Klaargezet',
  'wacht-op-ja': 'Wacht op jouw ja',
  bezig: 'Bezig',
  nakijken: 'Nakijken',
  klaar: 'Klaar',
  mislukt: 'Mislukt',
  gestopt: 'Gestopt',
};

const STAND_VOLGOROOT: Record<TaakStand, number> = {
  'wacht-op-ja': 0,
  bezig: 1,
  nakijken: 2,
  klaargezet: 3,
  mislukt: 4,
  gestopt: 5,
  klaar: 6,
};

function formatDuur(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return 'onbekend';
  if (ms < 60_000) return 'minder dan een minuut';
  const minuten = Math.floor(ms / 60_000);
  if (minuten < 60) return `${minuten} minu${minuten === 1 ? 'et' : 'uten'}`;
  const uren = Math.floor(minuten / 60);
  if (uren < 24) {
    const rest = minuten % 60;
    return rest === 0 ? `${uren} uur` : `${uren} uur ${rest} min`;
  }
  const dagen = Math.floor(uren / 24);
  const restUren = uren % 24;
  return restUren === 0 ? `${dagen} dag${dagen === 1 ? '' : 'en'}` : `${dagen} dagen ${restUren} uur`;
}

function maakLimiet(limiet: MeekijkenLimiet): MeekijkenLimiet {
  const maximum =
    limiet.maximum !== null && Number.isFinite(limiet.maximum)
      ? Math.max(0, Math.trunc(limiet.maximum))
      : null;
  const verbruik = Number.isFinite(limiet.verbruik) ? Math.max(0, Math.trunc(limiet.verbruik)) : 0;
  const zonderVerbruik =
    limiet.toestand === 'op-daglimiet' ||
    limiet.toestand === 'op-pauze' ||
    (maximum !== null && maximum > 0 && verbruik >= maximum) ||
    Boolean(limiet.zonderVerbruik);
  return {
    naam: limiet.naam,
    toestand: limiet.toestand,
    verbruik,
    maximum,
    tot: limiet.tot ?? null,
    zonderVerbruik,
  };
}

function maakRegel(taak: Taak, nu: Date): MeekijkenRegel {
  const gewijzigdMs = Date.parse(taak.gewijzigd);
  const geldig = Number.isFinite(gewijzigdMs);
  const duurMs = geldig ? Math.max(0, nu.getTime() - gewijzigdMs) : 0;
  return {
    id: taak.id,
    opdracht: taak.opdracht,
    uitvoerder: taak.uitvoerder,
    nakijker: taak.nakijker,
    stand: taak.stand,
    standLabel: STAND_LABEL[taak.stand] ?? taak.stand,
    pogingen: taak.pogingen,
    gemaakt: taak.gemaakt,
    gewijzigd: taak.gewijzigd,
    duurMs,
    duurTekst: geldig ? formatDuur(duurMs) : 'onbekend',
    bewijs: taak.bewijs,
    opGebruiker: taak.stand === 'wacht-op-ja',
  };
}

function vergelijkRegels(a: MeekijkenRegel, b: MeekijkenRegel): number {
  const doorStand = STAND_VOLGOROOT[a.stand] - STAND_VOLGOROOT[b.stand];
  if (doorStand !== 0) return doorStand;
  const tijdA = Date.parse(a.gewijzigd);
  const tijdB = Date.parse(b.gewijzigd);
  const waardeA = Number.isFinite(tijdA) ? tijdA : 0;
  const waardeB = Number.isFinite(tijdB) ? tijdB : 0;
  return waardeB - waardeA;
}

export function maakMeekijkenLijst(
  taken: readonly Taak[],
  limieten: readonly MeekijkenLimiet[],
  nu: Date = new Date(),
): MeekijkenLijst {
  const regels = [...taken].map((taak) => maakRegel(taak, nu)).sort(vergelijkRegels);
  const alleLimieten = limieten
    .map(maakLimiet)
    .sort((a, b) => Number(b.zonderVerbruik) - Number(a.zonderVerbruik) || a.naam.localeCompare(b.naam, 'nl'));
  return {
    taken: regels,
    wachtOpGebruiker: regels.filter((regel) => regel.stand === 'wacht-op-ja'),
    limieten: alleLimieten,
    zonderVerbruik: alleLimieten.filter((limiet) => limiet.zonderVerbruik),
    leeg: regels.length === 0 && alleLimieten.length === 0,
  };
}

function korteOpdracht(opdracht: string, max = 120): string {
  const tekst = opdracht
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[.!?]+/g, '');
  if (tekst.length <= max) return tekst;
  return `${tekst.slice(0, max).replace(/\s+\S*$/, '')}…`;
}

function formatTijd(tijd: Date): string {
  if (Number.isNaN(tijd.getTime())) return 'op een onbekend tijdstip';
  return tijd.toLocaleString('nl-BE', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function beschrijfWachten(wachten: MeekijkenRegel[]): string {
  if (wachten.length === 1) {
    const regel = wachten[0];
    return `Er wacht 1 taak op jouw ja: ${korteOpdracht(regel.opdracht)} (${regel.uitvoerder ?? 'nog geen uitvoerder'}).`;
  }
  const voorbeeld = wachten
    .slice(0, 2)
    .map((regel) => `${korteOpdracht(regel.opdracht)} (${regel.uitvoerder ?? 'nog geen uitvoerder'})`)
    .join(' en ');
  return `Er wachten ${wachten.length} taken op jouw ja, bijvoorbeeld ${voorbeeld}.`;
}

function korteWerkzaamheid(regels: MeekijkenRegel[], max = 3): string {
  const delen = regels
    .slice(0, max)
    .map((regel) => `${regel.uitvoerder ?? 'nog geen uitvoerder'} op ${korteOpdracht(regel.opdracht, 80)}`);
  const rest = regels.length - Math.min(regels.length, max);
  return `${delen.join('; ')}${rest > 0 ? `; en nog ${rest}` : ''}`;
}

function korteTaken(regels: MeekijkenRegel[], max = 3): string {
  const delen = regels.slice(0, max).map((regel) => korteOpdracht(regel.opdracht, 80));
  const rest = regels.length - Math.min(regels.length, max);
  return `${delen.join('; ')}${rest > 0 ? `; en nog ${rest}` : ''}`;
}

export function maakAntwoord(lijst: MeekijkenLijst, vraag: VraagWorkflow = 'wie'): string {
  const zinnen: string[] = [];
  const wachten = lijst.wachtOpGebruiker;
  const actief = lijst.taken.filter((regel) => regel.stand === 'bezig' || regel.stand === 'nakijken');
  const inWachtrij = lijst.taken.filter((regel) => regel.stand === 'klaargezet');
  const afgerond = lijst.taken.filter((regel) =>
    ['klaar', 'mislukt', 'gestopt'].includes(regel.stand)
  );
  const zonder = lijst.zonderVerbruik;

  zinnen.push(wachten.length > 0 ? beschrijfWachten(wachten) : 'Er wacht niets op jouw ja.');

  if (vraag === 'waar') {
    if (lijst.taken.length === 0) {
      zinnen.push('Er staat geen taak in de tabel.');
    } else if (zonder.length > 0) {
      const namen = zonder
        .slice(0, 3)
        .map((limiet) => limiet.naam)
        .join(', ');
      const rest = zonder.length - Math.min(zonder.length, 3);
      const tijden = zonder
        .map((limiet) => (limiet.tot ? Date.parse(limiet.tot) : Number.NaN))
        .filter((tijd) => Number.isFinite(tijd));
      const eerst = tijden.length > 0 ? new Date(Math.min(...tijden)) : null;
      const wie = rest > 0 ? `${namen} en nog ${rest}` : namen;
      zinnen.push(
        `${wie} ${zonder.length === 1 ? 'zit' : 'zitten'} zonder verbruik${
          eerst ? `, de eerstvolgende gratis om ${formatTijd(eerst)}` : ''
        }.`
      );
    }
  } else if (actief.length > 0) {
    zinnen.push(`Aan het werk: ${korteWerkzaamheid(actief)}.`);
  } else if (inWachtrij.length > 0) {
    zinnen.push(`In de wachtrij: ${korteTaken(inWachtrij)}.`);
  } else if (lijst.taken.length === 0) {
    zinnen.push('Er staat geen taak in de tabel.');
  } else if (afgerond.length > 0) {
    zinnen.push(`Afgerond: ${korteWerkzaamheid(afgerond)}.`);
  } else {
    zinnen.push('Er is niets bezig of in de wachtrij.');
  }

  if (zonder.length > 0) {
    const namen = zonder
      .slice(0, 3)
      .map((limiet) => limiet.naam)
      .join(', ');
    const rest = zonder.length - Math.min(zonder.length, 3);
    const tijden = zonder
      .map((limiet) => (limiet.tot ? Date.parse(limiet.tot) : Number.NaN))
      .filter((tijd) => Number.isFinite(tijd));
    const eerst = tijden.length > 0 ? new Date(Math.min(...tijden)) : null;
    const wie = rest > 0 ? `${namen} en nog ${rest}` : namen;
    zinnen.push(
      `${wie} ${zonder.length === 1 ? 'zit' : 'zitten'} zonder verbruik${
        eerst ? `, de eerstvolgende gratis om ${formatTijd(eerst)}` : ''
      }.`
    );
  }

  return zinnen.slice(0, 3).join(' ');
}

export function formatLimiet(limiet: MeekijkenLimiet, nu: Date = new Date()): string {
  const toestand =
    limiet.toestand === 'op-daglimiet'
      ? 'op de daglimiet'
      : limiet.toestand === 'op-pauze'
        ? 'op pauze'
        : limiet.toestand === 'geen-sleutel'
          ? 'zonder sleutel'
          : limiet.toestand === 'uit'
            ? 'uit'
            : 'beschikbaar';
  const verbruik = limiet.maximum !== null ? `${limiet.verbruik} van ${limiet.maximum}` : `${limiet.verbruik}`;
  if (!limiet.zonderVerbruik) return `${limiet.naam} staat ${toestand} (${verbruik}).`;
  const tot = limiet.tot ? formatTijd(new Date(limiet.tot)) : 'tot een onbekend tijdstip';
  return `${limiet.naam} zit zonder verbruik: ${toestand} (${verbruik}), ${tot}.`;
}
