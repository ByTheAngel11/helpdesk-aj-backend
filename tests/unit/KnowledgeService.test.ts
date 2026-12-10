import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KnowledgeService } from '../../src/modules/knowledge/application/KnowledgeService';
import type { KnowledgeRepository } from '../../src/modules/knowledge/domain/ports/KnowledgeRepository';

test('Rechaza artículos con título demasiado corto', () => {
  const service = new KnowledgeService({} as KnowledgeRepository);
  assert.throws(
    () => service.create({ title: 'AB', content: 'Contenido suficientemente largo para una guía.' }, 'admin'),
    /título/
  );
});

test('Rechaza artículos con contenido demasiado corto', () => {
  const service = new KnowledgeService({} as KnowledgeRepository);
  assert.throws(
    () => service.create({ title: 'Guía válida', content: 'Corto' }, 'admin'),
    /contenido/
  );
});

test('Normaliza título y contenido antes de persistir', async () => {
  let stored: { title: string; content: string } | null = null;
  const repository = {
    create: async (input: { title: string; content: string }) => {
      stored = input;
      return input;
    }
  } as unknown as KnowledgeRepository;
  const service = new KnowledgeService(repository);

  await service.create({
    title: '  Guía de pedidos  ',
    content: '  Esta guía explica cómo consultar un pedido ficticio.  '
  }, 'admin');

  assert.deepEqual(stored, {
    title: 'Guía de pedidos',
    content: 'Esta guía explica cómo consultar un pedido ficticio.'
  });
});
