import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import {
  appendAudit,
  createSession,
  db,
  deleteSession,
  ALLOWED_ENV_KEYS,
  getApprovals,
  getAuditLogs,
  getCitrepData,
  getManagerSeats,
  getMemories,
  getMessages,
  getProgrammas,
  getProviders,
  getRondeStand,
  getRecentTasks,
  getSessions,
  getSettings,
  getWerkmap,
  isKillSwitchActive,
  saveSettings,
  setKillSwitch,
  setProgrammaInstelling,
  setWerkmap,
  hasKey,
  syncMemoryMarkdown,
} from './server/db.ts';
import { startAchtergrondRondes } from './server/rondes.ts';
import { handleChatTurn, runCitrepEvaluationRound } from './server/lola.ts';
import { getAutostart, setAutostart } from './server/autostart.ts';
import { Taken } from './server/taken.ts';
import { Uitdelen } from './server/uitdelen.ts';
import { maakProgramma } from './server/programma.ts';
import { mag } from './server/toestemming.ts';
import type { RouteType } from './src/types.ts';

const taken = new Taken(db, getWerkmap());
const uitdelers = new Map<string, Uitdelen>();

function maakUitdeler(uitvoerder: string): Uitdelen | null {
  const instelling = getProgrammas().find((p) => p.id === uitvoerder);
  if (!instelling || !instelling.aan) return null;
  const werkmap = getWerkmap();
  if (!werkmap) return null;
  const programma = maakProgramma({ id: instelling.id, commando: instelling.commando, vasteArgumenten: [] });
  const nakijkers = getProgrammas().filter((p) => p.aan && p.id !== uitvoerder);
  const nakijker = nakijkers.length > 0 ? nakijkers[0].id : null;
  if (!nakijker) return null;
  return new Uitdelen({ db, uitvoerder, nakijker, programma, werkmap });
}

function refreshUitdelers(): void {
  uitdelers.clear();
  for (const p of getProgrammas()) {
    if (p.aan) {
      const u = maakUitdeler(p.id);
      if (u) uitdelers.set(p.id, u);
    }
  }
}

