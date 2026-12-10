export interface GuestSessionView {
  id: string;
  name: string | null;
  email: string | null;
  verifiedAt: Date | null;
  expiresAt: Date;
}

export interface GuestSessionRepository {
  create(tokenHash: string, expiresAt: Date): Promise<GuestSessionView>;
  findActiveByTokenHash(tokenHash: string, now: Date): Promise<GuestSessionView | null>;
  updateIdentity(sessionId: string, name: string, email: string): Promise<GuestSessionView>;
  createVerification(sessionId: string, codeHash: string, expiresAt: Date, now: Date): Promise<void>;
  verifyCode(sessionId: string, codeHash: string, now: Date, maxAttempts: number): Promise<boolean>;
  revoke(sessionId: string, now: Date): Promise<void>;
}

export class GuestSessionError extends Error {
  constructor(public readonly statusCode: number, message: string) {
    super(message);
    this.name = 'GuestSessionError';
  }
}
