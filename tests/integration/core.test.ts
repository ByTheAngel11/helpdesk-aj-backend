
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { prisma } from '../../src/infrastructure/database/prisma';
import { app } from '../../src/infrastructure/http/app';

const server = createServer(app);

let baseUrl: string;
let customerCookie: string;
let agentCookie: string;
let adminCookie: string;
let agentId: string;
let categoryId: string;
let ticketId: string;

const ticketIds: string[] = [];

async function request(
  method: string,
  path: string,
  cookie?: string,
  body?: object
) {
  const headers: Record<string, string> = {};

  if (cookie) {
    headers.Cookie = cookie;
  }

  if (body) {
    headers['Content-Type'] = 'application/json';
  }

  return fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined
  });
}

async function login(email: string, password: string) {
  const response = await request(
    'POST',
    '/api/auth/login',
    undefined,
    { email, password }
  );

  assert.equal(response.status, 200);

  const cookie = response.headers.get('set-cookie');

  assert.ok(cookie);

  const { user } = await response.json();

  return {
    cookie: cookie.split(';')[0],
    user
  };
}

async function createTicket(title: string) {
  return request('POST', '/api/tickets', customerCookie, {
    categoryId,
    title,
    description: 'Solicitud generada mediante pruebas automatizadas.'
  });
}

before(async () => {
  const result = await prisma.$queryRaw<
    Array<{ database: string }>
  >`SELECT current_database() AS database`;

  assert.equal(result[0].database, 'helpdeskaj_test');

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });

  const address = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  await new Promise<void>((resolve) => {
    server.close(() => resolve());
  });

  await prisma.$disconnect();
});

