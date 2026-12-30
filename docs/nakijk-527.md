# Nakijken en proberen te breken (issue 527)

Uitgevoerd door Perplexity op 30-12-2026. Dit is een nakijkverslag, geen codewijziging.
Elke bewering hieronder komt uit een commando dat ik echt heb uitgevoerd, tenzij het
expliciet onder "Wat ik niet kon testen" staat.

## Opstelling

- Linux x64, geen Windows.
- Node.js **v22.13.0** (officiële tarball van nodejs.org, versie zoals de README eist).
- Verse clone: `git clone --depth 20 https://github.com/BigD2920/HeyLola /tmp/schoon`,
  kop `0101253` (Merge pull request #6, `ai/antigravity/ploeg-klaar-naar-main`).
- `npm test` op Node 22.13.0: **156 tests, 156 pass, 0 fail** (`duration_ms` 30647).
- `npm run lint`: `tsc --noEmit`, geen fouten.
- `npm run build`: geslaagd (vite 8.4.6, `dist/assets/index-CVp8NqfL.js` 328,56 kB).

## 1. De README volgen op een lege computer

Wat ik deed: verse clone, geen `.env`, `node scripts/start.mjs` (het pad dat de README
voor Mac en Linux noemt).

Wat ik zag: "Onderdelen installeren. Dit duurt de eerste keer enkele minuten.",
"added 177 packages in 3s", "Scherm klaarzetten", geslaagde vite-build, daarna
"Hey Lola draait op http://localhost:3000" en "Hey Lola staat klaar op http://localhost:3000".
`GET /` gaf 200. Zonder enige sleutel start alles dus netjes.

Wat ik verwachtte: dat klopt. Maar met een te oude Node loop je op Linux vast (fout 3).

## 2. Echte antwoorden en de naam van de AI

Niet getest: ik heb geen gratis sleutels en vraag ze niet op in een sessie. Wat ik wel
deed: een verzonnen sleutel in `.env` (`GEMINI_API_KEY=AIzaVerzonnenSleutelDieNietBestaat`)
en daarmee de foutpaden bekeken. Zie fout 2 hieronder: dat pad is niet eerlijk.
Of de getoonde AI-naam bij een echt antwoord klopt, kan ik dus niet bevestigen.

## 3. Internet uit, foute sleutel, heel lange vraag

- Internet uit (echte netwerk-isolatie via `unshare -n`, `fetch` gaf `EAI_AGAIN`):
  `POST /api/chat` antwoordde
  `{"error":"Alle gekoppelde AI's zijn nu op pauze of aan hun limiet. Probeer het later opnieuw."}`
  Dat is onwaar: er was geen limiet en geen pauze, er was geen internet. Zie fout 2.
- Foute sleutel: `{"error":"Geen enkele AI kon antwoorden. gemini-helium: fout 400"}`,
  en bij `forceMode: "big_work"` dezelfde onware pauzemelding als hierboven. Zie fout 2.
- Heel lange vraag (39.015 tekens): geen crash, HTTP 500 met dezelfde 400-melding.
  200.000 tekens: HTTP 500, geen crash van de server.
- Noodstop aan (`POST /api/kill-switch {"active":true}`): `/api/chat` en
  `/api/citrep/run-round` gaven beide
  `{"error":"NOODSTOP is actief. Schakel Hey Lola eerst opnieuw in."}`. Dat is eerlijk
  en het werkt.

## 4. Kan een andere website of een ander toestel iets doen in Lola?

Wat ik deed, met de server op 127.0.0.1:3000:

- `curl -H 'Host: evil.com' /api/status` → **403**.
- `curl -X POST /api/kill-switch -H 'Origin: https://evil.example'` → **403**
  (`{"error":"Niet toegestaan vanaf deze plek."}`).
- `curl -X POST http://localhost:3000/api/kill-switch -H 'Origin: http://localhost:3000'`
  → **200**, en `Origin: http://127.0.0.1:3000` → **200**.

Wat ik verwachtte: dat klopt. De controle vergelijkt de oorsprong met de eigen host, dus
de echte app via `http://localhost:3000` blijft werken en een vreemde site of een vreemde
Hostnaam wordt geweigerd.

## 5. Zegt het scherm ergens iets dat niet waar is?

Ja, op twee plaatsen. Zie fout 1 en fout 2.

Positief, met bewijs:

- Zonder sleutel zegt `/api/chat` eerlijk:
  "Er is nog geen AI gekoppeld. Zet minstens één gratis sleutel in het bestand .env en
  start Hey Lola opnieuw."
- Skills: het scherm zegt "Deze skills zijn nog niet gebouwd." en de vakjes staan
  uitgeschakeld (`src/components/SettingsView.tsx`, `checked={false} disabled`). Dat is
  eerlijk. Kleine tegenstrijdigheid: `/api/status` levert diezelfde skills met
  `"enabled": true`, terwijl het scherm ze hard op uit zet. Voor een gebruiker onzichtbaar,
  maar wel een val voor wie daar later op verder bouwt.

## De fouten

### Fout 1: het scherm zegt dat er een invaller werkt terwijl er niemand is

Wat ik deed: `GET /api/status` op een verse installatie zonder sleutels.

Wat ik zag: bij beide manager-stoelen `"activeName":"niemand"`, `"isInvaller":true` en
`"invallerReason":"Claude staat uit; de beste gratis AI valt in."`. Het hoofdscherm toont
daarop de regel "Invaller actief op manager-stoel · klik op de keeshond voor details"
(`src/App.tsx`, `anyInvallerActive`), en Instellingen > Managers toont de badge
"Invaller actief" boven de naam "niemand" (`src/components/SettingsView.tsx`).
De oorzaak zit in `server/db.ts`: `modelOf` geeft `'niemand'` terug als er geen kandidaat
is, maar `isInvaller: !toegestaan` staat los van de vraag of er überhaupt een AI bestaat.

Wat ik verwachtte: geen invaller-claim als er geen enkele AI gekoppeld is. Dan hoort er
iets te staan als "Geen AI gekoppeld" en geen oranje "Invaller actief".

### Fout 2: een foute sleutel of geen internet wordt gemeld als "op pauze of aan hun limiet"

Wat ik deed: verzonnen sleutel, daarna `POST /api/chat` met een korte vraag, met
`forceMode: "big_work"`, en in een tweede ronde volledig zonder internet.

Wat ik zag: korte vraag → "Geen enkele AI kon antwoorden. gemini-helium: fout 400".
Groot werk en de offline sessie → "Alle gekoppelde AI's zijn nu op pauze of aan hun
limiet. Probeer het later opnieuw." In `server/ai.ts` wordt een 400 als "losse storing"
geklasseerd (1 minuut overslaan) en bestaat er één algemene eindmelding
("Alle gekoppelde AI's zijn nu op pauze of aan hun limiet"), ongeacht de echte oorzaak.

Wat ik verwachtte: de melding noemt de echte oorzaak. Bij geen internet iets als "Lola
raakt het internet niet", bij een geweigerde sleutel "De sleutel van deze AI werkt niet
meer, maak een nieuwe". En "probeer het later opnieuw" is misleidend: met een foute sleutel
blijft het voor altijd fout, hoe lang je ook wacht. De interne naam "gemini-helium" en
"fout 400" horen niet op het scherm van een gebruiker.

### Fout 3: op Mac en Linux geeft een te oude Node een kale stacktrace in plaats van uitleg

Wat ik deed: `node scripts/start.mjs` met Node 20.20.2 (het pad dat de README voor Mac en
Linux geeft), en ter vergelijking `start-lola.cmd` op Windows bekeken.

Wat ik zag: `Error [ERR_UNKNOWN_BUILTIN_MODULE]: No such built-in module: node:sqlite` met
een volledige stacktrace en niets in gewone taal. `scripts/start.mjs` bevat geen
versiecontrole. `start-lola.cmd` doet dat wel: het script controleert de Node-versie en
zegt "Hey Lola heeft Node.js 22.13 of nieuwer nodig. Download de LTS-versie op
https://nodejs.org".

Wat ik verwachtte: dezelfde vriendelijke controle in `scripts/start.mjs`, zodat README-stap
1 op elke computer werkt zoals beschreven en niet alleen op Windows.

## Wat ik niet kon testen

- Echte gratis sleutels (Gemini, Groq, OpenRouter): geen sleutels beschikbaar in deze
  omgeving. Dus niet getest: of een kort antwoord, de denktank, groot werk en een echte
  scoreronde inhoudelijk kloppen, en of de getoonde AI-naam bij elk antwoord de AI is die
  echt antwoordde.
- Claude als manager met een echte Claude: niet beschikbaar.
- Microfoon, "Hey Lola", voorlezen met een echte stem: geen microfoon of audio in deze
  omgeving.
- Windows: `start-lola.cmd`, automatisch opstarten en de installatie met één klik heb ik
  alleen in de code gelezen, niet uitgevoerd.
- De 18 thema's: niet visueel beoordeeld.
