
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  evaluateSlaMetric
} from '../../src/modules/sla/application/SlaService';

test('No genera alerta antes del 80 %', () => {
  const result = evaluateSlaMetric(79, 100, false, false);

  assert.deepEqual(result, {
    warning: false,
    breach: false
  });
});

test('Genera alerta preventiva al alcanzar el 80 %', () => {
  const result = evaluateSlaMetric(80, 100, false, false);

  assert.deepEqual(result, {
    warning: true,
    breach: false
  });
});

test('No registra incumplimiento al alcanzar exactamente el 100 %', () => {
  const result = evaluateSlaMetric(100, 100, false, false);

  assert.deepEqual(result, {
    warning: true,
    breach: false
  });
});

test('Registra incumplimiento al exceder el objetivo', () => {
  const result = evaluateSlaMetric(101, 100, false, false);

  assert.deepEqual(result, {
    warning: true,
    breach: true
  });
});

test('No repite alertas previamente registradas', () => {
  const result = evaluateSlaMetric(120, 100, true, true);

  assert.deepEqual(result, {
    warning: false,
    breach: false
  });
});

test('Rechaza objetivos SLA inválidos', () => {
  assert.throws(
    () => evaluateSlaMetric(10, 0, false, false),
    /Valores inválidos/
  );
});