test('Integración de las funcionalidades principales', async (t) => {
  await t.test('01. Servidor disponible', async () => {
    const response = await request('GET', '/health');
    assert.equal(response.status, 200);
  });

  await t.test('02. Políticas SLA correctas', async () => {
    const expected = {
      LOW: [1440, 4320],
      MEDIUM: [480, 1440],
      HIGH: [120, 480],
      CRITICAL: [30, 240]
    };

    const policies = await prisma.slaPolicy.findMany();

    assert.equal(policies.length, 4);

    for (const policy of policies) {
      assert.equal(policy.isActive, true);

      assert.deepEqual(
        [
          policy.firstResponseMinutes,
          policy.resolutionMinutes
        ],
        expected[policy.priority]
      );
    }
  });

  await t.test('03. Solicitud sin sesión rechazada', async () => {
    const response = await request('GET', '/api/auth/me');
    assert.equal(response.status, 401);
  });

  await t.test('04. Credenciales incorrectas rechazadas', async () => {
    const response = await request(
      'POST',
      '/api/auth/login',
      undefined,
      {
        email: 'cliente@helpdeskaj.test',
        password: 'Incorrecta'
      }
    );

    assert.equal(response.status, 401);
  });

  await t.test('05. Autenticación de cliente', async () => {
    const session = await login(
      'cliente@helpdeskaj.test',
      process.env.SEED_CUSTOMER_PASSWORD!
    );

    customerCookie = session.cookie;
    assert.equal(session.user.role, 'CUSTOMER');
  });

  await t.test('06. Autenticación de agente', async () => {
    const session = await login(
      'agente@helpdeskaj.test',
      process.env.SEED_AGENT_PASSWORD!
    );

    agentCookie = session.cookie;
    agentId = session.user.id;

    assert.equal(session.user.role, 'AGENT');
  });

  await t.test('07. Autenticación de administrador', async () => {
    const session = await login(
      'admin@helpdeskaj.test',
      process.env.SEED_ADMIN_PASSWORD!
    );

    adminCookie = session.cookie;

    assert.equal(session.user.role, 'ADMIN');
  });

  await t.test('08. Cliente sin permisos administrativos', async () => {
    const response = await request(
      'GET',
      '/api/users',
      customerCookie
    );

    assert.equal(response.status, 403);
  });

  await t.test('09. Categoría disponible', async () => {
    const response = await request(
      'GET',
      '/api/tickets/categories',
      customerCookie
    );

    assert.equal(response.status, 200);

    const category = await prisma.ticketCategory.findUnique({
      where: { name: 'Contacto con agente' }
    });

    assert.ok(category);
    assert.equal(category.isActive, true);

    categoryId = category.id;
  });

  await t.test('10. Rechazar política SLA desactivada', async () => {
    await prisma.slaPolicy.update({
      where: { priority: 'MEDIUM' },
      data: { isActive: false }
    });

    try {
      const response = await createTicket('Prueba SLA inactivo');
      assert.equal(response.status, 409);
    } finally {
      await prisma.slaPolicy.update({
        where: { priority: 'MEDIUM' },
        data: { isActive: true }
      });
    }
  });

  await t.test('11. Crear seis tickets válidos', async () => {
    for (let i = 1; i <= 6; i++) {
      const response = await createTicket(`Ticket de prueba ${i}`);

      assert.equal(response.status, 201);

      const { ticket } = await response.json();

      assert.ok(ticket.id);
      assert.equal(ticket.status, 'OPEN');

      ticketIds.push(ticket.id);
    }

    ticketId = ticketIds[0];
  });

  await t.test('12. Creación del ciclo SLA', async () => {
    const cycle = await prisma.slaCycle.findFirstOrThrow({
      where: { ticketId }
    });

    assert.equal(cycle.cycleNumber, 1);
    assert.equal(cycle.firstResponseTargetMinutes, 480);
    assert.equal(cycle.resolutionTargetMinutes, 1440);
    assert.equal(cycle.firstRespondedAt, null);
  });

  await t.test('13. Activar disponibilidad del agente', async () => {
    const response = await request(
      'PATCH',
      '/api/agents/me/availability',
      agentCookie,
      { availability: 'AVAILABLE' }
    );

    assert.equal(response.status, 200);
  });

  await t.test('14. Capacidad máxima de cinco tickets', async () => {
    const response = await request(
      'POST',
      '/api/agents/dispatch',
      adminCookie,
      {}
    );

    assert.equal(response.status, 200);

    const assigned = await prisma.ticket.findMany({
      where: {
        assignedAgentId: agentId,
        status: { in: ['OPEN', 'IN_PROGRESS'] }
      }
    });

    assert.equal(assigned.length, 5);

    const waiting = await prisma.ticket.count({
      where: {
        assignedAgentId: null,
        status: 'OPEN'
      }
    });

    assert.equal(waiting, 1);

    ticketId = assigned[0].id;
  });

  await t.test('15. Iniciar atención', async () => {
    const response = await request(
      'PATCH',
      `/api/tickets/${ticketId}/start`,
      agentCookie
    );

    assert.equal(response.status, 200);

    const { ticket } = await response.json();

    assert.equal(ticket.status, 'IN_PROGRESS');
  });

  await t.test('16. Rechazar solución demasiado corta', async () => {
    const response = await request(
      'PATCH',
      `/api/tickets/${ticketId}/resolve`,
      agentCookie,
      { resolutionText: 'Corta' }
    );

    assert.equal(response.status, 400);
  });

  await t.test('17. Resolver ticket', async () => {
    const response = await request(
      'PATCH',
      `/api/tickets/${ticketId}/resolve`,
      agentCookie,
      { resolutionText: 'Solicitud atendida correctamente.' }
    );

    assert.equal(response.status, 200);

    const { ticket } = await response.json();

    assert.equal(ticket.status, 'RESOLVED');
    assert.ok(ticket.resolvedAt);
  });

  await t.test('18. Cierre del ciclo SLA', async () => {
    const cycle = await prisma.slaCycle.findFirstOrThrow({
      where: {
        ticketId,
        cycleNumber: 1
      }
    });

    assert.ok(cycle.resolvedAt);
  });

  await t.test('19. Reabrir ticket como cliente', async () => {
    const response = await request(
      'PATCH',
      `/api/tickets/${ticketId}/reopen`,
      customerCookie,
      { reason: 'El problema se presentó nuevamente.' }
    );

    assert.equal(response.status, 200);

    const { ticket } = await response.json();

    assert.equal(ticket.status, 'OPEN');
  });

  await t.test('20. Nuevo ciclo SLA al reabrir', async () => {
    const cycles = await prisma.slaCycle.findMany({
      where: { ticketId },
      orderBy: { cycleNumber: 'asc' }
    });

    assert.equal(cycles.length, 2);
    assert.equal(cycles[1].cycleNumber, 2);
    assert.equal(cycles[1].resolvedAt, null);
    assert.equal(cycles[1].firstRespondedAt, null);
  });

  await t.test('21. Auditoría del ciclo de vida', async () => {
    const logs = await prisma.auditLog.findMany({
      where: {
        entityId: ticketId,
        entityType: 'TICKET'
      }
    });

    const actions = logs.map((log) => log.action);

    assert.ok(actions.includes('STARTED'));
    assert.ok(actions.includes('RESOLVED'));
    assert.ok(actions.includes('REOPENED'));
  });

  await t.test('22. Cerrar sesión', async () => {
    const response = await request(
      'POST',
      '/api/auth/logout',
      customerCookie
    );

    assert.equal(response.status, 204);

    const session = await request(
      'GET',
      '/api/auth/me',
      customerCookie
    );

    assert.equal(session.status, 401);
  });
});
