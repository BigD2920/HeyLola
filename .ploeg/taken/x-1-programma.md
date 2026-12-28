# Foutenjacht op 1-programma

Stap 1-programma is gebouwd en goedgekeurd. Jouw taak: probeer hem stuk te krijgen.

1. Lees `.ploeg/taken/1-programma.md` en de stap in `.ploeg/BOUWPLAN.md`. Lees daarna de echte code en de bestaande tests.
2. Bedenk minstens acht gevallen die de bestaande tests niet raken: lege of vreemde invoer, twee dingen tegelijk, iets dat halverwege stopt, grenzen (net wel, net niet), veel herhaling, en alles waarmee Lola iets zou doen zonder geldige toestemming.
3. Schrijf ze als echte tests in `tests/extra-1-programma.test.ts`. Elke test roept de echte code aan. Geen netwerk, geen echte AI, geen wachttijd boven 2 seconden, geen vaste paden.
4. Vind je een echte fout, los ze klein op in `server/programma.ts`. Verander geen gedrag dat het bouwplan vraagt.
5. Klaar als `npm test`, `npm run lint` en `npm run build` slagen. Schrijf dan `.ploeg/klaar.md`: welke gevallen, welke fouten, wat je oploste.

Andere bestanden dan hierboven genoemd worden geweigerd.
