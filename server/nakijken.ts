import fs from 'node:fs';
import path from 'node:path';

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

const TOEGESTAANDE_PREFIXEN = ['server/', 'tests/'];

// Sleutelpatronen worden uit korte delen opgebouwd, zodat er geen complete
// sleutel of ander geheim in de broncode staat.
const SLEUTEL_DELEN: Array<[string, string]> = [
  ['AIza', 'Sy'],
  ['sk', '-'],
  ['gsk', '_'],
  ['ghp', '_'],
  ['gho', '_'],
  ['xox', 'b-'],
  ['xox', 'p-'],
  ['xox', 'a-'],
  ['xox', 'r-'],
  ['xox', 's-'],
];

const GEHEIM_WOORDEN = ['wachtwoord', 'sleutel', 'token', 'secret', 'credential', 'api_key', 'apikey'];

function sleutelInInhoud(inhoud: string): boolean {
  for (const [deelA, deelB] of SLEUTEL_DELEN) {
    const regex = new RegExp(`${deelA}${deelB}[A-Za-z0-9\\-_]{16,}`);
    if (regex.test(inhoud)) return true;
  }
  for (const woord of GEHEIM_WOORDEN) {
    const regex = new RegExp(`${woord}\\s*[:=]\\s*\\S+`, 'i');
    if (regex.test(inhoud)) return true;
  }
  return false;
}

function werkelijkPad(bestandPad: string): string | null {
  let huidig = bestandPad;
  for (let i = 0; i < 32; i++) {
    try {
      return fs.realpathSync(huidig);
    } catch {
      // Nieuw bestand of nieuwe map: klim op tot een bestaande map (de map erboven).
      const boven = path.dirname(huidig);
      if (boven === huidig) return null;
      huidig = boven;
    }
  }
  return null;
}

function padBinnenWerkmap(pad: string, werkEcht: string): boolean {
  if (path.isAbsolute(pad) || /^[A-Za-z]:/.test(pad) || pad.startsWith('~')) return false;
  if (pad.split(/[\\/]/).includes('..')) return false;
  const vol = path.resolve(werkEcht, pad);
  const echt = werkelijkPad(vol);
  if (!echt) return false;
  const relatief = path.relative(werkEcht, echt);
  return relatief === '' || (!relatief.startsWith('..') && !path.isAbsolute(relatief));
}

function bestandToegelaten(pad: string): boolean {
  const norm = pad.split(path.sep).join('/');
  return TOEGESTAANDE_PREFIXEN.some((prefix) => norm.startsWith(prefix));
}

export function nakijk(
  wijzigingen: Wijziging[],
  opties: { testen?: TestResultaat[]; werkmap?: string } = {},
): NakijkResult {
  const problemen: string[] = [];
  const werkmap = opties.werkmap ?? process.cwd();
  let werkEcht: string;
  try {
    werkEcht = fs.realpathSync(werkmap);
  } catch {
    werkEcht = werkmap;
  }

  for (const w of wijzigingen) {
    if (!padBinnenWerkmap(w.pad, werkEcht)) {
      problemen.push(`Pad buiten werkmap: ${w.pad}`);
      continue;
    }
    if (!bestandToegelaten(w.pad)) {
      problemen.push(`Niet-toegelaten bestand: ${w.pad}`);
      continue;
    }
    if (sleutelInInhoud(w.inhoud)) {
      problemen.push(`Mogelijk geheim in: ${w.pad}`);
    }
  }

  if (opties.testen) {
    if (opties.testen.length === 0 && wijzigingen.length > 0) {
      problemen.push('Geen tests');
    }
    for (const t of opties.testen) {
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
