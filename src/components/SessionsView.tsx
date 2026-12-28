import React, { useState } from 'react';
import { Search, Plus, Trash2, MessageSquare } from 'lucide-react';
import type { SessionSummary } from '../types';

interface SessionsViewProps {
  sessions: SessionSummary[];
  activeSessionId: string;
  activeProject: string;
  onSelectSession: (id: string) => void;
  onCreateSession: (title: string, project: string) => Promise<void>;
  onDeleteSession: (id: string) => Promise<void>;
  searchInputRef?: React.RefObject<HTMLInputElement | null>;
}

export const SessionsView: React.FC<SessionsViewProps> = ({
  sessions,
  activeSessionId,
  activeProject,
  onSelectSession,
  onCreateSession,
  onDeleteSession,
  searchInputRef,
}) => {
  const [query, setQuery] = useState('');

  const filtered = sessions.filter((s) => {
    if (!query.trim()) return true;
    const q = query.trim().toLowerCase();
    return s.title.toLowerCase().includes(q) || s.project.toLowerCase().includes(q);
  });

  return (
    <div className="max-w-3xl mx-auto w-full px-4 py-6 space-y-5">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h2 className="font-display text-xl font-bold">Sessies</h2>
          <p className="text-sm mt-0.5" style={{ color: 'var(--lola-text-muted)' }}>
            Zoek eerdere gesprekken (Ctrl+K) of start een nieuwe sessie in {activeProject}.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onCreateSession('Nieuwe sessie', activeProject)}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold cursor-pointer"
          style={{ backgroundColor: 'var(--lola-accent)', color: 'var(--lola-accent-contrast)' }}
        >
          <Plus className="w-4 h-4" />
          <span>Nieuwe sessie</span>
        </button>
      </div>

      <div className="relative">
        <Search
          className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
          style={{ color: 'var(--lola-text-muted)' }}
        />
        <input
          ref={searchInputRef}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Zoek op onderwerp of project…"
          aria-label="Zoek sessies"
          className="w-full pl-10 pr-4 py-3 rounded-xl border text-sm"
          style={{
            backgroundColor: 'var(--lola-surface)',
            borderColor: 'var(--lola-border)',
            color: 'var(--lola-text)',
          }}
        />
      </div>

      <div
        className="rounded-2xl border divide-y"
        style={{ backgroundColor: 'var(--lola-surface)', borderColor: 'var(--lola-border)' }}
      >
        {filtered.length === 0 ? (
          <p className="p-6 text-sm text-center" style={{ color: 'var(--lola-text-muted)' }}>
            Geen sessies gevonden voor "{query}".
          </p>
        ) : (
          filtered.map((s) => {
            const isActive = s.id === activeSessionId;
            return (
              <div
                key={s.id}
                className="p-4 flex items-center justify-between gap-3"
                style={{ borderColor: 'var(--lola-border)' }}
              >
                <button
                  type="button"
                  onClick={() => onSelectSession(s.id)}
                  className="flex-1 text-left min-w-0 cursor-pointer flex items-center gap-3"
                >
                  <MessageSquare
                    className="w-4 h-4 shrink-0"
                    style={{ color: isActive ? 'var(--lola-accent)' : 'var(--lola-text-muted)' }}
                  />
                  <div className="min-w-0">
                    <div className="font-semibold text-sm truncate" style={{ color: 'var(--lola-text)' }}>
                      {s.title}
                    </div>
                    <div className="text-xs font-mono-tabular mt-0.5" style={{ color: 'var(--lola-text-muted)' }}>
                      {s.project} · {s.message_count} berichten · {s.updated_at.slice(0, 10)}
                    </div>
                  </div>
                </button>
                {sessions.length > 1 && (
                  <button
                    type="button"
                    onClick={() => onDeleteSession(s.id)}
                    aria-label={`Verwijder sessie ${s.title}`}
                    className="p-2 rounded-lg hover:opacity-80 cursor-pointer shrink-0"
                    style={{ color: 'var(--lola-text-muted)' }}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
