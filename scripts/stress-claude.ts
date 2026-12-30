// Hulpje voor de stresstest (stap 2): draait in een eigen proces zodat een herstart echt een nieuw proces is.
// Gebruik: tsx scripts/stress-claude.ts <map> <keer>  -> drukt JSON af.
import path from 'node:path';
process.env.LOLA_DATA_DIR = process.argv[2];
const keer = Number(process.argv[3] || 1);
const NEP = path.resolve(import.meta.dirname, '../tests/nep-programma.mjs');
const { maakProgramma } = await import('../server/programma.ts');
const { claudeMetVallback, saveManagerInstellingen } = await import('../server/managers.ts');
const { managerGebruik, managerCooldownTot } = await import('../server/db.ts');
saveManagerInstellingen({ enabled: true, dagMaximum: 10 });
let claudeVragen = 0;
const echt = maakProgramma({ id: 'nep-limiet', commando: process.execPath, vasteArgumenten: [NEP, 'limiet'] });
const programma = { ...echt, beschikbaar: () => echt.beschikbaar(), vraag: (...a: Parameters<typeof echt.vraag>) => { claudeVragen++; return echt.vraag(...a); } };
let gratis = 0;
const bronnen: string[] = [];
for (let i = 0; i < keer; i++) {
  const u = await claudeMetVallback(1, 'plan', 'plan iets', 'systeem', {
    programma, gratisVraag: async () => { gratis++; return { tekst: 'invaller', model: 'nep', familie: 'gratis' }; },
  });
  bronnen.push(`${u.bron}${u.ok ? '' : '!'}`);
}
console.log(JSON.stringify({ claudeVragen, gratis, bronnen, gebruikt: managerGebruik('claude', new Date()), pauze: managerCooldownTot('claude', new Date()) }));
