# Stap 18: snel standaardmodel (#613)

Het standaardmodel gemini-helium geeft time-outs. Vervang het in DEFAULT_PROVIDERS door gemini-flash-lite-latest en zet bestaande databases om (een bestaande gemini-helium-rij mag niet blijven winnen). Verlaag TIMEOUT_MS voor een gewone vraag naar 20 seconden.

Wijzig alleen: `server/(db of ai).ts` `tests/18-model.test.ts`

Klaar als npm test, npm run lint en npm run build slagen.
