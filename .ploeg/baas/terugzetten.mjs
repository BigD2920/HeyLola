// Zet een script terug naar een bewaarde versie: node terugzetten.mjs <bestand> [commit]. Zonder commit: de laatste bewaarde versie.
// Lijst van versies: node terugzetten.mjs <bestand> lijst. De huidige versie blijft bewaard als <bestand>.voorterug.
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, writeFileSync } from "node:fs";
const hier = import.meta.dirname, [f, c = "origin/ploeg/samen"] = process.argv.slice(2), git = (...a) => spawnSync("git", ["-C", `${hier}\\repo`, ...a], { windowsHide: true, timeout: 60_000 });
if (!f || !/^[\w-]+\.(mjs|ps1|md|cmd|vbs)$/.test(f)) { console.error("Gebruik: node terugzetten.mjs <bestand> [commit | lijst]"); process.exit(2); }
git("fetch", "-q", "origin", "ploeg/samen");
if (c === "lijst") { console.log(git("log", "-15", "--format=%h %ad %s", "--date=format:%d-%m %H:%M", "origin/ploeg/samen", "--", `.ploeg/baas/${f}`).stdout.toString()); process.exit(0); }
const r = git("show", `${c}:.ploeg/baas/${f}`); if (r.status) { console.error(r.stderr.toString()); process.exit(1); }
if (existsSync(`${hier}\\${f}`)) copyFileSync(`${hier}\\${f}`, `${hier}\\${f}.voorterug`);
writeFileSync(`${hier}\\${f}`, r.stdout); console.log(`${f} staat terug op ${c}. Herstart nu het onderdeel met herstart.mjs.`);
