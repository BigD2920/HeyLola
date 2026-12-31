import { foutAfhandeling, vangAsync } from './server/fouten';
import { schoon } from './server/logfilter';
import 'dotenv/config';
import express from 'express';
import path from 'node:path';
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
  getProviders,
  getRondeStand,
  getRecentTasks,
  getSessions,
  getSettings,
  getTaken,
  isKillSwitchActive,
  saveSettings,
  setKillSwitch,
  hasKey,
  syncMemoryMarkdown,
} from './server/db.ts';
import { startAchtergrondRondes } from './server/rondes.ts';
import { handleChatTurn, meekijkenGegevens, runCitrepEvaluationRound, taakKoppeling } from './server/lola.ts';
import { getAutostart, setAutostart } from './server/autostart.ts';
import { appsKoppeling } from './server/apps.ts';
import * as gsm from './server/gsm.ts';
import * as tls from './server/tls.ts';
import { lijstSkills, statusSkills, zetSkillAan } from './server/skills.ts';
import { DATA_DIR } from './server/db.ts';
import type { LolaSettings, RouteType } from './src/types.ts';

const isGetal = (w: unknown): w is number => typeof w === 'number' && Number.isFinite(w);

/**
 * Keurt de instellingen uit een verzoek voordat ze de database in gaan. Onbekende
 * velden worden genegeerd; een veld met de verkeerde vorm geeft een duidelijke
 * fout, zodat er nooit iets onbruikbaars bewaard wordt.
 */
function keurInstellingen(
  body: unknown
): { ok: true; waarde: Partial<LolaSettings> } | { ok: false; fout: string } {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return { ok: false, fout: 'Stuur een object met instellingen.' };
  }
  const bron = body as Record<string, unknown>;
  const uit: Record<string, unknown> = {};
  const fout = (veld: string, eis: string) => ({ ok: false as const, fout: `Instelling "${veld}" ${eis}.` });

  if ('theme' in bron) {
    if (typeof bron.theme !== 'string' || !bron.theme.trim()) return fout('theme', 'moet een naam zijn');
    uit.theme = bron.theme.trim();
  }
  for (const veld of ['reducedMotion', 'showMascot', 'wakeWordEnabled', 'ttsEnabled', 'citrepBackground'] as const) {
    if (veld in bron) {
      if (typeof bron[veld] !== 'boolean') return fout(veld, 'moet aan of uit zijn');
      uit[veld] = bron[veld];
    }
  }
  if ('workflowView' in bron) {
    if (bron.workflowView !== 'kaartketen' && bron.workflowView !== 'cirkel' && bron.workflowView !== 'tijdlijn') {
      return fout('workflowView', 'moet kaartketen, cirkel of tijdlijn zijn');
    }
    uit.workflowView = bron.workflowView;
  }
  if ('voiceSpeed' in bron) {
    if (!isGetal(bron.voiceSpeed) || bron.voiceSpeed < 0.5 || bron.voiceSpeed > 2) {
      return fout('voiceSpeed', 'moet een getal tussen 0,5 en 2 zijn');
    }
    uit.voiceSpeed = bron.voiceSpeed;
  }
  if ('voiceId' in bron) {
    if (bron.voiceId !== null && typeof bron.voiceId !== 'string') return fout('voiceId', 'moet een naam of leeg zijn');
    uit.voiceId = bron.voiceId;
  }
  if ('pauseMs' in bron) {
    if (!isGetal(bron.pauseMs) || bron.pauseMs < 0 || bron.pauseMs > 10_000) {
      return fout('pauseMs', 'moet een getal tussen 0 en 10.000 zijn');
    }
    uit.pauseMs = Math.round(bron.pauseMs);
  }
  if ('language' in bron) {
    if (typeof bron.language !== 'string' || !bron.language.trim()) return fout('language', 'moet een taalnaam zijn');
    uit.language = bron.language.trim();
  }
  if ('activeProject' in bron) {
    if (typeof bron.activeProject !== 'string' || !bron.activeProject.trim()) {
      return fout('activeProject', 'moet een projectnaam zijn');
    }
    uit.activeProject = bron.activeProject.trim();
  }
  if ('projects' in bron) {
    const lijst = bron.projects;
    if (!Array.isArray(lijst) || lijst.length > 50 || lijst.some((p) => typeof p !== 'string' || !p.trim())) {
      return fout('projects', 'moet een lijst met projectnamen zijn');
    }
    uit.projects = lijst.map((p) => String(p).trim());
  }
  if ('skills' in bron) {
    const lijst = bron.skills;
    const goed =
      Array.isArray(lijst) &&
      lijst.length <= 50 &&
      lijst.every(
        (s) =>
          typeof s === 'object' &&
          s !== null &&
          typeof (s as Record<string, unknown>).id === 'string' &&
          typeof (s as Record<string, unknown>).name === 'string' &&
          typeof (s as Record<string, unknown>).description === 'string' &&
          typeof (s as Record<string, unknown>).enabled === 'boolean'
      );
    if (!goed) return fout('skills', 'moet een lijst met skills zijn');
    uit.skills = lijst;
  }
  if ('managerInstelling' in bron) {
    const m = bron.managerInstelling;
    if (typeof m !== 'object' || m === null) return fout('managerInstelling', 'moet een object zijn');
    const { enabled, dagMaximum } = m as Record<string, unknown>;
    if ('enabled' in (m as object) && typeof enabled !== 'boolean') {
      return fout('managerInstelling.enabled', 'moet aan of uit zijn');
    }
    if ('dagMaximum' in (m as object) && (!isGetal(dagMaximum) || dagMaximum < 1)) {
      return fout('managerInstelling.dagMaximum', 'moet een getal van 1 of hoger zijn');
    }
    uit.managerInstelling = { enabled, dagMaximum };
  }

  if ('werkmap' in bron) {
    if (bron.werkmap !== null && typeof bron.werkmap !== 'string') return fout('werkmap', 'moet een map of leeg zijn');
    uit.werkmap = bron.werkmap;
  }
  if ('programmas' in bron) {
    const lijst = bron.programmas;
    const goed =
      Array.isArray(lijst) &&
      lijst.length <= 20 &&
      lijst.every((p) => typeof p === 'object' && p !== null && typeof (p as Record<string, unknown>).id === 'string');
    if (!goed) return fout('programmas', 'moet een lijst met programma\'s zijn');
    uit.programmas = lijst;
  }

  return { ok: true, waarde: uit as Partial<LolaSettings> };
}

