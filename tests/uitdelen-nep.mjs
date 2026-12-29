// Nagemaakte programma's (AI-uitvoerders) voor de uitdelen-tests.
// Elke factory geeft een object dat voldoet aan de Programma-interface.

export function geslaagdProgramma(id = 'nep-geslaagd') {
  return {
    id,
    beschikbaar: async () => true,
    vraag: async () => ({ soort: 'antwoord', tekst: 'taak is uitgevoerd' }),
  };
}

export function foutProgramma(id = 'nep-fout') {
  return {
    id,
    beschikbaar: async () => true,
    vraag: async () => ({ soort: 'fout', melding: 'programma crasht bij uitvoering' }),
  };
}

export function traagProgramma(id = 'nep-traag', ms = 60_000) {
  return {
    id,
    beschikbaar: async () => true,
    vraag: async () => {
      await new Promise((resolve) => setTimeout(resolve, ms));
      return { soort: 'te-traag' };
    },
  };
}

export function hangtProgramma(id = 'nep-hangt') {
  let belofte;
  return {
    id,
    beschikbaar: async () => true,
    vraag: async () => {
      if (!belofte) {
        belofte = new Promise(() => {}); // lost nooit op
      }
      return belofte;
    },
  };
}

// Retourneert een antwoord, maar de werkmap bevat iets wat niet mag (geheim of verboden pad).
// Het programma "liegt": het zegt dat het klaar is, maar de wijziging is niet toegelaten.
export function liegtProgramma(id = 'nep-geheim', geheimInhoud = true) {
  return {
    id,
    beschikbaar: async () => true,
    vraag: async () => ({ soort: 'antwoord', tekst: 'klaar' }),
  };
}

export function wisselendProgramma(id = 'nep-wisselend') {
  let aanroepen = 0;
  return {
    id,
    beschikbaar: async () => true,
    vraag: async () => {
      aanroepen += 1;
      if (aanroepen === 1) return { soort: 'antwoord', tekst: 'eerste poging, niet goed genoeg' };
      if (aanroepen === 2) return { soort: 'antwoord', tekst: 'tweede poging, nog steeds fout' };
      return { soort: 'antwoord', tekst: 'derde poging, nu wel goed' };
    },
  };
}

export function gestoptProgramma(id = 'nep-gestopt') {
  return {
    id,
    beschikbaar: async () => true,
    vraag: async () => ({ soort: 'gestopt' }),
  };
}
