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

Taak: stap 12, tabblad Apps.
Bestanden: nieuw server/apps.ts, nieuw src/components/AppsView.tsx, server.ts, server/db.ts, server/lola.ts, src/App.tsx, src/types.ts, tests, README.md.
De gebruiker wil een tabblad met al zijn programma's, zoals een lijst projecten, en ze van daaruit starten. StudyBuddy staat bovenaan.
1. server/apps.ts leest een lijst uit de database: id, naam, korte uitleg, versie, soort "programma" of "pagina", en het adres of pad. De gebruiker voegt een app toe via het scherm; er staat geen enkel persoonlijk pad in de code.
2. Starten gaat alleen op id. De server zoekt het pad zelf op, start het zonder shell en met losse argumenten, en weigert een pad dat niet bestaat of niet op .exe, .cmd, .lnk of .html eindigt. Een pagina moet met https:// of http://localhost beginnen.
3. Alles gaat langs mag(actie): een app starten die de gebruiker zelf toevoegde mag vanzelf na een klik, een app toevoegen of wijzigen vraagt eerst een ja. Een AI kan nooit een app of pad toevoegen zonder die ja.
4. "Open StudyBuddy" of "Start StudyBuddy" in het gesprek opent de app met die naam. Bij twee gelijke namen vraagt Lola welke. Onbekend: dat zeggen, niets raden.
5. Rustig scherm: een kaart per app met naam, uitleg, versie en een knop Openen. Loopt een app al, dan staat dat erbij. Leesbaar op 360 pixels en met een schermlezer.
Test: lege lijst, onbekend id, verdwenen pad, verboden soort bestand, pad met spaties en aanhalingstekens, twee keer snel klikken start maar een keer, een AI die zonder ja een app wil toevoegen.
