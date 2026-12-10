
import { prisma } from '../../../../infrastructure/database/prisma';
import type {
  EmailDeliveryRecord,
  EmailDeliveryRepository
} from '../../domain/ports/EmailDeliveryRepository';

export class PrismaEmailDeliveryRepository implements EmailDeliveryRepository {
  async claimDue(now: Date): Promise<EmailDeliveryRecord | null> {
    const claimed = await prisma.$queryRaw<EmailDeliveryRecord[]>`
      WITH next_delivery AS (
        SELECT id
        FROM email_deliveries
        WHERE attempts < 5
          AND (
            status = 'PENDING'
            OR (
              status = 'FAILED'
              AND next_attempt_at <= ${now}
            )
          )
        ORDER BY created_at ASC, id ASC
        LIMIT 1
        FOR UPDATE SKIP LOCKED
      )
      UPDATE email_deliveries AS delivery
      SET
        status = 'FAILED',
        attempts = delivery.attempts + 1,
        next_attempt_at = ${new Date(now.getTime() + 5 * 60_000)}
      FROM next_delivery
      WHERE delivery.id = next_delivery.id
      RETURNING
        delivery.id,
        delivery.recipient_email AS "recipientEmail",
        delivery.template_type AS "templateType",
        delivery.payload,
        delivery.attempts
    `;

    return claimed[0] ?? null;
  }

  async markSent(id: string, sentAt: Date): Promise<void> {
    await prisma.emailDelivery.update({
      where: { id },
      data: {
        status: 'SENT',
        sentAt,
        nextAttemptAt: null,
        lastError: null
      }
    });
  }

  async markFailed(
    id: string,
    attempts: number,
    message: string,
    nextAttemptAt: Date | null
  ): Promise<void> {
    await prisma.emailDelivery.update({
      where: { id },
      data: {
        status: 'FAILED',
        lastError: message.slice(0, 1000),
        nextAttemptAt: attempts >= 5 ? null : nextAttemptAt
      }
    });
  }
}