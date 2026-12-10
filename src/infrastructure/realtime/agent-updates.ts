import type { Server } from 'socket.io';
import { requireSocketActor } from './socket-auth';

let server: Server | undefined;

export function configureAgentUpdates(io: Server): void {
  server = io;
}

export async function publishAgentUpdates(
  userId: string
): Promise<void> {
  if (!server) {
    return;
  }

  const sockets = [...server.sockets.sockets.values()];

  await Promise.allSettled(
    sockets.map(async socket => {
      const actor = await requireSocketActor(socket);

      if (
        socket.connected &&
        (actor.role === 'ADMIN' || actor.id === userId)
      ) {
        socket.emit('agents:changed');
      }
    })
  );
}