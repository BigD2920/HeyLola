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

Taak: stap 8, tweede deel: rondes laten lopen.
Bestanden: server.ts, server/lola.ts, server/db.ts, server/rondes.ts, src/types.ts, src/components/SettingsView.tsx, src/components/AgentsCitrepView.tsx, tests, README.md.
Laat de schakelaar "Achtergrondrondjes" echt werken met magRonde uit server/rondes.ts en runCitrepEvaluationRound. De noodstop houdt hem tegen, ook midden in een ronde. De timer houdt het afsluiten van de server niet tegen. Laat het adviesgewicht uit de jury-controle meetellen in de score in plaats van alleen een waarschuwing. Test met een nagemaakte klok en nagemaakte AI's.
