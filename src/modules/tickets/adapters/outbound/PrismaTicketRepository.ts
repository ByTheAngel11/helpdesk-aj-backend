import { randomUUID } from 'node:crypto';
import { AttentionState, Prisma, TicketStatus } from '@prisma/client';
import { prisma } from '../../../../infrastructure/database/prisma';
import type {
  CreateTicketInput,
  DuplicateTicket,
  EscalateTicketInput,
  EscalationResult,
  FindDuplicateTicketsInput,
  TicketRepository,
  TicketView
} from '../../domain/ports/TicketRepository';

export class TicketDomainError extends Error {
  constructor(public readonly statusCode: number, message: string) {
    super(message);
  }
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
  category: { select: { id: true, name: true } },
  orderId: true,
  conversation: { select: { id: true, userId: true, attentionState: true } }
} satisfies Prisma.TicketSelect;

type Tx = Prisma.TransactionClient;
type CreationMode = 'manual' | 'customer_api' | 'conversation';

async function validateCustomer(tx: Tx, customerId: string): Promise<void> {
  const customer = await tx.user.findFirst({
    where: { id: customerId, role: 'CUSTOMER', isActive: true },
    select: { id: true }
  });

  if (!customer) {
    throw new TicketDomainError(404, 'Cliente no disponible');
  }
}

async function validateCategory(tx: Tx, input: FindDuplicateTicketsInput, missingOrderStatus: number) {
  const category = await tx.ticketCategory.findUnique({ where: { id: input.categoryId } });

  if (!category?.isActive) {
    throw new TicketDomainError(404, 'Categoría no disponible');
  }

  if (category.requiresOrder && !input.orderId) {
    throw new TicketDomainError(missingOrderStatus, 'Esta categoría requiere un pedido');
  }

  await validateOrder(tx, input);
  return category;
}

async function validateOrder(tx: Tx, input: FindDuplicateTicketsInput): Promise<void> {
  if (!input.orderId) {
    return;
  }

  const order = await tx.order.findFirst({
    where: { id: input.orderId, customerUserId: input.customerId },
    select: { id: true }
  });

  if (!order) {
    throw new TicketDomainError(403, 'Pedido no disponible para este cliente');
  }
}

function duplicateTickets(tx: Tx, input: FindDuplicateTicketsInput): Promise<DuplicateTicket[]> {
  return tx.ticket.findMany({
    where: {
      categoryId: input.categoryId,
      orderId: input.orderId ?? null,
      status: { in: [TicketStatus.OPEN, TicketStatus.IN_PROGRESS] },
      conversation: { is: { userId: input.customerId } }
    },
    select: { id: true, code: true, title: true, status: true, priority: true, createdAt: true },
    orderBy: [{ createdAt: 'desc' }, { id: 'asc' }]
  });
}

async function loadPolicy(tx: Tx, priority: DuplicateTicket['priority'], mode: CreationMode) {
  const policy = await tx.slaPolicy.findUnique({ where: { priority } });

  if (!policy) {
    throw new TicketDomainError(mode === 'customer_api' ? 500 : 409, 'Falta configurar la política SLA');
  }

  if (mode !== 'customer_api' && !policy.isActive) {
    throw new TicketDomainError(409, 'No existe una política SLA activa');
  }

  return policy;
}

async function associateConversation(tx: Tx, input: CreateTicketInput, ticketId: string, conversationId?: string) {
  if (!conversationId) {
    await tx.conversation.create({
      data: { userId: input.customerId, ticketId, attentionState: AttentionState.WAITING_AGENT }
    });
    return;
  }

  const updated = await tx.conversation.updateMany({
    where: { id: conversationId, userId: input.customerId, ticketId: null },
    data: { ticketId, attentionState: AttentionState.WAITING_AGENT }
  });

  if (updated.count !== 1) {
    throw new TicketDomainError(409, 'La conversación ya tiene un ticket asociado');
  }

  // Finalizar la sesión automatizada sin borrar mensajes ni versiones del flujo.
  await tx.botSession.updateMany({
    where: { conversationId, finishedAt: null },
    data: { finishedAt: new Date() }
  });
}

