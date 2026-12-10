import { Prisma } from '@prisma/client';
import { prisma } from '../../../../infrastructure/database/prisma';
import type {
  SearchAccessRepository,
  SearchIndexRepository,
  SearchTicketActor
} from '../../domain/ports/SearchPorts';

export class PrismaSearchRepository implements SearchIndexRepository, SearchAccessRepository {
  async claimJob() {
    const now = new Date();
    const retryBefore = new Date(now.getTime() - 60_000);

    const jobs = await prisma.$queryRaw<Array<{
      id: string;
      entityType: string;
      entityId: string;
      operation: 'UPSERT' | 'DELETE';
      attempts: number;
    }>>`
      WITH next_job AS (
        SELECT id
        FROM search_index_jobs
        WHERE attempts < 5
          AND (
            status = 'PENDING'
            OR (
              status = 'FAILED'
              AND created_at <= ${retryBefore}
            )
          )
        ORDER BY created_at ASC, id ASC
        LIMIT 1
        FOR UPDATE SKIP LOCKED
      )
      UPDATE search_index_jobs AS job
      SET
        status = 'FAILED',
        attempts = job.attempts + 1,
        created_at = ${now}
      FROM next_job
      WHERE job.id = next_job.id
      RETURNING
        job.id,
        job.entity_type AS "entityType",
        job.entity_id AS "entityId",
        job.operation,
        job.attempts
    `;

    return jobs[0] ?? null;
  }


  async markProcessed(id: string): Promise<void> {
    await prisma.searchIndexJob.update({
      where: { id },
      data: { status: 'PROCESSED', processedAt: new Date() }
    });
  }

  async markFailed(id: string, _attempts: number): Promise<void> {
    await prisma.searchIndexJob.update({
      where: { id },
      data: { status: 'FAILED', createdAt: new Date() }
    });
  }

  async loadTicketDocument(id: string): Promise<Record<string, unknown> | null> {
    const ticket = await prisma.ticket.findFirst({
      where: { id, status: 'RESOLVED', resolutionText: { not: null } },
      select: {
        id: true,
        code: true,
        title: true,
        description: true,
        resolutionText: true,
        status: true,
        assignedAgentId: true,
        conversation: {
          select: { userId: true, guestSessionId: true }
        }
      }
    });
    if (!ticket) return null;
    return {
      id: ticket.id,
      code: ticket.code,
      title: ticket.title,
      description: ticket.description,
      resolutionText: ticket.resolutionText,
      status: ticket.status,
      assignedAgentId: ticket.assignedAgentId,
      ownerUserId: ticket.conversation?.userId ?? null,
      ownerGuestSessionId: ticket.conversation?.guestSessionId ?? null
    };
  }

  async loadKnowledgeDocument(id: string): Promise<Record<string, unknown> | null> {
    const article = await prisma.knowledgeArticle.findFirst({
      where: { id, isActive: true },
      select: { id: true, title: true, content: true, updatedAt: true }
    });
    return article;
  }

  async loadConversationDocument(id: string): Promise<Record<string, unknown> | null> {
    const conversation = await prisma.conversation.findFirst({
      where: { id, ticket: { is: { status: 'RESOLVED' } } },
      select: {
        id: true,
        userId: true,
        guestSessionId: true,
        ticket: {
          select: { id: true, assignedAgentId: true, status: true }
        },
        messages: {
          select: { body: true },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: 500
        }
      }
    });
    if (!conversation?.ticket) return null;
    return {
      id: conversation.id,
      ticketId: conversation.ticket.id,
      ownerUserId: conversation.userId,
      ownerGuestSessionId: conversation.guestSessionId,
      assignedAgentId: conversation.ticket.assignedAgentId,
      text: conversation.messages.map(message => message.body).join(' ')
    };
  }

  async enqueueRebuildJobs(): Promise<number> {
    const [tickets, articles, conversations] = await Promise.all([
      prisma.ticket.findMany({
        where: { status: 'RESOLVED', resolutionText: { not: null } },
        select: { id: true }
      }),
      prisma.knowledgeArticle.findMany({
        where: { isActive: true },
        select: { id: true }
      }),
      prisma.conversation.findMany({
        where: { ticket: { is: { status: 'RESOLVED' } } },
        select: { id: true }
      })
    ]);
    const jobs = [
      ...tickets.map(item => ({ entityType: 'TICKET', entityId: item.id, operation: 'UPSERT' as const })),
      ...articles.map(item => ({ entityType: 'KNOWLEDGE_ARTICLE', entityId: item.id, operation: 'UPSERT' as const })),
      ...conversations.map(item => ({ entityType: 'CONVERSATION', entityId: item.id, operation: 'UPSERT' as const }))
    ];
    if (jobs.length) {
      await prisma.searchIndexJob.createMany({ data: jobs });
    }
    return jobs.length;
  }

  findAuthorizedTickets(ids: string[], actor: SearchTicketActor) {
    if (!ids.length) return Promise.resolve([]);
    let where: Prisma.TicketWhereInput = {
      id: { in: ids },
      status: 'RESOLVED'
    };

    if (actor.role === 'CUSTOMER') {
      where = { ...where, conversation: { is: { userId: actor.id } } };
    } else if (actor.role === 'GUEST') {
      where = { ...where, conversation: { is: { guestSessionId: actor.id } } };
    } else if (actor.role === 'AGENT') {
      where = { ...where, assignedAgentId: actor.id };
    }

    return prisma.ticket.findMany({
      where,
      select: {
        id: true,
        code: true,
        title: true,
        resolutionText: true,
        resolvedAt: true
      },
      orderBy: { resolvedAt: 'desc' }
    });
  }

  findActiveKnowledge(ids: string[]) {
    if (!ids.length) return Promise.resolve([]);
    return prisma.knowledgeArticle.findMany({
      where: { id: { in: ids }, isActive: true },
      select: { id: true, title: true, content: true, updatedAt: true }
    });
  }

  findAuthorizedConversations(ids: string[], actor: SearchTicketActor, query: string) {
    if (!ids.length) return Promise.resolve([]);
    let where: Prisma.ConversationWhereInput = {
      id: { in: ids },
      ticket: { is: { status: 'RESOLVED' } }
    };

    if (actor.role === 'CUSTOMER') {
      where = { ...where, userId: actor.id };
    } else if (actor.role === 'GUEST') {
      where = { ...where, guestSessionId: actor.id };
    } else if (actor.role === 'AGENT') {
      where = { ...where, ticket: { is: { status: 'RESOLVED', assignedAgentId: actor.id } } };
    }

    return prisma.conversation.findMany({
      where,
      select: {
        id: true,
        ticketId: true,
        updatedAt: true,
        messages: {
          where: { body: { contains: query, mode: 'insensitive' } },
          select: { id: true, senderType: true, body: true, createdAt: true },
          orderBy: { createdAt: 'desc' },
          take: 5
        }
      },
      orderBy: { updatedAt: 'desc' },
      take: 20
    });
  }
}
