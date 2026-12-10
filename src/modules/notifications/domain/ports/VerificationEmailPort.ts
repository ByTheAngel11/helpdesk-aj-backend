export interface VerificationEmailPort {
  assertReady?(): void;
  enqueueVerification(email: string, code: string, expiresAt: Date): Promise<void>;
}
