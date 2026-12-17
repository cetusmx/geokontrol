import { formatTripFolio } from '@geokontrol/core';
import {
  APP_TIMEZONE,
  formatClock as formatClockBase,
  formatDateTime,
} from '../../lib/datetime.js';

export function formatClock(
  iso: string | null | undefined,
  timeZone: string = APP_TIMEZONE,
): string {
  return formatClockBase(iso, timeZone);
}

export function formatDateOnly(value: string | null | undefined): string {
  if (!value) return '—';
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return value;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return new Intl.DateTimeFormat('es-MX', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}

export function formatShortDate(value: string | null | undefined): string {
  if (!value) return '—';
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return value;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return new Intl.DateTimeFormat('es-MX', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).format(date);
}

export function tripFolio(tripNumber: number): string {
  return formatTripFolio(tripNumber);
}

export function signedMinutes(value: number | null | undefined): string {
  if (value === null || value === undefined) return 'No comparable';
  if (value > 0) return `+${value} min`;
  if (value < 0) return `−${Math.abs(value)} min`;
  return '0 min';
}

export function signedSeconds(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—';
  const formatted = Math.abs(value).toLocaleString('es-MX');
  if (value > 0) return `+${formatted} s`;
  if (value < 0) return `−${formatted} s`;
  return '0 s';
}

export function formatDurationLong(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return '—';
  const sign = seconds < 0 ? '−' : '';
  const totalMinutes = Math.round(Math.abs(seconds) / 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${sign}${minutes} min`;
  return `${sign}${hours} h ${String(minutes).padStart(2, '0')} min`;
}

export function formatKm(meters: number | null | undefined): string {
  if (meters === null || meters === undefined) return '—';
  return `${(meters / 1000).toFixed(1)} km`;
}

export function formatPercent(ratio: string): string {
  const parsed = Number(ratio);
  if (!Number.isFinite(parsed)) return ratio;
  return `${(parsed * 100).toFixed(2)}%`;
}

export function orderStatusLabel(status: string): string {
  switch (status) {
    case 'capturado':
      return 'Capturado';
    case 'asignado':
      return 'Asignado';
    case 'cancelacion_solicitada':
      return 'Cancelación solicitada';
    case 'cancelado':
      return 'Cancelado';
    default:
      return status;
  }
}

export function stopTypeLabel(stopType: string): string {
  switch (stopType) {
    case 'gasolinera':
      return 'Gasolinera';
    case 'comida':
      return 'Comida';
    case 'almacen':
      return 'Almacén';
    default:
      return stopType;
  }
}

export function portionLabel(portion: string): string {
  switch (portion) {
    case 'completa':
      return 'Viaje completo';
    case 'antes_del_cierre':
      return 'Pieza anterior al corte';
    case 'despues_de_apertura':
      return 'Pieza posterior a la apertura';
    case 'entre_cortes':
      return 'Pieza entre cortes';
    default:
      return portion;
  }
}

export { APP_TIMEZONE, formatDateTime };
