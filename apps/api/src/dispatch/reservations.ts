import type {
  DispatchReservationSummary,
  ReservationConflict,
  ReserveShipmentsResponse,
} from '@geokontrol/core';
import { AppError, ERROR_CODES } from '@geokontrol/core';
import type { DbClient } from '../db.js';

/** Fallback cuando la empresa no fijó el plazo (E02-REQ-52). */
export const DEFAULT_RESERVATION_MINUTES = 20;

interface LiveReservationRow {
  shipment_id: string;
  supervisor_id: string;
  supervisor_name: string;
  draft_id: string;
  created_at: Date | string;
  expires_at: Date | string;
}

/**
 * Barre las reservas vencidas antes de escribir: no hay cron, la expiración se
 * resuelve al leer y se limpia en la siguiente escritura del armado (AD-24).
 */
export async function sweepExpiredReservations(
  client: DbClient,
  shipmentIds?: string[],
): Promise<void> {
  if (shipmentIds && shipmentIds.length > 0) {
    await client.query(
      `UPDATE dispatch_reservations
       SET released_at = now()
       WHERE released_at IS NULL
         AND expires_at <= now()
         AND shipment_id = ANY($1::uuid[])`,
      [shipmentIds],
    );
    return;
  }

  await client.query(
    `UPDATE dispatch_reservations
     SET released_at = now()
     WHERE released_at IS NULL
       AND expires_at <= now()`,
  );
}

async function selectLiveReservations(
  client: DbClient,
  shipmentIds: string[],
): Promise<LiveReservationRow[]> {
  const res = await client.query<LiveReservationRow>(
    `SELECT r.shipment_id,
            r.supervisor_id,
            u.full_name AS supervisor_name,
            r.draft_id,
            r.created_at,
            r.expires_at
     FROM dispatch_reservations r
     JOIN users u ON u.id = r.supervisor_id
     WHERE r.shipment_id = ANY($1::uuid[])
       AND r.released_at IS NULL
       AND r.expires_at > now()`,
    [shipmentIds],
  );
  return res.rows;
}

/**
 * Reserva los envíos a nombre del supervisor con vencimiento deslizante
 * (E02-REQ-20, E02-REQ-52). Un envío tomado por otro supervisor no es error:
 * vuelve en `conflicts[]` con el nombre del dueño (E02-REQ-21).
 *
 * La reserva es del supervisor, no del `draftId`: si la fila viva es suya se
 * adopta al armado actual (AD-24).
 */
