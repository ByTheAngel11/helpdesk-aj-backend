import type { Server, Socket } from 'socket.io';
import { ConversationUseCases } from '../../modules/conversations/application/use-cases/ConversationUseCases';
import { ConversationError, type MessageView } from '../../modules/conversations/domain/ports/ConversationRepository';
import {
  PrismaConversationRepository
} from '../../modules/conversations/adapters/outbound/PrismaConversationRepository';
import { conversationRoom } from './conversation-rooms';
import { requireSocketActor, SocketAuthError } from './socket-auth';

const conversations = new ConversationUseCases(new PrismaConversationRepository());
let server: Server | undefined;

export function configureMessagePublisher(io: Server): void {
  server = io;
}

async function deliver(socket: Socket, room: string, message: MessageView): Promise<void> {
  try {
    const actor = await requireSocketActor(socket);
    await conversations.get(message.conversationId, actor);

    if (socket.connected && socket.rooms.has(room)) {
      socket.emit('message:new', { message });
    }
  } catch (error) {
    if (error instanceof SocketAuthError || error instanceof ConversationError) {
      await socket.leave(room);
      return;
    }

    // No entregar datos si no se pudo comprobar la autorización.
    console.error('Error al validar destinatario del mensaje:', error);
  }
}

export async function publishConversationMessage(message: MessageView): Promise<void> {
  if (!server) {
    return;
  }

  try {
    const namespace = server.sockets;
    const room = conversationRoom(message.conversationId);
    const members = [...(namespace.adapter.rooms.get(room) ?? [])];
    const deliveries = members.map(async id => {
      const socket = namespace.sockets.get(id);
      if (socket) {
        await deliver(socket, room, message);
      }
    });

    await Promise.allSettled(deliveries);
  } catch (error) {
    // Un fallo de entrega no invalida un mensaje ya persistido.
    console.error('Error al distribuir el mensaje:', error);
  }
}
