import { slaService } from './SlaService';
import { publishNotificationUpdates } from '../../../infrastructure/realtime/notification-updates';

const INTERVAL_MS = 60_000;

export class SlaScheduler {
  private timer: ReturnType<typeof setInterval> | null = null;
  private running = false;

  start(): void {
    if (this.timer) {
      return;
    }

    console.info('[SLA] Scheduler iniciado. Intervalo: 60 segundos.');

    void this.execute();

    this.timer = setInterval(() => {
      void this.execute();
    }, INTERVAL_MS);

    this.timer.unref?.();
  }

  stop(): void {
    if (!this.timer) {
      return;
    }

    clearInterval(this.timer);
    this.timer = null;

    console.info('[SLA] Scheduler detenido.');
  }

  private async execute(): Promise<void> {
    if (this.running) {
      return;
    }

    this.running = true;

    try {
      const result = await slaService.evaluate();

      const recipientIds = [
        ...new Set(
          result.notifications.map(notification => notification.recipientUserId)
        )
      ];

      await publishNotificationUpdates(recipientIds);

      if (result.notifications.length > 0) {
        console.info(
          `[SLA] Evaluados ${result.evaluatedCycles} ciclos. ` +
          `Generadas ${result.notifications.length} notificaciones.`
        );
      }
    } catch (error) {
      console.error('[SLA] Error durante la evaluación:', error);
    } finally {
      this.running = false;
    }
  }
}

export const slaScheduler = new SlaScheduler();