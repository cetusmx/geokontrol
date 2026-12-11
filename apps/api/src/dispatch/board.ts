import type {
  BoardNotice,
  DispatchBoard,
  DispatchBoardDerivedNotice,
  DispatchBoardPendingNotice,
} from '@geokontrol/core';
import { getTodayInTimezone } from '@geokontrol/core';
import type { DbClient } from '../db.js';

/**
 * Umbral fijo del aviso de viaje sin arrancar: veinte minutos después de la
 * salida planeada, sin configuración y sin fila propia (AD-26, E02-REQ-54).
 */
export const NOT_STARTED_MINUTES = 20;

interface PendingNoticeRow {
  id: string;
  order_id: string;
  notice_type: string;
  status: string;
  erp_folio_snapshot: string;
  customer_name_snapshot: string;
  reason: string | null;
  created_by: string;
  created_at: Date | string;
  resolved_by: string | null;
  resolved_at: Date | string | null;
  trip_id: string;
  trip_number: number | string;
}

interface NotStartedRow {
  id: string;
  trip_number: number | string;
  unit_code: string;
  operator_full_name: string;
  planned_departure_at: Date | string;
  minutes_late: number | string;
}

function iso(value: Date | string | null): string | null {
  return value === null ? null : new Date(value).toISOString();
}

/**
 * Tablero del despacho del día operativo: los avisos pendientes de cancelación
 * llevan su viaje y los viajes sin arrancar se derivan de `trips` al leer, sin
 * escritor ni cron (AD-26). El día acota el tablero a los viajes que la pestaña
 * `Viajes` puede mostrar; si no, un aviso de ayer no se podría atender.
 */
export async function loadDispatchBoard(
  client: DbClient,
  options: { since?: Date; now?: Date; appTimezone: string },
): Promise<DispatchBoard> {
  const now = options.now ?? new Date();
  const operationalDate = getTodayInTimezone(options.appTimezone, now);
  const params: unknown[] = [operationalDate];
  const filters = [
    `n.status = 'pending'`,
    `n.notice_type = 'cancellation_requested'`,
    `t.status IN ('asignado', 'en_curso')`,
    `t.operational_date = $1`,
  ];
  if (options.since) {
    params.push(options.since);
    filters.push(`n.created_at >= $${params.length}`);
  }

  const pendingRes = await client.query<PendingNoticeRow>(
    `SELECT n.id,
            n.order_id,
            n.notice_type,
            n.status,
            n.erp_folio_snapshot,
            n.customer_name_snapshot,
            n.reason,
            n.created_by,
            n.created_at,
            n.resolved_by,
            n.resolved_at,
            t.id AS trip_id,
            t.trip_number
     FROM order_board_notices n
     JOIN trip_stop_orders tso ON tso.order_id = n.order_id
     JOIN trip_stops ts ON ts.id = tso.trip_stop_id
     JOIN trips t ON t.id = ts.trip_id
     WHERE ${filters.join(' AND ')}
     GROUP BY n.id, t.id
     ORDER BY n.created_at ASC, n.id ASC`,
    params,
  );

  const pendingCancellations: DispatchBoardPendingNotice[] = pendingRes.rows.map((row) => {
    const notice: BoardNotice = {
      id: row.id,
      orderId: row.order_id,
      noticeType: row.notice_type as BoardNotice['noticeType'],
      status: row.status as BoardNotice['status'],
      erpFolioSnapshot: row.erp_folio_snapshot,
      customerNameSnapshot: row.customer_name_snapshot,
      reason: row.reason,
      createdBy: row.created_by,
      createdAt: new Date(row.created_at).toISOString(),
      resolvedBy: row.resolved_by,
      resolvedAt: iso(row.resolved_at),
    };
    return {
      ...notice,
      tripId: row.trip_id,
      tripNumber: Number(row.trip_number),
    };
  });

  const notStartedRes = await client.query<NotStartedRow>(
    `SELECT t.id,
            t.trip_number,
            u.code AS unit_code,
            o.full_name AS operator_full_name,
            t.planned_departure_at,
            floor(
              extract(epoch FROM ($2::timestamptz - t.planned_departure_at)) / 60
            )::int AS minutes_late
     FROM trips t
     JOIN units u ON u.id = t.unit_id
     JOIN operators o ON o.id = t.operator_id
     WHERE t.status = 'asignado'
       AND t.operational_date = $1
       AND t.planned_departure_at + interval '${NOT_STARTED_MINUTES} minutes' < $2::timestamptz
     ORDER BY t.planned_departure_at ASC, t.trip_number ASC`,
    [operationalDate, now],
  );

  const notStarted: DispatchBoardDerivedNotice[] = notStartedRes.rows.map((row) => ({
    kind: 'trip_not_started',
    tripId: row.id,
    tripNumber: Number(row.trip_number),
    unitCode: row.unit_code,
    operatorFullName: row.operator_full_name,
    plannedDepartureAt: new Date(row.planned_departure_at).toISOString(),
    minutesLate: Number(row.minutes_late),
  }));

  return {
    pendingCancellations,
    notStarted,
    serverTime: now.toISOString(),
  };
}
