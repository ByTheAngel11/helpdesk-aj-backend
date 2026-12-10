
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BotEngine } from '../../src/modules/bots/domain/BotEngine';
import type { BotNode } from '../../src/modules/bots/domain/BotTypes';

const engine = new BotEngine();

const choiceNode: BotNode = {
  id: 'node-1',
  versionId: 'version-1',
  nodeType: 'CHOICE',
  content: 'Selecciona una opción',
  options: [
    {
      id: 'option-1',
      label: 'Continuar',
      nextNodeId: 'node-2',
      sortOrder: 1
    },
    {
      id: 'option-2',
      label: 'Finalizar',
      nextNodeId: null,
      sortOrder: 2
    }
  ]
};

test('01. Procesar una opción válida', () => {
  const result = engine.process(
    choiceNode,
    { optionId: 'option-1' },
    0
  );

  assert.equal(result.action, 'CONTINUE');
  assert.equal(result.nextNodeId, 'node-2');
  assert.equal(result.invalidAttempts, 0);
});

test('02. Rechazar una opción inválida', () => {
  const result = engine.process(
    choiceNode,
    { optionId: 'invalid-option' },
    0
  );

  assert.equal(result.action, 'INVALID_INPUT');
  assert.equal(result.nextNodeId, choiceNode.id);
  assert.equal(result.invalidAttempts, 1);
});

test('03. Ofrecer agente después de dos intentos inválidos', () => {
  const result = engine.process(
    choiceNode,
    { optionId: 'invalid-option' },
    1
  );

  assert.equal(result.action, 'OFFER_AGENT');
  assert.equal(result.invalidAttempts, 2);
  assert.equal(result.nextNodeId, choiceNode.id);
});

test('04. Reiniciar intentos después de una respuesta válida', () => {
  const result = engine.process(
    choiceNode,
    { optionId: 'option-1' },
    2
  );

  assert.equal(result.action, 'CONTINUE');
  assert.equal(result.invalidAttempts, 0);
});

test('05. Solicitar atención humana', () => {
  const result = engine.process(
    choiceNode,
    { requestAgent: true },
    0
  );

  assert.equal(result.action, 'HANDOFF');
  assert.equal(result.nextNodeId, null);
});

test('06. Finalizar mediante una opción sin destino', () => {
  const result = engine.process(
    choiceNode,
    { optionId: 'option-2' },
    0
  );

  assert.equal(result.action, 'FINISH');
  assert.equal(result.nextNodeId, null);
});

test('07. Procesar un nodo MESSAGE', () => {
  const node: BotNode = {
    ...choiceNode,
    nodeType: 'MESSAGE'
  };

  const result = engine.process(
    node,
    { optionId: 'option-1' },
    0
  );

  assert.equal(result.action, 'CONTINUE');
  assert.equal(result.nextNodeId, 'node-2');
});

const textNode: BotNode = {
  ...choiceNode,
  nodeType: 'TEXT_INPUT',
  content: 'Describe tu solicitud',
  options: [choiceNode.options[0]]
};

test('08. Procesar una entrada de texto válida', () => {
  const result = engine.process(
    textNode,
    { text: 'Necesito ayuda con mi pedido' },
    0
  );

  assert.equal(result.action, 'CONTINUE');
  assert.equal(result.nextNodeId, 'node-2');
});

test('09. Rechazar una entrada de texto vacía', () => {
  const result = engine.process(
    textNode,
    { text: '   ' },
    0
  );

  assert.equal(result.action, 'INVALID_INPUT');
  assert.equal(result.invalidAttempts, 1);
});

test('10. Rechazar texto que supera el límite permitido', () => {
  const result = engine.process(
    textNode,
    { text: 'a'.repeat(1001) },
    0
  );

  assert.equal(result.action, 'INVALID_INPUT');
});

test('11. Procesar un nodo END', () => {
  const node: BotNode = {
    ...choiceNode,
    nodeType: 'END',
    content: 'Gracias por contactarnos',
    options: []
  };

  const result = engine.process(node, {}, 0);

  assert.equal(result.action, 'FINISH');
  assert.equal(result.message, node.content);
  assert.equal(result.nextNodeId, null);
});

test('12. Procesar un nodo HANDOFF', () => {
  const node: BotNode = {
    ...choiceNode,
    nodeType: 'HANDOFF',
    options: []
  };

  const result = engine.process(node, {}, 0);

  assert.equal(result.action, 'HANDOFF');
  assert.equal(result.nextNodeId, null);
});

