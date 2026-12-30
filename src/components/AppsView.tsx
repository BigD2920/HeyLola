import { useState, type FormEvent } from 'react';
import { AppWindow, Play, Plus, RefreshCw } from 'lucide-react';
import type { AppInvoer, AppSoort, AppWeergave } from '../types';

interface AppsViewProps {
  apps: AppWeergave[];
  onStart: (id: string) => Promise<string>;
  onAdd: (invoer: AppInvoer) => Promise<string>;
  onEdit: (id: string, invoer: AppInvoer) => Promise<string>;
  onRefresh?: () => void | Promise<void>;
}

export function AppsView({ apps, onStart, onAdd, onEdit, onRefresh }: AppsViewProps) {
  const [bezigId, setBezigId] = useState<string | null>(null);
  const [melding, setMelding] = useState<string | null>(null);

  const [wijzigId, setWijzigId] = useState<string | null>(null);
  const [naam, setNaam] = useState('');
  const [uitleg, setUitleg] = useState('');
  const [versie, setVersie] = useState('');
  const [soort, setSoort] = useState<AppSoort>('programma');
  const [adres, setAdres] = useState('');
  const [toevoegBezig, setToevoegBezig] = useState(false);

  const leegFormulier = () => {
    setWijzigId(null);
    setNaam('');
    setUitleg('');
    setVersie('');
    setSoort('programma');
    setAdres('');
  };

  const beginWijzigen = (app: AppWeergave) => {
    setWijzigId(app.id);
    setNaam(app.naam);
    setUitleg(app.uitleg);
    setVersie(app.versie);
    setSoort(app.soort);
    setAdres(app.adres);
    setMelding(null);
    if (typeof document !== 'undefined') {
      document.getElementById('app-formulier')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const start = async (id: string) => {
    if (bezigId === id) return;
    setBezigId(id);
    try {
      setMelding(await onStart(id));
    } catch (err) {
      setMelding(err instanceof Error ? err.message : 'Starten mislukt.');
    } finally {
      setBezigId(null);
    }
  };

  const voegToe = async (e: FormEvent) => {
    e.preventDefault();
    if (toevoegBezig) return;
    setToevoegBezig(true);
    const invoer: AppInvoer = {
      naam: naam.trim(),
      uitleg: uitleg.trim(),
      versie: versie.trim(),
      soort,
      adres: adres.trim(),
    };
    try {
      const bericht = wijzigId ? await onEdit(wijzigId, invoer) : await onAdd(invoer);
      setMelding(bericht);
      if (!wijzigId) leegFormulier();
    } catch (err) {
      setMelding(err instanceof Error ? err.message : wijzigId ? 'Wijzigen mislukt.' : 'Toevoegen mislukt.');
    } finally {
      setToevoegBezig(false);
    }
  };

  return (
    <section aria-labelledby="apps-titel" className="mx-auto w-full max-w-4xl px-4 py-5 sm:px-6">
      <header className="space-y-2">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 id="apps-titel" className="font-display text-2xl font-bold">
              Apps
            </h1>
            <p className="text-sm" style={{ color: 'var(--lola-text-muted)' }}>
              Al je programma's en pagina's op één plek. Je opent ze met één klik. StudyBuddy staat
              bovenaan.
            </p>
          </div>
          {onRefresh && (
            <button
              type="button"
              onClick={() => void onRefresh()}
              className="inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-semibold cursor-pointer"
              style={{ borderColor: 'var(--lola-border)', color: 'var(--lola-text)' }}
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              Vernieuwen
            </button>
          )}
        </div>
      </header>

      <p className="mt-2 text-sm font-medium" aria-live="polite" style={{ color: 'var(--lola-text-muted)' }}>
        {apps.length} {apps.length === 1 ? 'app' : 'apps'}
        {apps.some((a) => a.loopt)
          ? ` · ${apps.filter((a) => a.loopt).length} loopt al`
          : ''}
      </p>

      {melding && (
        <p
          role="status"
          className="mt-2 rounded-xl border p-3 text-sm break-words"
          style={{ borderColor: 'var(--lola-border)', backgroundColor: 'var(--lola-surface)' }}
        >
          {melding}
        </p>
      )}

      <section aria-labelledby="apps-lijst-titel" className="mt-4 space-y-2">
        <h2 id="apps-lijst-titel" className="font-display text-lg font-semibold">
          Jouw apps
        </h2>
        {apps.length === 0 ? (
          <p
            className="rounded-xl border p-4 text-sm"
            style={{ borderColor: 'var(--lola-border)', color: 'var(--lola-text-muted)' }}
          >
            Er is nog geen app toegevoegd. Voeg hieronder je eerste app toe.
          </p>
        ) : (
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {apps.map((app) => (
              <li key={app.id} className="min-w-0">
                <article
                  aria-label={`App: ${app.naam}${app.loopt ? ' (loopt al)' : ''}`}
                  className="flex h-full flex-col gap-2 rounded-xl border p-3 sm:p-4"
                  style={{ borderColor: 'var(--lola-border)', backgroundColor: 'var(--lola-surface)' }}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <h3 className="font-medium break-words min-w-0">
                      <AppWindow className="mr-1.5 inline w-4 h-4" aria-hidden="true" />
                      {app.naam}
                    </h3>
                    <span
                      className="rounded-full border px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap"
                      style={{ borderColor: 'var(--lola-border)', color: 'var(--lola-text-muted)' }}
                    >
                      {app.soort === 'pagina' ? 'Pagina' : 'Programma'}
                    </span>
                  </div>

                  {app.uitleg && (
                    <p className="text-sm break-words" style={{ color: 'var(--lola-text-muted)' }}>
                      {app.uitleg}
                    </p>
                  )}

                  <p className="text-xs" style={{ color: 'var(--lola-text-muted)' }}>
                    {app.versie ? `Versie ${app.versie}` : 'Geen versie opgegeven'}
                  </p>

                  <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => void start(app.id)}
                      disabled={bezigId === app.id}
                      aria-label={`Openen: ${app.naam}`}
                      className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold cursor-pointer disabled:opacity-50 min-h-[36px]"
                      style={{
                        backgroundColor: 'var(--lola-accent)',
                        color: 'var(--lola-accent-contrast)',
                      }}
                    >
                      <Play className="w-3.5 h-3.5" aria-hidden="true" />
                      Openen
                    </button>
                    <button
                      type="button"
                      onClick={() => beginWijzigen(app)}
                      aria-label={`Wijzigen: ${app.naam}`}
                      className="inline-flex items-center rounded-lg border px-3 py-1.5 text-sm font-semibold cursor-pointer min-h-[36px]"
                      style={{ borderColor: 'var(--lola-border)', color: 'var(--lola-text)' }}
                    >
                      Wijzigen
                    </button>
                    {app.loopt && (
                      <span
                        className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold"
                        style={{ borderColor: '#22C55E', color: '#22C55E' }}
                      >
                        <span
                          className="inline-block w-2 h-2 rounded-full"
                          style={{ backgroundColor: '#22C55E' }}
                          aria-hidden="true"
                        />
                        Loopt al
                      </span>
                    )}
                  </div>
                </article>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="apps-toevoegen-titel" className="mt-6 space-y-2">
        <h2 id="apps-toevoegen-titel" className="font-display text-lg font-semibold">
          {wijzigId ? 'App wijzigen' : 'App toevoegen'}
        </h2>
        <form
          id="app-formulier"
          onSubmit={voegToe}
          className="space-y-3 rounded-xl border p-3 sm:p-4"
          style={{ borderColor: 'var(--lola-border)', backgroundColor: 'var(--lola-surface)' }}
        >
          <p className="text-sm" style={{ color: 'var(--lola-text-muted)' }}>
            Toevoegen of wijzigen vraagt altijd eerst jouw klik op Goed.
          </p>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-sm">
              <span>Naam</span>
              <input
                type="text"
                value={naam}
                onChange={(e) => setNaam(e.target.value)}
                required
                maxLength={80}
                className="rounded-lg border px-3 py-1.5 text-sm"
                style={{
                  backgroundColor: 'var(--lola-bg)',
                  borderColor: 'var(--lola-border)',
                  color: 'var(--lola-text)',
                }}
              />
            </label>

            <label className="flex flex-col gap-1 text-sm">
              <span>Versie</span>
              <input
                type="text"
                value={versie}
                onChange={(e) => setVersie(e.target.value)}
                maxLength={40}
                placeholder="bijv. 1.0"
                className="rounded-lg border px-3 py-1.5 text-sm"
                style={{
                  backgroundColor: 'var(--lola-bg)',
                  borderColor: 'var(--lola-border)',
                  color: 'var(--lola-text)',
                }}
              />
            </label>

            <label className="flex flex-col gap-1 text-sm sm:col-span-2">
              <span>Korte uitleg</span>
              <input
                type="text"
                value={uitleg}
                onChange={(e) => setUitleg(e.target.value)}
                maxLength={300}
                className="rounded-lg border px-3 py-1.5 text-sm"
                style={{
                  backgroundColor: 'var(--lola-bg)',
                  borderColor: 'var(--lola-border)',
                  color: 'var(--lola-text)',
                }}
              />
            </label>

            <label className="flex flex-col gap-1 text-sm">
              <span>Soort</span>
              <select
                value={soort}
                onChange={(e) => setSoort(e.target.value === 'pagina' ? 'pagina' : 'programma')}
                className="rounded-lg border px-3 py-1.5 text-sm"
                style={{
                  backgroundColor: 'var(--lola-bg)',
                  borderColor: 'var(--lola-border)',
                  color: 'var(--lola-text)',
                }}
              >
                <option value="programma">Programma</option>
                <option value="pagina">Pagina</option>
              </select>
            </label>

            <label className="flex flex-col gap-1 text-sm">
              <span>{soort === 'pagina' ? 'Adres (https:// of http://localhost)' : 'Pad (.exe, .cmd, .lnk of .html)'}</span>
              <input
                type="text"
                value={adres}
                onChange={(e) => setAdres(e.target.value)}
                required
                maxLength={1000}
                className="rounded-lg border px-3 py-1.5 text-sm"
                style={{
                  backgroundColor: 'var(--lola-bg)',
                  borderColor: 'var(--lola-border)',
                  color: 'var(--lola-text)',
                }}
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="submit"
              disabled={toevoegBezig}
              className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm font-semibold cursor-pointer disabled:opacity-50 min-h-[36px]"
              style={{ borderColor: 'var(--lola-border)', color: 'var(--lola-text)' }}
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              {wijzigId ? 'Vraag wijziging' : 'Vraag toevoegen'}
            </button>
            {wijzigId && (
              <button
                type="button"
                onClick={leegFormulier}
                className="rounded-lg border px-3 py-1.5 text-sm font-semibold cursor-pointer min-h-[36px]"
                style={{ borderColor: 'var(--lola-border)', color: 'var(--lola-text-muted)' }}
              >
                Annuleren
              </button>
            )}
          </div>
        </form>
      </section>
    </section>
  );
}