export async function reserveShipments(
  client: DbClient,
  options: {
    draftId: string;
    supervisorId: string;
    shipmentIds: string[];
    reservationMinutes: number;
  },
): Promise<ReserveShipmentsResponse> {
  // El orden ascendente es el orden de bloqueo: dos supervisores que agregan
  // los mismos envíos en orden opuesto no pueden interbloquearse (40P01).
  const shipmentIds = [
    ...new Set(options.shipmentIds.map((id) => id.toLowerCase())),
  ].sort();
  if (shipmentIds.length === 0) {
    return { reservations: [], conflicts: [] };
  }

  const existing = await client.query<{ id: string }>(
    `SELECT id FROM dispatch_shipments WHERE id = ANY($1::uuid[])`,
    [shipmentIds],
  );
  const known = new Set(existing.rows.map((row) => row.id));
  if (shipmentIds.some((id) => !known.has(id))) {
    throw new AppError(404, ERROR_CODES.SHIPMENT_NOT_FOUND, 'Envío no encontrado.');
  }

  await sweepExpiredReservations(client, shipmentIds);

  const minutes = Math.max(1, options.reservationMinutes || DEFAULT_RESERVATION_MINUTES);

  const insertMissing = async (ids: string[]) => {
    for (const shipmentId of ids) {
      await client.query(
        `INSERT INTO dispatch_reservations (shipment_id, draft_id, supervisor_id, expires_at, last_action_at)
         VALUES ($1, $2, $3, now() + make_interval(mins => $4::int), now())
         ON CONFLICT (shipment_id) WHERE released_at IS NULL DO NOTHING`,
        [shipmentId, options.draftId, options.supervisorId, minutes],
      );
    }
  };

  await insertMissing(shipmentIds);

  // Extiende y adopta las reservas propias vivas al armado actual.
  await client.query(
    `UPDATE dispatch_reservations
     SET draft_id = $1,
         last_action_at = now(),
         expires_at = now() + make_interval(mins => $3::int)
     WHERE shipment_id = ANY($2::uuid[])
       AND supervisor_id = $4
       AND released_at IS NULL
       AND expires_at > now()`,
    [options.draftId, shipmentIds, minutes, options.supervisorId],
  );

  let live = await selectLiveReservations(client, shipmentIds);
  let liveByShipment = new Map(live.map((row) => [row.shipment_id, row]));

  // Carrera perdida: otro supervisor insertó entre el barrido y la clasificación.
  const missing = shipmentIds.filter((id) => !liveByShipment.has(id));
  if (missing.length > 0) {
    await insertMissing(missing);
    await client.query(
      `UPDATE dispatch_reservations
       SET draft_id = $1,
           last_action_at = now(),
           expires_at = now() + make_interval(mins => $3::int)
       WHERE shipment_id = ANY($2::uuid[])
         AND supervisor_id = $4
         AND released_at IS NULL
         AND expires_at > now()`,
      [options.draftId, shipmentIds, minutes, options.supervisorId],
    );
    live = await selectLiveReservations(client, shipmentIds);
    liveByShipment = new Map(live.map((row) => [row.shipment_id, row]));
  }

  const reservations: DispatchReservationSummary[] = [];
  const conflicts: ReservationConflict[] = [];

  for (const shipmentId of shipmentIds) {
    const row = liveByShipment.get(shipmentId);
    if (!row) {
      // No debería ocurrir: una fila viva existe siempre después del insert.
      throw new AppError(
        409,
        ERROR_CODES.SHIPMENT_RESERVED,
        'El envío quedó reservado por otro supervisor.',
      );
    }
    if (row.supervisor_id === options.supervisorId) {
      reservations.push({
        supervisorId: row.supervisor_id,
        supervisorName: row.supervisor_name,
        draftId: row.draft_id,
        reservedAt: new Date(row.created_at).toISOString(),
        expiresAt: new Date(row.expires_at).toISOString(),
        mine: true,
      });
      continue;
    }
    conflicts.push({
      shipmentId: row.shipment_id,
      supervisorName: row.supervisor_name,
      reservedAt: new Date(row.created_at).toISOString(),
    });
  }

  return { reservations, conflicts };
}

/**
 * Libera el armado completo al salir, descartar o guardar. Nunca borra filas:
 * marca `released_at` para conservar la bitácora (AD-24).
 */
export async function releaseDraftReservations(
  client: DbClient,
  options: { draftId: string; supervisorId: string },
): Promise<number> {
  const res = await client.query(
    `UPDATE dispatch_reservations
     SET released_at = now()
     WHERE draft_id = $1
       AND supervisor_id = $2
       AND released_at IS NULL`,
    [options.draftId, options.supervisorId],
  );
  return res.rowCount ?? 0;
}

export interface LockedReservationRow {
  shipment_id: string;
  supervisor_id: string;
  draft_id: string;
  supervisor_name: string;
}

/**
 * Bloquea por `shipment_id` ascendente las reservas vivas de los envíos del
 * guardado. El orden evita interbloqueos entre dos guardados simultáneos
 * (`AD-24`, `AD-21`).
 */
export async function lockLiveReservations(
  client: DbClient,
  shipmentIds: string[],
): Promise<LockedReservationRow[]> {
  const res = await client.query<LockedReservationRow>(
    `SELECT r.shipment_id,
            r.supervisor_id,
            r.draft_id,
            u.full_name AS supervisor_name
     FROM dispatch_reservations r
     JOIN users u ON u.id = r.supervisor_id
     WHERE r.shipment_id = ANY($1::uuid[])
       AND r.released_at IS NULL
       AND r.expires_at > now()
     ORDER BY r.shipment_id ASC
     FOR UPDATE OF r`,
    [shipmentIds],
  );
  return res.rows;
}
