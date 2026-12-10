
import type { Server } from 'socket.io';
import { requireSocketActor } from './socket-auth';
import { prisma } from '../database/prisma';

let server: Server | undefined;

export function configureConversationUpdates(io: Server): void {
  server = io;
}

export async function publishAssignmentUpdates(
  ticketIds: string[],
  additionalRecipientIds: string[] = []
): Promise<void> {
  if (!server || ticketIds.length === 0) {
    return;
  }

  try {
    const tickets = await prisma.ticket.findMany({
      where: {
        id: { in: ticketIds }
      },
      select: {
        assignedAgentId: true,
        conversation: {
          select: {
            userId: true,
            guestSessionId: true
          }
        }
      }
    });

    const recipients = new Set<string>(
      additionalRecipientIds
    );

    for (const ticket of tickets) {
      if (ticket.assignedAgentId) {
        recipients.add(ticket.assignedAgentId);
      }

      if (ticket.conversation?.userId) {
        recipients.add(ticket.conversation.userId);
      }

      if (ticket.conversation?.guestSessionId) {
        recipients.add(ticket.conversation.guestSessionId);
      }
    }

    const sockets = [...server.sockets.sockets.values()];

    await Promise.allSettled(
      sockets.map(async socket => {
        const actor = await requireSocketActor(socket);

        if (
          socket.connected &&
          (
            actor.role === 'ADMIN' ||
            recipients.has(actor.id)
          )
        ) {
          socket.emit('conversations:changed');
        }
      })
    );
  } catch (error) {
    console.error(
      'Error al publicar cambios de conversaciones:',
      error
    );
  }
}