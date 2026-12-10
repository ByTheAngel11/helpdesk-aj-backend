import type { Priority } from '@prisma/client';
import type {
  BusinessHourInput,
  SlaAdminRepository,
  SlaPolicyInput
} from '../domain/ports/SlaAdminRepository';
import { SlaAdminError } from '../domain/ports/SlaAdminRepository';

const priorities: Priority[] = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];

export class SlaAdminService {
  constructor(private readonly repository: SlaAdminRepository) {}

  listPolicies() { return this.repository.listPolicies(); }

  updatePolicy(priority: Priority, input: SlaPolicyInput, actorId: string) {
    if (!priorities.includes(priority)) throw new SlaAdminError(400, 'Prioridad inválida');
    if (
      !Number.isInteger(input.firstResponseMinutes) ||
      !Number.isInteger(input.resolutionMinutes) ||
      input.firstResponseMinutes < 1 ||
      input.resolutionMinutes < 1 ||
      input.firstResponseMinutes > 100000 ||
      input.resolutionMinutes > 100000
    ) throw new SlaAdminError(400, 'Los objetivos SLA deben ser minutos enteros positivos');
    return this.repository.updatePolicy(priority, input, actorId);
  }

  listBusinessHours() { return this.repository.listBusinessHours(); }

  replaceBusinessHours(hours: BusinessHourInput[], actorId: string) {
    if (hours.length > 7) throw new SlaAdminError(400, 'Se permite una configuración por día');
    if (!hours.some(hour => hour.isActive)) throw new SlaAdminError(400, 'Debe existir al menos un horario laboral activo');
    const weekdays = new Set<number>();
    for (const hour of hours) {
      if (!Number.isInteger(hour.weekday) || hour.weekday < 1 || hour.weekday > 7) {
        throw new SlaAdminError(400, 'El día de la semana debe estar entre 1 y 7');
      }
      if (weekdays.has(hour.weekday)) throw new SlaAdminError(400, 'No se puede repetir un día');
      weekdays.add(hour.weekday);
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(hour.startTime) ||
          !/^([01]\d|2[0-3]):[0-5]\d$/.test(hour.endTime) ||
          hour.startTime >= hour.endTime) {
        throw new SlaAdminError(400, 'El horario debe tener formato HH:mm y una hora final posterior');
      }
    }
    return this.repository.replaceBusinessHours(hours, actorId);
  }

  getSettings() { return this.repository.getSettings(); }

  updateTimezone(timezone: string, actorId: string) {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: timezone });
    } catch {
      throw new SlaAdminError(400, 'Zona horaria no válida');
    }
    return this.repository.updateTimezone(timezone, actorId);
  }

  listCycles(ticketId?: string) {
    return this.repository.listCycles(ticketId);
  }
}
