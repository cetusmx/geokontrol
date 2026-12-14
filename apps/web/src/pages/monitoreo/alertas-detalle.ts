import type { AlertType, TelemetryAlert } from '@geokontrol/core';
import { formatClock, APP_TIMEZONE } from '../../lib/datetime.js';

/**
 * Texto operativo de cada tipo de alerta (`EXPERIENCE.md`: español directo,
 * sin exclamaciones). No se inventan tipos nuevos: son los siete del contrato.
 */
export const ALERT_LABELS: Record<AlertType, string> = {
  arranque_sin_telemetria: 'Arranque sin telemetría',
  demora: 'Demora',
  salida_de_corredor: 'Salida de corredor',
  corralon_fuera_de_hora: 'Corralón fuera de hora',
  envios_abiertos: 'Envíos abiertos',
  cierre_sugerido: 'Cierre sugerido',
  viaje_sin_cerrar: 'Viaje sin cerrar',
};

/** Semánticos de `DESIGN.md`: desvío en `danger`, demora y avisos en `warn`. */
export function alertTone(type: AlertType): string {
  if (type === 'salida_de_corredor') {
    return 'bg-[var(--danger-bg)] text-[var(--danger-fg)]';
  }
  if (
    type === 'demora' ||
    type === 'arranque_sin_telemetria' ||
    type === 'corralon_fuera_de_hora'
  ) {
    return 'bg-[var(--warn-bg)] text-[var(--warn-fg)]';
  }
  return 'bg-[var(--muted)] text-[var(--ink)]';
}

function detailNumber(detail: Record<string, unknown>, key: string): number | null {
  const value = detail[key];
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) {
    return Number(value);
  }
  return null;
}

function detailText(detail: Record<string, unknown>, key: string): string | null {
  const value = detail[key];
  if (typeof value === 'string' && value.trim() !== '') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'boolean') return value ? 'sí' : 'no';
  return null;
}

/** La hora esperada llega de una columna `TIME` como `HH:MM:SS`; se pinta `HH:MM`. */
function expectedArrivalClock(value: string): string {
  // La columna es `TIME` y llega como `HH:MM:SS`; la fila dice la hora del aviso.
  const match = /^(\d{2}:\d{2})/.exec(value);
  return match ? match[1]! : value;
}

/**
 * Detalle que sustenta la decisión del supervisor (`E05-REQ-36`). Sale de
 * `alerts.detail`, que el backend escribe con la hora del hecho: la pantalla no
 * recalcula distancias ni demoras (`INV-13`). Un tipo sin una forma propia no
 * inventa texto.
 */
export function alertDetail(alert: TelemetryAlert): string | null {
  const detail = alert.detail ?? {};
  if (alert.type === 'salida_de_corredor') {
    const distance = detailNumber(detail, 'distanceM');
    const width = detailNumber(detail, 'corridorWidthM');
    if (distance === null || width === null) return null;
    // La versión de la ruta es vocabulario interno: el supervisor decide con la
    // distancia y el ancho, no con el número de versión.
    return `a ${Math.round(distance)} m del corredor de ${Math.round(width)} m`;
  }

  if (alert.type === 'demora') {
    const etaAt = detailText(detail, 'etaAt');
    const minutes = detailNumber(detail, 'delayMinutes');
    const parts: string[] = [];
    if (etaAt !== null) parts.push(`ETA ${formatClock(etaAt, APP_TIMEZONE)}`);
    if (minutes !== null) parts.push(`${Math.round(minutes)} min de retraso`);
    return parts.length > 0 ? parts.join(' · ') : null;
  }

  if (alert.type === 'corralon_fuera_de_hora') {
    const expected = detailText(detail, 'expectedArrival');
    const tolerance = detailNumber(detail, 'toleranceMinutes');
    // El plazo lo calcula el backend con la zona de la instalación y llega en
    // `detail`: la pantalla no lo re-deriva (`INV-13`).
    const deadline = detailText(detail, 'deadlineAt');
    if (expected === null) return null;
    const parts = [`sin entrada al corralón desde las ${expectedArrivalClock(expected)}`];
    if (tolerance !== null) parts.push(`${Math.round(tolerance)} min de tolerancia`);
    if (deadline !== null) parts.push(`plazo ${formatClock(deadline, APP_TIMEZONE)}`);
    return parts.join(' · ');
  }

  if (alert.type === 'arranque_sin_telemetria') {
    const startedAt = detailText(detail, 'startedAt');
    const windowMinutes = detailNumber(detail, 'windowMinutes');
    if (startedAt === null) return null;
    const window = windowMinutes === null ? '' : ` en los ${Math.round(windowMinutes)} min previos`;
    return `arrancó ${formatClock(startedAt, APP_TIMEZONE)} sin punto válido${window}`;
  }

  return null;
}
