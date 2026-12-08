import type { Socket } from 'socket.io';
import { AuthUseCases } from '../../modules/auth/application/use-cases/AuthUseCases';
import { PrismaAuthRepository } from '../../modules/auth/adapters/outbound/PrismaAuthRepository';
import type { ConversationActor } from '../../modules/conversations/domain/ports/ConversationRepository';

const auth = new AuthUseCases(new PrismaAuthRepository());
const cookieName = 'helpdesk_session';

export class SocketAuthError extends Error {
  constructor(public readonly statusCode: number, message: string) {
    super(message);
  }
}

function sessionToken(header?: string): string | null {
  const cookie = header?.split(';').find(part => part.trim().startsWith(`${cookieName}=`));
  if (!cookie) {
    return null;
  }

  const token = cookie.trim().slice(cookieName.length + 1);
  // Los tokens emitidos por AuthUseCases son hexadecimales de 64 caracteres.
  return /^[a-f0-9]{64}$/.test(token) ? token : null;
}

export async function requireSocketActor(socket: Socket): Promise<ConversationActor> {
  const token = sessionToken(socket.handshake.headers.cookie);
  if (!token) {
    throw new SocketAuthError(401, 'No autenticado');
  }

  const session = await auth.currentUser(token);
  if (!session) {
    throw new SocketAuthError(401, 'Sesión inválida o expirada');
  }

  return { id: session.user.id, role: session.user.role };
}
