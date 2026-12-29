// Bewaker: draait elke 5 minuten via Windows Taakplanner ("Hey Lola bewaker"). Herstart de ploegbaas als die gecrasht of vastgelopen is.
// Stoppen: maak een bestand baas.stop in deze map, of zet de taak uit in Taakplanner.
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
const hier = import.meta.dirname, log = (s) => appendFileSync(`${hier}\\bewaker.log`, `${new Date().toISOString()} ${s}\n`);
const ps = (c) => (spawnSync("powershell.exe", ["-NoProfile", "-Command", c], { encoding: "utf8", windowsHide: true, timeout: 60_000 }).stdout ?? "").trim();
const los = (c) => spawnSync("powershell.exe", ["-NoProfile", "-Command", c], { windowsHide: true, stdio: "ignore", timeout: 30_000 }); // zonder leiding, anders wacht de bewaker op de baas
const js = (f, x) => { try { return JSON.parse(readFileSync(`${hier}\\${f}`, "utf8")); } catch { return x; } };
const accu = ps("$b=Get-CimInstance Win32_Battery | select -First 1; if($b){\"$($b.EstimatedChargeRemaining) $($b.BatteryStatus)\"}").split(" ").map(Number);
if (accu.length === 2) writeFileSync(`${hier}\\accu.json`, JSON.stringify({ pct: accu[0], laadt: accu[1] !== 1, tijd: Date.now() }));
if (existsSync(`${hier}\\baas.stop`)) process.exit(0);
spawnSync(process.execPath, [`${hier}\\aanzetten.mjs`], { windowsHide: true, timeout: 180_000, stdio: "ignore" }); // lokale AI en wakker houden
const taken = Object.keys(js("taken.json", {})), st = js("staat.json", { taken: {} }).taken;
const af = taken.length && taken.every((id) => st[id]?.stand === "klaar"), knop = js("knoppen.json", { por: 15, lokaal: "beide" }), enkel = knop.lokaal === "enkel"; // af = Hey Lola is klaar, dan blijft alleen porren over
const pids = ps("Get-CimInstance Win32_Process -Filter \"name='node.exe'\" | ? {$_.CommandLine -match '\\bbaas\\.mjs'} | % ProcessId").split(/\s+/).filter(Boolean);
let oud = Infinity; try { oud = (Date.now() - statSync(`${hier}\\verslag.md`).mtimeMs) / 60_000; } catch { /* nog geen verslag */ }
spawnSync(process.execPath, [`${hier}\\stand.mjs`], { windowsHide: true, timeout: 150_000, stdio: "ignore" }); // stand voor de andere pc, tak ploeg/stand
// Orchestrator: elk uur "ga verder" naar stilliggende AI's buiten de ploeg (Kiro, Antigravity, Codex). Vraagt een online manager erom (refs/por/vraag), dan meteen en naar iedereen.
try {
  const sf = "https://github.com/BigD2920/softwarefabriek.git", por = `${process.env.USERPROFILE}\\ao\\porren.js`, git = (...a) => spawnSync("git", a, { encoding: "utf8", windowsHide: true, timeout: 30_000, cwd: `${hier}\\repo` });
  const vraag = /refs\/por\/vraag/.test(git("ls-remote", sf, "refs/por/vraag").stdout ?? ""), laatst = js("por.json", { t: 0 }).t;
  if (existsSync(por) && !enkel && (vraag || (knop.por > 0 && Date.now() - laatst > (knop.por - 1) * 60_000))) {
    if (vraag) git("push", "-q", sf, ":refs/por/vraag"); spawnSync(process.execPath, [`${hier}\\por-nu.mjs`, "--auto"], { windowsHide: true, timeout: 560_000, stdio: "ignore" }); log(`gepord${vraag ? " op vraag van de manager" : ""}: ${js("por.json", {}).uit ?? "?"}`);
  }
} catch (e) { log(`aanspreken lukte niet: ${e.message}`); }
if (af) process.exit(0);
// Echte vooruitgang = iets samengevoegd, een oordeel, of een stap die verspringt. Alleen draaien telt niet.
let vast = "";
try {
  const s = js("status.json", {}), alles = js("staat.json", { taken: {} }).taken, n = readdirSync(`${hier}\\oordelen`).length;
  const teken = [spawnSync("git", ["-C", `${hier}\\repo`, "rev-parse", "ploeg/samen"], { encoding: "utf8", windowsHide: true }).stdout?.trim(), n, ...Object.entries(alles).map(([i, t]) => `${i}:${t.stand}`)].join("|");
  const v = js("vooruitgang.json", {}), nu = Date.now(), beschikbaar = !enkel && (s.ais ?? 0) - (s.rust ?? 0) > 0;
  const w = v.teken === teken ? { ...v } : { teken, sinds: nu, stil: 0, keer: 0 };
  w.stil = s.bezig || !beschikbaar ? 0 : w.stil || nu; if (!beschikbaar) w.sinds = nu; // wie op zijn limiet zit, telt niet als stilstand
  if (pids.length === 1 && oud < 10 && beschikbaar && nu - (w.actie ?? 0) > 20 * 60_000 && ((w.stil && nu - w.stil > 15 * 60_000) || nu - w.sinds > 120 * 60_000)) {
    vast = w.stil ? s.wacht || "er waren vrije AI's, maar niemand kreeg werk" : "er werd gewerkt, maar twee uur lang kwam er niets af";
    writeFileSync(`${hier}\\stilstand.json`, JSON.stringify({ sinds: w.stil || w.sinds, tijd: nu, reden: vast })); appendFileSync(`${hier}\\stilstand.md`, `- ${new Date().toISOString()}: ${vast}. Actie: werk aan andere AI's gegeven${w.keer ? " en iedereen in Orchestrator aangesproken" : ""}.\n`);
    w.actie = nu; w.sinds = nu; w.stil = 0; w.keer = (w.keer ?? 0) + 1;
    if (w.keer > 1) writeFileSync(`${hier}\\por.json`, JSON.stringify({ t: 0 })); // de volgende ronde port meteen
  }
  writeFileSync(`${hier}\\vooruitgang.json`, JSON.stringify(w));
} catch (e) { log(`vooruitgang nakijken lukte niet: ${e.message}`); }
// Zette BigD de Gemini-sleutel erin of haalde hij ze weg, dan start de baas opnieuw. Alleen ja of nee, nooit de waarde.
const sleutel = ps("[bool][Environment]::GetEnvironmentVariable('GEMINI_API_KEY','User')") === "True";
if (!vast && js("status.json", {}).gemini !== undefined && sleutel !== js("status.json", {}).gemini) vast = sleutel ? "Gemini doet mee" : "Gemini doet niet meer mee";
if (pids.length === 1 && oud < 10 && !vast) process.exit(0);
const vorige = js("bewaker.json", { keren: [] }).keren.filter((t) => Date.now() - t < 3600_000);
if (vorige.length >= 6 && Date.now() - Math.max(...vorige) < 9 * 60_000) process.exit(0); // crasht hij telkens, dan om de tien minuten opnieuw proberen, nooit opgeven
log(vast ? `herstart: ${vast}` : pids.length > 1 ? `${pids.length} bazen tegelijk, ik hou er een over` : pids.length ? `baas reageert al ${Math.round(oud)} minuten niet, herstart` : "baas draaide niet, herstart");
for (const p of pids) spawnSync("taskkill", ["/PID", p, "/T", "/F"], { windowsHide: true });
// alleen de losse helpers van de vorige baas, herkenbaar aan hun vaste opdracht
for (const p of ps("Get-CimInstance Win32_Process | ? {$_.Name -in 'kilo.exe','opencode.exe' -and $_.CommandLine -match 'Lees .ploeg/opdracht.md'} | % ProcessId").split(/\s+/).filter(Boolean)) spawnSync("taskkill", ["/PID", p, "/T", "/F"], { windowsHide: true });
if (vast) try { const s = js("staat.json", null); if (s) { for (const t of Object.values(s.taken)) if (t.stand !== "klaar") t.wie = ""; writeFileSync(`${hier}\\staat.json`, JSON.stringify(s, null, 2)); } } catch { /* de baas leest gewoon de oude stand */ }
writeFileSync(`${hier}\\bewaker.json`, JSON.stringify({ keren: [...vorige, Date.now()] }));
los(`$env:GEMINI_API_KEY=[Environment]::GetEnvironmentVariable('GEMINI_API_KEY','User'); Start-Process node -ArgumentList 'baas.mjs' -WorkingDirectory '${hier}' -WindowStyle Hidden -RedirectStandardError '${hier}\\baas.err'`); // verborgen console, zodat de hulpjes geen vensters openen
