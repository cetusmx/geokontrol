import type { Pool } from 'pg';
import { closeTrip, recalculateVerdictsForPoint, type StoreResult } from '@geokontrol/telemetry';
import { enqueueFuelRecalcForPoint } from '@geokontrol/fuel';
import { withTransaction } from '../db.js';
import { startTripAndWarn } from '../dispatch/start-trip.js';

/**
 * Efectos post-commit de la telemetría aceptada (`E05`, `AD-8`, `AD-86`).
 *
 * El push interno y la sincronización del teléfono llaman exactamente a este
 * helper para no duplicar la orquestación ni cambiar las reglas de E05: tras el
 * commit del punto se intenta arrancar el viaje, cerrarlo automáticamente si
 * corresponde, recalcular el veredicto de la historia atrasada y encolar el
 * recálculo de combustible. Cada efecto vive en su propio try/catch: un fallo no
 * revierte el punto ya confirmado.
 */
export interface TelemetryPostCommitLogger {
  error(context: unknown, message?: string): void;
  info?(context: unknown, message?: string): void;
  warn?(context: unknown, message?: string): void;
}

export interface RunTelemetryPostCommitParams {
  stored: Pick<StoreResult, 'outcome' | 'unitId' | 'startTrip' | 'closeTrip'>;
  /** Hora de origen del punto ya aceptado, ya corregida por el servidor. */
  originTime: Date | null;
  appTimezone: string;
  log?: TelemetryPostCommitLogger;
}

export async function runTelemetryPostCommitEffects(
  pool: Pool,
  params: RunTelemetryPostCommitParams,
): Promise<void> {
  const { stored, originTime, appTimezone, log } = params;

  // El arranque se dispara después del commit: el punto ya está guardado y la
  // transición del viaje abre la suya. Un fallo al arrancar no puede deshacer
  // un punto confirmado; queda en el log y el siguiente punto vuelve a intentar
  // (`INV-3`).
  if (stored.startTrip !== null) {
    const signal = stored.startTrip;
    try {
      await startTripAndWarn(pool, {
        unitId: signal.unitId,
        occurredAt: signal.occurredAt,
        appTimezone,
        onWarnError: (error) =>
          reportError(log, { err: error, unitId: signal.unitId }, 'telemetry start trip warning failed'),
      });
    } catch (error) {
      reportError(log, { err: error, unitId: signal.unitId }, 'telemetry start trip failed');
    }
  }

  // El cierre automático también va después del commit y en su propia
  // transacción: el punto que lo probó está confirmado y un fallo del cierre no
  // puede perderlo. La recuperación horaria del worker vuelve a intentarlo con
  // la misma evidencia (`E05-REQ-51`, `INV-5`).
  if (stored.closeTrip !== null) {
    const signal = stored.closeTrip;
    try {
      const closed = await withTransaction(pool, (client) =>
        closeTrip(client, {
          tripId: signal.tripId,
          closedAt: signal.closedAt,
          closeSource: 'automatico',
        }),
      );
      if (!closed.closed) {
        log?.info?.(
          { tripId: signal.tripId, reason: closed.skippedReason },
          'telemetry automatic close skipped',
        );
      }
    } catch (error) {
      reportError(
        log,
        { err: error, tripId: signal.tripId, unitId: signal.unitId },
        'telemetry automatic close failed',
      );
    }
  }

  // Historia atrasada (`E05-REQ-58`, `INV-6`): un punto aceptado que cae dentro
  // de un viaje cerrado todavía no congelado recalcula su veredicto, sin
  // reabrir el viaje y sin cortar la ingesta. Su fallo se registra y no cambia
  // la respuesta del push ni de la sincronización móvil.
  if (
    stored.outcome === 'accepted' &&
    stored.unitId !== null &&
    originTime !== null
  ) {
    const unitId = stored.unitId;
    try {
      await withTransaction(pool, async (client) => {
        await recalculateVerdictsForPoint(client, { unitId, originTime });
        await enqueueFuelRecalcForPoint(client, { unitId, originTime });
      });
    } catch (error) {
      reportWarn(log, { err: error, unitId }, 'telemetry verdict recalculation failed');
    }
  }
}

function reportError(
  log: TelemetryPostCommitLogger | undefined,
  context: unknown,
  message: string,
): void {
  if (log) log.error(context, message);
  else console.error(message, context);
}

function reportWarn(
  log: TelemetryPostCommitLogger | undefined,
  context: unknown,
  message: string,
): void {
  if (log?.warn) log.warn(context, message);
  else if (log?.error) log.error(context, message);
  else console.warn(message, context);
}
