# Zelf meedoen aan Hey Lola

Voor elk AI-programma dat BigD met de hand start. De ploeg op de laptop controleert je werk, laat een andere AI het nakijken en voegt het samen.

## Draai je op de laptop van BigD?
Voer uit: `node C:/Users/difig/council-bouw/fabriek/lola/meedoen.mjs <naam van je programma>`. Je krijgt een taak en een eigen map. Doe precies wat er staat.

## Werk je online (bijvoorbeeld Freebuff)?
1. Haal https://github.com/BigD2920/HeyLola op en vertrek van de tak `ploeg/samen`.
2. Kies de eerste taak uit de tabel die vrij is. Vrij betekent alle drie:
   - elke taak onder "pas na" staat in `git log --merges ploeg/samen` als `samenvoegen: <taak>`, de taak zelf niet;
   - er is geen tak `ploeg/bezig/<taak>`;
   - er is geen tak `ai/<iemand>/<taak>`.
3. Claim ze meteen: maak de tak `ai/<jouw naam>/<taak>` en push die leeg. Lukt pushen niet, zeg dat dan en stop.
4. Lees `.ploeg/BOUWPLAN.md` en `.ploeg/taken/<taak>.md` en voer die uit. Wijzig alleen de bestanden uit de tabel.
5. Draai `npm test`, `npm run lint` en `npm run build`. Push pas als alles slaagt.
6. Neem daarna de volgende vrije taak. Geen vrije taak: zeg dat in een zin en stop.

Altijd: geen pull request, niets op `main` of `ploeg/samen`, niets betaalds, geen namen of sleutels in de code.

