// Herstart één onderdeel, of alles: node herstart.mjs baas | lokaal | schermpje | alles
// Stopt alleen onze eigen scripts uit deze map en zet daarna aan wat uit staat. Raakt pauzes, knoppen en grenzen niet aan.
import { spawnSync } from "node:child_process";
const hier = import.meta.dirname, wat = process.argv[2], ps = (c) => spawnSync("powershell.exe", ["-NoProfile", "-Command", c], { encoding: "utf8", windowsHide: true, timeout: 60_000 }).stdout ?? "";
const zoek = { baas: "\\bbaas\\.mjs\"?\\s*$", lokaal: "\\blokaal\\.mjs\"?\\s*$", schermpje: "schermpje\\.ps1\"?\\s*$" };
if (wat !== "alles" && !zoek[wat]) { console.error("Gebruik: node herstart.mjs baas | lokaal | schermpje | alles"); process.exit(2); }
for (const n of wat === "alles" ? Object.keys(zoek) : [wat]) {
  const pids = ps(`Get-CimInstance Win32_Process -Filter "Name='node.exe' or Name='powershell.exe'" | ? { $_.ProcessId -ne $PID -and $_.CommandLine -match '${zoek[n].replaceAll("'", "''")}' } | % ProcessId`).split(/\s+/).filter(Boolean);
  for (const p of pids) spawnSync("taskkill", ["/PID", p, "/F"], { windowsHide: true }); // zonder /T: een AI die nog bouwt wordt door de baas hervat
  console.log(`${n}: ${pids.length ? "gestopt" : "draaide niet"}`);
}
console.log((spawnSync(process.execPath, [`${hier}\\aanzetten.mjs`, "--alles"], { encoding: "utf8", windowsHide: true, timeout: 180_000 }).stdout ?? "").trim() || "alles draait al");
