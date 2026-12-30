// Lokale AI: werkt nonstop, zonder internet en zonder limiet. Ze maakt een kleine fout in de code van Hey Lola die geen enkele test merkt,
// en schrijft dan een test die ze wel merkt. Het script bewijst elke test zelf: slaagt op de echte code, faalt op de fout. Pas dan telt hij.
// Vijf goede tests samen gaan naar een andere AI om na te kijken. Een lokale AI keurt nooit iets goed.
// Pauze: bestand lokaal.pauze (klik in het schermpje), op batterij, te warm of te weinig geheugen. Stand: lokaal.json. De bewaker start dit opnieuw als het hapert.
import { spawn, spawnSync, execFile } from "node:child_process";
import { createRequire } from "node:module";
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { meetKoeling, moetRusten, magVerder } from "./koeling.mjs";
const { maakBewaker, leesGeheugenAsync, standaardInstPad } = createRequire(import.meta.url)("./geheugen.cjs");
const geheugen = maakBewaker({ instPad: standaardInstPad() });
const hier = import.meta.dirname, repo = `${hier}\\repo`, werk = `${hier}\\werk-lokaal`, klaarMap = `${hier}\\lokaal-tests`, NAAM = "qwen-lokaal";
const MODEL = readFileSync(`${hier}\\lokaal-model.txt`, "utf8").trim(), URL = "http://127.0.0.1:11435", EXE = `${process.env.LOCALAPPDATA}\\Programs\\Ollama\\ollama.exe`;
const STIL_MS = 90_000, TAAK_MS = 15 * 60_000;
const js = (f, x) => { try { return JSON.parse(readFileSync(`${hier}\\${f}`, "utf8")); } catch { return x; } };
const slaap = (ms) => new Promise((r) => setTimeout(r, ms)), log = (s) => appendFileSync(`${hier}\\lokaal.log`, `${new Date().toISOString()} ${s}\n`);
const git = (map, ...a) => spawnSync("git", ["-C", map, ...a], { encoding: "utf8", windowsHide: true, timeout: 60_000 });
// De lijst met privéwoorden staat bewust niet in de repo. Ontbreekt ze, dan mag
// dat het script niet tegenhouden; "$^" matcht niets, dus de controle slaapt.
const leesPrive = () => {
  try {
    const t = readFileSync(`${hier}\\prive-woorden.txt`, "utf8").trim();
    if (t) return t;
  } catch {}
  console.warn("Geen prive-woorden.txt gevonden: de privéwoord-controle staat uit.");
  return "$^";
};
const PRIVE = new RegExp(leesPrive(), "i");
const gedaan = js("lokaal-gedaan.json", { gezien: {}, goed: 0, mis: 0, herstarts: 0, nr: 0 }), bewaar = () => writeFileSync(`${hier}\\lokaal-gedaan.json`, JSON.stringify(gedaan));

// --- stand en pauze ---
let zin = "start op", pauze = "", hardPauze = "", gehKrap = false, gehReden = "", gehBezig = false, temp = 0, stroom = true, hoogste = 0, rustVanaf = 0, stopVanaf = 0, antwoord = js("lokaal.json", {}).antwoord ?? 0, laatsteToken = Date.now(), vraagLoopt = false, snelheid = 0, herstartOp = js("lokaal.json", {}).herstartOp ?? 0, ollama;
const stand = () => writeFileSync(`${hier}\\lokaal.json`, JSON.stringify({ tijd: Date.now(), pid: process.pid, ollama: ollama?.pid ?? 0, herstartOp, zin: pauze ? `pauze, ${pauze}` : `${zin}, ${gedaan.goed} tests klaar${Date.now() - herstartOp < 3600_000 ? `. Liep vast, herstart om ${new Date(herstartOp).toLocaleTimeString("nl-BE", { hour: "2-digit", minute: "2-digit" })}` : ""}`, pauze: Boolean(pauze), vraagLoopt, laatsteToken, antwoord, snelheid, temp, hoogste, rustVanaf, stopVanaf, goed: gedaan.goed, herstarts: gedaan.herstarts }));
async function meetGeheugen() {
  if (gehBezig) return;
  gehBezig = true;
  try {
    const r = geheugen.verwerk(await leesGeheugenAsync());
    gehKrap = r.krap; gehReden = r.reden;
  } catch {
    const r = geheugen.verwerk({ ok: false });
    gehKrap = r.krap; gehReden = r.reden;
  } finally { gehBezig = false; }
}
function meet() {
  const k = meetKoeling(); temp = k.temp; hoogste = k.hoogste; rustVanaf = k.rust; stopVanaf = k.stop;
  hardPauze = existsSync(`${hier}\\lokaal.pauze`) ? "uitgezet" : !stroom ? "op batterij" : k.pauze ? k.pauze : "";
  pauze = hardPauze || (gehKrap ? (gehReden.includes("niet leesbaar") ? "geheugen niet leesbaar" : "te weinig geheugen") : "");
  try { stand(); } catch { /* volgende keer */ }
}
const meetStroom = () => execFile("powershell.exe", ["-NoProfile", "-Command", "(Get-CimInstance Win32_Battery | select -First 1).BatteryStatus"], { windowsHide: true, timeout: 20_000 }, (e, uit) => { if (!e && uit.trim()) stroom = uit.trim() !== "1"; });
const eerder = js("lokaal.json", {}).tijd ?? 0;

