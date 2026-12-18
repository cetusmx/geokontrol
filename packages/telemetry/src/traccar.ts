import type { QuarantineReason, TelemetrySource } from '@geokontrol/core';

/**
 * Mapeo del sobre de reenvío de Traccar al evento interno de telemetría.
 *
 * El sobre es el JSON que Traccar publica en su *forwarding*, no una invención
 * nuestra. `device.uniqueId` es la identidad del equipo; `device.id`,
 * `position.id` y `position.deviceId` son identificadores internos de Traccar y
 * **nunca** se guardan (`AD-29`): la secuencia local de Traccar se rompe al
 * reconstruir su base y el `deviceId` no dice qué camión es.
 *
 * Un sobre que no mapea no es un error del cliente: se cuarentena crudo para
 * que un cambio de versión se vea en una pantalla y no en la métrica (D-6).
 */

/** Nudos → km/h. Traccar entrega `speed` en nudos; la base guarda km/h. */
export const KNOTS_TO_KMH = 1.852;

/**
 * Precisión máxima de un punto del teléfono. Por encima se guarda con
 * `valid = false` y no mueve posición viva ni geocercas: ochocientos metros de
 * error moverían el corredor de una unidad que solo lleva teléfono.
 */
export const PHONE_MAX_ACCURACY_M = 100;

export interface TelemetryEvent {
  /** Fuente declarada del punto (INV-1). */
  source: TelemetrySource;
  /** Identidad que entra en la llave de contenido: el IMEI o el clientId del teléfono. */
  identity: string;
  /** IMEI del localizador; nulo en un punto del teléfono. */
  imei: string | null;
  /** Unidad ya resuelta por el llamador. El localizador la resuelve al guardar. */
  unitId?: string | null;
  /** `devices.id` cuando ya se conoce. */
  deviceId?: string | null;
  /** Hora del equipo en UTC (INV-2); nunca la hora de llegada. */
  originTime: Date;
  lat: number;
  lng: number;
  speedKmh: number | null;
  headingDeg: number | null;
  ignition: boolean | null;
  /** Voltaje del reporte en voltios (AD-71); opcional, nunca cuarentena. */
  voltageV?: number | null;
  /** Versión de firmware reportada por el equipo (AD-71); opcional. */
  firmware?: string | null;
  valid: boolean;
  accuracyM: number | null;
  /** Sobre original, para guardarlo crudo si acaba en cuarentena. */
  raw?: unknown;
}

export interface MappedEnvelope {
  kind: 'event';
  event: TelemetryEvent;
}

export interface QuarantinedEnvelope {
  kind: 'quarantine';
  reason: QuarantineReason;
  raw: unknown;
  imei: string | null;
  originTime: Date | null;
  source: TelemetrySource;
}

export type EnvelopeMapping = MappedEnvelope | QuarantinedEnvelope;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function asString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

/** Un IMEI (15 dígitos) o un IMEISV (16, o 17 con ceros): un `uniqueId` que no lo sea es un error de contrato. */
export function isImeiLike(value: string): boolean {
  return /^\d{14,17}$/.test(value);
}

/** `fixTime` llega con desplazamiento UTC; se normaliza a instante UTC. */
export function parseFixTime(value: unknown): Date | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value === 'number' && Number.isFinite(value)) {
    const fromEpoch = new Date(value);
    return Number.isNaN(fromEpoch.getTime()) ? null : fromEpoch;
  }
  if (typeof value !== 'string' || value.trim() === '') return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/** Convierte nudos a km/h con dos decimales, que es lo que guarda la columna. */
export function knotsToKmh(knots: number): number {
  return Math.round(knots * KNOTS_TO_KMH * 100) / 100;
}

/**
 * Rumbo entero y normalizado módulo 360 para caber en `heading_deg SMALLINT`
 * con su `CHECK BETWEEN 0 AND 359`. Un `course` nulo se ignora.
 */
export function normalizeHeading(course: number): number {
  const rounded = Math.round(course);
  return ((rounded % 360) + 360) % 360;
}

