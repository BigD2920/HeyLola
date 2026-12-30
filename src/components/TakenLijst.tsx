import { Check, Clock, Pause, UserCheck, X } from 'lucide-react';
import { formatLimiet, type MeekijkenLijst, type MeekijkenRegel } from '../meekijken';
import type { TaakStand } from '../types';

interface TakenLijstProps {
  data: MeekijkenLijst;
  onStopTaak?: (id: string) => void | Promise<void>;
}

function StatusIcon({ stand }: { stand: TaakStand }) {
  const klass = 'w-3.5 h-3.5 shrink-0';
  switch (stand) {
    case 'wacht-op-ja':
      return <UserCheck className={klass} aria-hidden="true" />;
    case 'bezig':
      return <Clock className={klass} aria-hidden="true" />;
    case 'nakijken':
      return <Check className={klass} aria-hidden="true" />;
    case 'klaargezet':
      return <Pause className={klass} aria-hidden="true" />;
    case 'klaar':
      return <Check className={klass} aria-hidden="true" />;
    case 'mislukt':
    case 'gestopt':
      return <X className={klass} aria-hidden="true" />;
  }
}

function formatTijd(iso: string): string {
  const datum = new Date(iso);
  if (Number.isNaN(datum.getTime())) return 'onbekend';
  return datum.toLocaleString('nl-BE', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function TaakRegel({
  regel,
  onStopTaak,
}: {
  regel: MeekijkenRegel;
  onStopTaak?: (id: string) => void | Promise<void>;
}) {
  const kanStoppen =
    regel.stand === 'klaargezet' || regel.stand === 'bezig' || regel.stand === 'wacht-op-ja';

  return (
    <li>
      <article
        aria-label={`Taak: ${regel.opdracht}`}
        className="rounded-xl border p-3 space-y-2 sm:p-4"
        style={{ borderColor: 'var(--lola-border)', backgroundColor: 'var(--lola-surface)' }}
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <p className="font-medium break-words">{regel.opdracht}</p>
          <span
            className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold"
            style={{ borderColor: 'var(--lola-border)', color: 'var(--lola-text)' }}
          >
            <StatusIcon stand={regel.stand} />
            {regel.standLabel}
          </span>
        </div>

        <dl className="grid grid-cols-1 gap-x-4 gap-y-1 text-sm sm:grid-cols-2">
          <div>
            <dt style={{ color: 'var(--lola-text-muted)' }}>Werkt</dt>
            <dd>{regel.uitvoerder ?? 'nog geen uitvoerder'}</dd>
          </div>
          <div>
            <dt style={{ color: 'var(--lola-text-muted)' }}>Nakijkt</dt>
            <dd>{regel.nakijker ?? '—'}</dd>
          </div>
          <div>
            <dt style={{ color: 'var(--lola-text-muted)' }}>Stand</dt>
            <dd>{regel.standLabel}</dd>
          </div>
          <div>
            <dt style={{ color: 'var(--lola-text-muted)' }}>Hoelang</dt>
            <dd>
              <time dateTime={regel.gewijzigd}>{regel.duurTekst}</time> sinds {formatTijd(regel.gewijzigd)}
            </dd>
          </div>
          <div>
            <dt style={{ color: 'var(--lola-text-muted)' }}>Pogingen</dt>
            <dd>{regel.pogingen}</dd>
          </div>
        </dl>

        {regel.bewijs && (
          <p className="text-sm break-words">
            <span style={{ color: 'var(--lola-text-muted)' }}>Bewijs: </span>
            {regel.bewijs}
          </p>
        )}

        {kanStoppen && onStopTaak && (
          <button
            type="button"
            onClick={() => void onStopTaak(regel.id)}
            className="rounded-lg border px-3 py-1.5 text-xs font-semibold cursor-pointer"
            style={{ borderColor: 'var(--lola-border)', color: 'var(--lola-text)' }}
          >
            Stop
          </button>
        )}
      </article>
    </li>
  );
}

export function TakenLijst({ data, onStopTaak }: TakenLijstProps) {
  return (
    <section aria-labelledby="workflow-titel" className="mx-auto w-full max-w-4xl px-4 py-5 sm:px-6">
      <header className="space-y-2">
        <h1 id="workflow-titel" className="font-display text-2xl font-bold">
          Workflow
        </h1>
        <p className="text-sm" style={{ color: 'var(--lola-text-muted)' }}>
          Wat er in de tabel taken staat en welke AI's op een limiet zitten. Alles komt uit die
          gegevens; er wordt niets verzonnen.
        </p>
      </header>

      <p className="text-sm font-medium" aria-live="polite" style={{ color: 'var(--lola-text-muted)' }}>
        {data.taken.length} {data.taken.length === 1 ? 'taak' : 'taken'}
        {data.wachtOpGebruiker.length > 0
          ? ` · ${data.wachtOpGebruiker.length} wacht op jouw`
          : ' · niets wacht op jouw'}
        {data.zonderVerbruik.length > 0 ? ` · ${data.zonderVerbruik.length} zonder verbruik` : ''}
      </p>

      {data.wachtOpGebruiker.length > 0 && (
        <section aria-labelledby="wacht-opschrift" className="space-y-2">
          <h2 id="wacht-opschrift" className="font-display text-lg font-semibold">
            Wacht op jouw
          </h2>
          <ul className="space-y-2">
            {data.wachtOpGebruiker.map((regel) => (
              <TaakRegel key={regel.id} regel={regel} onStopTaak={onStopTaak} />
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="taken-opschrift" className="space-y-2">
        <h2 id="taken-opschrift" className="font-display text-lg font-semibold">
          Wat er gaande is
        </h2>
        {data.taken.length === 0 ? (
          <p
            className="rounded-xl border p-4 text-sm"
            style={{ borderColor: 'var(--lola-border)', color: 'var(--lola-text-muted)' }}
          >
            Er is nu geen taak in de tabel. Er werkt niets en er wacht niets op jou.
          </p>
        ) : (
          <ul className="space-y-2">
            {data.taken.map((regel) => (
              <TaakRegel key={regel.id} regel={regel} onStopTaak={onStopTaak} />
            ))}
          </ul>
        )}
      </section>

      {data.zonderVerbruik.length > 0 && (
        <section aria-labelledby="limieten-opschrift" className="space-y-2">
          <h2 id="limieten-opschrift" className="font-display text-lg font-semibold">
            Zonder verbruik
          </h2>
          <ul className="space-y-2">
            {data.zonderVerbruik.map((limiet) => (
              <li
                key={limiet.naam}
                className="rounded-xl border p-3 text-sm"
                style={{ borderColor: 'var(--lola-border)' }}
              >
                <p className="font-medium">{limiet.naam}</p>
                <p style={{ color: 'var(--lola-text-muted)' }}>{formatLimiet(limiet)}</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      {data.limieten.length > data.zonderVerbruik.length && (
        <section aria-labelledby="overige-opschrift" className="space-y-2">
          <h2 id="overige-opschrift" className="font-display text-lg font-semibold">
            Overige AI's
          </h2>
          <ul className="space-y-2">
            {data.limieten
              .filter((limiet) => !limiet.zonderVerbruik)
              .map((limiet) => (
                <li
                  key={limiet.naam}
                  className="rounded-xl border p-3 text-sm"
                  style={{ borderColor: 'var(--lola-border)' }}
                >
                  <p className="font-medium">{limiet.naam}</p>
                  <p style={{ color: 'var(--lola-text-muted)' }}>{formatLimiet(limiet)}</p>
                </li>
              ))}
          </ul>
        </section>
      )}
    </section>
  );
}
