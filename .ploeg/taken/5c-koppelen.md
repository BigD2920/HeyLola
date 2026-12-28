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

Taak: stap 5, derde deel: vanuit het gesprek taken geven.
Bestanden: server.ts, server/lola.ts, server/db.ts, server/taken.ts, server/uitdelen.ts, server/toestemming.ts, src/types.ts, src/App.tsx, src/components/ApprovalCard.tsx, src/components/SettingsView.tsx, tests, README.md.
Zegt de gebruiker "laat iemand ...", "zet Kilo aan ..." of "maak een taak: ...", dan maakt Lola een taak en deelt ze uit zonder tussendoor iets te vragen, zolang mag(actie) "vanzelf" zegt. Anders toont ze een kaart met de precieze inhoud. Alle acties gaan langs server/toestemming.ts. In Instellingen: welke programma's gevonden zijn, een schakelaar per programma (standaard uit) en de werkmap (standaard geen; zonder werkmap deelt ze niets uit en zegt ze dat). API: GET /api/taken, POST /api/taken, POST /api/taken/:id/stop. De noodstop stopt alles. Bij het opstarten draait herstelNaStart.
Test alles met nagemaakte programma's. Test ook dat tekst uit een antwoord van een AI nooit een taak of een ja kan geven.
