import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GuestSessionService } from '../../src/modules/guest/application/GuestSessionService';
import type { GuestSessionRepository, GuestSessionView } from '../../src/modules/guest/domain/ports/GuestSessionRepository';
import type { VerificationEmailPort } from '../../src/modules/notifications/domain/ports/VerificationEmailPort';

const now = new Date('2026-12-10T12:00:00.000Z');
const view: GuestSessionView = {
  id: 'a8a9b5b6-2f80-4c8f-a3a0-0f7d80b15d02',
  name: 'Invitado',
  email: 'guest@example.test',
  verifiedAt: null,
  expiresAt: new Date(now.getTime() + 86_400_000)
};

test('Crea una sesión con token opaco y persiste únicamente su hash', async () => {
  let persistedHash = '';
  const repository = {
    create: async (hash: string) => { persistedHash = hash; return view; }
  } as unknown as GuestSessionRepository;
  const service = new GuestSessionService(repository, { enqueueVerification: async () => {} });
  const result = await service.create();

  assert.match(result.token, /^[a-f0-9]{64}$/);
  assert.notEqual(result.token, persistedHash);
  assert.equal(persistedHash.length, 64);
});

test('Normaliza el correo antes de actualizar la identidad', async () => {
  let captured: { name: string; email: string } | null = null;
  const repository = {
    updateIdentity: async (_id: string, name: string, email: string) => {
      captured = { name, email };
      return view;
    }
  } as unknown as GuestSessionRepository;
  const service = new GuestSessionService(repository, { enqueueVerification: async () => {} });

  await service.updateIdentity(view.id, { name: '  Invitado  ', email: ' GUEST@Example.Test ' });
  assert.deepEqual(captured, { name: 'Invitado', email: 'guest@example.test' });
});

test('Encola un código temporal y valida el formato del OTP', async () => {
  process.env.OTP_HASH_SECRET = '0123456789abcdef0123456789abcdef';
  let sentCode = '';
  let storedHash = '';
  const email: VerificationEmailPort = {
    enqueueVerification: async (_email, code) => { sentCode = code; }
  };
  const repository = {
    createVerification: async (_id: string, hash: string) => { storedHash = hash; },
    verifyCode: async (_id: string, hash: string) => hash === storedHash
  } as unknown as GuestSessionRepository;
  const service = new GuestSessionService(repository, email);

  await service.requestVerification(view);
  assert.match(sentCode, /^\d{6}$/);
  assert.notEqual(storedHash, sentCode);
  await assert.rejects(
    () => service.confirmVerification(view.id, '123'),
    /seis dígitos/
  );
  assert.equal(await service.confirmVerification(view.id, sentCode), true);
});
