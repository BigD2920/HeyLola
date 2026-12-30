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
  if (t.stand?.startsWith("terug")) return [55, `terug voor verbetering, ${t.stand.replace(/^terug, /, "")}`];
  if (t.stand === "wacht op nakijker") return [75, "gebouwd en getest, wacht op nakijker"];
  if ((t.stand === "bezig" || t.hervat) && existsSync(`${hier}\\werk\\${t.hervat ?? t.sessie}\\.ploeg\\klaar.md`)) return [60, "gebouwd, wordt getest"];
  if (t.stand === "bezig") return [25, "wordt gebouwd"];
  if (t.stand === "VASTGELOPEN") return [25, "vastgelopen, manager nodig"];
  if (t.hervat) return [25, "deels gebouwd, wacht op een vrije AI"];
  return [t.stand === "wacht op start met de hand" ? 10 : 0, t.stand === "wacht op start met de hand" ? "uitgedeeld" : "wacht op een vrije AI"];
}
const balk = (p, n) => { const v = Math.round((p / 100) * n); return "█".repeat(v) + "░".repeat(n - v); };
const duur = (s) => (s < 90 ? `${s} s` : s < 5400 ? `${Math.round(s / 60)} min` : `${Math.round(s / 3600)} uur`);
let vorig = [], vorigeMaat = "";
let echt = null; const meet = () => { if (echt) return echt; try { return process.stdout.getWindowSize(); } catch { return [120, 45]; } }; // echt = wat het venster zelf antwoordt; Node ziet in Windows Terminal niet dat het venster van grootte verandert
function toon() {
  const taken = js("taken.json", {}), st = js("staat.json", { taken: {}, pauze: {} }), ploeg = js("ploeg.json", []), nu = Date.now(), uit = [], alle = Object.keys(taken), ids = alle.filter((i) => !taken[i].extra), extra = alle.filter((i) => taken[i].extra), breed = Math.max(30, (Number(process.env.KOL) || meet()[0] || 120) - 1), hoog = Math.max(8, Number(process.env.RIJ) || meet()[1] || 45), weg = new Map(), kan = (nr, r) => { weg.set(uit.length, nr); uit.push(r); }; // kan(1..4): valt als eerste weg als het venster te laag is
  const top = js("voortgang.json", {}), f = Object.fromEntries(ids.map((id) => [id, fase(st.taken[id])]));
  // De balk telt per stap het verste punt dat bereikt is. Terug voor verbetering staat in de tekst; het gemaakte werk blijft bewaard, dus de balk zakt niet.
  let nieuw = false; for (const id of ids) { if (f[id][0] > (top[id] ?? 0)) { top[id] = f[id][0]; nieuw = true; } f[id][0] = top[id] ?? 0; } if (nieuw) writeFileSync(`${hier}\\voortgang.json`, JSON.stringify(top));
  const klaar = ids.filter((id) => f[id][0] === 100).length;
  const pct = Math.round(ids.reduce((s, id) => s + f[id][0], 0) / Math.max(1, ids.length)), n = Math.max(16, Math.min(90, breed - 13));
  let slaapt = true; try { slaapt = nu - statSync(`${hier}\\verslag.md`).mtimeMs > 150_000; } catch { /* nog geen verslag */ }
  uit.push(c("1;33", "  HEY LOLA") + `   ${new Date().toLocaleTimeString("nl-BE")}   ${slaapt ? c("1;31", "STAAT STIL, herstart vanzelf binnen 15 minuten, of dubbelklik op 'Hey Lola verder bouwen'") : c("1;32", "de AI's zijn aan het werk")}`);
  const a = js("accu.json", null); const leeg = a && !a.laadt && nu - a.tijd < 900_000; uit.push(!leeg ? "" : c(a.pct < 40 ? "1;37;41" : "1;33", `  BATTERIJ ${a.pct}%, LAADT NIET. ${a.pct < 40 ? "Steek de lader in, anders stopt alles." : "Steek gerust de lader in."}  `));
  for (let i = 0; i < 3; i++) { const r = `  ${c("1;32", balk(pct, n))}${i === 1 ? c("1;37", `  ${pct}%`) : ""}`; if (i === 1) uit.push(r); else kan(2, r); }
  uit.push(`  ${c("1;37", `${klaar} van ${ids.length} stappen helemaal klaar en goedgekeurd.`)} Het percentage telt ook half werk mee en zakt niet.`); kan(1, "");
  const logs = existsSync(`${hier}\\logs`) ? readdirSync(`${hier}\\logs`).map((x) => x.replace(/\.log$/, "")) : [], actief = new Set();
  for (const id of ids) {
    const t = st.taken[id], [p, zin] = f[id], naam = (taken[id].naam ?? id).padEnd(38).slice(0, 38);
    uit.push(`  ${c(p === 100 ? "1;32" : p ? "1;36" : "90", balk(p, 10))} ${c(p ? "1;37" : "90", naam)} ${c(p === 100 ? "1;32" : p ? "0" : "90", zin)}`);
    if (!t || !p || t.stand === "klaar" || t.stand === "klaargezet") { kan(3, ""); continue; } // elke stap houdt altijd dezelfde twee regels
    const na = t.stand === "nakijken" ? logs.filter((l) => l.startsWith(`nakijken-${id}-`)).sort((a, b) => statSync(`${hier}\\logs\\${b}.log`).mtimeMs - statSync(`${hier}\\logs\\${a}.log`).mtimeMs)[0] : null;
    const wie = na ? na.slice(`nakijken-${id}-`.length).replace(/-\w{4}$/, "") : t.wie; actief.add(wie);
    const l = laatste(na ?? t.sessie) ?? { tijd: nieuwste(`${hier}\\werk\\${t.sessie}`), regel: "" }, oud = Math.max(0, Math.round((nu - l.tijd) / 1000));
    kan(3, `             ${c("1;33", APPS[wie] ?? wie)}${na ? ` kijkt na wat ${APPS[t.wie] ?? t.wie} maakte` : ""}${l.regel ? `: ${l.regel}` : ""} ${c("90", l.tijd ? `(${duur(oud)} geleden)` : "")}`);
  }
  const xk = extra.filter((i) => st.taken[i]?.stand === "klaar").length, xb = extra.filter((i) => st.taken[i] && !["klaar", "klaargezet"].includes(st.taken[i].stand));
  for (const i of xb) actief.add(st.taken[i].wie);
  kan(1, ""); kan(4, `  ${c("1;37", `Foutenjacht op klare stappen: ${xk} van ${extra.length}`)} ${xb.map((i) => `${APPS[st.taken[i].wie] ?? st.taken[i].wie} op ${i.slice(2)}`).join(", ")}`);
  const vrij = ploeg.filter((p) => !actief.has(p.id) && !(st.pauze[p.id] > nu)).map((p) => p.id), pauze = Object.entries(st.pauze).filter(([, v]) => v > nu).map(([k, v]) => `${k} tot ${new Date(v).toLocaleTimeString("nl-BE", { hour: "2-digit", minute: "2-digit" })}`);
  kan(4, c("90", `  Vrij: ${vrij.join(", ") || "niemand"}`)); kan(4, c("90", `  Even op pauze (gratis limiet): ${pauze.join(", ") || "niemand"}`));
  const kort = (r) => { let n = 0, o = ""; for (const d of r.replace(/[\r\n\t]+/g, " ").split(/(\x1b\[[0-9;]*m)/)) { if (d.startsWith("\x1b")) o += d; else { o += d.slice(0, Math.max(0, breed - n)); n += d.length; } } return o + "\x1b[0m"; };
  let rijen = uit.map((r, i) => [weg.get(i) ?? 0, r]);
  for (const nr of [1, 2, 3, 4]) if (rijen.length > hoog - 1) rijen = rijen.filter(([p]) => p !== nr);
  rijen = rijen.slice(0, hoog - 1).map(([, r]) => kort(r));
  if (process.argv[2] === "1x") return void process.stdout.write(rijen.join("\n") + "\n");
  const maat = `${breed}x${hoog}`; let o = ""; if (maat !== vorigeMaat) { vorig = []; vorigeMaat = maat; o = "\x1b[2J"; }
  for (let i = 0; i < Math.max(rijen.length, vorig.length); i++) if (rijen[i] !== vorig[i]) o += `\x1b[${i + 1};1H${rijen[i] ?? ""}\x1b[K`; // enkel regels die veranderd zijn, elk op een vaste plaats
  vorig = rijen; if (o) process.stdout.write("\x1b[?2026h" + o + "\x1b[?2026l");
}
if (process.argv[2] === "1x") toon(); else { process.stdout.write("\x1b[?1049h\x1b[?7l\x1b[?25l"); process.on("exit", () => process.stdout.write("\x1b[?7h\x1b[?25h\x1b[?1049l")); process.on("SIGINT", () => process.exit(0)); // apart scherm zonder schuiven
  if (process.stdin.isTTY) {
    process.stdin.setRawMode(true); process.stdin.resume();
    process.stdin.on("data", (d) => { const s = String(d), p = /\x1b\[(\d+);(\d+)R/.exec(s); if (s.includes("\x03")) process.exit(0);
      if (p && (echt?.[0] !== Number(p[2]) || echt?.[1] !== Number(p[1]))) { echt = [Number(p[2]), Number(p[1])]; vorigeMaat = ""; try { toon(); } catch { /* volgende keer */ } } });
    const vraag = () => process.stdout.write("\x1b[999;999H\x1b[6n"); vraag(); setInterval(vraag, 700);
  }
  writeFileSync(`${hier}\\meekijken.pid`, String(process.pid));
  const veilig = () => { try { if (readFileSync(`${hier}\\meekijken.pid`, "utf8") !== String(process.pid)) process.exit(0); // er is een nieuwer venster, dit sluit vanzelf
     toon(); } catch { /* bestand net in gebruik, volgende keer */ } }; veilig(); setInterval(veilig, 3000); }
