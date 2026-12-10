
import { Prisma, Role } from '@prisma/client';

import { prisma } from '../../../infrastructure/database/prisma';
import {
  calculateBusinessMinutes,
  type BusinessWindow
} from '../domain/business-time';

type SlaMetric = 'FIRST_RESPONSE' | 'RESOLUTION';
type SlaEvent = 'WARNING' | 'BREACH';

const LOCK_NAMESPACE = 52314;
const LOCK_ID = 2;

const cycleView = {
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
  ticket: {
    select: {
      code: true,
      assignedAgentId: true
    }
  }
} satisfies Prisma.SlaCycleSelect;

type SlaCycleView = Prisma.SlaCycleGetPayload<{
  select: typeof cycleView;
}>;

interface MetricEvaluation {
  warning: boolean;
  breach: boolean;
}

export function evaluateSlaMetric(
  elapsedMinutes: number,
  targetMinutes: number,
  warningAlreadyRecorded: boolean,
  breachAlreadyRecorded: boolean
): MetricEvaluation {
  if (
    !Number.isFinite(elapsedMinutes) ||
    !Number.isFinite(targetMinutes) ||
    elapsedMinutes < 0 ||
    targetMinutes <= 0
  ) {
    throw new Error('Valores inválidos para evaluar el SLA');
  }

  return {
    warning:
      !warningAlreadyRecorded &&
      elapsedMinutes >= targetMinutes * 0.8,

    breach:
      !breachAlreadyRecorded &&
      elapsedMinutes > targetMinutes
  };
}

function timeToMinutes(value: Date): number {
  return value.getUTCHours() * 60 + value.getUTCMinutes();
}

function getBusinessWindows(
  rows: Array<{
    weekday: number;
    startTime: Date;
    endTime: Date;
  }>
): BusinessWindow[] {
  return rows.map(row => ({
    weekday: row.weekday,
    startMinute: timeToMinutes(row.startTime),
    endMinute: timeToMinutes(row.endTime)
  }));
}

function metricLabel(metric: SlaMetric): string {
  return metric === 'FIRST_RESPONSE'
    ? 'primera respuesta humana'
    : 'resolución';
}

async function notifyRecipients(
  tx: Prisma.TransactionClient,
  cycle: SlaCycleView,
  metric: SlaMetric,
  event: SlaEvent,
  observedAt: Date,
  elapsedMinutes: number,
  targetMinutes: number
) {
  const adminUsers = await tx.user.findMany({
    where: {
      role: Role.ADMIN,
      isActive: true
    },
    select: { id: true }
  });

  const recipientIds = new Set(
    adminUsers.map(user => user.id)
  );

  if (cycle.ticket.assignedAgentId) {
    const agent = await tx.user.findFirst({
      where: {
        id: cycle.ticket.assignedAgentId,
        isActive: true
      },
      select: { id: true }
    });

    if (agent) {
      recipientIds.add(agent.id);
    }
  }

  const label = metricLabel(metric);
  const isWarning = event === 'WARNING';

  const type = isWarning
    ? 'SLA_WARNING'
    : 'SLA_BREACH';

  const body = isWarning
    ? `El ticket ${cycle.ticket.code} alcanzó el 80 % del tiempo permitido para ${label}.`
    : `El ticket ${cycle.ticket.code} excedió el tiempo permitido para ${label}.`;

  const notifications = [];

  for (const recipientUserId of recipientIds) {
    const notification = await tx.notification.create({
      data: {
        recipientUserId,
        ticketId: cycle.ticketId,
        type,
        body,
        dedupeKey: `sla:${cycle.id}:${metric}:${event}:${recipientUserId}`
      }
    });

    notifications.push(notification);
  }

  if (event === 'BREACH') {
    await tx.ticketHistory.create({
      data: {
        ticketId: cycle.ticketId,
        eventType: 'SLA_BREACHED',
        details: {
          metric,
          cycleNumber: cycle.cycleNumber,
          targetMinutes,
          elapsedMinutes: Math.floor(elapsedMinutes),
          observedAt: observedAt.toISOString()
        }
      }
    });
  }

  return notifications;
}

