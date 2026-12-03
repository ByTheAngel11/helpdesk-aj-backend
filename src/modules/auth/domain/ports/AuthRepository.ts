import type { Role } from '@prisma/client';
export type AuthUser = { id: string; name: string; email: string; role: Role; isActive: boolean; passwordHash: string };
export type PublicUser = Omit<AuthUser, 'passwordHash'>;
export interface AuthRepository {
  findByEmail(email: string): Promise<AuthUser | null>;
  findById(id: string): Promise<PublicUser | null>;
  createCustomer(name: string, email: string, passwordHash: string): Promise<PublicUser>;
  updatePasswordHash(id: string, passwordHash: string): Promise<void>;
  createSession(userId: string, tokenHash: string, expiresAt: Date): Promise<void>;
  findSession(tokenHash: string): Promise<{ user: PublicUser } | null>;
  revokeSession(tokenHash: string): Promise<void>;
}
