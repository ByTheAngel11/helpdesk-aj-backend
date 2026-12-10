import { createHash, createHmac, randomBytes, randomInt } from 'node:crypto';
import type { GuestSessionRepository, GuestSessionView } from '../domain/ports/GuestSessionRepository';
import { GuestSessionError } from '../domain/ports/GuestSessionRepository';
import type { VerificationEmailPort } from '../../notifications/domain/ports/VerificationEmailPort';

const SESSION_DURATION_MS = 24 * 60 * 60 * 1000;
const CODE_DURATION_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 5;

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

function hashCode(sessionId: string, code: string): string {
  const secret = process.env.OTP_HASH_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error('OTP_HASH_SECRET debe contener al menos 32 caracteres');
  }
  return createHmac('sha256', secret).update(`${sessionId}:${code}`).digest('hex');
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export class GuestSessionService {
  constructor(
    private readonly repository: GuestSessionRepository,
    private readonly email: VerificationEmailPort
  ) {}

  async create() {
    const token = randomBytes(32).toString('hex');
    const session = await this.repository.create(
      hashToken(token),
      new Date(Date.now() + SESSION_DURATION_MS)
    );
    return { token, session };
  }

  async authenticate(token: string): Promise<GuestSessionView | null> {
    if (!/^[a-f0-9]{64}$/.test(token)) return null;
    return this.repository.findActiveByTokenHash(hashToken(token), new Date());
  }

  updateIdentity(sessionId: string, input: { name: string; email: string }) {
    return this.repository.updateIdentity(
      sessionId,
      input.name.trim(),
      normalizeEmail(input.email)
    );
  }

  async requestVerification(session: GuestSessionView): Promise<void> {
    if (!session.email) throw new GuestSessionError(409, 'Registra un correo antes de solicitar la verificación');
    if (session.verifiedAt) throw new GuestSessionError(409, 'El correo ya está verificado');
    if (!process.env.OTP_HASH_SECRET || process.env.OTP_HASH_SECRET.startsWith('CAMBIAR_') || process.env.OTP_HASH_SECRET.length < 32) {
      throw new GuestSessionError(503, 'El servicio de verificación no está configurado');
    }
    try {
      this.email.assertReady?.();
    } catch {
      throw new GuestSessionError(503, 'El servicio de correo no está disponible');
    }

    const code = randomInt(100000, 1000000).toString();
    const expiresAt = new Date(Date.now() + CODE_DURATION_MS);
    await this.repository.createVerification(
      session.id,
      hashCode(session.id, code),
      expiresAt,
      new Date()
    );
    await this.email.enqueueVerification(session.email, code, expiresAt);
  }

  async confirmVerification(sessionId: string, code: string): Promise<boolean> {
    if (!/^\d{6}$/.test(code)) throw new GuestSessionError(400, 'El código debe contener seis dígitos');
    return this.repository.verifyCode(
      sessionId,
      hashCode(sessionId, code),
      new Date(),
      MAX_ATTEMPTS
    );
  }

  revoke(sessionId: string): Promise<void> {
    return this.repository.revoke(sessionId, new Date());
  }
}
