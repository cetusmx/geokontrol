import {
  AppError,
  CLOSE_SIGNAL_FUTURE_TOLERANCE_SECONDS,
  CLOSE_SIGNAL_PREFERENCE_NEIGHBOR_SECONDS,
  CLOSE_SIGNAL_WINDOW_AFTER_MINUTES,
  CLOSE_SIGNAL_WINDOW_BEFORE_MINUTES,
  CloseSignalInputSchema,
  ERROR_CODES,
  type CloseSignalInput,
  type CloseSignalReason,
  type CloseSignalSyncResult,
} from '@geokontrol/core';
import type { PoolClient } from 'pg';
import {
  classifyPreferred,
  closeGateAt,
  CORRALON_EXIT_TOLERANCE_MS,
  hasCorralonExit,
  haversineMeters,
  openAlert,
} from '@geokontrol/telemetry';
import {
  correctedDeviceTime,
  SyncItemError,
  type SyncClock,
  type SyncDeviceContext,
} from '../deliveries/events.js';

const MIN_SAFE_YEAR = 1;
const MAX_SAFE_YEAR = 9999;

function invalidBatch(fields: Record<string, string[]>): AppError {
  return new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Datos de entrada inválidos.', fields);
}

export function parseCloseSignalSlots(rawSignals: unknown[]): CloseSignalInput[] {
  const parsed: CloseSignalInput[] = [];
  for (let index = 0; index < rawSignals.length; index += 1) {
    const result = CloseSignalInputSchema.safeParse(rawSignals[index]);
    if (!result.success) {
      const fields: Record<string, string[]> = {};
      for (const issue of result.error.issues) {
        const path = issue.path.length > 0 ? issue.path.join('.') : '';
        const key = path ? `closeSignals.${index}.${path}` : `closeSignals.${index}`;
        const list = fields[key] ?? [];
        list.push(issue.message);
        fields[key] = list;
      }
      if (Object.keys(fields).length === 0) {
        fields[`closeSignals.${index}`] = ['Señal de cierre inválida.'];
      }
      throw invalidBatch(fields);
    }
    parsed.push({
      ...result.data,
      id: result.data.id.toLowerCase(),
      tripId: result.data.tripId.toLowerCase(),
    });
  }
  return parsed;
}

export function correctedCloseSignalTimes(
  rawCapturedAt: string,
  clockOffsetMs: number,
): { deviceCapturedAt: Date; capturedAt: Date } {
  const deviceCapturedAt = new Date(rawCapturedAt);
  if (!Number.isFinite(deviceCapturedAt.getTime())) {
    throw new SyncItemError(
      ERROR_CODES.VALIDATION_ERROR,
      'La fecha de captura de la señal es inválida.',
    );
  }
  const capturedAt = correctedDeviceTime(deviceCapturedAt, clockOffsetMs);
  const ms = capturedAt.getTime();
  if (!Number.isFinite(ms)) {
    throw new SyncItemError(
      ERROR_CODES.VALIDATION_ERROR,
      'La hora de la señal queda fuera de rango después de corregir el reloj.',
    );
  }
  const year = capturedAt.getUTCFullYear();
  if (year < MIN_SAFE_YEAR || year > MAX_SAFE_YEAR) {
    throw new SyncItemError(
      ERROR_CODES.VALIDATION_ERROR,
      'La hora de la señal queda fuera de rango después de corregir el reloj.',
    );
  }
  return { deviceCapturedAt, capturedAt };
}

export function closeSignalMessage(
  outcome: 'aceptada' | 'no_procede',
  reasonCode: CloseSignalReason,
): string {
  if (outcome === 'aceptada') {
    return 'Señal recibida, el supervisor confirmará el cierre.';
  }
  switch (reasonCode) {
    case 'trip_no_en_curso':
      return 'Viaje ya no está en curso.';
    case 'trip_no_publicado':
      return 'Viaje no publicado en este teléfono.';
    case 'sin_prueba_corralon':
      return 'Sin prueba de regreso al corralón: falta arranque, salida o telemetría preferida en el corralón antes de la compuerta.';
    case 'en_o_despues_de_compuerta':
      return 'La señal ocurrió en o después de la compuerta: no se abre cierre_sugerido y el cierre sigue el camino de E05.';
    case 'corralon_probado_antes_de_compuerta':
      return 'Señal recibida, el supervisor confirmará el cierre.';
  }
}

