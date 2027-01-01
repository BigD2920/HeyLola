# x-6b-praten: klaar

Gemaakt: `tests/extra-6b-praten.test.ts` met 17 extra tests voor `src/spraak.ts`.

## Geteste gevallen

| # | Functie | Geval |
|---|---|---|
| 1 | `moetZwijgen` | Spaties-string telt niet als spraak |
| 2 | `moetZwijgen` | `lolaPraat=false` geeft altijd `false` |
| 3 | `isStopOpdracht` | Alle bekende stopwoorden worden herkend |
| 4 | `isStopOpdracht` | Hoofdletters en leestekens genormaliseerd |
| 5 | `isStopOpdracht` | Zinnen die toevallig "stop" bevatten zijn geen bevel |
| 6 | `beslisHerkenning` | Lege / null / undefined input altijd genegeerd (beide praat-standen) |
| 7 | `beslisHerkenning` | "Hey Lola stop" terwijl Lola praat: waakwoord wint |
| 8 | `beslisHerkenning` | "stop lola" terwijl Lola praat: zwijg zonder nieuwe vraag |
| 9 | `beslisHerkenning` | Alleen "Hey Lola" zonder vervolg terwijl Lola stil is: lege rest |
| 10 | `beslisHerkenning` | 100 opeenvolgende aanroepen bewijzen pure functie (geen state) |
| 11 | `beslisMicrofoonFout` | Lege string en null geven ook een melding |
| 12 | `beslisMicrofoonFout` | Onbekende foutcodes geven generieke melding |
| 13 | `kiesSpraakStem` | Lege stemlijst geeft `null` en melding |
| 14 | `kiesSpraakStem` | Alleen niet-Nederlandse stemmen: `null` en melding |
| 15 | `kiesSpraakStem` | Bewaarde id klopt: juiste stem, geen melding |
| 16 | `kiesSpraakStem` | Stem verdwijnt halverwege: terugval op eerste stem met melding |
| 17 | `beslisHerkenning` | Lola praat → nooit `actie=behandel` (veiligheidsgrens) |

## Gevonden fouten

Geen. De beslislogica in `src/spraak.ts` was al correct voor alle geteste gevallen.

## Testresultaten

```
tests 17, pass 17, fail 0
tests 113, pass 113, fail 0  (volledige suite)
lint: schoon (tsc --noEmit, geen fouten)
build: ✓ built in 818ms
```

## Niet getest

- Runtime-gedrag van `SpeechSynthesis` en `SpeechRecognition` in een echte browser (geen browser in tests).
- Werkelijke latentie bij onderbreken (< 500ms eis uit de spec): dat vereist een echte browser met microfoon.
- Piper-stemmen: die zijn niet aanwezig in dit systeem en niet in `src/stemmen.ts` geïmplementeerd.
