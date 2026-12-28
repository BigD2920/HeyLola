# Klaar: x-4-toestemming (foutenjacht)

## Wat ik maakte

Twaalf extra tests in `tests/extra-4-toestemming.test.ts`, allemaal gericht op gevallen die de bestaande tests niet raken:

1. **Dubbele vraag voor dezelfde actie** — geeft twee unieke id's die onafhankelijk werken.
2. **gebruik() zonder geefJa()** — geeft false; het verzoek blijft intact (geen vroegtijdige verwijdering).
3. **lolaPraat=undefined vs false** — undefined telt niet als false; stem wordt terecht geweigerd.
4. **geefJa() nadat gebruik() het opruimde** — false, want verzoek is weg.
5. **Tijdformaten**: `number`, ISO-string en ongeldige string — elk correct afgehandeld.
6. **Meerdere gelijktijdige verzoeken** — elk heeft zijn eigen state, geen vermenging.
7. **Grensgeval 5 minuten precies** — `tot - van < VIJF_MINUTEN`, dus precies 5 min is verlopen; 1 ms ervoor niet.
8. **gebruik() blokkeert mag()='nooit' ook met geldig ja-id** — intern controleert gebruik() nog eens.
9. **Toestemmingen zonder logboek-argument** — crasht niet, werkt stilletjes.
10. **geefJa() twee keer op hetzelfde id** — tweede keer false, eerste ja blijft geldig voor gebruik.
11. **gebruik() op volledig onbekend id** — false.
12. **vraag() met nooit-actie in alle tijdformaten** — altijd null.

## Fouten gevonden

Geen echte fouten in `server/toestemming.ts`. Eén testcorrectie was nodig: de initiële verwachting dat `gebruik()` zonder ja het verzoek verwijdert was onjuist — de code doet dat terecht niet (early return bij `!ja`).

## Laatste regels van lint en test

```
> hey-lola@0.1.0 lint
> tsc --noEmit
(geen fouten)

> hey-lola@0.1.0 test
> tsx --test "tests/*.test.ts"
✔ ... (78 tests)
tests 78 | pass 78 | fail 0
```

Build slaagt: `vite v8.4.6 ✓ built in 1.33s`.

## Wat ik NIET kon testen

- Echte browserinteractie (stemherkenning, spraakgoedkeuring via microfoon).
- Gelijktijdige aanroepen vanuit meerdere echte threads (Node.js is single-threaded; race conditions in async omgevingen zijn niet gesimuleerd).
- Verloop van de teller bij meer dan 2^31 verzoeken.
