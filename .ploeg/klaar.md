# Klaar: x-5a-taken (foutenjacht)

## Wat ik maakte

Twaalf extra tests in `tests/extra-5a-taken.test.ts`, allemaal gericht op gevallen die de bestaande tests niet raken:

1. **lijst() met lege stand-array** — geeft direct een lege lijst terug (guard-code werkt).
2. **lijst() met meerdere standen** — filtert correct op een reeks standen.
3. **neemVolgende() met lege of spatie-naam** — gooit correct een fout, taak blijft onaangeroerd.
4. **Pogingen-teller bij meerdere cycli** — teller groeit correct bij elke bezig-stap, ook na herkansingen.
5. **herstelNaStart() op lege database** — geeft lege lijst en gooit geen fout.
6. **Logboek van/naar bij elke overgang** — aanmaakreg heeft van=null, daarna hebben alle regels van en naar.
7. **zet() met uitvoerder='' (lege string)** — wordt geweigerd, stand onveranderd.
8. **neemVolgende() na herkansing** — pikt mislukte taak op na terugzetten naar klaargezet.
9. **maak() met bewijs van alleen spaties** — wordt geweigerd, geen taak achtergelaten.
10. **Twee instanties op dezelfde database** — zien elkaars wijzigingen (transactionele consistentie).
11. **lijst() filter op uitvoerder=null** — geeft alleen taken zonder uitvoerder.
12. **neemVolgende() als alle taken bezig zijn** — geeft null.

## Fouten gevonden

Geen echte fouten in `server/taken.ts`.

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

Build slaagt: `vite ✓ built in 549ms`.

## Wat ik NIET kon testen

- Gelijktijdige schrijf-toegang van meerdere echte processen (Node.js is single-threaded).
- Foutgedrag bij een kapotte of vergrendelde SQLite-database.
- Gedrag bij duizenden taken (schaling, index-gebruik).
