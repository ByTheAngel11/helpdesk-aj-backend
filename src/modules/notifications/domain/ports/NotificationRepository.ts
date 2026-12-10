export type NotificationRecord = {
  id: string;
  type: string;
  ticketId: string | null;
  body: string;
  readAt: Date | null;
  createdAt: Date;
};

export interface NotificationRepository {
  listByRecipient(
    recipientUserId: string
  ): Promise<NotificationRecord[]>;

  markAsRead(
    notificationId: string,
    recipientUserId: string,
    readAt: Date
  ): Promise<NotificationRecord | null>;
}