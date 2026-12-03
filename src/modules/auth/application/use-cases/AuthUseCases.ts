import { createHash, randomBytes } from 'node:crypto';
import argon2 from 'argon2';
import { compare as bcryptCompare } from 'bcryptjs';
import type { AuthRepository } from '../../domain/ports/AuthRepository';
const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
export class AuthUseCases {
  constructor(private readonly repo: AuthRepository) {}
  async register(name: string, email: string, password: string) {
    const hash = await argon2.hash(password, { type: argon2.argon2id });
    return this.repo.createCustomer(name.trim(), email.trim().toLowerCase(), hash);
  }
  async login(email: string, password: string) {
    const user = await this.repo.findByEmail(email.trim().toLowerCase());
    if (!user || !user.isActive) return null;
    let valid = false;
    if (user.passwordHash.startsWith('$argon2')) valid = await argon2.verify(user.passwordHash, password);
    else if (/^\$2[aby]\$/.test(user.passwordHash)) valid = await bcryptCompare(password, user.passwordHash);
    if (!valid) return null;
    // Migración transparente de bcrypt del seed a Argon2id.
    if (!user.passwordHash.startsWith('$argon2')) {
      await this.repo.updatePasswordHash(user.id, await argon2.hash(password, { type: argon2.argon2id }));
    }
    const token = randomBytes(32).toString('hex');
    const durationMs = 7 * 24 * 60 * 60 * 1000;
    await this.repo.createSession(user.id, hashToken(token), new Date(Date.now() + durationMs));
    const { passwordHash, ...publicUser } = user;
    return { token, user: publicUser, durationMs };
  }
  currentUser(token: string) { return this.repo.findSession(hashToken(token)); }
  logout(token: string) { return this.repo.revokeSession(hashToken(token)); }
}
