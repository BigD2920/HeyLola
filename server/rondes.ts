export interface RondeStand {
  schakelaar: boolean;
  dag: string;
  rondesVandaag: number;
  laatsteVraag: Date | null;
  bruikbareFamilies: number;
  noodstop: boolean;
  rondeBezig: boolean;
}

export interface RondeBeslissing {
  mag: boolean;
  reden: string;
}

const DAG_START_UUR = 7;
const DAG_EIND_UUR = 23;
const MAX_RONDES_PER_DAG = 3;
const MIN_BRUIKBARE_FAMILIES = 2;
const MIN_NA_VRAAG_MS = 5 * 60_000;

function lokaleDag(nu: Date): string {
  const jaar = String(nu.getFullYear()).padStart(4, '0');
  const maand = String(nu.getMonth() + 1).padStart(2, '0');
  const dag = String(nu.getDate()).padStart(2, '0');
  return `${jaar}-${maand}-${dag}`;
}

function opDag(datum: Date, uur: number, dagenErbij = 0): Date {
  return new Date(datum.getFullYear(), datum.getMonth(), datum.getDate() + dagenErbij, uur, 0, 0, 0);
}

function rondesOpDag(stand: RondeStand, nu: Date): number {
  return stand.dag === lokaleDag(nu) ? stand.rondesVandaag : 0;
}

function binnenTijdvenster(nu: Date): boolean {
  const uur = nu.getHours();
  return uur >= DAG_START_UUR && uur < DAG_EIND_UUR;
}

export function magRonde(nu: Date, stand: RondeStand): RondeBeslissing {
  if (!stand.schakelaar) {
    return { mag: false, reden: 'de schakelaar voor achtergrondrondes staat uit' };
  }
  if (stand.noodstop) {
    return { mag: false, reden: 'de noodstop staat aan' };
  }
  if (stand.rondeBezig) {
    return { mag: false, reden: 'er loopt al een ronde' };
  }
  if (stand.bruikbareFamilies < MIN_BRUIKBARE_FAMILIES) {
    return { mag: false, reden: 'er zijn minder dan twee AI-families bruikbaar' };
  }
  if (!binnenTijdvenster(nu)) {
    return { mag: false, reden: 'het is buiten de toegestane tijd (07:00 tot 23:00)' };
  }
  if (rondesOpDag(stand, nu) >= MAX_RONDES_PER_DAG) {
    return { mag: false, reden: 'er zijn vandaag al drie rondes geweest' };
  }
  if (stand.laatsteVraag && nu.getTime() - stand.laatsteVraag.getTime() < MIN_NA_VRAAG_MS) {
    return { mag: false, reden: 'het is minder dan vijf minuten na een vraag van de gebruiker' };
  }
  return { mag: true, reden: 'alles staat klaar voor een achtergrondronde' };
}

export function volgendeControle(nu: Date, stand: RondeStand): Date | null {
  if (!stand.schakelaar || stand.noodstop || stand.rondeBezig) return null;
  if (stand.bruikbareFamilies < MIN_BRUIKBARE_FAMILIES) return null;

  let kandidaat = new Date(nu.getTime());

  for (let poging = 0; poging < 6; poging += 1) {
    if (stand.laatsteVraag) {
      const pas = stand.laatsteVraag.getTime() + MIN_NA_VRAAG_MS;
      if (kandidaat.getTime() < pas) {
        kandidaat = new Date(pas);
        continue;
      }
    }

    const uur = kandidaat.getHours();
    if (uur < DAG_START_UUR) {
      kandidaat = opDag(kandidaat, DAG_START_UUR);
      continue;
    }
    if (uur >= DAG_EIND_UUR) {
      kandidaat = opDag(kandidaat, DAG_START_UUR, 1);
      continue;
    }
    if (rondesOpDag(stand, kandidaat) >= MAX_RONDES_PER_DAG) {
      kandidaat = opDag(kandidaat, DAG_START_UUR, 1);
      continue;
    }
    return kandidaat;
  }

  return kandidaat;
}