async function evaluateMetric(
  tx: Prisma.TransactionClient,
  cycle: SlaCycleView,
  metric: SlaMetric,
  elapsedMinutes: number,
  observedAt: Date
) {
  const isFirstResponse = metric === 'FIRST_RESPONSE';

  const targetMinutes = isFirstResponse
    ? cycle.firstResponseTargetMinutes
    : cycle.resolutionTargetMinutes;

  const warningAlreadyRecorded = isFirstResponse
    ? cycle.firstWarningAt !== null
    : cycle.resolutionWarningAt !== null;

  const breachAlreadyRecorded = isFirstResponse
    ? cycle.firstBreachedAt !== null
    : cycle.resolutionBreachedAt !== null;

  const evaluation = evaluateSlaMetric(
    elapsedMinutes,
    targetMinutes,
    warningAlreadyRecorded,
    breachAlreadyRecorded
  );

  const notifications = [];

  if (evaluation.warning) {
    const updated = await tx.slaCycle.updateMany({
      where: {
        id: cycle.id,
        ...(isFirstResponse
          ? { firstWarningAt: null }
          : { resolutionWarningAt: null })
      },
      data: isFirstResponse
        ? { firstWarningAt: observedAt }
        : { resolutionWarningAt: observedAt }
    });

    if (updated.count === 1) {
      notifications.push(
        ...await notifyRecipients(
          tx,
          cycle,
          metric,
          'WARNING',
          observedAt,
          elapsedMinutes,
          targetMinutes
        )
      );
    }
  }

  if (evaluation.breach) {
    const updated = await tx.slaCycle.updateMany({
      where: {
        id: cycle.id,
        ...(isFirstResponse
          ? { firstBreachedAt: null }
          : { resolutionBreachedAt: null })
      },
      data: isFirstResponse
        ? { firstBreachedAt: observedAt }
        : { resolutionBreachedAt: observedAt }
    });

    if (updated.count === 1) {
      notifications.push(
        ...await notifyRecipients(
          tx,
          cycle,
          metric,
          'BREACH',
          observedAt,
          elapsedMinutes,
          targetMinutes
        )
      );
    }
  }

  return notifications;
}

export class SlaService {
  async evaluate(now = new Date()) {
    return prisma.$transaction(async tx => {
      // Evita evaluaciones simultáneas entre procesos del backend.
    await tx.$executeRaw`
      SELECT pg_advisory_xact_lock(
        ${LOCK_NAMESPACE}::integer,
        ${LOCK_ID}::integer
      )
    `;

      const [settings, businessHourRows, cycles] = await Promise.all([
        tx.systemSetting.findUnique({
          where: { id: 1 },
          select: { timezone: true }
        }),

        tx.businessHour.findMany({
          where: { isActive: true },
          select: {
            weekday: true,
            startTime: true,
            endTime: true
          },
          orderBy: { weekday: 'asc' }
        }),

        tx.slaCycle.findMany({
          select: cycleView,
          orderBy: [
            { startedAt: 'asc' },
            { cycleNumber: 'asc' }
          ]
        })
      ]);

      if (!settings) {
        throw new Error('No existe la configuración del calendario SLA');
      }

      if (businessHourRows.length === 0) {
        throw new Error('No hay horarios laborales activos');
      }

      const windows = getBusinessWindows(businessHourRows);
      const timezone = settings.timezone;

      // Validar la zona horaria antes de procesar los ciclos.
      new Intl.DateTimeFormat('en-US', { timeZone: timezone });

      const createdNotifications = [];

      for (const cycle of cycles) {
        if (
          cycle.firstResponseTargetMinutes <= 0 ||
          cycle.resolutionTargetMinutes <= 0
        ) {
          console.error(`Objetivos SLA inválidos en ciclo ${cycle.id}`);
          continue;
        }

        // La respuesta humana detiene únicamente su propia medición.
        // Si el ticket se resuelve sin respuesta humana, se evalúa
        // hasta la fecha de resolución.
        const firstResponseEnd =
          cycle.firstRespondedAt ??
          cycle.resolvedAt ??
          now;

        const firstResponseMinutes = calculateBusinessMinutes(
          cycle.startedAt,
          firstResponseEnd,
          windows,
          timezone,
          cycle.firstResponseTargetMinutes + 1
        );

        const resolutionEnd = cycle.resolvedAt ?? now;

        const resolutionMinutes = calculateBusinessMinutes(
          cycle.startedAt,
          resolutionEnd,
          windows,
          timezone,
          cycle.resolutionTargetMinutes + 1
        );

        const firstNotifications = await evaluateMetric(
          tx,
          cycle,
          'FIRST_RESPONSE',
          firstResponseMinutes,
          firstResponseEnd
        );

        const resolutionNotifications = await evaluateMetric(
          tx,
          cycle,
          'RESOLUTION',
          resolutionMinutes,
          resolutionEnd
        );

        createdNotifications.push(
          ...firstNotifications,
          ...resolutionNotifications
        );
      }

      return {
        evaluatedCycles: cycles.length,
        notifications: createdNotifications
      };
    }, {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      timeout: 60000
    });
  }
}

export const slaService = new SlaService();