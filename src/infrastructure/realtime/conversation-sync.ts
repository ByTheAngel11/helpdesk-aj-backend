import type { Socket } from 'socket.io';
import { z } from 'zod';
import { ConversationUseCases } from '../../modules/conversations/application/use-cases/ConversationUseCases';
import { ConversationError, type MessagePage } from '../../modules/conversations/domain/ports/ConversationRepository';
import {
  PrismaConversationRepository
} from '../../modules/conversations/adapters/outbound/PrismaConversationRepository';
import { conversationRoom } from './conversation-rooms';
import { requireSocketActor, SocketAuthError } from './socket-auth';

const conversations = new ConversationUseCases(new PrismaConversationRepository());
const syncSchema = z.object({
  conversationId: z.uuid(),
  afterId: z.uuid().optional(),
  limit: z.number().int().min(1).max(100).optional()
}).strict();

type SyncReply =
  | ({ ok: true; conversationId: string } & MessagePage)
  | { ok: false; status: number; error: string };
type SyncAck = (reply: SyncReply) => void;

function errorReply(error: unknown): SyncReply {
  if (error instanceof ConversationError || error instanceof SocketAuthError) {
    return { ok: false, status: error.statusCode, error: error.message };
  }

  console.error('Error al sincronizar la conversación:', error);
  return { ok: false, status: 500, error: 'No se pudo recuperar el historial' };
}

async function synchronize(socket: Socket, payload: unknown): Promise<SyncReply> {
  const parsed = syncSchema.safeParse(payload);
  if (!parsed.success) {
    return { ok: false, status: 400, error: 'Datos inválidos' };
  }

  const { conversationId, afterId, limit = 50 } = parsed.data;
  const room = conversationRoom(conversationId);
  try {
    const actor = await requireSocketActor(socket);
    await conversations.get(conversationId, actor);
    if (!socket.connected) {
      return { ok: false, status: 409, error: 'Conexión cerrada' };
    }

    // Suscribir antes de consultar para recibir también mensajes concurrentes.
    await socket.join(room);
    const page = await conversations.getMessages(conversationId, actor, { afterId, limit });
    const currentActor = await requireSocketActor(socket);
    await conversations.get(conversationId, currentActor);
    return { ok: true, conversationId, ...page };
  } catch (error) {
    // Una sincronización fallida no debe dejar una suscripción activa.
    await socket.leave(room);
    return errorReply(error);
  }
}

export function registerConversationSync(socket: Socket): void {
  socket.on('conversation:sync', (payload: unknown, ack: unknown) => {
    if (typeof ack !== 'function') {
      return;
    }

    void synchronize(socket, payload).then(reply => (ack as SyncAck)(reply));
  });
}
