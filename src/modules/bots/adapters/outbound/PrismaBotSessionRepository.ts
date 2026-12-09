
import { Prisma } from '@prisma/client';
import { prisma } from '../../../../infrastructure/database/prisma';

import {
  BotSessionError,
  type BotSessionRepository,
  type BotSessionState,
  type StartBotSessionInput,
  type SaveBotResultInput
} from '../../domain/ports/BotSessionRepository';

async function validateConversation(
  tx: Prisma.TransactionClient,
  conversationId: string,
  customerId: string
): Promise<void> {
  const conversation = await tx.conversation.findFirst({
    where: {
      id: conversationId,
      userId: customerId
    }
  });

  if (!conversation) {
    throw new BotSessionError(
      404,
      'Conversación no encontrada'
    );
  }

  if (
    conversation.attentionState !== 'BOT' ||
    conversation.ticketId !== null
  ) {
    throw new BotSessionError(
      409,
      'La conversación no está disponible para el bot'
    );
  }
}

async function transaction<T>(
  operation: (tx: Prisma.TransactionClient) => Promise<T>
): Promise<T> {
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      return await prisma.$transaction(operation, {
        isolationLevel:
          Prisma.TransactionIsolationLevel.Serializable,
        timeout: 20000
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2034' &&
        attempt < 3
      ) {
        continue;
      }

      throw error;
    }
  }

  throw new BotSessionError(
    503,
    'No fue posible completar la operación'
  );
}

export class PrismaBotSessionRepository
  implements BotSessionRepository {

  async findActiveSession(
    conversationId: string,
    customerId: string
  ): Promise<BotSessionState | null> {
    return prisma.botSession.findFirst({
      where: {
        conversationId,
        finishedAt: null,
        conversation: {
          userId: customerId,
          attentionState: 'BOT',
          ticketId: null
        }
      },
      orderBy: {
        createdAt: 'desc'
      }
    });
  }

  async start(
    input: StartBotSessionInput
  ): Promise<BotSessionState> {
    return transaction(async (tx) => {
      await validateConversation(
        tx,
        input.conversationId,
        input.customerId
      );

      const existing = await tx.botSession.findFirst({
        where: {
          conversationId: input.conversationId
        }
      });

      if (existing) {
        throw new BotSessionError(
          409,
          'La conversación ya tiene una sesión del bot'
        );
      }

      const node = await tx.botNode.findFirst({
        where: {
          id: input.node.id,
          versionId: input.node.versionId,
          isStart: true
        }
      });

      if (!node) {
        throw new BotSessionError(
          409,
          'El nodo inicial del flujo no es válido'
        );
      }

      const session = await tx.botSession.create({
        data: {
          conversationId: input.conversationId,
          versionId: node.versionId,
          currentNodeId: node.id,
          invalidAttempts: 0
        }
      });

      await tx.message.create({
        data: {
          conversationId: input.conversationId,
          senderType: 'BOT',
          body: node.content
        }
      });

      return session;
    });
  }

  async saveResult(
    input: SaveBotResultInput
  ): Promise<BotSessionState> {
    return transaction(async (tx) => {
      const {
        session,
        result,
        customerId,
        customerMessage,
        nextNode
      } = input;

      await validateConversation(
        tx,
        session.conversationId,
        customerId
      );

      const current = await tx.botSession.findUnique({
        where: {
          id: session.id
        }
      });

      if (
        !current ||
        current.finishedAt ||
        current.conversationId !== session.conversationId ||
        current.versionId !== session.versionId ||
        current.currentNodeId !== session.currentNodeId ||
        current.invalidAttempts !== session.invalidAttempts
      ) {
        throw new BotSessionError(
          409,
          'La sesión del bot ha cambiado'
        );
      }

      const finished =
        result.action === 'FINISH' ||
        result.action === 'HANDOFF';

      if (result.action === 'CONTINUE') {
        if (
          !nextNode ||
          nextNode.id !== result.nextNodeId ||
          nextNode.versionId !== session.versionId
        ) {
          throw new BotSessionError(
            409,
            'El nodo destino no es válido'
          );
        }
      }

      await tx.message.create({
        data: {
          conversationId: session.conversationId,
          senderType: 'CUSTOMER',
          senderUserId: customerId,
          body: customerMessage
        }
      });

      const botMessage =
        result.action === 'CONTINUE'
          ? nextNode!.content
          : result.message;

      if (botMessage) {
        await tx.message.create({
          data: {
            conversationId: session.conversationId,
            senderType: 'BOT',
            body: botMessage
          }
        });
      }

      const updated = await tx.botSession.update({
        where: {
          id: session.id
        },
        data: {
          currentNodeId: finished
            ? null
            : result.nextNodeId,
          invalidAttempts: result.invalidAttempts,
          finishedAt: finished ? new Date() : null
        }
      });

      if (result.action === 'FINISH') {
        await tx.conversation.update({
          where: {
            id: session.conversationId
          },
          data: {
            attentionState: 'FINISHED'
          }
        });
      }

      return updated;
    });
  }

  async findPendingEscalation(
  conversationId: string,
  customerId: string
): Promise<BotSessionState | null> {
  return prisma.botSession.findFirst({
    where: {
      conversationId,
      finishedAt: { not: null },
      conversation: {
        userId: customerId,
        attentionState: 'BOT',
        ticketId: null
      }
    },
    orderBy: {
      createdAt: 'desc'
    }
  });
}
}