export interface CloseSignalCorralon {
  lat: number;
  lng: number;
  radiusM: number;
}

export interface CloseSignalTelemetryPoint {
  id: string;
  source: 'localizador' | 'telefono';
  originTime: Date;
  lat: number;
  lng: number;
  valid: boolean;
}

export interface CloseSignalExitEvidence {
  id: string;
  originTime: Date | string;
}

export interface EvaluateCloseSignalInput {
  tripStatus: string;
  isPublishedTrip: boolean;
  capturedAt: Date;
  serverNow: Date;
  startedAt: Date | string | null;
  exitEvidence: CloseSignalExitEvidence | null;
  corralon: CloseSignalCorralon | null;
  telemetryPoints: readonly CloseSignalTelemetryPoint[];
  plannedDepartureAt: Date | string | null;
  plannedReturnAt: Date | string | null;
}

export type CloseSignalEvaluation =
  | {
      outcome: 'error';
      code: typeof ERROR_CODES.CLOSE_SIGNAL_TIME_IN_FUTURE;
      message: string;
    }
  | {
      outcome: 'no_procede';
      reasonCode: Exclude<CloseSignalReason, 'corralon_probado_antes_de_compuerta'>;
      message: string;
    }
  | {
      outcome: 'aceptada';
      reasonCode: 'corralon_probado_antes_de_compuerta';
      message: string;
      gateAt: Date | null;
      evidencePointId: string;
      startedAt: Date;
      exitEvidenceId: string;
      exitEvidenceAt: Date;
    };

