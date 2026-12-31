import React, { useCallback, useEffect, useState } from 'react';

interface Skill {
  id: string;
  naam: string;
  beschrijving: string;
  rechten: string[];
  vraagtJa: boolean;
  aan: boolean;
}

/** Skills uit data/skills/<naam>/SKILL.md, met een echte aan/uit-schakelaar. */
export const SkillsView: React.FC = () => {
  const [skills, setSkills] = useState<Skill[]>([]);
  const [geladen, setGeladen] = useState(false);
  const [fout, setFout] = useState<string | null>(null);
  const [bezigId, setBezigId] = useState<string | null>(null);

  const laad = useCallback(async () => {
    try {
      const r = await fetch('/api/skills');
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Kon de skills niet laden.');
      setSkills(d.skills ?? []);
      setFout(null);
    } catch (e) {
      setFout(e instanceof Error ? e.message : 'Kon de skills niet laden.');
    } finally {
      setGeladen(true);
    }
  }, []);

  useEffect(() => {
    laad();
  }, [laad]);

  const zetAan = async (skill: Skill, aan: boolean) => {
    setFout(null);
    setBezigId(skill.id);
    try {
      const r = await fetch(`/api/skills/${encodeURIComponent(skill.id)}/aan`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ aan }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Kon de skill niet aanpassen.');
      setSkills((lijst) => lijst.map((s) => (s.id === skill.id ? d.skill : s)));
    } catch (e) {
      setFout(e instanceof Error ? e.message : 'Kon de skill niet aanpassen.');
    } finally {
      setBezigId(null);
    }
  };

  return (
    <div
      className="rounded-2xl border divide-y"
      style={{ backgroundColor: 'var(--lola-surface)', borderColor: 'var(--lola-border)' }}
    >
      <div className="p-4 text-sm space-y-1" style={{ color: 'var(--lola-text-muted)' }}>
        <p>
          Skills staan in <code>data/skills/&lt;naam&gt;/SKILL.md</code>. Hier zet je ze aan of uit.
        </p>
        <p>
          Aangezette skills worden meegenomen in het gesprek met Lola. Skills met mail of betalen vragen altijd eerst een ja.
        </p>
      </div>
      {fout && (
        <p className="p-4 text-sm" style={{ color: 'var(--lola-danger, #f87171)' }}>
          {fout}
        </p>
      )}
      {geladen && skills.length === 0 && !fout && (
        <p className="p-4 text-sm" style={{ color: 'var(--lola-text-muted)' }}>
          Nog geen skills gevonden in <code>data/skills</code>.
        </p>
      )}
      {skills.map((skill) => (
        <label
          key={skill.id}
          className="p-4 flex items-center justify-between gap-4 cursor-pointer"
          style={{ borderColor: 'var(--lola-border)' }}
        >
          <div className="min-w-0">
            <div className="font-semibold text-sm">{skill.naam}</div>
            {skill.beschrijving && (
              <div className="text-xs mt-0.5" style={{ color: 'var(--lola-text-muted)' }}>
                {skill.beschrijving}
              </div>
            )}
            <div className="text-xs mt-1" style={{ color: 'var(--lola-text-muted)' }}>
              Rechten: {skill.rechten.length ? skill.rechten.join(', ') : 'geen'}
              {skill.vraagtJa && ' · vraagt altijd eerst een ja'}
            </div>
          </div>
          <input
            type="checkbox"
            checked={skill.aan}
            disabled={bezigId === skill.id}
            onChange={(e) => zetAan(skill, e.target.checked)}
            aria-label={`${skill.naam} ${skill.aan ? 'uitzetten' : 'aanzetten'}`}
            className="w-4 h-4 accent-[var(--lola-accent)] shrink-0"
          />
        </label>
      ))}
    </div>
  );
};
