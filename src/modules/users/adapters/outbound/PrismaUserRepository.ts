import { Prisma } from '@prisma/client';
import { prisma } from '../../../../infrastructure/database/prisma';
import { markAgentOffline } from '../../../agents/adapters/outbound/offline-alerts';
import { publishNotificationUpdates } from '../../../../infrastructure/realtime/notification-updates';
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
      if (error.code === 'P2034') {
        throw new UserError(409, 'Conflicto de actualización. Intenta nuevamente');
      }
      if (error.code === 'P2025') {
        throw new UserError(404, 'Usuario no encontrado');
      }
    }
    throw error;
  }
}

async function validateAdministrator(tx: Prisma.TransactionClient, actorId: string): Promise<void> {
  const administrator = await tx.user.findFirst({
    where: { id: actorId, role: 'ADMIN', isActive: true },
    select: { id: true }
  });

  if (!administrator) {
    throw new UserError(403, 'Se requieren permisos administrativos');
  }
}

async function revokeSessionsAndSetOffline(
  tx: Prisma.TransactionClient,
  userId: string,
  now: Date
): Promise<string[]> {
  await tx.authSession.updateMany({
    where: {
      userId,
      revokedAt: null
    },
    data: { revokedAt: now }
  });

  return markAgentOffline(tx, userId);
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

  setActive(id: string, isActive: boolean, actorId: string): Promise<UserView> {
    return runMutation(async () => {
      const result = await prisma.$transaction(async tx => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(52314, 1)`;
        await validateAdministrator(tx, actorId);

        const previous = await tx.user.findUnique({
          where: { id },
          select: userView
        });

        if (!previous) {
          throw new UserError(404, 'Usuario no encontrado');
        }

        if (previous.isActive === isActive) {
          return {
            user: previous,
            notificationRecipientIds: []
          };
        }

        const now = new Date();

        const user = await tx.user.update({
          where: { id },
          data: {
            isActive,
            disabledAt: isActive ? null : now
          },
          select: userView
        });

        const notificationRecipientIds =
          await revokeSessionsAndSetOffline(tx, id, now);

        await tx.auditLog.create({
          data: {
            actorUserId: actorId,
            action: isActive ? 'USER_ACTIVATED' : 'USER_DEACTIVATED',
            entityType: 'USER',
            entityId: id,
            metadata: {
              previousIsActive: previous.isActive,
              isActive
            }
          }
        });

        return {
          user,
          notificationRecipientIds
        };
      }, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        timeout: 20000
      });

      await publishNotificationUpdates(result.notificationRecipientIds);

      return result.user;
    });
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
