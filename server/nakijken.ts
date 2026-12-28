export type Wijziging = {
  pad: string;
  inhoud: string;
};

export type TestResultaat = {
  testNaam: string;
  geslaagd: boolean;
  overgeslagen: boolean;
  heeftAsserties: boolean;
};

export type NakijkResult = {
  toegestaan: boolean;
  reden: string;
  problemen: string[];
};

const PAD_ESCAPE_WERKMAP = /(^|[\\/])\.\.([\\/]|$)|^[\\/]|^[A-Za-z]:\\|\\\\|~/;

const GEHEIM_PATTERN = /(AIza[0-9A-Za-z\-_]{20,}|sk-[0-9A-Za-z\-_]{16,}|gsk_[0-9A-Za-z\-_]{16,}|ghp_[0-9A-Za-z\-_]{16,}|gho_[0-9A-Za-z\-_]{16,}|xox[baprs]-[0-9A-Za-z\-_]{16,}|wachtwoord\s*[:=]\s*\S+|sleutel\s*[:=]\s*\S+|token\s*[:=]\s*\S+|secret\s*[:=]\s*\S+|credential\s*[:=]\s*\S+|api[_-]?key\s*[:=]\s*\S+)/i;

export function nakijk(wijzigingen: Wijziging[], testen?: TestResultaat[]): NakijkResult {
  const problemen: string[] = [];

  for (const w of wijzigingen) {
    if (PAD_ESCAPE_WERKMAP.test(w.pad)) {
      problemen.push(`Pad buiten werkmap: ${w.pad}`);
    }
    if (GEHEIM_PATTERN.test(w.inhoud)) {
      problemen.push(`Mogelijk geheim in: ${w.pad}`);
    }
  }

  if (testen) {
    for (const t of testen) {
      if (t.overgeslagen) {
        problemen.push(`Overgeslagen test: ${t.testNaam}`);
      }
      if (!t.heeftAsserties) {
        problemen.push(`Test zonder asserties: ${t.testNaam}`);
      }
      if (!t.geslaagd && !t.overgeslagen) {
        problemen.push(`Test niet groen: ${t.testNaam}`);
      }
    }
  }

  const toegestaan = problemen.length === 0;
  return {
    toegestaan,
    reden: toegestaan ? 'alles in orde' : problemen.join('; '),
    problemen,
  };
}
