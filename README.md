# Hey Lola

Persoonlijke spraakwerkplek in het Nederlands. Je praat of typt, Lola kiest de route en gratis AI's doen het werk.

**Deze repo is openbaar.** Zet hier nooit sleutels, namen, adressen of andere persoonsgegevens in.

## Starten

Nodig: [Node.js](https://nodejs.org) 22.13 of nieuwer.

1. Dubbelklik op `start-lola.cmd` (Mac en Linux: `node scripts/start.mjs`) of gebruik de Windows-installer. De eerste keer installeert ze zichzelf, daarna opent je browser.
2. Vul direct in de browser bij **Instellingen → AI's** minstens één gratis sleutel in (zonder herstart; `.env` bewerken mag ook). Het scherm zegt waar je die gratis maakt.

Praten werkt in Chrome of Edge. De snelkoppeling start geminimaliseerd in de taakbalk; sluit hem daar om Lola te stoppen.

Tijdens het bouwen: `npm run dev`. Nakijken: `npm run lint`, `npm test`, `npm run build`.

## Op je gsm

Zet `HOST=0.0.0.0` in `.env` en start Hey Lola opnieuw. Ga op de pc naar Instellingen → 9. Algemeen → Gsm → **Koppel gsm**. Open op de gsm het adres dat er staat (begint met `https://` en eindigt op `/gsm`). De browser toont eerst een waarschuwing over het eigen certificaat van Lola; ga verder en vul de code in. De gsm krijgt een eigen sleutel; je trekt hem in via de knop **Intrekken**. Zonder koppeling weigert de server elk verzoek van de gsm, ook de noodstop. De gsm gebruikt https (`GSM_TLS_PORT`, standaard 3001) met een certificaat dat Lola zelf maakt en in `data/tls` bewaart; daarom werkt ook de microfoon van de gsm-browser. Gewone http van de gsm wordt geweigerd en doorgestuurd naar https. Windows kan bij de eerste keer om toestemming voor de firewall vragen. Dit werkt alleen op je eigen wifi; zet Lola nooit open naar internet.

## Kleine Lola op het bureaublad

Klik in de kop van het scherm op het hondje. Er opent een klein venster dat boven andere vensters blijft staan. Het werkt in Chrome en Edge (daar kan de browser een klein venster openen); in een andere browser zegt Lola eerlijk dat het daar niet kan. Het venster toont de echte stand: noodstop, taken die op jouw ja wachten, waar Lola aan werkt en de wachtrij. Het keurt niets goed en opent bij een herstart niet vanzelf.

## Installer (Windows)

De workflow **Windows installer** (`.github/workflows/windows-installer.yml`) bouwt `HeyLola-Setup-0.1.0.exe`. Dat is een per-gebruiker installer zonder beheerdersrechten. Hij installeert in `%LOCALAPPDATA%\Programs\HeyLola` en maakt geminimaliseerde snelkoppelingen op het bureaublad en in het startmenu. Je eigen `.env`, `launcher.log` en gegevens komen in `%APPDATA%\HeyLola` en blijven bij verwijderen bewaard. De installer bevat Node zelf, dus je hebt geen Node op de pc nodig. Bij een tag `v*` publiceert de workflow het `.exe`-bestand automatisch onder **Releases**; daarnaast staat hij bij elke build onder Actions → Windows installer → artifact `HeyLola-Setup`. De installer is getest op een Windows-machine van GitHub, nog niet op een gewone Windows-pc.

## Wat werkt en wat niet (31-12-2026)

| Onderdeel | Stand |
| --- | --- |
| Scherm, 18 thema's, sessies, geheugen | Werkt |
| Snel antwoord, denktank, groot werk met controle | Gebouwd. Getest met nagebootste AI's, nog niet met echte sleutels |
| Doorschuiven als een AI uitvalt of aan haar limiet zit | Gebouwd en getest met nagebootste AI's |
| Scorebord (Citrep) | Alleen echte oordelen, altijd van een andere AI-familie. Rondes start je zelf of met de schakelaar Achtergrondrondjes (maximaal 3 per dag tussen 07:00 en 23:00; de noodstop houdt ze tegen). Het adviesgewicht uit de jury-controle telt mee: een opvallend jurylid weegt 0,5× |
| Praten, voorlezen en spraak-toestemming via de browser | Gebouwd, niet met een echte microfoon getest. Nederlandse stemmen kiezen met luisterknop; Lola zwijgt bij praten, "Hey Lola" of "stop". Bij één open toestemmingsvraag leest Lola die voor en herkent een kort "ja" of "nee" binnen 5 minuten (met echo-beveiliging). Stopt op de achtergrond; geen lokale Piper-stem |
| Goedkeuringen | Keurt alleen de tekst goed (klik of spraak "ja"/"nee"). Lola verstuurt, betaalt en verwijdert niets |
| Claude als manager (plan en controle) | Gebouwd, standaard uit, ingesteld in Instellingen > Managers (schakelaar en dagmaximum 10). Getest met een nagemaakt programma, niet met echte Claude. Antigravity op stoel 2 is nog niet gebouwd (vereist eerst een echt `agy`-antwoord op pc); Claude of een gratis AI doet de controle |
| Waakwoord "Hey Lola" | Gebouwd voor een open tabblad, standaard uit. Niet met een echte microfoon getest |
| Starten met één klik, automatisch opstarten | Gebouwd (geminimaliseerd met `launcher.log`). Getest op een Windows-machine van GitHub, niet op een gewone pc |
| Achtergrondrondjes | Gebouwd en getest met nagebootste AI's en een nagemaakte klok. Standaard uit |
| Taken uitdelen vanuit het gesprek | Gebouwd en getest met nagemaakte programma's. Zeg "laat iemand …", "zet Kilo aan …" of "maak een taak: …". Standaard geen werkmap en geen programma aan; instellen in Instellingen > Taken & programma's. Nog niet met echte Kilo of OpenCode getest |
| Meekijken (Workflow: wie doet wat / waar wacht je op) | Gebouwd en getest: rustige lijst uit de tabel taken en de AI-limieten, met stand, duur, wie/nakijken en wat op je wacht; Lola antwoordt in hoogstens drie zinnen zonder AI-aanroep |
| Windows-installer & Releases | Gebouwd door de workflow Windows installer; installeert per gebruiker zonder beheerdersrechten en publiceert bij een `v*`-tag naar GitHub Releases. Getest op een Windows-machine van GitHub, nog niet op een gewone pc |
| Apps (tabblad Apps) | Gebouwd en getest: lijst uit de tabel apps met StudyBuddy bovenaan, starten alleen op id zonder shell (.exe, .cmd, .lnk, .html of https:// en http://localhost), toevoegen of wijzigen vraagt eerst een klik. "Open StudyBuddy" of "Start StudyBuddy" in het gesprek; bij twee gelijke namen vraagt Lola welke. |
| Gsm | Gebouwd en getest: koppelen met een eenmalige code van 6 cijfers (5 minuten geldig), een eigen sleutel per gsm, intrekken op de pc en na 5 foute codes een kwartier pauze. De gsm praat via https (poort `GSM_TLS_PORT`, standaard 3001) met een eigen certificaat van Lola, zodat ook de microfoon van de gsm-browser werkt; http van de gsm wordt geweigerd. Zonder koppeling antwoordt de server op de gsm niets, ook niet op de noodstop. Alleen op je eigen wifi, met `HOST=0.0.0.0`. Niet op een echte gsm getest; het certificaat geeft eerst een browserwaarschuwing |
| Kleine Lola op het bureaublad | Gebouwd en getest op de logica: knop met het hondje in de kop opent een klein venster dat boven andere vensters blijft (Chrome en Edge, via het kleine venster van de browser zelf; geen extra programma). Het toont alleen wat echt gebeurd is: noodstop, taken die op jouw ja wachten, waar Lola aan werkt en de wachtrij, uit dezelfde gegevens als Meekijken. Het keurt niets goed. Niet in een echte browser bekeken |
| Skills | Gebouwd en getest op de logica: Lola leest `data/skills/<naam>/SKILL.md` (kop met `name`, `description`, `rechten`), toont ze in Instellingen → 6. Skills & plugins, onthoudt aan/uit in SQLite en neemt aangezette skills mee in het gesprek (met vaste lengtegrens en harde ja-regel voor mail/betalen). Skills zelf aanmaken/delen (Skills share) is nog niet gebouwd. Niet in een echte browser bekeken |

## Hoe het in elkaar zit

```
scherm (src/, React) → server.ts (Express) → server/lola.ts → server/ai.ts → Gemini, Groq, OpenRouter
                                             ├→ server/managers.ts → claude -p --output-format text --tools ""
                                             └→ server/db.ts → data/lola.db (SQLite)
```

- `server/lola.ts`: router, denktank, groot werk, scorerondes, risicoregels. In groot werk maakt Claude het plan en, zolang Antigravity niet gebouwd is, de controle; de werker blijft gratis.
- `server/ai.ts`: gratis AI-aanroepen. Het scherm toont altijd de AI die echt antwoordde, inclusief een invaller.
- `server/managers.ts`: Claude via één vast programma (`-p --output-format text --tools ""`, vraag via stdin, tijdelijke lege map, 90 seconden). Standalone uit, dagmaximum 10, limiet met pauze tot de genoemde tijd of 1 uur, daarna gratis. De teller zit in SQLite en is atoom voor twee tabbladen.
- `src/wakeWord.ts`: herkent "Hey Lola". `scripts/start.mjs`: start met één klik.
- `server/db.ts`: opslag, scorebord, stoelen, manager-verbruik en -pauzes, noodstop. Modellen staan in `DEFAULT_PROVIDERS`.
- `server/taken.ts`, `server/uitdelen.ts`, `server/toestemming.ts` en `server/lola.ts` (TaakKoppeling): taken uit het gesprek, goedkeuringen, werkmap en het starten van programma's. Alle acties gaan langs `mag(actie)`; vlak voor elk bestand controleert `padBinnenWerkmap` het echte pad met `fs.realpath` en `path.relative`. API: `GET/POST /api/taken`, `POST /api/taken/:id/stop`, `GET /api/meekijken`, `GET /api/programmas`.
- `src/meekijken.ts` en `src/components/TakenLijst.tsx`: de rustige workflowlijst en de Lola-antwoorden. De gegevens komen uit `/api/meekijken` en de tabel taken; er wordt niets verzonnen.
- `server/apps.ts` en `src/components/AppsView.tsx`: tabblad Apps. De lijst komt uit de tabel apps (`GET /api/apps`); starten gaat alleen op id (`POST /api/apps/:id/start`), het pad of adres komt uit de database en start met `shell: false` en losse argumenten. Toevoegen en wijzigen vragen eerst een klik (`POST /api/apps`, `PATCH /api/apps/:id`) en lopen langs `mag(actie)`. Geen enkel pad staat in de code; de gebruiker voegt apps toe via het scherm.
- `data/` blijft op je computer en gaat niet naar GitHub.

## Regels voor elke AI die meebouwt

1. Toon nooit verzonnen cijfers, namen of resultaten. Bestaat iets nog niet, zet dat er dan bij.
2. Eigen branch `ai/<naam>/<taak>`, één taak per PR, met een test erbij.
3. De plannen en beslissingen staan in [softwarefabriek, `apps/hey-lola/`](https://github.com/BigD2920/softwarefabriek/tree/main/apps/hey-lola). De code staat hier.

## Stresstest

`npm run stress` start de echte server met een nagemaakte AI (gratis, zonder internet) en toont een tabel met proef, verwacht, gemeten en geslaagd. Zakt een proef, dan eindigt het met foutcode 1. Proeven: bezette poort, 200 vragen met geheugenmeting, twee tabbladen tegelijk, antwoord van 5 MB, harde stop en herstart, database op slot, stap 1 (50 na elkaar, 10 tegelijk), stap 4 (toestemming onder druk), verspringende klok en stap 7 (meekijken tijdens drukte), stap 2 (Claude-limiet: één vraag aan Claude, daarna de invaller, teller en pauze blijven na een herstart). stap 5 (20 taken tegelijk met harde stop, en de uitdeelproef met 3 programma's) en stap 6 zonder microfoon (wekwoord op tekst: 100 vormen en 3600 gewone zinnen). 
Verder: 50 gemengde vragen met en zonder denktank, alle AI-diensten op 429, een hangende AI-dienst, kapotte of trage managers, noodstop tijdens een vraag en tijdens een manager, een gesprek van 15 vragen, netwerk weg, 10.000 berichten, twee schermen, 20 riskante vragen, daglimiet, en nagebootste volle schijf en slaapstand (slaapstand niet op Windows). GitHub draait dit bij elk voorstel op Linux en Windows.

Nagebootst of ingekort is niet hetzelfde als echt: echt geluid, een gesprek van 30 minuten, echte slaapstand en een echt volle schijf moeten op je eigen pc getest worden.