| Taak | Wat | Pas na | Bestanden |
|---|---|---|---|
| 1-programma | Stap 1: AI-programma starten | niets | `server/programma.ts` `tests/(programma.test.ts of nep-programma.mjs)` |
| 4-toestemming | Stap 4: toestemming | niets | `server/toestemming.ts` `tests/toestemming.test.ts` |
| 5a-taken | Stap 5a: takenlijst | niets | `server/taken.ts` `tests/taken.test.ts` |
| 6a-stemmen | Stap 6a: Nederlandse stemmen | niets | `src/stemmen.ts` `tests/stemmen.test.ts` |
| 8a-rondes | Stap 8a: wanneer een ronde mag | niets | `server/rondes.ts` `tests/rondes.test.ts` |
| 6b-praten | Stap 6b: stemmen kiezen en onderbreken | 6a-stemmen | `src/(App.tsx of types.ts of spraak.ts of components/SettingsView.tsx)` `server/db.ts` `tests/.*.test.ts` `README.md` |
| 2-claude | Stap 2: Claude op stoel 1 | 1-programma, 6b-praten | `server/(managers of lola of db).ts` `server.ts` `src/(types.ts of components/SettingsView.tsx)` `tests/.*.(test.ts of mjs)` `README.md` |
| 8b-rondes | Stap 8b: rondes laten lopen | 8a-rondes, 2-claude | `server.ts` `server/(lola of db of rondes).ts` `src/(types.ts of components/(SettingsView of AgentsCitrepView).tsx)` `tests/.*.test.ts` `README.md` |
| 5b-uitdelen | Stap 5b: taken uitdelen | 1-programma, 4-toestemming, 5a-taken | `server/(uitdelen of nakijken).ts` `tests/(uitdelen of nakijken).*.(test.ts of mjs)` |
| 5c-koppelen | Stap 5c: alles aan Lola koppelen | 5b-uitdelen, 8b-rondes | `server.ts` `server/(lola of db of taken of uitdelen of toestemming).ts` `src/(types.ts of App.tsx of components/(ApprovalCard of SettingsView).tsx)` `tests/.*.(test.ts of mjs)` `README.md` |
| 7-meekijken | Stap 7: meekijken | 5c-koppelen | `server.ts` `server/(db of lola).ts` `src/(types.ts of App.tsx of meekijken.ts of components/[A-Za-z]+.tsx)` `tests/.*.test.ts` `README.md` |
| 12-apps | Stap 12: tabblad met je apps | 7-meekijken | `server.ts` `server/(db of apps of lola).ts` `src/(types.ts of App.tsx of components/[A-Za-z]+.tsx)` `tests/.*.test.ts` `README.md` |
| 9-stresstest | Stap 9: stresstest | 12-apps | `scripts/stress.*.(ts of mjs)` `tests/.*.(test.ts of mjs)` `package.json` `README.md` `server/[a-z]+.ts` `server.ts` |
| x-1-programma | Foutenjacht Stap 1: AI-programma starten | 1-programma | `tests/extra-1-programma.test.ts` `server/programma.ts` |
| x-4-toestemming | Foutenjacht Stap 4: toestemming | 4-toestemming | `tests/extra-4-toestemming.test.ts` `server/toestemming.ts` |
| x-5a-taken | Foutenjacht Stap 5a: takenlijst | 5a-taken | `tests/extra-5a-taken.test.ts` `server/taken.ts` |
| x-6a-stemmen | Foutenjacht Stap 6a: Nederlandse stemmen | 6a-stemmen | `tests/extra-6a-stemmen.test.ts` `src/stemmen.ts` |
| x-8a-rondes | Foutenjacht Stap 8a: wanneer een ronde mag | 8a-rondes | `tests/extra-8a-rondes.test.ts` `server/rondes.ts` |
| x-6b-praten | Foutenjacht Stap 6b: stemmen kiezen en onderbreken | 6b-praten | `tests/extra-6b-praten.test.ts` |
| x-2-claude | Foutenjacht Stap 2: Claude op stoel 1 | 2-claude | `tests/extra-2-claude.test.ts` |
| x-8b-rondes | Foutenjacht Stap 8b: rondes laten lopen | 8b-rondes | `tests/extra-8b-rondes.test.ts` |
| x-5b-uitdelen | Foutenjacht Stap 5b: taken uitdelen | 5b-uitdelen | `tests/extra-5b-uitdelen.test.ts` |
| x-5c-koppelen | Foutenjacht Stap 5c: alles aan Lola koppelen | 5c-koppelen | `tests/extra-5c-koppelen.test.ts` |
| x-7-meekijken | Foutenjacht Stap 7: meekijken | 7-meekijken | `tests/extra-7-meekijken.test.ts` |
| 14-indexen | Stap 14: snellere takenlijst (#596) | niets | `server/taken.ts` `tests/14-indexen.test.ts` |
| 15-logfilter | Stap 15: geheimen uit de logs (#596) | niets | `server/logfilter.ts` `tests/15-logfilter.test.ts` |
| 16-scherm | Stap 16: sneller en toegankelijker scherm (#597) | niets | `src/App.tsx` |
| 17-kaarten | Stap 17: gegevens voor de kaartketen (#541) | niets | `src/kaartketen.ts` `tests/17-kaarten.test.ts` |
| 18-model | Stap 18: snel standaardmodel (#613) | niets | `server/(db of ai).ts` `tests/18-model.test.ts` |
| 19-icoon | Stap 19: eigen icoon en app-manifest (#614) | niets | `public/(icoon.svg of manifest.webmanifest)` `index.html` `tests/19-icoon.test.ts` |
| 20-venster | Stap 20: starten als eigen venster (#614) | niets | `scripts/(start.mjs of launcher.cjs of venster.cjs)` `installer/(hey-lola.nsi of start-lola.cmd)` `.github/workflows/windows-installer.yml` `tests/20-venster.test.ts` |
| 21-desktop | Stap 21: desktopindeling (#614) | 19-icoon | `src/(App.tsx of index.css)` |
| 22-ketenscherm | Stap 22: kaartketen op het scherm (#541) | 17-kaarten, 21-desktop | `src/components/(WorkflowActivity of KaartKeten).tsx` `src/App.tsx` |
| 23-antigravity | Stap 23: Antigravity op stoel 2 (#521) | 18-model | `server/(managers of lola of db of programma).ts` `tests/23-antigravity.*.(test.ts of mjs)` |
