import { Priority, Prisma } from '@prisma/client';
import { prisma } from '../../../../infrastructure/database/prisma';
import type {
  BusinessHourInput,
  SlaAdminRepository,
  SlaPolicyInput
} from '../../domain/ports/SlaAdminRepository';
import { SlaAdminError } from '../../domain/ports/SlaAdminRepository';

function asTime(value: string): Date {
  return new Date(`1970-01-01T${value}:00.000Z`);
}

function asTimeString(value: Date): string {
  return `${String(value.getUTCHours()).padStart(2, '0')}:${String(value.getUTCMinutes()).padStart(2, '0')}`;
}

export class PrismaSlaAdminRepository implements SlaAdminRepository {
  listPolicies() {
    return prisma.slaPolicy.findMany({
      orderBy: { priority: 'asc' }
    });
  }

  async updatePolicy(priority: Priority, input: SlaPolicyInput, actorId: string) {
    const policy = await prisma.slaPolicy.findUnique({ where: { priority } });
    if (!policy) throw new SlaAdminError(404, 'Política SLA no encontrada');

    const updated = await prisma.slaPolicy.update({
      where: { priority },
      data: input
    });
    await prisma.auditLog.create({
      data: {
        actorUserId: actorId,
        action: 'SLA_POLICY_UPDATED',
        entityType: 'SLA_POLICY',
        metadata: {
          priority,
          previous: {
            firstResponseMinutes: policy.firstResponseMinutes,
            resolutionMinutes: policy.resolutionMinutes
          },
          current: input
        }
      }
    });
    return updated;
  }

  async listBusinessHours() {
    const rows = await prisma.businessHour.findMany({
      orderBy: [{ weekday: 'asc' }, { startTime: 'asc' }]
    });
    return rows.map(row => ({
      id: row.id,
      weekday: row.weekday,
      startTime: asTimeString(row.startTime),
      endTime: asTimeString(row.endTime),
      isActive: row.isActive
    }));
  }

  async replaceBusinessHours(hours: BusinessHourInput[], actorId: string) {
    const rows = await prisma.$transaction(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(52314, 2)`;
      const previous = await tx.businessHour.findMany();
      await tx.businessHour.deleteMany();
      if (hours.length) {
        await tx.businessHour.createMany({
          data: hours.map(hour => ({
            weekday: hour.weekday,
            startTime: asTime(hour.startTime),
            endTime: asTime(hour.endTime),
            isActive: hour.isActive
          }))
        });
      }
      await tx.auditLog.create({
        data: {
          actorUserId: actorId,
          action: 'SLA_BUSINESS_HOURS_UPDATED',
          entityType: 'SYSTEM_SETTING',
          metadata: {
            previous: previous.map(row => ({
              weekday: row.weekday,
              startTime: asTimeString(row.startTime),
              endTime: asTimeString(row.endTime),
              isActive: row.isActive
            })),
            current: hours
          }
        }
      });
      return tx.businessHour.findMany({
        orderBy: [{ weekday: 'asc' }, { startTime: 'asc' }]
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    return rows.map(row => ({
      id: row.id,
      weekday: row.weekday,
      startTime: asTimeString(row.startTime),
      endTime: asTimeString(row.endTime),
      isActive: row.isActive
    }));
  }

  async getSettings() {
    const settings = await prisma.systemSetting.findUnique({ where: { id: 1 } });
    if (!settings) throw new SlaAdminError(404, 'Configuración SLA no encontrada');
    return settings;
  }

  async updateTimezone(timezone: string, actorId: string) {
    return prisma.$transaction(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(52314, 2)`;
      const settings = await tx.systemSetting.upsert({
        where: { id: 1 },
        update: { timezone },
        create: { id: 1, timezone }
      });
      await tx.auditLog.create({
        data: {
          actorUserId: actorId,
          action: 'SLA_TIMEZONE_UPDATED',
          entityType: 'SYSTEM_SETTING',
          entityId: null,
          metadata: { timezone }
        }
      });
      return settings;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  listCycles(ticketId?: string) {
    return prisma.slaCycle.findMany({
      where: ticketId ? { ticketId } : undefined,
      select: {
        id: true,
        ticketId: true,
        cycleNumber: true,
        prioritySnapshot: true,
        firstResponseTargetMinutes: true,
        resolutionTargetMinutes: true,
        startedAt: true,
        firstRespondedAt: true,
        resolvedAt: true,
        firstWarningAt: true,
        resolutionWarningAt: true,
        firstBreachedAt: true,
        resolutionBreachedAt: true,
        ticket: { select: { code: true, status: true, priority: true } }
      },
      orderBy: [{ startedAt: 'desc' }, { cycleNumber: 'desc' }],
      take: 200
    });
  }
}
