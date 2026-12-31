import test from 'node:test';
import assert from 'node:assert/strict';
import {
  WORKFLOW_WEERGAVE_OPTIES,
  beschrijfStapVoorSchermlezer,
  echteStappen,
  heeftAnimatie,
  normaliseerWorkflowWeergave,
  tijdlijnRijen,
  weergaveTabLabel,
} from '../src/workflow-weergave.ts';
import type { WorkflowStep } from '../src/types.ts';

function maakStap(deel: Partial<WorkflowStep> = {}): WorkflowStep {
  return {
    id: 's1',
    column: 'Router',
    label: 'Vraag beoordeeld',
    who: 'Lola (router)',
    status: 'done',
    inputSummary: 'in',
    outputSummary: 'uit',
    durationMs: 42,
    tokens: 10,
    timestamp: '2026-12-31T06:00:00.000Z',
    ...deel,
  };
}

test('normaliseerWorkflowWeergave accepteert de drie weergaven en valt veilig terug op kaartketen', () => {
  assert.equal(normaliseerWorkflowWeergave('kaartketen'), 'kaartketen');
  assert.equal(normaliseerWorkflowWeergave('cirkel'), 'cirkel');
  assert.equal(normaliseerWorkflowWeergave('tijdlijn'), 'tijdlijn');
  assert.equal(normaliseerWorkflowWeergave('onbekend'), 'kaartketen');
  assert.equal(normaliseerWorkflowWeergave(undefined), 'kaartketen');
  assert.equal(normaliseerWorkflowWeergave(null), 'kaartketen');
});

test('echteStappen toont alleen stappen die echt gebeurd zijn, zonder lege of overgeslagen kolommen', () => {
  const stappen = echteStappen([
    maakStap({ id: '1', column: 'Jij', who: 'Jij', label: 'Vraag gesteld', status: 'done' }),
    maakStap({ id: '2', column: 'Antwoord', who: 'Gemini', label: 'Antwoord klaar', status: 'done' }),
    maakStap({ id: '3', column: 'Controle', who: '   ', label: '   ', status: 'waiting' }),
  ]);
  assert.equal(stappen.length, 2);
  assert.deepEqual(
    stappen.map((s) => [s.column, s.who, s.status]),
    [
      ['Jij', 'Jij', 'done'],
      ['Antwoord', 'Gemini', 'done'],
    ]
  );
  assert.deepEqual(echteStappen([]), []);
  assert.deepEqual(echteStappen(null), []);
});

test('beschrijfStapVoorSchermlezer maakt een duidelijke Nederlandse lijstbeschrijving met echte AI en status', () => {
  const tekst = beschrijfStapVoorSchermlezer(
    maakStap({ column: 'Werkers', who: 'Kilo', label: 'Test gedraaid', status: 'busy', durationMs: 120 }),
    1,
    3
  );
  assert.match(tekst, /Stap 2 van 3/);
  assert.match(tekst, /Werkers/);
  assert.match(tekst, /Kilo/);
  assert.match(tekst, /Test gedraaid/);
  assert.match(tekst, /Bezig/);
  assert.match(tekst, /120 ms/);
});

test('heeftAnimatie zet animatie volledig uit wanneer Minder beweging aan staat', () => {
  assert.equal(heeftAnimatie('busy', false), true);
  assert.equal(heeftAnimatie('busy', true), false);
  assert.equal(heeftAnimatie('done', false), false);
  assert.equal(heeftAnimatie('error', false), false);
  assert.equal(heeftAnimatie('approval', true), false);
});

test('WORKFLOW_WEERGAVE_OPTIES bevat de drie weergaven met kaartketen en tijdlijn actief', () => {
  assert.deepEqual(
    WORKFLOW_WEERGAVE_OPTIES.map((o) => o.id),
    ['kaartketen', 'cirkel', 'tijdlijn']
  );
  assert.equal(WORKFLOW_WEERGAVE_OPTIES.find((o) => o.id === 'kaartketen')?.beschikbaar, true);
  assert.equal(WORKFLOW_WEERGAVE_OPTIES.find((o) => o.id === 'tijdlijn')?.beschikbaar, true);
});

test('tijdlijnRijen berekent relatieve duur alleen voor echte stappen zonder lege rijen', () => {
  const rijen = tijdlijnRijen([
    maakStap({ id: '1', column: 'Router', who: 'Lola', label: 'Route gekozen', durationMs: 100 }),
    maakStap({ id: '2', column: 'Werkers', who: 'Kilo', label: 'Code geschreven', durationMs: 300 }),
    maakStap({ id: '3', column: 'Controle', who: '', label: '', durationMs: 50 }),
  ]);
  assert.equal(rijen.length, 2);
  assert.equal(rijen[0].aandeelPct, 25);
  assert.equal(rijen[1].aandeelPct, 75);
  assert.equal(rijen[0].totaalMs, 400);
  assert.deepEqual(tijdlijnRijen([]), []);
});

test('weergaveTabLabel geeft het juiste Nederlandse tablabel terug', () => {
  assert.equal(weergaveTabLabel('kaartketen'), 'Kaartketen');
  assert.equal(weergaveTabLabel('tijdlijn'), 'Tijdlijn');
  assert.equal(weergaveTabLabel('cirkel'), 'Cirkel');
});
