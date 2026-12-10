import { prisma } from '../../../infrastructure/database/prisma';

import { IntentDetector } from '../domain/IntentDetector';

import type {
  ConversationActor
} from '../../conversations/domain/ports/ConversationRepository';

import { TicketUseCases } from '../../tickets/application/use-cases/TicketUseCases';

import { PrismaTicketRepository } from '../../tickets/adapters/outbound/PrismaTicketRepository';

import { agentService } from '../../agents/application/AgentService';

import { BotSessionError } from '../domain/ports/BotSessionRepository';

const INTENT_CATEGORIES: Record<string, string> = {
  ORDER_STATUS: 'Consulta de pedido',
  ORDER_DELAY: 'Consulta de pedido',
  ORDER_CANCEL: 'Consulta de pedido',
  RETURN_REQUEST: 'Devoluciones y garantías',
  WARRANTY: 'Devoluciones y garantías',
  DAMAGED_PRODUCT: 'Producto dañado',
  WRONG_PRODUCT: 'Devoluciones y garantías',
  HUMAN_SUPPORT: 'Contacto con agente'
};

export class BotEscalationService {
  private readonly detector = new IntentDetector();

  private readonly tickets = new TicketUseCases(
    new PrismaTicketRepository()
  );

  async findExisting(
    conversationId: string,
    actor: ConversationActor
  ) {
    const conversation = await prisma.conversation.findFirst({
      where: {
        id: conversationId,
        ...this.ownerFilter(actor)
      },
      select: {
        attentionState: true,
        ticket: {
          select: {
            id: true,
            code: true,
            assignedAgentId: true
          }
        }
      }
    });

    if (!conversation?.ticket) {
      return null;
    }

    return {
      ticketId: conversation.ticket.id,
      ticketCode: conversation.ticket.code,
      assignedAgentId:
        conversation.ticket.assignedAgentId,
      attentionState: conversation.attentionState
    };
  }

  async escalate(
    conversationId: string,
    actor: ConversationActor,
    selectedOrderCode: string | null
  ) {
    const existing = await this.findExisting(
      conversationId,
      actor
    );

    if (existing) {
      return existing;
    }

    const conversation = await prisma.conversation.findFirst({
      where: {
        id: conversationId,
        ...this.ownerFilter(actor)
      },
      select: {
        id: true,
        attentionState: true,
        messages: {
          where: {
            senderType: 'CUSTOMER'
          },
          orderBy: [
            { createdAt: 'desc' },
            { id: 'desc' }
          ],
          take: 30,
          select: {
            body: true
          }
        }
      }
    });

    if (
      !conversation ||
      conversation.attentionState !== 'BOT'
    ) {
      throw new BotSessionError(
        409,
        'La conversación no permite escalamiento'
      );
    }

    const messages = conversation.messages
      .map(message => message.body);

    const categoryName =
      this.resolveCategory(messages);

    const orderId = await this.resolveOrderId(
      actor,
      selectedOrderCode
    );

    const categories =
      await this.tickets.listCategories();

    let category = categories.find(item =>
      item.name === categoryName &&
      (!item.requiresOrder || Boolean(orderId))
    );

    if (!category) {
      category = categories.find(item =>
        item.name === 'Contacto con agente' &&
        !item.requiresOrder
      );
    }

    if (!category) {
      throw new BotSessionError(
        409,
        'No existe una categoría disponible para atención humana'
      );
    }

    const description = [
      'Solicitud transferida automáticamente por el asistente.',
      `Motivo identificado: ${categoryName}.`,
      ...(orderId && selectedOrderCode
        ? [`Pedido relacionado: ${selectedOrderCode}.`]
        : []),
      'Mensajes del cliente:',
      ...messages.reverse()
    ].join('\n\n').slice(0, 5000);

    const result = await this.tickets.escalate({
      conversationId,
      categoryId: category.id,
      title: `Atención solicitada: ${categoryName}`,
      description,
      orderId,
      ...(actor.role === 'CUSTOMER'
        ? { customerId: actor.id }
        : { guestSessionId: actor.id })
    });

    try {
      await agentService.dispatch();
    } catch (error) {
      console.error(
        'Asignación automática pendiente:',
        error
      );
    }

    const updated = await this.findExisting(
      conversationId,
      actor
    );

    return updated ?? {
      ticketId: result.ticket.id,
      ticketCode: result.ticket.code,
      assignedAgentId: result.ticket.assignedAgentId,
      attentionState: 'WAITING_AGENT' as const
    };
  }

  private resolveCategory(
    messages: string[]
  ): string {
    for (const message of messages) {
      const detected = this.detector.detect(
        message,
        'BUSINESS'
      );

      if (
        detected &&
        detected.intent !== 'HUMAN_SUPPORT' &&
        INTENT_CATEGORIES[detected.intent]
      ) {
        return INTENT_CATEGORIES[detected.intent];
      }
    }

    return 'Contacto con agente';
  }

  private ownerFilter(actor: ConversationActor) {
    if (actor.role === 'CUSTOMER') {
      return { userId: actor.id };
    }

    if (actor.role === 'GUEST') {
      return {
        guestSessionId: actor.id,
        guestSession: {
          is: {
            revokedAt: null,
            expiresAt: { gt: new Date() }
          }
        }
      };
    }

    throw new BotSessionError(
      403,
      'El usuario no puede utilizar el bot'
    );
  }

  private async resolveOrderId(
    actor: ConversationActor,
    code: string | null
  ): Promise<string | undefined> {
    if (!code) {
      return undefined;
    }

    if (actor.role === 'CUSTOMER') {
      const order = await prisma.order.findFirst({
        where: {
          code,
          customerUserId: actor.id
        },
        select: {
          id: true
        }
      });

      return order?.id;
    }

    if (actor.role === 'GUEST') {
      const guest = await prisma.guestSession.findFirst({
        where: {
          id: actor.id,
          revokedAt: null,
          expiresAt: { gt: new Date() }
        },
        select: {
          email: true,
          verifiedAt: true
        }
      });

      if (!guest?.verifiedAt || !guest.email) {
        return undefined;
      }

      const order = await prisma.order.findFirst({
        where: {
          code,
          customer: {
            email: guest.email
          }
        },
        select: {
          id: true
        }
      });

      return order?.id;
    }

    return undefined;
  }
}