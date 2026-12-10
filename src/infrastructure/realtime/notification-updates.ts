import type { Server } from 'socket.io';

import {
  requireSocketActor
} from './socket-auth';

let server: Server | undefined;

export function configureNotificationUpdates(
  io: Server
): void {
  server = io;
}

export async function publishNotificationUpdates(
  recipientUserIds: string[]
): Promise<void> {
  if (!server || recipientUserIds.length === 0) {
    return;
  }

  try {
    const recipients = new Set(recipientUserIds);

    const sockets = [
      ...server.sockets.sockets.values()
    ];

    await Promise.allSettled(
      sockets.map(async socket => {
        const actor = await requireSocketActor(socket);

        if (
          socket.connected &&
          recipients.has(actor.id)
        ) {
          socket.emit('notifications:changed');
        }
      })
    );
  } catch (error) {
    console.error(
      'Error al publicar notificaciones:',
      error
    );
  }
}