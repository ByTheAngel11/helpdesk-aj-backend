import type {
  NotificationRepository
} from '../domain/ports/NotificationRepository';

export class NotificationError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string
  ) {
    super(message);
    this.name = 'NotificationError';
  }
}

export class NotificationService {
  constructor(
    private readonly repository: NotificationRepository
  ) {}

  async list(userId: string) {
    const notifications =
      await this.repository.listByRecipient(userId);

    return {
      notifications,
      unreadCount: notifications.filter(
        notification => notification.readAt === null
      ).length
    };
  }

  async markAsRead(
    notificationId: string,
    userId: string
  ) {
    const notification = await this.repository.markAsRead(
      notificationId,
      userId,
      new Date()
    );

    if (!notification) {
      throw new NotificationError(
        404,
        'Notificación no encontrada'
      );
    }

    return notification;
  }
}