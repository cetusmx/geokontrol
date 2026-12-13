import {
  AppError,
  ERROR_CODES,
  type AlertResolution,
  type AlertStatus,
  type AlertType,
} from '@geokontrol/core';
import type { TelemetryQueryable } from './normalize.js';
import { nextSeq } from './live.js';

/**
 * Ciclo de vida de una alerta (`AD-36`).
 *
 * Una alerta es una fila con una llave de deduplicación: el índice parcial
 * único sobre `dedupe_key` con `status = 'activa'` es la regla de «una alerta
 * activa por condición», aunque el ingestor vuelva a ver la misma salida cinco
 * veces. Abrir y resolver consumen `seq` del contador único para que el cambio
 * viaje por el flujo (`AD-32`): la resolución también es un evento.
 */

export interface OpenAlertOptions {
  type: AlertType;
  unitId: string;
  /** Hora del hecho —la del punto que la disparó—, no la del servidor. */
  originTime: Date;
  dedupeKey: string;
  tripId?: string | null;
  tripStopId?: string | null;
  detail?: Record<string, unknown>;
}

/**
 * Abre la alerta si no hay otra activa con la misma llave. Devuelve el `id`
 * creado o `null` cuando ya existía.
 *
 * La condición activa se comprueba **antes** de tomar el contador: el `seq` solo
 * se consume cuando una proyección cambia (`AD-32`), y volver a ver la misma
 * salida cinco veces no mueve el cursor del flujo. El `ON CONFLICT` sigue en el
 * `INSERT` como guarda de la carrera entre dos evaluaciones del mismo punto.
 */
export async function openAlert(
  client: TelemetryQueryable,
  alert: OpenAlertOptions,
): Promise<string | null> {
  const active = await client.query<{ id: string }>(
    `SELECT id
       FROM alerts
      WHERE status = 'activa'
        AND dedupe_key = $1
      LIMIT 1`,
    [alert.dedupeKey],
  );
  if (active.rows.length > 0) return null;

  const seq = await nextSeq(client);
  if (seq === null) return null;

  const inserted = await client.query<{ id: string }>(
    `INSERT INTO alerts (
       type, unit_id, trip_id, trip_stop_id, opened_at, origin_time,
       dedupe_key, detail, seq
     )
     VALUES ($1, $2, $3, $4, now(), $5, $6, $7::jsonb, $8)
     ON CONFLICT (dedupe_key) WHERE status = 'activa' DO NOTHING
     RETURNING id`,
    [
      alert.type,
      alert.unitId,
      alert.tripId ?? null,
      alert.tripStopId ?? null,
      alert.originTime,
      alert.dedupeKey,
      JSON.stringify(alert.detail ?? {}),
      seq,
    ],
  );
  return inserted.rows[0]?.id ?? null;
}

export interface AutomaticResolutionOptions {
  /** Llave exacta: demora, corralón y arranque. */
  dedupeKey?: string;
  /** Prefijo: el corredor busca la activa de la versión vigente. */
  dedupePrefix?: string;
  /** Motivo del cierre, escrito en la nota porque el autor es nulo. */
  note: string;
}

/**
 * Resuelve sola la alerta que corresponda: deja `resolved_by` nulo y el motivo
 * en la nota, que es la decisión sin autor de `AD-36`. Si no hay ninguna activa
 * no consume `seq` ni escribe nada.
 */
export async function resolveAlertAutomatically(
  client: TelemetryQueryable,
  options: AutomaticResolutionOptions,
): Promise<string[]> {
  const conditions: string[] = [];
  const values: unknown[] = [];
  if (options.dedupeKey !== undefined) {
    values.push(options.dedupeKey);
    conditions.push(`dedupe_key = $${values.length}`);
  }
  if (options.dedupePrefix !== undefined) {
    values.push(`${options.dedupePrefix}%`);
    conditions.push(`dedupe_key LIKE $${values.length}`);
  }
  if (conditions.length === 0) return [];

  const active = await client.query<{ id: string }>(
    `SELECT id
       FROM alerts
      WHERE status = 'activa'
        AND (${conditions.join(' OR ')})`,
    values,
  );
  if (active.rows.length === 0) return [];

  const seq = await nextSeq(client);
  if (seq === null) return [];

  const updated = await client.query<{ id: string }>(
    `UPDATE alerts
        SET status = 'resuelta',
            resolved_at = now(),
            resolved_by = NULL,
            resolution_note = $2,
            seq = $3
      WHERE id = ANY($1::uuid[])
        AND status = 'activa'
      RETURNING id`,
    [active.rows.map((row) => row.id), options.note, seq],
  );
  return updated.rows.map((row) => row.id);
}

/** `atendido` cierra como `resuelta`; `falso_positivo` como `descartada`. */
export const MANUAL_ALERT_STATUS: Record<AlertResolution, AlertStatus> = {
  atendido: 'resuelta',
  falso_positivo: 'descartada',
};

export interface ManualResolutionOptions {
  alertId: string;
  userId: string;
  resolution: AlertResolution;
  note: string | null;
}

/**
 * Resolución con decisión, autor y hora (`INV-3`, `E05-REQ-36`). La primera
 * decisión es la que vale: una alerta ya cerrada responde `409` sin tocarse
 * (`E05-REQ-37`). Se ejecuta dentro de la transacción del llamador.
 *
 * La fila se lee **antes** de numerar la resolución: un `404` o un `409` no
 * consume `seq`, así que un intento rechazado no mueve el cursor del flujo
 * (`AD-32`). La escritura vuelve a exigir `status = 'activa'`, que es la
 * decisión; si otra transacción la cerró en medio, el rechazo es el mismo `409`.
 */
export async function resolveAlertManually(
  client: TelemetryQueryable,
  options: ManualResolutionOptions,
): Promise<AlertStatus> {
  const status = MANUAL_ALERT_STATUS[options.resolution];

  const existing = await client.query<{ status: string }>(
    'SELECT status FROM alerts WHERE id = $1',
    [options.alertId],
  );
  const current = existing.rows[0];
  if (!current) {
    throw new AppError(404, ERROR_CODES.ALERT_NOT_FOUND, 'La alerta no existe.');
  }
  if (current.status !== 'activa') {
    throw new AppError(
      409,
      ERROR_CODES.ALERT_ALREADY_RESOLVED,
      'La alerta ya estaba resuelta.',
    );
  }

  const seq = await nextSeq(client);
  if (seq === null) {
    // Sin fila en el contador no hay forma de numerar la resolución y el flujo
    // no la vería: es una instalación rota, no un conflicto del cliente.
    throw new AppError(
      500,
      ERROR_CODES.INTERNAL_ERROR,
      'No se pudo numerar la resolución de la alerta.',
    );
  }

  const updated = await client.query<{ id: string }>(
    `UPDATE alerts
        SET status = $2,
            resolved_at = now(),
            resolved_by = $3,
            resolution_note = $4,
            seq = $5
      WHERE id = $1
        AND status = 'activa'
      RETURNING id`,
    [options.alertId, status, options.userId, options.note, seq],
  );
  if (updated.rows[0]) return status;

  // La lectura inicial vio la alerta activa y el `UPDATE` no encontró ninguna:
  // otra transacción la cerró entre ambas sentencias. El `seq` tomado queda
  // como hueco inocuo y la respuesta es el mismo conflicto.
  throw new AppError(
    409,
    ERROR_CODES.ALERT_ALREADY_RESOLVED,
    'La alerta ya estaba resuelta.',
  );
}
