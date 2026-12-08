import type { Socket } from 'socket.io';
import { z } from 'zod';
import { ConversationUseCases } from '../../modules/conversations/application/use-cases/ConversationUseCases';
import {
  ConversationError,
  type SendMessageResult
} from '../../modules/conversations/domain/ports/ConversationRepository';
import {
  PrismaConversationRepository
} from '../../modules/conversations/adapters/outbound/PrismaConversationRepository';
import { requireSocketActor, SocketAuthError } from './socket-auth';
import { publishConversationMessage } from './message-publisher';

const conversations = new ConversationUseCases(new PrismaConversationRepository());
const messageSchema = z.object({
  conversationId: z.uuid(),
  body: z.string().trim().min(1).max(5000),
  clientMessageId: z.string().trim().min(1).max(100)
}).strict();

type MessageReply =
  | ({ ok: true } & SendMessageResult)
  | { ok: false; status: number; error: string };
type MessageAck = (reply: MessageReply) => void;

function errorReply(error: unknown): MessageReply {
  if (error instanceof ConversationError || error instanceof SocketAuthError) {
    return { ok: false, status: error.statusCode, error: error.message };
  }

  console.error('Error al enviar mensaje por Socket.IO:', error);
  return { ok: false, status: 500, error: 'No se pudo registrar el mensaje' };
}

async function sendMessage(socket: Socket, payload: unknown): Promise<MessageReply> {
  try {
    const actor = await requireSocketActor(socket);
    const parsed = messageSchema.safeParse(payload);
    if (!parsed.success) {
      return { ok: false, status: 400, error: 'Datos inválidos' };
    }

    const { conversationId, ...input } = parsed.data;
    const result = await conversations.sendMessage(conversationId, actor, input);
    if (result.created) {
      await publishConversationMessage(result.message);
    }

    return { ok: true, ...result };
  } catch (error) {
    return errorReply(error);
  }
}

export function registerConversationMessages(socket: Socket): void {
  socket.on('message:send', (payload: unknown, ack: unknown) => {
    if (typeof ack !== 'function') {
      return;
    }

    void sendMessage(socket, payload).then(reply => (ack as MessageAck)(reply));
  });
}
