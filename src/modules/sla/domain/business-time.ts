
export interface BusinessWindow {
  weekday: number;
  startMinute: number;
  endMinute: number;
}

interface ZonedParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  weekday: string;
}

function getZonedParts(
  date: Date,
  formatter: Intl.DateTimeFormat
): ZonedParts {
  const parts = new Map(
    formatter.formatToParts(date).map(part => [part.type, part.value])
  );

  return {
    year: Number(parts.get('year')),
    month: Number(parts.get('month')),
    day: Number(parts.get('day')),
    hour: Number(parts.get('hour')),
    minute: Number(parts.get('minute')),
    second: Number(parts.get('second')),
    weekday: parts.get('weekday')!
  };
}

function localTimeToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  formatter: Intl.DateTimeFormat
): Date {
  const target = Date.UTC(year, month - 1, day, hour, minute);
  let candidate = target;

  // Ajustar la hora UTC hasta representar la hora local solicitada.
  for (let attempt = 0; attempt < 4; attempt++) {
    const parts = getZonedParts(new Date(candidate), formatter);

    const represented = Date.UTC(
      parts.year,
      parts.month - 1,
      parts.day,
      parts.hour,
      parts.minute,
      parts.second
    );

    const difference = target - represented;

    if (difference === 0) {
      break;
    }

    candidate += difference;
  }

  return new Date(candidate);
}

const weekdays: Record<string, number> = {
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
  Sun: 7
};

/**
 * Calcula los minutos transcurridos dentro del horario laboral.
 *
 * Los horarios se interpretan en la zona horaria configurada.
 * Las fechas de entrada y salida deben representar instantes UTC.
 *
 * limitMinutes permite detener el cálculo cuando ya se alcanzó
 * el tiempo necesario para evaluar un objetivo SLA.
 */
export function calculateBusinessMinutes(
  startAt: Date,
  endAt: Date,
  windows: readonly BusinessWindow[],
  timezone: string,
  limitMinutes = Number.POSITIVE_INFINITY
): number {
  const startMs = startAt.getTime();
  const endMs = endAt.getTime();

  if (
    !Number.isFinite(startMs) ||
    !Number.isFinite(endMs) ||
    !Number.isFinite(limitMinutes) && limitMinutes !== Infinity
  ) {
    throw new Error('Parámetros inválidos para calcular el tiempo laboral');
  }

  if (endMs <= startMs || limitMinutes <= 0 || windows.length === 0) {
    return 0;
  }

  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23'
  });

  const first = getZonedParts(startAt, formatter);
  const last = getZonedParts(endAt, formatter);

  const firstDay = Date.UTC(first.year, first.month - 1, first.day);
  const lastDay = Date.UTC(last.year, last.month - 1, last.day);

  const windowsByDay = new Map<number, BusinessWindow[]>();

  for (const window of windows) {
    if (
      !Number.isInteger(window.weekday) ||
      window.weekday < 1 ||
      window.weekday > 7 ||
      !Number.isInteger(window.startMinute) ||
      !Number.isInteger(window.endMinute) ||
      window.startMinute < 0 ||
      window.endMinute > 1440 ||
      window.startMinute >= window.endMinute
    ) {
      throw new Error('Horario laboral inválido');
    }

    const existing = windowsByDay.get(window.weekday) ?? [];
    existing.push(window);
    windowsByDay.set(window.weekday, existing);
  }

  let totalMinutes = 0;

  for (
    let currentDay = firstDay;
    currentDay <= lastDay;
    currentDay += 86400000
  ) {
    const date = new Date(currentDay);
    const weekday = date.getUTCDay() || 7;
    const dailyWindows = windowsByDay.get(weekday) ?? [];

    for (const window of dailyWindows) {
      const startHour = Math.floor(window.startMinute / 60);
      const startMinute = window.startMinute % 60;

      const endHour = Math.floor(window.endMinute / 60);
      const endMinute = window.endMinute % 60;

      const windowStart = localTimeToUtc(
        date.getUTCFullYear(),
        date.getUTCMonth() + 1,
        date.getUTCDate(),
        startHour,
        startMinute,
        formatter
      ).getTime();

      const windowEnd = window.endMinute === 1440
        ? localTimeToUtc(
            date.getUTCFullYear(),
            date.getUTCMonth() + 1,
            date.getUTCDate() + 1,
            0,
            0,
            formatter
          ).getTime()
        : localTimeToUtc(
            date.getUTCFullYear(),
            date.getUTCMonth() + 1,
            date.getUTCDate(),
            endHour,
            endMinute,
            formatter
          ).getTime();

      const overlapStart = Math.max(startMs, windowStart);
      const overlapEnd = Math.min(endMs, windowEnd);

      if (overlapEnd > overlapStart) {
        totalMinutes += (overlapEnd - overlapStart) / 60000;
      }

      if (totalMinutes >= limitMinutes) {
        return limitMinutes;
      }
    }
  }

  return totalMinutes;
}