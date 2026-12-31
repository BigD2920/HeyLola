import assert from 'node:assert/strict';
import { test } from 'node:test';
import { maakKaartketen, isWorkflowStep, isTaskRecord } from '../src/kaartketen';

test('isWorkflowStep valideert correct en weigert ontbrekende durationMs of ongeldige waarden', () => {
  const validStep = {
    id: 's1',
    column: 'Jij',
    who: 'Gebruiker',
    status: 'done',
    durationMs: 150,
    tokens: 10,
    inputSummary: 'in',
    outputSummary: 'uit',
    timestamp: '2026-12-31T12:00:00.000Z',
  };

  assert.equal(isWorkflowStep(validStep), true);
  assert.equal(isWorkflowStep(null), false);
  assert.equal(isWorkflowStep({}), false);

  const missingDuration = { ...validStep };
  delete (missingDuration as any).durationMs;
  assert.equal(isWorkflowStep(missingDuration), false);

  assert.equal(isWorkflowStep({ ...validStep, durationMs: '150' }), false);
  assert.equal(isWorkflowStep({ ...validStep, durationMs: NaN }), false);
});

test('maakKaartketen handelt lege of ongeldige invoer correct af ([], {}, null, undefined)', () => {
  assert.deepEqual(maakKaartketen([]), []);
  assert.deepEqual(maakKaartketen({}), []);
  assert.deepEqual(maakKaartketen(null), []);
  assert.deepEqual(maakKaartketen(undefined), []);
  assert.deepEqual(maakKaartketen('invalid'), []);
});

test('maakKaartketen ondersteunt een single TaskRecord', () => {
  const singleTask = {
    id: 1,
    session_id: 'sess-1',
    title: 'Test Taak',
    route_type: 'simple',
    status: 'done',
    steps: [
      {
        id: 's1',
        column: 'Jij',
        who: 'Gebruiker',
        status: 'done',
        durationMs: 200,
        tokens: 5,
        inputSummary: 'test',
        outputSummary: 'ok',
        timestamp: '2026-12-31T12:00:00.000Z',
      },
    ],
    created_at: '2026-12-31T12:00:00.000Z',
    updated_at: '2026-12-31T12:00:00.000Z',
  };

  const kaarten = maakKaartketen(singleTask);
  assert.equal(kaarten.length, 1);
  assert.equal(kaarten[0].stap, 'Jij');
  assert.equal(kaarten[0].ai, 'Gebruiker');
  assert.equal(kaarten[0].stand, 'done');
  assert.equal(kaarten[0].durationMs, 200);
});

test('maakKaartketen slaat null-elementen of ongeldige stappen over zonder te crashen', () => {
  const validStep = {
    id: 's1',
    column: 'Router',
    who: 'Lola',
    status: 'done',
    durationMs: 100,
    tokens: 2,
    inputSummary: 'in',
    outputSummary: 'uit',
    timestamp: '2026-12-31T12:01:00.000Z',
  };

  const messyTasks = [
    null,
    undefined,
    {
      id: 1,
      title: 'Rommelige taak',
      steps: [validStep, null, undefined, { invalid: true }, { ...validStep, durationMs: undefined }],
    },
    [1, 2, 3],
  ];

  const kaarten = maakKaartketen(messyTasks);
  assert.equal(kaarten.length, 1);
  assert.equal(kaarten[0].stap, 'Router');
  assert.equal(kaarten[0].ai, 'Lola');
  assert.equal(kaarten[0].durationMs, 100);
});
