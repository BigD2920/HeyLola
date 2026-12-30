import React from 'react';
import { ShieldQuestion, Check, X } from 'lucide-react';
import type { ApprovalRecord } from '../types';

interface ApprovalCardProps {
  approval: ApprovalRecord;
  onDecide: (id: number, decision: 'approved' | 'rejected') => void;
  busy?: boolean;
}

export const ApprovalCard: React.FC<ApprovalCardProps> = ({ approval, onDecide, busy }) => {
  const isPending = approval.status === 'pending';

  return (
    <div
      role="region"
      aria-label={`Goedkeuring vereist: ${approval.title}`}
      className="rounded-2xl p-4 sm:p-5 border-2 transition-colors"
      style={{
        backgroundColor: 'var(--lola-surface)',
        borderColor: isPending ? '#F97316' : approval.status === 'approved' ? '#22C55E' : '#EF4444',
      }}
    >
      <div className="flex items-start gap-3">
        <div
          className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 mt-0.5"
          style={{
            backgroundColor: isPending
              ? 'rgba(249, 115, 22, 0.16)'
              : approval.status === 'approved'
                ? 'rgba(34, 197, 94, 0.16)'
                : 'rgba(239, 68, 68, 0.16)',
            color: isPending ? '#F97316' : approval.status === 'approved' ? '#22C55E' : '#EF4444',
          }}
        >
          <ShieldQuestion className="w-5 h-5" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h3 className="font-display font-semibold text-base" style={{ color: 'var(--lola-text)' }}>
              {approval.title}
            </h3>
            <span className="text-xs font-mono-tabular" style={{ color: 'var(--lola-text-muted)' }}>
              {approval.tool_name} ·{' '}
              {isPending ? 'Wacht op jouw klik' : approval.status === 'approved' ? 'Goedgekeurd' : 'Geweigerd'}
            </span>
          </div>
          <p className="mt-1.5 text-sm leading-relaxed whitespace-pre-wrap" style={{ color: 'var(--lola-text-muted)' }}>
            {approval.description}
          </p>

          {isPending && (
            <div className="mt-4 flex items-center gap-3">
              <button
                type="button"
                disabled={busy}
                onClick={() => onDecide(approval.id, 'approved')}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl font-semibold text-sm cursor-pointer transition-opacity hover:opacity-90 disabled:opacity-50 min-h-[42px]"
                style={{ backgroundColor: '#22C55E', color: '#052E16' }}
              >
                <Check className="w-4 h-4" />
                <span>Goed</span>
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => onDecide(approval.id, 'rejected')}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl font-semibold text-sm border cursor-pointer transition-colors hover:opacity-90 disabled:opacity-50 min-h-[42px]"
                style={{
                  backgroundColor: 'transparent',
                  borderColor: 'var(--lola-border)',
                  color: 'var(--lola-text)',
                }}
              >
                <X className="w-4 h-4" />
                <span>Nee</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
