import { AttentionState, Availability, Prisma, Priority, TicketStatus } from '@prisma/client';
import { prisma } from '../../../infrastructure/database/prisma';

type Actor = { id: string; role: 'ADMIN' | 'AGENT' | 'CUSTOMER' };

export class LifecycleError extends Error {
  constructor(public readonly statusCode: number, message: string) { super(message); }
}

const activeStatuses = [TicketStatus.OPEN, TicketStatus.IN_PROGRESS];
const view = {
  id: true, code: true, title: true, status: true, priority: true,
  assignedAgentId: true, resolvedAt: true, resolutionText: true, updatedAt: true,
  conversation: { select: { id: true, userId: true, attentionState: true } },
} satisfies Prisma.TicketSelect;

type Tx = Prisma.TransactionClient;

async function locked<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      return await prisma.$transaction(async tx => {
        // Mismo bloqueo global usado por el despachador de agentes.
        // $executeRaw evita deserializar el valor void de PostgreSQL.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(52314, 1)`;
        return fn(tx);
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 20000 });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034' && attempt < 3) continue;
      throw error;
    }
  }
  throw new LifecycleError(503, 'No fue posible completar la transacción');
}

async function loadTicket(tx: Tx, id: string) {
  const ticket = await tx.ticket.findUnique({ where: { id }, include: { conversation: true } });
  if (!ticket) throw new LifecycleError(404, 'Ticket no encontrado');
  return ticket;
}

function agentOwns(ticket: { assignedAgentId: string | null }, actor: Actor) {
  if (!['AGENT', 'ADMIN'].includes(actor.role) || ticket.assignedAgentId !== actor.id) {
    throw new LifecycleError(403, 'Solo el agente asignado puede realizar esta acción');
  }
}

async function current(tx: Tx, id: string) {
  return tx.ticket.findUniqueOrThrow({ where: { id }, select: view });
}

