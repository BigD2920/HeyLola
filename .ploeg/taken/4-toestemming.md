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

Taak: stap 4, toestemming.
Bestanden: nieuw server/toestemming.ts, tests/toestemming.test.ts.
Volg stap 4 van het bouwplan volledig. Zuivere code zonder database of klok van buitenaf: geef de tijd mee als argument.
Exporteer: type Actie { soort, omschrijving, inhoud, doel? }, mag(actie) dat "vanzelf", "eerst-ja" of "nooit" geeft, en een klasse Toestemmingen met vraag(actie, nu), geefJa(id, { bron, nu, voorgelezen?, lolaPraat? }) en gebruik(id, actie, nu). Een ja werkt een keer, vervalt na 5 minuten en vervalt als soort, inhoud of doel anders is. bron is "klik", "stem" of "tekst"; "tekst" geeft nooit een ja; voor betalen is altijd een klik nodig. Een ja met bron stem telt alleen als voorgelezen waar is (wat er gebeurt en naar wie is hardop voorgelezen) en lolaPraat onwaar is. Geef een logboek-functie mee die bij elke beslissing wordt aangeroepen.
Test elke rij van de tabel in het bouwplan en de stresstest met 200 willekeurige acties.