async function startServer() {
  const app = express();

  // Taken die bij een eerdere afsluiting op 'bezig' stonden, gaan naar 'mislukt'.
  taken.herstelNaStart();
  taken.herstelIdleTaken();
  refreshUitdelers();

  const PORT = Number(process.env.PORT) || 3000;

  // Alleen op deze computer bereikbaar, tenzij HOST anders zegt. Google AI Studio zet
  // DISABLE_HMR en heeft 0.0.0.0 nodig om de app te kunnen tonen.
  const inAiStudio = process.env.DISABLE_HMR === 'true';
  const HOST = process.env.HOST || (inAiStudio ? '0.0.0.0' : '127.0.0.1');
  const localOnly = HOST === '127.0.0.1' || HOST === 'localhost';

  // Een andere website in je browser mag Lola niet bedienen.
  app.use('/api', (req, res, next) => {
    const host = req.headers.host || '';
    const origin = req.headers.origin;
    const foreignHost = localOnly && !/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host);
    const foreignOrigin = !inAiStudio && origin !== undefined && origin.replace(/^https?:\/\//, '') !== host;
    if (foreignHost || foreignOrigin) return res.status(403).json({ error: 'Niet toegestaan vanaf deze plek.' });
    next();
  });

  app.use(express.json({ limit: '2mb' }));

  // ── API Routes ──

  app.get('/api/status', (_req, res) => {
    const sessions = getSessions();
    const activeSessionId = sessions[0]?.id || createSession('Welkom bij Hey Lola', 'Persoonlijk').id;
    const pendingCount = (
      db.prepare("SELECT COUNT(*) as c FROM approvals WHERE status = 'pending'").get() as { c: number }
    ).c;

    res.json({
      killSwitch: isKillSwitchActive(),
      aiConfigured: ALLOWED_ENV_KEYS.some(hasKey),
      settings: getSettings(),
      managers: getManagerSeats(),
      pendingApprovalsCount: pendingCount,
      autostart: getAutostart(),
      activeSessionId,
    });
  });

  app.get('/api/sessions', (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q : undefined;
    res.json({ sessions: getSessions(q) });
  });

  app.post('/api/sessions', (req, res) => {
    const title = typeof req.body?.title === 'string' ? req.body.title.trim() : 'Nieuwe sessie';
    const project = typeof req.body?.project === 'string' ? req.body.project.trim() : getSettings().activeProject;
    const session = createSession(title, project);
    res.status(201).json({ session });
  });

  app.delete('/api/sessions/:id', (req, res) => {
    deleteSession(req.params.id);
    res.json({ ok: true });
  });

  app.get('/api/sessions/:id/messages', (req, res) => {
    res.json({ messages: getMessages(req.params.id) });
  });

  app.post('/api/chat', async (req, res) => {
    try {
      const sessionId = typeof req.body?.sessionId === 'string' ? req.body.sessionId : 'sessie-welkom';
      const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt : '';
      const forceMode =
        req.body?.forceMode === 'simple' ||
        req.body?.forceMode === 'denktank' ||
        req.body?.forceMode === 'big_work'
          ? (req.body.forceMode as RouteType)
          : undefined;

      const result = await handleChatTurn(sessionId, prompt, forceMode);
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Er ging iets mis bij het verwerken van je vraag.';
      res.status(500).json({ error: message });
    }
  });

  app.get('/api/activity', (_req, res) => {
    res.json({ tasks: getRecentTasks(5) });
  });

  app.get('/api/citrep', (_req, res) => {
    res.json(getCitrepData());
  });

  app.post('/api/citrep/thumb', (req, res) => {
    const messageId = Number(req.body?.messageId);
    const thumb = req.body?.thumb === 1 ? 1 : req.body?.thumb === -1 ? -1 : 0;
    if (!Number.isFinite(messageId)) {
      return res.status(400).json({ error: 'Ongeldig bericht-ID' });
    }
    db.prepare('UPDATE messages SET thumb = ? WHERE id = ?').run(thumb, messageId);
    res.json({ ok: true, thumb });
  });

  let lopendeRondes = 0;
  const voerRondeUit = async (bron: 'handmatig' | 'achtergrond') => {
    lopendeRondes += 1;
    try {
      return await runCitrepEvaluationRound(bron);
    } finally {
      lopendeRondes -= 1;
    }
  };

  app.post('/api/citrep/run-round', async (_req, res) => {
    try {
      const round = await voerRondeUit('handmatig');
      res.json({ ok: true, round, citrep: getCitrepData() });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Citrep-ronde mislukt.';
      res.status(500).json({ error: message });
    }
  });

  app.get('/api/approvals', (_req, res) => {
    res.json({ approvals: getApprovals(), audit: getAuditLogs(30) });
  });

  app.post('/api/approvals/:id/decide', async (req, res) => {
    const id = Number(req.params.id);
    const decision = req.body?.decision === 'approved' ? 'approved' : 'rejected';
    const appr = db.prepare('SELECT * FROM approvals WHERE id = ?').get(id) as
      | { id: number; task_id: number | null; title: string; tool_name: string; payload_json: string }
      | undefined;

    if (!appr) return res.status(404).json({ error: 'Goedkeuring niet gevonden.' });

    const ts = new Date().toISOString();
    db.prepare('UPDATE approvals SET status = ?, decided_at = ? WHERE id = ?').run(decision, ts, id);

    // Bij taak_uitdelen: voer de taak uit bij goedkeuring, ruim op bij afwijzing.
    if (appr.tool_name === 'taak_uitdelen' && appr.task_id) {
      let payload: { prompt?: string; uitvoerder?: string; takenId?: string } = {};
      try {
        payload = JSON.parse(appr.payload_json);
      } catch {}

      if (decision === 'approved' && payload.takenId) {
        const takenTaak = taken.haal(payload.takenId);
        if (takenTaak) {
          const uitvoerder = payload.uitvoerder || getProgrammas().find((p) => p.aan)?.id;
          const uitdeler = uitdelers.get(uitvoerder!) ?? maakUitdeler(uitvoerder!);
          if (uitdeler) {
            try {
              const resultaat = await uitdeler.verwerkTaak(takenTaak);
              const taskStatus = resultaat.soort === 'geslaagd' ? 'done' : resultaat.soort === 'program-fout' ? 'error' : 'done';
              db.prepare('UPDATE tasks SET status = ?, updated_at = ? WHERE id = ?').run(taskStatus, ts, appr.task_id);
              appendAudit(
                `approval_${decision}`,
                'gebruiker',
                'GOEDGEKEURD',
                `${appr.tool_name}: ${appr.title} — taak uitgevoerd via ${uitvoerder} (${resultaat.soort})`
              );
            } catch (err) {
              db.prepare('UPDATE tasks SET status = ?, updated_at = ? WHERE id = ?').run('error', ts, appr.task_id);
              appendAudit(
                `approval_${decision}`,
                'gebruiker',
                'GOEDGEKEURD',
                `${appr.tool_name}: ${appr.title} — taak uitvoering mislukt: ${err instanceof Error ? err.message : String(err)}`
              );
            }
          } else {
            db.prepare('UPDATE tasks SET status = ?, updated_at = ? WHERE id = ?').run('error', ts, appr.task_id);
          }
        }
      } else if (decision === 'rejected' && payload.takenId) {
        try {
          taken.zet(payload.takenId, 'gestopt');
        } catch {}
        db.prepare('UPDATE tasks SET status = ?, updated_at = ? WHERE id = ?').run('error', ts, appr.task_id);
      }
    }

    // Update linked task steps status (voor niet-taak_uitdelen goedkeuringen)
    if (appr.tool_name !== 'taak_uitdelen' && appr.task_id) {
      const taskRow = db.prepare('SELECT steps_json FROM tasks WHERE id = ?').get(appr.task_id) as
        | { steps_json: string }
        | undefined;
      if (taskRow) {
        const steps = JSON.parse(taskRow.steps_json) as Array<Record<string, unknown>>;
        const updatedSteps = steps.map((s) =>
          s.status === 'approval'
            ? {
                ...s,
                status: decision === 'approved' ? 'done' : 'error',
                label: decision === 'approved' ? 'Goedgekeurd door jou' : 'Geweigerd door jou',
              }
            : s
        );
        db.prepare('UPDATE tasks SET status = ?, steps_json = ?, updated_at = ? WHERE id = ?').run(
          decision === 'approved' ? 'done' : 'error',
          JSON.stringify(updatedSteps),
          ts,
          appr.task_id
        );
      }
    }

    appendAudit(
      `approval_${decision}`,
      'gebruiker',
      decision === 'approved' ? 'GOEDGEKEURD' : 'GEWEIGERD',
      `${appr.tool_name}: ${appr.title}`
    );

    res.json({ ok: true, status: decision, approvals: getApprovals(), tasks: getRecentTasks(5) });
  });

  app.get('/api/memory', (_req, res) => {
    res.json({ memory: getMemories() });
  });

  app.post('/api/memory', (req, res) => {
    const category = typeof req.body?.category === 'string' && req.body.category.trim() ? req.body.category.trim() : 'Voorkeur';
    const content = typeof req.body?.content === 'string' ? req.body.content.trim() : '';
    if (!content) return res.status(400).json({ error: 'Geheugeninhoud is verplicht.' });

    db.prepare('INSERT INTO memory (category, content, source, created_at) VALUES (?, ?, ?, ?)').run(
      category,
      content,
      'gebruiker',
      new Date().toISOString()
    );
    syncMemoryMarkdown();
    appendAudit('memory_add', 'gebruiker', 'OK', `Geheugen toegevoegd [${category}]`);
    res.status(201).json({ memory: getMemories() });
  });

  app.delete('/api/memory/:id', (req, res) => {
    const id = Number(req.params.id);
    db.prepare('DELETE FROM memory WHERE id = ?').run(id);
    syncMemoryMarkdown();
    appendAudit('memory_delete', 'gebruiker', 'OK', `Geheugenitem #${id} verwijderd`);
    res.json({ memory: getMemories() });
  });

  app.get('/api/providers', (_req, res) => {
    res.json({ providers: getProviders(), managers: getManagerSeats() });
  });

  app.post('/api/providers', (req, res) => {
    const provider = typeof req.body?.provider === 'string' ? req.body.provider.trim() : '';
    const model = typeof req.body?.model === 'string' ? req.body.model.trim() : '';
    const family = typeof req.body?.family === 'string' ? req.body.family.trim() : 'custom';
    const alias = typeof req.body?.alias === 'string' ? req.body.alias.trim() : 'lola-fast';
    const envKey = typeof req.body?.env_key === 'string' ? req.body.env_key.trim() : 'OPENROUTER_API_KEY';
    const dailyLimit = Math.max(10, Number(req.body?.daily_limit) || 200);

    if (!ALLOWED_ENV_KEYS.includes(envKey)) {
      return res.status(400).json({ error: 'Deze sleutelnaam wordt niet ondersteund.' });
    }
    if (!provider || !model) {
      return res.status(400).json({ error: 'Provider en modelnaam zijn verplicht.' });
    }

    try {
      db.prepare(
        `INSERT INTO usage (provider, model, family, alias, env_key, enabled, requests_today, tokens_today, daily_limit, status, updated_at)
         VALUES (?, ?, ?, ?, ?, 1, 0, 0, ?, 'beschikbaar', ?)`
      ).run(provider, model, family, alias, envKey, dailyLimit, new Date().toISOString());
      appendAudit('provider_add', 'gebruiker', 'OK', `AI toegevoegd aan pool: ${model} (${provider}, env: ${envKey})`);
      res.status(201).json({ providers: getProviders() });
    } catch {
      res.status(409).json({ error: 'Dit model bestaat al in de pool.' });
    }
  });

  app.patch('/api/providers/:id', (req, res) => {
    const id = Number(req.params.id);
    if (typeof req.body?.enabled === 'boolean') {
      db.prepare('UPDATE usage SET enabled = ?, updated_at = ? WHERE id = ?').run(
        req.body.enabled ? 1 : 0,
        new Date().toISOString(),
        id
      );
    }
    if (typeof req.body?.daily_limit === 'number' && req.body.daily_limit >= 10) {
      db.prepare('UPDATE usage SET daily_limit = ?, updated_at = ? WHERE id = ?').run(
        Math.round(req.body.daily_limit),
        new Date().toISOString(),
        id
      );
    }
    res.json({ providers: getProviders() });
  });

  app.get('/api/settings', (_req, res) => {
    res.json({ settings: getSettings() });
  });

  app.put('/api/settings', (req, res) => {
    const updated = saveSettings(req.body || {});
    refreshUitdelers();
    res.json({ settings: updated });
  });

  app.get('/api/programmas', (_req, res) => {
    res.json({ programmas: getProgrammas(), werkmap: getWerkmap() });
  });

  app.post('/api/programmas/:id', (req, res) => {
    const id = req.params.id;
    const aan = Boolean(req.body?.aan);
    try {
      const programmas = setProgrammaInstelling(id, aan);
      refreshUitdelers();
      res.json({ programmas });
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Instelling mislukt.' });
    }
  });

  app.post('/api/autostart', (req, res) => {
    try {
      const enabled = req.body?.enabled === true;
      const autostart = setAutostart(enabled);
      appendAudit('autostart', 'gebruiker', enabled ? 'AAN' : 'UIT', 'Automatisch opstarten met Windows');
      res.json({ autostart });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Automatisch opstarten lukt niet.' });
    }
  });

  app.post('/api/kill-switch', (req, res) => {
    const active = Boolean(req.body?.active);
    setKillSwitch(active);
    res.json({ killSwitch: isKillSwitchActive() });
  });

  // ── Taken API ──
  app.get('/api/taken', (_req, res) => {
    res.json({ taken: taken.lijst() });
  });

  app.post('/api/taken', async (req, res) => {
    if (isKillSwitchActive()) {
      return res.status(503).json({ error: 'NOODSTOP is actief. Schakel Hey Lola eerst opnieuw in.' });
    }
    const opdracht = typeof req.body?.opdracht === 'string' ? req.body.opdracht.trim() : '';
    const uitvoerder = typeof req.body?.uitvoerder === 'string' ? req.body.uitvoerder : undefined;
    if (!opdracht) {
      return res.status(400).json({ error: 'Een taak heeft een opdracht nodig.' });
    }

    const werkmap = getWerkmap();
    if (!werkmap) {
      return res.status(400).json({ error: 'Geen werkmap ingesteld. Stel een werkmap in bij Instellingen alvorens taken uit te delen.' });
    }
    // Valideer werkmap met realpath + path.relative
    let werkmapEcht: string;
    try {
      werkmapEcht = fs.realpathSync(werkmap);
    } catch {
      return res.status(400).json({ error: `Werkmap "${werkmap}" bestaat niet of is niet toegankelijk.` });
    }

    const actie = {
      soort: 'taak-uitdelen',
      omschrijving: 'Een taak uitdelen aan een gratis AI',
      inhoud: opdracht,
      doel: uitvoerder ?? '',
    };
    const beslissing = mag(actie, werkmapEcht);
    if (beslissing === 'nooit') {
      return res.status(403).json({ error: 'Deze taak mag nooit worden uitgevoerd.' });
    }
    if (beslissing === 'eerst-ja') {
      return res.status(409).json({
        error: 'Deze taak vraagt eerst jouw goedkeuring.',
        actie,
        hint: 'Gebruik de goedkeuringskaart om de taak wel of niet toe te staan.',
      });
    }

    const uitvoerderNaam = uitvoerder || getProgrammas().find((p) => p.aan)?.id;
    if (!uitvoerderNaam) {
      return res.status(400).json({ error: 'Geen programma ingeschakeld. Schakel een programma in bij Instellingen.' });
    }

    const uitdeler = uitdelers.get(uitvoerderNaam) ?? maakUitdeler(uitvoerderNaam);
    if (!uitdeler) {
      return res.status(400).json({ error: `Programma ${uitvoerderNaam} is niet beschikbaar of heeft geen nakijker.` });
    }

    try {
      const taak = taken.maak(opdracht);
      const resultaat = await uitdeler.verwerkVolgendeTaak();
      if (resultaat.soort === 'gestopt') {
        return res.status(503).json({ error: 'De taakverdeler is gestopt.' });
      }
      if (resultaat.soort === 'program-fout') {
        return res.status(502).json({ error: resultaat.melding, taakId: resultaat.taakId });
      }
      if (resultaat.soort === 'geslaagd') {
        res.json({ ok: true, taakId: resultaat.taakId, stand: 'klaar', bewijs: resultaat.bewijs });
      } else if (resultaat.soort === 'naar-andere-ai') {
        return res.status(202).json({
          ok: true,
          taakId: resultaat.taakId,
          stand: 'klaargezet',
          melding: `Taak is teruggezet naar klaargezet: ${resultaat.reden}`,
        });
      } else if (resultaat.soort === 'herkansing-mislukt') {
        return res.status(202).json({
          ok: true,
          taakId: resultaat.taakId,
          stand: 'mislukt',
          melding: resultaat.reden,
        });
      } else {
        return res.status(202).json({ ok: true, taakId: resultaat.taakId, stand: resultaat.soort });
      }
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Taak kon niet worden aangemaakt.' });
    }
  });

  app.post('/api/taken/:id/stop', (req, res) => {
    const id = req.params.id;
    try {
      const taak = taken.haal(id);
      if (!taak) return res.status(404).json({ error: 'Taak niet gevonden.' });
      if (taak.stand !== 'bezig') {
        return res.status(400).json({ error: `Taak staat niet op bezig (nu: ${taak.stand}).` });
      }
      taken.zet(id, 'gestopt');
      res.json({ ok: true, id, stand: 'gestopt' });
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Stoppen mislukt.' });
    }
  });

  // ── Vite dev middleware vs production dist ──
  if (process.env.NODE_ENV !== 'production' && !process.argv.includes('--productie')) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  // Achtergrondrondjes: alleen als de schakelaar aan staat, binnen de regels van
  // magRonde, en gestopt door de noodstop (ook midden in een ronde).
  const stopAchtergrond = startAchtergrondRondes({
    nu: () => new Date(),
    stand: (nu) => ({ ...getRondeStand(nu), rondeBezig: lopendeRondes > 0 }),
    voerRondeUit: () => voerRondeUit('achtergrond'),
    plan: (vertragingMs, taak) => {
      const timer = setTimeout(taak, vertragingMs);
      return {
        unref: () => timer.unref(),
        annuleer: () => clearTimeout(timer),
      };
    },
    meld: (tekst) => console.log(tekst),
  });

  const server = app.listen(PORT, HOST, () => {
    console.log(`Hey Lola draait op http://${localOnly ? 'localhost' : HOST}:${PORT}`);
  });

  const sluitAf = () => {
    stopAchtergrond();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2000).unref();
  };
  process.once('SIGINT', sluitAf);
  process.once('SIGTERM', sluitAf);
}

startServer();
