import { AppError, ERROR_CODES } from '@geokontrol/core';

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
