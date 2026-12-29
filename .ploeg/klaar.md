# Foutenjacht x-2-claude (muse-thuis)

Nieuw bestand: `tests/extra-2-claude.test.ts` — 12 tests, elk roept de echte code
aan (`claudeMetVallback`, managerboekhouding in `server/db.ts`, `maakProgramma`/
`leesLimiet` in `server/programma.ts`). Alleen het externe programma is een nep,
zoals in de bestaande tests. Geen netwerk, geen echte AI, kortste wachttijd 30 ms.

## Gevallen die nu vastliggen (groen)

1. Limiet → de volgende vraag slaat Claude helemaal over (programma niet
   aangeroepen), teller groeit niet in de pauze, en de gratis invaller krijgt
   woordelijk dezelfde vraag en hetzelfde systeemstuk.
2. Dagmaximum exact 1: eerste vraag naar Claude, tweede naar gratis.
3. Twee vragen tegelijk bij maximum 1 (Promise.all): precies een keer Claude,
   geen dubbele vraag, teller blijft 1.
4. Limiet met tijd in het verleden → pauze van precies 1 uur vanaf nu.
5. Limiet met onleesbare tijd ("morgen om tien uur") → pauze van precies 1 uur.
6. Uitkomst `geen-login` → gratis invaller met dezelfde vraag.
7. Het programma gooit toch een fout → `claudeMetVallback` vangt het op in een
   `fout`-uitkomst en valt terug naar gratis.
8. Standaard meegegeven optie aan het programma: 90.000 ms tijdslimiet en
   `os.tmpdir()` als basis-map; het stopsignaal staat niet afgebroken klaar.
9. Vreemde dagmaxima worden genormaliseerd: NaN → 10, 2,9 → 2, 999999 → 10000,
   −3 → 10.
10. Kapotte instellingenrij in de database (`{kapot`) → standaard uit/10, en
    Claude wordt nul keer aangeroepen (ook `beschikbaar()` niet).
11. `leesLimiet`: "over 90 minuten" klopt tot op de minuut; "resets at 25:70"
    geeft `{ tot: null }` in plaats van een crash; "too many requests" zonder
    tijd geeft `{ tot: null }`; gewone tekst zonder limiet geeft `null`.
12. Tijdslimiet 0 en negatief bij een echt nep-programma: meteen `te-traag`,
    het programma start niet.

## Echte fouten gevonden (aangetoond met een test, daarna test verwijderd)

Geen code aangepast, alleen dit verslag. Elke fout hieronder is met een echte
test op de echte code aangetoond; de test zelf is volgens de taak weggelaten.

1. **Foutmelding van de gratis invaller lekt sleutels en privepaden.**
   `server/managers.ts:85` neemt `fout.message` van `gratisVraag` ongefilterd
   over; die tekst gaat gelogd naar de database (regel 86) en terug als `fout`
   (regel 91), en `server/lola.ts:402` gooit haar als Error richting scherm/log.
   Aangetoond: een gratis-fout met `sk-geheim-…` en `C:\Users\test\lola\lola.db`
   kwam woordelijk in `uit.fout` terecht. In `server/programma.ts` bestaat al
   `schoonMelding` die dit soort dingen weghaalt; de invaller-kant gebruikt hem niet.
2. **Een kapotte pauzedatum blokkeert Claude voor altijd.**
   `server/db.ts:467-472` (`managerCooldownTot`) en `:488-493` (`reserveManager`)
   vergelijken de opgeslagen `tot` als tekst met de huidige ISO-tijd. De waarde
   `geen-datum` is lexicografisch "groter" dan elke ISO-tijd, dus de pauze
   verloopt nooit meer en Claude doet nooit meer mee, met als reden in het
   logboek "limiet tot geen-datum". Aangetoond: na
   `setManagerCooldownTot('claude', 'geen-datum', …)` gaf
   `managerCooldownTot` de tekst terug in plaats van `null` en weigerde
   `reserveManager` elke reservering.
3. **`leesLimiet` leest "1,5 uur" als 5 uur.**
   `server/programma.ts:195-201` (`leesDuur`) zoekt `(\d+)` voor de eenheid en
   pakt zo de `5` uit `1,5 uur`. Aangetoond met vaste klok 10:00Z: verwacht
   11:30Z, kreeg 15:00Z. De pauze wordt dus te lang; bij "0,5 uur" zou dat
   omgekeerd een te korte pauze kunnen geven als het patroon ooit een `5` als
   los getal ziet — in elk geval klopt de parsing van Nederlandse decimalen niet.
4. **Een goed antwoord dat "429" noemt, wordt als limiet weggegooid.**
   `server/programma.ts:462-469`: ook bij exitcode 0 wordt de volledige uitvoer
   tegen `STERKE_LIMIET` (regel 174, o.a. `\b429\b`) gehouden. Aangetoond met
   een echt nep-programma dat met code 0 antwoordt "Plan: vang HTTP 429 op met
   backoff …": de uitkomst was `limiet` in plaats van `antwoord`. Gevolg in
   managers: het antwoord verdwijnt en er komt een pauze van een uur, terwijl
   Claude gewoon een plan had geschreven over rate-limiting.
5. **Een leeg antwoord van Claude telt als geslaagd plan.**
   `server/managers.ts:136-149` kijkt alleen naar de soort (`antwoord`), niet
   naar lege tekst; `server/lola.ts:403` neemt `plan.tekst ?? ''` daarna
   ongecontroleerd over als plan. Aangetoond: een nep met antwoordtekst `''`
   gaf `ok: true`, `bron: 'claude'`, terwijl een echt `claude -p` dat alleen
   witruimte teruggeeft door de trim in `programma.ts:472` precies dit lege
   antwoord oplevert. Het plan is dan leeg maar "klaar".

## Wat ik oploste

Niets aan de bestaande code (dat mag niet in deze taak). Wel de 12 tests hierboven
toegevoegd, die het gedrag uit de bouwplantaak vastpinnen. De 5 fouten hierboven
wachten op de bouwer van stap 2.

## Bewijs (laatste regels)

- `npx tsx --test tests/extra-2-claude.test.ts` → tests 12, pass 12, fail 0.
- `npm run lint` (`tsc --noEmit`) → exit 0, geen meldingen.
- `npm test` → tests 151, pass 151, fail 0 (inclusief de 12 nieuwe).
- `npm run build` → ✓ built in 614ms, exit 0.

## Wat ik NIET kon testen

- De echte `claude`-binary (bewust nooit aangeroepen), echte limietmeldingen van
  Anthropic en de echte gratis providers.
- De race waarin een tweede vraag al gereserveerd in de wachtrij van het
  programma staat terwijl de eerste vraag een limiet zet: de tweede controleert
  de pauze vóór het reserveren (`managers.ts:101-116`) en kan daarna toch nog
  één vraag aan Claude stellen. Bewust niet als fout geclaimd: te timinggevoelig
  om eerlijk vast te leggen, en nuance over "elke uitval" in het bouwplan.
- Alles met wachttijd boven 2 seconden (de standaard 90 seconden is alleen als
  doorgegeven optie gecontroleerd, niet uitgezeten).
