import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  IntentDetector,
  type BotIntent
} from '../../src/modules/bots/domain/IntentDetector';

const detector = new IntentDetector();

const cases: Array<[string, BotIntent]> = [
  ['¿Dónde está mi pedido?', 'ORDER_STATUS'],
  ['Mi pedido todavía no ha llegado', 'ORDER_DELAY'],
  ['Quiero cancelar mi pedido', 'ORDER_CANCEL'],
  ['Quiero devolver mi producto', 'RETURN_REQUEST'],
  ['Quiero consultar la garantía', 'WARRANTY'],
  ['Mi producto llegó dañado', 'DAMAGED_PRODUCT'],
  ['Me llegó un producto equivocado', 'WRONG_PRODUCT'],
  ['Quiero hablar con un agente', 'HUMAN_SUPPORT'],
  ['Buenos días', 'GREETING'],
  ['Sí, de acuerdo', 'AFFIRMATIVE'],
  ['No me sirvió', 'NEGATIVE'],
  ['Muchas gracias', 'THANKS'],
  ['Hasta luego', 'GOODBYE'],
  ['Continuar', 'CONTINUE'],
  ['Volver al menú', 'BACK_TO_MENU']
];

for (const [message, expected] of cases) {
  test(`Detecta ${expected}`, () => {
    assert.equal(
      detector.detect(message)?.intent,
      expected
    );
  });
}

test('Rechaza mensajes desconocidos', () => {
  assert.equal(detector.detect('asdfgh'), null);
});

test('Rechaza mensajes vacíos', () => {
  assert.equal(detector.detect(''), null);
});

test('Rechaza intenciones ambiguas', () => {
  assert.equal(
    detector.detect('Garantía o devolución'),
    null
  );
});

test('Reconoce intenciones sin importar los acentos', () => {
  assert.equal(
    detector.detect('GARANTÍA')?.intent,
    'WARRANTY'
  );
});

test('Detecta únicamente intenciones de negocio', () => {
  assert.equal(
    detector.detect('Hola', 'BUSINESS'),
    null
  );
});

test('Detecta únicamente intenciones conversacionales', () => {
  assert.equal(
    detector.detect('Garantía', 'CONVERSATIONAL'),
    null
  );
});

test('Reconoce respuestas negativas dentro del contexto', () => {
  assert.equal(
    detector.detect(
      'No me sirvió',
      'CONVERSATIONAL'
    )?.intent,
    'NEGATIVE'
  );
});

test('No confunde un número de pedido con una intención', () => {
  assert.equal(
    detector.detect('PED-001'),
    null
  );
});

test('Rechaza mensajes demasiado largos', () => {
  assert.equal(
    detector.detect('a'.repeat(1001)),
    null
  );
});

test('Prioriza pedidos retrasados sobre respuestas negativas', () => {
  assert.equal(
    detector.detect('Mi pedido todavía no ha llegado')?.intent,
    'ORDER_DELAY'
  );
});

test('Prioriza productos dañados sobre respuestas negativas', () => {
  assert.equal(
    detector.detect('Mi producto no funciona')?.intent,
    'DAMAGED_PRODUCT'
  );
});

test('Prioriza consultas sobre saludos', () => {
  assert.equal(
    detector.detect('Hola, quiero consultar mi garantía')?.intent,
    'WARRANTY'
  );
});

test('Conserva las respuestas negativas independientes', () => {
  assert.equal(
    detector.detect('Todavía no')?.intent,
    'NEGATIVE'
  );
});

test('Detecta consultas sobre horarios', () => {
  assert.equal(
    detector.detect('¿Cuál es su horario de atención?')?.intent,
    'SUPPORT_HOURS'
  );
});

test('Detecta seguimiento de tickets', () => {
  assert.equal(
    detector.detect('Quiero saber el estado de mi ticket')?.intent,
    'TICKET_STATUS'
  );
});