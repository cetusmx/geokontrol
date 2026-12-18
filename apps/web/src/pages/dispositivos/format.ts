import type { DeviceUnitRef, DeviceVerificationStatus } from '@geokontrol/core';
import { APP_TIMEZONE, formatDateTime } from '../../lib/datetime.js';

/** Cadencia de refresco de salud mientras la pestaña está visible (30–60 s). */
export const DEVICES_HEALTH_REFRESH_MS = 45_000;

export function formatAge(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) {
    return 'sin dato';
  }
  const total = Math.max(0, Math.floor(seconds));
  if (total < 60) return `hace ${total} s`;
  const minutes = Math.floor(total / 60);
  if (minutes < 60) return `hace ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    const rest = minutes % 60;
    return rest > 0 ? `hace ${hours} h ${rest} min` : `hace ${hours} h`;
  }
  const days = Math.floor(hours / 24);
  return `hace ${days} d`;
}

export function formatDeviceDate(iso: string | null | undefined): string {
  if (!iso) return 'sin dato';
  return formatDateTime(iso);
}

export function formatDeviceTimestamp(iso: string | null | undefined): string {
  if (!iso) return 'sin dato';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'sin dato';
  return new Intl.DateTimeFormat('es-MX', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
    timeZone: APP_TIMEZONE,
  }).format(date);
}

export function formatUnitLabel(unit: DeviceUnitRef): string {
  const base = unit.plate ? `${unit.code} · ${unit.plate}` : unit.code;
  return unit.isActive ? base : `${base} · inactiva`;
}

export function formatUnitPlain(unit: DeviceUnitRef): string {
  return unit.plate ? `${unit.code} · ${unit.plate}` : unit.code;
}

export function verificationLabel(status: DeviceVerificationStatus): string {
  if (status === 'verificada') return 'verificada';
  if (status === 'pendiente_revision') return 'pendiente de revisión';
  return 'sin verificar';
}

export function verificationTone(status: DeviceVerificationStatus): 'ok' | 'warn' | 'neutral' {
  if (status === 'verificada') return 'ok';
  if (status === 'pendiente_revision') return 'warn';
  return 'neutral';
}

export function linkEventLabel(event: string): string {
  switch (event) {
    case 'alta':
      return 'alta';
    case 'vinculo':
      return 'vínculo';
    case 'reasignacion':
      return 'reasignación';
    case 'repuesto':
      return 'repuesto';
    case 'baja_vinculo':
      return 'baja de vínculo';
    case 'baja_localizador':
      return 'baja de localizador';
    default:
      return event;
  }
}
