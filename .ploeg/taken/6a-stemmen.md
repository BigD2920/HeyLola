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

Taak: stap 6, eerste deel: stemmen en korte voorlezing, zuivere functies.
Bestanden: nieuw src/stemmen.ts, tests/stemmen.test.ts.
Exporteer: nederlandseStemmen(stemmen) dat uit de browserlijst (vorm: name, lang, localService, voiceURI) alle Nederlandse stemmen haalt, zonder dubbels, gesorteerd met Vlaams (nl-BE) eerst; per stem: id (voiceURI), naam, streek "Vlaams" of "Nederlands", geslacht "vrouw", "man" of "onbekend" (alleen uit een vaste lijst bekende namen van Microsoft, Google en Apple; staat hij er niet in, dan onbekend), en geluid "blijft op je pc" of "gaat via internet" uit localService. kiesStem(stemmen, bewaardeId) met terugval als de stem weg is, en een melding als er geen enkele Nederlandse is. voorlezen(tekst) dat hoogstens drie zinnen geeft, zonder markdown, code of links, en meldt of er meer op het scherm staat. Let op afkortingen zoals "bv." en "d.w.z." en op getallen zoals 1.000 en 3,5.
Test: geen stem, stem verdwenen, dubbels, onbekende taalcode, lange tekst, lege tekst, tekst met code.
