// Schrijft om de 5 seconden status.json voor het kleine schermpje (schermpje.ps1). Draait binnen de ploegbaas. Bevat geen privegegevens.
import { spawnSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { existsSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from "node:fs";
const hier = import.meta.dirname, js = (f, x) => { try { return JSON.parse(readFileSync(`${hier}\\${f}`, "utf8")); } catch { return x; } };
const uur = (ms) => new Date(ms).toLocaleTimeString("nl-BE", { hour: "2-digit", minute: "2-digit" });
// Wie is manager en wat deed die het laatst? Alleen uit bestanden op deze pc, dus zonder Claude, Antigravity of internet.
const DAAD = { bash: "voerde een opdracht uit", read: "las een bestand", edit: "paste code aan", write: "schreef code", grep: "zocht in de code", glob: "zocht in de code" }, geheugen = {};
// Laatste echte antwoord van elk gesprek in Orchestrator. Een bericht dat wij stuurden telt niet mee, en "active" alleen als het moment vers is: die vlag blijft soms hangen.
function gesprekken() {
  const g = (geheugen._ao ??= { t: 0, uit: [] }); if (Date.now() - g.t < 15_000) return g.uit; g.t = Date.now(); const thuis = process.env.USERPROFILE, tijd = (x) => Date.parse(String(x ?? "").replace(/^(\S+) (\d\d:\d\d:\d\d).*$/, "$1T$2Z")) || 0;
  try {
    const d = new DatabaseSync(`${thuis}\\.ao\\data\\ao.db`, { readOnly: true }); let rijen; try { rijen = d.prepare("select id, display_name n, harness h, activity_state a, activity_last_at t, latest_assistant_update_at u from sessions where is_terminated=0").all(); } finally { d.close(); }
    const uitDb = {}; for (const n of ["kilo", "opencode"]) try { const k = new DatabaseSync(`${thuis}\\.local\\share\\${n}\\${n}.db`, { readOnly: true }); try { for (const r of k.prepare("select json_extract(data,'$.agent') a, max(time_updated) t from message where time_updated>? and json_extract(data,'$.role')='assistant' and json_extract(data,'$.error') is null group by 1").all(Date.now() - 6 * 3600_000)) if (r.a?.startsWith("ao-")) uitDb[r.a.slice(3)] = r.t; } finally { k.close(); } } catch { /* programma niet aanwezig */ }
    g.uit = rijen.map((r) => ({ id: r.id, naam: r.h === "claude-code" ? "Claude" : /^manager\b/.test(r.n ?? "") || !r.n ? r.h : r.n.replace(/ - .*$/, ""), t: Math.max(uitDb[r.id] ?? 0, tijd(r.u), r.a === "active" && !["kilocode", "opencode"].includes(r.h) ? tijd(r.t) : 0) }));
  } catch { /* oude waarde blijft staan */ }
  return g.uit;
}
function deedInOrchestrator(id, h) {
  const g = (geheugen[id] ??= { t: 0, uit: "" }); if (Date.now() - g.t < 60_000) return g.uit; g.t = Date.now();
  try {
    const thuis = process.env.USERPROFILE, n = { kilocode: "kilo", opencode: "opencode" }[h];
    if (n) {
      const k = new DatabaseSync(`${thuis}\\.local\\share\\${n}\\${n}.db`, { readOnly: true });
      try { const m = k.prepare("select id, time_created t from message where json_extract(data,'$.agent')=? and json_extract(data,'$.role')='assistant' order by time_created desc limit 1").get("ao-" + id); const p = m && k.prepare("select json_extract(data,'$.tool') t from part where message_id=? and json_extract(data,'$.type')='tool' limit 1").get(m.id)?.t; if (m) g.uit = `${p ? DAAD[p] ?? "werkte" : "antwoordde"} om ${uur(m.t)}`; } finally { k.close(); }
    } else {
      const d = new DatabaseSync(`${thuis}\\.ao\\data\\ao.db`, { readOnly: true });
      try { const r = d.prepare("select activity_state a, activity_last_at t from sessions where id=?").get(id); if (r) g.uit = `${r.a === "active" ? "is bezig" : "laatst actief"} om ${uur(Date.parse(String(r.t).replace(/^(\S+) (\d\d:\d\d:\d\d).*$/, "$1T$2Z")))}`; } finally { d.close(); }
    }
  } catch { /* oude waarde blijft staan */ }
  return g.uit;
}
// Hoeveel bestanden heeft de bouwer van deze stap al veranderd? Echt geteld in zijn werkmap, hoogstens om de 30 seconden.
function bestanden(sessie) {
  const g = (geheugen["w" + sessie] ??= { t: 0, n: 0 }); if (Date.now() - g.t < 30_000) return g.n; g.t = Date.now();
  if (existsSync(`${hier}\\werk\\${sessie}`)) g.n = (spawnSync("git", ["-C", `${hier}\\werk\\${sessie}`, "status", "--porcelain"], { encoding: "utf8", windowsHide: true, timeout: 5000 }).stdout ?? "").split("\n").filter((r) => r && !r.includes(".ploeg")).length;
  return g.n;
}
function managers(staat, ploeg, claude) {
  const nu = Date.now(), uit = []; if (nu - claude < 90 * 60_000) uit.push({ naam: "Claude", t: claude, deed: `keek na om ${uur(claude)}` });
  try { const m = JSON.parse(readFileSync(`${process.env.USERPROFILE}\\ao\\managers.json`, "utf8")); if (nu - Date.parse(m.t) < 90 * 60_000) for (const x of m.managers) { const h = /\(([\w-]+)\)$/.exec(x.naam)?.[1]; if (h === "claude-code" && uit.length) continue; uit.push({ naam: x.naam.replace(/ - .*$/, ""), t: gesprekken().find((q) => q.id === x.id)?.t ?? 0, deed: deedInOrchestrator(x.id, h) }); } } catch { /* knop nog nooit gebruikt */ }
  let regels = []; try { regels = readFileSync(`${hier}\\baas.log`, "utf8").trimEnd().split("\n").slice(-400); } catch { /* nog geen log */ }
  for (const l of [...ploeg].filter((l) => !(staat.pauze?.[l.id] > nu)).sort((a, b) => (staat.punten?.[b.id] ?? 0) - (staat.punten?.[a.id] ?? 0))) {
    if (uit.length >= 2) break;
    const bezig = [...(staat.nu ?? [])].find(([i]) => i === l.id)?.[1], r = regels.findLast((x) => new RegExp(`(^|[^\\w-])${l.id}([^\\w-]|$)`).test(x));
    uit.push({ naam: `${l.id} (invaller)`, id: l.id, deed: bezig ? `bezig: ${bezig}` : r ? `${r.slice(25, 90).trim()} om ${uur(Date.parse(r.slice(0, 24)))}` : "" });
  }
  return uit.slice(0, 2);
}
// Wie gaf er de laatste 5 minuten echt een teken van leven, of heeft nu een lopend programma? Ploeg: groei van het eigen log. Orchestrator: laatste antwoord.
function actieven(staat, ploeg, mans, logs) {
  const nu = Date.now(), uit = [], laatsteVan = (id) => Math.max(0, ...logs.filter(([f]) => f.endsWith(".log") && f.slice(0, -9).endsWith(`-${id}`)).map(([, t]) => t));
  for (const m of mans) if (m.id) { m.t = Math.round(laatsteVan(m.id)); m.bezig = (staat.nu ?? []).some(([i]) => i === m.id); }
  for (const l of ploeg) { if (mans.some((m) => m.id === l.id)) continue; const bezig = (staat.nu ?? []).some(([i]) => i === l.id), t = Math.round(laatsteVan(l.id)); if (bezig || (nu - t < 300_000 && !(staat.pauze?.[l.id] > nu))) uit.push({ naam: l.id, t: t || nu, bezig }); }
  for (const g of gesprekken()) if (nu - g.t < 300_000 && !mans.some((m) => m.naam === g.naam)) uit.push({ naam: g.naam, t: g.t, bezig: false });
  return uit;
}
export function schrijfStatus(staat, ploeg) {
  const taken = js("taken.json", {}), top = js("voortgang.json", {}), nu = Date.now(), st = staat.taken ?? {}, stappen = [];
  for (const [id, taak] of Object.entries(taken).filter(([, t]) => !t.extra)) {
    const t = st[id], af = t?.sessie && existsSync(`${hier}\\werk\\${t.sessie}\\.ploeg\\klaar.md`);
    let p = 0, zin = "nog niet begonnen", wie = "", fase = 0; // fase: 1 bouwen, 2 testen, 3 nakijken, 4 samengevoegd. p stijgt alleen door echte gebeurtenissen.
    if (t) {
      if (t.stand === "klaar") { p = 100; zin = "klaar"; fase = 4; }
      else if (t.stand === "nakijken") { p = 75; zin = "wordt nagekeken"; wie = [...(staat.nu ?? [])].find(([, w]) => w === `nakijken ${id}`)?.[0] ?? "wacht op vrije nakijker"; fase = 3; if (!wie.startsWith("wacht")) p = 85; }
      else if (t.stand.startsWith("terug")) { p = 55; zin = t.stand.replace("terug", "terug voor verbetering"); wie = t.wie; fase = 1; }
      else if (t.stand === "bezig") { p = af ? 60 : 25 + Math.min(25, 5 * (t.sessie ? bestanden(t.sessie) : 0)); zin = af ? "wordt getest" : "wordt gebouwd"; wie = t.wie; fase = af ? 2 : 1; }
      else if (t.stand === "wacht op start met de hand") { p = 10; zin = "uitgedeeld"; wie = t.wie; fase = 1; }
      else if (t.sessie || t.hervat) { p = 25; zin = "wacht op een vrije AI"; }
    }
    top[id] = p === 100 ? 100 : Math.max(p, Math.min(99, top[id] ?? 0));
    stappen.push({ naam: (taak.naam ?? id).replace(/^Stap /, ""), p: top[id], zin, wie, fase });
  }
  top._pct = Math.max(top._pct ?? 0, Math.round(10 * stappen.reduce((n, x) => n + x.p, 0) / Math.max(1, stappen.length)) / 10); // komt er een stap bij, dan blijft de balk staan in plaats van te zakken
  writeFileSync(`${hier}\\voortgang.json`, JSON.stringify(top));
  let laatste = 0; const logs = []; try { for (const f of readdirSync(`${hier}\\logs`)) { const m = statSync(`${hier}\\logs\\${f}`).mtimeMs; logs.push([f, m]); laatste = Math.max(laatste, m); } } catch { /* nog geen logs */ }
  const pauze = Object.entries(staat.pauze ?? {}).filter(([id, v]) => v > nu && ploeg.some((l) => l.id === id)), bezig = (staat.nu ?? []).length;
  const extra = Object.entries(taken).filter(([, t]) => t.extra), a = js("accu.json", null);
  // Claude raakt claude.nu aan bij elke controle. Blijft dat 90 minuten uit, dan is de gratis AI met de beste punten manager.
  let claude = 0; try { claude = statSync(`${hier}\\claude.nu`).mtimeMs; } catch { /* nooit geweest */ }
  const best = [...ploeg].sort((a, b) => (staat.punten?.[b.id] ?? 0) - (staat.punten?.[a.id] ?? 0))[0]?.id ?? "ploegbaas";
  // Waarom ligt het stil, en wanneer gaat het verder?
  let wacht = pauze.length === ploeg.length ? `alle gratis limieten zijn even op, verder om ${uur(Math.min(...pauze.map(([, v]) => v)))}` : "";
  if (!wacht && !bezig) for (const [id, t] of Object.entries(st).filter(([, t]) => t.stand === "nakijken")) {
    const mag = ploeg.filter((l) => !(t.makers ?? [t.wie]).includes(l.id)), vrijOm = Math.min(...mag.map((l) => staat.pauze?.[l.id] ?? 0));
    if (!mag.length) wacht = `iedereen schreef mee aan ${id}, er is een nieuwe AI nodig om het na te kijken`; else if (vrijOm > nu) wacht = `wie ${id} mag nakijken zit op zijn limiet, verder om ${uur(vrijOm)}`;
  }
  if (js("knoppen.json", {}).lokaal === "enkel") wacht = bezig ? "" : "enkel lokaal staat aan";
  const stil = js("stilstand.json", null); if (!wacht && !bezig && stil && nu - stil.tijd < 1200_000) wacht = `stond stil sinds ${uur(stil.sinds)}: ${stil.reden}. Herstart om ${uur(stil.tijd)}`;
  const mans = managers(staat, ploeg, claude), actief = actieven(staat, ploeg, mans, logs);
  const uit = { actief, gemini: Boolean(process.env.GEMINI_API_KEY), managers: mans,
    programmas: [...new Set((staat.nu ?? []).map(([id]) => ploeg.find((l) => l.id === id)).filter(Boolean).map((l) => l.pot ?? l.agent))],
    limieten: Object.fromEntries([...new Set(ploeg.map((l) => l.pot ?? l.agent))].map((p) => [p, Math.min(...ploeg.filter((l) => (l.pot ?? l.agent) === p).map((l) => staat.pauze?.[l.id] ?? 0))]).filter(([, tot]) => tot > nu)), manager: nu - claude < 90 * 60_000 ? "Claude" : `${best} (invaller)`, tijd: nu, laatste, pct: top._pct, klaar: stappen.filter((x) => x.p === 100).length, totaal: stappen.length, bezig, ais: ploeg.length,
    wacht, rust: pauze.length,
    accu: a && !a.laadt && nu - a.tijd < 900_000 ? a.pct : -1, fouten: `${extra.filter(([id]) => st[id]?.stand === "klaar").length} van ${extra.length}`, stappen };
  writeFileSync(`${hier}\\status.tmp`, JSON.stringify(uit)); renameSync(`${hier}\\status.tmp`, `${hier}\\status.json`);
}
