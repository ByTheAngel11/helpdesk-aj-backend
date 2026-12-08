import { Prisma } from '@prisma/client';
import { prisma } from '../../../../infrastructure/database/prisma';
import {
  CategoryError,
  type CategoryRepository,
  type CategoryView,
  type CreateCategoryInput,
  type UpdateCategoryInput
} from '../../domain/ports/CategoryRepository';

const categoryView = {
  id: true,
  name: true,
  defaultPriority: true,
  requiresOrder: true,
  isActive: true,
  createdAt: true,
  updatedAt: true
} satisfies Prisma.TicketCategorySelect;

type CategoryAction = 'CATEGORY_CREATED' | 'CATEGORY_UPDATED' | 'CATEGORY_DEACTIVATED';

async function writeAudit(
  tx: Prisma.TransactionClient,
  actorId: string,
  action: CategoryAction,
  category: CategoryView
): Promise<void> {
  await tx.auditLog.create({
    data: {
      actorUserId: actorId,
      action,
      entityType: 'TICKET_CATEGORY',
      entityId: category.id,
      metadata: {
        name: category.name,
        defaultPriority: category.defaultPriority,
        requiresOrder: category.requiresOrder,
        isActive: category.isActive
      }
    }
  });
}

async function runMutation<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === 'P2002') {
        throw new CategoryError(409, 'Ya existe una categoría con ese nombre');
      }
      if (error.code === 'P2025') {
        throw new CategoryError(404, 'Categoría no encontrada');
      }
    }
    throw error;
  }
}

export class PrismaCategoryRepository implements CategoryRepository {
  list(): Promise<CategoryView[]> {
    return prisma.ticketCategory.findMany({
      select: categoryView,
      orderBy: [{ name: 'asc' }, { id: 'asc' }]
    });
  }

  create(input: CreateCategoryInput, actorId: string): Promise<CategoryView> {
    return runMutation(() => prisma.$transaction(async tx => {
      const category = await tx.ticketCategory.create({
        data: { ...input, isActive: true },
        select: categoryView
      });
      await writeAudit(tx, actorId, 'CATEGORY_CREATED', category);
      return category;
    }));
  }

  update(id: string, input: UpdateCategoryInput, actorId: string): Promise<CategoryView> {
    return runMutation(() => prisma.$transaction(async tx => {
      const category = await tx.ticketCategory.update({
        where: { id },
        data: input,
        select: categoryView
      });
      await writeAudit(tx, actorId, 'CATEGORY_UPDATED', category);
      return category;
    }));
  }

  deactivate(id: string, actorId: string): Promise<CategoryView> {
    return runMutation(() => prisma.$transaction(async tx => {
      const result = await tx.ticketCategory.updateMany({
        where: { id, isActive: true },
        data: { isActive: false }
      });
      const category = await tx.ticketCategory.findUniqueOrThrow({
        where: { id },
        select: categoryView
      });

      if (result.count > 0) {
        await writeAudit(tx, actorId, 'CATEGORY_DEACTIVATED', category);
      }
      return category;
    }));
  }
}
