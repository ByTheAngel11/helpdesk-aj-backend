import { Availability, TicketStatus, type Prisma } from '@prisma/client';

export async function markAgentOffline(
  tx: Prisma.TransactionClient,
  userId: string
): Promise<string[]> {
  const result = await tx.agent.updateMany({
    where: {
      userId,
      availability: { not: Availability.OFFLINE }
    },
    data: { availability: Availability.OFFLINE }
  });

  if (result.count === 0) {
    return [];
  }

  const activeTickets = await tx.ticket.count({
    where: {
      assignedAgentId: userId,
      status: {
        in: [TicketStatus.OPEN, TicketStatus.IN_PROGRESS]
      }
    }
  });

  if (activeTickets === 0) {
    return [];
  }

  const user = await tx.user.findUniqueOrThrow({
    where: { id: userId },
    select: { name: true }
  });

  const administrators = await tx.user.findMany({
    where: {
      role: 'ADMIN',
      isActive: true
    },
    select: { id: true }
  });

  if (administrators.length === 0) {
    return [];
  }

  await tx.notification.createMany({
    data: administrators.map(administrator => ({
      recipientUserId: administrator.id,
      type: 'AGENT_DISCONNECTED',
      body: `El agente ${user.name} está desconectado y tiene ${activeTickets} tickets activos.`
    }))
  });

  return administrators.map(administrator => administrator.id);
}