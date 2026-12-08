import { Prisma } from '@prisma/client';
import { prisma } from '../../../../infrastructure/database/prisma';
import {
  ConversationError,
  type ConversationActor,
  type ConversationRepository,
  type ConversationView,
  type MessagePage,
  type MessagePageInput
} from '../../domain/ports/ConversationRepository';

const conversationView = {
  id: true,
  userId: true,
  guestSessionId: true,
  ticketId: true,
  attentionState: true,
  createdAt: true,
  updatedAt: true
} satisfies Prisma.ConversationSelect;

const messageView = {
  id: true,
  conversationId: true,
  senderType: true,
  senderUserId: true,
  body: true,
  clientMessageId: true,
  createdAt: true
} satisfies Prisma.MessageSelect;

function conversationScope(actor: ConversationActor): Prisma.ConversationWhereInput {
  switch (actor.role) {
    case 'CUSTOMER':
      return { userId: actor.id };
    case 'AGENT':
      return { ticket: { is: { assignedAgentId: actor.id } } };
    case 'ADMIN':
      return { ticketId: { not: null } };
    default:
      throw new ConversationError(403, 'Sin permisos');
  }
}

async function messageCursor(
  tx: Prisma.TransactionClient,
  conversationId: string,
  afterId?: string
): Promise<Pick<Prisma.MessageFindManyArgs, 'cursor' | 'skip'>> {
  if (!afterId) {
    return {};
  }

  const anchor = await tx.message.findFirst({
    where: { id: afterId, conversationId },
    select: { id: true }
  });

  if (!anchor) {
    throw new ConversationError(400, 'Cursor de mensajes inválido');
  }

  return { cursor: { id: anchor.id }, skip: 1 };
}

export class PrismaConversationRepository implements ConversationRepository {
  create(customerId: string): Promise<ConversationView> {
    return prisma.conversation.create({
      data: { userId: customerId, attentionState: 'BOT' },
      select: conversationView
    });
  }

  list(actor: ConversationActor): Promise<ConversationView[]> {
    return prisma.conversation.findMany({
      where: conversationScope(actor),
      select: conversationView,
      orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }]
    });
  }

  get(id: string, actor: ConversationActor): Promise<ConversationView | null> {
    return prisma.conversation.findFirst({
      where: { id, ...conversationScope(actor) },
      select: conversationView
    });
  }

  getMessages(id: string, actor: ConversationActor, page: MessagePageInput): Promise<MessagePage> {
    return prisma.$transaction(async tx => {
      const conversation = await tx.conversation.findFirst({
        where: { id, ...conversationScope(actor) },
        select: { id: true }
      });

      if (!conversation) {
        throw new ConversationError(404, 'Conversación no encontrada');
      }

      const cursor = await messageCursor(tx, id, page.afterId);
      const rows = await tx.message.findMany({
        where: { conversationId: id },
        ...cursor,
        select: messageView,
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: page.limit + 1
      });

      const messages = rows.slice(0, page.limit);
      return {
        messages,
        nextAfterId: rows.length > page.limit ? messages.at(-1)?.id ?? null : null
      };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }
}