function toDateOrNull(value: Date | string | null): Date | null {
  if (value === null) return null;
  const parsed = value instanceof Date ? value : new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/**
 * Evaluación pura de la señal de cierre sugerido. No escribe nada: resume las
 * reglas de E05 que el servidor verifica antes de abrir o mantener la alerta
 * `cierre_sugerido` (E03-REQ-68..72, AD-89).
 */
export function evaluateCloseSignal(input: EvaluateCloseSignalInput): CloseSignalEvaluation {
  if (
    input.capturedAt.getTime() >
    input.serverNow.getTime() + CLOSE_SIGNAL_FUTURE_TOLERANCE_SECONDS * 1000
  ) {
    return {
      outcome: 'error',
      code: ERROR_CODES.CLOSE_SIGNAL_TIME_IN_FUTURE,
      message: 'La hora de captura de la señal está en el futuro respecto al servidor.',
    };
  }

  if (input.tripStatus !== 'en_curso') {
    const reasonCode = 'trip_no_en_curso' as const;
    return {
      outcome: 'no_procede',
      reasonCode,
      message: closeSignalMessage('no_procede', reasonCode),
    };
  }

  if (!input.isPublishedTrip) {
    const reasonCode = 'trip_no_publicado' as const;
    return {
      outcome: 'no_procede',
      reasonCode,
      message: closeSignalMessage('no_procede', reasonCode),
    };
  }

  const startedAt = toDateOrNull(input.startedAt);
  const exitEvidenceAt =
    input.exitEvidence === null ? null : toDateOrNull(input.exitEvidence.originTime);
  if (
    startedAt === null ||
    input.exitEvidence === null ||
    exitEvidenceAt === null ||
    startedAt.getTime() > input.capturedAt.getTime() ||
    exitEvidenceAt.getTime() > input.capturedAt.getTime()
  ) {
    const reasonCode = 'sin_prueba_corralon' as const;
    return {
      outcome: 'no_procede',
      reasonCode,
      message: closeSignalMessage('no_procede', reasonCode),
    };
  }

  if (input.corralon === null) {
    const reasonCode = 'sin_prueba_corralon' as const;
    return {
      outcome: 'no_procede',
      reasonCode,
      message: closeSignalMessage('no_procede', reasonCode),
    };
  }

  const preferred = classifyPreferred(
    input.telemetryPoints.map((point) => ({
      source: point.source,
      originTime: point.originTime,
      lat: point.lat,
      lng: point.lng,
      valid: point.valid,
    })),
  );
  const gateAt = closeGateAt(input.plannedDepartureAt, input.plannedReturnAt);
  const gateMs = gateAt === null ? null : gateAt.getTime();
  const windowStart = Math.max(
    input.capturedAt.getTime() - CLOSE_SIGNAL_WINDOW_BEFORE_MINUTES * 60_000,
    startedAt.getTime() - CORRALON_EXIT_TOLERANCE_MS,
  );
  const windowEnd = input.capturedAt.getTime() + CLOSE_SIGNAL_WINDOW_AFTER_MINUTES * 60_000;
  const center = { lat: input.corralon.lat, lng: input.corralon.lng };
  const proofPoints: CloseSignalTelemetryPoint[] = [];
  for (let index = 0; index < input.telemetryPoints.length; index += 1) {
    const point = input.telemetryPoints[index]!;
    if (!preferred[index] || !point.valid) continue;
    const time = point.originTime.getTime();
    if (time < windowStart || time > windowEnd) continue;
    if (gateMs !== null && time >= gateMs) continue;
    if (haversineMeters(point, center) > input.corralon.radiusM) continue;
    proofPoints.push(point);
  }
  if (proofPoints.length === 0) {
    const reasonCode = 'sin_prueba_corralon' as const;
    return {
      outcome: 'no_procede',
      reasonCode,
      message: closeSignalMessage('no_procede', reasonCode),
    };
  }

  if (gateMs !== null && input.capturedAt.getTime() >= gateMs) {
    const reasonCode = 'en_o_despues_de_compuerta' as const;
    return {
      outcome: 'no_procede',
      reasonCode,
      message: closeSignalMessage('no_procede', reasonCode),
    };
  }

  const capturedMs = input.capturedAt.getTime();
  proofPoints.sort((left, right) => {
    const diff =
      Math.abs(left.originTime.getTime() - capturedMs) -
      Math.abs(right.originTime.getTime() - capturedMs);
    return diff !== 0 ? diff : left.id.localeCompare(right.id);
  });
  const evidencePointId = proofPoints[0]!.id;
  return {
    outcome: 'aceptada',
    reasonCode: 'corralon_probado_antes_de_compuerta',
    message: closeSignalMessage('aceptada', 'corralon_probado_antes_de_compuerta'),
    gateAt,
    evidencePointId,
    startedAt,
    exitEvidenceId: input.exitEvidence.id,
    exitEvidenceAt,
  };
}

function errorResult(
  id: string,
  code: string,
  message: string,
): CloseSignalSyncResult {
  return {
    id,
    status: 'error',
    duplicate: false,
    reasonCode: null,
    message,
    alertId: null,
    alertOpened: null,
    capturedAt: null,
    deviceCapturedAt: null,
    clockOffsetMs: null,
    code,
  };
}

interface ExistingSignalRow {
  id: string;
  mobile_device_id: string;
  outcome: 'aceptada' | 'no_procede';
  reason_code: CloseSignalReason;
  alert_id: string | null;
  alert_opened: boolean;
  captured_at: Date | string;
  device_captured_at: Date | string;
  clock_offset_ms: number;
}

function storedResult(row: ExistingSignalRow): CloseSignalSyncResult {
  return {
    id: row.id,
    status: row.outcome,
    duplicate: true,
    reasonCode: row.reason_code,
    message: closeSignalMessage(row.outcome, row.reason_code),
    alertId: row.alert_id,
    alertOpened: row.alert_opened,
    capturedAt: new Date(row.captured_at).toISOString(),
    deviceCapturedAt: new Date(row.device_captured_at).toISOString(),
    clockOffsetMs: Number(row.clock_offset_ms),
  };
}

interface TripRow {
  id: string;
  unit_id: string;
  status: string;
  started_at: Date | string | null;
  planned_departure_at: Date | string | null;
  planned_return_at: Date | string | null;
}

interface CorralonJoinRow {
  id: string;
  lat: string | number;
  lng: string | number;
  radius_m: string | number;
}

interface TelemetryPointRow {
  id: string;
  source: 'localizador' | 'telefono';
  origin_time: Date | string;
  lat: string | number;
  lng: string | number;
  valid: boolean;
}

export interface ProcessCloseSignalParams {
  device: SyncDeviceContext;
  clock: SyncClock;
  input: CloseSignalInput;
}

/**
 * Procesa una señal de cierre sugerido en su propia transacción. Persiste el
 * resultado en `mobile_close_signals` (append-only); la única escritura en
 * reglas de E05 es `openAlert` para abrir o mantener `cierre_sugerido`. Nunca
 * llama a `closeTrip` ni escribe columnas de cierre de `trips`.
 */
export async function processCloseSignal(
  client: PoolClient,
  params: ProcessCloseSignalParams,
): Promise<CloseSignalSyncResult> {
  const { device, clock, input } = params;
  await client.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [
    `mobile_close_signal:${input.id}`,
  ]);
  const existingResult = await client.query<ExistingSignalRow>(
    `SELECT id, mobile_device_id, outcome, reason_code, alert_id, alert_opened,
            captured_at, device_captured_at, clock_offset_ms
       FROM mobile_close_signals
      WHERE id = $1`,
    [input.id],
  );
  const existing = existingResult.rows[0];
  if (existing) {
    if (existing.mobile_device_id !== device.id) {
      throw new SyncItemError(
        ERROR_CODES.SYNC_ITEM_ID_CONFLICT,
        'La señal ya fue registrada por otro teléfono.',
      );
    }
    return storedResult(existing);
  }

  const { deviceCapturedAt, capturedAt } = correctedCloseSignalTimes(
    input.capturedAt,
    clock.clockOffsetMs,
  );

  const tripResult = await client.query<TripRow>(
    `SELECT id, unit_id, status, started_at, planned_departure_at, planned_return_at
       FROM trips
      WHERE id = $1
      FOR SHARE`,
    [input.tripId],
  );
  const trip = tripResult.rows[0];
  if (!trip) {
    throw new SyncItemError(
      ERROR_CODES.SYNC_ITEM_OUTSIDE_AUTHORIZED_UNIT,
      'El viaje de la señal no existe o no está autorizado para este teléfono.',
    );
  }

  const deviceResult = await client.query<{
    alias: string;
    published_trip_id: string | null;
  }>(
    `SELECT alias, published_trip_id
       FROM mobile_devices
      WHERE id = $1
      FOR SHARE`,
    [device.id],
  );
  const currentDevice = deviceResult.rows[0];
  const deviceAlias = currentDevice?.alias ?? '';
  const isPublishedTrip = currentDevice?.published_trip_id === trip.id;
  const shouldLoadProof = trip.status === 'en_curso' && isPublishedTrip;

  const startedAt = toDateOrNull(trip.started_at);
  let exitEvidence: CloseSignalExitEvidence | null = null;
  if (shouldLoadProof && startedAt !== null) {
    const exit = await hasCorralonExit(client, {
      unitId: trip.unit_id,
      startedAt,
      notAfter: capturedAt,
    });
    if (exit !== null) {
      exitEvidence = { id: exit.id, originTime: exit.originTime };
    }
  }

  let corralon: CloseSignalCorralon | null = null;
  let telemetryPoints: CloseSignalTelemetryPoint[] = [];
  if (shouldLoadProof) {
    const corralonResult = await client.query<CorralonJoinRow>(
      `SELECT id, lat, lng, radius_m
         FROM geofences
        WHERE kind = 'corralon'
          AND is_active = true
        ORDER BY id
        LIMIT 1`,
    );
    const row = corralonResult.rows[0];
    if (row) {
      corralon = {
        lat: Number(row.lat),
        lng: Number(row.lng),
        radiusM: Number(row.radius_m),
      };
      const beforeMs =
        (CLOSE_SIGNAL_WINDOW_BEFORE_MINUTES * 60 +
          CLOSE_SIGNAL_PREFERENCE_NEIGHBOR_SECONDS) *
        1000;
      const afterMs =
        (CLOSE_SIGNAL_WINDOW_AFTER_MINUTES * 60 +
          CLOSE_SIGNAL_PREFERENCE_NEIGHBOR_SECONDS) *
        1000;
      const pointsResult = await client.query<TelemetryPointRow>(
        `SELECT id, source, origin_time, lat, lng, valid
           FROM telemetry_points
          WHERE unit_id = $1
            AND origin_time >= $2
            AND origin_time <= $3`,
        [
          trip.unit_id,
          new Date(capturedAt.getTime() - beforeMs),
          new Date(capturedAt.getTime() + afterMs),
        ],
      );
      telemetryPoints = pointsResult.rows.map((point) => ({
        id: point.id,
        source: point.source,
        originTime: new Date(point.origin_time),
        lat: Number(point.lat),
        lng: Number(point.lng),
        valid: point.valid,
      }));
    }
  }

  const evaluation = evaluateCloseSignal({
    tripStatus: trip.status,
    isPublishedTrip,
    capturedAt,
    serverNow: clock.serverNow,
    startedAt: trip.started_at,
    exitEvidence,
    corralon,
    telemetryPoints,
    plannedDepartureAt: trip.planned_departure_at,
    plannedReturnAt: trip.planned_return_at,
  });

  if (evaluation.outcome === 'error') {
    return errorResult(input.id, evaluation.code, evaluation.message);
  }

  const detailBase = (gateAt: Date | null, evidencePointId?: string) => ({
    source: 'senal_operador',
    signalId: input.id,
    mobileDeviceId: device.id,
    deviceAlias,
    capturedAt: capturedAt.toISOString(),
    deviceCapturedAt: deviceCapturedAt.toISOString(),
    clockOffsetMs: clock.clockOffsetMs,
    receivedAt: clock.serverNow.toISOString(),
    plannedReturnAt: trip.planned_return_at
      ? new Date(trip.planned_return_at).toISOString()
      : null,
    gateAt: gateAt === null ? null : gateAt.toISOString(),
    ...(evidencePointId ? { evidencePointId } : {}),
  });

  let alertId: string | null = null;
  let alertOpened = false;

  if (evaluation.outcome === 'aceptada') {
    const dedupeKey = `cierre_sugerido:${trip.id}`;
    const detail = {
      ...detailBase(evaluation.gateAt, evaluation.evidencePointId),
      startedAt: evaluation.startedAt.toISOString(),
      exitEvidenceId: evaluation.exitEvidenceId,
      exitEvidenceAt: evaluation.exitEvidenceAt.toISOString(),
    };
    const opened = await openAlert(client, {
      type: 'cierre_sugerido',
      unitId: trip.unit_id,
      tripId: trip.id,
      originTime: capturedAt,
      dedupeKey,
      detail,
    });
    if (opened !== null) {
      alertId = opened;
      alertOpened = true;
    } else {
      const active = await client.query<{ id: string }>(
        `SELECT id
           FROM alerts
          WHERE status = 'activa'
            AND dedupe_key = $1
          LIMIT 1`,
        [dedupeKey],
      );
      alertId = active.rows[0]?.id ?? null;
      alertOpened = false;
      if (alertId === null) {
        throw new AppError(
          500,
          ERROR_CODES.INTERNAL_ERROR,
          'No se pudo abrir ni recuperar la alerta de cierre sugerido.',
        );
      }
    }
  }

  const alertInsertId = alertId;
  await client.query(
    `INSERT INTO mobile_close_signals (
       id, mobile_device_id, trip_id, unit_id, captured_at, received_at,
       outcome, reason_code, alert_id, alert_opened,
       device_captured_at, clock_offset_ms
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
    [
      input.id,
      device.id,
      trip.id,
      trip.unit_id,
      capturedAt,
      clock.serverNow,
      evaluation.outcome,
      evaluation.reasonCode,
      alertInsertId,
      alertOpened,
      deviceCapturedAt,
      clock.clockOffsetMs,
    ],
  );

  return {
    id: input.id,
    status: evaluation.outcome,
    duplicate: false,
    reasonCode: evaluation.reasonCode,
    message: evaluation.message,
    alertId: alertInsertId,
    alertOpened: evaluation.outcome === 'aceptada' ? alertOpened : false,
    capturedAt: capturedAt.toISOString(),
    deviceCapturedAt: deviceCapturedAt.toISOString(),
    clockOffsetMs: clock.clockOffsetMs,
  };
}
