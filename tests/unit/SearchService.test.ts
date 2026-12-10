import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SearchService } from '../../src/modules/search/application/SearchService';
import type { SearchAccessRepository, SearchEnginePort } from '../../src/modules/search/domain/ports/SearchPorts';

test('Rechaza consultas fuera del rango permitido', async () => {
  const service = new SearchService({} as SearchEnginePort, {} as SearchAccessRepository);
  await assert.rejects(
    () => service.search('x', { id: 'customer-1', role: 'CUSTOMER' }),
    /entre 2 y 200/
  );
});

test('Revalida en PostgreSQL los resultados devueltos por el índice', async () => {
  const checked: string[][] = [];
  const engine = {
    searchIds: async (index: string) => index.includes('tickets')
      ? ['ticket-1']
      : index.includes('knowledge')
        ? ['article-1']
        : ['conversation-1']
  } as unknown as SearchEnginePort;
  const access = {
    findAuthorizedTickets: async (ids: string[]) => { checked.push(ids); return [{ id: ids[0] }]; },
    findActiveKnowledge: async (ids: string[]) => { checked.push(ids); return [{ id: ids[0] }]; },
    findAuthorizedConversations: async (ids: string[]) => { checked.push(ids); return [{ id: ids[0] }]; }
  } as unknown as SearchAccessRepository;
  const service = new SearchService(engine, access);

  const result = await service.search('pedido', { id: 'customer-1', role: 'CUSTOMER' });

  assert.deepEqual(checked, [['ticket-1'], ['article-1'], ['conversation-1']]);
  assert.equal((result.tickets[0] as { id: string }).id, 'ticket-1');
  assert.equal((result.articles[0] as { id: string }).id, 'article-1');
  assert.equal((result.conversations[0] as { id: string }).id, 'conversation-1');
});

test('Devuelve error de servicio cuando Elasticsearch no responde', async () => {
  const engine = {
    searchIds: async () => { throw new Error('offline'); }
  } as unknown as SearchEnginePort;
  const service = new SearchService(engine, {} as SearchAccessRepository);

  await assert.rejects(
    () => service.search('pedido', { id: 'customer-1', role: 'CUSTOMER' }),
    /no está disponible/
  );
});
