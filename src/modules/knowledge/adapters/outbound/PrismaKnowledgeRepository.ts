import { prisma } from '../../../../infrastructure/database/prisma';
import type { KnowledgeArticleInput, KnowledgeRepository } from '../../domain/ports/KnowledgeRepository';
import { KnowledgeError } from '../../domain/ports/KnowledgeRepository';

const articleSelect = {
  id: true,
  title: true,
  content: true,
  isActive: true,
  createdAt: true,
  updatedAt: true
} as const;

export class PrismaKnowledgeRepository implements KnowledgeRepository {
  list(includeInactive = false) {
    return prisma.knowledgeArticle.findMany({
      where: includeInactive ? {} : { isActive: true },
      select: articleSelect,
      orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }]
    });
  }

  get(id: string, includeInactive = false) {
    return prisma.knowledgeArticle.findFirst({
      where: { id, ...(includeInactive ? {} : { isActive: true }) },
      select: articleSelect
    });
  }

  async create(input: KnowledgeArticleInput, actorId: string) {
    return prisma.$transaction(async tx => {
      const article = await tx.knowledgeArticle.create({
        data: input,
        select: articleSelect
      });
      await tx.searchIndexJob.create({
        data: { entityType: 'KNOWLEDGE_ARTICLE', entityId: article.id, operation: 'UPSERT' }
      });
      await tx.auditLog.create({
        data: {
          actorUserId: actorId,
          action: 'KNOWLEDGE_ARTICLE_CREATED',
          entityType: 'KNOWLEDGE_ARTICLE',
          entityId: article.id,
          metadata: { title: article.title }
        }
      });
      return article;
    });
  }

  async update(id: string, input: KnowledgeArticleInput, actorId: string) {
    return prisma.$transaction(async tx => {
      const existing = await tx.knowledgeArticle.findUnique({ where: { id } });
      if (!existing) throw new KnowledgeError(404, 'Artículo no encontrado');

      const article = await tx.knowledgeArticle.update({
        where: { id },
        data: input,
        select: articleSelect
      });
      await tx.searchIndexJob.create({
        data: { entityType: 'KNOWLEDGE_ARTICLE', entityId: id, operation: 'UPSERT' }
      });
      await tx.auditLog.create({
        data: {
          actorUserId: actorId,
          action: 'KNOWLEDGE_ARTICLE_UPDATED',
          entityType: 'KNOWLEDGE_ARTICLE',
          entityId: id,
          metadata: { title: article.title }
        }
      });
      return article;
    });
  }

  async setActive(id: string, isActive: boolean, actorId: string) {
    return prisma.$transaction(async tx => {
      const existing = await tx.knowledgeArticle.findUnique({ where: { id } });
      if (!existing) throw new KnowledgeError(404, 'Artículo no encontrado');

      const article = await tx.knowledgeArticle.update({
        where: { id },
        data: { isActive },
        select: articleSelect
      });
      await tx.searchIndexJob.create({
        data: {
          entityType: 'KNOWLEDGE_ARTICLE',
          entityId: id,
          operation: isActive ? 'UPSERT' : 'DELETE'
        }
      });
      await tx.auditLog.create({
        data: {
          actorUserId: actorId,
          action: isActive ? 'KNOWLEDGE_ARTICLE_ACTIVATED' : 'KNOWLEDGE_ARTICLE_DEACTIVATED',
          entityType: 'KNOWLEDGE_ARTICLE',
          entityId: id,
          metadata: { isActive }
        }
      });
      return article;
    });
  }
}
