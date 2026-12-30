// Knop "Por" > "Nu", en het automatisch porren van de bewaker (--auto). Nooit twee tegelijk. Verslag: ao\\porren.log, korte stand in por.json.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
const hier = import.meta.dirname, js = (f, x) => { try { return JSON.parse(readFileSync(`${hier}\\${f}`, "utf8")); } catch { return x; } };
const p = js("por.json", { t: 0 }), por = `${process.env.USERPROFILE}\\ao\\porren.js`, zet = (o) => writeFileSync(`${hier}\\por.json`, JSON.stringify(o)); if (p.bezig && Date.now() - p.t < 600_000) process.exit(0);
if (js("knoppen.json", {}).lokaal === "enkel") { spawnSync(process.execPath, [`${hier}\\aanzetten.mjs`, "--alles"], { windowsHide: true, timeout: 180_000 }); zet({ t: Date.now(), uit: "enkel lokaal, niemand aangesproken" }); process.exit(0); }
if (!existsSync(por)) process.exit(0);
zet({ t: Date.now(), bezig: true });
const r = spawnSync(process.execPath, ["--no-warnings", por, "--managers", ...(process.argv.includes("--auto") ? ["--zonder-ploeg"] : [])], { encoding: "utf8", windowsHide: true, timeout: 540_000 });
const n = (g) => Number(new RegExp(`^${g} \\((\\d+)\\)`, "m").exec(r.stdout ?? "")?.[1] ?? 0), aan = ((r.stdout ?? "").match(/ aanspreken\.\.\.$/gm) ?? []).length;
zet({ t: Date.now(), uit: r.status === 0 ? `${aan} aangesproken, ${n("WERKT NIET")} niet beschikbaar` : "mislukt, kijk in ao\\porren.log" });