export const ticketLifecycleService = {
  start(id: string, actor: Actor) {
    return locked(async tx => {
      const ticket = await loadTicket(tx, id);
      agentOwns(ticket, actor);
      if (ticket.status !== TicketStatus.OPEN) throw new LifecycleError(409, 'El ticket debe estar OPEN');
      await tx.ticket.update({ where: { id }, data: { status: TicketStatus.IN_PROGRESS } });
      await tx.conversation.updateMany({ where: { ticketId: id }, data: { attentionState: AttentionState.HUMAN } });
      await tx.ticketHistory.create({ data: { ticketId: id, actorUserId: actor.id, eventType: 'STARTED', details: {} } });
      return current(tx, id);
    });
  },

  resolve(id: string, actor: Actor, resolutionText: string) {
    return locked(async tx => {
      const ticket = await loadTicket(tx, id);
      agentOwns(ticket, actor);
      if (ticket.status !== TicketStatus.IN_PROGRESS) throw new LifecycleError(409, 'El ticket debe estar IN_PROGRESS');
      const now = new Date();
      await tx.ticket.update({ where: { id }, data: { status: TicketStatus.RESOLVED, resolutionText, resolvedAt: now } });
      const cycle = await tx.slaCycle.findFirst({ where: { ticketId: id, resolvedAt: null }, orderBy: { cycleNumber: 'desc' } });
      if (!cycle) throw new LifecycleError(409, 'El ticket no tiene ciclo SLA activo');
      await tx.slaCycle.update({ where: { id: cycle.id }, data: { resolvedAt: now } });
      await tx.conversation.updateMany({ where: { ticketId: id }, data: { attentionState: AttentionState.FINISHED } });
      await tx.ticketHistory.create({ data: { ticketId: id, actorUserId: actor.id, eventType: 'RESOLVED', details: { resolutionText } } });
      if (ticket.conversation?.userId) {
        await tx.notification.create({ data: { recipientUserId: ticket.conversation.userId, ticketId: id, type: 'TICKET_RESOLVED', body: `Tu ticket ${ticket.code} fue resuelto` } });
      }
      return current(tx, id);
    });
  },

  reopen(id: string, actor: Actor, reason: string) {
    return locked(async tx => {
      const ticket = await loadTicket(tx, id);
      if (actor.role !== 'CUSTOMER' || ticket.conversation?.userId !== actor.id) {
        throw new LifecycleError(404, 'Ticket no encontrado');
      }
      if (ticket.status !== TicketStatus.RESOLVED || !ticket.resolvedAt) {
        throw new LifecycleError(409, 'Solo se pueden reabrir tickets resueltos');
      }
      if (Date.now() - ticket.resolvedAt.getTime() > 7 * 24 * 60 * 60 * 1000) {
        throw new LifecycleError(409, 'El plazo de 7 días para reabrir expiró');
      }
      const policy = await tx.slaPolicy.findUnique({ where: { priority: ticket.priority } });
      if (!policy || !policy.isActive) throw new LifecycleError(409, 'No hay política SLA activa');
      const last = await tx.slaCycle.findFirst({ where: { ticketId: id }, orderBy: { cycleNumber: 'desc' } });
      const now = new Date();
      await tx.ticket.update({ where: { id }, data: { status: TicketStatus.OPEN, resolutionText: null, resolvedAt: null, assignedAgentId: null } });
      await tx.conversation.updateMany({ where: { ticketId: id }, data: { attentionState: AttentionState.WAITING_AGENT } });
      await tx.slaCycle.create({ data: {
        ticketId: id, cycleNumber: (last?.cycleNumber ?? 0) + 1, prioritySnapshot: ticket.priority,
        firstResponseTargetMinutes: policy.firstResponseMinutes,
        resolutionTargetMinutes: policy.resolutionMinutes, startedAt: now,
      } });
      await tx.ticketHistory.create({ data: { ticketId: id, actorUserId: actor.id, eventType: 'REOPENED', details: { reason } } });
      return current(tx, id);
    });
  },

  changePriority(id: string, actor: Actor, priority: Priority) {
    return locked(async tx => {
      const ticket = await loadTicket(tx, id);

      if (actor.role !== 'ADMIN') {
        agentOwns(ticket, actor);
      }

      if (ticket.status === TicketStatus.RESOLVED) {
        throw new LifecycleError(
          409,
          'No se puede modificar la prioridad de un ticket resuelto'
        );
      }

      const cycle = await tx.slaCycle.findFirst({
        where: {
          ticketId: id,
          resolvedAt: null
        },
        orderBy: {
          cycleNumber: 'desc'
        }
      });

      if (!cycle) {
        throw new LifecycleError(409, 'El ticket no tiene un ciclo SLA activo');
      }

      if (ticket.priority === priority) {
        return current(tx, id);
      }

      const policy = await tx.slaPolicy.findUnique({
        where: { priority }
      });

      if (!policy || !policy.isActive) {
        throw new LifecycleError(409, 'No existe una política SLA activa');
      }

      await tx.ticket.update({
        where: { id },
        data: { priority }
      });

      // Conservar el inicio del ciclo y las mediciones finalizadas.
      await tx.slaCycle.update({
        where: { id: cycle.id },
        data: {
          prioritySnapshot: priority,
          firstResponseTargetMinutes: cycle.firstRespondedAt
            ? cycle.firstResponseTargetMinutes
            : policy.firstResponseMinutes,
          resolutionTargetMinutes: policy.resolutionMinutes
        }
      });

      const details = {
        previousPriority: ticket.priority,
        newPriority: priority,
        cycleNumber: cycle.cycleNumber
      };

      await tx.ticketHistory.create({
        data: {
          ticketId: id,
          actorUserId: actor.id,
          eventType: 'PRIORITY_CHANGED',
          details
        }
      });

      await tx.auditLog.create({
        data: {
          actorUserId: actor.id,
          action: 'PRIORITY_CHANGED',
          entityType: 'TICKET',
          entityId: id,
          metadata: details
        }
      });

      return current(tx, id);
    });
  },

  transfer(id: string, actor: Actor, toAgentId: string, reason: string) {
    return locked(async tx => {
      const ticket = await loadTicket(tx, id);
      if (ticket.status === "RESOLVED") {
        throw new LifecycleError(409, "No se puede transferir un ticket resuelto");
      }
      if (actor.role !== 'ADMIN') agentOwns(ticket, actor);
      if (ticket.assignedAgentId === toAgentId) throw new LifecycleError(409, 'El ticket ya pertenece a ese agente');
      const target = await tx.agent.findUnique({ where: { userId: toAgentId }, include: { user: { select: { isActive: true, role: true } } } });
      if (!target || !target.user.isActive || !['AGENT', 'ADMIN'].includes(target.user.role) || target.availability !== Availability.AVAILABLE) {
        throw new LifecycleError(422, 'El agente destino debe estar activo y AVAILABLE');
      }
      const count = await tx.ticket.count({ where: { assignedAgentId: toAgentId, status: { in: activeStatuses } } });
      if (count >= Math.min(target.capacity, 5)) throw new LifecycleError(409, 'El agente destino no tiene capacidad');
      await tx.ticket.update({ where: { id }, data: { assignedAgentId: toAgentId } });
      await tx.conversation.updateMany({ where: { ticketId: id }, data: { attentionState: AttentionState.HUMAN } });
      await tx.ticketAssignment.create({ data: { ticketId: id, fromAgentId: ticket.assignedAgentId, toAgentId, actorUserId: actor.id, reason } });
      await tx.ticketHistory.create({ data: { ticketId: id, actorUserId: actor.id, eventType: 'TRANSFERRED', details: { fromAgentId: ticket.assignedAgentId, toAgentId, reason } } });
      await tx.notification.create({ data: { recipientUserId: toAgentId, ticketId: id, type: 'TICKET_ASSIGNED', body: `Se te transfirió el ticket ${ticket.code}` } });
      return current(tx, id);
    });
  },

  async history(id: string, actor: Actor) {
    const ticket = await prisma.ticket.findUnique({ where: { id }, select: { id: true, conversation: { select: { userId: true } } } });
    if (!ticket || (actor.role === 'CUSTOMER' && ticket.conversation?.userId !== actor.id)) {
      throw new LifecycleError(404, 'Ticket no encontrado');
    }
    return prisma.ticketHistory.findMany({ where: { ticketId: id }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take: 500 });
  },
};
