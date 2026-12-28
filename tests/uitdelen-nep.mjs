export function geslaagdProgramma(id = 'nep-geslaagd') {
  return {
    id,
    beschikbaar: async () => true,
    vraag: async () => ({ soort: 'antwoord', tekst: 'taak is klaar' }),
  };
}

export function foutProgramma(id = 'nep-fout') {
  return {
    id,
    beschikbaar: async () => true,
    vraag: async () => ({ soort: 'fout', melding: 'programma crasht bij uitvoering' }),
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
