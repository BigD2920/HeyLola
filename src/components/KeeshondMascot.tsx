import React from 'react';
import type { MascotState } from '../types';

interface KeeshondMascotProps {
  state: MascotState;
  size?: number;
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

export const KeeshondMascot: React.FC<KeeshondMascotProps> = ({
  state,
  size = 56,
  onClick,
  className = '',
}) => {
  const earsUp = state === 'listening' || state === 'waiting';
  const isSleeping = state === 'sleeping';
  const isNoodstop = state === 'noodstop';
  const isSpeaking = state === 'speaking';
  const isThinking = state === 'thinking';

  const earShift = earsUp ? -4 : isSleeping ? 3 : 0;

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`Keeshond mascotte — ${STATE_LABELS[state]}`}
      title={`${STATE_LABELS[state]} (klik voor status)`}
      className={`group relative inline-flex items-center justify-center rounded-2xl transition-transform duration-200 hover:scale-[1.03] focus-visible:outline-2 ${
        onClick ? 'cursor-pointer' : 'cursor-default'
      } ${className}`}
      style={{ width: size, height: size }}
    >
      <svg
        viewBox="0 0 120 120"
        width={size}
        height={size}
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={state === 'idle' ? 'animate-lola-breathe' : ''}
      >
        {/* Subtle circular halo for listening or waiting */}
        {state === 'listening' && (
          <circle
            cx="60"
            cy="62"
            r="54"
            stroke="var(--lola-accent)"
            strokeWidth="2.5"
            strokeOpacity="0.45"
            className="animate-lola-pulse"
          />
        )}
        {state === 'waiting' && (
          <circle
            cx="60"
            cy="62"
            r="54"
            stroke="#F97316"
            strokeWidth="2.5"
            strokeDasharray="6 5"
          />
        )}

        {/* Fluffy Keeshond silver-gray mane / ruff */}
        <path
          d="M24 78 C16 62 20 44 33 36 C42 26 78 26 87 36 C100 44 104 62 96 78 C91 93 78 104 60 104 C42 104 29 93 24 78 Z"
          fill="#CBD5E1"
          stroke="#475569"
          strokeWidth="2"
        />
        {/* Lighter cream inner chest ruff */}
        <path
          d="M35 80 C38 95 49 102 60 102 C71 102 82 95 85 80 C76 86 44 86 35 80 Z"
          fill="#F1F5F9"
        />

        {/* High-visibility safety vest when in NOODSTOP state */}
        {isNoodstop && (
          <g>
            <path
              d="M31 82 L44 76 L60 88 L76 76 L89 82 L85 103 C77 107 43 107 35 103 Z"
              fill="#FACC15"
              stroke="#854D0E"
              strokeWidth="2"
            />
            <rect x="36" y="88" width="48" height="4" rx="1.5" fill="#E2E8F0" />
            <rect x="38" y="96" width="44" height="3.5" rx="1.5" fill="#E2E8F0" />
          </g>
        )}

        {/* Teal/violet collar when not in noodstop */}
        {!isNoodstop && (
          <g>
            <path
              d="M38 82 Q60 91 82 82"
              stroke="var(--lola-accent)"
              strokeWidth="5"
              strokeLinecap="round"
            />
            <circle cx="60" cy="88" r="4" fill="var(--lola-secondary)" />
          </g>
        )}

        {/* Pointed dark-tipped Keeshond ears */}
        <g transform={`translate(0, ${earShift})`}>
          <path
            d="M34 44 L29 18 L50 32 Z"
            fill="#334155"
            stroke="#1E293B"
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <path d="M36 40 L33 24 L45 33 Z" fill="#94A3B8" />
          <path
            d="M86 44 L91 18 L70 32 Z"
            fill="#334155"
            stroke="#1E293B"
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <path d="M84 40 L87 24 L75 33 Z" fill="#94A3B8" />
        </g>

        {/* Head base */}
        <ellipse
          cx="60"
          cy="56"
          rx="27"
          ry="24"
          fill="#94A3B8"
          stroke="#334155"
          strokeWidth="2"
        />

        {/* Classic Keeshond spectacles (lighter silver rings around eyes) */}
        <ellipse cx="48" cy="54" rx="8.5" ry="7" fill="#E2E8F0" />
        <ellipse cx="72" cy="54" rx="8.5" ry="7" fill="#E2E8F0" />

        {/* Dark Keeshond mask / muzzle */}
        <path
          d="M46 60 C46 53 74 53 74 60 C74 71 67 77 60 77 C53 77 46 71 46 60 Z"
          fill="#334155"
        />

        {/* Eyes */}
        {isSleeping ? (
          <g stroke="#0F172A" strokeWidth="2.4" strokeLinecap="round">
            <path d="M44 54 Q48 58 52 54" />
            <path d="M68 54 Q72 58 76 54" />
          </g>
        ) : (
          <g>
            <circle cx="48" cy="54" r="3.6" fill="#0F172A" />
            <circle cx="72" cy="54" r="3.6" fill="#0F172A" />
            <circle cx="49.2" cy="52.8" r="1.2" fill="#FFFFFF" />
            <circle cx="73.2" cy="52.8" r="1.2" fill="#FFFFFF" />
          </g>
        )}

        {/* Nose */}
        <ellipse cx="60" cy="63" rx="5.2" ry="3.8" fill="#0F172A" />

        {/* Mouth */}
        {isSpeaking ? (
          <ellipse cx="60" cy="71" rx="4.5" ry="3.8" fill="#FB7185" stroke="#0F172A" strokeWidth="1.5" />
        ) : isNoodstop ? (
          <path d="M54 72 L66 72" stroke="#F8FAFC" strokeWidth="2" strokeLinecap="round" />
        ) : (
          <path
            d="M54 69 Q60 74 66 69"
            stroke="#E2E8F0"
            strokeWidth="2"
            strokeLinecap="round"
            fill="none"
          />
        )}

        {/* Thinking dots */}
        {isThinking && (
          <g fill="var(--lola-accent)">
            <circle cx="96" cy="24" r="3" opacity="0.55" />
            <circle cx="104" cy="18" r="4" opacity="0.8" />
            <circle cx="112" cy="12" r="4.5" />
          </g>
        )}

        {/* Sleeping Z */}
        {isSleeping && (
          <text x="90" y="28" fill="var(--lola-text-muted)" fontSize="14" fontWeight="700">
            z
          </text>
        )}
      </svg>
    </button>
  );
};

export const VoiceWaveBars: React.FC<{ active: boolean }> = ({ active }) => {
  if (!active) return null;
  const delays = ['0ms', '140ms', '280ms', '100ms', '220ms'];
  const heights = [12, 20, 26, 18, 12];
  return (
    <div className="inline-flex items-center gap-1 h-7" aria-hidden="true">
      {heights.map((h, i) => (
        <span
          key={i}
          className="w-1 rounded-full animate-lola-wave"
          style={{
            height: `${h}px`,
            animationDelay: delays[i],
            backgroundColor: i % 2 === 0 ? 'var(--lola-accent)' : 'var(--lola-secondary)',
          }}
        />
      ))}
    </div>
  );
};

export function getMascotLabel(state: MascotState): string {
  return STATE_LABELS[state];
}
