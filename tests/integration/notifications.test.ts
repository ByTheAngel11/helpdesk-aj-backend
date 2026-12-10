import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  io as createSocketClient,
  type Socket as ClientSocket
} from 'socket.io-client';

import { prisma } from '../../src/infrastructure/database/prisma';
import { app } from '../../src/infrastructure/http/app';
import { createSocketServer } from '../../src/infrastructure/realtime/socket';
import { publishNotificationUpdates } from '../../src/infrastructure/realtime/notification-updates';

const server = createServer(app);
const io = createSocketServer(server);

let baseUrl: string;
let agentCookie: string;
let customerCookie: string;
let agentId: string;

const sockets: ClientSocket[] = [];

async function login(email: string, password: string) {
  const response = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password })
  });

  assert.equal(response.status, 200);

  const cookie = response.headers.get('set-cookie');
  assert.ok(cookie);

  return {
    cookie: cookie.split(';')[0]
  };
}

function connectSocket(cookie?: string): Promise<ClientSocket> {
  return new Promise((resolve, reject) => {
    const socket = createSocketClient(baseUrl, {
      autoConnect: false,
      transports: ['websocket'],
      reconnection: false,
      ...(cookie ? {
        extraHeaders: { Cookie: cookie }
      } : {})
    });

    socket.once('connect', () => {
      sockets.push(socket);
      resolve(socket);
    });

    socket.once('connect_error', error => {
      socket.close();
      reject(error);
    });

    socket.connect();
  });
}

before(async () => {
  const result = await prisma.$queryRaw<
    Array<{ database: string }>
  >`SELECT current_database() AS database`;

  assert.equal(result[0].database, 'helpdeskaj_test');

  await new Promise<void>(resolve => {
    server.listen(0, '127.0.0.1', resolve);
  });

  const address = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;

  const agent = await login(
    'agente@helpdeskaj.test',
    process.env.SEED_AGENT_PASSWORD!
  );

  const customer = await login(
    'cliente@helpdeskaj.test',
    process.env.SEED_CUSTOMER_PASSWORD!
  );

  agentCookie = agent.cookie;
  customerCookie = customer.cookie;

  const session = await fetch(`${baseUrl}/api/auth/me`, {
    headers: { Cookie: agentCookie }
  });

  const data = await session.json();
  agentId = data.user.id;
});

after(async () => {
  for (const socket of sockets) {
    socket.disconnect();
  }

  await new Promise<void>(resolve => {
    io.close(() => resolve());
  });

  await prisma.$disconnect();
});

test('Integración de notificaciones en tiempo real', async t => {

  await t.test('01. Rechazar conexión sin autenticación', async () => {
    await assert.rejects(
      connectSocket(),
      error => {
        const socketError = error as Error & {
          data?: { status?: number }
        };

        assert.equal(socketError.data?.status, 401);
        return true;
      }
    );
  });

  await t.test('02. Conectar usuarios autenticados', async () => {
    const agentSocket = await connectSocket(agentCookie);
    const customerSocket = await connectSocket(customerCookie);

    assert.equal(agentSocket.connected, true);
    assert.equal(customerSocket.connected, true);
  });

  await t.test('03. Notificar exclusivamente al destinatario', async () => {
    const agentSocket = sockets[0];
    const customerSocket = sockets[1];

    let customerEvents = 0;

    customerSocket.on('notifications:changed', () => {
      customerEvents++;
    });

    const notification = await prisma.notification.create({
      data: {
        recipientUserId: agentId,
        type: 'TICKET_ASSIGNED',
        body: 'Notificación de prueba Socket.IO'
      }
    });

    const eventReceived = new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => {
        reject(new Error('No se recibió el evento de notificación'));
      }, 3000);

      agentSocket.once('notifications:changed', () => {
        clearTimeout(timeout);
        resolve();
      });
    });

    await publishNotificationUpdates([agentId]);
    await eventReceived;

    await new Promise(resolve => setTimeout(resolve, 100));

    assert.equal(customerEvents, 0);
    assert.ok(notification.id);
  });

  await t.test('04. Consultar notificación mediante REST', async () => {
    const response = await fetch(`${baseUrl}/api/notifications`, {
      headers: { Cookie: agentCookie }
    });

    assert.equal(response.status, 200);

    const data = await response.json();

    assert.ok(
      data.notifications.some(
        (notification: { body: string }) =>
          notification.body === 'Notificación de prueba Socket.IO'
      )
    );

    assert.ok(data.unreadCount > 0);
  });

  await t.test('05. Marcar notificación como leída', async () => {
    const notification = await prisma.notification.findFirstOrThrow({
      where: {
        recipientUserId: agentId,
        body: 'Notificación de prueba Socket.IO'
      }
    });

    const response = await fetch(
      `${baseUrl}/api/notifications/${notification.id}/read`,
      {
        method: 'PATCH',
        headers: { Cookie: agentCookie }
      }
    );

    assert.equal(response.status, 200);

    const updated = await prisma.notification.findUniqueOrThrow({
      where: { id: notification.id }
    });

    assert.ok(updated.readAt);
  });
});