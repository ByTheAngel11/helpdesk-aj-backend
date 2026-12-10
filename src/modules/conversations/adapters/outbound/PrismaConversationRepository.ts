import { Prisma } from '@prisma/client';
import { prisma } from '../../../../infrastructure/database/prisma';
import { encryptEmailPayload } from '../../../../infrastructure/email/email-payload';
import {
  ConversationError,
  type ConversationActor,
  type ConversationRepository,
  type ConversationView,
  type MessagePage,
  type MessagePageInput,
  type MessageView,
  type SendMessageInput,
  type SendMessageResult
} from '../../domain/ports/ConversationRepository';

const conversationView = {
  id: true,
  userId: true,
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
  createdAt: true,
  attachments: {
    select: {
      id: true,
      originalName: true,
      mimeType: true,
      sizeBytes: true,
      createdAt: true
    },
    orderBy: { createdAt: 'asc' }
  }
} satisfies Prisma.MessageSelect;

function conversationScope(actor: ConversationActor): Prisma.ConversationWhereInput {
  switch (actor.role) {
    case 'CUSTOMER':
      return { userId: actor.id };
    case 'GUEST':
      return { guestSessionId: actor.id };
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

const messageConversationView = {
  id: true,
  userId: true,
  guestSessionId: true,
  attentionState: true,
  ticket: {
    select: { id: true, code: true, status: true, assignedAgentId: true }
  }
} satisfies Prisma.ConversationSelect;

type MessageConversation = Prisma.ConversationGetPayload<{
  select: typeof messageConversationView;
}>;

async function loadMessageConversation(
  tx: Prisma.TransactionClient,
  id: string,
  actor: ConversationActor
): Promise<MessageConversation> {
  if (actor.role === 'GUEST') {
    const guest = await tx.guestSession.findFirst({
      where: {
        id: actor.id,
        revokedAt: null,
        expiresAt: { gt: new Date() }
      },
      select: { id: true }
    });
    if (!guest) throw new ConversationError(403, 'Sesión de invitado no autorizada');
  } else {
    const user = await tx.user.findFirst({
      where: { id: actor.id, role: actor.role, isActive: true },
      select: { id: true }
    });
    if (!user) throw new ConversationError(403, 'Cuenta no autorizada');
  }

  const conversation = await tx.conversation.findFirst({
    where: { id, ...conversationScope(actor) },
    select: messageConversationView
  });

  if (!conversation) {
    throw new ConversationError(404, 'Conversación no encontrada');
  }

  if (
    (actor.role === 'AGENT' || actor.role === 'ADMIN') &&
    conversation.ticket?.assignedAgentId !== actor.id
  ) {
    throw new ConversationError(403, 'Solo el responsable puede enviar mensajes');
  }

  return conversation;
}

async function findRepeatedMessage(
  tx: Prisma.TransactionClient,
  id: string,
  actor: ConversationActor,
  input: SendMessageInput
): Promise<MessageView | null> {
  const previous = await tx.message.findFirst({
    where: { conversationId: id, clientMessageId: input.clientMessageId },
    select: messageView
  });

  if (!previous) {
    return null;
  }

  const expectedSenderId = actor.role === 'GUEST' ? null : actor.id;
  if (previous.senderUserId !== expectedSenderId || previous.body !== input.body) {
    throw new ConversationError(409, 'El identificador ya corresponde a otro mensaje');
  }

  return previous;
}

function requireHumanAttention(conversation: MessageConversation): string {
  const ticket = conversation.ticket;
  if (conversation.attentionState !== 'HUMAN' || !ticket?.assignedAgentId || ticket.status === 'RESOLVED') {
    throw new ConversationError(409, 'La conversación no está en atención humana');
  }

  return ticket.id;
}

async function recordFirstResponse(
  tx: Prisma.TransactionClient,
  ticketId: string,
  respondedAt: Date
): Promise<void> {
  const cycle = await tx.slaCycle.findFirst({
    where: { ticketId, resolvedAt: null },
    orderBy: { cycleNumber: 'desc' },
    select: { id: true, firstRespondedAt: true }
  });

  if (!cycle) {
    throw new ConversationError(409, 'El ticket no tiene un ciclo SLA activo');
  }

  if (!cycle.firstRespondedAt) {
    await tx.slaCycle.update({
      where: { id: cycle.id },
      data: { firstRespondedAt: respondedAt }
    });
  }
}

async function queueAgentMessageEmail(
  tx: Prisma.TransactionClient,
  conversation: MessageConversation,
  messageBody: string
): Promise<void> {
  let recipientEmail: string | null = null;

  if (conversation.userId) {
    const customer = await tx.user.findFirst({
      where: {
        id: conversation.userId,
        role: 'CUSTOMER',
        isActive: true
      },
      select: {
        email: true
      }
    });

    recipientEmail = customer?.email ?? null;
  } else if (conversation.guestSessionId) {
    const guest = await tx.guestSession.findFirst({
      where: {
        id: conversation.guestSessionId,
        verifiedAt: { not: null },
        revokedAt: null
      },
      select: {
        email: true
      }
    });

    recipientEmail = guest?.email ?? null;
  }

  if (!recipientEmail || !conversation.ticket) {
    return;
  }

  await tx.emailDelivery.create({
    data: {
      recipientEmail,
      templateType: 'AGENT_MESSAGE',
      payload: encryptEmailPayload({
        ticketCode: conversation.ticket.code,
        messageBody
      }),
      status: 'PENDING'
    }
  });
}

async function persistMessage(
  tx: Prisma.TransactionClient,
  id: string,
  actor: ConversationActor,
  input: SendMessageInput
): Promise<SendMessageResult> {
  const conversation = await loadMessageConversation(tx, id, actor);
  const previous = await findRepeatedMessage(tx, id, actor, input);

  if (previous) {
    return { message: previous, created: false, notificationRecipientIds: [] };
  }

  const ticketId = requireHumanAttention(conversation);
  const senderType = actor.role === 'AGENT' || actor.role === 'ADMIN' ? 'AGENT' : 'CUSTOMER';
  const message = await tx.message.create({
    data: {
      conversationId: id,
      senderUserId: actor.role === 'GUEST' ? null : actor.id,
      senderType,
      ...input
    },
    select: messageView
  });

  const notificationRecipientIds: string[] = [];
  if (senderType === 'AGENT') {
    await recordFirstResponse(tx, ticketId, message.createdAt);
    if (conversation.userId) {
      notificationRecipientIds.push(conversation.userId);
    }
    await queueAgentMessageEmail(
      tx,
      conversation,
      message.body
    );
  } else if (conversation.ticket?.assignedAgentId) {
    notificationRecipientIds.push(conversation.ticket.assignedAgentId);
  }

  for (const recipientUserId of notificationRecipientIds) {
    await tx.notification.create({
      data: {
        recipientUserId,
        ticketId,
        type: senderType === 'AGENT' ? 'AGENT_MESSAGE' : 'CUSTOMER_MESSAGE',
        body: senderType === 'AGENT'
          ? `Hay una nueva respuesta en el ticket ${conversation.ticket?.code ?? ticketId}`
          : `El cliente envió un mensaje en el ticket ${conversation.ticket?.code ?? ticketId}`,
        dedupeKey: `message:${message.id}:${recipientUserId}`
      }
    });
  }

  await tx.conversation.update({
    where: { id },
    data: { updatedAt: message.createdAt }
  });

  return { message, created: true, notificationRecipientIds };
}

export class PrismaConversationRepository implements ConversationRepository {
  create(actor: ConversationActor): Promise<ConversationView> {
    if (actor.role !== 'CUSTOMER' && actor.role !== 'GUEST') {
      throw new ConversationError(403, 'Solo un cliente puede iniciar una conversación');
    }
    return prisma.conversation.create({
      data: {
        userId: actor.role === 'CUSTOMER' ? actor.id : null,
        guestSessionId: actor.role === 'GUEST' ? actor.id : null,
        attentionState: 'BOT'
      },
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

      if (actor.role === 'GUEST') {
        const guest = await tx.guestSession.findFirst({
          where: {
            id: actor.id,
            verifiedAt: { not: null },
            revokedAt: null,
            expiresAt: { gt: new Date() }
          },
          select: { id: true }
        });
        if (!guest) {
          throw new ConversationError(403, 'Verifica tu correo para recuperar el historial');
        }
      }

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

  async sendMessage(id: string, actor: ConversationActor, input: SendMessageInput): Promise<SendMessageResult> {
    try {
      return await prisma.$transaction(async tx => {
        // Compartir el bloqueo con las transferencias y cambios de estado del ticket.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(52314, 1)`;
        return persistMessage(tx, id, actor, input);
      }, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        timeout: 20000
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && ['P2034', 'P2002'].includes(error.code)) {
        throw new ConversationError(409, 'Conflicto de envío. Reintenta con el mismo identificador');
      }

      throw error;
    }
  }
}