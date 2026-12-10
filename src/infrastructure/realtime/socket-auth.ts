import type { Socket } from 'socket.io';
import { AuthUseCases } from '../../modules/auth/application/use-cases/AuthUseCases';
import { PrismaAuthRepository } from '../../modules/auth/adapters/outbound/PrismaAuthRepository';
import type { ConversationActor } from '../../modules/conversations/domain/ports/ConversationRepository';
import { getGuestSession } from '../../modules/guest/application/guest-session.container';

const auth = new AuthUseCases(new PrismaAuthRepository());
const cookieName = 'helpdesk_session';
const guestCookieName = 'helpdesk_guest';

export class SocketAuthError extends Error {
  constructor(public readonly statusCode: number, message: string) {
    super(message);
  }
}

function cookieToken(header: string | undefined, name: string): string | null {
  const cookie = header?.split(';').find(part => part.trim().startsWith(`${name}=`));
  if (!cookie) return null;
  const token = cookie.trim().slice(name.length + 1);
  return /^[a-f0-9]{64}$/.test(token) ? token : null;
}

export async function requireSocketActor(socket: Socket): Promise<ConversationActor> {
  const header = socket.handshake.headers.cookie;
  const token = cookieToken(header, cookieName);
  if (token) {
    const session = await auth.currentUser(token);
    if (!session) throw new SocketAuthError(401, 'Sesión inválida o expirada');
    return { id: session.user.id, role: session.user.role };
  }

  const guestToken = cookieToken(header, guestCookieName);
  if (guestToken) {
    const guest = await getGuestSession(guestToken);
    if (!guest) {
      throw new SocketAuthError(401, 'Sesión de invitado inválida o expirada');
    }
    // El bot anónimo utiliza HTTP; las salas e historial requieren correo verificado.
    if (!guest.verifiedAt) {
      throw new SocketAuthError(403, 'Verifica tu correo para recibir mensajes en tiempo real');
    }
    return { id: guest.id, role: 'GUEST' };
  }

  throw new SocketAuthError(401, 'No autenticado');
}
