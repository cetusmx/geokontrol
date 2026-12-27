export function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

export function toIsoNullable(
  value: Date | string | null | undefined,
): string | null {
  if (value === null || value === undefined) return null;
  return toIso(value);
}

export function toDateOnly(value: Date | string): string {
  if (typeof value === 'string') return value.slice(0, 10);
  return value.toISOString().slice(0, 10);
}
