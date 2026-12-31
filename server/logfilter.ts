// Maakt een logregel veilig: geheimen verdwijnen, de rest blijft staan.
// Vervangt waarden achter key=, token= en password= (en varianten als
// api_key= en access_token=), Bearer-tokens en losse API-sleutels met een
// bekende vorm door [geheim]. Gewone zinnen blijven ongewijzigd.

const GEHEIM = '[geheim]';

// Leesteken of een sluithaak aan het einde hoort niet bij het geheim zelf.
function splitsAchter(waarde: string): [kern: string, achter: string] {
  const match = /^([\s\S]*?)([.,;:!?)\]}]+)$/.exec(waarde);
  if (!match || match[1] === '') return [waarde, ''];
  return [match[1], match[2]];
}

function vervangWaarde(waarde: string, aanhaling = ''): string {
  if (aanhaling !== '') return `${aanhaling}${GEHEIM}${aanhaling}`;
  const [, achter] = splitsAchter(waarde);
  return `${GEHEIM}${achter}`;
}

export function schoon(tekst: string): string {
  let resultaat = tekst;

  // 1. Benoemde waarden: key=..., token=..., password=... (ook met : of spaties).
  resultaat = resultaat.replace(
    /\b(api[_-]?key|apikey|access[_-]?token|client[_-]?secret|key|token|secret|password|passwd|wachtwoord)(\s*[:=]\s*)("[^"]*"|'[^']*'|[^\s,;&]+)/gi,
    (_match: string, naam: string, scheiding: string, waarde: string) => {
      const eerste = waarde[0];
      if (eerste === '"' || eerste === "'") {
        return `${naam}${scheiding}${vervangWaarde(waarde, eerste)}`;
      }
      return `${naam}${scheiding}${vervangWaarde(waarde)}`;
    },
  );

  // 2. Bearer-tokens: Bearer ...
  resultaat = resultaat.replace(
    /(\bBearer\s+)([^\s,;&]+)/gi,
    (_match: string, voorloop: string, waarde: string) => `${voorloop}${vervangWaarde(waarde)}`,
  );

  // 3. Losse API-sleutels met een bekende vorm (zelfde prefixes als elders in de server).
  resultaat = resultaat.replace(
    /\b(?:AIza[\w-]{8,}|sk-[\w-]{8,}|gsk_[\w-]{8,}|gh[pousr]_[\w-]{8,}|github_pat_[\w-]{8,}|xox[baprs]-[\w-]{8,}|AKIA[0-9A-Z]{8,}|eyJ[\w-]*\.[\w-]+\.[\w-]+)\b/g,
    GEHEIM,
  );

  return resultaat;
}
