import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

export function assertEmailPayloadEncryptionConfigured(): void {
  void encryptionKey();
}

function encryptionKey(): Buffer {
  const configured = process.env.EMAIL_PAYLOAD_ENCRYPTION_KEY;
  if (!configured) throw new Error('EMAIL_PAYLOAD_ENCRYPTION_KEY no está configurada');

  const key = /^[a-f0-9]{64}$/i.test(configured)
    ? Buffer.from(configured, 'hex')
    : Buffer.from(configured, 'base64');

  if (key.length !== 32) {
    throw new Error('EMAIL_PAYLOAD_ENCRYPTION_KEY debe representar 32 bytes');
  }
  return key;
}

export function encryptEmailPayload(value: Record<string, unknown>): Record<string, string> {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const ciphertext = Buffer.concat([
    cipher.update(JSON.stringify(value), 'utf8'),
    cipher.final()
  ]);
  return {
    algorithm: 'aes-256-gcm',
    iv: iv.toString('base64'),
    authTag: cipher.getAuthTag().toString('base64'),
    ciphertext: ciphertext.toString('base64')
  };
}

export function decryptEmailPayload(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Contenido de correo inválido');
  }
  const payload = value as Record<string, unknown>;
  if (
    payload.algorithm !== 'aes-256-gcm' ||
    typeof payload.iv !== 'string' ||
    typeof payload.authTag !== 'string' ||
    typeof payload.ciphertext !== 'string'
  ) {
    throw new Error('Contenido de correo cifrado inválido');
  }

  const decipher = createDecipheriv(
    'aes-256-gcm',
    encryptionKey(),
    Buffer.from(payload.iv, 'base64')
  );
  decipher.setAuthTag(Buffer.from(payload.authTag, 'base64'));
  const plain = Buffer.concat([
    decipher.update(Buffer.from(payload.ciphertext, 'base64')),
    decipher.final()
  ]).toString('utf8');

  const parsed: unknown = JSON.parse(plain);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Datos de correo inválidos');
  }
  return parsed as Record<string, unknown>;
}
