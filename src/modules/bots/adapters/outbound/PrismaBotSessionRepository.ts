import { Prisma } from '@prisma/client';
import { prisma } from '../../../../infrastructure/database/prisma';

import type {
  ConversationActor
} from '../../../conversations/domain/ports/ConversationRepository';

import {
  BotSessionError,
  type BotSessionRepository,
  type BotSessionState,
  type StartBotSessionInput,
  type SaveBotResultInput
} from '../../domain/ports/BotSessionRepository';

function ownerFilter(
  actor: ConversationActor
): Prisma.ConversationWhereInput {
  if (actor.role === 'CUSTOMER') {
    return { userId: actor.id };
  }

  if (actor.role === 'GUEST') {
    return { guestSessionId: actor.id };
  }

  throw new BotSessionError(
    403,
    'El actor no puede utilizar el bot'
  );
}

async function validateConversation(
  tx: Prisma.TransactionClient,
  conversationId: string,
  actor: ConversationActor
): Promise<void> {
  const conversation = await tx.conversation.findFirst({
    where: {
      id: conversationId,
      ...ownerFilter(actor)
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

  if (actor.role === 'GUEST') {
    const session = await tx.guestSession.findFirst({
      where: {
        id: actor.id,
        revokedAt: null,
        expiresAt: { gt: new Date() }
      },
      select: { id: true }
    });

    if (!session) {
      throw new BotSessionError(
        401,
        'Sesión de invitado inválida'
      );
    }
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

  findActiveSession(
    conversationId: string,
    actor: ConversationActor
  ): Promise<BotSessionState | null> {
    return prisma.botSession.findFirst({
      where: {
        conversationId,
        finishedAt: null,
        conversation: {
          ...ownerFilter(actor),
          attentionState: 'BOT',
          ticketId: null
        }
      },
      orderBy: { createdAt: 'desc' }
    });
  }

  async start(
    input: StartBotSessionInput
  ): Promise<BotSessionState> {
    return transaction(async tx => {
      await validateConversation(
        tx,
        input.conversationId,
        input.actor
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
          invalidAttempts: 0,
          selectedOrderCode: null,
          awaitingOrderSelection: false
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
    return transaction(async tx => {
      const {
        session,
        result,
        actor,
        customerMessage,
        nextNode,
        targetVersionId,
        selectedOrderCode,
        awaitingOrderSelection,
        botMessageOverride
      } = input;

      await validateConversation(
        tx,
        session.conversationId,
        actor
      );

      const current = await tx.botSession.findUnique({
        where: { id: session.id }
      });

      if (
        !current ||
        current.finishedAt ||
        current.conversationId !== session.conversationId ||
        current.versionId !== session.versionId ||
        current.currentNodeId !== session.currentNodeId ||
        current.invalidAttempts !== session.invalidAttempts ||
        current.selectedOrderCode !== session.selectedOrderCode ||
        current.awaitingOrderSelection !== session.awaitingOrderSelection
      ) {
        throw new BotSessionError(
          409,
          'La sesión del bot ha cambiado'
        );
      }

      const finished =
        result.action === 'FINISH' ||
        result.action === 'HANDOFF';

      const versionId =
        targetVersionId ?? session.versionId;

      if (versionId !== session.versionId) {
        if (result.action !== 'CONTINUE') {
          throw new BotSessionError(
            409,
            'Cambio de flujo no válido'
          );
        }

        const targetFlow = await tx.botFlow.findFirst({
          where: {
            isActive: true,
            publishedVersionId: versionId,
            publishedVersion: {
              is: {
                publishedAt: { not: null }
              }
            }
          }
        });

        if (!targetFlow) {
          throw new BotSessionError(
            409,
            'El flujo destino no está disponible'
          );
        }
      }

      if (result.action === 'CONTINUE') {
        if (
          !nextNode ||
          nextNode.id !== result.nextNodeId ||
          nextNode.versionId !== versionId
        ) {
          throw new BotSessionError(
            409,
            'El nodo destino no es válido'
          );
        }

        const validNode = await tx.botNode.findFirst({
          where: {
            id: nextNode.id,
            versionId
          }
        });

        if (!validNode) {
          throw new BotSessionError(
            409,
            'El nodo destino no existe'
          );
        }
      }

      await tx.message.create({
        data: {
          conversationId: session.conversationId,
          senderType: 'CUSTOMER',
          senderUserId:
            actor.role === 'CUSTOMER'
              ? actor.id
              : null,
          body: customerMessage
        }
      });

      const botMessage = botMessageOverride ??
        (
          result.action === 'CONTINUE'
            ? nextNode!.content
            : result.message
        );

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
        where: { id: session.id },
        data: {
          versionId,
          currentNodeId:
            finished ? null : result.nextNodeId,

          invalidAttempts: result.invalidAttempts,

          finishedAt: finished
            ? new Date()
            : null,

          selectedOrderCode:
            selectedOrderCode === undefined
              ? current.selectedOrderCode
              : selectedOrderCode,

          awaitingOrderSelection: finished
            ? false
            : awaitingOrderSelection ??
              current.awaitingOrderSelection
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

  findPendingEscalation(
    conversationId: string,
    actor: ConversationActor
  ): Promise<BotSessionState | null> {
    return prisma.botSession.findFirst({
      where: {
        conversationId,
        finishedAt: { not: null },
        conversation: {
          ...ownerFilter(actor),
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