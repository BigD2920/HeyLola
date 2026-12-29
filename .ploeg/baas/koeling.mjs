// Houdt de videokaart koel. Werkt op elke pc met een NVIDIA-kaart. Grenzen aanpassen: koeling.json, wordt elke meting opnieuw gelezen.
// rust/verder: tussen twee opdrachten rusten vanaf "rust" tot onder "verder". stop/hervat: midden in een opdracht stoppen vanaf "stop", pas verder vanaf "hervat".
// Is de temperatuur 20 seconden niet te lezen, dan ligt alles stil. Zonder meting wordt er nooit gerekend.
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
const STANDAARD = { rust: 70, verder: 62, stop: 79, hervat: 62, meter: "nvidia-smi" }, OUD_MS = 20_000;
let temp = 0, gemeten = 0, heet = false, hoogste = 0;
export const grenzen = () => { try { return { ...STANDAARD, ...JSON.parse(readFileSync(`${import.meta.dirname}\\koeling.json`, "utf8")) }; } catch { return STANDAARD; } };
export const beslis = (g, t, wasHeet) => t >= g.stop || (wasHeet && t > g.hervat);
export function meetKoeling() {
  const g = grenzen();
  execFile(g.meter, ["--query-gpu=temperature.gpu", "--format=csv,noheader"], { windowsHide: true, timeout: 8000 }, (e, uit) => {
    const t = Math.max(...String(uit).trim().split(/\s+/).map(Number)); // meer kaarten: de warmste telt
    if (!e && t > 0) { temp = t; gemeten = Date.now(); hoogste = Math.max(hoogste, t); }
  });
  const leesbaar = Date.now() - gemeten < OUD_MS;
  if (leesbaar) heet = beslis(g, temp, heet);
  return { rust: g.rust, stop: g.stop, temp: leesbaar ? temp : 0, hoogste, pauze: !leesbaar ? "temperatuur niet leesbaar" : heet ? `koelt af (${temp} graden)` : "" };
}
export const moetRusten = () => temp >= grenzen().rust;
export const magVerder = () => Date.now() - gemeten < OUD_MS && temp <= grenzen().verder;
