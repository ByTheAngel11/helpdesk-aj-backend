
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  calculateBusinessMinutes,
  type BusinessWindow
} from '../../src/modules/sla/domain/business-time';

const windows: BusinessWindow[] = [1, 2, 3, 4, 5].map(weekday => ({
  weekday,
  startMinute: 540,
  endMinute: 1080
}));

const timezone = 'America/Mexico_City';

test('Calcula únicamente los minutos dentro del horario laboral', () => {
  const result = calculateBusinessMinutes(
    new Date('2026-12-07T14:00:00Z'),
    new Date('2026-12-07T21:00:00Z'),
    windows,
    timezone
  );

  assert.equal(result, 360);
});

test('Excluye sábados y domingos', () => {
  const result = calculateBusinessMinutes(
    new Date('2026-12-04T16:00:00Z'),
    new Date('2026-12-07T17:00:00Z'),
    windows,
    timezone
  );

  assert.equal(result, 600);
});

test('No contabiliza minutos fuera del horario laboral', () => {
  const result = calculateBusinessMinutes(
    new Date('2026-12-07T12:00:00Z'),
    new Date('2026-12-07T14:00:00Z'),
    windows,
    timezone
  );

  assert.equal(result, 0);
});

test('Limita el cálculo al objetivo solicitado', () => {
  const result = calculateBusinessMinutes(
    new Date('2026-12-07T15:00:00Z'),
    new Date('2026-12-07T21:00:00Z'),
    windows,
    timezone,
    120
  );

  assert.equal(result, 120);
});
