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

Taak: stap 5, tweede deel: taken uitdelen en automatisch nakijken. Nog niet koppelen aan server.ts.
Bestanden: nieuw server/uitdelen.ts, server/nakijken.ts, tests/uitdelen.test.ts, tests/nakijken.test.ts, en nagemaakte programma's tests/uitdelen-nep.mjs.
Volg stap 5 van het bouwplan. Gebruik server/programma.ts, server/taken.ts en server/toestemming.ts. nakijken.ts bevat de automatische controle als zuivere functie op een lijst wijzigingen (pad en inhoud): alleen toegelaten bestanden, geen tests die niets bewijzen, geen sleutels, tests groen. uitdelen.ts neemt taken, maakt per taak een eigen git-worktree en branch, zet de opdracht in een bestand, start het programma, controleert, stuurt hoogstens 2 keer terug met een genummerde lijst, geeft daarna door aan een andere AI, en laat een andere familie nakijken. Niets is klaar zonder nakijken. Ruim worktrees op, ook na een fout. Raakt nooit main aan, pusht niets.
Test met echte tijdelijke git-repo's: uitval, lege tests, verboden bestand, programma dat hangt, programma dat liegt. Stresstest: 20 taken, 3 programma's.

Eis bij het openen van bestanden (gevonden bij het nakijken van stap 4): server/toestemming.ts kent de werkmap niet en ziet geen snelkoppelingen. Controleer dus vlak voor elk bestand dat Lola zelf leest of schrijft het echte pad (fs.realpath, bij een nieuw bestand dat van de map erboven) en weiger alles wat niet in het echte pad van de werkmap ligt. Vergelijk met path.relative, niet met startsWith (C:\werk en C:\werk-geheim zijn verschillend). Test minstens: .. in het pad, een absoluut pad, een snelkoppeling of junction naar buiten, een map met dezelfde beginletters, en een gewoon bestand dat wel mag.
