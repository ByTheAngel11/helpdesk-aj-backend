import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BotAdminService } from '../../src/modules/bots/application/BotAdminService';
import type { BotAdminRepository, BotGraphNodeInput } from '../../src/modules/bots/domain/ports/BotAdminRepository';

const validGraph: BotGraphNodeInput[] = [
  {
    key: 'start',
    nodeType: 'MESSAGE',
    content: 'Bienvenido',
    isStart: true,
    options: [{ key: 'continue', label: 'Continuar', nextKey: 'end', sortOrder: 1 }]
  },
  {
    key: 'end',
    nodeType: 'END',
    content: 'Gracias',
    isStart: false,
    options: []
  }
];

test('Rechaza un flujo con ciclos', async () => {
  const repository = {
    saveDraft: async () => { throw new Error('No debe persistir'); }
  } as unknown as BotAdminRepository;
  const service = new BotAdminService(repository);
  const graph = structuredClone(validGraph);
  graph[1].nodeType = 'CHOICE';
  graph[1].options = [{ key: 'loop', label: 'Regresar', nextKey: 'start', sortOrder: 1 }];

  assert.throws(
    () => service.saveDraft('version-id', graph, 'admin-id'),
    /ciclos/
  );
});

test('Guarda un grafo válido después de validar sus destinos', async () => {
  let saved = false;
  const repository = {
    saveDraft: async (_id: string, nodes: BotGraphNodeInput[]) => {
      saved = nodes.length === 2;
      return { id: 'version-id' };
    }
  } as unknown as BotAdminRepository;
  const service = new BotAdminService(repository);

  await service.saveDraft('version-id', validGraph, 'admin-id');
  assert.equal(saved, true);
});

test('Rechaza un flujo sin nodo inicial único', async () => {
  const repository = {} as BotAdminRepository;
  const service = new BotAdminService(repository);
  const graph = structuredClone(validGraph);
  graph[1].isStart = true;

  assert.throws(
    () => service.saveDraft('version-id', graph, 'admin-id'),
    /exactamente un nodo inicial/
  );
});
