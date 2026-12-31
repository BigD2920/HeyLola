// Ploegbaas voor Hey Lola: deelt taken uit in Orchestrator, controleert zelf, laat een andere AI-familie nakijken,
// voegt goed werk samen in ploeg/samen en pusht. Mergen naar main doet hij nooit. Stand: staat.json, verslag: verslag.md
import { createRequire } from "node:module";
import { schrijfStatus } from "./status.mjs";
const { maakBewaker, standaardInstPad } = createRequire(import.meta.url)("./geheugen.cjs");
const geheugen = maakBewaker({ instPad: standaardInstPad(), cacheMs: 5000 });
let laatsteGehLog = 0;
import { spawn, spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";

const hier = import.meta.dirname, repo = `${hier}\\repo`;
const ao = `${process.env.LOCALAPPDATA}\\Programs\\agent-orchestrator\\resources\\daemon\\ao.exe`;
const wortel = `${hier}\\werk`;
const TEGELIJK = 8, RONDES = 2, KANSEN = 12;
const vast = [
  { id: "kilo-auto", agent: "kilocode", model: "kilo/kilo-auto/free", familie: "kilo-auto" },
  { id: "big-pickle", agent: "opencode", model: "opencode/big-pickle", familie: "pickle" },
  { id: "flint", agent: "kilocode", model: "kilo/recursive/flint-v1.1:free", familie: "flint" },
  { id: "particle", agent: "kilocode", model: "kilo/particle-ai/particle-1:free", familie: "particle" },
  { id: "kilo-open", agent: "kilocode", model: "kilo/openrouter/free", familie: "openrouter" },
  { id: "deepseek", agent: "opencode", model: "opencode/deepseek-v4.1-flash-free", familie: "deepseek" },
];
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
const js = (f, x) => { try { return JSON.parse(readFileSync(`${hier}\\${f}`, "utf8")); } catch { return x; } };
const vandaag = () => new Date().toISOString().slice(0, 10);
// Gemini heeft een eigen limiet (pot) en doet alleen mee als BigD zelf de sleutel op de pc zette. Alleen modellen die Google gratis aanbiedt.
const GEMINI = process.env.GEMINI_API_KEY ? [{ id: "gemini", agent: "opencode", model: "google/gemini-3.8-flash", familie: "gemini", pot: "gemini" }, { id: "gemini-licht", agent: "opencode", model: "google/gemini-3.5-flash-lite", familie: "gemini", pot: "gemini-licht" }] : [];
const pot = (l) => l.pot ?? l.agent;
const ploeg = () => { const d = js("deelname.json", {}); return [...new Map([...vast, ...js("ploeg-alle.json", []), ...js("ploeg.json", [])].filter((l) => d[l.id]?.dag).map((l) => [l.id, l])).values(), ...GEMINI]; }; // eerst sitrep en denktank, dan pas Hey Lola
const pad = `${hier}\\staat.json`;
const staat = existsSync(pad) ? JSON.parse(readFileSync(pad, "utf8")) : { taken: {}, pauze: {}, punten: {} };
const bewaar = () => {
  writeFileSync(pad, JSON.stringify(staat, null, 2));
  writeFileSync(`${hier}\\verslag.md`, `# Ploeg Hey Lola ${new Date().toISOString()}\n\n` + Object.entries(staat.taken).map(([id, t]) =>
    `- **${id}**: ${t.stand}${t.wie ? `, bouwer ${t.wie}` : ""}${t.nakijker ? `, nagekeken door ${t.nakijker}` : ""}, sessie ${t.sessie ?? "-"}, pogingen ${t.pogingen}${t.fout ? `\n  - ${t.fout.replace(/\n/g, "\n    ").slice(0, 900)}` : ""}`).join("\n") +
    `\n\nPauze: ${JSON.stringify(staat.pauze)}\n`);
};
const log = (s) => appendFileSync(`${hier}\\baas.log`, `${new Date().toISOString()} ${s}\n`);
const slaap = (ms) => new Promise((r) => setTimeout(r, ms));
const git = (map, ...a) => spawnSync("git", ["-C", map, ...a], { encoding: "utf8", windowsHide: true });
const draai = (cmd, args, o = {}) => new Promise((klaar) => {
  const k = spawn(cmd, args, { windowsHide: true, ...o }); let uit = "";
  k.stdout.on("data", (d) => (uit += d)); k.stderr.on("data", (d) => (uit += d));
  const t = o.max ? setTimeout(() => spawnSync("taskkill", ["/PID", String(k.pid), "/T", "/F"], { windowsHide: true }), o.max) : null;
  k.on("error", (e) => klaar({ code: 1, uit: String(e) })); k.on("close", (code) => { clearTimeout(t); klaar({ code, uit }); });
});
const npm = (map, ...a) => draai("cmd.exe", ["/d", "/s", "/c", "npm.cmd", ...a], { cwd: map, max: 300_000, env: { ...process.env, GEMINI_API_KEY: "", GROQ_API_KEY: "", OPENROUTER_API_KEY: "" } });

function koppel(map) { // zelfde node_modules voor iedereen, zonder kopie
  if (!existsSync(`${map}\\node_modules`)) spawnSync("cmd.exe", ["/c", "mklink", "/J", `${map}\\node_modules`, `${repo}\\node_modules`], { windowsHide: true });
  const uit = `${repo}\\.git\\info\\exclude`;
  if (!readFileSync(uit, "utf8").includes(".ploeg/opdracht.md")) appendFileSync(uit, "\n.ploeg/klaar.md\n.ploeg/skill.md\n.ploeg/opdracht.md\n.ploeg/oordeel.md\nnode_modules\n");
}
const gewijzigd = (map) => git(map, "status", "--porcelain", "-uall").stdout.split("\n").filter(Boolean).map((r) => r.slice(3).trim().replace(/^"|"$/g, ""));
const vinger = (map) => createHash("sha1").update(gewijzigd(map).map((f) => f + (existsSync(`${map}\\${f}`) ? readFileSync(`${map}\\${f}`) : "")).join("\0")).digest("hex");

// Zonder venster en zonder vragen: wat niet in regels.json is toegelaten, wordt door het programma zelf geweigerd.
const bin = { kilocode: `${process.env.APPDATA}\\npm\\node_modules\\@kilocode\\cli\\node_modules\\@kilocode\\cli-windows-x64\\bin\\kilo.exe`, opencode: `${process.env.APPDATA}\\npm\\node_modules\\opencode-ai\\bin\\opencode.exe` };
const sessies = new Map(), STIL = 4 * 60_000, VAST = /gratis limiet op|Free model usage limit reached|Free usage limit|Kilo Gateway is unavailable|stond te lang stil|temporarily rate-limited|sign up for free|need to sign up/;
const rust = (lid, min) => { for (const l of min === 20 ? ploeg().filter((x) => pot(x) === pot(lid)) : [lid]) staat.pauze[l.id] = Math.max(staat.pauze[l.id] ?? 0, Date.now() + (min === 20 ? 10 : min) * 60_000); }; // de gratis limiet geldt per programma voor al zijn modellen samen
const ocLimiet = (vanaf) => { try { return readFileSync(`${process.env.USERPROFILE}\\.local\\share\\opencode\\log\\opencode.log`, "utf8").slice(-60_000).split("\n").some((r) => /Free usage limit reached/.test(r) && Date.parse(/timestamp=(\S+)/.exec(r)?.[1]) > vanaf); } catch { return false; } };
// Een nakijker mag enkel zijn opdracht lezen, verder niets. Zo kost een beurt een paar stappen in plaats van dertig.
const KIJKREGELS = JSON.stringify({ permission: { "*": "deny", read: { "*": "deny", "*opdracht.md": "allow" }, edit: "deny", glob: "deny", grep: "deny", list: "deny", bash: "deny", task: "deny", webfetch: "deny", websearch: "deny", external_directory: "deny" } });
function laat(id, tekst, minuten = 50) {
  const s = sessies.get(id); writeFileSync(`${s.map}\\.ploeg\\opdracht.md`, tekst);
  const stil = id.startsWith("nakijken-") ? 3 * 60_000 : STIL;
  const keer = (n) => new Promise((klaar) => {
    const begin = Date.now(); let uit = "", laatst = begin, reden = "";
    const k = spawn(bin[s.lid.agent], ["run", "-m", s.lid.model, "--format", "json", ...(s.ses ? ["-s", s.ses] : ["--title", id]), id.startsWith("nakijken-") ? "Hieronder staan de vraag en alle code. Antwoord meteen in gewone tekst met je oordeel: regel 1 is precies GOED of AANPASSEN. Je hebt geen hulpmiddelen, dus roep er geen aan." : "Lees .ploeg/opdracht.md en voer het helemaal uit."], { cwd: s.map, windowsHide: true, stdio: [id.startsWith("nakijken-") ? "pipe" : "ignore", "pipe", "pipe"], env: { ...process.env, GEMINI_API_KEY: "", ...(s.lid.pot ? { GOOGLE_GENERATIVE_AI_API_KEY: process.env.GEMINI_API_KEY } : {}), KILO_CONFIG: `${hier}\\..\\regels.json`, OPENCODE_CONFIG: `${hier}\\..\\regels.json`, ...(id.startsWith("nakijken-") ? { KILO_CONFIG_CONTENT: KIJKREGELS, OPENCODE_CONFIG_CONTENT: KIJKREGELS } : {}) } });
    if (k.stdin) { k.stdin.on("error", () => {}); k.stdin.end(tekst, "utf8"); } // de nakijker krijgt alles via stdin: lezen is voor hem afgesloten
    const lees = (d) => { laatst = Date.now(); uit = (uit + d).slice(-200_000); appendFileSync(`${hier}\\logs\\${id}.log`, d); s.ses ??= /"sessionID":"(ses_\w+)"/.exec(uit)?.[1]; };
    k.stdout.on("data", lees); k.stderr.on("data", lees);
    const kijk = setInterval(() => {
      if (s.lid.agent === "opencode" && !s.lid.pot && ocLimiet(begin)) reden = "gratis limiet op"; else if (Date.now() - laatst > stil) reden = "stond te lang stil"; else if (Date.now() - begin > minuten * 60_000) reden = "duurde te lang";
      if (reden) { clearInterval(kijk); spawnSync("taskkill", ["/PID", String(k.pid), "/T", "/F"], { windowsHide: true }); }
    }, 15_000);
    k.on("error", (e) => { clearInterval(kijk); klaar({ code: 1, uit: String(e) }); });
    k.on("close", (code) => { clearInterval(kijk); if (reden) log(`${id}: ${reden}`); if (reden === "gratis limiet op" || /Free model usage limit reached|Free usage limit/.test(uit.slice(-6000)) || (s.lid.pot && /RESOURCE_EXHAUSTED|exceeded your current quota|"statusCode":429/.test(uit.slice(-6000)))) { rust(s.lid, 20); log(`${pot(s.lid)}: gratis limiet op, hele programma 10 minuten rust`); } else if (/Kilo Gateway is unavailable/.test(uit.slice(-6000))) rust(s.lid, 3); else if (reden === "stond te lang stil") rust(s.lid, 15); else if (/temporarily rate-limited/.test(uit.slice(-3000))) rust(s.lid, 10);
      if (!reden && n < 6 && /Another Kilo account operation is running/.test(uit.slice(-3000))) return void slaap(4000 + Math.random() * 12_000).then(() => keer(n + 1)).then(klaar); // twee Kilo's tegelijk: even wachten en opnieuw
      klaar({ code: code ?? 1, uit: `${uit}\n${reden}` }); });
  });
  s.loop = keer(0);
}
async function start(lid, taakId, naam, vraag, basis) {
  const id = `${taakId}-${lid.id}-${Date.now().toString(36).slice(-4)}`, map = `${wortel}\\${id}`;
  mkdirSync(wortel, { recursive: true }); mkdirSync(`${hier}\\logs`, { recursive: true });
  const w = git(repo, "worktree", "add", "-b", `ai/${lid.id}/${id}`, map, basis);
  if (w.status !== 0) { log(`start mislukt ${id}: ${w.stderr.slice(-300)}`); return null; }
  koppel(map); sessies.set(id, { lid, map }); laat(id, `# ${naam}\n\n${vraag}\n`);
  return id;
}
const wacht = (id) => sessies.get(id).loop;
const stuur = async (id, tekst) => { await sessies.get(id).loop; laat(id, tekst, 30); };
async function sluit(id) {
  const { map, loop } = sessies.get(id); await loop;
  spawnSync("cmd.exe", ["/d", "/c", "rmdir", `${map}\\node_modules`], { windowsHide: true }); // alleen de koppeling weg, nooit de echte map
  if (existsSync(`${map}\\node_modules`)) return log(`${id}: koppeling blijft staan, map niet opgeruimd`);
  git(repo, "worktree", "remove", "--force", map);
}

const koppel0 = (map) => { if (existsSync(map)) koppel(map); };
const laatst = (map) => Math.max(0, ...gewijzigd(map).map((f) => { try { return statSync(`${map}\\${f}`).mtimeMs; } catch { return 0; } }));
async function buiten(taakId, naam) { // wacht tot de app zelf klaar.md schrijft; daarna gewone controle en nakijkbeurt
  const half = staat.taken[taakId]?.hervat, id = half && existsSync(`${wortel}\\${half}`) ? half : `${taakId}-${naam}`, map = `${wortel}\\${id}`; koppel0(map); // half werk van een ander wordt voortgezet
  if (!existsSync(map)) { const w = git(repo, "worktree", "add", "-b", `ai/${naam}/${id}-${Date.now().toString(36).slice(-4)}`, map, "ploeg/samen"); if (w.status) return log(`${id}: ${w.stderr.slice(-200)}`); koppel(map); }
  const t = (staat.taken[taakId] ??= { pogingen: 0 }); delete t.hervat; if (t.wie !== naam) delete t.sinds; Object.assign(t, { stand: "wacht op start met de hand", wie: naam, sessie: id, fout: "" }); t.sinds ??= Date.now(); bewaar();
  const mag = lees()[taakId].mag.map((m) => new RegExp(m)), tak = `ai/${naam}/${taakId}`; // een programma dat online werkt (Freebuff) levert via deze tak op GitHub
  for (let n = 0; ; n++) {
    if (existsSync(`${map}\\.ploeg\\klaar.md`)) break;
    if (n % 3 === 0 && git(repo, "fetch", "-q", "origin", `+refs/heads/${tak}:refs/remotes/origin/${tak}`).status === 0) {
      const f = git(repo, "diff", "--name-only", "--diff-filter=AM", `ploeg/samen...origin/${tak}`).stdout.split("\n").filter((x) => mag.some((m) => m.test(x)));
      if (f.length && git(map, "checkout", `origin/${tak}`, "--", ...f).status === 0) { git(map, "reset", "-q"); writeFileSync(`${map}\\.ploeg\\klaar.md`, `Opgehaald van ${tak}: ${f.join(", ")}\n`); log(`${taakId}: werk van ${naam} opgehaald van GitHub`); break; }
    }
    if (Date.now() - Math.max(t.sinds, laatst(map)) > (gewijzigd(map).length ? 25 : 45) * 60_000) { const e = js("extern.json", {}); delete e[taakId]; writeFileSync(`${hier}\\extern.json`, JSON.stringify(e)); log(`${taakId}: ${naam} ligt stil, een andere AI neemt over`); }
    if (gewijzigd(map).length && t.stand !== "bezig") { t.stand = "bezig"; bewaar(); }
    if (js("extern.json", {})[taakId] !== naam) { t.stand = "klaargezet"; if (gewijzigd(map).length) t.hervat = id; return; }
    await slaap(20_000);
  }
  sessies.set(id, { lid: { id: naam, agent: "extern", model: naam, familie: naam }, map, loop: Promise.resolve({ code: 0, uit: "" }) }); return id;
}
// Wie aan een taak meeschreef, mag ze nooit nakijken, ook niet nadat een ander het werk hervatte. De eerste bouwer staat in de sessienaam.
function maker(taakId, naam) { const t = staat.taken[taakId]; if (t && naam && !(t.makers ??= []).includes(naam)) { t.makers.push(naam); bewaar(); } }
function makers(taakId, sessie, bouwer) {
  const eerste = js("ploeg.json", []).find((l) => sessie?.startsWith(`${taakId}-${l.id}-`)); if (eerste) maker(taakId, eerste.id);
  const namen = staat.taken[taakId]?.makers ?? [];
  // Wie een afgewerkt stuk alleen oppikt om het te laten controleren, schreef niets en mag het dus wel nakijken.
  return [...new Set([...(!namen.length || namen.includes(bouwer.id) ? [bouwer.familie] : []), ...namen.map((n) => js("ploeg.json", []).find((l) => l.id === n)?.familie ?? n)])];
}
function hervat(taakId, lid) {
  const t = staat.taken[taakId], id = t?.hervat, map = `${wortel}\\${id}`; if (!id) return; delete t.hervat;
  if (!existsSync(map)) return;
  let ses; if (t.wie === lid.id) try { ses = /"sessionID":"(ses_\w+)"/.exec(readFileSync(`${hier}\\logs\\${id}.log`, "utf8"))?.[1]; } catch { /* geen log */ }
  koppel(map); sessies.set(id, { lid, map, ses });
  if (existsSync(`${map}\\.ploeg\\klaar.md`)) { sessies.get(id).loop = Promise.resolve({ code: 0, uit: "" }); log(`${id}: was al gebouwd, gaat meteen naar de controle`); return id; }
  log(`${id}: hervat door ${lid.id}`); maker(taakId, lid.id);
  laat(id, `Dit werk werd onderbroken. Lees .ploeg/taken/${taakId}.md en kijk met git status en git diff wat er al is. Maak de taak helemaal af, begin niet opnieuw en stel geen vragen. Toegelaten opdrachten, een per keer: npm test, npm run lint, npm run build, npx tsx --test <bestand>, node --check <bestand>, git status, git diff. Schrijf .ploeg/klaar.md pas als alles groen is.${t.les ? ` Een eerdere poging werd hierom afgekeurd: ${t.les.slice(0, 3300)}` : ""}`);
  return id;
}
async function controleer(map, taak) {
  { const mb = git(map, "merge-base", "HEAD", "ploeg/samen").stdout.trim(); if (mb && mb !== git(map, "rev-parse", "HEAD").stdout.trim()) git(map, "reset", "-q", mb); } // een AI die zelf commit: terug naar gewoon gewijzigd werk
  const fout = [], bestanden = gewijzigd(map);
  if (!bestanden.length) return { fout: ["Er is nog niets gemaakt."], bestanden, leeg: true };
  const vreemd = bestanden.filter((f) => !taak.mag.some((m) => new RegExp(m).test(f)));
  if (vreemd.length) fout.push(`Deze bestanden horen niet bij je taak, zet ze terug of haal ze weg: ${vreemd.join(", ")}`);
  for (const f of bestanden) {
    if (!existsSync(`${map}\\${f}`)) { fout.push(`${f} is verwijderd, zet het terug`); continue; }
    const t = readFileSync(`${map}\\${f}`, "utf8");
    if ((process.env.GEMINI_API_KEY && t.includes(process.env.GEMINI_API_KEY)) || PRIVE.test(t) || /gh[pousr]_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{60}|sk-[A-Za-z0-9_-]{32}|AIza[A-Za-z0-9_-]{35}|BEGIN [A-Z ]*PRIVATE KEY-----\s*[A-Za-z0-9+\/=]{40}/.test(t)) fout.push(`${f}: bevat een naam, werkgever, adres of sleutel. Haal dat weg.`);
    if (/assert(\.ok)?\(\s*true\s*[,)]|\b(test|it|describe)\.(skip|only|todo)\b|skip:\s*true|@ts-nocheck|eslint-disable/.test(t)) fout.push(`${f}: bevat een test die niets bewijst, een overgeslagen test of een uitgezette controle.`);
  }
  if (taak.test && !bestanden.some((f) => /^tests\/.*\.test\.ts$/.test(f))) fout.push("Er is geen nieuwe of gewijzigde test in tests/.");
  if (fout.length) return { fout, bestanden };
  for (const [naam, a] of [["lint", ["run", "lint"]], ["test", ["test"]], ["build", ["run", "build"]]]) {
    const r = await npm(map, ...a);
    if (r.code !== 0) { fout.push(`npm ${naam} faalt:\n${r.uit.replace(/\x1b\[[0-9;]*m/g, "").slice(-1800)}`); break; }
  }
  return { fout, bestanden };
}

// Van elke aanbieder (pot) werken er hoogstens PERPOT tegelijk, zodat niet alles samen op zijn limiet loopt. Licht werk gaat eerst naar lichte modellen, de rest naar de sterkste.
// Welke modellen licht zijn is een inschatting; de punten die ze met echt werk verdienen, tellen daarna.
const PERPOT = 2, LICHT = new Set(["flint", "kilo-open", "nemotron-vl", "solar", "iceman", "gemini-licht"]);
const drukte = (p) => [...bezig.keys()].filter((id) => { const l = ploeg().find((x) => x.id === id); return l && pot(l) === p; }).length;
const enkelLokaal = () => js("knoppen.json", {}).lokaal === "enkel"; // dan start de ploeg geen cloud-AI's; wie bezig is maakt zijn beurt af
const kanNu = (l) => !enkelLokaal() && !(staat.pauze[l.id] > Date.now()) && !bezig.has(l.id) && drukte(pot(l)) < PERPOT;
const vrij = (niet = [], licht = false) => ploeg().filter((l) => !niet.includes(l.familie) && kanNu(l))
  .sort((a, b) => (licht ? 1 : -1) * (LICHT.has(b.id) - LICHT.has(a.id)) || (staat.punten[b.id] ?? 0) - (staat.punten[a.id] ?? 0))[0];
// Bouwen mag alleen als er daarna nog een andere aanbieder vrij is om na te kijken, of als er maar een aanbieder over is.
const reserveOk = (lid) => { const potten = new Set(ploeg().filter((l) => !(staat.pauze[l.id] > Date.now())).map(pot)); return potten.size < 2 || [...potten].some((p) => p !== pot(lid) && drukte(p) === 0); };
const bezig = new Map();
const punt = (id, n) => (staat.punten[id] = (staat.punten[id] ?? 0) + n);

function gezegd(uit) { // laatste tekst van de AI die met GOED of AANPASSEN begint
  let t = ""; for (const r of uit.split("\n")) try { const p = JSON.parse(r).part; if (p?.type === "text" && /^\W*(GOED|AANPASSEN)\b/.test(p.text)) t = p.text.trim(); } catch { /* halve regel */ } return t;
}
// Alles staat in de vraag. Vroeger zochten nakijkers zelf alles op: 20 tot 40 stappen per beurt, en dan was de gratis limiet op voor er een oordeel was.
function nakijkVraag(taakId, map) {
  const lees = (f) => { try { return readFileSync(f, "utf8"); } catch { return ""; } }, taal = (f) => gewijzigd(map).includes(f);
  const code = gewijzigd(map).map((f) => `=== BESTAND ${f}${git(map, "cat-file", "-e", `HEAD:${f}`).status === 0 ? ` (bestond al, dit is het verschil)\n${git(map, "diff", "HEAD", "--", f).stdout}` : ` (nieuw)\n${lees(`${map}\\${f}`)}`}`).join("\n\n"); void taal;
  const plan = lees(`${map}\\.ploeg\\BOUWPLAN.md`), nr = /^(?:x-)?(\d+)/.exec(taakId)?.[1], stap = nr ? new RegExp(`^#+[^\\n]*\\b${nr}\\b[^\\n]*\\n[\\s\\S]*?(?=^#+ |$(?![\\s\\S]))`, "m").exec(plan)?.[0] ?? "" : "", skill = lees(`${map}\\.ploeg\\skill.md`).slice(0, 3000);
  return `Je bent een strenge nakijker. Een andere AI maakte deze code. ALLES wat je nodig hebt staat in dit bestand: open geen andere bestanden en voer geen opdrachten uit. Lint, alle tests en de build zijn net automatisch gedraaid en slaagden.

Denk de code regel na regel door. Zoek echte fouten: iets uit de taak dat ontbreekt, een test die de echte code niet raakt, een onveilig gat, een geval dat stukgaat. Kleine smaakpunten tellen niet.

Antwoord meteen in gewone tekst, schrijf geen bestand:
- regel 1 is precies GOED of AANPASSEN;
- dan minstens twee en hoogstens 8 genummerde punten met bestand, functie en bewijs: bij AANPASSEN de fouten met een invoer die misgaat, bij GOED welke gevallen je narekende en waarom ze kloppen;${skill ? "\n- een eigen regel SKILL GOED of SKILL NEE over de gedeelde uitleg onderaan (GOED alleen als ze klopt en een andere AI helpt);" : ""}
- een laatste regel, eerlijk en niet naar boven afgerond: SCORES {"code-correctheid":0,"code-kwaliteit":0,"code-veiligheid":0,"tests-dekking":0,"tests-kwaliteit":0,"sterkte":"een zin","verbeterpunt":"een zin","bewijs":"welke functies je narekende"} met elk getal van 0 tot 100.

######## DE TAAK
${lees(`${map}\\.ploeg\\taken\\${taakId}.md`).replace(/^[\s\S]*?\n(?=Taak:)/, "")}

######## DEEL VAN HET BOUWPLAN
${stap.slice(0, 5000)}

######## DE CODE
${code.slice(0, 70_000)}
${skill ? `\n######## GEDEELDE UITLEG\n${skill}` : ""}`;
}
async function kijkNa(taakId, taak, bouwer, map) {
  const keur = `${hier}\\oordelen\\manager-${taakId}.md`; // een manager (Claude, Antigravity) die zelf nakeek, legt hier zijn oordeel met de vingerafdruk van de code. Klopt die niet meer, dan telt het niet.
  const vanManager = () => { try { const o = readFileSync(keur, "utf8"), [, wie, v] = /^MANAGER (\S+) VINGER (\w+)/.exec(o) ?? []; if (v !== vinger(map)) return null; log(`${taakId}: oordeel van manager ${wie}`); const tekst = o.split("\n").slice(1).join("\n").trim(); return { lid: { id: wie, model: wie, familie: wie }, goed: /^\W*GOED/i.test(tekst), tekst }; } catch { return null; } };
  for (let k = 0; k < 12; k++) {
    let lid; for (;;) { const m = vanManager(); if (m) return m; if (!geheugen.krap() && (lid = vrij(makers(taakId, staat.taken[taakId]?.sessie, bouwer)))) break; await slaap(15_000); }
    bezig.set(lid.id, `nakijken ${taakId}`);
    try {
      const tak = `ploeg/nakijken-${taakId}-${Date.now().toString(36).slice(-4)}`; // momentopname: de nakijker werkt in een eigen kopie
      git(map, "add", "-A", "--", ...gewijzigd(map));
      const t = git(map, "write-tree").stdout.trim();
      const c = git(map, "commit-tree", t, "-p", "HEAD", "-m", `nakijken ${taakId}`).stdout.trim();
      git(map, "reset", "-q"); git(repo, "branch", tak, c);
      const s = await start(lid, `nakijken-${taakId}`, `Nakijken: ${taak.naam}`,
        nakijkVraag(taakId, map), tak);
      if (!s) { log(`nakijken ${taakId} startte niet`); await slaap(60_000); continue; }
      const r = await wacht(s);
      const o = `${wortel}\\${s}\\.ploeg\\oordeel.md`;
      if (!existsSync(o) && !gezegd(r.uit) && !VAST.test(r.uit.slice(-3000))) { await stuur(s, "Antwoord nu meteen in tekst. Regel 1 is precies GOED of AANPASSEN, daarna je punten en de regel SCORES {...}. Gebruik geen hulpmiddelen."); await slaap(5000); await wacht(s, 10); }
      let tekst = existsSync(o) ? readFileSync(o, "utf8").trim() : gezegd((await wacht(s)).uit) || gezegd(r.uit);
      { // sommige modellen denken eerst hardop: zoek de regel met het oordeel. Staan beide oordelen er, dan telt AANPASSEN.
        const regels = tekst.split("\n"), is = (w) => regels.findIndex((x) => new RegExp("^\\W*(?:regel 1\\W*(?:is\\W*)?)?" + w + "\\b(?!\\s*(?:of|/))", "i").test(x));
        const af = is("AANPASSEN"), ok = is("GOED"), bij = af >= 0 ? af : ok;
        if (bij >= 0) tekst = [af >= 0 ? "AANPASSEN" : "GOED", regels[bij].replace(/^\W*(?:regel 1\W*(?:is\W*)?)?(?:GOED|AANPASSEN)/i, ""), ...regels.slice(bij + 1)].join("\n").trim();
      }
      await sluit(s);
      if (/^\W*(GOED|AANPASSEN)/i.test(tekst)) {
        let laag = false;
        try {
          const { sterkte, verbeterpunt, bewijs, ...scores } = JSON.parse(/SCORES\s*[:=]?\s*(\{[\s\S]*?\})/.exec(tekst)[1]);
          laag = Number(scores["code-correctheid"]) < 85 || Number(scores["code-veiligheid"]) < 85;
          appendFileSync(`${hier}\\scores.jsonl`, JSON.stringify({ taak: taakId, nakijker: lid.id, bouwer: bouwer.id, scores, sterkte, verbeterpunt, bewijs: `${bewijs} (oordeel ${/^\W*GOED/i.test(tekst) ? "GOED" : "AANPASSEN"}, lint, tests en build automatisch gedraaid)` }) + "\n");
        } catch { log(`geen scores van ${lid.id} over ${taakId}`); } punt(lid.id, 1); return { lid, goed: /^\W*GOED/i.test(tekst) && !laag, tekst: tekst.slice(0, 4000) }; }
      log(`geen oordeel van ${lid.id} over ${taakId}`); if (!VAST.test(r.uit.slice(-3000))) { punt(lid.id, -1); staat.pauze[lid.id] = Date.now() + 30 * 60_000; }
    } finally { bezig.delete(lid.id); bewaar(); }
  }
  return null;
}

async function bewaarSkill(taakId, map, lid, na) { // alleen skills die de nakijker goedkeurde, worden gedeeld
  const p = `${map}\\.ploeg\\skill.md`; if (!existsSync(p) || !/SKILL GOED/i.test(na.tekst)) return;
  const t = readFileSync(p, "utf8"), naam = /^name:\s*([a-z0-9-]{3,60})\s*$/m.exec(t)?.[1];
  if (!naam || !/^description:\s*\S/m.test(t) || t.length > 5000 || PRIVE.test(t)) return log(`skill van ${taakId} niet bruikbaar`);
  mkdirSync(`${hier}\\skills\\${naam}`, { recursive: true }); writeFileSync(`${hier}\\skills\\${naam}\\SKILL.md`, `${t.trim()}\n\n_Geschreven door ${lid.id}, nagekeken door ${na.lid.id}._\n`);
  await omBeurt(async () => {
    mkdirSync(`${repo}\\.ploeg\\skills\\${naam}`, { recursive: true }); writeFileSync(`${repo}\\.ploeg\\skills\\${naam}\\SKILL.md`, t);
    git(repo, "add", ".ploeg/skills"); git(repo, "commit", "-m", `skill: ${naam}`); git(repo, "push", "origin", "ploeg/samen");
  });
}
let slot = Promise.resolve();
const omBeurt = (f) => (slot = slot.then(f, f));
function maakKlaar() {
  git(repo, "fetch", "-q", "origin"); const m = git(repo, "merge", "--no-edit", "origin/main");
  if (m.status !== 0) { git(repo, "merge", "--abort"); return log("ploeg/klaar niet bijgewerkt: main botst"); }
  const env = { ...process.env, GIT_INDEX_FILE: `${hier}\\klaar.index` }, g = (...a) => spawnSync("git", ["-C", repo, ...a], { encoding: "utf8", env, windowsHide: true });
  g("read-tree", "HEAD"); g("rm", "-r", "-q", "--cached", "--ignore-unmatch", ".ploeg", "kilo.json", "opencode.json"); const boom = g("write-tree").stdout.trim();
  const oud = git(repo, "rev-parse", "-q", "--verify", "origin/ploeg/klaar").stdout.trim(), af = Object.entries(staat.taken).filter(([, t]) => t.stand === "klaar").map(([id]) => id);
  const c = git(repo, "commit-tree", boom, "-p", "origin/main", ...(oud ? ["-p", oud] : []), "-m", `Hey Lola: ${af.join(", ") || "tussenstand"}`).stdout.trim();
  const p = git(repo, "push", "-q", "origin", `${c}:refs/heads/ploeg/klaar`); log(p.status ? `ploeg/klaar: ${p.stderr.slice(-200)}` : `ploeg/klaar bijgewerkt: ${af.join(", ")}`);
}
async function voegSamen(taakId, taak, map, bestanden, bouwer, na) {
  return omBeurt(async () => {
    git(map, "add", "--", ...bestanden);
    const c = git(map, "commit", "-m", taak.titel, "-m", `Gebouwd door ${(staat.taken[taakId]?.makers ?? [bouwer.id]).join(", ")}, nagekeken door ${na.lid.model}. Lint, tests en build slaagden op Windows.`);
    if (c.status !== 0) return `commit mislukt: ${c.stderr || c.stdout}`;
    const sha = git(map, "rev-parse", "HEAD").stdout.trim();
    const m = git(repo, "merge", "--no-ff", "-m", `samenvoegen: ${taakId}`, sha);
    if (m.status !== 0) { git(repo, "merge", "--abort"); git(map, "reset", "--soft", "HEAD~1"); return `botst met ander werk: ${m.stdout.slice(-600)}`; }
    for (const a of [["run", "lint"], ["test"], ["run", "build"]]) {
      const r = await npm(repo, ...a);
      if (r.code !== 0) { git(repo, "reset", "--hard", "HEAD~1"); git(map, "reset", "--soft", "HEAD~1"); return `samen met het andere werk faalt npm ${a.join(" ")}:\n${r.uit.slice(-1500)}`; }
    }
    const p = git(repo, "push", "origin", "ploeg/samen"); if (p.status !== 0) log(`push: ${p.stderr.slice(-300)}`);
    return null;
  });
}

async function raad(taakId, taak, niet) { // de interim-manager schrijft geen code, alleen een betere aanpak
  const lid = vrij([niet]) /* de vrije AI met de meeste punten: dezelfde als in het schermpje */ , t = staat.taken[taakId]; if (!lid) return;
  bezig.set(lid.id, `manager ${taakId}`);
  try {
    const s = await start(lid, `manager-${taakId}`, `Interim-manager: ${taak.naam}`, `Je bent interim-manager. Lees .ploeg/skills/manager/SKILL.md (vooral deel 5, 6 en 7), .ploeg/taken/${taakId}.md en de code die erbij hoort. Deze taak mislukte al ${Math.floor(t.pogingen)} keer. Laatste redenen: <<<${(t.les ?? "").slice(0, 2500)}>>> Zoek de echte oorzaak. Wijzig geen code. Schrijf alleen .ploeg/klaar.md: eerst de oorzaak in twee zinnen, daarna hoogstens 10 genummerde stappen die een zwakke AI zonder vragen kan volgen, met bestandsnamen en de testen die moeten slagen. Maak de taak niet kleiner en zwak geen test af. Stel geen vragen.`, "ploeg/samen");
    if (!s) return; await wacht(s); const p = `${wortel}\\${s}\\.ploeg\\klaar.md`;
    if (existsSync(p)) { t.les = `Advies van interim-manager ${lid.id}:\n${readFileSync(p, "utf8").slice(0, 2500)}\n\n${(t.les ?? "").slice(0, 800)}`; t.raad = Math.floor(t.pogingen); punt(lid.id, 1); log(`interim-manager ${lid.id} gaf advies voor ${taakId}`); }
    await sluit(s);
  } finally { bezig.delete(lid.id); bewaar(); }
}
async function doe(taakId, taak, lid) {
  { const t = staat.taken[taakId]; if (t?.les && t.pogingen >= 4 && Math.floor(t.pogingen) - (t.raad ?? 0) >= 3) await raad(taakId, taak, lid.familie); }
  const bestaand = lid.agent === "extern" ? await buiten(taakId, lid.id) : hervat(taakId, lid);
  if (lid.agent === "extern" && !bestaand) return;
  const t = (staat.taken[taakId] ??= { stand: "klaargezet", pogingen: 0 });
  Object.assign(t, { stand: "bezig", wie: lid.id, fout: "", nakijker: "", pogingen: t.pogingen + 1 }); bezig.set(lid.id, taakId); bewaar();
  const vraag = `Lees .ploeg/taken/${taakId}.md en voer die taak helemaal uit. Stel geen vragen en stop pas als .ploeg/klaar.md geschreven is. Kijk eerst in .ploeg/skills/ of een ander al opschreef hoe iets moet. Toegelaten opdrachten, telkens één per keer: npm test, npm run lint, npm run build, npx tsx --test <bestand>, node --check <bestand>, git status, git diff. Al de rest wordt geweigerd: gebruik je eigen hulpmiddelen om bestanden te lezen, te zoeken en te schrijven. Leerde je iets dat een andere AI later kan hergebruiken? Schrijf het in .ploeg/skill.md in deze vorm: eerst --- dan name: korte-naam-met-streepjes, dan description: wanneer je dit gebruikt, dan ---, dan hoogstens 25 regels stappen. Alleen als het echt nuttig is.` + (t.les ? ` Een vorige poging werd afgekeurd om deze redenen, vermijd ze: ${t.les.slice(0, 3300)}` : "");
  try {
    const s = bestaand ?? (await start(lid, taakId, taak.naam, vraag, "ploeg/samen"));
    if (!s) { staat.pauze[lid.id] = Date.now() + 45 * 60_000; t.pogingen--; t.stand = "klaargezet"; return; }
    const wasMaker = (t.makers ?? []).includes(lid.id); if (!bestaand || lid.agent === "extern") maker(taakId, lid.id); if (!bestaand) git(repo, "push", "-q", "origin", `ploeg/samen:refs/heads/ploeg/bezig/${taakId}`); /* claim, zodat andere AI's deze stap overslaan */ t.sessie = s; const map = `${wortel}\\${s}`; koppel(map); bewaar();
    let gelijk = "", nagekeken = 0;
    for (let ronde = 0; ; ronde++) {
      let w = await wacht(s);
      if (!existsSync(`${map}\\.ploeg\\klaar.md`) && ronde === 0 && !VAST.test(w.uit.slice(-3000))) { await stuur(s, "Ga verder tot alles uit .ploeg/taken/" + taakId + ".md af is en schrijf dan .ploeg/klaar.md. Werd een opdracht geweigerd, werk dan met de toegelaten opdrachten verder."); await slaap(5000); w = await wacht(s); }
      if (!existsSync(`${map}\\.ploeg\\klaar.md`) && gewijzigd(map).length && VAST.test(w.uit.slice(-3000))) {
        rust(lid, 10); t.pogingen--; t.hervat = s; t.stand = "klaargezet"; t.fout = "limiet op, het werk blijft bewaard en een andere AI neemt over"; return;
      }
      const { fout, bestanden, leeg } = await controleer(map, taak), druk = /temporarily rate-limited/.test(w.uit);
      if (leeg) { if (!bestaand && !wasMaker) t.makers = (t.makers ?? []).filter((x) => x !== lid.id); log(`${lid.id} maakte niets voor ${taakId}: ${w.uit.slice(-200)}`); punt(lid.id, -1); staat.pauze[lid.id] = Math.max(staat.pauze[lid.id] ?? 0, Date.now() + (druk ? 15 : 45) * 60_000); t.pogingen -= 0.5; t.stand = "klaargezet"; t.fout = "niets gemaakt, waarschijnlijk op zijn limiet"; await sluit(s); return; }
      if (!fout.length) {
        t.stand = "nakijken"; bewaar();
        bezig.delete(lid.id); // wie op een oordeel wacht, mag intussen iets anders doen
        const na = await kijkNa(taakId, taak, lid, map);
        if (!na) { t.hervat = s; t.stand = "klaargezet"; t.fout = "geen enkele andere AI gaf een oordeel"; return; }
        t.nakijker = na.lid.id; mkdirSync(`${hier}\\oordelen`, { recursive: true });
        writeFileSync(`${hier}\\oordelen\\${taakId}-${++nagekeken}.md`, `Bouwer ${lid.model}, nakijker ${na.lid.model}\n\n${na.tekst}`);
        if (na.goed) {
          const f = await voegSamen(taakId, taak, map, bestanden, lid, na);
          if (!f) { t.stand = "klaar"; t.fout = ""; await omBeurt(async () => maakKlaar()); punt(lid.id, 2); await bewaarSkill(taakId, map, lid, na); await sluit(s); return; }
          fout.push(f);
        } else fout.push(`De nakijker vond:\n${na.tekst}`);
      }
      t.fout = fout.join("\n"); t.stand = `terug, ronde ${ronde + 1}`; bewaar();
      if (lid.agent === "extern") { t.les = t.fout; t.hervat = s; t.stand = "klaargezet"; const e = js("extern.json", {}); delete e[taakId]; writeFileSync(`${hier}\\extern.json`, JSON.stringify(e)); return; } // een gewone AI werkt de punten af
      maker(taakId, lid.id); const nu = vinger(map); // hij werkt de punten af, dus hij schrijft mee
      if (ronde >= RONDES || (ronde && nu === gelijk)) { punt(lid.id, -2); t.les = t.fout; t.stand = "klaargezet"; if (t.pogingen >= KANSEN) { t.pogingen = 4; t.raad = 0; log(`${taakId}: al ${KANSEN} pogingen, de invaller-manager herziet de aanpak`); } await sluit(s); return; }
      gelijk = nu; rmSync(`${map}\\.ploeg\\klaar.md`, { force: true });
      await stuur(s, `De ploegbaas keurde je werk nog niet goed. Los dit echt op, zonder tests af te zwakken, en schrijf daarna opnieuw .ploeg/klaar.md:\n${fout.map((x, i) => `${i + 1}. ${x}`).join("\n")}`);
      await slaap(8000);
    }
  } catch (e) { log(`fout bij ${taakId}: ${e.stack}`); t.stand = "klaargezet"; t.fout = String(e).slice(0, 300); }
  finally { bezig.delete(lid.id); bewaar(); }
}

setInterval(() => { try { schrijfStatus({ ...staat, nu: [...bezig] }, ploeg()); } catch (e) { writeFileSync(`${hier}\\status.fout`, String(e.stack)); } }, 5000).unref();
const lopend = new Set(); let laatsteTakken;
const bord = (id, aan) => git(repo, "push", "-q", "origin", aan ? `+ploeg/samen:refs/heads/ploeg/bezig/${id}` : `:refs/heads/ploeg/bezig/${id}`); // zo zien online programma's wat bezet is
const pak = (id, taak, lid) => { lopend.add(id); bord(id, true); doe(id, taak, lid).finally(() => { lopend.delete(id); bord(id, false); }); };
const lees = () => JSON.parse(readFileSync(`${hier}\\taken.json`, "utf8")); // mag tijdens het lopen aangevuld worden
for (const [id, t] of Object.entries(staat.taken)) if (t.stand !== "klaar") { if (t.stand !== "klaargezet" && t.stand !== "VASTGELOPEN") { t.hervat = t.sessie; t.pogingen = Math.max(0, t.pogingen - 1); } if (t.stand === "VASTGELOPEN") t.pogingen = 0; t.stand = "klaargezet"; }
for (const arg of process.argv.slice(2)) { const [id, lid, s] = arg.split("="); void s; pak(id, lees()[id], vast.find((l) => l.id === lid)); }
const eind = Date.now() + 6 * 24 * 3600_000;
while (Date.now() < eind && !existsSync(`${hier}\\baas.stop`)) {
  const taken = lees();
  if (!enkelLokaal() && staat.deelname !== vandaag() && !existsSync(`${hier}\\deelname.uit`)) { staat.deelname = vandaag(); staat.deelnameTijd = Date.now(); spawn("node", ["deelname.mjs"], { cwd: hier, windowsHide: true, stdio: "ignore" }).unref(); }
  const open = Object.entries(taken).filter(([id, t]) => !lopend.has(id) && !["klaar", "VASTGELOPEN"].includes(staat.taken[id]?.stand) && t.na.every((n) => staat.taken[n]?.stand === "klaar"));
  if (Date.now() - (laatsteTakken ?? 0) > 120_000) { // programma's die online werken, claimen een taak met een tak ai/<naam>/<taak> op GitHub
    laatsteTakken = Date.now(); const e = js("extern.json", {}); let nieuw = false;
    for (const r of git(repo, "ls-remote", "origin", "refs/heads/ai/*").stdout.split("\n")) { const [, wie, id] = /refs\/heads\/ai\/([a-z0-9-]{2,20})\/([a-z0-9-]+)$/.exec(r) ?? []; if (id && !e[id] && open.some(([o]) => o === id) && !(staat.taken[id]?.gehad ?? []).includes(wie)) { e[id] = wie; (staat.taken[id] ??= { stand: "klaargezet", pogingen: 0 }).gehad = [...(staat.taken[id]?.gehad ?? []), wie]; nieuw = true; } }
    if (nieuw) writeFileSync(`${hier}\\extern.json`, JSON.stringify(e));
  }
  const ext = js("extern.json", {});
  for (const [id, taak] of open) {
    if (ext[id]) { pak(id, taak, { id: ext[id], agent: "extern", model: ext[id], familie: ext[id] }); continue; }
    if (taak.extra && [...lopend].some((i) => i !== id && !ext[i])) continue; // de gratis limieten gaan eerst naar nakijken en echte stappen
    const wachtend = Object.entries(staat.taken).filter(([i, t]) => t.stand === "nakijken" && ![...bezig.values()].includes(`nakijken ${i}`)).length;
    if (wachtend && ploeg().filter((l) => !(staat.pauze[l.id] > Date.now()) && !bezig.has(l.id)).length <= wachtend * 2) continue; // nakijken gaat voor op nieuw bouwen, met reserve voor een tweede nakijker
    const g = geheugen.meet(false);
    if (g.krap) { if (Date.now() - laatsteGehLog > 300_000) { laatsteGehLog = Date.now(); log(`geheugenrem: geen nieuwe AI gestart (${g.reden})`); } continue; }
    if (bezig.size >= TEGELIJK) continue;
    const zelf = !enkelLokaal() && staat.taken[id]?.hervat && ploeg().find((l) => l.id === staat.taken[id].wie && !bezig.has(l.id) && !(staat.pauze[l.id] > Date.now()));
    // Schreven er al drie aan mee, geef het dan aan een van hen: zo blijft er altijd iemand over die mag nakijken.
    const mee = staat.taken[id]?.makers ?? [], over = ploeg().filter((l) => !mee.includes(l.id));
    const lid = zelf || (mee.length >= 3 ? vrij(over.map((l) => l.familie), taak.extra) || (over.length > 3 ? vrij([], taak.extra) : undefined) : vrij([], taak.extra)); if (!lid || !reserveOk(lid)) continue;
    if (!existsSync(`${repo}\\.ploeg\\taken\\${id}.md`)) { log(`geen opdracht voor ${id}`); continue; }
    pak(id, taak, lid); await slaap(4000);
  }
  if (!lopend.size && Object.keys(taken).every((id) => ["klaar", "VASTGELOPEN"].includes(staat.taken[id]?.stand))) { log("alles af of vastgelopen"); break; }
  bewaar(); await slaap(30_000);
}
await Promise.allSettled([slot]); bewaar(); void readdirSync; void lopend;
