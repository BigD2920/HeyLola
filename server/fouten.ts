// Express 4 stuurt een afgewezen async-handler niet door: het verzoek blijft dan hangen.
import type { Express, NextFunction, Request, Response } from 'express';
import { schoon } from './logfilter';

/** Aanroepen vóór de routes: elke async-fout komt bij foutAfhandeling terecht. */
export function vangAsync(app: Express): void {
  for (const methode of ['get', 'post', 'put', 'patch', 'delete'] as const) {
    const origineel = (app[methode] as (...a: unknown[]) => unknown).bind(app);
    (app as unknown as Record<string, unknown>)[methode] = (pad: unknown, ...handlers: unknown[]) => {
      if (!handlers.length) return origineel(pad); // app.get('naam') leest een instelling
      return origineel(
        pad,
        ...handlers.map((h) => {
          if (typeof h !== 'function' || h.length === 4) return h;
          return (req: Request, res: Response, next: NextFunction) => {
            new Promise((klaar) => klaar(h(req, res, next))).catch(next);
          };
        }),
      );
    };
  }
}

/** Na de API-routes: algemene melding naar buiten, opgeschoonde fout in het logboek. */
export function foutAfhandeling(err: unknown, _req: Request, res: Response, next: NextFunction): void {
  console.error('Fout in een verzoek:', schoon(err instanceof Error ? err.message : String(err)));
  if (res.headersSent) return next(err);
  const status = (err as { status?: number })?.status;
  if (status && status >= 400 && status < 500) {
    res.status(status).json({ error: 'Ongeldig verzoek.' });
    return;
  }
  res.status(500).json({ error: 'Er ging iets mis in Hey Lola. Probeer opnieuw.' });
}
