import { prisma } from '../../../../infrastructure/database/prisma';
import type {
  NotificationRepository
} from '../../domain/ports/NotificationRepository';

const notificationSelect = {
  id: true,
  type: true,
  ticketId: true,
  body: true,
  readAt: true,
  createdAt: true
} as const;

export class PrismaNotificationRepository
implements NotificationRepository {

  async listByRecipient(recipientUserId: string) {
    return prisma.notification.findMany({
      where: { recipientUserId },
      select: notificationSelect,
      orderBy: {
        createdAt: 'desc'
      }
    });
  }

  async markAsRead(
    notificationId: string,
    recipientUserId: string,
    readAt: Date
  ) {
    await prisma.notification.updateMany({
      where: {
        id: notificationId,
        recipientUserId,
        readAt: null
      },
      data: { readAt }
    });

    return prisma.notification.findFirst({
      where: {
        id: notificationId,
        recipientUserId
      },
      select: notificationSelect
    });
  }
}