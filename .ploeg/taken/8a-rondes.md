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

Taak: stap 8, eerste deel: wanneer mag een achtergrondronde.
Bestanden: nieuw server/rondes.ts, tests/rondes.test.ts.
Exporteer de zuivere functie magRonde(nu, stand) die { mag, reden } geeft. Regels: schakelaar aan, tussen 07:00 en 23:00 plaatselijke tijd, hoogstens 3 rondes per dag, nooit binnen 5 minuten na een vraag van de gebruiker, nooit als minder dan 2 AI-families bruikbaar zijn, nooit bij de noodstop, nooit twee rondes tegelijk. Exporteer ook volgendeControle(nu, stand) die de eerstvolgende tijd geeft waarop het zin heeft opnieuw te kijken.
Test elke regel op de grens (06:59, 07:00, 22:59, 23:00), middernacht, zomertijd, en de klok die terugspringt.
