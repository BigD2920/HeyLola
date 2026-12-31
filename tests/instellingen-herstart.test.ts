import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const ROOT = path.resolve(import.meta.dirname, '..');
const TSX = path.join(ROOT, 'node_modules/tsx/dist/cli.mjs');
const running: ChildProcess[] = [];
after(() => running.forEach((c) => c.kill()));

async function freePort(): Promise<number> {
  const s = http.createServer();
  await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok));
  const { port } = s.address() as AddressInfo;
  await new Promise((ok) => s.close(ok));
  return port;
}

async function startLola(env: Record<string, string>, dataDir: string) {
  const port = await freePort();
  const child = spawn(process.execPath, [TSX, 'server.ts', '--productie'], {
    cwd: ROOT,
    env: {
      ...process.env,
      GEMINI_API_KEY: '',
      GROQ_API_KEY: '',
      OPENROUTER_API_KEY: '',
      HOST: '',
      DISABLE_HMR: '',
      PORT: String(port),
      LOLA_DATA_DIR: dataDir,
      ...env,
    },
  });
  running.push(child);
  const url = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(`${url}/api/status`);
      if (r.ok) break;
    } catch {
      // Server start nog op
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  return {
    url,
    stop: async () => {
      if (child.exitCode !== null) return;
      await new Promise<void>((ok) => {
        child.once('exit', () => ok());
        child.kill();
        setTimeout(() => ok(), 3000).unref();
      });
    },
  };
}

test('elke instelling blijft na herstarten bewaard, zonder De Softwarefabriek en zonder sleutels naar buiten', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-instellingen-'));
  const nepWerkmap = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-werkmap-'));
  const nepGemini = 'AIzaSyTestGeheim1234567890';
  const nepGroq = 'gsk_TestGeheimGroq9876543210';

  const eerste = await startLola(
    { GEMINI_API_KEY: nepGemini, GROQ_API_KEY: nepGroq },
    dataDir
  );

  try {
    const gewenst = {
      theme: 'minimal-dark',
      reducedMotion: true,
      showMascot: false,
      voiceSpeed: 1.25,
      voiceId: 'nl-BE-TestStem',
      pauseMs: 1800,
      wakeWordEnabled: true,
      ttsEnabled: false,
      citrepBackground: true,
      language: 'nl-NL',
      activeProject: 'TestProject',
      projects: ['Persoonlijk', 'TestProject'],
      managerInstelling: { enabled: true, dagMaximum: 7 },
      werkmap: nepWerkmap,
      programmas: [
        { id: 'kilo', commando: 'kilo-custom', model: 'free-v2', aan: true },
        { id: 'opencode', commando: 'opencode-custom', model: 'free-v3', aan: false },
      ],
    };

    const putRes = await fetch(`${eerste.url}/api/settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(gewenst),
    });
    assert.equal(putRes.status, 200);
    const putBody = await putRes.text();
    assert.equal(putBody.includes(nepGemini), false, 'GEMINI_API_KEY mag nooit in /api/settings staan');
    assert.equal(putBody.includes(nepGroq), false, 'GROQ_API_KEY mag nooit in /api/settings staan');
  } finally {
    await eerste.stop();
  }

  // Herstart op dezelfde gegevensmap (zonder enige Softwarefabriek-koppeling).
  const tweede = await startLola(
    { GEMINI_API_KEY: nepGemini, GROQ_API_KEY: nepGroq },
    dataDir
  );

  try {
    const statusRes = await fetch(`${tweede.url}/api/status`);
    assert.equal(statusRes.status, 200);
    const statusText = await statusRes.text();
    assert.equal(statusText.includes(nepGemini), false, 'GEMINI_API_KEY mag nooit in /api/status staan');
    assert.equal(statusText.includes(nepGroq), false, 'GROQ_API_KEY mag nooit in /api/status staan');

    const getRes = await fetch(`${tweede.url}/api/settings`);
    assert.equal(getRes.status, 200);
    const { settings } = (await getRes.json()) as { settings: Record<string, unknown> };

    assert.equal(settings.theme, 'minimal-dark');
    assert.equal(settings.reducedMotion, true);
    assert.equal(settings.showMascot, false);
    assert.equal(settings.voiceSpeed, 1.25);
    assert.equal(settings.voiceId, 'nl-BE-TestStem');
    assert.equal(settings.pauseMs, 1800);
    assert.equal(settings.wakeWordEnabled, true);
    assert.equal(settings.ttsEnabled, false);
    assert.equal(settings.citrepBackground, true);
    assert.equal(settings.language, 'nl-NL');
    assert.equal(settings.activeProject, 'TestProject');
    assert.deepEqual(settings.projects, ['Persoonlijk', 'TestProject']);
    assert.deepEqual(settings.managerInstelling, { enabled: true, dagMaximum: 7 });
    assert.equal(settings.werkmap, path.resolve(nepWerkmap));

    const programmas = settings.programmas as Array<{ id: string; commando: string; model: string; aan: boolean }>;
    const kilo = programmas.find((p) => p.id === 'kilo');
    const opencode = programmas.find((p) => p.id === 'opencode');
    assert.equal(kilo?.commando, 'kilo-custom');
    assert.equal(kilo?.model, 'free-v2');
    assert.equal(kilo?.aan, true);
    assert.equal(opencode?.commando, 'opencode-custom');
    assert.equal(opencode?.model, 'free-v3');
    assert.equal(opencode?.aan, false);
  } finally {
    await tweede.stop();
    for (const map of [dataDir, nepWerkmap]) {
      try {
        fs.rmSync(map, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
      } catch {
        // Windows kan lola.db heel kort vasthouden na child.kill()
      }
    }
  }
});
