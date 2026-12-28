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

Taak: stap 6, tweede deel: de stemmen in het scherm.
Bestanden: src/App.tsx, src/components/SettingsView.tsx, src/types.ts, server/db.ts (alleen de instelling), nieuw src/spraak.ts, tests, en de tabel in README.md.
Gebruik src/stemmen.ts. In Instellingen: een lijst van alle Nederlandse stemmen met naam, streek, vrouw of man en waar het geluid heen gaat, met per stem een luisterknop. De keuze wordt bewaard. De browser laadt stemmen soms later: luister naar voiceschanged.
Onderbreken: begint de gebruiker te praten of drukt hij op stop, dan zwijgt Lola meteen (doel: binnen een halve seconde). Lola mag zichzelf niet horen: negeer herkenning zolang ze praat, behalve het waakwoord of "stop". Lola leest voorlezen(tekst) voor, dus hoogstens drie zinnen.
Zet de beslislogica (wanneer zwijgen, wat negeren) als zuivere functies in src/spraak.ts en test die: geen Nederlandse stem, stem verdwenen, microfoon geweigerd, Lola hoort zichzelf.
