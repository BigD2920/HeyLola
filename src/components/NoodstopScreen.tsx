import React from 'react';
import { ShieldAlert, RotateCcw } from 'lucide-react';
import { KeeshondMascot } from './KeeshondMascot';

interface NoodstopScreenProps {
  onReenable: () => void;
  busy?: boolean;
}

export const NoodstopScreen: React.FC<NoodstopScreenProps> = ({ onReenable, busy }) => {
  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="noodstop-title"
      className="fixed inset-0 z-50 flex flex-col items-center justify-center p-6 text-center"
      style={{ backgroundColor: '#7F1D1D', color: '#FEF2F2' }}
    >
      <div className="max-w-md w-full flex flex-col items-center gap-6">
        <div className="p-4 rounded-3xl bg-black/25 border border-red-300/25">
          <KeeshondMascot state="noodstop" size={128} />
        </div>

        <div className="space-y-2">
          <div className="inline-flex items-center gap-2 text-red-200 text-sm font-medium">
            <ShieldAlert className="w-4 h-4" />
            <span>data/KILL_SWITCH actief</span>
          </div>
          <h1
            id="noodstop-title"
            className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-white"
          >
            NOODSTOP IS ACTIEF
          </h1>
          <p className="text-red-100/90 text-base leading-relaxed">
            Alle AI-aanroepen, spraakopdrachten en gereedschappen zijn onmiddellijk stilgelegd. Er wordt niets verzonden of uitgevoerd tot jij Lola opnieuw inschakelt.
          </p>
        </div>

        <button
          type="button"
          onClick={onReenable}
          disabled={busy}
          className="inline-flex items-center justify-center gap-2.5 px-7 py-3.5 rounded-xl font-semibold text-base bg-white text-red-950 hover:bg-red-50 transition-colors cursor-pointer disabled:opacity-60 min-h-[48px]"
        >
          <RotateCcw className="w-4 h-4" />
          <span>{busy ? 'Bezig met inschakelen…' : 'Opnieuw inschakelen'}</span>
        </button>
      </div>
    </div>
  );
};
