# Klaar: x-6a-stemmen (foutenjacht)

## Wat ik maakte

Twaalf extra tests in `tests/extra-6a-stemmen.test.ts`, allemaal gericht op gevallen die de bestaande tests niet raken:

1. **nederlandseStemmen(null/undefined)** — de `?? []`-guard werkt, geen crash.
2. **Stem met lege voiceURI** — valt correct terug op naam als id.
3. **Stem met lege naam** — wordt overgeslagen.
4. **localService=undefined of false** — beide geven 'gaat via internet'.
5. **kiesStem met lege string als bewaardeId** — behandeld als geen voorkeur, kiest eerste stem zonder melding.
6. **voorlezen met lege string** — geeft melding.
7. **voorlezen met alleen markdown/code** — na stripping leeg, geeft melding.
8. **voorlezen met exact 3 zinnen** — meerOpScherm=false.
9. **Geslacht van naam met alleen cijfers/speciale tekens** — 'onbekend'.
10. **Sortering: Vlaams vóór Nederlands, binnen streek alfabetisch** — correct.
11. **Dubbele voiceURI** — slechts één keer in de lijst, eerste treffer wint.
12. **voorlezen verwijdert afbeelding zonder uitroepteken** — geen '!' in output.

## Fouten gevonden

Geen echte fouten in `src/stemmen.ts`. Eén lint-fix nodig in de test zelf: dubbele `null`-check na `assert.equal(keuze.melding, null)` gaf een TypeScript `never`-fout.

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

Build slaagt: `vite ✓ built in 1.04s`.

## Wat ik NIET kon testen

- Echte browseromgeving met SpeechSynthesisVoice-objecten.
- Stemmen die na het laden verdwijnen (asynchrone browsergebeurtenissen).
- Zin-splitsing met zeer lange teksten (>10.000 tekens).
