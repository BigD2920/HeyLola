// Meekijkvenster: leest alleen, verandert niets. Sluiten mag altijd, de AI's werken dan gewoon door.
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
const hier = import.meta.dirname, js = (f, x) => { try { return JSON.parse(readFileSync(`${hier}\\${f}`, "utf8")); } catch { return x; } };
const c = (n, t) => `\x1b[${n}m${t}\x1b[0m`;
const wat = { read: "leest", write: "schrijft", edit: "past aan", glob: "zoekt bestanden", grep: "zoekt in de code", bash: "voert uit", todowrite: "maakt een plan", list: "bekijkt de map" };
function laatste(id) {
  const f = `${hier}\\logs\\${id}.log`; if (!existsSync(f)) return { tijd: 0, regels: [] };
  const regels = [];
  for (const r of readFileSync(f, "utf8").slice(-400_000).split("\n")) {
    try {
      const o = JSON.parse(r), p = o.part ?? {};
      if (p.type === "tool") { const i = p.state?.input ?? {}, doel = String(i.filePath ?? i.command ?? i.pattern ?? "").split(/werk\\[^\\]+\\/).pop(); regels.push(`${wat[p.tool] ?? p.tool} ${doel}`.replace(/\s+/g, " ").slice(0, 88)); }
      else if (p.type === "text" && p.text?.trim()) regels.push(`zegt: ${p.text.replace(/\s+/g, " ").trim().slice(0, 82)}`);
    } catch { /* halve regel */ }
  }
  return { tijd: statSync(f).mtimeMs, regels: regels.slice(-3) };
}
function toon() {
  const taken = js("taken.json", {}), st = js("staat.json", { taken: {}, pauze: {} }), ploeg = js("ploeg.json", []), nu = Date.now(), uit = [];
  const klaar = Object.keys(taken).filter((k) => st.taken[k]?.stand === "klaar").length;
  uit.push(c("1;33", "  HEY LOLA: de AI's aan het werk") + `     ${new Date().toLocaleTimeString("nl-BE")}`, `  Klaar: ${klaar} van ${Object.keys(taken).length} stappen. Dit venster leest alleen mee, je hoeft niets te doen.`, "");
  const logs = existsSync(`${hier}\\logs`) ? readdirSync(`${hier}\\logs`).map((f) => f.replace(/\.log$/, "")) : [], actief = new Set();
  for (const [id, taak] of Object.entries(taken)) {
    const t = st.taken[id]; if (!t || t.stand === "klaar" || t.stand === "klaargezet") continue;
    const na = t.stand === "nakijken" ? logs.filter((l) => l.startsWith(`nakijken-${id}-`)).sort((a, b) => laatste(b).tijd - laatste(a).tijd)[0] : null;
    const l = laatste(na ?? t.sessie), oud = Math.round((nu - l.tijd) / 1000), wie = na ? na.slice(`nakijken-${id}-`.length).replace(/-\w{4}$/, "") : t.wie; actief.add(wie);
    uit.push(`  ${oud < 180 ? c("1;32", "BEZIG") : c("1;33", "DENKT")}  ${c("1;36", wie)}  ${na ? "kijkt na" : "bouwt"}: ${taak.naam ?? id}  ${c("90", `${t.stand}, laatste actie ${oud}s geleden`)}`, ...l.regels.map((r) => `           ${r}`), "");
  }
  const wacht = Object.entries(taken).filter(([id]) => !st.taken[id] || st.taken[id].stand === "klaargezet").map(([id]) => id);
  if (wacht.length) uit.push(`  In de rij: ${wacht.join(", ")}`);
  const vrij = ploeg.filter((p) => !actief.has(p.id) && !(st.pauze[p.id] > nu)).map((p) => p.id), pauze = Object.entries(st.pauze).filter(([, v]) => v > nu).map(([k, v]) => `${k} tot ${new Date(v).toLocaleTimeString("nl-BE", { hour: "2-digit", minute: "2-digit" })}`);
  if (vrij.length) uit.push(`  Vrij, klaar om na te kijken of over te nemen: ${vrij.join(", ")}`);
  if (pauze.length) uit.push(`  Even op hun gratis limiet: ${pauze.join(", ")}`);
  process.stdout.write("\x1b[2J\x1b[H" + uit.join("\n") + "\n");
}
if (process.argv[2] === "1x") toon(); else { toon(); setInterval(toon, 3000); }
