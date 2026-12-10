export type EmailDeliveryRecord = {
  id: string;
  recipientEmail: string;
  templateType: string;
  payload: unknown;
  attempts: number;
};

export interface EmailDeliveryRepository {
  claimDue(now: Date): Promise<EmailDeliveryRecord | null>;
  markSent(id: string, sentAt: Date): Promise<void>;
  markFailed(id: string, attempts: number, message: string, nextAttemptAt: Date | null): Promise<void>;
}
