// Zet de stand van de ploeg op GitHub, tak ploeg/stand, bestand stand.json, zodat een andere pc dezelfde balk kan tonen.
// Alleen bij een echte verandering en hoogstens elke 10 minuten. De bewaker roept dit elke 5 minuten op. "tijd" = moment van de laatste verandering.
// Openbare repo: alleen de velden hieronder, nooit het hele status.json.
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
const hier = import.meta.dirname, js = (f, x) => { try { return JSON.parse(readFileSync(`${hier}\\${f}`, "utf8")); } catch { return x; } };
const git = (invoer, ...a) => { const r = spawnSync("git", ["-C", `${hier}\\repo`, ...a], { input: invoer, encoding: "utf8", windowsHide: true, timeout: 40_000 }); if (r.status) throw new Error(`git ${a[0]}: ${r.stderr}`); return r.stdout.trim(); };
const s = js("status.json", null), vorig = js("stand-verstuurd.json", { t: 0, inhoud: "" });
if (!s || Date.now() - s.tijd > 90_000) { console.log("geen verse stand"); process.exit(0); }
const kern = { pct: s.pct, klaar: s.klaar, totaal: s.totaal, stappen: s.stappen.map(({ naam, zin, p, fase, wie }) => ({ naam, zin, p, fase, wie })) }, inhoud = JSON.stringify(kern);
if (inhoud === vorig.inhoud) { console.log("niets veranderd"); process.exit(0); }
if (Date.now() - vorig.t < 9.5 * 60_000) { console.log("te vroeg"); process.exit(0); }
if (new RegExp(readFileSync(`${hier}\\prive-woorden.txt`, "utf8").trim(), "i").test(inhoud)) { console.log("NIET verstuurd: privéwoord"); process.exit(1); }
const ouder = git("", "ls-remote", "origin", "refs/heads/ploeg/stand").split(/\s/)[0]; if (ouder) git("", "fetch", "-q", "origin", "ploeg/stand");
const blob = git(`${JSON.stringify({ tijd: s.tijd, ...kern }, null, 1)}\n`, "hash-object", "-w", "--stdin"), boom = git(`100644 blob ${blob}\tstand.json\n`, "mktree");
const c = git("", "-c", "user.name=ploeg", "-c", "user.email=ploeg@users.noreply.github.com", "commit-tree", boom, ...(ouder ? ["-p", ouder] : []), "-m", `stand: ${s.pct}%`);
git("", "push", "-q", "origin", `${c}:refs/heads/ploeg/stand`); writeFileSync(`${hier}\\stand-verstuurd.json`, JSON.stringify({ t: Date.now(), inhoud })); console.log(`verstuurd ${c}`);