/**
 * Validez del punto. Un punto sin fix se guarda con `valid = false`: es
 * evidencia de bloqueo, no basura (D-3). Un punto del teléfono pierde validez
 * cuando su precisión supera {@link PHONE_MAX_ACCURACY_M}; sin esa regla un
 * punto con ochocientos metros de error movería el corredor y el corralón de una
 * unidad que solo lleva teléfono.
 */
export function isPointValid(
  event: Pick<TelemetryEvent, 'source' | 'valid' | 'accuracyM'>,
): boolean {
  if (!event.valid) return false;
  if (
    event.source === 'telefono' &&
    event.accuracyM !== null &&
    event.accuracyM > PHONE_MAX_ACCURACY_M
  ) {
    return false;
  }
  return true;
}

function quarantine(
  raw: unknown,
  imei: string | null,
  originTime: Date | null,
): QuarantinedEnvelope {
  return {
    kind: 'quarantine',
    reason: 'payload_invalido',
    raw,
    imei,
    originTime,
    // Una cuarentena por sobre ilegible también declara fuente: la columna es
    // NOT NULL y el camino que la produjo es el del localizador.
    source: 'localizador',
  };
}

/**
 * Decide entre evento y cuarentena. Es el único mapeo del proyecto: el push y el
 * barrido lo comparten (`AD-29`, `AD-30`).
 */
export function mapTraccarEnvelope(raw: unknown): EnvelopeMapping {
  if (!isRecord(raw)) return quarantine(raw, null, null);

  const device = isRecord(raw.device) ? raw.device : null;
  const position = isRecord(raw.position) ? raw.position : null;
  const uniqueId = device ? asString(device.uniqueId) : null;
  const originTime = position ? parseFixTime(position.fixTime) : null;

  if (!uniqueId || !isImeiLike(uniqueId) || !originTime) {
    return quarantine(raw, uniqueId, originTime);
  }

  const lat = asNumber(position!.latitude);
  const lng = asNumber(position!.longitude);
  if (
    lat === null ||
    lng === null ||
    lat < -90 ||
    lat > 90 ||
    lng < -180 ||
    lng > 180
  ) {
    return quarantine(raw, uniqueId, originTime);
  }

  const knots = asNumber(position!.speed);
  const course = asNumber(position!.course);
  const attributes = isRecord(position!.attributes) ? position!.attributes : null;
  const ignition =
    attributes && typeof attributes.ignition === 'boolean' ? attributes.ignition : null;
  const power = attributes ? asNumber(attributes.power) : null;
  // `telemetry_points.voltage_v` admite 0..60 V: un atributo ausente o fuera de
  // rango queda nulo sin cuarentenar el punto (AD-71, OQ-E07-3).
  const voltageV =
    power === null || power < 0 || power > 60 ? null : Math.round(power * 100) / 100;
  const rawFirmware = attributes ? asString(attributes.softwareVersion) : null;
  // El firmware reportado es una sugerencia acotada: un atributo absurdo no
  // debe engordar `devices` ni la respuesta de salud.
  const firmware =
    rawFirmware !== null && rawFirmware.length <= 100 ? rawFirmware : null;

  return {
    kind: 'event',
    event: {
      source: 'localizador',
      identity: uniqueId,
      imei: uniqueId,
      originTime,
      lat,
      lng,
      // Un `speed` negativo no existe en el equipo y `speed_kmh` tiene
      // `CHECK (speed_kmh >= 0)`. El mapeo lo descarta; la magnitud y la
      // precisión las sanea el normalizador, que es el único camino de
      // escritura.
      speedKmh: knots === null || knots < 0 ? null : knotsToKmh(knots),
      headingDeg: course === null ? null : normalizeHeading(course),
      ignition,
      voltageV,
      firmware,
      // Un `valid: false` sí es un dato: se guarda y no se descarta.
      valid: position!.valid !== false,
      accuracyM: null,
      raw,
    },
  };
}

/**
 * Envuelve una posición de `GET /api/positions` en el sobre de reenvío para que
 * el barrido entre por el mismo mapeo que el push y no por un segundo camino.
 */
export function toTraccarEnvelope(
  device: { id?: number; uniqueId: string },
  position: unknown,
): unknown {
  return { device, position };
}
