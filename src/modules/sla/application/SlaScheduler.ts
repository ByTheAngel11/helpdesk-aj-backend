
import { slaService } from './SlaService';

const INTERVAL_MS = 60_000;

export class SlaScheduler {
  private timer: ReturnType<typeof setInterval> | null = null;
  private running = false;

  start(): void {
    if (this.timer) {
      return;
    }

    console.info('[SLA] Scheduler iniciado. Intervalo: 60 segundos.');

    // Primera evaluación al iniciar el servidor.
    void this.execute();

    // Evaluaciones periódicas independientes de los usuarios.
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
    // Evitar que dos evaluaciones se ejecuten simultáneamente.
    if (this.running) {
      return;
    }

    this.running = true;

    try {
      const result = await slaService.evaluate();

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