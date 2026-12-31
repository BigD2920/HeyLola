import React from 'react';
import type { MascotState } from '../types';

interface KeeshondMascotProps {
  state: MascotState;
  size?: number | string;
  onClick?: () => void;
  className?: string;
}

const STATE_LABELS: Record<MascotState, string> = {
  idle: 'Lola staat klaar',
  listening: 'Lola luistert…',
  thinking: 'Lola denkt na…',
  speaking: 'Lola spreekt…',
  waiting: 'Wacht op jouw klik',
  sleeping: 'Waakstand',
  noodstop: 'NOODSTOP ACTIEF',
};

// Houding per toestand. cx/cy = midden van de kop in het plaatje; zonder kop-uitsnede past de hele hond.
const HOUDING: Record<MascotState, { plaatje: string; kop?: { cx: number; cy: number } }> = {
  idle: { plaatje: 'rust', kop: { cx: 0.635, cy: 0.31 } },
  listening: { plaatje: 'luistert', kop: { cx: 0.4, cy: 0.31 } },
  thinking: { plaatje: 'denkt', kop: { cx: 0.4, cy: 0.31 } },
  speaking: { plaatje: 'blij', kop: { cx: 0.53, cy: 0.31 } },
  waiting: { plaatje: 'luistert', kop: { cx: 0.4, cy: 0.31 } },
  sleeping: { plaatje: 'slaapt' },
  noodstop: { plaatje: 'noodstop' },
};

// Deel van het plaatje dat bij de kop-uitsnede de cirkel vult.
const UITSNEDE = 0.66;

export const KeeshondMascot: React.FC<KeeshondMascotProps> = ({
  state,
  size = 56,
  onClick,
  className = '',
}) => {
  const { plaatje, kop } = HOUDING[state];
  const stijl: React.CSSProperties = kop
    ? {
        width: `${100 / UITSNEDE}%`,
        height: `${100 / UITSNEDE}%`,
        left: `${(0.5 - kop.cx / UITSNEDE) * 100}%`,
        top: `${(0.5 - kop.cy / UITSNEDE) * 100}%`,
      }
    : { width: '86%', height: '86%', left: '7%', top: '7%' };

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`Keeshond mascotte — ${STATE_LABELS[state]}`}
      title={`${STATE_LABELS[state]} (klik voor status)`}
      className={`lola-cirkel relative block shrink-0 rounded-full overflow-hidden transition-transform duration-200 ${
        onClick ? 'cursor-pointer hover:scale-[1.02]' : 'cursor-default'
      } ${state === 'listening' ? 'lola-cirkel-luistert' : ''} ${state === 'waiting' ? 'lola-cirkel-wacht' : ''} ${className}`}
      style={{ width: size, height: size }}
    >
      <img
        src={`/lola/${plaatje}.webp`}
        alt=""
        draggable={false}
        className={`absolute max-w-none select-none ${state === 'idle' ? 'animate-lola-breathe' : ''}`}
        style={stijl}
      />
    </button>
  );
};

// Golfvorm van teal naar violet; beweegt alleen als Lola luistert of spreekt.
const GOLF =
  'M0 40 H60 C90 40 100 30 125 30 S160 50 185 50 S215 32 235 32 S265 62 295 62 S335 8 365 8 S405 58 430 58 S465 24 490 24 S525 52 550 52 S585 34 610 34 S640 40 660 40 H720';
const GOLF_SPIEGEL =
  'M0 40 H60 C90 40 100 50 125 50 S160 30 185 30 S215 48 235 48 S265 18 295 18 S335 72 365 72 S405 22 430 22 S465 56 490 56 S525 28 550 28 S585 46 610 46 S640 40 660 40 H720';

export const VoiceWaveBars: React.FC<{ active: boolean; className?: string }> = ({ active, className = '' }) => (
  <svg viewBox="0 0 720 80" preserveAspectRatio="none" fill="none" aria-hidden="true" className={className}>
    <defs>
      <linearGradient id="lola-golf" x1="0" y1="0" x2="720" y2="0" gradientUnits="userSpaceOnUse">
        <stop offset="0" style={{ stopColor: 'var(--lola-accent)', stopOpacity: 0 }} />
        <stop offset="0.2" style={{ stopColor: 'var(--lola-accent)' }} />
        <stop offset="0.8" style={{ stopColor: 'var(--lola-secondary)' }} />
        <stop offset="1" style={{ stopColor: 'var(--lola-secondary)', stopOpacity: 0 }} />
      </linearGradient>
    </defs>
    <g className={active ? 'animate-lola-wave' : ''} style={{ transform: active ? undefined : 'scaleY(0.35)', transformOrigin: 'center' }}>
      <path d={GOLF} stroke="url(#lola-golf)" strokeWidth="2.5" vectorEffect="non-scaling-stroke" />
      <path d={GOLF_SPIEGEL} stroke="url(#lola-golf)" strokeWidth="1.5" opacity="0.55" vectorEffect="non-scaling-stroke" />
      <path d={GOLF} fill="url(#lola-golf)" opacity="0.16" />
    </g>
  </svg>
);

export function getMascotLabel(state: MascotState): string {
  return STATE_LABELS[state];
}
