import { randomUUID } from 'node:crypto';
import { AttentionState, Prisma, TicketStatus } from '@prisma/client';
import { prisma } from '../../../../infrastructure/database/prisma';
import type { CreateTicketInput, TicketRepository, FindDuplicateTicketsInput, DuplicateTicket } from '../../domain/ports/TicketRepository';

export class TicketDomainError extends Error {
  constructor(public readonly statusCode: number, message: string) { super(message); }
}

const ticketView = {
  id: true,
  code: true,
  title: true,
  description: true,
  status: true,
  priority: true,
  createdAt: true,
  updatedAt: true,
  assignedAgentId: true,
  resolutionText: true,
  resolvedAt: true,
  category: {
    select: {
      id: true,
      name: true
    }
  },
  orderId: true,
  conversation: {
    select: {
      id: true,
      userId: true,
      attentionState: true
    }
  }
} satisfies Prisma.TicketSelect;

export class PrismaTicketRepository implements TicketRepository {
  listCategories() {
    return prisma.ticketCategory.findMany({
      where: { isActive: true },
      select: { id: true, name: true, requiresOrder: true, defaultPriority: true },
      orderBy: { name: 'asc' }
    });
    
  }

async create(input: CreateTicketInput) {
  return prisma.$transaction(async (tx) => {
    const isManual = input.actorUserId !== undefined;

    if (isManual) {
      await this.validateManualCustomer(tx, input.customerId);
    }

    const category = await tx.ticketCategory.findUnique({
      where: { id: input.categoryId }
    });

    if (!category?.isActive) {
      throw new TicketDomainError(404, 'Categoría no disponible');
    }

    if (category.requiresOrder && !input.orderId) {
      throw new TicketDomainError(
        isManual ? 400 : 422,
        'Esta categoría requiere un pedido'
      );
    }

    await this.validateOrder(tx, input);

    const policy = await tx.slaPolicy.findUnique({
      where: { priority: category.defaultPriority }
    });

    if (!policy) {
      throw new TicketDomainError(
        isManual ? 409 : 500,
        'Falta configurar la política SLA'
      );
    }

    if (isManual && !policy.isActive) {
      throw new TicketDomainError(409, 'No existe una política SLA activa');
    }

    const code = `AJ-${randomUUID()
      .replaceAll('-', '')
      .slice(0, 16)
      .toUpperCase()}`;

    const ticket = await tx.ticket.create({
      data: {
        code,
        categoryId: category.id,
        orderId: input.orderId,
        title: input.title,
        description: input.description,
        priority: category.defaultPriority,
        status: TicketStatus.OPEN
      }
    });

    await tx.conversation.create({
      data: {
        userId: input.customerId,
        ticketId: ticket.id,
        attentionState: AttentionState.WAITING_AGENT
      }
    });

    await tx.slaCycle.create({
      data: {
        ticketId: ticket.id,
        cycleNumber: 1,
        prioritySnapshot: category.defaultPriority,
        firstResponseTargetMinutes: policy.firstResponseMinutes,
        resolutionTargetMinutes: policy.resolutionMinutes,
        startedAt: ticket.createdAt
      }
    });

    await tx.ticketHistory.create({
      data: {
        ticketId: ticket.id,
        actorUserId: input.actorUserId ?? input.customerId,
        eventType: 'CREATED',
        details: {
          channel: 'CHAT_WEB',
          origin: isManual ? 'manual' : 'customer_api'
        }
      }
    });

    if (isManual) {
      await tx.auditLog.create({
        data: {
          actorUserId: input.actorUserId,
          action: 'TICKET_CREATED_MANUALLY',
          entityType: 'TICKET',
          entityId: ticket.id,
          metadata: {
            customerId: input.customerId,
            categoryId: category.id,
            priority: category.defaultPriority
          }
        }
      });
    }

    return tx.ticket.findUniqueOrThrow({
      where: { id: ticket.id },
      select: ticketView
    });
  });
}

  async list(userId: string, role: 'ADMIN' | 'AGENT' | 'CUSTOMER') {
    return prisma.ticket.findMany({
      where: role === 'CUSTOMER' ? { conversation: { is: { userId } } } : {},
      select: ticketView, orderBy: { createdAt: 'desc' }, take: 50,
    });
  }

  async get(id: string, userId: string, role: 'ADMIN' | 'AGENT' | 'CUSTOMER') {
    return prisma.ticket.findFirst({
      where: { id, ...(role === 'CUSTOMER' ? { conversation: { is: { userId } } } : {}) },
      select: ticketView,
    });
  }

  async findDuplicates(
    input: FindDuplicateTicketsInput
  ): Promise<DuplicateTicket[]> {
    const customer = await prisma.user.findFirst({
      where: {
        id: input.customerId,
        role: 'CUSTOMER',
        isActive: true
      },
      select: { id: true }
    });

    if (!customer) {
      throw new TicketDomainError(404, 'Cliente no disponible');
    }

    const category = await prisma.ticketCategory.findUnique({
      where: { id: input.categoryId }
    });

    if (!category?.isActive) {
      throw new TicketDomainError(404, 'Categoría no disponible');
    }

    if (category.requiresOrder && !input.orderId) {
      throw new TicketDomainError(
        400,
        'Esta categoría requiere un pedido'
      );
    }

    if (input.orderId) {
      const order = await prisma.order.findFirst({
        where: {
          id: input.orderId,
          customerUserId: input.customerId
        },
        select: { id: true }
      });

      if (!order) {
        throw new TicketDomainError(
          403,
          'Pedido no disponible para este cliente'
        );
      }
    }

    return prisma.ticket.findMany({
      where: {
        categoryId: input.categoryId,
        orderId: input.orderId ?? null,
        status: {
          in: [
            TicketStatus.OPEN,
            TicketStatus.IN_PROGRESS
          ]
        },
        conversation: {
          is: {
            userId: input.customerId
          }
        }
      },
      select: {
        id: true,
        code: true,
        title: true,
        status: true,
        priority: true,
        createdAt: true
      },
      orderBy: [
        { createdAt: 'desc' },
        { id: 'asc' }
      ]
    });
  }

  private async validateManualCustomer(
  tx: Prisma.TransactionClient,
  customerId: string
): Promise<void> {
  const customer = await tx.user.findFirst({
    where: {
      id: customerId,
      role: 'CUSTOMER',
      isActive: true
    },
    select: { id: true }
  });

  if (!customer) {
    throw new TicketDomainError(404, 'Cliente no disponible');
  }
}

  private async validateOrder(
    tx: Prisma.TransactionClient,
    input: CreateTicketInput
  ): Promise<void> {
    if (!input.orderId) {
      return;
    }

    const order = await tx.order.findFirst({
      where: {
        id: input.orderId,
        customerUserId: input.customerId
      },
      select: { id: true }
    });

    if (!order) {
      throw new TicketDomainError(
        403,
        'Pedido no disponible para este cliente'
      );
    }
  }
}
