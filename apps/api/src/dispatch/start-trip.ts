import type { Pool } from 'pg';
import type { StartByUnitResponse } from '@geokontrol/core';
import { START_NO_TELEMETRY_WINDOW_MINUTES, openAlert } from '@geokontrol/telemetry';
import { withTransaction } from '../db.js';
import { startTripByUnit } from './trips/vida-viaje.js';

/**
 * Arranque del viaje con su aviso (`INV-3`, `E05-REQ-32`).
 *
 * Delega en `startTripByUnit` —la transición es de E02 y no se reimplementa— y
 * después, si el viaje arrancó, abre `arranque_sin_telemetria` cuando la unidad
 * no tiene ningún punto válido en los treinta minutos previos. Vive fuera de
 * `trips.ts` porque es una lectura de telemetría y la costura de E02 no debe
 * depender de ella.
 *
 * Se usa en la ruta interna y en el push por telemetría (vía
 * `startTripAndWarn`). El arranque manual de `depart` llama directo a
 * `warnIfStartWasMute` con el viaje que E02 acaba de arrancar: re-derivarlo por
 * la fecha operativa de la hora dada puede no encontrarlo si la salida cruza la
 * medianoche. Un arranque repetido no reabre un aviso ya resuelto: el aviso solo
 * se evalúa para el arranque que ocurre en ese instante.
 */

export interface StartTripAndWarnOptions {
  unitId: string;
  occurredAt: Date;
  appTimezone: string;
  /** Registra el fallo del aviso sin alterar el resultado de E02. */
  onWarnError?: (error: unknown) => void;
}

/**
 * Arranca el viaje y evalúa su aviso. El aviso es de E05 y la transición ya está
 * confirmada: un fallo al abrirlo se registra y **no** cambia la respuesta, así
 * que la costura interna nunca responde `500` con el viaje ya arrancado
 * (`E05-REQ-32`). Sin `onWarnError` el fallo sigue siendo visible en la consola
 * del proceso, nunca silencioso.
 */
export async function startTripAndWarn(
  pool: Pool,
  options: StartTripAndWarnOptions,
): Promise<StartByUnitResponse> {
  const result = await startTripByUnit(pool, options);
  if (result.trip === null) return result;

  try {
    await warnIfStartWasMute(pool, {
      tripId: result.trip.tripId,
      unitId: options.unitId,
      occurredAt: options.occurredAt,
    });
  } catch (error) {
    // El reporte del fallo va en su propio `try`: un logger o un colector que
    // revienta no puede convertir en `500` una costura con el viaje arrancado.
    try {
      if (options.onWarnError) options.onWarnError(error);
      else console.error('start trip warning failed', error);
    } catch {
      // Sin superficie donde reportar: el arranque ya está confirmado y es lo
      // que la costura debe responder.
    }
  }
  return result;
}

interface TripStartRow {
  started_at: Date | null;
}

/** Tolerancia para reconocer «este arranque» frente a uno anterior. */
const SAME_START_TOLERANCE_MS = 1000;

/**
 * Abre `arranque_sin_telemetria` para el viaje indicado si arrancó sin un punto
 * válido en la ventana previa. Es la pieza que comparten el push, la costura
 * interna y el arranque manual; el llamador ya sabe cuál es el viaje.
 */
export async function warnIfStartWasMute(
  pool: Pool,
  options: { tripId: string; unitId: string; occurredAt: Date },
): Promise<void> {
  await withTransaction(pool, async (client) => {
    const res = await client.query<TripStartRow>(
      'SELECT started_at FROM trips WHERE id = $1',
      [options.tripId],
    );
    const rawStartedAt = res.rows[0]?.started_at ?? null;
    if (rawStartedAt === null) return;
    const startedAt = new Date(rawStartedAt);
    // Otro arranque (o una llamada repetida horas después) no vuelve a evaluar
    // el aviso: `arranque:<tripId>` ya existe o ya se resolvió.
    if (Math.abs(startedAt.getTime() - options.occurredAt.getTime()) > SAME_START_TOLERANCE_MS) {
      return;
    }

    // El punto que probó la salida del corralón cae exactamente en
    // `started_at` y cuenta como telemetría viva: el aviso es para el equipo
    // que no reportó nada alrededor del arranque.
    const valid = await client.query(
      `SELECT 1
         FROM telemetry_points
        WHERE unit_id = $1
          AND valid
          AND origin_time >= $2::timestamptz - ($3::int * interval '1 minute')
          AND origin_time <= $2::timestamptz
        LIMIT 1`,
      [options.unitId, startedAt, START_NO_TELEMETRY_WINDOW_MINUTES],
    );
    if (valid.rows.length > 0) return;

    await openAlert(client, {
      type: 'arranque_sin_telemetria',
      unitId: options.unitId,
      tripId: options.tripId,
      originTime: startedAt,
      dedupeKey: `arranque:${options.tripId}`,
      detail: {
        startedAt: startedAt.toISOString(),
        windowMinutes: START_NO_TELEMETRY_WINDOW_MINUTES,
      },
    });
  });
}
