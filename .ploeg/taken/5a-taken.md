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

Taak: stap 5, eerste deel: de takenlijst. Nog geen AI's starten.
Bestanden: nieuw server/taken.ts, tests/taken.test.ts.
Lees server/db.ts om te zien hoe node:sqlite gebruikt wordt, maar wijzig db.ts niet. Exporteer de typen TaakStand en Taak uit "Vaste afspraken" en een klasse Taken die een DatabaseSync krijgt (zodat tests een database in het geheugen gebruiken). De klasse maakt zelf de tabel taken en een tabel taken_logboek als ze niet bestaan.
Functies: maak(opdracht, opties), haal(id), lijst(filter), zet(id, nieuweStand, { bewijs?, uitvoerder?, nakijker? }), neemVolgende(uitvoerder), herstelNaStart(). Alleen de overgangen uit het bouwplan mogen; al de rest geeft een fout en een regel in het logboek. mislukt naar klaargezet hoogstens 2 keer. nakijker mag nooit gelijk zijn aan uitvoerder, en klaar kan niet zonder nakijker en bewijs. Elke wijziging in een transactie.
Test elke toegelaten en elke verboden overgang, herstart tijdens bezig, twee keer dezelfde taak nemen, en 20 taken met 3 uitvoerders: niets dubbel en niets kwijt.
