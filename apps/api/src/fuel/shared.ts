import {
  AppError,
  ERROR_CODES,
  FUEL_OVERVIEW_DEFAULT_DAYS,
  FUEL_OVERVIEW_MAX_DAYS,
  getTodayInTimezone,
  isValidCalendarDate,
} from '@geokontrol/core';

export function iso(value: Date | string): string {
  return new Date(value).toISOString();
}

export function isoOrNull(value: Date | string | null): string | null {
  return value === null ? null : iso(value);
}

export function formatFixed(value: string | number, scale: number): string {
  const raw = String(value).trim();
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(raw);
  if (!match) return raw;
  const sign = match[1] ?? '';
  const whole = match[2]!;
  const fraction = ((match[3] ?? '') + '0'.repeat(scale)).slice(0, scale);
  return scale === 0 ? `${sign}${whole}` : `${sign}${whole}.${fraction}`;
}

export function parseJsonArray<T>(value: unknown): T[] {
  if (Array.isArray(value)) return value as T[];
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value) as unknown;
      return Array.isArray(parsed) ? (parsed as T[]) : [];
    } catch {
      return [];
    }
  }
  return [];
}

export function assertValidFuelDateRange(from: string | undefined, to: string | undefined): void {
  if (from && to && from > to) {
    const message = 'La fecha Desde no puede ser posterior a Hasta.';
    throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, message, {
      from: [message],
      to: [message],
    });
  }
}

function shiftCalendarDate(date: string, days: number): string {
  const [year, month, day] = date.split('-').map(Number);
  const shifted = new Date(Date.UTC(year!, month! - 1, day! + days));
  return [
    String(shifted.getUTCFullYear()).padStart(4, '0'),
    String(shifted.getUTCMonth() + 1).padStart(2, '0'),
    String(shifted.getUTCDate()).padStart(2, '0'),
  ].join('-');
}

function inclusiveCalendarDays(from: string, to: string): number {
  const [fromYear, fromMonth, fromDay] = from.split('-').map(Number);
  const [toYear, toMonth, toDay] = to.split('-').map(Number);
  const fromMs = Date.UTC(fromYear!, fromMonth! - 1, fromDay!);
  const toMs = Date.UTC(toYear!, toMonth! - 1, toDay!);
  return Math.round((toMs - fromMs) / 86_400_000) + 1;
}

function fuelRangeError(message: string): never {
  throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, message, {
    from: [message],
    to: [message],
  });
}

/**
 * Ventana efectiva de `GET /api/v1/fuel/overview` (`AD-58`): sin fechas usa
 * los últimos 30 días calendario locales; con fechas exige ambos extremos,
 * `from <= to` y como máximo 366 días calendario inclusivos.
 */
export function resolveFuelOverviewDateRange(options: {
  from?: string;
  to?: string;
  appTimezone: string;
  now?: Date;
}): { from: string; to: string } {
  const { from, to, appTimezone, now } = options;
  if ((from === undefined) !== (to === undefined)) {
    fuelRangeError('Debes indicar Desde y Hasta.');
  }
  if (from === undefined && to === undefined) {
    const today = getTodayInTimezone(appTimezone, now);
    return {
      from: shiftCalendarDate(today, -(FUEL_OVERVIEW_DEFAULT_DAYS - 1)),
      to: today,
    };
  }
  if (!isValidCalendarDate(from!) || !isValidCalendarDate(to!)) {
    fuelRangeError('Indica fechas válidas para Desde y Hasta.');
  }
  if (from! > to!) {
    fuelRangeError('La fecha Desde no puede ser posterior a Hasta.');
  }
  if (inclusiveCalendarDays(from!, to!) > FUEL_OVERVIEW_MAX_DAYS) {
    fuelRangeError(`El rango no puede exceder ${FUEL_OVERVIEW_MAX_DAYS} días calendario.`);
  }
  return { from: from!, to: to! };
}
