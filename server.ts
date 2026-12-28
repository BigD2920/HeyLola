import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import {
  appendAudit,
  createSession,
  db,
  deleteSession,
  getApprovals,
  getAuditLogs,
  getCitrepData,
  getManagerSeats,
  getMemories,
  getMessages,
  getProviders,
  getRecentTasks,
  getSessions,
  getSettings,
  isKillSwitchActive,
  saveSettings,
  setKillSwitch,
  setManagerCooldown,
  syncMemoryMarkdown,
} from './server/db.ts';
import { handleChatTurn, runCitrepEvaluationRound } from './server/lola.ts';
import type { RouteType } from './src/types.ts';

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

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
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'),
      settings: getSettings(),
      managers: getManagerSeats(),
      pendingApprovalsCount: pendingCount,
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
    const msg = db.prepare('SELECT source_model, short_content FROM messages WHERE id = ?').get(messageId) as
      | { source_model: string | null; short_content: string }
      | undefined;

    if (msg && thumb !== 0) {
      const modelName = msg.source_model?.includes('gemini') ? 'gemini-helium' : 'gemini-helium';
      db.prepare(
        `INSERT INTO scores (candidate_model, judge_model, judge_family, task_type, score, calibration_ok, jury_weight, hard_facts_score, latency_ms, failed, user_thumb, reason, answer_excerpt, created_at)
         VALUES (?, 'gebruiker-duim', 'user', 'Snel antwoord', ?, 1, 0.5, 4.5, 600, 0, ?, ?, ?, ?)`
      ).run(
        modelName,
        thumb > 0 ? 4.8 : 2.0,
        thumb,
        thumb > 0 ? 'Duim omhoog van gebruiker' : 'Duim omlaag van gebruiker',
        msg.short_content.slice(0, 120),
        new Date().toISOString()
      );
    }
    res.json({ ok: true, thumb });
  });

  app.post('/api/citrep/run-round', async (_req, res) => {
    try {
      const round = await runCitrepEvaluationRound();
      res.json({ ok: true, round, citrep: getCitrepData() });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Citrep-ronde mislukt.';
      res.status(500).json({ error: message });
    }
  });

  app.get('/api/approvals', (_req, res) => {
    res.json({ approvals: getApprovals(), audit: getAuditLogs(30) });
  });

  app.post('/api/approvals/:id/decide', (req, res) => {
    const id = Number(req.params.id);
    const decision = req.body?.decision === 'approved' ? 'approved' : 'rejected';
    const appr = db.prepare('SELECT * FROM approvals WHERE id = ?').get(id) as
      | { id: number; task_id: number | null; title: string; tool_name: string }
      | undefined;

    if (!appr) return res.status(404).json({ error: 'Goedkeuring niet gevonden.' });

    const ts = new Date().toISOString();
    db.prepare('UPDATE approvals SET status = ?, decided_at = ? WHERE id = ?').run(decision, ts, id);

    // Update linked task steps status
    if (appr.task_id) {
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
      `${appr.tool_name}: ${appr.title} (veilige sandbox — geen externe verzending)`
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

  app.post('/api/managers/cooldown', (req, res) => {
    const managerName = req.body?.managerName === 'Antigravity' ? 'Antigravity' : 'Claude';
    const active = Boolean(req.body?.active);
    const reason = typeof req.body?.reason === 'string' ? req.body.reason : 'Quotum of uitval gedetecteerd';
    setManagerCooldown(managerName, active, reason);
    res.json({ managers: getManagerSeats() });
  });

  app.get('/api/settings', (_req, res) => {
    res.json({ settings: getSettings() });
  });

  app.put('/api/settings', (req, res) => {
    const updated = saveSettings(req.body || {});
    res.json({ settings: updated });
  });

  app.post('/api/kill-switch', (req, res) => {
    const active = Boolean(req.body?.active);
    setKillSwitch(active);
    res.json({ killSwitch: isKillSwitchActive() });
  });

  // ── Vite dev middleware vs production dist ──
  if (process.env.NODE_ENV !== 'production') {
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

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Hey Lola draait op http://0.0.0.0:${PORT}`);
  });
}

startServer();