// --- ons eigen Ollama, op een eigen poort: een Ollama van BigD zelf blijft met rust ---
async function startOllama(reden) {
  if (reden) { gedaan.herstarts++; herstartOp = Date.now(); bewaar(); zin = "model antwoordde niet, herstart"; log(`Ollama herstart: ${reden}`); }
  const oud = js("ollama-pid.json", {}).pid; // alleen het proces dat dit script zelf startte
  if (oud && /ollama/i.test(spawnSync("tasklist", ["/FI", `PID eq ${oud}`, "/NH"], { encoding: "utf8", windowsHide: true }).stdout)) spawnSync("taskkill", ["/PID", String(oud), "/T", "/F"], { windowsHide: true });
  await slaap(1500);
  ollama = spawn(EXE, ["serve"], { windowsHide: true, stdio: "ignore", env: { ...process.env, OLLAMA_HOST: "127.0.0.1:11435", OLLAMA_FLASH_ATTENTION: "1", OLLAMA_KV_CACHE_TYPE: "q8_0", OLLAMA_NUM_PARALLEL: "1", OLLAMA_MAX_LOADED_MODELS: "1", OLLAMA_NO_CLOUD: "1" } });
  ollama.on("error", (e) => log(`Ollama start niet: ${e.message}`)); writeFileSync(`${hier}\\ollama-pid.json`, JSON.stringify({ pid: ollama.pid }));
  for (let i = 0; i < 40; i++) { try { if ((await fetch(`${URL}/api/version`, { signal: AbortSignal.timeout(2000) })).ok) return true; } catch { /* nog niet wakker */ } await slaap(1000); }
  return false;
}
const loslaten = () => fetch(`${URL}/api/generate`, { method: "POST", body: JSON.stringify({ model: MODEL, keep_alive: 0 }), signal: AbortSignal.timeout(5000) }).catch(() => {}); // maakt de videokaart vrij
async function rust() { // korte rust tussen twee opdrachten, het model blijft geladen
  if (!moetRusten()) return; const oud = zin; zin = "rust even, de videokaart koelt af";
  while (!magVerder() && !pauze) await slaap(2000); zin = oud;
}
async function vraag(berichten, max = 3600) {
  await rust(); if (pauze) return null;
  const stop = new AbortController(); let tekst = "", reden = ""; laatsteToken = Date.now(); vraagLoopt = true; const begin = Date.now();
  const kijk = setInterval(() => { if (hardPauze) reden = "pauze"; else if (Date.now() - laatsteToken > (tekst ? STIL_MS : 2 * STIL_MS)) reden = "stil"; else if (Date.now() - begin > 6 * 60_000) reden = "te lang"; if (reden) stop.abort(); }, 1000);
  try {
    const r = await fetch(`${URL}/api/chat`, { method: "POST", signal: stop.signal, body: JSON.stringify({ model: MODEL, messages: berichten, stream: true, think: false, keep_alive: "15m", options: { num_ctx: 12288, num_predict: max, temperature: 0.3 } }) });
    if (!r.ok) throw new Error(`Ollama antwoordt ${r.status}: ${(await r.text()).slice(0, 200)}`);
    let rest = ""; for await (const d of r.body.pipeThrough(new TextDecoderStream())) { laatsteToken = antwoord = Date.now(); rest += d; const regels = rest.split("\n"); rest = regels.pop(); for (const l of regels) if (l.trim()) { const j = JSON.parse(l); tekst += j.message?.content ?? ""; if (j.eval_count) snelheid = Math.round(j.eval_count / (j.eval_duration / 1e9)); } }
    return tekst;
  } catch (e) {
    if (reden === "pauze") return null;
    if (reden !== "te lang") await startOllama(reden === "stil" ? "geen antwoord meer" : e.message.slice(0, 120)); return null;
  } finally { clearInterval(kijk); vraagLoopt = false; }
}

