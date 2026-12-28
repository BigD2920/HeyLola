// Meekijkvenster: leest alleen, verandert niets. Sluiten mag altijd, de AI's werken dan gewoon door.
import { existsSync, openSync, readSync, closeSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
const hier = import.meta.dirname, js = (f, x) => { try { return JSON.parse(readFileSync(`${hier}\\${f}`, "utf8")); } catch { return x; } };
const c = (n, t) => `\x1b[${n}m${t}\x1b[0m`;
const wat = { read: "leest", write: "schrijft", edit: "past aan", glob: "zoekt bestanden", grep: "zoekt in de code", bash: "voert uit", todowrite: "maakt een plan", list: "bekijkt de map" };
const APPS = { freebuff: "Freebuff (eigen programma)", "kilo-app": "Kilo (eigen programma)" };
function staart(f, n = 200_000) { const g = statSync(f).size, b = Buffer.alloc(Math.min(n, g)), h = openSync(f, "r"); readSync(h, b, 0, b.length, Math.max(0, g - n)); closeSync(h); return b.toString("utf8"); }
function laatste(id) {
  const f = `${hier}\\logs\\${id}.log`; if (!existsSync(f)) return null;
  let regel = "";
  for (const r of staart(f).split("\n")) {
    try {
      const o = JSON.parse(r), p = o.part ?? {};
      if (p.type === "tool") { const i = p.state?.input ?? {}, doel = String(i.filePath ?? i.command ?? i.pattern ?? "").split(/werk\\[^\\]+\\/).pop(); regel = `${wat[p.tool] ?? p.tool} ${doel}`; }
      else if (p.type === "text" && p.text?.trim()) regel = `zegt: ${p.text}`;
    } catch { /* halve regel */ }
  }
  return { tijd: statSync(f).mtimeMs, regel: regel.replace(/\s+/g, " ").trim().slice(0, 74) };
}
const nieuwste = (map) => { let t = 0; for (const d of ["server", "src", "tests", ".ploeg"]) try { for (const f of readdirSync(`${map}\\${d}`)) t = Math.max(t, statSync(`${map}\\${d}\\${f}`).mtimeMs); } catch { /* geen map */ } return t; };
// Vaste tussenstanden. 100 pas na goedkeuring door een andere AI en samenvoegen.
function fase(t) {
  if (!t) return [0, "nog niet begonnen"];
  if (t.stand === "klaar") return [100, "KLAAR en goedgekeurd"];
  if (t.stand === "nakijken") return [75, "gebouwd en getest, wordt nagekeken"];
  if (t.stand?.startsWith("terug")) return [55, "verbetert na controle"];
  if (t.stand === "wacht op nakijker") return [75, "gebouwd en getest, wacht op nakijker"];
  if ((t.stand === "bezig" || t.hervat) && existsSync(`${hier}\\werk\\${t.hervat ?? t.sessie}\\.ploeg\\klaar.md`)) return [60, "gebouwd, wordt getest"];
  if (t.stand === "bezig") return [25, "wordt gebouwd"];
  if (t.stand === "VASTGELOPEN") return [25, "vastgelopen, manager nodig"];
  if (t.hervat) return [25, "deels gebouwd, wacht op een vrije AI"];
  return [t.stand === "wacht op start met de hand" ? 10 : 0, t.stand === "wacht op start met de hand" ? "uitgedeeld" : "wacht op een vrije AI"];
}
const balk = (p, n) => { const v = Math.round((p / 100) * n); return "█".repeat(v) + "░".repeat(n - v); };
const duur = (s) => (s < 90 ? `${s} s` : s < 5400 ? `${Math.round(s / 60)} min` : `${Math.round(s / 3600)} uur`);
function toon() {
  const taken = js("taken.json", {}), st = js("staat.json", { taken: {}, pauze: {} }), ploeg = js("ploeg.json", []), nu = Date.now(), uit = [], ids = Object.keys(taken);
  const f = Object.fromEntries(ids.map((id) => [id, fase(st.taken[id])])), klaar = ids.filter((id) => f[id][0] === 100).length;
  const pct = Math.round(ids.reduce((s, id) => s + f[id][0], 0) / Math.max(1, ids.length)), n = Math.max(40, Math.min(90, (process.stdout.columns || 100) - 14));
  let slaapt = true; try { slaapt = nu - statSync(`${hier}\\verslag.md`).mtimeMs > 150_000; } catch { /* nog geen verslag */ }
  uit.push(c("1;33", "  HEY LOLA") + `   ${new Date().toLocaleTimeString("nl-BE")}   ${slaapt ? c("1;31", "STAAT STIL: herstart vanzelf binnen 15 minuten, of dubbelklik op 'Hey Lola verder bouwen'") : c("1;32", "de AI's zijn aan het werk")}`, "");
  const a = js("accu.json", null); if (a && !a.laadt && nu - a.tijd < 900_000) uit.push(c(a.pct < 40 ? "1;37;41" : "1;33", `  BATTERIJ ${a.pct}%, LAADT NIET. ${a.pct < 40 ? "Steek de lader in, anders stopt alles." : "Steek gerust de lader in."}  `), "");
  for (let i = 0; i < 3; i++) uit.push(`  ${c("1;32", balk(pct, n))}${i === 1 ? c("1;37", `  ${pct}%`) : ""}`);
  uit.push(`  ${c("1;37", `${klaar} van ${ids.length} stappen helemaal klaar en goedgekeurd.`)} Het percentage telt ook half werk mee.`, "");
  const logs = existsSync(`${hier}\\logs`) ? readdirSync(`${hier}\\logs`).map((x) => x.replace(/\.log$/, "")) : [], actief = new Set();
  for (const id of ids) {
    const t = st.taken[id], [p, zin] = f[id], naam = (taken[id].naam ?? id).padEnd(38).slice(0, 38);
    uit.push(`  ${c(p === 100 ? "1;32" : p ? "1;36" : "90", balk(p, 10))} ${c(p ? "1;37" : "90", naam)} ${c(p === 100 ? "1;32" : p ? "0" : "90", zin)}`);
    if (!t || !p || p === 100 || t.stand === "klaargezet") continue;
    const na = t.stand === "nakijken" ? logs.filter((l) => l.startsWith(`nakijken-${id}-`)).sort((a, b) => statSync(`${hier}\\logs\\${b}.log`).mtimeMs - statSync(`${hier}\\logs\\${a}.log`).mtimeMs)[0] : null;
    const wie = na ? na.slice(`nakijken-${id}-`.length).replace(/-\w{4}$/, "") : t.wie; actief.add(wie);
    const l = laatste(na ?? t.sessie) ?? { tijd: nieuwste(`${hier}\\werk\\${t.sessie}`), regel: "" }, oud = Math.max(0, Math.round((nu - l.tijd) / 1000));
    uit.push(`             ${c("1;33", APPS[wie] ?? wie)}${na ? ` kijkt na wat ${APPS[t.wie] ?? t.wie} maakte` : ""}${l.regel ? `: ${l.regel}` : ""} ${c("90", l.tijd ? `(${duur(oud)} geleden)` : "")}`);
  }
  const vrij = ploeg.filter((p) => !actief.has(p.id) && !(st.pauze[p.id] > nu)).map((p) => p.id), pauze = Object.entries(st.pauze).filter(([, v]) => v > nu).map(([k, v]) => `${k} tot ${new Date(v).toLocaleTimeString("nl-BE", { hour: "2-digit", minute: "2-digit" })}`);
  uit.push("");
  if (vrij.length) uit.push(c("90", `  Vrij: ${vrij.join(", ")}`));
  if (pauze.length) uit.push(c("90", `  Even op pauze (gratis limiet): ${pauze.join(", ")}`));
  process.stdout.write("\x1b[2J\x1b[3J\x1b[H" + uit.join("\n") + "\n");
}
if (process.argv[2] === "1x") toon(); else { writeFileSync(`${hier}\\meekijken.pid`, String(process.pid)); const veilig = () => { try { if (readFileSync(`${hier}\\meekijken.pid`, "utf8") !== String(process.pid)) process.exit(0); // er is een nieuwer venster, dit sluit vanzelf
     toon(); } catch { /* bestand net in gebruik, volgende keer */ } }; veilig(); setInterval(veilig, 3000); }
