# Stap 20: starten als eigen venster (#614)

Op Windows: open Chrome met --app=http://localhost:PORT (anders Edge, anders de gewone browser). Geen shell met invoer van buiten. Controleer of de server draait via 127.0.0.1 met minstens 5 s wachttijd. Zet de keuze van het programma in een zuivere functie in scripts/venster.cjs en test die. Neem venster.cjs ook mee in de installer-workflow.

Wijzig alleen: `scripts/(start.mjs of launcher.cjs of venster.cjs)` `installer/(hey-lola.nsi of start-lola.cmd)` `.github/workflows/windows-installer.yml` `tests/20-venster.test.ts`

Klaar als npm test, npm run lint en npm run build slagen.
