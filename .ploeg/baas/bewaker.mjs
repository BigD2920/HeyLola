// Bewaker: draait elke 5 minuten via Windows Taakplanner ("Hey Lola bewaker"). Herstart de ploegbaas als die gecrasht of vastgelopen is.
// Stoppen: maak een bestand baas.stop in deze map, of zet de taak uit in Taakplanner.
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
const hier = import.meta.dirname, log = (s) => appendFileSync(`${hier}\\bewaker.log`, `${new Date().toISOString()} ${s}\n`);
const ps = (c) => (spawnSync("powershell.exe", ["-NoProfile", "-Command", c], { encoding: "utf8", windowsHide: true, timeout: 60_000 }).stdout ?? "").trim();
const los = (c) => spawnSync("powershell.exe", ["-NoProfile", "-Command", c], { windowsHide: true, stdio: "ignore", timeout: 30_000 }); // zonder leiding, anders wacht de bewaker op de baas
const js = (f, x) => { try { return JSON.parse(readFileSync(`${hier}\\${f}`, "utf8")); } catch { return x; } };
const accu = ps("$b=Get-CimInstance Win32_Battery | select -First 1; if($b){\"$($b.EstimatedChargeRemaining) $($b.BatteryStatus)\"}").split(" ").map(Number);
if (accu.length === 2) writeFileSync(`${hier}\\accu.json`, JSON.stringify({ pct: accu[0], laadt: accu[1] !== 1, tijd: Date.now() }));
if (existsSync(`${hier}\\baas.stop`)) process.exit(0);
const taken = Object.keys(js("taken.json", {})), st = js("staat.json", { taken: {} }).taken;
if (taken.length && taken.every((id) => st[id]?.stand === "klaar")) process.exit(0); // alles af
const pids = ps("Get-CimInstance Win32_Process -Filter \"name='node.exe'\" | ? {$_.CommandLine -match '\\bbaas\\.mjs'} | % ProcessId").split(/\s+/).filter(Boolean);
let oud = Infinity; try { oud = (Date.now() - statSync(`${hier}\\verslag.md`).mtimeMs) / 60_000; } catch { /* nog geen verslag */ }
// Orchestrator: elk uur "ga verder" naar stilliggende AI's buiten de ploeg (Kiro, Antigravity, Codex). Vraagt een online manager erom (refs/por/vraag), dan meteen en naar iedereen.
try {
  const sf = "https://github.com/BigD2920/softwarefabriek.git", por = `${process.env.USERPROFILE}\\ao\\porren.js`, git = (...a) => spawnSync("git", a, { encoding: "utf8", windowsHide: true, timeout: 30_000, cwd: `${hier}\\repo` });
  const vraag = /refs\/por\/vraag/.test(git("ls-remote", sf, "refs/por/vraag").stdout ?? ""), laatst = js("por.json", { t: 0 }).t;
  if (existsSync(por) && (vraag || Date.now() - laatst > 3600_000)) {
    writeFileSync(`${hier}\\por.json`, JSON.stringify({ t: Date.now() })); if (vraag) git("push", "-q", sf, ":refs/por/vraag");
    spawnSync(process.execPath, ["--no-warnings", por, ...(vraag ? [] : ["--zonder-ploeg"])], { windowsHide: true, timeout: 200_000, stdio: "ignore" }); log(`Orchestrator aangesproken${vraag ? " op vraag van de manager" : ""}`);
  }
} catch (e) { log(`aanspreken lukte niet: ${e.message}`); }
if (pids.length === 1 && oud < 10) process.exit(0);
const vorige = js("bewaker.json", { keren: [] }).keren.filter((t) => Date.now() - t < 3600_000);
if (vorige.length >= 6 && Date.now() - Math.max(...vorige) < 9 * 60_000) process.exit(0); // crasht hij telkens, dan om de tien minuten opnieuw proberen, nooit opgeven
log(pids.length > 1 ? `${pids.length} bazen tegelijk, ik hou er een over` : pids.length ? `baas reageert al ${Math.round(oud)} minuten niet, herstart` : "baas draaide niet, herstart");
for (const p of pids) spawnSync("taskkill", ["/PID", p, "/T", "/F"], { windowsHide: true });
// alleen de losse helpers van de vorige baas, herkenbaar aan hun vaste opdracht
for (const p of ps("Get-CimInstance Win32_Process | ? {$_.Name -in 'kilo.exe','opencode.exe' -and $_.CommandLine -match 'Lees .ploeg/opdracht.md'} | % ProcessId").split(/\s+/).filter(Boolean)) spawnSync("taskkill", ["/PID", p, "/T", "/F"], { windowsHide: true });
writeFileSync(`${hier}\\bewaker.json`, JSON.stringify({ keren: [...vorige, Date.now()] }));
los(`Start-Process node -ArgumentList 'baas.mjs' -WorkingDirectory '${hier}' -WindowStyle Hidden -RedirectStandardError '${hier}\\baas.err'`); // verborgen console, zodat de hulpjes geen vensters openen
if (!ps("Get-CimInstance Win32_Process -Filter \"name='powershell.exe'\" | ? {$_.CommandLine -match 'File .*wakker.ps1'} | % ProcessId")) los(`Start-Process powershell -ArgumentList '-NoProfile -ExecutionPolicy Bypass -File ${hier}\\..\\wakker.ps1' -WindowStyle Hidden`);