// --- werkmap ---
function verversWerk() {
  if (!existsSync(werk)) git(repo, "worktree", "add", "--detach", werk, "ploeg/samen");
  git(werk, "checkout", "-q", "--force", "--detach", "ploeg/samen"); git(werk, "clean", "-fdq", "tests", "server", "src");
  if (!existsSync(`${werk}\\node_modules`)) spawnSync("cmd.exe", ["/c", "mklink", "/J", `${werk}\\node_modules`, `${repo}\\node_modules`], { windowsHide: true });
  mkdirSync(klaarMap, { recursive: true }); for (const f of readdirSync(klaarMap)) writeFileSync(`${werk}\\tests\\${f}`, readFileSync(`${klaarMap}\\${f}`));
}
const draai = (args, ms) => new Promise((k) => {
  const p = spawn(process.execPath, args, { cwd: werk, windowsHide: true, env: { ...process.env, GEMINI_API_KEY: "", GOOGLE_GENERATIVE_AI_API_KEY: "" } }); let uit = "";
  p.stdout.on("data", (d) => (uit = (uit + d).slice(-20_000))); p.stderr.on("data", (d) => (uit = (uit + d).slice(-20_000)));
  const t = setTimeout(() => spawnSync("taskkill", ["/PID", String(p.pid), "/T", "/F"], { windowsHide: true }), ms); p.on("close", (c) => { clearTimeout(t); k({ ok: c === 0, uit }); });
});
const test = (...f) => draai(["--import", "tsx", "--test", ...f.map((x) => `tests/${x}`)], 90_000);
const lint = () => draai(["node_modules/typescript/bin/tsc", "--noEmit"], 120_000);

