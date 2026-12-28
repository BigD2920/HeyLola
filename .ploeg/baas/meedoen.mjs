// Voor programma's die BigD zelf start (Kilo, Orchestrator, ...): node meedoen.mjs <naam> geeft een vrije taak en een eigen map.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
const hier = import.meta.dirname, js = (f, x) => { try { return JSON.parse(readFileSync(`${hier}\\${f}`, "utf8")); } catch { return x; } };
const naam = String(process.argv[2] ?? "").toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 20);
if (!naam) { console.log("Gebruik: node meedoen.mjs <naam van je programma>"); process.exit(1); }
const taken = js("taken.json", {}), st = () => js("staat.json", { taken: {} }).taken, ext = js("extern.json", {});
let id = Object.keys(ext).find((k) => ext[k] === naam && taken[k] && st()[k]?.stand !== "klaar" && !["nakijken"].includes(st()[k]?.stand));
if (!id) {
  const s = st(); id = Object.keys(taken).find((k) => !ext[k] && (!s[k] || s[k].stand === "klaargezet") && taken[k].na.every((n) => s[n]?.stand === "klaar"));
  if (!id) { console.log("Er is nu geen vrije taak: alles wat mag beginnen, is al uitgedeeld. Zeg dat in een zin en stop. Doe niets anders."); process.exit(0); }
  ext[id] = naam; writeFileSync(`${hier}\\extern.json`, JSON.stringify(ext));
}
let map = ""; for (let i = 0; i < 60 && !map; i++) { const t = st()[id]; if (t?.wie === naam && t.sessie && existsSync(`${hier}\\werk\\${t.sessie}\\.ploeg`)) map = `${hier}\\werk\\${t.sessie}`; else await new Promise((r) => setTimeout(r, 2000)); }
if (!map) { const e = js("extern.json", {}); delete e[id]; writeFileSync(`${hier}\\extern.json`, JSON.stringify(e)); console.log("De ploegbaas gaf geen map. Hij draait misschien niet. Zeg dat en stop."); process.exit(1); }
console.log(`JOUW TAAK: ${id} (${taken[id].naam})
JOUW MAP: ${map}

Werk alleen in die map. Niemand anders doet deze taak, je krijgt ze voor jezelf.
1. Kijk met git status of er al werk ligt. Zo ja, maak dat af.
2. Lees in die map README.md, .ploeg\\BOUWPLAN.md en .ploeg\\taken\\${id}.md. Voer die taak helemaal uit.
3. Wijzig alleen bestanden die passen bij: ${taken[id].mag.join("  ")}
4. Draai in die map: npm test, npm run lint, npm run build. Los fouten op zonder tests af te zwakken.
5. Schrijf als allerlaatste .ploeg\\klaar.md met wat je maakte en de testuitslag. Daarna controleert de ploeg je werk vanzelf.
Geen commit, push of pull request, niets installeren, niets betaalds, geen vragen stellen. Lees geen andere mappen op deze computer.${st()[id]?.les ? `\nEen vorige poging werd afgekeurd om: ${st()[id].les.slice(0, 3000)}` : ""}
Klaar? Draai dan opnieuw: node ${hier}\\meedoen.mjs ${naam}  en doe de volgende taak, tot er geen meer is.`);
