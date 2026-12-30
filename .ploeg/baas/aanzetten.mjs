// Zet aan wat hoort te draaien en niet draait. Heeft geen AI nodig. Wordt gebruikt door de knop "Por alle AI's", start.cmd en de bewaker.
//   node aanzetten.mjs            wakker houden + lokale AI (de bewaker, elke 5 minuten)
//   node aanzetten.mjs --alles    ook de ploeg en het schermpje (de knop en start.cmd)
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
const hier = import.meta.dirname, alles = process.argv.includes("--alles"), log = (s) => { console.log(s); appendFileSync(`${hier}\\bewaker.log`, `${new Date().toISOString()} ${s}\n`); };
const ps = (c) => (spawnSync("powershell.exe", ["-NoProfile", "-Command", c], { encoding: "utf8", windowsHide: true, timeout: 60_000 }).stdout ?? "").trim();
const los = (c) => spawnSync("powershell.exe", ["-NoProfile", "-Command", c], { windowsHide: true, stdio: "ignore", timeout: 30_000 });
const js = (f, x) => { try { return JSON.parse(readFileSync(`${hier}\\${f}`, "utf8")); } catch { return x; } };
// $PID eruit: anders vindt de zoekopdracht zichzelf en lijkt alles altijd te draaien (dat was een echte fout)
const draait = ps("Get-CimInstance Win32_Process -Filter \"name='node.exe' or name='powershell.exe' or name='ollama.exe'\" | ? {$_.ProcessId -ne $PID} | % {\"$($_.ProcessId) $($_.Name) $($_.CommandLine)\"}").split(/\r?\n/);
const vind = (r) => draait.filter((x) => r.test(x)).map((x) => x.split(" ")[0]);

if (alles) rmSync(`${hier}\\baas.stop`, { force: true });
if (existsSync(`${hier}\\baas.stop`)) process.exit(0);
if (alles && !vind(/node\.exe.*\bbaas\.mjs"?\s*$/).length) { log("ploeg stond uit, gestart"); los(`$env:GEMINI_API_KEY=[Environment]::GetEnvironmentVariable('GEMINI_API_KEY','User'); Start-Process node -ArgumentList 'baas.mjs' -WorkingDirectory '${hier}' -WindowStyle Hidden -RedirectStandardError '${hier}\\baas.err'`); }
if (!vind(/powershell\.exe.*-File .*wakker\.ps1"?\s*$/).length) { log("wakker houden stond uit, gestart"); los(`Start-Process powershell -ArgumentList '-NoProfile -ExecutionPolicy Bypass -File ${hier}\\..\\wakker.ps1' -WindowStyle Hidden`); }
if ((alles || !js("schermpje.json", {}).dicht) && !vind(/powershell\.exe.*-File .*schermpje\.ps1"?\s*$/).length) { log("schermpje stond uit, gestart"); spawnSync("wscript.exe", [`${hier}\\schermpje.vbs`], { windowsHide: true }); }

// Lokale AI: het script zelf herstart Ollama na 90 seconden stilte. Hier vangen we op dat het script zelf vastzit of weg is.
if (existsSync(`${hier}\\lokaal-model.txt`) && existsSync(`${process.env.LOCALAPPDATA}\\Programs\\Ollama\\ollama.exe`)) {
  const l = js("lokaal.json", {}), pids = vind(/node\.exe.*\blokaal\.mjs"?\s*$/), nu = Date.now();
  let reden = !pids.length ? "draaide niet" : pids.length > 1 ? "draaide dubbel" : nu - (l.tijd ?? 0) > 120_000 ? "script zat vast" : l.vraagLoopt && nu - l.laatsteToken > 300_000 ? "model antwoordde al 5 minuten niet" : "";
  if (!reden && !l.pauze) try { await fetch("http://127.0.0.1:11435/api/version", { signal: AbortSignal.timeout(10_000) }); } catch { if (nu - (l.herstartOp ?? 0) > 120_000) reden = "Ollama reageerde niet"; }
  if (reden) {
    log(`lokale AI herstart: ${reden}`);
    for (const p of pids) spawnSync("taskkill", ["/PID", p, "/T", "/F"], { windowsHide: true });
    const o = String(js("ollama-pid.json", {}).pid ?? ""); if (o && vind(/ollama\.exe/).includes(o)) spawnSync("taskkill", ["/PID", o, "/T", "/F"], { windowsHide: true }); // alleen onze eigen Ollama
    if (reden !== "draaide niet") writeFileSync(`${hier}\\lokaal.json`, JSON.stringify({ ...l, tijd: 0, herstartOp: nu })); // zo toont het schermpje de herstart
    los(`Start-Process node -ArgumentList 'lokaal.mjs' -WorkingDirectory '${hier}' -WindowStyle Hidden -RedirectStandardError '${hier}\\lokaal.err'`);
  }
}
