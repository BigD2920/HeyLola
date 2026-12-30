// laatste teksten en stopreden per nakijkbeurt: node eind.mjs <log> ...
import { readFileSync } from "node:fs";
for (const n of process.argv.slice(2)) { const L = readFileSync(`${import.meta.dirname}\\logs\\${n}.log`, "utf8").split("\n"); const t = [], tools = {}; let fout = "", tok = 0;
  for (const r of L) { try { const j = JSON.parse(r), p = j.part ?? {}; if (p.type === "text") t.push(p.text); if (p.type === "tool") { const k = `${p.tool}:${p.state?.status}`; tools[k] = (tools[k] ?? 0) + 1; } if (j.type === "error" || j.error) fout = JSON.stringify(j.error ?? j).slice(0, 300); if (p.tokens) tok += p.tokens.total ?? 0; } catch { if (r.trim()) fout = r.slice(0, 250); } }
  console.log(`== ${n} stappen ${JSON.stringify(tools)} tokens ${tok}\nfout: ${fout}\ntekst: ${t.join(" | ").slice(-1800)}`); }
