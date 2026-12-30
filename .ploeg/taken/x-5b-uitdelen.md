# Foutenjacht op 5b-uitdelen

Stap 5b-uitdelen is gebouwd en goedgekeurd. Jouw taak: probeer hem stuk te krijgen.

1. Lees `.ploeg/taken/5b-uitdelen.md` en de stap in `.ploeg/BOUWPLAN.md`. Lees daarna de echte code en de bestaande tests.
2. Bedenk minstens acht gevallen die de bestaande tests niet raken: lege of vreemde invoer, twee dingen tegelijk, iets dat halverwege stopt, grenzen (net wel, net niet), veel herhaling, en alles waarmee Lola iets zou doen zonder geldige toestemming.
3. Schrijf ze als echte tests in `tests/extra-5b-uitdelen.test.ts`. Elke test roept de echte code aan. Geen netwerk, geen echte AI, geen wachttijd boven 2 seconden, geen vaste paden.
4. Vind je een echte fout die je met tests aantoont, wijzig dan geen andere bestanden. Schrijf de fout met bestand en regel in `.ploeg/klaar.md` en laat de test die ze aantoont weg.
5. Klaar als `npm test`, `npm run lint` en `npm run build` slagen. Schrijf dan `.ploeg/klaar.md`: welke gevallen, welke fouten, wat je oploste.

Andere bestanden dan hierboven genoemd worden geweigerd.
