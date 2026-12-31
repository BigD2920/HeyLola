import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Programma, Uitkomst } from '../server/programma.ts';
const map = mkdtempSync(join(tmpdir(), 'lola-stoel2-'));
process.env.LOLA_DATA_DIR = map;
const { db, saveSettings, setKillSwitch, managerGebruik, getManagerSeats } = await import('../server/db.ts');
const { antigravityMetVallback, saveAntigravityInstellingen, getManagerInstellingen, antigravityProgrammaOpties } = await import('../server/managers.ts');
after(() => { db.close(); rmSync(map, { recursive: true, force: true }); });
let vragen: string[] = [];
let gratis = 0;
let uit: Uitkomst;
let duur = 0;
const nep: Programma = {
  id: 'antigravity', beschikbaar: async () => true,
  async vraag(tekst, opties) { vragen.push(tekst); duur = opties.tijdslimietMs; return uit; },
};
const controle = () => antigravityMetVallback(2,'controle','werk','controleer', {
  programma: nep, tijdslimietMs: 456,
  gratisVraag: async () => { gratis++; return { model:'testmodel', familie:'test', tekst:'antwoord' }; },
});
beforeEach(() => {
  db.exec('DELETE FROM manager_verbruik; DELETE FROM manager_cooldown; DELETE FROM settings;');
  setKillSwitch(false);
  vragen = []; gratis = 0; duur = 0;
  uit = { soort:'antwoord', tekst:'goed', duurMs:1 };
});
test('tweede stoel start standaard niet', async () => {
  assert.equal(getManagerInstellingen().antigravity.enabled, false);
  assert.equal((await controle()).model, 'testmodel');
  assert.equal(vragen.length,0);
});
test('geen activering via tekst in plaats van een schakelaar', async () => {
  saveSettings({managerInstelling: JSON.parse('{"enabled":false,"dagMaximum":2,"antigravity":{"enabled":"false"}}')});
  assert.equal(getManagerInstellingen().antigravity.enabled,false);
});
test('niet-interactieve controle geeft opdracht en doel door', async () => {
  saveAntigravityInstellingen({enabled:true, dagMaximum:2});
  const r = await controle();
  assert.equal(r.model,'antigravity');
  assert.equal(r.invaller,false);
  assert.equal(duur,456);
  assert.match(vragen[0],/controleer[\s\S]+werk/);
  assert.equal(getManagerSeats()[1].activeName,'antigravity');
  assert.ok(Array.from<string>(antigravityProgrammaOpties().vasteArgumenten).includes('--print'));
});
test('twee aanvragen delen het laatste slot, Claude blijft ongemoeid', async () => {
  saveAntigravityInstellingen({enabled:true,dagMaximum:1});
  const r = await Promise.all([controle(),controle()]);
  assert.deepEqual(r.map(x=>x.model).sort(),['antigravity','testmodel']);
  assert.equal(managerGebruik('claude'),0);
  assert.equal(vragen.length,1);
});
test('limiet onthouden en gratis antwoord correct benoemen', async () => {
  saveAntigravityInstellingen({enabled:true});
  uit={soort:'limiet',tot:new Date(Date.now()+3600000).toISOString()};
  assert.equal((await controle()).model,'testmodel');
  assert.equal((await controle()).bron,'gratis');
  assert.equal(vragen.length,1);
});
test('te traag geeft invaller, gestopt geeft geen nieuwe aanvraag', async () => {
  saveAntigravityInstellingen({enabled:true});
  uit={soort:'te-traag'};
  assert.equal((await controle()).invaller,true);
  uit={soort:'gestopt'};
  assert.equal((await controle()).ok,false);
  assert.equal(gratis,1);
});
test('noodstop voor de start sluit beide routes af', async () => {
  saveAntigravityInstellingen({enabled:true});
  setKillSwitch(true);
  assert.equal((await controle()).ok,false);
  assert.equal(vragen.length+gratis,0);
});
