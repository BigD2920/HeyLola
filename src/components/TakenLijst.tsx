import React from 'react';
import { RefreshCw } from 'lucide-react';
import type { MeekijkOverzicht, MeekijkTaakRij } from '../types';
import { duurTekst } from '../meekijken';

interface TakenLijstProps {
  overzicht: MeekijkOverzicht;
  onRefresh?: () => void;
}

function totTekst(tot: string | null): string {
  if (!tot) return '';
  const datum = new Date(tot);
  if (Number.isNaN(datum.getTime())) return '';
  return datum.toLocaleTimeString('nl-BE', { hour: '2-digit', minute: '2-digit' });
}

const TaakRij: React.FC<{ taak: MeekijkTaakRij }> = ({ taak }) => (
  <li
    className="rounded-xl border p-3 space-y-1"
    style={{ backgroundColor: 'var(--lola-bg)', borderColor: 'var(--lola-border)' }}
  >
    <p className="text-sm font-medium break-words" style={{ color: 'var(--lola-text)' }}>
      {taak.opdracht}
    </p>
    <p className="text-xs break-words" style={{ color: 'var(--lola-text-muted)' }}>
      <span>Stand: {taak.standLabel}</span>
      <span> · Uitvoerder: {taak.uitvoerder ?? 'nog niemand'}</span>
      <span> · Sinds: {duurTekst(taak.sindsMs)}</span>
      {taak.nakijker ? <span> · Nakijker: {taak.nakijker}</span> : null}
    </p>
  </li>
);

/** Stap 7: Meekijken. Een gewone lijst uit de tabel `taken` en de limieten. */
export const TakenLijst: React.FC<TakenLijstProps> = ({ overzicht, onRefresh }) => (
  <section aria-labelledby="meekijken-kop" className="p-4 sm:p-6 max-w-3xl mx-auto space-y-5">
    <div className="flex items-center justify-between gap-3 flex-wrap">
      <h2 id="meekijken-kop" className="text-base font-semibold" style={{ color: 'var(--lola-text)' }}>
        Meekijken
      </h2>
      {onRefresh && (
        <button
          type="button"
          onClick={onRefresh}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer"
          style={{
            backgroundColor: 'var(--lola-surface)',
            borderColor: 'var(--lola-border)',
            color: 'var(--lola-text)',
          }}
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Vernieuwen</span>
        </button>
      )}
    </div>
    <p className="text-xs" style={{ color: 'var(--lola-text-muted)' }}>
      Alleen uit de echte taken en de limieten. Er is niets verzonnen.
    </p>

    <div className="space-y-2">
      <h3 className="text-sm font-semibold" style={{ color: 'var(--lola-text)' }}>
        Wacht op jou
      </h3>
      {overzicht.wachtOpJou.length === 0 ? (
        <p className="text-xs" style={{ color: 'var(--lola-text-muted)' }}>
          Er wacht niets op jou.
        </p>
      ) : (
        <ul className="space-y-2" aria-label="Taken die op jou wachten">
          {overzicht.wachtOpJou.map((taak) => (
            <TaakRij key={taak.id} taak={taak} />
          ))}
        </ul>
      )}
    </div>

    <div className="space-y-2">
      <h3 className="text-sm font-semibold" style={{ color: 'var(--lola-text)' }}>
        Taken
      </h3>
      {overzicht.taken.length === 0 ? (
        <p className="text-xs" style={{ color: 'var(--lola-text-muted)' }}>
          Nog geen taken. Zodra er werk klaargezet of uitgevoerd wordt, staat het hier.
        </p>
      ) : (
        <ul className="space-y-2" aria-label="Alle taken">
          {overzicht.taken.map((taak) => (
            <TaakRij key={taak.id} taak={taak} />
          ))}
        </ul>
      )}
    </div>

    <div className="space-y-2">
      <h3 className="text-sm font-semibold" style={{ color: 'var(--lola-text)' }}>
        Zonder verbruik
      </h3>
      {overzicht.zonderVerbruik.length === 0 ? (
        <p className="text-xs" style={{ color: 'var(--lola-text-muted)' }}>
          Iedereen heeft nog verbruik.
        </p>
      ) : (
        <ul className="space-y-1" aria-label="AI's zonder verbruik">
          {overzicht.zonderVerbruik.map((z) => (
            <li key={`${z.naam}-${z.reden}-${z.tot ?? ''}`} className="text-xs break-words" style={{ color: 'var(--lola-text)' }}>
              {z.naam} — {z.reden === 'limiet' ? 'daglimiet bereikt' : `pauze${z.tot ? ` tot ${totTekst(z.tot)}` : ''}`}
            </li>
          ))}
        </ul>
      )}
    </div>
  </section>
);
