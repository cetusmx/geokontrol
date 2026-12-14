import {
  dayRangeInTimezone,
  getTodayInTimezone,
} from '@geokontrol/core';
import { PHONE_MATCH_SECONDS } from '@geokontrol/telemetry';

/** Superficie mínima de base: vale un `Pool`, un cliente o un doble. */
export interface JourneyDb {
  query<T = Record<string, unknown>>(
    text: string,
    values?: unknown[],
  ): Promise<{ rows: T[]; rowCount: number | null }>;
}

export interface LoadJourneyOptions {
  unitId: string;
  /** `YYYY-MM-DD` ya validado por el esquema de la ruta; sin ella, hoy. */
  date?: string;
  appTimezone: string;
  now?: Date;
}

export interface JourneyDayWindow {
  date: string;
  from: Date;
  to: Date;
  windowFrom: Date;
  windowTo: Date;
}

/**
 * Ventana del día en `APP_TIMEZONE`, consultada como rango UTC semiabierto, y
 * ventana ensanchada de puntos para la preferencia de fuentes.
 */
export function resolveJourneyDay(options: LoadJourneyOptions): JourneyDayWindow {
  const now = options.now ?? new Date();
  const date = options.date ?? getTodayInTimezone(options.appTimezone, now);
  const range = dayRangeInTimezone(options.appTimezone, date);
  const from = new Date(range.from);
  const to = new Date(range.to);
  // Los vecinos del borde: la deducción de `isPreferred` necesita el par
  // completo aunque uno de los dos caiga fuera del día.
  const neighborMs = PHONE_MATCH_SECONDS * 1000;
  const windowFrom = new Date(from.getTime() - neighborMs);
  const windowTo = new Date(to.getTime() + neighborMs);
  return { date, from, to, windowFrom, windowTo };
}

export function iso(value: Date | string | null): string | null {
  return value === null ? null : new Date(value).toISOString();
}

export function toNumber(value: string | number | null): number | null {
  return value === null ? null : Number(value);
}

export function isInside(value: string, from: Date, to: Date): boolean {
  const at = Date.parse(value);
  return at >= from.getTime() && at < to.getTime();
}
