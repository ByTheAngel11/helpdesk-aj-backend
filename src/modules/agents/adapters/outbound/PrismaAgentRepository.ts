import { Availability, Prisma, TicketStatus, AttentionState } from '@prisma/client';
import { prisma } from '../../../../infrastructure/database/prisma';
import { markAgentOffline } from './offline-alerts';
import { publishNotificationUpdates } from '../../../../infrastructure/realtime/notification-updates';

export class AgentError extends Error {
  constructor(public readonly statusCode: number, message: string) { super(message); }
}

export class PrismaAgentRepository {
  async listAgents() {
    const agents = await prisma.agent.findMany({
      include: { user: { select: { id: true, name: true, email: true, role: true, isActive: true } } },
      orderBy: { userId: 'asc' },
    });
    const counts = await prisma.ticket.groupBy({
      by: ['assignedAgentId'],
      where: { assignedAgentId: { not: null }, status: { in: [TicketStatus.OPEN, TicketStatus.IN_PROGRESS] } },
      _count: { _all: true },
    });
    const load = new Map(counts.map(x => [x.assignedAgentId, x._count._all]));
    return agents.map(agent => {
      const activeTickets = load.get(agent.userId) ?? 0;

      return {
        userId: agent.userId,
        name: agent.user.name,
        email: agent.user.email,
        role: agent.user.role,
        isActive: agent.user.isActive,
        availability: agent.availability,
        capacity: agent.capacity,
        activeTickets,
        requiresAttention:
          agent.availability === Availability.OFFLINE &&
          activeTickets > 0
      };
    });
  }

  async setAvailability(userId: string, availability: Availability) {
    try {
      const result = await prisma.$transaction(async tx => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(52314, 1)`;

        const agent = await tx.agent.findUnique({
          where: { userId },
          include: {
            user: {
              select: {
                isActive: true,
                role: true
              }
            }
          }
        });

        if (!agent?.user.isActive || !['AGENT', 'ADMIN'].includes(agent.user.role)) {
          throw new AgentError(403, 'No tienes un perfil de agente activo');
        }

        let notificationRecipientIds: string[] = [];

        if (availability === Availability.OFFLINE) {
          notificationRecipientIds = await markAgentOffline(tx, userId);
        } else if (agent.availability !== availability) {
          await tx.agent.update({
            where: { userId },
            data: { availability }
          });
        }

        const updatedAgent = await tx.agent.findUniqueOrThrow({
          where: { userId },
          select: {
            userId: true,
            availability: true,
            capacity: true
          }
        });

        return {
          agent: updatedAgent,
          notificationRecipientIds
        };
      }, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        timeout: 20000
      });

      await publishNotificationUpdates(result.notificationRecipientIds);

      return result.agent;
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2034'
      ) {
        throw new AgentError(409, 'Conflicto de actualización. Intenta nuevamente');
      }

      throw error;
    }
  }


  /** Cola por prioridad y antigüedad. Bloqueo global + SERIALIZABLE evita sobreasignaciones concurrentes. */
  async dispatch(maxTickets = 100) {
    const bounded = Math.min(Math.max(maxTickets, 1), 200);
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        return await prisma.$transaction(async tx => {
          // Todos los despachadores deben utilizar esta misma función/bloqueo.
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(52314, 1)`;
          let rotation = await tx.assignmentRotation.findUnique({ where: { id: 1 } });
          if (!rotation) rotation = await tx.assignmentRotation.create({ data: { id: 1 } });

          const agents = await tx.agent.findMany({
            where: { availability: Availability.AVAILABLE, user: { isActive: true, role: { in: ['AGENT', 'ADMIN'] } } },
            select: { userId: true, capacity: true }, orderBy: { userId: 'asc' }
          });
          if (!agents.length) return { assigned: [], remaining: await tx.ticket.count({ where: { assignedAgentId: null, status: { in: [TicketStatus.OPEN, TicketStatus.IN_PROGRESS] } } }) };

          const activeCounts = await tx.ticket.groupBy({
            by: ['assignedAgentId'],
            where: { assignedAgentId: { in: agents.map(a => a.userId) }, status: { in: [TicketStatus.OPEN, TicketStatus.IN_PROGRESS] } },
            _count: { _all: true },
          });
          const loads = new Map(agents.map(a => [a.userId, 0]));
          for (const c of activeCounts) if (c.assignedAgentId) loads.set(c.assignedAgentId, c._count._all);

          const waiting = await tx.ticket.findMany({
            where: {
              assignedAgentId: null,
              status: {
                in: [TicketStatus.OPEN, TicketStatus.IN_PROGRESS]
              }
            },
            select: {
              id: true,
              code: true,
              priority: true,
              createdAt: true
            },
            orderBy: [
              { priority: 'desc' },
              { createdAt: 'asc' },
              { id: 'asc' }
            ],
            take: bounded
          });
          
          const assigned: Array<{ ticketId: string; code: string; agentId: string }> = [];
          let lastAgentId = rotation.lastAgentId;
          for (const ticket of waiting) {
            if (assigned.length >= bounded) break;
            const available = agents.filter(a => (loads.get(a.userId) ?? 0) < Math.min(a.capacity, 5));
            if (!available.length) break;
            const lowest = Math.min(...available.map(a => loads.get(a.userId)!));
            const tied = available.filter(a => loads.get(a.userId) === lowest).sort((a,b) => a.userId.localeCompare(b.userId));
            const selected = tied.find(a => lastAgentId === null || a.userId > lastAgentId) ?? tied[0];

            await tx.ticket.update({ where: { id: ticket.id }, data: { assignedAgentId: selected.userId } });
            await tx.conversation.updateMany({ where: { ticketId: ticket.id }, data: { attentionState: AttentionState.HUMAN } });
            await tx.ticketAssignment.create({ data: { ticketId: ticket.id, toAgentId: selected.userId, reason: 'AUTO_LEAST_LOAD_ROUND_ROBIN' } });
            await tx.ticketHistory.create({ data: { ticketId: ticket.id, eventType: 'AUTO_ASSIGNED', details: { agentId: selected.userId } } });
            await tx.notification.create({ data: { recipientUserId: selected.userId, ticketId: ticket.id, type: 'TICKET_ASSIGNED', body: `Tienes asignado el ticket ${ticket.code}` } });

            loads.set(selected.userId, loads.get(selected.userId)! + 1);
            lastAgentId = selected.userId;
            assigned.push({ ticketId: ticket.id, code: ticket.code, agentId: selected.userId });
          }
          if (lastAgentId !== rotation.lastAgentId) {
            await tx.assignmentRotation.update({ where: { id: 1 }, data: { lastAgentId } });
          }
          const remaining = await tx.ticket.count({ where: { assignedAgentId: null, status: { in: [TicketStatus.OPEN, TicketStatus.IN_PROGRESS] } } });
          return { assigned, remaining };
        }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 20000 });
      } catch (e) {
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2034' && attempt < 3) continue;
        throw e;
      }
    }
    throw new Error('No se pudo procesar la cola');
  }

  async getAvailability(userId: string) {
    const agent = await prisma.agent.findUnique({
      where: { userId },
      select: {
        userId: true,
        availability: true,
        capacity: true
      }
    });

    if (!agent) {
      throw new AgentError(404, 'Perfil de agente no encontrado');
    }

    return agent;
  }
}
