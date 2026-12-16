/**
 * Única conversión de consumo canónico (L/100 km) a la unidad de presentación
 * (km/L), con cuatro decimales (`AD-53`, `E04-REQ-64`). `null` o un valor no
 * positivo no tienen conversión válida.
 */
export function l100kmToKmPerL(value: string | number | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const numeric = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) return null;
  const converted = 100 / numeric;
  return (Math.round(converted * 10_000) / 10_000).toFixed(4);
}
