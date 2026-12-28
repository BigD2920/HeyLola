// Elke AI meldt zich 1x per dag: kleine proef, 1 idee met beeldopdracht, 1 kritiek. Pas daarna deelt baas.mjs haar taken uit.
// Schrijft kandidaten + uitslag naar deelname.json en ploeg.json, en zet alles via de eigen scripts van de repo in de sitrep.
// Openbare repo: antwoorden met namen, werkgevers of adressen worden geweigerd.
import { spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
const hier = "C:\\Users\\difig\\council-bouw\\fabriek\\lola", repo = `${hier}\\sitrep-repo`, dag = new Date().toISOString().slice(0, 10);
const K = (id, model) => ({ id, cli: "kilo", agent: "kilocode", model: `kilo/${model}`, familie: id });
const O = (id, model, familie = id) => ({ id, cli: "opencode", agent: "opencode", model: `opencode/${model}`, familie });
const kandidaten = [
  K("kilo-auto", "kilo-auto/free"), K("flint", "recursive/flint-v1.1:free"), K("kilo-open", "openrouter/free"), K("solar", "upstage/solar-mini-4-5-free"),
  K("nemotron-vl", "nvidia/nemotron-3.5-super-vl:free"), K("particle", "particle-ai/particle-1:free"), K("intellect", "prime-intellect/intellect-4:free"),
  O("big-pickle", "big-pickle"), O("deepseek", "deepseek-v4.1-flash-free"), O("hy4", "hy4-flash-free"), O("iceman", "iceman-free"),
  O("mimo", "mimo-v2.6-flash-free"), O("muse-ember", "muse-ember-1.1-free"),
];
const pad = `${hier}\\deelname.json`, stand = existsSync(pad) ? JSON.parse(readFileSync(pad, "utf8")) : {};
const PRIVE = /diego|difig|lorraine|teampulse|kalmthout|@gmail|@[a-z]+\.(com|be)|ghp_|github_pat_|sollicitatiebrief van/i;
const git = (...a) => { const r = spawnSync("git", ["-C", repo, ...a], { encoding: "utf8", windowsHide: true }); if (r.status) console.log("git", a.join(" "), r.stderr.slice(-300)); return r; };
const node = (...a) => { const r = spawnSync("node", a, { cwd: repo, encoding: "utf8", windowsHide: true }); if (r.status) console.log(a.slice(0, 2).join(" "), (r.stderr || r.stdout).slice(-400)); return r; };
if (!existsSync(repo)) spawnSync("git", ["clone", "-q", "https://github.com/BigD2920/softwarefabriek", repo]);
const tak = `ai/ploeg/deelname-${dag}`;
git("fetch", "-q", "--prune", "origin"); git("reset", "-q", "--hard");
const open = spawnSync("git", ["-C", repo, "rev-parse", "-q", "--verify", `origin/${tak}`]).status === 0;
git("checkout", "-q", "-B", tak, open ? `origin/${tak}` : "origin/main");
const ideeen = () => JSON.parse(readFileSync(`${repo}\\docs\\denktank\\ideas.json`, "utf8")).ideas;

const LOG = `${process.env.USERPROFILE}\\.local\\share\\opencode\\log\\opencode.log`; let ocOp = false; // OpenCode hangt stil als de gratis limiet op is
const ocLimiet = (vanaf) => { try { return readFileSync(LOG, "utf8").slice(-60_000).split("\n").some((r) => /Free usage limit reached/.test(r) && Date.parse(/timestamp=(\S+)/.exec(r)?.[1]) > vanaf); } catch { return false; } };
function vraagAan(lid, map) {
  if (lid.cli === "opencode" && ocOp) return Promise.resolve("gratis limiet van OpenCode is op voor vandaag");
  return new Promise((klaar) => {
    const env = { ...process.env, OPENCODE_CONFIG: `${hier}\\..\\regels.json`, KILO_CONFIG: `${hier}\\..\\regels.json` };
    const k = spawn("cmd.exe", ["/d", "/c", lid.cli, "run", "-m", lid.model, "Lees vraag.md en voer het precies uit. Schrijf je antwoord in antwoord.json."], { cwd: map, env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let uit = ""; k.stdout.on("data", (d) => (uit += d)); k.stderr.on("data", (d) => (uit += d));
    const t = setTimeout(() => spawnSync("taskkill", ["/PID", String(k.pid), "/T", "/F"], { windowsHide: true }), 300_000);
    const begin = Date.now(), kijk = setInterval(() => { if (lid.cli === "opencode" && ocLimiet(begin)) { ocOp = true; uit += " gratis limiet van OpenCode is op voor vandaag"; clearInterval(kijk); spawnSync("taskkill", ["/PID", String(k.pid), "/T", "/F"], { windowsHide: true }); } }, 5000);
    k.on("close", () => { clearTimeout(t); clearInterval(kijk); klaar(uit); });
  });
}
const PROEF = [["1u30", 90], ["45m", 45], ["2u", 120], ["0u05", 5], ["", null], ["abc", null], ["1u75", null], ["-5m", null], [" 3u ", 180], [null, null]];
function toets(map) { // code van een model draait apart, zonder rechten op schijf, net of andere programma's
  writeFileSync(`${map}\\toets.mjs`, `import { minuten } from "./proef.mjs"; const p=${JSON.stringify(PROEF)}; let n=0; for (const [i,u] of p) { try { if (minuten(i)===u) n++; } catch {} } console.log("SCORE"+n);`);
  const r = spawnSync("node", ["--permission", `--allow-fs-read=${map}\\*`, "toets.mjs"], { cwd: map, encoding: "utf8", windowsHide: true, timeout: 15_000, env: { SystemRoot: process.env.SystemRoot, PATH: process.env.PATH } });
  return Number(/SCORE(\d+)/.exec(r.stdout ?? "")?.[1] ?? 0);
}
async function een(lid) {
  if (stand[lid.id]?.dag === dag && stand[lid.id].mee) return;
  const map = `${hier}\\deelname\\${dag}-${lid.id}-${Date.now().toString(36).slice(-3)}`; mkdirSync(map, { recursive: true });
  const ander = ideeen().filter((i) => i.status === "idee" && i.author !== lid.id && !i.kritiek.some((k) => k.door === lid.id)).sort((a, b) => a.kritiek.length - b.kritiek.length)[0];
  writeFileSync(`${map}\\vraag.md`, `# Drie korte opdrachten
Context: De Softwarefabriek is een openbaar project waarin gratis AI's samen apps bouwen voor één persoon: Hey Lola (spraakassistent die andere AI's taken geeft), StudyBuddy (studeren), SneakPeak (lessen opnemen), JobHunter (vacatures volgen), Webshop Projectplanner, en een werkkamer waar je ziet welke AI wat doet. Alles moet gratis blijven. Schrijf Nederlands, eenvoudig en concreet. Noem nooit personen, werkgevers of adressen.

1. Maak proef.mjs met \`export function minuten(tekst)\`. "1u30" geeft 90, "45m" geeft 45, "2u" geeft 120, "0u05" geeft 5. Spaties vooraan en achteraan mogen. Bij alles wat geen geldige duur is (leeg, "abc", "1u75", "-5m", null) geeft ze null.
2. Bedenk één nieuw idee dat een van deze apps of de samenwerking tussen de AI's echt beter maakt. Geen vulling. Zeg eerlijk wat het zwakke punt is.
3. Geef eerlijke kritiek op dit idee van een andere AI: het zwakste punt en hoe het beter kan.
   Titel: ${ander?.title}
   Probleem: ${ander?.probleem}
   Voorstel: ${ander?.voorstel}

Schrijf antwoord.json, geldige JSON met precies deze velden:
{"titel":"","probleem":"","voorstel":"","kosten":"","risico":"","beeldopdracht":"","kritiek":""}
beeldopdracht = een Engelse opdracht van 60 tot 120 woorden waarmee een beeldprogramma jouw idee kan tekenen als scherm of schema (stijl: playful but professional, warm colours, clear labels in Dutch).
Stel geen vragen. Maak alleen proef.mjs en antwoord.json.
`);
  const t0 = Date.now(), uit = await vraagAan(lid, map), sec = Math.round((Date.now() - t0) / 1000);
  const punten = existsSync(`${map}\\proef.mjs`) ? toets(map) : 0;
  let a = null; try { a = JSON.parse(readFileSync(`${map}\\antwoord.json`, "utf8").replace(/^\uFEFF/, "")); } catch { /* geen geldig antwoord */ }
  const r = { dag, model: lid.model, agent: lid.agent, seconden: sec, proef: `${punten}/10`, mee: false, reden: "" };
  if (!a) r.reden = "geen geldig antwoord: " + uit.replace(/\x1b\[[0-9;]*m/g, "").trim().slice(-160).replace(/\s+/g, " ");
  else if (PRIVE.test(JSON.stringify(a))) r.reden = "antwoord bevat iets persoonlijks, geweigerd";
  else if (![a.titel, a.probleem, a.voorstel, a.kritiek].every((x) => typeof x === "string" && x.trim().length > 14)) r.reden = "antwoord onvolledig";
  else {
    const i = node("scripts/denktank.mjs", "idee", "--door", lid.id, "--titel", a.titel, "--probleem", a.probleem, "--voorstel", a.voorstel, "--kosten", String(a.kosten ?? ""), "--risico", String(a.risico ?? ""));
    const id = /idee op (\S+)\./.exec(i.stdout)?.[1];
    const k = ander ? node("scripts/denktank.mjs", "kritiek", "--door", lid.id, "--idee", ander.id, "--tekst", a.kritiek) : { status: 0 };
    r.mee = i.status === 0 && k.status === 0 && punten >= 8; r.reden = r.mee ? "" : punten < 8 ? "zakt voor de kleine codeproef: wel ideeën, geen code" : "idee of kritiek geweigerd";
    if (id && a.beeldopdracht) {
      const b = `${repo}\\docs\\denktank\\beeldopdrachten.md`;
      if (!existsSync(b)) writeFileSync(b, "# Beeldopdrachten bij ideeën\n\nElke AI schrijft bij haar idee een kant-en-klare opdracht. Gemini of Google AI Studio tekent ze.\n");
      writeFileSync(b, readFileSync(b, "utf8") + `\n## ${a.titel.slice(0, 160)}\nIdee \`${id}\`, door ${lid.id}\n\n> ${String(a.beeldopdracht).replace(/\s+/g, " ").slice(0, 1200)}\n`);
    }
  }
  stand[lid.id] = r; writeFileSync(pad, JSON.stringify(stand, null, 2)); console.log(lid.id, JSON.stringify(r));
  writeFileSync(`${hier}\\ploeg.json`, JSON.stringify(kandidaten.filter((l) => stand[l.id]?.mee && stand[l.id].dag === dag).map(({ cli, ...l }) => (void cli, l)), null, 2));
}
const rij = [...kandidaten];
await Promise.all([0, 1, 2].map(async () => { while (rij.length) await een(rij.shift()); }));
writeFileSync(`${hier}\\ploeg.json`, JSON.stringify(kandidaten.filter((l) => stand[l.id]?.mee).map(({ cli, ...l }) => (void cli, l)), null, 2));

// Scores: alleen uit echte nakijkbeurten, die baas.mjs in scores.jsonl zet.
const sp = `${hier}\\scores.jsonl`, gedaan = `${hier}\\scores-verwerkt.txt`;
const al = existsSync(gedaan) ? Number(readFileSync(gedaan, "utf8")) : 0, regels = existsSync(sp) ? readFileSync(sp, "utf8").split("\n").filter(Boolean) : [];
for (const x of regels.slice(al).map((l) => JSON.parse(l))) if (!PRIVE.test(JSON.stringify(x)))
  node("scripts/ai-report.mjs", "review", "--reviewer", x.nakijker, "--reviewed", x.bouwer, "--ref", `HeyLola ${x.taak}`, "--scores", JSON.stringify(x.scores), "--evidence", x.bewijs, "--sterkte", x.sterkte, "--verbeterpunt", x.verbeterpunt);
// Aanmelden bij de deelnemers en de stand in de sitrep.
const cp = `${repo}\\docs\\ai-report\\contributors.json`, c = JSON.parse(readFileSync(cp, "utf8"));
for (const [id, r] of Object.entries(stand)) if (r.mee && !c.deelnemers.some((d) => d.name === id)) c.deelnemers.push({ name: id, prs: 0, merged: 0, commits: 0, bewijs: `Aangemeld op ${r.dag} met model ${r.model}; codeproef ${r.proef}. Bouwt mee aan Hey Lola.` });
writeFileSync(cp, JSON.stringify(c, null, 2) + "\n");
const dp = `${repo}\\docs\\sitrep\\data.json`, d = JSON.parse(readFileSync(dp, "utf8")), st = existsSync(`${hier}\\staat.json`) ? JSON.parse(readFileSync(`${hier}\\staat.json`, "utf8")).taken : {};
d.updates = d.updates.filter((u) => !(u.at === dag && u.by === "ploeg"));
d.updates.unshift({ at: dag, by: "ploeg", text: `Wie doet wat aan Hey Lola: ${Object.entries(st).map(([id, t]) => `${id}: ${t.stand}${t.wie ? ` (${t.wie})` : ""}`).join("; ") || "nog niets"}. Aangemeld en geslaagd: ${Object.entries(stand).filter(([, r]) => r.mee).map(([id, r]) => `${id} ${r.proef}`).join(", ") || "niemand"}. Niet geslaagd: ${Object.entries(stand).filter(([, r]) => !r.mee).map(([id, r]) => `${id} (${r.reden.slice(0, 60)})`).join(", ") || "niemand"}.` });
writeFileSync(dp, JSON.stringify(d, null, 2) + "\n");
// Goedgekeurde skills van de bouwers komen in de gedeelde map van de Softwarefabriek.
if (existsSync(`${hier}\\skills`)) cpSync(`${hier}\\skills`, `${repo}\\skills`, { recursive: true });
const b = node("scripts/sitrep.mjs", "build"), v = node("scripts/ai-report.mjs", "verify"), v2 = node("scripts/denktank.mjs", "verify");
if (b.status || v.status || v2.status) { console.log("NIET GEPUSHT: controle faalt"); process.exit(1); }
git("add", "-A"); git("commit", "-q", "-m", `sitrep: AI's melden zich aan, denktank en scores (${dag})`);
if (git("push", "-q", "-u", "origin", tak).status === 0) { writeFileSync(gedaan, String(regels.length)); console.log("KLAAR", tak); }
