import { Prisma } from '@prisma/client';
import { prisma } from '../../../../infrastructure/database/prisma';
import {
  GuestSessionError,
  type GuestSessionRepository,
  type GuestSessionView
} from '../../domain/ports/GuestSessionRepository';

const sessionSelect = {
  id: true,
  name: true,
  email: true,
  verifiedAt: true,
  expiresAt: true
} satisfies Prisma.GuestSessionSelect;

export class PrismaGuestSessionRepository implements GuestSessionRepository {
  create(tokenHash: string, expiresAt: Date): Promise<GuestSessionView> {
    return prisma.guestSession.create({
      data: { tokenHash, expiresAt },
      select: sessionSelect
    });
  }

  findActiveByTokenHash(tokenHash: string, now: Date): Promise<GuestSessionView | null> {
    return prisma.guestSession.findFirst({
      where: {
        tokenHash,
        revokedAt: null,
        expiresAt: { gt: now }
      },
      select: sessionSelect
    });
  }

  async updateIdentity(sessionId: string, name: string, email: string): Promise<GuestSessionView> {
    return prisma.$transaction(async tx => {
      const existing = await tx.guestSession.findFirst({
        where: { id: sessionId, revokedAt: null, expiresAt: { gt: new Date() } },
        select: { id: true, email: true }
      });
      if (!existing) throw new GuestSessionError(401, 'La sesión de invitado no está disponible');

      const emailChanged = existing.email?.toLowerCase() !== email.toLowerCase();
      if (emailChanged) {
        await tx.emailVerification.updateMany({
          where: { guestSessionId: sessionId, consumedAt: null },
          data: { consumedAt: new Date() }
        });
      }

      return tx.guestSession.update({
        where: { id: sessionId },
        data: {
          name,
          email,
          ...(emailChanged ? { verifiedAt: null } : {})
        },
        select: sessionSelect
      });
    });
  }

  async createVerification(
    sessionId: string,
    codeHash: string,
    expiresAt: Date,
    now: Date
  ): Promise<void> {
    await prisma.$transaction(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(52314, 11)`;
      const session = await tx.guestSession.findFirst({
        where: { id: sessionId, revokedAt: null, expiresAt: { gt: now }, email: { not: null }, verifiedAt: null },
        select: { id: true }
      });
      if (!session) throw new GuestSessionError(409, 'Registra un correo antes de solicitar la verificación');

      await tx.emailVerification.updateMany({
        where: { guestSessionId: sessionId, consumedAt: null },
        data: { consumedAt: now }
      });
      await tx.emailVerification.create({
        data: { guestSessionId: sessionId, codeHash, expiresAt }
      });
    });
  }

  async verifyCode(
    sessionId: string,
    codeHash: string,
    now: Date,
    maxAttempts: number
  ): Promise<boolean> {
    return prisma.$transaction(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(52314, 11)`;
      const session = await tx.guestSession.findFirst({
        where: { id: sessionId, revokedAt: null, expiresAt: { gt: now }, email: { not: null } },
        select: { id: true, verifiedAt: true }
      });
      if (!session) throw new GuestSessionError(401, 'La sesión de invitado no está disponible');
      if (session.verifiedAt) return true;

      const verification = await tx.emailVerification.findFirst({
        where: {
          guestSessionId: sessionId,
          consumedAt: null,
          expiresAt: { gt: now },
          attemptCount: { lt: maxAttempts }
        },
        orderBy: { createdAt: 'desc' }
      });
      if (!verification) throw new GuestSessionError(410, 'El código expiró o alcanzó el límite de intentos');

      if (verification.codeHash !== codeHash) {
        await tx.emailVerification.update({
          where: { id: verification.id },
          data: { attemptCount: { increment: 1 } }
        });
        return false;
      }

      await tx.emailVerification.update({
        where: { id: verification.id },
        data: { consumedAt: now }
      });
      await tx.guestSession.update({
        where: { id: sessionId },
        data: { verifiedAt: now }
      });
      return true;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async revoke(sessionId: string, now: Date): Promise<void> {
    await prisma.guestSession.updateMany({
      where: { id: sessionId, revokedAt: null },
      data: { revokedAt: now }
    });
  }
}
