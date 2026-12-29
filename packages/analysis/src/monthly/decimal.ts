export function roundSignedValue(value: number, decimals: number): number {
  if (!Number.isFinite(value)) return 0;
  const scale = 10 ** decimals;
  // El epsilon neutraliza el error binario en fronteras como 1.005 * 100.
  const rounded = Math.floor(Math.abs(value) * scale + 0.5 + 1e-9) / scale;
  return rounded === 0 ? 0 : (value < 0 ? -1 : 1) * rounded;
}

export function formatSignedDecimal(value: number, decimals: number): string {
  const rounded = roundSignedValue(value, decimals);
  const fixed = Math.abs(rounded).toFixed(decimals);
  if (Number(fixed) === 0) return (0).toFixed(decimals);
  return `${rounded > 0 ? '+' : '-'}${fixed}`;
}

export function formatPlainDecimal(value: number, decimals: number): string {
  const rounded = roundSignedValue(value, decimals);
  return (rounded === 0 ? 0 : rounded).toFixed(decimals);
}

export function normalizeDecimal2(value: string | number | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return null;
  return numeric.toFixed(2);
}

export function formatKmFromMeters(distanceM: number): string {
  const cents = Math.floor((Math.max(0, distanceM) + 5) / 10);
  const whole = Math.floor(cents / 100);
  const fraction = String(cents % 100).padStart(2, '0');
  return `${whole}.${fraction}`;
}
