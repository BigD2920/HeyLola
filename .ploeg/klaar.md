# Klaar: x-5b-uitdelen (Foutenjacht stap 5b)

## Wat ik maakte
- `tests/extra-5b-uitdelen.test.ts`: 8 extra tests die de echte code aanroepen (`Uitdelen`, `Taken`, echte `DatabaseSync`/tijdelijke mappen, nagemaakte `Programma`/`GitBewerkingen`).

## Gevallen gedekt (niet in bestaande tests)
1. Programma geeft `limiet` terug: wordt als program-fout behandeld, taak `mislukt`, worktree opgeruimd, geen commit.
2. Programma geeft `niet-geinstalleerd` terug: idem, met opruiming.
3. `git.maakBranch` gooit: fout gemeld, taak `mislukt`, opruiming aangeroepen.
4. `voerTestenUit` gooit: taak `mislukt`, melding behouden, worktree opgeruimd.
5. `commitInWorktree` gooit na goedgekeurde wijziging: geen `klaar`, taak `mislukt`, worktree opgeruimd.
6. Overgebleven verboden bestand uit eerdere poging (`config/fout.json`) blijft in worktree en blokkeert een schone herkansing: resultaat niet geslaagd, taak terug naar `klaargezet`, worktree opgeruimd.
7. `stop()` tijdens de programma-aanroep (na antwoord): stop wordt gezien, geen commit, worktree opgeruimd.
8. Programma geeft `geen-login` terug: behandeld als program-fout, taak `mislukt`.

## Echte fouten gevonden (niet opgelost, geen andere bestanden gewijzigd)
1. **Verborgen bestanden/paden worden onzichtbaar voor nakijken.** `server/uitdelen.ts` regel 230: `if (segmenten.some((s) => s.startsWith('.'))) continue;` slaat elk padsegment dat met `.` begint over. Daardoor kan een programma een geheim of verboden bestand plaatsen in bv. `server/.env`, `tests/.stiekem.ts` of een verborgen map; `leesWijzigingen` geeft het niet door aan `nakijk()`, zodat de automatische controle het niet ziet.
2. **No-op kan als klaar worden goedgekeurd.** Als het programma geen bestanden wijzigt (`wijzigingen` leeg) maar wel een antwoord geeft en `voerTestenUit` groene (of lege) testresultaten teruggeeft, keurt `nakijk()` goed (`server/nakijken.ts` regel 112 meldt "Geen tests" alleen bij `testen.length === 0 && wijzigingen.length > 0`). `Uitdelen` commit dan niets nieuws en zet de taak toch op `nakijken`/`klaar`. Een taak zonder echte wijziging kan zo als afgerond tellen.

## Testresultaten
- `npx tsx --test tests/extra-5b-uitdelen.test.ts`: 8/8 pass
- `npm run lint` (`tsc --noEmit`): exit 0, geen uitvoer
- `npm test`: 147 tests, 147 pass, 0 fail
- `npm run build`: geslaagd (`vite v8.4.6`, 1671 modules, built in 722ms)

## Niet getest
- Echte git-worktree op Windows met echte `kilo`/`opencode` programma's (alleen nagemaakte programma's/git gebruikt).
- De standaard `parseTap`-pad met echte `tsx --test` uitvoer (tests injecteren `voerTestenUit`).
- Gelijktijdige echte processen/locks buiten de in-memory SQLite.
