import { AttentionState, Availability, Prisma, Priority, TicketStatus } from '@prisma/client';
import { prisma } from '../../../infrastructure/database/prisma';
import { agentService } from '../../agents/application/AgentService';
import { publishAssignmentUpdates } from '../../../infrastructure/realtime/conversation-updates';
import { publishNotificationUpdates } from '../../../infrastructure/realtime/notification-updates';
import { encryptEmailPayload } from '../../../infrastructure/email/email-payload';

type Actor = { id: string; role: 'ADMIN' | 'AGENT' | 'CUSTOMER' | 'GUEST' };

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

type AssignmentInput = {
  ticketId: string;
  actor: Actor;
  toAgentId: string;
  reason?: string;
  administrative: boolean;
};

async function validateAssignmentTarget(
  tx: Tx,
  toAgentId: string,
  errorStatus: number
): Promise<void> {
  const target = await tx.agent.findFirst({
    where: {
      userId: toAgentId,
      availability: Availability.AVAILABLE,
      user: {
        isActive: true,
        role: { in: ['AGENT', 'ADMIN'] }
      }
    },
    select: {
      capacity: true
    }
  });

  if (!target) {
    throw new LifecycleError(
      errorStatus,
      'El agente destino debe estar activo y disponible'
    );
  }

  const activeTickets = await tx.ticket.count({
    where: {
      assignedAgentId: toAgentId,
      status: { in: activeStatuses }
    }
  });

  if (activeTickets >= Math.min(target.capacity, 5)) {
    throw new LifecycleError(
      409,
      'El agente destino no tiene capacidad'
    );
  }
}

async function changeAssignment(input: AssignmentInput) {
  const result = await locked(async tx => {
    const { ticketId, actor, toAgentId, reason, administrative } = input;
    const ticket = await loadTicket(tx, ticketId);

    if (ticket.status === TicketStatus.RESOLVED) {
      throw new LifecycleError(
        409,
        'No se puede asignar un ticket resuelto'
      );
    }

    if (actor.role !== 'ADMIN') {
      agentOwns(ticket, actor);
    }

    if (ticket.assignedAgentId === toAgentId) {
      throw new LifecycleError(
        409,
        'El ticket ya pertenece a ese agente'
      );
    }

    if (ticket.assignedAgentId && !reason) {
      throw new LifecycleError(
        400,
        'Se requiere un motivo para la reasignación'
      );
    }

    await validateAssignmentTarget(
      tx,
      toAgentId,
      administrative ? 409 : 422
    );

    const isInitialAssignment =
      administrative && ticket.assignedAgentId === null;

    const eventType = isInitialAssignment
      ? 'MANUAL_ASSIGNED'
      : 'TRANSFERRED';

    const details = {
      fromAgentId: ticket.assignedAgentId,
      toAgentId,
      reason: reason ?? null
    };

    await tx.ticket.update({
      where: { id: ticketId },
      data: { assignedAgentId: toAgentId }
    });

    await tx.conversation.updateMany({
      where: { ticketId },
      data: { attentionState: AttentionState.HUMAN }
    });

    await tx.ticketAssignment.create({
      data: {
        ticketId,
        actorUserId: actor.id,
        ...details
      }
    });

    await tx.ticketHistory.create({
      data: {
        ticketId,
        actorUserId: actor.id,
        eventType,
        details
      }
    });

    await tx.auditLog.create({
      data: {
        actorUserId: actor.id,
        action: eventType,
        entityType: 'TICKET',
        entityId: ticketId,
        metadata: {
          ...details,
          administrative: actor.role === 'ADMIN'
        }
      }
    });

    await tx.notification.create({
      data: {
        recipientUserId: toAgentId,
        ticketId,
        type: 'TICKET_ASSIGNED',
        body: isInitialAssignment
          ? `Tienes asignado el ticket ${ticket.code}`
          : `Se te transfirió el ticket ${ticket.code}`
      }
    });

    return {
      ticket: await current(tx, ticketId),
      releasedCapacity: ticket.assignedAgentId !== null,
      previousAgentId: ticket.assignedAgentId
    };
  });

  if (result.releasedCapacity) {
    await dispatchPendingTickets();
  }

  await publishAssignmentUpdates(
    [input.ticketId],
    result.previousAgentId
      ? [result.previousAgentId]
      : []
  );

  await publishNotificationUpdates([input.toAgentId]);

  return result.ticket;
}

