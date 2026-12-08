import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import { requireSocketActor, SocketAuthError } from './socket-auth';
import { registerConversationRooms } from './conversation-rooms';
import { registerConversationMessages } from './conversation-messages';
import { configureMessagePublisher } from './message-publisher';
import { registerConversationSync } from './conversation-sync';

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

  io.use((socket, next) => {
    requireSocketActor(socket).then(() => next()).catch(error => {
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

  io.on('connection', socket => {
    registerConversationRooms(socket);
    registerConversationMessages(socket);
    registerConversationSync(socket);
  });

  return io;
}
