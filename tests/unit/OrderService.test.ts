import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OrderService } from '../../src/modules/orders/application/OrderService';
import type { OrderRepository } from '../../src/modules/orders/domain/ports/OrderRepository';

test('Bloquea consultas de pedidos de invitados sin verificar', async () => {
  let called = false;
  const repository = {
    listForActor: async () => { called = true; return []; }
  } as unknown as OrderRepository;
  const service = new OrderService(repository);

  assert.throws(
    () => service.list({ id: 'guest-1', role: 'GUEST', email: 'guest@example.test', verified: false }),
    /Verifica tu correo/
  );
  assert.equal(called, false);
});

test('Permite consultar pedidos después de verificar el correo', async () => {
  const expected = [{ code: 'PED-DEMO-001' }];
  const repository = {
    listForActor: async () => expected
  } as unknown as OrderRepository;
  const service = new OrderService(repository);

  assert.deepEqual(
    await service.list({ id: 'guest-1', role: 'GUEST', email: 'guest@example.test', verified: true }),
    expected
  );
});