async function verrijkSettings(settings: ReturnType<typeof getSettings>) {
  // Kiezen welke programma's gevonden zijn mag nooit /api/status laten omvallen:
  // de status bepaalt of Hey Lola bruikbaar is, ook als een programma zoek is.
  let skills = settings.skills;
  try {
    skills = statusSkills();
  } catch { /* behoud huidige lijst bij leesfout */ }
  try {
    return { ...settings, skills, programmas: await taakKoppeling.programmas() };
  } catch {
    return { ...settings, skills };
  }
}

async function startServer() {
  const app = express();
  vangAsync(app);
  const PORT = Number(process.env.PORT) || 3000;

  // Alleen op deze computer bereikbaar, tenzij HOST anders zegt. Google AI Studio zet
  // DISABLE_HMR en heeft 0.0.0.0 nodig om de app te kunnen tonen.
  const inAiStudio = process.env.DISABLE_HMR === 'true';
  const HOST = process.env.HOST || (inAiStudio ? '0.0.0.0' : '127.0.0.1');
  const localOnly = HOST === '127.0.0.1' || HOST === 'localhost';

  // In AI Studio staat de controle op de herkomst uit, dus daar ook geen apps.
  if (!localOnly || inAiStudio) appsKoppeling.vergrendel();

  // Een andere website in je browser mag Lola niet bedienen. Een gsm op de eigen wifi
  // mag dat wel, maar alleen na koppelen met een code van de pc (zie server/gsm.ts).
  app.use('/api', (req, res, next) => {
    const host = req.headers.host || '';
    const origin = req.headers.origin;
    const foreignHost = localOnly && !/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host);
    const foreignOrigin = !inAiStudio && origin !== undefined && origin.replace(/^https?:\/\//, '') !== host;
    if (foreignHost || foreignOrigin) return res.status(403).json({ error: 'Niet toegestaan vanaf deze plek.' });
    const vanDePc = localOnly || gsm.isLokaalAdres(req.socket.remoteAddress);
    if (!vanDePc && !inAiStudio && tlsActief && !req.secure) {
      return res.status(403).json({ error: `Gebruik https://${lanIp()}:${TLS_POORT} (aanvaard eerst de waarschuwing van je browser).` });
    }
    if (!vanDePc && !inAiStudio && req.path !== '/gsm/koppel' && !gsm.isGeldigeSleutel(gsm.sleutelUitVerzoek(req.headers))) {
      return res.status(401).json({ error: 'Deze gsm is niet gekoppeld. Open /gsm op de gsm en vul de code van de pc in.' });
    }
    next();
  });

  const isPcVerzoek = (req: express.Request) => localOnly || gsm.isLokaalAdres(req.socket.remoteAddress);
  // Alleen op de eigen wifi (HOST niet lokaal). De gsm gebruikt https, zodat ook de
  // microfoon van de gsm-browser werkt; http blijft bestaan voor de pc zelf.
  const lanModus = !localOnly && !inAiStudio;
  const TLS_POORT = Number(process.env.GSM_TLS_PORT) || PORT + 1;
  let tlsActief = false;
  const lanIp = (): string | null => (lanModus ? tls.lanIpv4()[0] ?? null : null);
  const lanAdres = (): string | null => {
    const ip = lanIp();
    return ip ? `http://${ip}:${PORT}` : null;
  };
  const httpsAdres = (): string | null => {
    const ip = lanIp();
    return ip && tlsActief ? `https://${ip}:${TLS_POORT}` : null;
  };
  const koppelAdres = (): string | null => httpsAdres() ?? lanAdres();

  app.use(express.json({ limit: '2mb' }));

  // ── API Routes ──

  app.get('/api/status', async (_req, res) => {
    const sessions = getSessions();
    const activeSessionId = sessions[0]?.id || createSession('Welkom bij Hey Lola', 'Persoonlijk').id;
    const pendingCount = (
      db.prepare("SELECT COUNT(*) as c FROM approvals WHERE status = 'pending'").get() as { c: number }
    ).c;

    const settings = { ...(await verrijkSettings(getSettings())), skills: statusSkills() };
    res.json({
      killSwitch: isKillSwitchActive(),
      aiConfigured: ALLOWED_ENV_KEYS.some(hasKey),
      settings,
      programmas: settings.programmas,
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
      const message = err instanceof Error ? schoon(err.message) : 'Er ging iets mis bij het verwerken van je vraag.';
      res.status(500).json({ error: message });
    }
  });

  app.get('/api/activity', (_req, res) => {
    res.json({ tasks: getRecentTasks(5) });
  });

  app.get('/api/programmas', async (_req, res) => {
    try {
      res.json({ programmas: await taakKoppeling.programmas() });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? schoon(err.message) : 'Programma\'s konden niet worden gelezen.' });
    }
  });

  app.get('/api/taken', (_req, res) => {
    res.json({ taken: taakKoppeling.lijst() });
  });

  app.get('/api/meekijken', (_req, res) => {
    res.json(meekijkenGegevens());
  });

  app.get('/api/skills', (_req, res) => {
    res.json({ skills: lijstSkills() });
  });

  app.post('/api/skills/:id/aan', (req, res) => {
    if (isKillSwitchActive()) {
      return res.status(500).json({ error: 'NOODSTOP is actief. Schakel Hey Lola eerst opnieuw in.' });
    }
    const aan = req.body?.aan;
    if (typeof aan !== 'boolean') {
      return res.status(400).json({ error: 'Zet "aan" op true of false.' });
    }
    const uitkomst = zetSkillAan(req.params.id, aan);
    if (!uitkomst.ok) {
      return res.status(uitkomst.reden === 'onbekend' ? 404 : 400).json({ error: uitkomst.bericht, reden: uitkomst.reden });
    }
    res.json({ skill: uitkomst.skill });
  });

  app.get('/api/apps', (_req, res) => {
    res.json({ apps: appsKoppeling.lijst() });
  });

  app.post('/api/apps', (req, res) => {
    try {
      if (isKillSwitchActive()) {
        return res.status(500).json({ error: 'NOODSTOP is actief. Schakel Hey Lola eerst opnieuw in.' });
      }
      const invoer = req.body?.app && typeof req.body.app === 'object' ? req.body.app : req.body;
      const besluit = appsKoppeling.vraagToevoegen(invoer ?? {});
      if (besluit.soort === 'ongeldig' || besluit.soort === 'nooit' || besluit.soort === 'onbekend') {
        return res.status(400).json({ error: besluit.bericht, ...besluit });
      }
      res.status(201).json(besluit);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? schoon(err.message) : 'App kon niet worden aangevraagd.' });
    }
  });

  app.patch('/api/apps/:id', (req, res) => {
    try {
      if (isKillSwitchActive()) {
        return res.status(500).json({ error: 'NOODSTOP is actief. Schakel Hey Lola eerst opnieuw in.' });
      }
      const invoer = req.body?.app && typeof req.body.app === 'object' ? req.body.app : req.body;
      const besluit = appsKoppeling.vraagWijziging(req.params.id, invoer ?? {});
      if (besluit.soort === 'onbekend') return res.status(404).json({ error: besluit.bericht, ...besluit });
      if (besluit.soort === 'ongeldig' || besluit.soort === 'nooit') {
        return res.status(400).json({ error: besluit.bericht, ...besluit });
      }
      res.status(201).json(besluit);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? schoon(err.message) : 'Wijziging kon niet worden aangevraagd.' });
    }
  });

  app.post('/api/apps/:id/start', (req, res) => {
    if (isKillSwitchActive()) {
      return res.status(500).json({ error: 'NOODSTOP is actief. Schakel Hey Lola eerst opnieuw in.' });
    }
    const uitkomst = appsKoppeling.start(req.params.id, 'klik');
    if (!uitkomst.ok) {
      const status = uitkomst.reden === 'onbekend' ? 404 : 400;
      return res.status(status).json(uitkomst);
    }
    res.json(uitkomst);
  });

  app.post('/api/taken', async (req, res) => {
    try {
      if (isKillSwitchActive()) {
        return res.status(409).json({ error: 'NOODSTOP is actief. Schakel Hey Lola eerst opnieuw in.' });
      }
      const opdracht = typeof req.body?.opdracht === 'string' ? req.body.opdracht.trim() : '';
      const uitvoerder = typeof req.body?.uitvoerder === 'string' ? req.body.uitvoerder : undefined;
      const besluit = await taakKoppeling.maakTaak(opdracht, uitvoerder);
      if (besluit.soort === 'nooit') return res.status(400).json(besluit);
      res.status(201).json(besluit);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? schoon(err.message) : 'Taak kon niet worden gemaakt.' });
    }
  });

  app.post('/api/taken/:id/stop', async (req, res) => {
    try {
      const taak = await taakKoppeling.stopTaak(req.params.id);
      res.json({ ok: true, taak });
    } catch (err) {
      const bericht = err instanceof Error ? schoon(err.message) : 'Taak kon niet worden gestopt.';
      res.status(bericht === 'Taak niet gevonden.' ? 404 : 409).json({ error: bericht });
    }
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
    // Twee klikken mogen geen twee rondes starten: de tweede krijgt nee.
    if (lopendeRondes > 0) {
      return res.status(409).json({ error: 'Er loopt al een ronde. Wacht tot die klaar is.' });
    }
    try {
      const round = await voerRondeUit('handmatig');
      res.json({ ok: true, round, citrep: getCitrepData() });
    } catch (err) {
      const message = err instanceof Error ? schoon(err.message) : 'Citrep-ronde mislukt.';
      res.status(500).json({ error: message });
    }
  });

  app.get('/api/approvals', (_req, res) => {
    res.json({ approvals: getApprovals(), audit: getAuditLogs(30) });
  });

  app.post('/api/approvals/:id/decide', async (req, res) => {
    const id = Number(req.params.id);
    const gekozen = req.body?.decision;
    if (gekozen !== 'approved' && gekozen !== 'rejected') {
      return res.status(400).json({ error: 'Kies "approved" of "rejected".' });
    }
    const decision: 'approved' | 'rejected' = gekozen;

    let taakBesluit: Awaited<ReturnType<typeof taakKoppeling.goedkeur>>;
    try {
      taakBesluit = await taakKoppeling.goedkeur(id, decision);
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? schoon(err.message) : 'Goedkeuring kon niet worden verwerkt.' });
    }
    if (taakBesluit.behandeld) {
      if (!taakBesluit.ok) {
        return res.status(400).json({ error: taakBesluit.reden || 'Goedkeuring geweigerd.', approvals: getApprovals() });
      }
      return res.json({
        ok: true,
        status: decision,
        approvals: getApprovals(),
        taak: taakBesluit.taak,
        bericht: taakBesluit.bericht,
      });
    }
    const appRij = db.prepare('SELECT tool_name FROM approvals WHERE id = ?').get(id) as { tool_name: string } | undefined;
    if (decision === 'approved' && appRij?.tool_name.startsWith('app-') && isKillSwitchActive()) {
      return res.status(409).json({ error: 'NOODSTOP is actief. Schakel Hey Lola eerst opnieuw in.', approvals: getApprovals() });
    }
    const appBesluit = appsKoppeling.goedkeur(id, decision);
    if (appBesluit.behandeld) {
      if (!appBesluit.ok) {
        return res.status(400).json({ error: appBesluit.reden || 'Goedkeuring geweigerd.', approvals: getApprovals() });
      }
      return res.json({
        ok: true,
        status: decision,
        approvals: getApprovals(),
        app: appBesluit.app,
        bericht: appBesluit.bericht,
      });
    }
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
        // Beschadigde stappen mogen de beslissing niet laten crashen: de goedkeuring
        // is dan wel geteld, maar er valt geen stap meer bij te werken.
        try {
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
        } catch {
          console.warn(`Taak ${appr.task_id}: de stappen waren niet leesbaar; alleen de beslissing is bewaard.`);
        }
      }
    }

    appendAudit(
      `approval_${decision}`,
      'gebruiker',
      decision === 'approved' ? 'GOEDGEKEURD' : 'GEWEIGERD',
      `${appr.tool_name}: ${appr.title} (alleen genoteerd; Hey Lola voert nog niets uit)`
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
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Ongeldig AI-id.' });
    }
    const bestaat = db.prepare('SELECT id FROM usage WHERE id = ?').get(id);
    if (!bestaat) {
      return res.status(404).json({ error: 'Deze AI staat niet in de pool.' });
    }

    let gewijzigd = false;
    if (typeof req.body?.enabled === 'boolean') {
      db.prepare('UPDATE usage SET enabled = ?, updated_at = ? WHERE id = ?').run(
        req.body.enabled ? 1 : 0,
        new Date().toISOString(),
        id
      );
      gewijzigd = true;
    }
    if (req.body?.daily_limit !== undefined) {
      const limiet = req.body.daily_limit;
      if (typeof limiet !== 'number' || !Number.isFinite(limiet) || limiet < 10) {
        return res.status(400).json({ error: 'De daglimiet moet een getal van 10 of hoger zijn.' });
      }
      db.prepare('UPDATE usage SET daily_limit = ?, updated_at = ? WHERE id = ?').run(
        Math.round(limiet),
        new Date().toISOString(),
        id
      );
      gewijzigd = true;
    }
    if (!gewijzigd) {
      return res.status(400).json({ error: 'Geen wijziging opgegeven. Stuur "enabled" of "daily_limit".' });
    }
    res.json({ providers: getProviders() });
  });

  app.get('/api/settings', async (_req, res) => {
    try {
      res.json({ settings: await verrijkSettings(getSettings()) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? schoon(err.message) : 'Instellingen konden niet worden gelezen.' });
    }
  });

  app.put('/api/settings', async (req, res) => {
    const gekeurd = keurInstellingen(req.body);
    if (!gekeurd.ok) return res.status(400).json({ error: gekeurd.fout });
    try {
      const updated = await verrijkSettings(saveSettings(gekeurd.waarde));
      taakKoppeling.start();
      res.json({ settings: updated });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? schoon(err.message) : 'Instellingen konden niet worden bewaard.' });
    }
  });

  app.post('/api/autostart', (req, res) => {
    try {
      const enabled = req.body?.enabled === true;
      const autostart = setAutostart(enabled);
      appendAudit('autostart', 'gebruiker', enabled ? 'AAN' : 'UIT', 'Automatisch opstarten met Windows');
      res.json({ autostart });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? schoon(err.message) : 'Automatisch opstarten lukt niet.' });
    }
  });

  app.post('/api/kill-switch', (req, res) => {
    const active = Boolean(req.body?.active);
    setKillSwitch(active);
    if (active) taakKoppeling.stop();
    else taakKoppeling.start();
    res.json({ killSwitch: isKillSwitchActive() });
  });

  // ── Gsm koppelen (stap 10). Code maken en intrekken alleen op de pc; de gsm zelf
  // gebruikt alleen POST /api/gsm/koppel en de pagina /gsm. ──
  app.get('/api/gsm', (req, res) => {
    if (!isPcVerzoek(req)) return res.status(403).json({ error: 'Alleen op de pc.' });
    res.json({ sleutels: gsm.lijstSleutels(), adres: koppelAdres() });
  });

  app.post('/api/gsm/code', (req, res) => {
    if (!isPcVerzoek(req)) return res.status(403).json({ error: 'Alleen op de pc.' });
    const code = gsm.maakCode();
    appendAudit('gsm_code', 'gebruiker', 'OK', 'Koppelcode voor gsm gemaakt');
    res.json({ code, seconden: Math.round(gsm.CODE_GELDIG_MS / 1000), adres: koppelAdres() });
  });

  app.delete('/api/gsm/sleutel/:id', (req, res) => {
    if (!isPcVerzoek(req)) return res.status(403).json({ error: 'Alleen op de pc.' });
    if (!gsm.trekSleutelIn(Number(req.params.id))) {
      return res.status(404).json({ error: 'Deze gsm staat niet in de lijst.' });
    }
    appendAudit('gsm_intrekken', 'gebruiker', 'OK', 'Sleutel van een gsm ingetrokken');
    res.json({ ok: true, sleutels: gsm.lijstSleutels() });
  });

  app.post('/api/gsm/koppel', (req, res) => {
    const uitkomst = gsm.koppel(req.body?.code, req.body?.naam);
    if (!uitkomst.ok) {
      return res.status(uitkomst.soort === 'pauze' ? 429 : 403).json({ error: uitkomst.bericht, soort: uitkomst.soort });
    }
    appendAudit('gsm_koppelen', 'gsm', 'OK', `Gsm gekoppeld: ${uitkomst.naam}`);
    const beveiligd = req.secure ? '; Secure' : '';
    res.setHeader('Set-Cookie', `lola_gsm=${uitkomst.sleutel}; HttpOnly; SameSite=Strict; Path=/${beveiligd}; Max-Age=${365 * 24 * 3600}`);
    res.json({ ok: true, naam: uitkomst.naam });
  });

  app.get('/gsm', (req, res) => {
    if (tlsActief && !req.secure && !isPcVerzoek(req) && httpsAdres()) {
      return res.redirect(302, `${httpsAdres()}/gsm`);
    }
    res.type('html').send(gsm.gsmPagina());
  });

  // ── Vite dev middleware vs production dist ──
  app.use(foutAfhandeling);

  if (process.env.NODE_ENV !== 'production' && !process.argv.includes('--productie')) {
    // Alleen tijdens ontwikkelen: de productieversie heeft Vite niet nodig (en een installer dus ook niet).
    const { createServer: createViteServer } = await import('vite');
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

  taakKoppeling.start();

  let httpsServer: import('node:https').Server | null = null;
  if (lanModus && lanIp()) {
    try {
      const materiaal = await tls.laadOfMaakCertificaat(path.join(DATA_DIR, 'tls'), tls.lanIpv4());
      httpsServer = await tls.startHttps(app, TLS_POORT, HOST, materiaal);
      tlsActief = true;
      console.log(`Gsm met https: ${httpsAdres()}/gsm (eigen certificaat)`);
    } catch (e) {
      console.log(`https voor de gsm startte niet: ${e instanceof Error ? e.message : 'fout'}. De gsm kan alleen via http koppelen.`);
    }
  }

  const server = app.listen(PORT, HOST, () => {
    console.log(`Hey Lola draait op http://${localOnly ? 'localhost' : HOST}:${PORT}`);
    const lan = koppelAdres();
    if (lan) console.log(`Voor een gekoppelde gsm: ${lan}/gsm`);
  });
  server.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`Poort ${PORT} is al in gebruik. Sluit het andere programma of kies een andere poort.`);
    } else {
      console.error(`De server kon niet starten: ${err.message}`);
    }
    taakKoppeling.stop();
    stopAchtergrond();
    process.exit(1);
  });

  process.on('unhandledRejection', (reden) => {
    console.error('Onverwachte fout in de achtergrond:', schoon(reden instanceof Error ? reden.message : String(reden)));
  });

  const sluitAf = () => {
    taakKoppeling.stop();
    stopAchtergrond();
    httpsServer?.close();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2000).unref();
  };
  process.once('SIGINT', sluitAf);
  process.once('SIGTERM', sluitAf);
}

startServer();
