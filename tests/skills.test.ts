import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { leesSkillMd, leesSkills, lijstSkills, normaliseerSkillId, SKILL_MAX_BYTES, zetSkillAan } from '../server/skills.ts';

function maakMap(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'lola-skills-'));
}

function schrijfSkill(map: string, naam: string, inhoud: string) {
  fs.mkdirSync(path.join(map, naam), { recursive: true });
  fs.writeFileSync(path.join(map, naam, 'SKILL.md'), inhoud, 'utf8');
}

const GOED = [
  '---',
  'name: Kort samenvatten',
  'description: Vat lange teksten samen.',
  'rechten: bestanden',
  '---',
  '',
  'Stap 1: lees de tekst.',
  '',
].join('\n');

test('SKILL.md met kop wordt gelezen', () => {
  const u = leesSkillMd(GOED);
  assert.ok('skill' in u);
  assert.equal(u.skill.naam, 'Kort samenvatten');
  assert.equal(u.skill.beschrijving, 'Vat lange teksten samen.');
  assert.deepEqual(u.skill.rechten, ['bestanden']);
  assert.equal(u.skill.vraagtJa, false);
});

test('mail of betalen vraagt altijd een ja', () => {
  const u = leesSkillMd('---\nname: Mail\nrechten: mail, bestanden\n---\n');
  assert.ok('skill' in u);
  assert.equal(u.skill.vraagtJa, true);
});

test('ongeldige inhoud geeft een fout, geen skill', () => {
  assert.ok('fout' in leesSkillMd('geen kop'));
  assert.ok('fout' in leesSkillMd('---\nname: X\n'));
  assert.ok('fout' in leesSkillMd('---\ndescription: Zonder naam\n---\n'));
  assert.ok('fout' in leesSkillMd('---\nname: X\nrechten: alles\n---\n'));
});

test('mapnaam wordt streng gecontroleerd', () => {
  assert.equal(normaliseerSkillId('Kort-Samenvatten'), 'kort-samenvatten');
  assert.equal(normaliseerSkillId('../boos'), null);
  assert.equal(normaliseerSkillId('a/b'), null);
  assert.equal(normaliseerSkillId(''), null);
  assert.equal(normaliseerSkillId('x'.repeat(65)), null);
});

test('lezen slaat foute mappen over met reden', () => {
  const map = maakMap();
  try {
    schrijfSkill(map, 'goed', GOED);
    fs.mkdirSync(path.join(map, 'leeg'));
    schrijfSkill(map, 'groot', '---\nname: Groot\n---\n' + 'x'.repeat(SKILL_MAX_BYTES + 1));
    fs.mkdirSync(path.join(map, '!.slecht'));
    const { skills, overgeslagen } = leesSkills(map);
    assert.deepEqual(skills.map((s) => s.id), ['goed']);
    const ids = overgeslagen.map((o) => o.id).sort();
    assert.ok(ids.includes('leeg'));
    assert.ok(ids.includes('groot'));
  } finally {
    fs.rmSync(map, { recursive: true, force: true });
  }
});

test('ontbrekende map geeft een lege lijst', () => {
  const { skills, overgeslagen } = leesSkills(path.join(os.tmpdir(), 'lola-bestaat-zeker-niet-' + Date.now()));
  assert.deepEqual(skills, []);
  assert.deepEqual(overgeslagen, []);
});

test('aan- en uitzetten wordt onthouden in de database', () => {
  const map = maakMap();
  const db = new DatabaseSync(':memory:');
  try {
    schrijfSkill(map, 'samenvatten', GOED);
    const opties = { map, db, log: null };
    assert.equal(lijstSkills(opties)[0].aan, false);

    const aan = zetSkillAan('samenvatten', true, opties);
    assert.ok(aan.ok);
    assert.equal(aan.skill.aan, true);
    assert.equal(lijstSkills(opties)[0].aan, true);

    zetSkillAan('samenvatten', false, opties);
    assert.equal(lijstSkills(opties)[0].aan, false);
  } finally {
    db.close();
    fs.rmSync(map, { recursive: true, force: true });
  }
});

test('onbekende of ongeldige skillnaam geeft een fout', () => {
  const map = maakMap();
  const db = new DatabaseSync(':memory:');
  try {
    const opties = { map, db, log: null };
    const onbekend = zetSkillAan('bestaat-niet', true, opties);
    assert.equal(onbekend.ok, false);
    if (!onbekend.ok) assert.equal(onbekend.reden, 'onbekend');
    const ongeldig = zetSkillAan('../boos', true, opties);
    assert.equal(ongeldig.ok, false);
    if (!ongeldig.ok) assert.equal(ongeldig.reden, 'ongeldig');
  } finally {
    db.close();
    fs.rmSync(map, { recursive: true, force: true });
  }
});

test('actieveSkillInstructies bundelt alleen aangezette skills met veiligheidsregel en lengtegrens', async () => {
  const { actieveSkillInstructies, SKILL_INSTRUCTIE_MAX_TEKENS } = await import('../server/skills.ts');
  const map = maakMap();
  const db = new DatabaseSync(':memory:');
  try {
    schrijfSkill(map, 'samenvatten', GOED);
    schrijfSkill(map, 'mailen', '---\nname: Mail opstellen\nrechten: mail\n---\nSchrijf beleefd en kort.');
    const opties = { map, db, log: null };

    // Niets aan -> leeg
    assert.deepEqual(actieveSkillInstructies(opties), { tekst: '', namen: [], vraagtJa: false });

    // Alleen samenvatten aan -> body zit erin, geen vraagtJa
    zetSkillAan('samenvatten', true, opties);
    const een = actieveSkillInstructies(opties);
    assert.deepEqual(een.namen, ['Kort samenvatten']);
    assert.equal(een.vraagtJa, false);
    assert.ok(een.tekst.includes('Stap 1: lees de tekst.'));
    assert.equal(een.tekst.includes('Mail opstellen'), false);

    // Mail-skill ook aan -> vraagtJa wordt true en veiligheidsregel verschijnt
    zetSkillAan('mailen', true, opties);
    const twee = actieveSkillInstructies(opties);
    assert.equal(twee.vraagtJa, true);
    assert.ok(twee.tekst.includes('Veiligheidsregel: voor mail of betalen'));
    assert.ok(twee.tekst.length <= SKILL_INSTRUCTIE_MAX_TEKENS + 300);
  } finally {
    db.close();
    fs.rmSync(map, { recursive: true, force: true });
  }
});