async function dispatchPendingTickets(): Promise<void> {
  try {
    await agentService.dispatch();
  } catch (error) {
    console.error('Asignación automática pendiente:', error);
  }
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
      await tx.auditLog.create({
        data: {
          actorUserId: actor.id,
          action: 'STARTED',
          entityType: 'TICKET',
          entityId: id,
          metadata: {
            previousStatus: TicketStatus.OPEN,
            newStatus: TicketStatus.IN_PROGRESS
          }
        }
      });
      return current(tx, id);
    });
  },

  async resolve(id: string, actor: Actor, resolutionText: string) {
    const result = await locked(async tx => {
      const ticket = await loadTicket(tx, id);
      agentOwns(ticket, actor);
      if (ticket.status !== TicketStatus.IN_PROGRESS) throw new LifecycleError(409, 'El ticket debe estar IN_PROGRESS');
      const now = new Date();
      await tx.ticket.update({ where: { id }, data: { status: TicketStatus.RESOLVED, resolutionText, resolvedAt: now } });
      await tx.searchIndexJob.create({
        data: { entityType: 'TICKET', entityId: id, operation: 'UPSERT' }
      });
      if (ticket.conversation?.id) {
        await tx.searchIndexJob.create({
          data: { entityType: 'CONVERSATION', entityId: ticket.conversation.id, operation: 'UPSERT' }
        });
      }
      const cycle = await tx.slaCycle.findFirst({ where: { ticketId: id, resolvedAt: null }, orderBy: { cycleNumber: 'desc' } });
      if (!cycle) throw new LifecycleError(409, 'El ticket no tiene ciclo SLA activo');
      await tx.slaCycle.update({ where: { id: cycle.id }, data: { resolvedAt: now } });
      await tx.conversation.updateMany({ where: { ticketId: id }, data: { attentionState: AttentionState.FINISHED } });
      await tx.ticketHistory.create({ data: { ticketId: id, actorUserId: actor.id, eventType: 'RESOLVED', details: { resolutionText } } });
      await tx.auditLog.create({
        data: {
          actorUserId: actor.id,
          action: 'RESOLVED',
          entityType: 'TICKET',
          entityId: id,
          metadata: {
            previousStatus: TicketStatus.IN_PROGRESS,
            newStatus: TicketStatus.RESOLVED
          }
        }
      });
      if (ticket.conversation?.userId) {
        await tx.notification.create({ data: { recipientUserId: ticket.conversation.userId, ticketId: id, type: 'TICKET_RESOLVED', body: `Tu ticket ${ticket.code} fue resuelto` } });
      }

      try {
        let recipientEmail: string | null = null;
        if (ticket.conversation?.userId) {
          const customer = await tx.user.findUnique({
            where: { id: ticket.conversation.userId },
            select: { email: true }
          });
          recipientEmail = customer?.email ?? null;
        } else if (ticket.conversation?.guestSessionId) {
          const guest = await tx.guestSession.findFirst({
            where: {
              id: ticket.conversation.guestSessionId,
              verifiedAt: { not: null },
              revokedAt: null
            },
            select: { email: true }
          });
          recipientEmail = guest?.email ?? null;
        }

        if (recipientEmail && process.env.EMAIL_PAYLOAD_ENCRYPTION_KEY) {
          await tx.emailDelivery.create({
            data: {
              recipientEmail,
              templateType: 'TICKET_RESOLUTION',
              payload: encryptEmailPayload({
                ticketCode: ticket.code,
                resolutionText
              })
            }
          });
        }
      } catch (error) {
        // El fallo de la cola de correo no debe revertir la resolución.
        console.error('[Email] No se pudo encolar el aviso de resolución.');
      }

      return current(tx, id);
    });

    await dispatchPendingTickets();
    await publishAssignmentUpdates([id]);

    if (result.conversation?.userId) {
      await publishNotificationUpdates([
        result.conversation.userId
      ]);
    }

    return result;
  },

  async reopen(id: string, actor: Actor, reason: string) {
    const result = await locked(async tx => {
      const ticket = await loadTicket(tx, id);
      const isOwner = actor.role === 'CUSTOMER'
        ? ticket.conversation?.userId === actor.id
        : actor.role === 'GUEST'
          ? ticket.conversation?.guestSessionId === actor.id
          : false;
      if (!isOwner) throw new LifecycleError(404, 'Ticket no encontrado');
      if (ticket.status !== TicketStatus.RESOLVED || !ticket.resolvedAt) {
        throw new LifecycleError(409, 'Solo se pueden reabrir tickets resueltos');
      }
      if (Date.now() - ticket.resolvedAt.getTime() > 7 * 24 * 60 * 60 * 1000) {
        throw new LifecycleError(409, 'El plazo de 7 días para reabrir expiró');
      }
      const policy = await tx.slaPolicy.findUnique({ where: { priority: ticket.priority } });
      if (!policy?.isActive) throw new LifecycleError(409, 'No hay política SLA activa');
      const last = await tx.slaCycle.findFirst({ where: { ticketId: id }, orderBy: { cycleNumber: 'desc' } });
      const now = new Date();
      const cycleNumber = (last?.cycleNumber ?? 0) + 1;

      await tx.ticket.update({
        where: { id },
        data: { status: TicketStatus.OPEN, resolutionText: null, resolvedAt: null, assignedAgentId: null }
      });
      await tx.searchIndexJob.create({
        data: { entityType: 'TICKET', entityId: id, operation: 'DELETE' }
      });
      if (ticket.conversation?.id) {
        await tx.searchIndexJob.create({
          data: { entityType: 'CONVERSATION', entityId: ticket.conversation.id, operation: 'DELETE' }
        });
      }
      await tx.conversation.updateMany({
        where: { ticketId: id },
        data: { attentionState: AttentionState.WAITING_AGENT }
      });
      await tx.slaCycle.create({
        data: {
          ticketId: id,
          cycleNumber,
          prioritySnapshot: ticket.priority,
          firstResponseTargetMinutes: policy.firstResponseMinutes,
          resolutionTargetMinutes: policy.resolutionMinutes,
          startedAt: now
        }
      });

      const actorUserId = actor.role === 'GUEST' ? null : actor.id;
      await tx.ticketHistory.create({
        data: {
          ticketId: id,
          actorUserId,
          eventType: 'REOPENED',
          details: { reason, actorType: actor.role, cycleNumber }
        }
      });
      await tx.auditLog.create({
        data: {
          actorUserId,
          action: 'REOPENED',
          entityType: 'TICKET',
          entityId: id,
          metadata: {
            previousStatus: TicketStatus.RESOLVED,
            newStatus: TicketStatus.OPEN,
            cycleNumber,
            actorType: actor.role
          }
        }
      });

      const admins = await tx.user.findMany({
        where: { role: 'ADMIN', isActive: true },
        select: { id: true }
      });
      const recipientIds = new Set(admins.map(user => user.id));
      if (ticket.assignedAgentId) {
        const previousAgent = await tx.user.findFirst({
          where: {
            id: ticket.assignedAgentId,
            isActive: true,
            role: { in: ['AGENT', 'ADMIN'] }
          },
          select: { id: true }
        });
        if (previousAgent) recipientIds.add(previousAgent.id);
      }

      for (const recipientUserId of recipientIds) {
        await tx.notification.create({
          data: {
            recipientUserId,
            ticketId: id,
            type: 'TICKET_REOPENED',
            body: `El ticket ${ticket.code} fue reabierto y requiere atención.`,
            dedupeKey: `ticket:${id}:reopened:${cycleNumber}:${recipientUserId}`
          }
        });
      }

      return {
        ticket: await current(tx, id),
        notificationRecipientIds: [...recipientIds]
      };
    });

    await dispatchPendingTickets();
    await publishAssignmentUpdates([id], result.notificationRecipientIds);
    if (result.notificationRecipientIds.length) {
      await publishNotificationUpdates(result.notificationRecipientIds);
    }

    return result.ticket;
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

      if (!policy?.isActive) {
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

  transfer(
    id: string,
    actor: Actor,
    toAgentId: string,
    reason: string
  ) {
    return changeAssignment({
      ticketId: id,
      actor,
      toAgentId,
      reason,
      administrative: false
    });
  },

  assign(
    id: string,
    actor: Actor,
    toAgentId: string,
    reason?: string
  ) {
    if (actor.role !== 'ADMIN') {
      throw new LifecycleError(
        403,
        'Se requieren permisos administrativos'
      );
    }

    return changeAssignment({
      ticketId: id,
      actor,
      toAgentId,
      reason,
      administrative: true
    });
  },

  async history(id: string, actor: Actor) {
    const ticket = await prisma.ticket.findUnique({ where: { id }, select: { id: true, conversation: { select: { userId: true, guestSessionId: true } } } });
    const isCustomerOwner = actor.role === 'CUSTOMER' && ticket?.conversation?.userId === actor.id;
    const isGuestOwner = actor.role === 'GUEST' && ticket?.conversation?.guestSessionId === actor.id;
    if (!ticket || (actor.role === 'CUSTOMER' && !isCustomerOwner) || (actor.role === 'GUEST' && !isGuestOwner)) {
      throw new LifecycleError(404, 'Ticket no encontrado');
    }
    return prisma.ticketHistory.findMany({ where: { ticketId: id }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take: 500 });
  },
};