// --- kleine fouten maken ---
const RUIL = [[/ === /, " !== "], [/ !== /, " === "], [/ >= /, " > "], [/ <= /, " < "], [/ < /, " <= "], [/ > /, " >= "], [/ && /, " || "], [/ \|\| /, " && "], [/\btrue\b/, "false"], [/\bfalse\b/, "true"], [/ \+ 1\b/, " + 2"], [/ - 1\b/, " - 2"], [/\breturn null\b/, "return undefined as never"]];
function* fouten() {
  const bron = ["server", "src"].flatMap((m) => readdirSync(`${werk}\\${m}`).filter((f) => f.endsWith(".ts")).map((f) => ({ pad: `${m}/${f}`, naam: f.slice(0, -3) }))).filter(({ pad }) => !/node:child_process|node:http|better-sqlite|express/.test(readFileSync(`${werk}\\${pad}`, "utf8"))).filter(({ naam }) => existsSync(`${werk}\\tests\\${naam}.test.ts`));
  const mis = (b) => gedaan.perBestand?.[b.pad] ?? 0; bron.sort((a, b) => mis(a) - mis(b)); // waar het vaak mislukt, komt later aan de beurt
  for (const b of bron) {
    const regels = readFileSync(`${werk}\\${b.pad}`, "utf8").split("\n"); let blok = false;
    for (let i = 0; i < regels.length; i++) {
      const r = regels[i]; if (/^\s*\/\*/.test(r)) blok = true; if (blok) { if (/\*\//.test(r)) blok = false; continue; }
      if (/^\s*(\/\/|import|export type|export interface|type |interface )/.test(r) || /=>\s*\w+\s*[;,]?\s*$/.test(r) && /:/.test(r) && !/[=!<>]=|&&|\|\|/.test(r)) continue;
      const code = r.replace(/\/\/.*$/, "");
      for (const [n, [van, naar]] of RUIL.entries()) if (van.test(code)) { const id = createHash("sha1").update(`${b.pad}|${r.trim()}|${n}`).digest("hex").slice(0, 12); if (!gedaan.gezien[id]) yield { ...b, id, i, oud: r, nieuw: r.replace(van, naar), regels }; }
    }
  }
}
const GEVAAR = /child_process|rmSync|rmdir|unlink|\brm\(|process\.(env|exit|kill)|https?:\/\/(?!127\.0\.0\.1|localhost|example)|\beval\(|Function\(|\.(skip|only|todo)\b|assert(\.ok)?\(\s*true\s*[,)]|@ts-|eslint-disable/;
const stuk = (t) => /```(?:ts|typescript|js|javascript)?\s*\n([\s\S]*?)```/.exec(t ?? "")?.[1]?.trim();

async function taak(f) {
  let begin = Date.now(); const bestaand = readdirSync(`${werk}\\tests`).filter((t) => t.endsWith(".test.ts") && t.includes(f.naam)), kap = f.nieuw.trim().slice(0, 60);
  zin = `zoekt een gat in de tests van ${f.naam}`;
  const zet = (r) => writeFileSync(`${werk}\\${f.pad}`, f.regels.map((x, i) => (i === f.i ? r : x)).join("\n"));
  zet(f.nieuw); const gemerkt = !(await test(...bestaand)).ok; zet(f.oud);
  if (gemerkt) return "gemerkt"; // de bestaande tests vangen deze fout al
  zin = `schrijft een test voor ${f.naam}`;
  const bron = f.regels.join("\n"), van = Math.max(0, f.i - 90), code = bron.length < 13_000 ? bron : `${f.regels.slice(0, 25).join("\n")}\n// ...\n${f.regels.slice(van, f.i + 60).join("\n")}`;
  const voorbeeld = readFileSync(`${werk}\\tests\\${f.naam}.test.ts`, "utf8").slice(0, 4500);
  const berichten = [{ role: "system", content: "Je schrijft tests in TypeScript met node:test en node:assert/strict. Antwoord met één codeblok met een volledig testbestand en verder niets." },
    { role: "user", content: `Bestand ${f.pad}:\n\`\`\`ts\n${code}\n\`\`\`\n\nBegin van de bestaande tests (zo importeer je en zo maak je hulpdata):\n\`\`\`ts\n${voorbeeld}\n\`\`\`\n\nNiemand merkt het als regel ${f.i + 1}\n  ${f.oud.trim()}\nverandert in\n  ${f.nieuw.trim()}\n\nSchrijf een nieuw testbestand met één of twee korte tests die SLAGEN met de echte regel en FALEN met de veranderde regel. Kies een invoer waarbij beide regels een ander resultaat geven. Importeer alleen wat ${f.pad} echt exporteert, uit '../${f.pad}'. Denk niet hardop en schrijf geen uitleg. Geen netwerk, geen andere programma's starten, geen bestanden buiten een tijdelijke map.` }];
  const naam = `lokaal-${f.naam}-${f.id.slice(0, 6)}.test.ts`, doel = `${werk}\\tests\\${naam}`;
  for (let ronde = 0; ronde < 3 && Date.now() - begin < TAAK_MS; ronde++) {
    const r0 = Date.now(); await rust(); begin += Date.now() - r0; // rusten telt niet als werktijd
    const a = await vraag(berichten); if (a === null) { rmSync(doel, { force: true }); return pauze ? "pauze" : "stil"; }
    const t = stuk(a); let klacht = "";
    if (!t) klacht = "Ik vond geen codeblok."; else if (GEVAAR.test(t) || PRIVE.test(t)) klacht = `De test gebruikt "${(GEVAAR.exec(t) ?? ["een verboden woord"])[0].trim()}" en dat mag niet. Doe het zonder.`;
    else {
      zin = `controleert de test voor ${f.naam}`;
      writeFileSync(doel, `// Gemaakt door een lokale AI. Vangt deze fout in ${f.pad}: "${f.oud.trim().slice(0, 110).replace(/\*\//g, "")}" wordt "${kap}".\n${t}\n`);
      const echt = await test(naam);
      if (!echt.ok) klacht = `De test faalt op de echte code:\n${echt.uit.replace(/\x1b\[[0-9;]*m/g, "").split("\n").filter((x) => /error|expected|actual|Error|not ok/i.test(x)).slice(0, 12).join("\n").slice(0, 1200)}`;
      else { zet(f.nieuw); const fout = await test(naam); zet(f.oud);
        if (fout.ok) klacht = "De test slaagt ook met de veranderde regel, dus hij merkt de fout niet. Kies een invoer waarbij de twee regels echt iets anders doen.";
        else { const l = await lint(); if (!l.ok) klacht = `TypeScript klaagt:\n${l.uit.split("\n").filter((x) => x.includes(naam)).slice(0, 8).join("\n") || l.uit.slice(0, 600)}`; } }
    }
    if (!klacht) { writeFileSync(`${klaarMap}\\${naam}`, readFileSync(doel)); return "goed"; }
    log(`${f.naam} ronde ${ronde + 1}: ${klacht.replace(/\s+/g, " ").slice(0, 260)}`); berichten.splice(2); berichten.push({ role: "assistant", content: (a.length > 5000 ? a.slice(0, 5000) : a) }, { role: "user", content: `${klacht}\n\nGeef het volledige verbeterde testbestand.` }); zin = `verbetert de test voor ${f.naam}`;
  }
  rmSync(doel, { force: true }); appendFileSync(`${hier}\\lokaal-bevindingen.md`, `- ${f.pad} regel ${f.i + 1}: geen test merkt het als \`${f.oud.trim()}\` verandert in \`${f.nieuw.trim()}\`. De lokale AI vond geen bewijs. Misschien maakt het niets uit, misschien is het een gat.\n`);
  return "mislukt";
}

// Vijf goede tests samen worden één taak voor de ploeg, en alleen als er geen echte stap op een nakijker wacht.
function lever() {
  const taken = js("taken.json", null), st = js("staat.json", { taken: {} }).taken; if (!taken) return;
  for (const id of Object.keys(taken).filter((i) => i.startsWith("x-lokaal-"))) {
    const s = st[id]?.stand; if (s && s !== "klaar" && !(s === "klaargezet" && st[id].fout)) return; if (!s) return; // nog onderweg
    const lijst = js(`lokaal-${id}.json`, []); for (const f of lijst) rmSync(`${klaarMap}\\${f}`, { force: true }); rmSync(`${hier}\\lokaal-${id}.json`, { force: true });
    log(`${id}: ${s === "klaar" ? "samengevoegd" : "afgekeurd en weggelaten"}`); delete taken[id]; writeFileSync(`${hier}\\taken.json`, JSON.stringify(taken, null, 2));
  }
  const f = existsSync(klaarMap) ? readdirSync(klaarMap).slice(0, 5) : []; if (f.length < 5 || Object.entries(st).some(([i, t]) => t.stand === "nakijken" && !i.startsWith("x-"))) return;
  const id = `x-lokaal-${++gedaan.nr}`, tak = `ai/${NAAM}/${id}`; git(werk, "checkout", "-q", "-B", tak, "ploeg/samen"); git(werk, "add", ...f.map((x) => `tests/${x}`));
  git(werk, "-c", "user.name=ploeg", "-c", "user.email=ploeg@users.noreply.github.com", "commit", "-q", "-m", `test: ${f.length} tests van de lokale AI`); const p = git(werk, "push", "-q", "origin", tak);
  if (p.status) { log(`push mislukt: ${p.stderr.slice(-200)}`); gedaan.nr--; return; }
  writeFileSync(`${hier}\\lokaal-${id}.json`, JSON.stringify(f)); taken[id] = { naam: `Tests van de lokale AI (${gedaan.nr})`, titel: "test: extra tests van de lokale AI", na: [], mag: ["^tests/lokaal-[\\w-]+\\.test\\.ts$"], test: true, extra: true };
  writeFileSync(`${hier}\\taken.json`, JSON.stringify(taken, null, 2)); bewaar(); log(`${id}: ${f.length} tests naar de ploeg gestuurd`);
}

const ander = js("lokaal-pid.json", {}).pid; // nooit twee tegelijk
if (ander && ander !== process.pid && /node/i.test(spawnSync("tasklist", ["/FI", `PID eq ${ander}`, "/NH"], { encoding: "utf8", windowsHide: true }).stdout) && Date.now() - eerder < 60_000) process.exit(0);
writeFileSync(`${hier}\\lokaal-pid.json`, JSON.stringify({ pid: process.pid })); setInterval(meet, 5000); setInterval(meetStroom, 45_000); setInterval(meetGeheugen, 15_000); meetStroom(); await meetGeheugen(); meet();
log("start"); await startOllama(); let vrij = false;
while (!existsSync(`${hier}\\baas.stop`)) {
  try {
    if (pauze) { if (!vrij) { await loslaten(); vrij = true; } await slaap(5000); continue; } vrij = false;
    lever(); verversWerk();
    const f = fouten().next().value;
    if (!f) { zin = "alles nagekeken, wacht op nieuwe code"; await slaap(120_000); continue; }
    const u = await taak(f); if (u === "pauze") continue;
    gedaan.pogingen ??= {}; if (u === "stil" && (gedaan.pogingen[f.id] = (gedaan.pogingen[f.id] ?? 0) + 1) < 2) continue; // één keer opnieuw, daarna loslaten
    gedaan.gezien[f.id] = u; if (u !== "gemerkt") { gedaan.perBestand ??= {}; gedaan.perBestand[f.pad] = (gedaan.perBestand[f.pad] ?? 0) + (u === "goed" ? 0 : 1); } if (u === "goed") gedaan.goed++; if (u === "mislukt" || u === "stil") gedaan.mis++; bewaar(); if (u !== "gemerkt") log(`${f.pad}:${f.i + 1} ${u}, ${snelheid} woorddelen per seconde`);
  } catch (e) { log(`fout: ${String(e.stack).slice(0, 400)}`); await slaap(10_000); }
}
if (ollama?.pid) spawnSync("taskkill", ["/PID", String(ollama.pid), "/T", "/F"], { windowsHide: true });
