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

Taak: stap 9, de stresstest van het geheel.
Bestanden: nieuw scripts/stress.ts, package.json (alleen het script "stress": "tsx scripts/stress.ts"), tests, README.md, en kleine herstellingen in server/ als de stresstest een echte fout vindt.
Maak npm run stress met nagemaakte AI's, zonder internet en gratis. Voer alle stresstests uit het bouwplan uit (stap 1, 2, 4, 5, 6 waar het zonder microfoon kan, 7), en ook: poort bezet, database op slot, klok verspringt, server hard gestopt midden in een taak en weer gestart, 5 MB antwoord, twee tabbladen tegelijk, 200 vragen na elkaar met geheugenmeting. Elke proef start de echte server op een vrije poort met een tijdelijke gegevensmap.
De uitvoer is een tabel: proef, verwacht, gemeten, geslaagd. Eindig met foutcode 1 als een proef zakt. Verzwak nooit een proef om te slagen: vind je een fout, herstel die of laat de proef zakken en schrijf het op in .ploeg/klaar.md.
