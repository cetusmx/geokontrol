const DEFAULT_TIMEZONE = 'America/Mexico_City';

/**
 * Zona de la empresa tal como la configuran `DispatchPage` y `MostradorPage`,
 * para que el mismo instante se pinte igual en todas las pantallas.
 */
export const APP_TIMEZONE =
  (import.meta.env.VITE_APP_TIMEZONE as string | undefined) || DEFAULT_TIMEZONE;

/**
 * Hora de reloj en la zona de la empresa: el cálculo del viaje vive en el
 * backend (INV-13) y aquí solo se presenta.
 */
export function formatClock(
  iso: string | null | undefined,
  timeZone: string = DEFAULT_TIMEZONE,
): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('es-MX', {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone,
  }).format(date);
}

/**
 * `usuario · dd mmm hh:mm` del último cambio de una fila del catálogo
 * (E09-REQ-26). Sin usuario no hay nombre y la celda dice `—`, nunca un id.
 */
export function formatLastChange(
  name: string | null | undefined,
  iso: string | null | undefined,
  timeZone: string = DEFAULT_TIMEZONE,
): string {
  const author = name?.trim() ? name.trim() : '—';
  if (!iso) return author;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return author;
  const stamp = new Intl.DateTimeFormat('es-MX', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone,
  }).format(date);
  return `${author} · ${stamp}`;
}

/** Duración legible en horas y minutos a partir de los segundos del backend. */
export function formatDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return '—';
  const totalMinutes = Math.max(0, Math.round(seconds / 60));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${minutes} min`;
  return `${hours} h ${String(minutes).padStart(2, '0')} min`;
}

/** Cuenta regresiva `mm:ss` del contador de reserva. */
export function formatCountdown(milliseconds: number): string {
  const clamped = Math.max(0, milliseconds);
  const totalSeconds = Math.floor(clamped / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

function timezoneOffsetMs(date: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(date);
  const value = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  const asUtc = Date.UTC(
    value('year'),
    value('month') - 1,
    value('day'),
    value('hour') % 24,
    value('minute'),
    value('second'),
  );
  return asUtc - date.getTime();
}

/** `15 dic 18:05` en la zona de la aplicación. */
export function formatDateTime(
  iso: string | null | undefined,
  timeZone: string = DEFAULT_TIMEZONE,
): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('es-MX', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone,
  }).format(date);
}

/** `2026-12-15T18:05` en la zona de la aplicación, para un input datetime-local. */
export function toLocalDateTimeInput(
  iso: string | null | undefined,
  timeZone: string = DEFAULT_TIMEZONE,
): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(date);
  const value = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  return `${value('year')}-${value('month')}-${value('day')}T${value('hour')}:${value('minute')}`;
}

/** Convierte `YYYY-MM-DDTHH:mm` de la zona de la aplicación al ISO UTC de la API. */
export function localDateTimeToIso(
  value: string,
  timeZone: string = DEFAULT_TIMEZONE,
): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hours = Number(match[4]);
  const minutes = Number(match[5]);
  if (hours > 23 || minutes > 59) return null;
  const calendar = new Date(Date.UTC(year, month - 1, day));
  if (
    calendar.getUTCFullYear() !== year ||
    calendar.getUTCMonth() !== month - 1 ||
    calendar.getUTCDate() !== day
  ) {
    return null;
  }
  const wallUtcMs = Date.UTC(year, month - 1, day, hours, minutes, 0, 0);
  let guess = wallUtcMs - timezoneOffsetMs(new Date(wallUtcMs), timeZone);
  guess = wallUtcMs - timezoneOffsetMs(new Date(guess), timeZone);
  const result = new Date(guess);
  return Number.isNaN(result.getTime()) ? null : result.toISOString();
}

/**
 * Convierte una hora de reloj `HH:MM` de la zona de la empresa al instante ISO
 * que entiende la API. Dos pasadas para resolver el horario de verano.
 */
export function wallClockToIso(
  value: string,
  timeZone: string = DEFAULT_TIMEZONE,
  reference: Date = new Date(),
): string | null {
  const match = /^(\d{2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;

  const dateParts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(reference);
  const value2 = (type: string) => Number(dateParts.find((part) => part.type === type)?.value);
  const year = value2('year');
  const month = value2('month');
  const day = value2('day');

  const wallUtcMs = Date.UTC(year, month - 1, day, hours, minutes, 0, 0);
  let guess = wallUtcMs - timezoneOffsetMs(new Date(wallUtcMs), timeZone);
  guess = wallUtcMs - timezoneOffsetMs(new Date(guess), timeZone);
  const result = new Date(guess);
  return Number.isNaN(result.getTime()) ? null : result.toISOString();
}
