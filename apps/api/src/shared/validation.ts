import { AppError, ERROR_CODES } from '@geokontrol/core';

export const MIN_SAFE_YEAR = 1;
export const MAX_SAFE_YEAR = 9999;

export function invalidBatch(fields: Record<string, string[]>): AppError {
  return new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Datos de entrada inválidos.', fields);
}

/**
 * Comprueba que un instante corregido sea representable en PostgreSQL
 * (`TIMESTAMPTZ`): fecha finita con año UTC entre 1 y 9999.
 */
export function isSafeCorrectedDate(date: Date): boolean {
  if (!Number.isFinite(date.getTime())) return false;
  const year = date.getUTCFullYear();
  return year >= MIN_SAFE_YEAR && year <= MAX_SAFE_YEAR;
}
