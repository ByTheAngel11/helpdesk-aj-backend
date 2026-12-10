import { prisma } from '../../../../infrastructure/database/prisma';
import type {
  AttachmentMetadata,
  AttachmentParent,
  AttachmentRepository
} from '../../domain/ports/AttachmentPorts';
import { AttachmentError } from '../../domain/ports/AttachmentPorts';
import type { ConversationActor } from '../../../conversations/domain/ports/ConversationRepository';

type ConversationAccess = {
  userId: string | null;
  guestSessionId: string | null;
  ticket: { assignedAgentId: string | null } | null;
};

function canAccess(conversation: ConversationAccess, actor: ConversationActor): boolean {
  if (actor.role === 'ADMIN') return true;
  if (actor.role === 'CUSTOMER') return conversation.userId === actor.id;
  if (actor.role === 'GUEST') return conversation.guestSessionId === actor.id;
  return conversation.ticket?.assignedAgentId === actor.id;
}

async function loadParentConversation(parent: AttachmentParent): Promise<ConversationAccess | null> {
  if (parent.type === 'MESSAGE') {
    const message = await prisma.message.findUnique({
      where: { id: parent.id },
      select: {
        conversation: {
          select: {
            userId: true,
            guestSessionId: true,
            ticket: { select: { assignedAgentId: true } }
          }
        }
      }
    });
    return message?.conversation ?? null;
  }

  const ticket = await prisma.ticket.findUnique({
    where: { id: parent.id },
    select: {
      conversation: {
        select: {
          userId: true,
          guestSessionId: true,
          ticket: { select: { assignedAgentId: true } }
        }
      }
    }
  });
  return ticket?.conversation ?? null;
}

export class PrismaAttachmentRepository implements AttachmentRepository {
  async assertCanAttach(parent: AttachmentParent, actor: ConversationActor): Promise<void> {
    const conversation = await loadParentConversation(parent);
    if (!conversation) throw new AttachmentError(404, 'Recurso no encontrado');
    if (!canAccess(conversation, actor)) throw new AttachmentError(403, 'Sin permisos para adjuntar archivos');
  }

  async create(input: {
    parent: AttachmentParent;
    storageKey: string;
    originalName: string;
    mimeType: string;
    sizeBytes: number;
  }): Promise<AttachmentMetadata> {
    const attachment = await prisma.attachment.create({
      data: {
        messageId: input.parent.type === 'MESSAGE' ? input.parent.id : null,
        ticketId: input.parent.type === 'TICKET' ? input.parent.id : null,
        storageKey: input.storageKey,
        originalName: input.originalName,
        mimeType: input.mimeType,
        sizeBytes: input.sizeBytes
      },
      select: {
        id: true,
        originalName: true,
        mimeType: true,
        sizeBytes: true,
        createdAt: true
      }
    });
    return attachment;
  }

  async findAuthorized(id: string, actor: ConversationActor) {
    const attachment = await prisma.attachment.findUnique({
      where: { id },
      select: {
        storageKey: true,
        originalName: true,
        mimeType: true,
        message: {
          select: {
            conversation: {
              select: {
                userId: true,
                guestSessionId: true,
                ticket: { select: { assignedAgentId: true } }
              }
            }
          }
        },
        ticket: {
          select: {
            conversation: {
              select: {
                userId: true,
                guestSessionId: true,
                ticket: { select: { assignedAgentId: true } }
              }
            }
          }
        }
      }
    });
    if (!attachment) return null;

    const conversation = attachment.message?.conversation ?? attachment.ticket?.conversation ?? null;
    if (!conversation || !canAccess(conversation, actor)) return null;

    return {
      storageKey: attachment.storageKey,
      originalName: attachment.originalName,
      mimeType: attachment.mimeType
    };
  }
}
