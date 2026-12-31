import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

// Eigen tijdelijke database, nooit data/lola.db. Geen sleutels: meekijken heeft geen AI nodig.
process.env.LOLA_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'lola-meekijken-'));
process.env.GEMINI_API_KEY = '';
process.env.GROQ_API_KEY = '';
process.env.OPENROUTER_API_KEY = '';

const { handleChatTurn, herkenWorkflowVraag } = await import('../server/lola.ts');

test('de twee vragen worden herkend, ook met het waakwoord ervoor', () => {
  for (const v of ['Wie doet wat?', 'Hey Lola, wie doet wat?', 'Wie werkt waaraan?']) {
    assert.equal(herkenWorkflowVraag(v), 'wie', v);
  }
  for (const v of ['Waar wacht je op?', 'waar wacht u op', 'Hey Lola waar wacht je op?']) {
    assert.equal(herkenWorkflowVraag(v), 'waar', v);
  }
  for (const v of ['Wat is 2+2?', 'Wie is de baas?', 'Vertel een grap over wachten']) {
    assert.equal(herkenWorkflowVraag(v), null, v);
  }
});

test('zonder AI: "Hey Lola, wie doet wat?" antwoordt uit de tabel', async () => {
  const antwoord = await handleChatTurn('sessie-meekijk', 'Hey Lola, wie doet wat?');
  assert.equal(antwoord.assistantMessage.source_model, 'Lola');
  assert.match(antwoord.assistantMessage.content, /Er wacht niets op jouw ja/);
  assert.equal(antwoord.pendingApprovalId, null);
});
