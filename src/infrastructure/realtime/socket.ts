import type { Server as HttpServer } from 'node:http';
import { Server, type Socket } from 'socket.io';
import type { ConversationActor } from '../../modules/conversations/domain/ports/ConversationRepository';
import { AgentPresence } from './agent-presence';
import { requireSocketActor, SocketAuthError } from './socket-auth';
import { registerConversationRooms } from './conversation-rooms';
import { registerConversationMessages } from './conversation-messages';
import { configureMessagePublisher } from './message-publisher';
import { registerConversationSync } from './conversation-sync';
import { configureConversationUpdates } from './conversation-updates';
import { configureNotificationUpdates } from './notification-updates';
import { configureAgentUpdates } from './agent-updates';

export function createSocketServer(httpServer: HttpServer): Server {
  const frontendOrigin = process.env.FRONTEND_URL || 'http://localhost:5500';
  const io = new Server(httpServer, {
    cors: {
      origin: frontendOrigin,
      credentials: true
    },
    allowRequest: (req, callback) => {
      const origin = req.headers.origin;
      // Los clientes no navegadores pueden omitir Origin, pero requieren sesión válida.
      callback(null, origin === undefined || origin === frontendOrigin);
    }
  });

  const presence = new AgentPresence();
  const actors = new WeakMap<Socket, ConversationActor>();
  httpServer.once('close', () => presence.stop());

  io.use((socket, next) => {
    requireSocketActor(socket).then(actor => {
      actors.set(socket, actor);
      next();
    }).catch(error => {
      const status = error instanceof SocketAuthError ? error.statusCode : 500;
      if (!(error instanceof SocketAuthError)) {
        console.error('Error al autenticar Socket.IO:', error);
      }

      const connectionError = Object.assign(new Error(
        status === 401 ? 'Sesión inválida o ausente' : 'No se pudo autenticar la conexión'
      ), { data: { status } });
      next(connectionError);
    });
  });

  configureMessagePublisher(io);
  configureConversationUpdates(io);
  configureNotificationUpdates(io);
  configureAgentUpdates(io);

  io.on('connection', socket => {
    const actor = actors.get(socket);
    if (!actor) {
      socket.disconnect(true);
      return;
    }

    presence.track(socket, actor);
    registerConversationRooms(socket);
    registerConversationMessages(socket);
    registerConversationSync(socket);
  });

  return io;
}
