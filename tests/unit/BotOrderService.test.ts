import { test } from 'node:test';
import assert from 'node:assert/strict';

import { BotOrderService } from '../../src/modules/bots/application/BotOrderService';
import { OrderService } from '../../src/modules/orders/application/OrderService';

import type {
  OrderRepository
} from '../../src/modules/orders/domain/ports/OrderRepository';

const order = {
  code: 'PED-DEMO-001',
  simulatedStatus: 'Enviado',
  createdAt: new Date(),
  items: [
    {
      quantity: 1,
      product: {
        name: 'Teclado mecánico'
      }
    }
  ]
};

const customer = {
  id: 'customer-1',
  role: 'CUSTOMER' as const
};

function createService(orders: unknown[]) {
  const repository: OrderRepository = {
    async listProducts() {
      return [];
    },

    async listForActor() {
      return orders;
    },

    async findByCodeForActor() {
      return null;
    }
  };

  return new BotOrderService(
    new OrderService(repository)
  );
}

test('Consulta automáticamente un pedido único', async () => {
  const service = createService([order]);

  const result = await service.list(customer);

  assert.equal(
    result.selectedOrderCode,
    'PED-DEMO-001'
  );

  assert.equal(
    result.awaitingOrderSelection,
    false
  );

  assert.match(result.message, /Enviado/);
  assert.match(result.message, /Teclado mecánico/);
});

test('Solicita selección cuando existen varios pedidos', async () => {
  const service = createService([
    order,
    {
      ...order,
      code: 'PED-DEMO-002'
    }
  ]);

  const result = await service.list(customer);

  assert.equal(
    result.awaitingOrderSelection,
    true
  );

  assert.match(result.message, /PED-DEMO-001/);
  assert.match(result.message, /PED-DEMO-002/);
});

test('Permite seleccionar un pedido autorizado', async () => {
  const service = createService([order]);

  const result = await service.select(
    customer,
    'PED-DEMO-001'
  );

  assert.equal(
    result.selectedOrderCode,
    'PED-DEMO-001'
  );

  assert.equal(
    result.awaitingOrderSelection,
    false
  );
});

test('Rechaza pedidos que no pertenecen al listado autorizado', async () => {
  const service = createService([order]);

  const result = await service.select(
    customer,
    'PED-AJENO-001'
  );

  assert.equal(result.selectedOrderCode, null);
  assert.equal(result.awaitingOrderSelection, true);
});

test('Informa cuando no existen pedidos', async () => {
  const service = createService([]);

  const result = await service.list(customer);

  assert.equal(result.selectedOrderCode, null);
  assert.match(result.message, /No encontré pedidos/);
});

test('Solicita verificación a invitados', async () => {
  const service = createService([order]);

  const result = await service.list({
    id: 'guest-1',
    role: 'GUEST',
    email: 'guest@example.com',
    verified: false
  });

  assert.equal(result.selectedOrderCode, null);
  assert.match(result.message, /verificar tu correo/);
});

test('Permite consultar pedidos a invitados verificados', async () => {
  const service = createService([order]);

  const result = await service.list({
    id: 'guest-1',
    role: 'GUEST',
    email: 'guest@example.com',
    verified: true
  });

  assert.equal(
    result.selectedOrderCode,
    'PED-DEMO-001'
  );
});

test('Permite seleccionar códigos en minúsculas', async () => {
  const service = createService([order]);

  const result = await service.select(
    customer,
    'ped-demo-001'
  );

  assert.equal(
    result.selectedOrderCode,
    'PED-DEMO-001'
  );
});