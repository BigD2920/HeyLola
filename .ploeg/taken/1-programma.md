Je bouwt mee aan Hey Lola (Node 22, TypeScript, React). Deze repo is openbaar.
Lees eerst README.md, .ploeg/BOUWPLAN.md (de deel "Vaste afspraken" en jouw stap) en de bestanden die je taak noemt.

Regels
- Wijzig alleen de bestanden die je taak noemt. Andere AI's werken tegelijk aan de rest.
- Geen nieuwe pakketten. Geen namen, adressen, werkgever of sleutels. Teksten voor de gebruiker in het Nederlands.
- Schrijf eerst de test die faalt, dan de code. Een test moet de echte code raken: geen assert.ok(true), geen overgeslagen test, geen test die alleen een nepversie test.
- Draai elk commando apart: npx tsx --test tests/<bestand>, npm run lint, npm test, npm run build.
- Commit en push niets; dat doet de ploegbaas na de controle.
- Stel geen vragen. Kies bij twijfel het veiligste en schrijf het op.
- Klaar? Schrijf .ploeg/klaar.md met: wat je maakte, de laatste regels van lint en test, en wat je NIET kon testen. Schrijf dat bestand pas als alles groen is.

Taak: stap 1, een AI-programma starten.
Bestanden: nieuw server/programma.ts, tests/programma.test.ts, tests/nep-programma.mjs.
Volg stap 1 van het bouwplan volledig, met de typen Uitkomst en Programma uit "Vaste afspraken" (exporteer ze hier).
Exporteer: maakProgramma({ id, commando, vasteArgumenten, extraOmgeving?, leesLimiet? }) dat een Programma geeft, vindUitvoerbaar(naam) dat op Windows het echte .exe of .js achter een .cmd zoekt, en leesLimiet(uitvoer, nu) dat {tot} of null geeft.
Test alle gevallen en de stresstest uit het bouwplan met tests/nep-programma.mjs, gestart via process.execPath. Controleer na de tests dat er geen proces of tijdelijke map achterblijft. Op Linux sluit je de procesgroep, op Windows met taskkill.
