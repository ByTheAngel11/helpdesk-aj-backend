import type { Priority } from '@prisma/client';

export type SlaPolicyInput = {
  firstResponseMinutes: number;
  resolutionMinutes: number;
};

export type BusinessHourInput = {
  weekday: number;
  startTime: string;
  endTime: string;
  isActive: boolean;
};

export interface SlaAdminRepository {
  listPolicies(): Promise<unknown[]>;
  updatePolicy(priority: Priority, input: SlaPolicyInput, actorId: string): Promise<unknown>;
  listBusinessHours(): Promise<unknown[]>;
  replaceBusinessHours(hours: BusinessHourInput[], actorId: string): Promise<unknown[]>;
  getSettings(): Promise<unknown>;
  updateTimezone(timezone: string, actorId: string): Promise<unknown>;
  listCycles(ticketId?: string): Promise<unknown[]>;
}

export class SlaAdminError extends Error {
  constructor(public readonly statusCode: number, message: string) {
    super(message);
    this.name = 'SlaAdminError';
  }
}
