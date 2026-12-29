# Schermpje, lokale AI en bewaker

Voor elke AI (of mens) die dit moet herstellen of aanpassen. Alles draait zonder Claude, Antigravity en internet, behalve de gratis online AI's van de ploeg zelf.
De bestanden staan in de map `lola` van de bouwploeg op de laptop. Een kopie zonder logs staat in HeyLola, tak `ploeg/samen`, map `.ploeg/baas/`.

## Wie doet wat

| Bestand | Taak |
|---|---|
| `aanzetten.mjs` | Zet aan wat uit staat. `--alles` = ook ploeg en schermpje. De knop "Por alle AI's" en `start.cmd` doen dit. |
| `bewaker.mjs` | Windows-taak "Hey Lola bewaker", elke 5 minuten. Roept `aanzetten.mjs` op en herstart de ploeg als die vastzit. |
| `baas.mjs` | De ploeg: deelt taken uit, test, laat nakijken, voegt samen. Schrijft via `status.mjs` elke 5 seconden `status.json`. |
| `schermpje.ps1` | Het venstertje. Leest alleen `status.json` en `lokaal.json`, elke 2 seconden. Schrijft alleen zijn plaats (`schermpje.json`) en de keuzes (`knoppen.json`). |
| `lokaal.mjs` | De lokale AI. Start een eigen Ollama op poort 11435 en schrijft tests. Stand in `lokaal.json`, verslag in `lokaal.log`. |
| `koeling.mjs` | Hitterem voor de videokaart. Mag strenger, nooit losser zonder ja van de eigenaar. |
| `status.mjs` | Rekent voortgang, fase en wie echt leeft uit. |
| `stand.mjs` | Zet de voortgang op tak `ploeg/stand` voor andere pc's. |
| `por-nu.mjs` | Roept de porstok op vanuit de knop of de bewaker. |
| `herstart.mjs` | Herstart `baas`, `lokaal`, `schermpje` of `alles`. |
| `terugzetten.mjs` | Zet een vroegere versie van een bestand terug. |
| `bewaar.ps1` | Zet een kopie op GitHub en weigert bij een privéwoord. |
| `..\wakker.ps1` | Houdt de laptop wakker zolang de ploeg werkt. Het scherm mag dan wel uit. |

## Knoppen

Standaard zie je de balk, de stap van nu met vier vakjes (bouwen, testen, nakijken, samen), een organigram, de temperatuur en de knoppen. Het organigram toont de twee managers en daaronder alleen wie echt leeft (`actief` in `status.json`, `antwoord` in `lokaal.json`), met de tijd sinds het laatste echte antwoord. Na 5 minuten stilte valt een AI weg, behalve als haar opdracht nog loopt. Bij een por slaat er een hamer op een tandwiel, en wie daarna antwoordt licht 20 seconden geel op. De balk stijgt alleen door echte gebeurtenissen (`status.mjs`) en zakt nooit. Temperatuur: oranje vanaf de rustgrens, rood 3 graden voor de stopgrens. Klik = details. Een rode regel komt er alleen bij een echt probleem. Houd dat zo: nieuwe info hoort bij de details.

Naast de graden staat het werkgeheugen in gebruik (oranje vanaf 80%, rood vanaf 92%), gelezen door het schermpje zelf. `stand.mjs` zet de voortgang voor andere pc's op tak `ploeg/stand` (`stand.json`), alleen bij een verandering en hoogstens elke 10 minuten.

Groen = aan, grijs = uit. De keuzes staan in `knoppen.json`: `{"por":15,"lokaal":"beide"}`.

- **Por**: Nu, Uit, 15, 30 of 60 minuten. `por-nu.mjs` roept de porstok op (`ao\porren.js`, bron: softwarefabriek `scripts/ploeg/porren.cjs`). Wie bezig is of op zijn limiet zit, krijgt niets. De laatste keer staat in `por.json`, het volledige verslag in `ao\porren.log`, de stand per aanbieder in `ao\aanbieders.json`.
- **Scherm**: vraagt Windows (SetThreadExecutionState) om scherm en laptop aan te laten. Er wordt geen instelling veranderd en het stopt als het schermpje sluit. Klep dicht = slaapstand: dat regelt Windows, deze knop houdt dat niet tegen.
- **Lokaal**: Uit (maakt `lokaal.pauze` en de videokaart vrij), Orchestrator + lokaal, of Enkel lokaal. Bij enkel lokaal krijgt geen enkele online AI werk; nakijken wacht. Wie al bezig was, maakt zijn beurt af.
  De lokale AI pauzeert zelf op batterij en bij te weinig geheugen. `koeling.mjs` houdt de videokaart koel: tussen opdrachten rust ze vanaf 70 graden tot 62, vanaf 79 stopt ze meteen tot 62, en zonder leesbare temperatuur werkt ze niet. Andere grenzen: `koeling.json`, bijvoorbeeld `{"rust":65,"stop":75}`.

Sluit iemand het schermpje met het kruisje, dan blijft het dicht tot de volgende porstok met de hand of `start.cmd`. Na een crash of herstart komt het vanzelf terug.
De bewaker is een Windows-taak die tot ongeveer 27 januari 2027 loopt.

## Als iets hapert

1. Schermpje weg of verkeerd: `node aanzetten.mjs --alles`. Een fout staat in `schermpje.fout`.
2. "STAAT STIL": `status.json` is ouder dan 90 seconden, dus `baas.mjs` ligt plat. De bewaker herstart binnen 5 minuten. Kijk in `baas.err`, `baas.log` en `bewaker.log`.
3. Lokale AI vast: het script herstart Ollama zelf na 90 seconden zonder antwoord (180 bij het laden). Zit het script vast, dan doet de bewaker het. Stop nooit een andere Ollama dan de pid in `ollama-pid.json`.
4. Ander lokaal model: zet de naam in `lokaal-model.txt` en haal het op met `ollama pull` (omgeving `OLLAMA_HOST=127.0.0.1:11435`).

## Iets veilig aanpassen

1. Pas het bestand aan in de map `lola` zelf, niet in `repo\.ploeg\baas`: dat is maar de kopie.
2. `node --check <bestand>`. Een .ps1 bewaar je als UTF-8 met BOM.
3. `node herstart.mjs schermpje` (of `baas`, `lokaal`, `alles`).
4. Test wat je raakte: `knoptest.ps1` (knoppen), `orgtest.ps1` (organigram met verzonnen AI's), `portest.ps1` (echte por), `koeltest.ps1` (hitterem met lage grenzen). Kijk daarna enkele minuten mee in `baas.log` of `lokaal.log`.
5. `powershell -NoProfile -ExecutionPolicy Bypass -File bewaar.ps1 -bericht "wat je deed"`.
6. Fout? `node terugzetten.mjs <bestand> lijst` en dan `node terugzetten.mjs <bestand> <commit>`. Wat er stond, blijft bewaard als `.voorterug`.

Nog niet geprobeerd: `herstart.mjs` met `baas`, `lokaal` of `alles`. Met `schermpje` werkt het.

## Regels

- Een lokale AI keurt nooit iets goed. Haar tests gaan per vijf naar een andere AI.
- Het venster steelt nooit de focus en toont niets privés. Pas je het aan, controleer dan eerst of PowerShell het kan lezen, sluit het oude en start `schermpje.vbs`.
- Zoek je een draaiend script via de opdrachtregel, sluit dan je eigen proces uit (`$PID`), anders vind je altijd jezelf.
- Stoppen: maak het bestand `baas.stop`.
