import type { Socket } from 'socket.io';
import { agentService } from '../../modules/agents/application/AgentService';
import { AgentError } from '../../modules/agents/adapters/outbound/PrismaAgentRepository';
import type { ConversationActor } from '../../modules/conversations/domain/ports/ConversationRepository';
import { requireSocketActor, SocketAuthError } from './socket-auth';

const OFFLINE_GRACE_MS = 10_000;
const SESSION_CHECK_MS = 5_000;

type PresenceEntry = {
  sockets: Set<Socket>;
  timer?: ReturnType<typeof setTimeout>;
};

export class AgentPresence {
  private readonly entries = new Map<string, PresenceEntry>();
  private readonly sessionTimer: ReturnType<typeof setInterval>;
  private checking = false;
  private stopped = false;

  constructor() {
    this.sessionTimer = setInterval(() => {
      void this.checkSessions();
    }, SESSION_CHECK_MS);
    this.sessionTimer.unref();
  }

  track(socket: Socket, actor: ConversationActor): void {
    if (this.stopped || !socket.connected || actor.role === 'CUSTOMER' || actor.role === 'GUEST') {
      return;
    }

    const entry = this.entries.get(actor.id) ?? { sockets: new Set<Socket>() };
    this.entries.set(actor.id, entry);
    this.cancelTimer(entry);
    entry.sockets.add(socket);

    socket.once('disconnect', () => {
      entry.sockets.delete(socket);
      if (entry.sockets.size === 0) {
        this.scheduleOffline(actor.id, entry);
      }
    });
  }

  stop(): void {
    this.stopped = true;
    clearInterval(this.sessionTimer);
    for (const entry of this.entries.values()) {
      this.cancelTimer(entry);
    }
    this.entries.clear();
  }

  private cancelTimer(entry: PresenceEntry): void {
    if (entry.timer) {
      clearTimeout(entry.timer);
      entry.timer = undefined;
    }
  }

  private shouldMarkOffline(userId: string, entry: PresenceEntry): boolean {
    return !this.stopped && this.entries.get(userId) === entry && entry.sockets.size === 0;
  }

  private scheduleOffline(userId: string, entry: PresenceEntry): void {
    if (!this.shouldMarkOffline(userId, entry)) {
      return;
    }

    this.cancelTimer(entry);
    entry.timer = setTimeout(() => {
      entry.timer = undefined;
      void this.markOffline(userId, entry);
    }, OFFLINE_GRACE_MS);
    entry.timer.unref();
  }

  private async markOffline(userId: string, entry: PresenceEntry): Promise<void> {
    if (!this.shouldMarkOffline(userId, entry)) {
      return;
    }

    try {
      // Reutilizar la transacción, el bloqueo de asignación y las alertas existentes.
      await agentService.changeAvailability(userId, 'OFFLINE');
      if (this.shouldMarkOffline(userId, entry) && !entry.timer) {
        this.entries.delete(userId);
      }
    } catch (error) {
      if (error instanceof AgentError && error.statusCode === 403) {
        // Una cuenta desactivada ya se gestionó en el módulo de usuarios.
        if (this.shouldMarkOffline(userId, entry) && !entry.timer) {
          this.entries.delete(userId);
        }
        return;
      }

      console.error('Error al marcar agente desconectado:', error);
      if (!entry.timer) {
        this.scheduleOffline(userId, entry);
      }
    }
  }

  private async checkSocket(socket: Socket, userId: string): Promise<void> {
    if (!socket.connected) {
      return;
    }

    try {
      const actor = await requireSocketActor(socket);
      if (actor.id !== userId || actor.role === 'CUSTOMER' || actor.role === 'GUEST') {
        socket.disconnect(true);
      }
    } catch (error) {
      if (error instanceof SocketAuthError && error.statusCode === 401) {
        socket.disconnect(true);
        return;
      }

      // No invalidar conexiones por errores temporales de almacenamiento.
      console.error('Error al comprobar sesión de agente:', error);
    }
  }

  private async checkSessions(): Promise<void> {
    if (this.stopped || this.checking) {
      return;
    }

    this.checking = true;
    try {
      const checks: Promise<void>[] = [];
      for (const [userId, entry] of this.entries) {
        for (const socket of entry.sockets) {
          checks.push(this.checkSocket(socket, userId));
        }
      }
      await Promise.allSettled(checks);
    } finally {
      this.checking = false;
    }
  }
}
