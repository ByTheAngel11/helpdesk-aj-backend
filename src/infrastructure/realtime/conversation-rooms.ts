import type { Socket } from 'socket.io';
import { z } from 'zod';
import { ConversationUseCases } from '../../modules/conversations/application/use-cases/ConversationUseCases';
import { ConversationError } from '../../modules/conversations/domain/ports/ConversationRepository';
import {
  PrismaConversationRepository
} from '../../modules/conversations/adapters/outbound/PrismaConversationRepository';
import { requireSocketActor, SocketAuthError } from './socket-auth';

const conversations = new ConversationUseCases(new PrismaConversationRepository());
const roomSchema = z.object({ conversationId: z.uuid() }).strict();

type RoomReply =
  | { ok: true; conversationId: string }
  | { ok: false; status: number; error: string };
type RoomAck = (reply: RoomReply) => void;
type RoomAction = 'join' | 'leave';

export function conversationRoom(id: string): string {
  return `conversation:${id}`;
}

function errorReply(error: unknown): RoomReply {
  if (error instanceof ConversationError || error instanceof SocketAuthError) {
    return { ok: false, status: error.statusCode, error: error.message };
  }

  console.error('Error al gestionar una sala de conversación:', error);
  return { ok: false, status: 500, error: 'No se pudo completar la operación' };
}

async function changeRoom(socket: Socket, payload: unknown, action: RoomAction): Promise<RoomReply> {
  try {
    const actor = await requireSocketActor(socket);
    const parsed = roomSchema.safeParse(payload);
    if (!parsed.success) {
      return { ok: false, status: 400, error: 'Datos inválidos' };
    }

    const { conversationId } = parsed.data;
    const room = conversationRoom(conversationId);
    if (action === 'join') {
      // Reutilizar los mismos permisos de lectura que en HTTP.
      await conversations.get(conversationId, actor);
      if (!socket.connected) {
        return { ok: false, status: 409, error: 'Conexión cerrada' };
      }
      await socket.join(room);
    } else {
      // Salir de una sala no requiere conservar acceso al recurso.
      await socket.leave(room);
    }

    return { ok: true, conversationId };
  } catch (error) {
    return errorReply(error);
  }
}

function registerRoomEvent(socket: Socket, action: RoomAction): void {
  socket.on(`conversation:${action}`, (payload: unknown, ack: unknown) => {
    if (typeof ack !== 'function') {
      return;
    }

    void changeRoom(socket, payload, action).then(reply => (ack as RoomAck)(reply));
  });
}

export function registerConversationRooms(socket: Socket): void {
  registerRoomEvent(socket, 'join');
  registerRoomEvent(socket, 'leave');
}
