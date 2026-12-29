// Schrijft om de 5 seconden status.json voor het kleine schermpje (schermpje.ps1). Draait binnen de ploegbaas. Bevat geen privegegevens.
import { existsSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from "node:fs";
const hier = import.meta.dirname, js = (f, x) => { try { return JSON.parse(readFileSync(`${hier}\\${f}`, "utf8")); } catch { return x; } };
const uur = (ms) => new Date(ms).toLocaleTimeString("nl-BE", { hour: "2-digit", minute: "2-digit" });
export function schrijfStatus(staat, ploeg) {
  const taken = js("taken.json", {}), top = js("voortgang.json", {}), nu = Date.now(), st = staat.taken ?? {}, stappen = [];
  for (const [id, taak] of Object.entries(taken).filter(([, t]) => !t.extra)) {
    const t = st[id], af = t?.sessie && existsSync(`${hier}\\werk\\${t.sessie}\\.ploeg\\klaar.md`);
    let p = 0, zin = "nog niet begonnen", wie = "";
    if (t) {
      if (t.stand === "klaar") { p = 100; zin = "klaar"; }
      else if (t.stand === "nakijken") { p = 75; zin = "wordt nagekeken"; wie = [...(staat.nu ?? [])].find(([, w]) => w === `nakijken ${id}`)?.[0] ?? "wacht op vrije nakijker"; }
      else if (t.stand.startsWith("terug")) { p = 55; zin = t.stand.replace("terug", "terug voor verbetering"); wie = t.wie; }
      else if (t.stand === "bezig") { p = af ? 60 : 25; zin = af ? "wordt getest" : "wordt gebouwd"; wie = t.wie; }
      else if (t.stand === "wacht op start met de hand") { p = 10; zin = "uitgedeeld"; wie = t.wie; }
      else if (t.sessie || t.hervat) { p = 25; zin = "wacht op een vrije AI"; }
    }
    top[id] = p === 100 ? 100 : Math.max(p, Math.min(99, top[id] ?? 0));
    stappen.push({ naam: (taak.naam ?? id).replace(/^Stap /, ""), p: top[id], zin, wie });
  }
  top._pct = Math.max(top._pct ?? 0, Math.round(stappen.reduce((n, x) => n + x.p, 0) / Math.max(1, stappen.length))); // komt er een stap bij, dan blijft de balk staan in plaats van te zakken
  writeFileSync(`${hier}\\voortgang.json`, JSON.stringify(top));
  let laatste = 0; try { for (const f of readdirSync(`${hier}\\logs`)) laatste = Math.max(laatste, statSync(`${hier}\\logs\\${f}`).mtimeMs); } catch { /* nog geen logs */ }
  const pauze = Object.entries(staat.pauze ?? {}).filter(([id, v]) => v > nu && ploeg.some((l) => l.id === id)), bezig = (staat.nu ?? []).length;
  const extra = Object.entries(taken).filter(([, t]) => t.extra), a = js("accu.json", null);
  // Claude raakt claude.nu aan bij elke controle. Blijft dat 90 minuten uit, dan is de gratis AI met de beste punten manager.
  let claude = 0; try { claude = statSync(`${hier}\\claude.nu`).mtimeMs; } catch { /* nooit geweest */ }
  const best = [...ploeg].sort((a, b) => (staat.punten?.[b.id] ?? 0) - (staat.punten?.[a.id] ?? 0))[0]?.id ?? "ploegbaas";
  // Waarom ligt het stil, en wanneer gaat het verder?
  let wacht = pauze.length === ploeg.length ? `alle gratis limieten zijn even op, verder om ${uur(Math.min(...pauze.map(([, v]) => v)))}` : "";
  if (!wacht && !bezig) for (const [id, t] of Object.entries(st).filter(([, t]) => t.stand === "nakijken")) {
    const mag = ploeg.filter((l) => !(t.makers ?? [t.wie]).includes(l.id)), vrijOm = Math.min(...mag.map((l) => staat.pauze?.[l.id] ?? 0));
    if (!mag.length) wacht = `iedereen schreef mee aan ${id}, er is een nieuwe AI nodig om het na te kijken`; else if (vrijOm > nu) wacht = `wie ${id} mag nakijken zit op zijn limiet, verder om ${uur(vrijOm)}`;
  }
  const stil = js("stilstand.json", null); if (!wacht && !bezig && stil && nu - stil.tijd < 1200_000) wacht = `stond stil sinds ${uur(stil.sinds)}: ${stil.reden}. Herstart om ${uur(stil.tijd)}`;
  const uit = { gemini: Boolean(process.env.GEMINI_API_KEY), manager: nu - claude < 90 * 60_000 ? "Claude" : `${best} (invaller)`, tijd: nu, laatste, pct: top._pct, klaar: stappen.filter((x) => x.p === 100).length, totaal: stappen.length, bezig, ais: ploeg.length,
    wacht, rust: pauze.length,
    accu: a && !a.laadt && nu - a.tijd < 900_000 ? a.pct : -1, fouten: `${extra.filter(([id]) => st[id]?.stand === "klaar").length} van ${extra.length}`, stappen };
  writeFileSync(`${hier}\\status.tmp`, JSON.stringify(uit)); renameSync(`${hier}\\status.tmp`, `${hier}\\status.json`);
}