test('13. Rechazar un nodo TEXT_INPUT mal configurado', () => {
  const node: BotNode = {
    ...textNode,
    options: []
  };

  assert.throws(
    () => engine.process(node, { text: 'Respuesta' }, 0),
    /único destino/
  );
});

test('14. Recognize an option by normalized text', () => {
  const result = engine.process(
    choiceNode,
    { text: 'CONTINUAR' },
    0
  );

  assert.equal(result.action, 'CONTINUE');
  assert.equal(result.nextNodeId, 'node-2');
});

test('15. Recognize a defective product request', () => {
  const node: BotNode = {
    ...choiceNode,
    options: [
      {
        id: 'defective',
        label: 'Producto defectuoso',
        nextNodeId: 'warranty',
        sortOrder: 1
      },
      {
        id: 'return',
        label: 'Solicitar devolución',
        nextNodeId: 'returns',
        sortOrder: 2
      }
    ]
  };

  const result = engine.process(
    node,
    { text: 'Mi producto no funciona' },
    0
  );

  assert.equal(result.action, 'CONTINUE');
  assert.equal(result.nextNodeId, 'warranty');
});

test('16. Reject an unknown message', () => {
  const result = engine.process(
    choiceNode,
    { text: 'Mensaje desconocido' },
    0
  );

  assert.equal(result.action, 'INVALID_INPUT');
});

const intentNode: BotNode = {
  ...choiceNode,
  content: '¿En qué podemos ayudarte?',
  options: [
    {
      id: 'status',
      label: 'Consultar estado del pedido',
      nextNodeId: 'status-node',
      sortOrder: 1
    },
    {
      id: 'delay',
      label: 'Pedido retrasado',
      nextNodeId: 'delay-node',
      sortOrder: 2
    },
    {
      id: 'cancel',
      label: 'Cancelar pedido',
      nextNodeId: 'cancel-node',
      sortOrder: 3
    },
    {
      id: 'return',
      label: 'Solicitar devolución',
      nextNodeId: 'return-node',
      sortOrder: 4
    },
    {
      id: 'warranty',
      label: 'Consultar garantía',
      nextNodeId: 'warranty-node',
      sortOrder: 5
    },
    {
      id: 'damaged',
      label: 'Producto defectuoso',
      nextNodeId: 'damaged-node',
      sortOrder: 6
    },
    {
      id: 'wrong',
      label: 'Producto incorrecto',
      nextNodeId: 'wrong-node',
      sortOrder: 7
    }
  ]
};

const intentCases: Array<[string, string]> = [
  ['¿Dónde está mi pedido?', 'status-node'],
  ['Mi pedido todavía no ha llegado', 'delay-node'],
  ['Quiero cancelar mi pedido', 'cancel-node'],
  ['Quiero devolver mi compra', 'return-node'],
  ['Necesito consultar mi garantía', 'warranty-node'],
  ['Mi producto no funciona', 'damaged-node'],
  ['No es lo que pedí', 'wrong-node']
];

for (const [message, expected] of intentCases) {
  test(`Dirige la intención a ${expected}`, () => {
    const result = engine.process(
      intentNode,
      { text: message },
      0
    );

    assert.equal(result.action, 'CONTINUE');
    assert.equal(result.nextNodeId, expected);
  });
}

test('Permite solicitar un agente desde cualquier pregunta', () => {
  const result = engine.process(
    intentNode,
    { text: 'Quiero hablar con un agente' },
    0
  );

  assert.equal(result.action, 'HANDOFF');
});

test('Permite solicitar un agente desde un nodo de texto', () => {
  const result = engine.process(
    textNode,
    { text: 'Necesito un agente' },
    0
  );

  assert.equal(result.action, 'HANDOFF');
});

test('Respeta los datos solicitados por el nodo actual', () => {
  const result = engine.process(
    textNode,
    { text: 'PED-001' },
    0
  );

  assert.equal(result.action, 'CONTINUE');
  assert.equal(result.nextNodeId, 'node-2');
});

test('No cambia de intención durante la captura de texto', () => {
  const result = engine.process(
    textNode,
    { text: 'Mi producto llegó dañado' },
    0
  );

  assert.equal(result.action, 'CONTINUE');
  assert.equal(result.nextNodeId, 'node-2');
});

test('Solicita aclaración ante intenciones ambiguas', () => {
  const result = engine.process(
    intentNode,
    { text: 'Garantía o devolución' },
    0
  );

  assert.equal(result.action, 'INVALID_INPUT');
});

test('No transfiere por una solicitud humana negada', () => {
  const result = engine.process(
    intentNode,
    { text: 'No quiero hablar con un agente' },
    0
  );

  assert.notEqual(result.action, 'HANDOFF');
});