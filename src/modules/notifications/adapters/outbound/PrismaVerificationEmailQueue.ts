import { prisma } from '../../../../infrastructure/database/prisma';
import { assertEmailPayloadEncryptionConfigured, encryptEmailPayload } from '../../../../infrastructure/email/email-payload';
import type { VerificationEmailPort } from '../../domain/ports/VerificationEmailPort';

export class PrismaVerificationEmailQueue implements VerificationEmailPort {
  assertReady(): void {
    if (!process.env.SMTP_HOST) {
      throw new Error('El servicio SMTP no está configurado');
    }
    assertEmailPayloadEncryptionConfigured();
  }

  async enqueueVerification(email: string, code: string, expiresAt: Date): Promise<void> {
    await prisma.emailDelivery.create({
      data: {
        recipientEmail: email,
        templateType: 'GUEST_VERIFICATION',
        payload: encryptEmailPayload({
          code,
          expiresAt: expiresAt.toISOString()
        })
      }
    });
  }
}
