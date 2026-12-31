import React, { useCallback, useEffect, useState } from 'react';
import { Smartphone, Plus, Trash2 } from 'lucide-react';

interface GsmSleutel {
  id: number;
  naam: string;
  gemaakt: string;
  laatst_gezien: string | null;
}

/** Gsm koppelen: toont de code van de pc en de lijst met gekoppelde gsm's. */
export const GsmView: React.FC = () => {
  const [sleutels, setSleutels] = useState<GsmSleutel[]>([]);
  const [adres, setAdres] = useState<string | null>(null);
  const [code, setCode] = useState<string | null>(null);
  const [seconden, setSeconden] = useState(0);
  const [fout, setFout] = useState<string | null>(null);

  const laad = useCallback(async () => {
    try {
      const r = await fetch('/api/gsm');
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Kon de gsm-lijst niet laden.');
      setSleutels(d.sleutels ?? []);
      setAdres(d.adres ?? null);
    } catch (e) {
      setFout(e instanceof Error ? e.message : 'Kon de gsm-lijst niet laden.');
    }
  }, []);

  useEffect(() => {
    laad();
    // Ververs de lijst stil, zodat een gsm die net koppelt meteen verschijnt.
    const t = setInterval(() => {
      fetch('/api/gsm')
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (d) {
            setSleutels(d.sleutels ?? []);
            setAdres(d.adres ?? null);
          }
        })
        .catch(() => {});
    }, 5000);
    return () => clearInterval(t);
  }, [laad]);

  useEffect(() => {
    if (!code) return;
    const t = setInterval(() => setSeconden((s) => (s > 1 ? s - 1 : 0)), 1000);
    return () => clearInterval(t);
  }, [code]);

  useEffect(() => {
    if (code && seconden === 0) setCode(null);
  }, [code, seconden]);

  const maakCode = async () => {
    setFout(null);
    try {
      const r = await fetch('/api/gsm/code', { method: 'POST' });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Kon geen code maken.');
      setCode(d.code);
      setSeconden(d.seconden ?? 300);
      setAdres(d.adres ?? null);
    } catch (e) {
      setFout(e instanceof Error ? e.message : 'Kon geen code maken.');
    }
  };

  const trekIn = async (id: number) => {
    setFout(null);
    try {
      const r = await fetch(`/api/gsm/sleutel/${id}`, { method: 'DELETE' });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Intrekken lukte niet.');
      setSleutels(d.sleutels ?? []);
    } catch (e) {
      setFout(e instanceof Error ? e.message : 'Intrekken lukte niet.');
    }
  };

  return (
    <div className="pt-4 border-t space-y-3" style={{ borderColor: 'var(--lola-border)' }}>
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <div className="font-semibold text-sm flex items-center gap-2">
            <Smartphone className="w-4 h-4" /> Gsm
          </div>
          <div className="text-xs" style={{ color: 'var(--lola-text-muted)' }}>
            Koppel je gsm op je eigen wifi met een eenmalige code. Zonder koppeling antwoordt Lola op de gsm niets.
          </div>
        </div>
        <button
          type="button"
          onClick={maakCode}
          disabled={!adres}
          className="inline-flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-50"
          style={{ backgroundColor: 'var(--lola-accent)', color: '#08221f' }}
        >
          <Plus className="w-4 h-4" /> Koppel gsm
        </button>
      </div>

      {!adres && (
        <p className="text-xs" style={{ color: 'var(--lola-text-muted)' }}>
          Lola luistert nu alleen op deze pc. Zet <code>HOST=0.0.0.0</code> in <code>.env</code> en start opnieuw om de gsm te kunnen koppelen.
        </p>
      )}

      {code && (
        <div className="rounded-xl p-3 border text-sm" style={{ backgroundColor: 'var(--lola-bg)', borderColor: 'var(--lola-border)' }}>
          <div>
            Code: <span className="font-mono text-lg font-bold tracking-widest">{code}</span>
            <span className="text-xs ml-2" style={{ color: 'var(--lola-text-muted)' }}>
              nog {seconden} seconden geldig
            </span>
          </div>
          <div className="text-xs mt-1" style={{ color: 'var(--lola-text-muted)' }}>
            Open op de gsm <code>{adres}/gsm</code> en vul de code in. Je browser toont eerst een waarschuwing over het eigen certificaat van Lola; ga verder om te koppelen.
          </div>
        </div>
      )}

      {fout && <p className="text-xs text-red-400">{fout}</p>}

      {sleutels.length === 0 ? (
        <p className="text-xs" style={{ color: 'var(--lola-text-muted)' }}>
          Nog geen gsm gekoppeld.
        </p>
      ) : (
        <ul className="space-y-1.5">
          {sleutels.map((s) => (
            <li key={s.id} className="flex items-center justify-between gap-3 text-xs">
              <span>
                {s.naam}
                <span style={{ color: 'var(--lola-text-muted)' }}>
                  {' '}· gekoppeld {s.gemaakt.slice(0, 10)} · laatst gezien {s.laatst_gezien?.slice(0, 16).replace('T', ' ') ?? 'nog niet'}
                </span>
              </span>
              <button
                type="button"
                onClick={() => trekIn(s.id)}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border cursor-pointer"
                style={{ borderColor: 'var(--lola-border)' }}
              >
                <Trash2 className="w-3.5 h-3.5" /> Intrekken
              </button>
            </li>
          ))}
        </ul>
      )}

      <p className="text-xs" style={{ color: 'var(--lola-text-muted)' }}>
        De gsm gebruikt https met een eigen certificaat van Lola. Daardoor werkt ook de microfoon in de browser van de gsm. Zonder koppeling blijft alles dicht.
      </p>
    </div>
  );
};
