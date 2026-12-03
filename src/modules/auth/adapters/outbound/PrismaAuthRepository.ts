import { Prisma, Role } from '@prisma/client';
import { prisma } from '../../../../infrastructure/database/prisma';
import type { AuthRepository, PublicUser } from '../../domain/ports/AuthRepository';
const safeUser = { id: true, name: true, email: true, role: true, isActive: true } as const;
export class PrismaAuthRepository implements AuthRepository {
  findByEmail(email: string) { return prisma.user.findUnique({ where: { email }, select: { ...safeUser, passwordHash: true } }); }
  findById(id: string) { return prisma.user.findUnique({ where: { id }, select: safeUser }); }
  async createCustomer(name: string, email: string, passwordHash: string): Promise<PublicUser> {
    return prisma.user.create({ data: { name, email, passwordHash, role: Role.CUSTOMER }, select: safeUser });
  }
  async updatePasswordHash(id: string, passwordHash: string) { await prisma.user.update({ where: { id }, data: { passwordHash } }); }
  async createSession(userId: string, tokenHash: string, expiresAt: Date) {
    await prisma.authSession.create({ data: { userId, tokenHash, expiresAt } });
  }
  async findSession(tokenHash: string) {
    const session = await prisma.authSession.findUnique({ where: { tokenHash }, select: { revokedAt: true, expiresAt: true, user: { select: safeUser } } });
    if (!session || session.revokedAt || session.expiresAt <= new Date() || !session.user.isActive) return null;
    return { user: session.user };
  }
  async revokeSession(tokenHash: string) { await prisma.authSession.updateMany({ where: { tokenHash, revokedAt: null }, data: { revokedAt: new Date() } }); }
}
export const isUniqueViolation = (error: unknown) => error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
