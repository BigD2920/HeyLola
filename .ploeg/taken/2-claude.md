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

Taak: stap 2, Claude op stoel 1.
Bestanden: nieuw server/managers.ts, en server/lola.ts, server/db.ts, server.ts, src/types.ts, src/components/SettingsView.tsx, tests, README.md.
Bouw op server/programma.ts. Volg stap 2 van het bouwplan. De vaste argumenten voor claude zijn: -p --output-format text --tools "" (de vraag gaat via stdin, in een lege tijdelijke map). Standaard uit, schakelaar en dagmaximum (10) in Instellingen > Managers. 90 seconden. Alleen het plan en de controle in "GROOT WERK", nooit het schrijfwerk. Limiet herkend: pauze tot de genoemde tijd, anders 1 uur. Bij elke uitval neemt de beste gratis AI dezelfde vraag over en het scherm noemt wie echt antwoordde. De teller overleeft een herstart en twee tabbladen tegelijk.
Test met een nagemaakt programma: antwoord, limiet, te traag, niet geinstalleerd, uitval tussen plan en controle. Roep in tests nooit de echte claude aan.
