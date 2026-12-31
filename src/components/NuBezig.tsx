import React from 'react';
import type { ApprovalRecord, Taak } from '../types';

interface NuBezigProps {
  verwerkt: boolean;
  goedkeuringen: ApprovalRecord[];
  taken: Taak[];
  /** Past binnen de smalle Lola-strook: kleiner vak met hoogstens één regel. */
  compact?: boolean;
}

const BEZIG = '#4F9CF9';
const WACHT = '#FB923C';

/** Toont alleen wat er nu echt loopt: de huidige vraag, open goedkeuringen en lopende taken. */
export const NuBezig: React.FC<NuBezigProps> = ({ verwerkt, goedkeuringen, taken, compact = false }) => {
  const regels = [
    ...(verwerkt ? [{ id: 'vraag', kleur: BEZIG, tekst: 'Lola verwerkt je vraag' }] : []),
    ...taken
      .filter((t) => t.stand === 'bezig' || t.stand === 'nakijken')
      .map((t) => ({
        id: `taak-${t.id}`,
        kleur: BEZIG,
        tekst: `${t.stand === 'nakijken' ? 'Nakijken' : 'Bezig'}: ${t.opdracht}`,
      })),
    ...goedkeuringen.map((g) => ({ id: `ok-${g.id}`, kleur: WACHT, tekst: `Wacht op jouw klik: ${g.title}` })),
    ...taken
      .filter((t) => t.stand === 'wacht-op-ja')
      .map((t) => ({ id: `ja-${t.id}`, kleur: WACHT, tekst: `Wacht op jouw ja: ${t.opdracht}` })),
  ];

  return (
    <aside
      aria-label="Nu bezig"
      // Op een smal scherm alleen zichtbaar als er iets loopt.
      className={`${regels.length ? 'block' : 'hidden xl:block'} shrink-0 mx-4 mt-3 xl:mx-0 xl:absolute xl:right-6 xl:w-64 rounded-2xl border p-3 shadow-lg z-10 ${compact ? 'xl:top-2 xl:py-2' : 'xl:top-6 xl:p-5'}`}
      style={{ backgroundColor: 'var(--lola-surface-alt)', borderColor: 'var(--lola-border)' }}
    >
      <h2 className={`font-semibold text-sm ${compact ? 'mb-1' : 'xl:text-base mb-2 xl:mb-4'}`}>
        Nu bezig{compact && regels.length > 1 ? ` (${regels.length})` : ''}
      </h2>
      {regels.length === 0 ? (
        <p className="text-sm" style={{ color: 'var(--lola-text-muted)' }}>
          Niets bezig op dit moment.
        </p>
      ) : (
        <ul className="space-y-1.5 xl:space-y-3">
          {regels.slice(0, compact ? 1 : 4).map((r) => (
            <li key={r.id} className="flex items-center gap-3 text-sm" title={r.tekst}>
              <span aria-hidden="true" className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: r.kleur }} />
              <span className="truncate">{r.tekst}</span>
            </li>
          ))}
          {!compact && regels.length > 4 && (
            <li className="text-xs" style={{ color: 'var(--lola-text-muted)' }}>
              En nog {regels.length - 4}
            </li>
          )}
        </ul>
      )}
    </aside>
  );
};
