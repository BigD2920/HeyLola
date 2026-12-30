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

Taak: stap 7, meekijken.
Bestanden: server.ts, server/db.ts, server/lola.ts, src/App.tsx, src/types.ts, nieuw src/meekijken.ts, nieuw src/components/TakenLijst.tsx, tests, README.md.
Een gewone, rustige lijst: welke AI werkt waaraan, stand, hoelang, wie zonder verbruik zit en tot wanneer, en wat op de gebruiker wacht (bovenaan). Alleen uit de tabel taken en de limieten; is er niets, zeg dat. Vraagt de gebruiker "Wie doet wat?" of "Waar wacht je op?", dan antwoordt Lola in hoogstens drie zinnen uit dezelfde gegevens, zonder AI-aanroep. Zet het vormgeven van de gegevens als zuivere functie in src/meekijken.ts, want er komen later andere weergaven op dezelfde gegevens. Leesbaar op 360 pixels en met een schermlezer, status nooit alleen met kleur.
Test: leeg, 1 taak, 200 taken, een AI zonder verbruik.
