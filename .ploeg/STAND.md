# Stand van Hey Lola, 29-12-2026, 05:30

Alles hieronder loopt door zonder Claude. Neem je over, begin dan bij https://github.com/BigD2920/softwarefabriek/blob/main/apps/hey-lola/OVERNEMEN.md. De stand van dit moment staat in tak `ploeg/stand`, bestand `stand.json`.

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
| 1, 4, 5a, 6a, 8a, 6b, 2, 5b, 8b | goedgekeurd, 9 van 13. 5b en 2 kregen een lichte controle: streng nakijken voor ze naar `main` gaan |
| 5c koppelen | gebouwd of in nakijken |
| 7 meekijken, 12 tabblad Apps, 9 stresstest | wachten op de stappen ervoor |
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
