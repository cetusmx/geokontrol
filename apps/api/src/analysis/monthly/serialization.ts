import { AppError, ERROR_CODES } from '@geokontrol/core';

export function iso(value: Date | string): string {
  return new Date(value).toISOString();
}

export function isoOrNull(value: Date | string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function parseJsonObject(value: unknown): Record<string, unknown> {
  if (value === null || value === undefined) return {};
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value) as unknown;
      return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {};
    } catch {
      return {};
    }
  }
  return typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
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

export function validationError(
  fields: Record<string, string[]>,
  message = 'Datos de entrada inválidos.',
): AppError {
  return new AppError(400, ERROR_CODES.VALIDATION_ERROR, message, fields);
}

export function periodNotClosedError(): AppError {
  return new AppError(
    409,
    ERROR_CODES.MONTHLY_PERIOD_NOT_CLOSED,
    'El periodo aún está en conciliación; el informe definitivo no está disponible.',
  );
}

export function monthFromDate(value: Date | string): string {
  if (typeof value === 'string') return value.slice(0, 7);
  return value.toISOString().slice(0, 7);
}

export function periodMonthLabel(value: Date | string): string {
  const month = monthFromDate(value);
  return month;
}
export function normalizeDecimal2OrNull(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return null;
  return numeric.toFixed(2);
}

export function normalizeDecimal1(value: unknown): string {
  return Number(value ?? 0).toFixed(1);
}
