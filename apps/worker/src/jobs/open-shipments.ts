import {
  loadIncompleteDelivery,
  resolveAlertAutomatically,
  withTransactionOnClient,
} from '@geokontrol/telemetry';
import { withAdvisoryLock, type DailyPool } from './advisory-lock.js';

/** Clave de la resolución de envíos abiertos: una sola corrida a la vez. */
export const OPEN_SHIPMENTS_ADVISORY_LOCK_KEY = 20_261_217;

export interface OpenShipmentsOptions {
  pool: DailyPool;
  now?: Date;
  log?: (event: Record<string, unknown>) => void;
}

export interface OpenShipmentsResult {
  skipped: boolean;
  /** Alertas `envios_abiertos` activas revisadas. */
  candidates: number;
  resolved: number;
  /** Alertas cuyo intento falló; el siguiente chequeo vuelve a intentarlo. */
  failed: number;
}

interface OpenShipmentsRow {
  id: string;
  trip_id: string;
  unit_id: string;
  dedupe_key: string;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Resuelve el aviso de envíos abiertos cuando la evidencia llega después del
 * cierre (`E05-REQ-55`).
 *
 * El cierre abre la alerta con las paradas de entrega sin visita y los pedidos
 * sin evento; una entrega que la unidad hizo y el ingestor registró más tarde
 * deja la alerta abierta sin motivo. La regla es la misma que la del cierre:
 * todas las paradas de entrega del viaje tienen su fila `entrada` y todos los
 * pedidos no cancelados tienen su evento de entrega.
 */
export async function runOpenShipmentsCheck(
  options: OpenShipmentsOptions,
): Promise<OpenShipmentsResult> {
  const log = options.log ?? (() => undefined);
  const result: OpenShipmentsResult = { skipped: false, candidates: 0, resolved: 0, failed: 0 };

  const outcome = await withAdvisoryLock({
    pool: options.pool,
    key: OPEN_SHIPMENTS_ADVISORY_LOCK_KEY,
    busyEvent: 'telemetry_open_shipments_check_skipped',
    log,
    run: async (client) => {
      const alerts = await client.query<OpenShipmentsRow>(
        `SELECT id, trip_id, unit_id, dedupe_key
         FROM alerts
        WHERE type = 'envios_abiertos'
          AND status = 'activa'
          AND trip_id IS NOT NULL
        ORDER BY opened_at ASC`,
      );
      result.candidates = alerts.rows.length;

      for (const alert of alerts.rows) {
        // Cada alerta es su propia transacción: una que falla se registra y no
        // aborta la resolución de las demás.
        try {
          const gaps = await loadIncompleteDelivery(client, {
            tripId: alert.trip_id,
            unitId: alert.unit_id,
          });
          if (gaps.openStops.length > 0 || gaps.openOrders.length > 0) continue;
          const resolved = await withTransactionOnClient(client, (tx) =>
            resolveAlertAutomatically(tx, {
              // La llave se resuelve por la fila, no reconstruida desde el viaje.
              dedupeKey: alert.dedupe_key,
              note: 'Todas las paradas de entrega tienen evidencia: los envíos se cerraron.',
            }),
          );
          result.resolved += resolved.length;
        } catch (error) {
          result.failed += 1;
          log({
            event: 'telemetry_open_shipments_resolve_failed',
            alertId: alert.id,
            tripId: alert.trip_id,
            message: errorMessage(error),
          });
        }
      }

      if (result.candidates > 0) {
        log({
          event: 'telemetry_open_shipments_check_finished',
          candidates: result.candidates,
          resolved: result.resolved,
          failed: result.failed,
        });
      }
      return result;
    },
  });
  if (!outcome.acquired) return { ...result, skipped: true };
  return outcome.value;
}
