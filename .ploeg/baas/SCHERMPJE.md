# Schermpje, lokale AI en bewaker

Voor elke AI (of mens) die dit moet herstellen of aanpassen. Alles draait zonder Claude, Antigravity en internet, behalve de gratis online AI's van de ploeg zelf.
De bestanden staan in de map `lola` van de bouwploeg op de laptop. Een kopie zonder logs staat in HeyLola, tak `ploeg/samen`, map `.ploeg/baas/`.

## Wie doet wat

| Bestand | Taak |
|---|---|
| `aanzetten.mjs` | Zet aan wat uit staat. `--alles` = ook ploeg en schermpje. De knop "Por alle AI's" en `start.cmd` doen dit. |
| `bewaker.mjs` | Windows-taak "Hey Lola bewaker", elke 5 minuten. Roept `aanzetten.mjs` op en herstart de ploeg als die vastzit. |
| `baas.mjs` | De ploeg: deelt taken uit, test, laat nakijken, voegt samen. Schrijft via `status.mjs` elke 5 seconden `status.json`. |
| `schermpje.ps1` | Het venstertje. Leest alleen `status.json` en `lokaal.json`, elke 2 seconden. Schrijft alleen zijn plaats en knoppen in `schermpje.json`. |
| `lokaal.mjs` | De lokale AI. Start een eigen Ollama op poort 11435 en schrijft tests. Stand in `lokaal.json`, verslag in `lokaal.log`. |
| `..\wakker.ps1` | Houdt de laptop wakker zolang de ploeg werkt. Het scherm mag dan wel uit. |

## Knoppen

- **Lokale AI: AAN / UIT.** Uit maakt het bestand `lokaal.pauze` en maakt de videokaart vrij. START betekent dat het script stilligt; klikken start het.
  WACHT betekent dat de lokale AI zelf pauzeert: op batterij, 84 graden of warmer (verder onder 70), of te weinig geheugen.
- **Scherm blijft aan: AAN / UIT.** Vraagt Windows (SetThreadExecutionState) om scherm en laptop aan te laten. Er wordt geen instelling veranderd.
  Sluit het schermpje, dan is alles vanzelf weer gewoon. Klep dicht = slaapstand: dat regelt Windows en deze knop houdt dat niet tegen.

## Als iets hapert

1. Schermpje weg of verkeerd: `node aanzetten.mjs --alles`. Een fout staat in `schermpje.fout`.
2. "STAAT STIL": `status.json` is ouder dan 90 seconden, dus `baas.mjs` ligt plat. De bewaker herstart binnen 5 minuten. Kijk in `baas.err`, `baas.log` en `bewaker.log`.
3. Lokale AI vast: het script herstart Ollama zelf na 90 seconden zonder antwoord (180 bij het laden). Zit het script vast, dan doet de bewaker het. Stop nooit een andere Ollama dan de pid in `ollama-pid.json`.
4. Ander lokaal model: zet de naam in `lokaal-model.txt` en haal het op met `ollama pull` (omgeving `OLLAMA_HOST=127.0.0.1:11435`).

## Regels

- Een lokale AI keurt nooit iets goed. Haar tests gaan per vijf naar een andere AI.
- Het venster steelt nooit de focus en toont niets privés. Pas je het aan, controleer dan eerst of PowerShell het kan lezen, sluit het oude en start `schermpje.vbs`.
- Zoek je een draaiend script via de opdrachtregel, sluit dan je eigen proces uit (`$PID`), anders vind je altijd jezelf.
- Stoppen: maak het bestand `baas.stop`.
