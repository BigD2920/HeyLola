# Stand van Hey Lola, 28-12-2026, 17:55

Alles hieronder loopt door zonder Claude. Lees dit eerst als je overneemt.

## Vaste volgorde van de eigenaar
1. Hey Lola volledig af en grondig getest. 2. De Softwarefabriek. 3. StudyBuddy als eigen programma, zie https://github.com/BigD2920/softwarefabriek/issues/544. 4. JobHunter. 5. De rest.

Altijd gratis. Betalen, versturen, wissen en accounts vragen eerst een ja van de eigenaar.

## Waar staat wat
| Tak | Wat |
|---|---|
| `ploeg/samen` | goedgekeurd werk, opdrachten in `.ploeg/taken/`, scripts in `.ploeg/baas/` |
| `ploeg/klaar` | hetzelfde zonder ploegbestanden, bedoeld voor een pull request naar `main` |
| `wip/<taak>` | gebouwd werk dat nog niet goedgekeurd is |
| `ploeg/bezig/<taak>` | iemand is hiermee bezig |

## Stand
| Stap | Stand |
|---|---|
| 1 AI-programma starten | goedgekeurd |
| 4 toestemming, 5a takenlijst, 6a stemmen | gebouwd, eigen tests groen. Claude vond en herstelde fouten; een andere AI moet nog nakijken |
| 8a wanneer een ronde mag | uitgedeeld aan Freebuff, na 45 minuten zonder werk neemt een andere AI over |
| 6b, 2, 8b, 5b, 5c, 7, 12 (tabblad Apps), 9 (stresstest) | wachten op de stappen ervoor, volgorde staat in `.ploeg/baas/taken.json` |
| 3 Antigravity, 10 gsm, 11 kleine Lola op het bureaublad | later: softwarefabriek #521, #526, #549 |

## Hoe het vanzelf doorloopt
- `baas.mjs` deelt taken uit, draait lint, tests en build, laat een andere AI nakijken en voegt samen.
- De Windows-taak "Hey Lola bewaker" kijkt elke 5 minuten en herstart de baas als die weg is of hangt.
- `schermpje.ps1` toont de stand rechtsonder. Snelkoppeling "Hey Lola verder bouwen" start alles na een herstart van de pc.
- Stoppen: een leeg bestand `baas.stop` naast `baas.mjs`. Verder: dat bestand wissen.
- Zelf meedoen met een ander programma: `.ploeg/MEEDOEN.md`.

## Geleerd
- De gratis limiet geldt per programma: alle modellen van OpenCode samen, en alle modellen van Kilo samen. Meer modellen helpt dus niet, minder stappen per beurt wel.
- Een nakijker krijgt daarom alles in een vraag en mag niets opzoeken. Geef hem nooit weer vrije hulpmiddelen.
- Keur niets goed zonder echte controle. Een cijfer onder 85 voor correctheid of veiligheid telt als afgekeurd.

## Wat een manager nog moet doen
1. Is een groep stappen goedgekeurd: `ploeg/klaar` nakijken, vooral toestemming en het starten van programma's, en een pull request naar `main` maken.
2. Een taak met stand VASTGELOPEN: lees de reden in `verslag.md`, maak de opdracht kleiner of duidelijker.
3. Op het einde: stresstest, een test met een echte microfoon, en de Windows-taak verwijderen.
