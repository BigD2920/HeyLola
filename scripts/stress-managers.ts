/**
 * Managerproeven met een nagemaakte Claude, in een eigen proces met een tijdelijke gegevensmap.
 * Uitvoer: één regel JSON.
 */
process.env.LOLA_DATA_DIR = process.argv[2];

const { claudeMetVallback } = await import('../server/managers.ts');
const { saveManagerInstellingen, setKillSwitch } = await import('../server/db.ts');
// Claude staat standaard uit; zonder dit zou elke proef meteen naar de invaller gaan.
saveManagerInstellingen({ enabled: true, dagMaximum: 100 });
let aanroepen = 0;
type Programma = import('../server/programma.ts').Programma;

const stuk = (soort: 'fout' | 'te-traag'): Programma => ({
  id: 'claude',
  beschikbaar: async () => true,
  vraag: async () => (aanroepen++, soort === 'fout' ? { soort, melding: 'kapot' } : { soort }),
});
let invallers = 0;
const gratisVraag = async () => (invallers++, { tekst: 'ok', model: 'gratis-model', familie: 'gratis' });

const kapot = await claudeMetVallback(1, 'plan', 'x', 'y', { programma: stuk('fout'), gratisVraag });
const traag = await claudeMetVallback(2, 'controle', 'x', 'y', { programma: stuk('te-traag'), gratisVraag });
const niets = async () => { throw new Error('geen AI beschikbaar'); };
const beide = [
  await claudeMetVallback(1, 'plan', 'x', 'y', { programma: stuk('fout'), gratisVraag: niets }),
  await claudeMetVallback(2, 'controle', 'x', 'y', { programma: stuk('fout'), gratisVraag: niets }),
];

const geprobeerd = aanroepen;
const voor = invallers;
let gestoptOp = 0;
let knopOp = 0;
const hangt: Programma = {
  id: 'claude',
  beschikbaar: async () => true,
  vraag: (_t, o) => new Promise((ok) => {
    o.stop.addEventListener('abort', () => { gestoptOp = Date.now(); ok({ soort: 'gestopt' }); }, { once: true });
  }),
};
setTimeout(() => { knopOp = Date.now(); setKillSwitch(true); }, 200);
// Vangnet: stopt de noodstop niet, dan eindigt de proef toch.
const vangnet = setTimeout(() => process.exit(2), 10_000);
const nood = await claudeMetVallback(1, 'plan', 'x', 'y', { programma: hangt, gratisVraag });
clearTimeout(vangnet);
setKillSwitch(false);

console.log(JSON.stringify({
  kapot: kapot.ok && kapot.invaller === true && geprobeerd === 4,
  traag: traag.ok && traag.invaller === true && geprobeerd === 4,
  beide: beide.every((u) => !u.ok && !!u.fout),
  noodMs: gestoptOp && knopOp ? gestoptOp - knopOp : -1,
  noodZonderInvaller: !nood.ok && invallers === voor,
}));
process.exit(0);