async function recordCreation(tx: Tx, input: CreateTicketInput, ticket: {
  id: string;
  categoryId: string;
  priority: DuplicateTicket['priority'];
}, mode: CreationMode): Promise<void> {
  const actorUserId = input.actorUserId ?? input.customerId;
  await tx.ticketHistory.create({
    data: {
      ticketId: ticket.id,
      actorUserId,
      eventType: 'CREATED',
      details: { channel: 'CHAT_WEB', origin: mode }
    }
  });

  if (mode === 'customer_api') {
    return;
  }

  await tx.auditLog.create({
    data: {
      actorUserId,
      action: mode === 'manual' ? 'TICKET_CREATED_MANUALLY' : 'TICKET_ESCALATED',
      entityType: 'TICKET',
      entityId: ticket.id,
      metadata: { customerId: input.customerId, categoryId: ticket.categoryId, priority: ticket.priority }
    }
  });
}

async function createTicketRecord(
  tx: Tx,
  input: CreateTicketInput,
  mode: CreationMode,
  conversationId?: string
): Promise<TicketView> {
  const category = await validateCategory(tx, input, mode === 'customer_api' ? 422 : 400);
  const policy = await loadPolicy(tx, category.defaultPriority, mode);
  const code = `AJ-${randomUUID().replaceAll('-', '').slice(0, 16).toUpperCase()}`;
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

  await associateConversation(tx, input, ticket.id, conversationId);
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
  await recordCreation(tx, input, ticket, mode);

  return tx.ticket.findUniqueOrThrow({ where: { id: ticket.id }, select: ticketView });
}

async function escalateConversation(tx: Tx, input: EscalateTicketInput): Promise<EscalationResult> {
  await validateCustomer(tx, input.customerId);
  const conversation = await tx.conversation.findFirst({
    where: { id: input.conversationId, userId: input.customerId },
    select: { ticketId: true, attentionState: true }
  });

  if (!conversation) {
    throw new TicketDomainError(404, 'Conversación no encontrada');
  }

  if (conversation.ticketId) {
    const ticket = await tx.ticket.findUniqueOrThrow({
      where: { id: conversation.ticketId },
      select: ticketView
    });
    return { ticket, created: false, matches: [] };
  }

  if (!['BOT', 'FINISHED'].includes(conversation.attentionState)) {
    throw new TicketDomainError(409, 'La conversación no permite solicitar atención humana');
  }

  const matches = await duplicateTickets(tx, input);
  const ticket = await createTicketRecord(tx, input, 'conversation', input.conversationId);
  return { ticket, created: true, matches };
}

export class PrismaTicketRepository implements TicketRepository {
  listCategories() {
    return prisma.ticketCategory.findMany({
      where: { isActive: true },
      select: { id: true, name: true, requiresOrder: true, defaultPriority: true },
      orderBy: { name: 'asc' }
    });
  }

  create(input: CreateTicketInput): Promise<TicketView> {
    return prisma.$transaction(async tx => {
      const mode = input.actorUserId === undefined ? 'customer_api' : 'manual';
      if (mode === 'manual') {
        await validateCustomer(tx, input.customerId);
      }
      return createTicketRecord(tx, input, mode);
    });
  }

  async escalate(input: EscalateTicketInput): Promise<EscalationResult> {
    try {
      return await prisma.$transaction(async tx => {
        // Compartir el bloqueo con los cambios de estado y la asignación automática.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(52314, 1)`;
        return escalateConversation(tx, input);
      }, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        timeout: 20000
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034') {
        throw new TicketDomainError(409, 'Conflicto de escalamiento. Intenta nuevamente');
      }
      throw error;
    }
  }

  list(userId: string, role: 'ADMIN' | 'AGENT' | 'CUSTOMER'): Promise<TicketView[]> {
    return prisma.ticket.findMany({
      where: role === 'CUSTOMER' ? { conversation: { is: { userId } } } : {},
      select: ticketView,
      orderBy: { createdAt: 'desc' },
      take: 50
    });
  }

  get(id: string, userId: string, role: 'ADMIN' | 'AGENT' | 'CUSTOMER'): Promise<TicketView | null> {
    return prisma.ticket.findFirst({
      where: { id, ...(role === 'CUSTOMER' ? { conversation: { is: { userId } } } : {}) },
      select: ticketView
    });
  }

  async findDuplicates(input: FindDuplicateTicketsInput): Promise<DuplicateTicket[]> {
    await validateCustomer(prisma, input.customerId);
    await validateCategory(prisma, input, 400);
    return duplicateTickets(prisma, input);
  }
}
