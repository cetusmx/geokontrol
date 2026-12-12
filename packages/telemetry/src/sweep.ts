/**
 * Ventana del barrido. El solape de 10 minutos es deliberado: cuesta puntos
 * duplicados que `ON CONFLICT DO NOTHING` absorbe y evita perder el que llegó
 * justo en el borde. Sin cursor —primer barrido tras el alta— se piden las
 * últimas 24 h.
 */

export const SWEEP_INTERVAL_MINUTES = 5;
export const SWEEP_OVERLAP_MINUTES = 10;
export const SWEEP_FIRST_RUN_LOOKBACK_HOURS = 24;

const MINUTE_MS = 60_000;

export interface SweepWindow {
  from: Date;
  to: Date;
}

/**
 * `cursor` es la última hora de origen confirmada del equipo; acepta `Date` o la
 * cadena que devuelve un doble de pruebas.
 */
export function computeSweepWindow(
  cursor: Date | string | null | undefined,
  now: Date = new Date(),
): SweepWindow {
  const cursorDate = toDate(cursor);
  if (cursorDate === null) {
    return {
      from: new Date(now.getTime() - SWEEP_FIRST_RUN_LOOKBACK_HOURS * 60 * MINUTE_MS),
      to: now,
    };
  }
  return {
    from: new Date(cursorDate.getTime() - SWEEP_OVERLAP_MINUTES * MINUTE_MS),
    to: now,
  };
}

function toDate(value: Date | string | null | undefined): Date | null {
  if (value === null || value === undefined) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}
