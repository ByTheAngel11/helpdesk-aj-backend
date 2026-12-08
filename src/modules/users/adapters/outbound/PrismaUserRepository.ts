import { Prisma } from '@prisma/client';
import { prisma } from '../../../../infrastructure/database/prisma';
import {
  UserError,
  type UserRepository,
  type UserView,
  type UpdateUserInput,
  type CreateAgentInput
} from '../../domain/ports/UserRepository';

const userView = {
  id: true,
  name: true,
  email: true,
  role: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
  disabledAt: true
} satisfies Prisma.UserSelect;

async function runMutation<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === 'P2002') {
        throw new UserError(409, 'Correo no disponible');
      }
      if (error.code === 'P2025') {
        throw new UserError(404, 'Usuario no encontrado');
      }
    }
    throw error;
  }
}

export class PrismaUserRepository implements UserRepository {
  createAgent(input: CreateAgentInput, actorId: string): Promise<UserView> {
    return runMutation(() => prisma.$transaction(async tx => {
      const user = await tx.user.create({
        data: {
          ...input,
          role: 'AGENT',
          isActive: true
        },
        select: userView
      });

      await tx.agent.create({
        data: {
          userId: user.id,
          availability: 'OFFLINE',
          capacity: 5
        }
      });

      await tx.auditLog.create({
        data: {
          actorUserId: actorId,
          action: 'AGENT_CREATED',
          entityType: 'USER',
          entityId: user.id,
          metadata: { role: 'AGENT' }
        }
      });

      return user;
    }));
  }

  list(): Promise<UserView[]> {
    return prisma.user.findMany({
      select: userView,
      orderBy: [{ name: 'asc' }, { id: 'asc' }]
    });
  }

  get(id: string): Promise<UserView | null> {
    return prisma.user.findUnique({
      where: { id },
      select: userView
    });
  }

  update(id: string, input: UpdateUserInput, actorId: string): Promise<UserView> {
    return runMutation(() => prisma.$transaction(async tx => {
      const user = await tx.user.update({
        where: { id },
        data: input,
        select: userView
      });

      await tx.auditLog.create({
        data: {
          actorUserId: actorId,
          action: 'USER_UPDATED',
          entityType: 'USER',
          entityId: user.id,
          metadata: { fields: Object.keys(input) }
        }
      });

      return user;
    }));
  }
}
