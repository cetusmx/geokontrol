import {
  AppError,
  ERROR_CODES,
  getTodayInTimezone,
  type CrewCorrectionEntry,
  type DeliveryChannel,
  type DeliveryEventEvidence,
  type DeliveryEventForAnalysis,
  type EvidenceOrder,
  type EvidenceStop,
  type EvidenceTripDetail,
  type EvidenceTripListQuery,
  type EvidenceTripListResponse,
  type EvidenceTripSummary,
  type TripVerdictSummary,
} from '@geokontrol/core';
import type { Pool } from 'pg';
import type { DbClient } from '../db.js';

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function toIsoNullable(value: Date | string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  return toIso(value);
}

function toDateOnly(value: Date | string): string {
  if (typeof value === 'string') return value.slice(0, 10);
  return value.toISOString().slice(0, 10);
}

/* ------------------------------------------------------------------ *
 * E08 — lectura opcional de delivery_event_analysis_v
 * ------------------------------------------------------------------ */

interface AnalysisEventRow {
  delivery_event_id: string;
  order_id: string;
  trip_id: string;
  occurred_at: Date | string;
  received_at: Date | string;
  channel: DeliveryChannel;
  evidence: string;
  signature_id: string | null;
  photo_id: string | null;
}

export function mapAnalysisRow(row: AnalysisEventRow): DeliveryEventForAnalysis {
  const evidenceType = row.evidence === 'foto_documento' ? 'foto_documento' : 'firma';
  const evidenceReference =
    evidenceType === 'firma'
      ? `firma:${row.signature_id ?? ''}`
      : `foto:${row.photo_id ?? ''}`;
  return {
    orderId: row.order_id,
    eventId: row.delivery_event_id,
    occurredAt: toIso(row.occurred_at),
    channel: row.channel,
    evidenceType,
    evidenceReference,
    receivedAt: toIso(row.received_at),
  };
}

export async function loadDeliveryEventForAnalysis(
  db: DbClient,
  orderId: string,
): Promise<DeliveryEventForAnalysis | null> {
  const result = await db.query<AnalysisEventRow>(
    `SELECT delivery_event_id, order_id, trip_id, occurred_at, received_at,
            channel, evidence, signature_id, photo_id
       FROM delivery_event_analysis_v
      WHERE order_id = $1`,
    [orderId],
  );
  const row = result.rows[0];
  return row ? mapAnalysisRow(row) : null;
}

export async function loadDeliveryEventsForAnalysis(
  db: DbClient,
  orderIds: string[],
): Promise<Map<string, DeliveryEventForAnalysis>> {
  const map = new Map<string, DeliveryEventForAnalysis>();
  if (orderIds.length === 0) return map;
  const result = await db.query<AnalysisEventRow>(
    `SELECT delivery_event_id, order_id, trip_id, occurred_at, received_at,
            channel, evidence, signature_id, photo_id
       FROM delivery_event_analysis_v
      WHERE order_id = ANY($1::uuid[])`,
    [orderIds],
  );
  for (const row of result.rows) {
    map.set(row.order_id, mapAnalysisRow(row));
  }
  return map;
}

/* ------------------------------------------------------------------ *
 * Evidencia de viaje (lectura web)
 * ------------------------------------------------------------------ */

export interface TripListRow {
  id: string;
  trip_number: number | string;
  operational_date: string | Date;
  status: EvidenceTripSummary['status'];
  unit_id: string;
  unit_code: string;
  unit_plate: string | null;
  planned_departure_at: Date | string;
  planned_return_at: Date | string | null;
  started_at: Date | string | null;
  closed_at: Date | string | null;
  verdict: string | null;
  frozen_at: Date | string | null;
  evaluated_at: Date | string | null;
  delivery_stop_count: number | string;
  delivery_order_count: number | string;
  orders_with_evidence_count: number | string;
  channels: string[] | null;
}

export const TRIP_EVIDENCE_SELECT = `
  SELECT t.id,
         t.trip_number,
         t.operational_date::text AS operational_date,
         t.status,
         u.id AS unit_id,
         u.code AS unit_code,
         u.plate AS unit_plate,
         t.planned_departure_at,
         t.planned_return_at,
         t.started_at,
         t.closed_at,
         v.verdict,
         v.frozen_at,
         v.evaluated_at,
         (SELECT count(*)::int
            FROM trip_stops s
           WHERE s.trip_id = t.id AND s.stop_type = 'entrega') AS delivery_stop_count,
         (SELECT count(*)::int
            FROM trip_stops s
            JOIN trip_stop_orders tso ON tso.trip_stop_id = s.id
           WHERE s.trip_id = t.id AND s.stop_type = 'entrega') AS delivery_order_count,
         (SELECT count(*)::int
            FROM trip_stops s
            JOIN trip_stop_orders tso ON tso.trip_stop_id = s.id
            JOIN delivery_events e ON e.order_id = tso.order_id AND e.trip_id = t.id
           WHERE s.trip_id = t.id AND s.stop_type = 'entrega') AS orders_with_evidence_count,
         (SELECT array_agg(DISTINCT e.channel)
            FROM delivery_events e
           WHERE e.trip_id = t.id) AS channels
    FROM trips t
    JOIN units u ON u.id = t.unit_id
    LEFT JOIN trip_verdicts v ON v.trip_id = t.id
`;

function verdictSummary(row: {
  verdict: string | null;
  frozen_at: Date | string | null;
  evaluated_at: Date | string | null;
}): TripVerdictSummary | null {
  if (row.verdict === null && row.frozen_at === null && row.evaluated_at === null) {
    return null;
  }
  return {
    verdict: row.verdict,
    frozenAt: toIsoNullable(row.frozen_at),
    evaluatedAt: toIsoNullable(row.evaluated_at),
    frozen: row.frozen_at !== null,
  };
}

export function mapTripSummary(row: TripListRow): EvidenceTripSummary {
  const channels = (row.channels ?? [])
    .filter((value): value is DeliveryChannel => value === 'campo' || value === 'mostrador')
    .sort();
  return {
    tripId: row.id,
    tripNumber: Number(row.trip_number),
    operationalDate: toDateOnly(row.operational_date),
    status: row.status,
    unit: { id: row.unit_id, code: row.unit_code, plate: row.unit_plate },
    plannedDepartureAt: toIso(row.planned_departure_at),
    plannedReturnAt: toIsoNullable(row.planned_return_at),
    startedAt: toIsoNullable(row.started_at),
    closedAt: toIsoNullable(row.closed_at),
    verdict: verdictSummary(row),
    deliveryStopCount: Number(row.delivery_stop_count),
    deliveryOrderCount: Number(row.delivery_order_count),
    ordersWithEvidenceCount: Number(row.orders_with_evidence_count),
    channels,
  };
}

export async function listEvidenceTrips(
  pool: Pool,
  query: EvidenceTripListQuery,
  options: { now: Date; appTimezone: string },
): Promise<EvidenceTripListResponse> {
  const date = query.date ?? getTodayInTimezone(options.appTimezone, options.now);
  const conditions: string[] = [
    `t.operational_date = $1::date`,
    `EXISTS (
       SELECT 1 FROM trip_stops ds
        WHERE ds.trip_id = t.id AND ds.stop_type = 'entrega'
     )`,
  ];
  const values: unknown[] = [date];
  const add = (value: unknown): string => {
    values.push(value);
    return `$${values.length}`;
  };

  if (query.unitId) {
    conditions.push(`t.unit_id = ${add(query.unitId)}`);
  }
  if (query.status) {
    conditions.push(`t.status = ${add(query.status)}`);
  }
  if (query.channel) {
    conditions.push(
      `EXISTS (
         SELECT 1 FROM delivery_events ce
          WHERE ce.trip_id = t.id AND ce.channel = ${add(query.channel)}
       )`,
    );
  }
  if (query.search) {
    const pattern = `%${query.search.replace(/[\\%_]/g, '\\$&')}%`;
    const param = add(pattern);
    conditions.push(`(
      ('V-' || t.trip_number::text) ILIKE ${param}
      OR t.trip_number::text ILIKE ${param}
      OR u.code ILIKE ${param}
      OR COALESCE(u.plate, '') ILIKE ${param}
      OR EXISTS (
        SELECT 1
          FROM trip_stops ss
          JOIN trip_stop_orders sso ON sso.trip_stop_id = ss.id
          JOIN orders so ON so.id = sso.order_id
         WHERE ss.trip_id = t.id AND so.erp_folio ILIKE ${param}
      )
    )`);
  }

  const countResult = await pool.query<{ total: number | string }>(
    `SELECT count(*)::int AS total
       FROM trips t
       JOIN units u ON u.id = t.unit_id
      WHERE ${conditions.join(' AND ')}`,
    values,
  );

  const listConditions = [...conditions];
  if (query.cursor) {
    const cursorRow = await pool.query<{
      operational_date: string;
      planned_departure_at: Date | string;
      trip_number: number | string;
      id: string;
    }>(
      `SELECT operational_date::text AS operational_date,
              planned_departure_at, trip_number, id
         FROM trips WHERE id = $1`,
      [query.cursor],
    );
    const cursor = cursorRow.rows[0];
    if (!cursor) {
      throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'cursor inválido.', {
        cursor: ['El cursor de paginación no existe.'],
      });
    }
    const opParam = add(cursor.operational_date);
    const depParam = add(cursor.planned_departure_at);
    const numParam = add(cursor.trip_number);
    const idParam = add(cursor.id);
    listConditions.push(
      `(t.operational_date, t.planned_departure_at, t.trip_number, t.id)
         < (${opParam}::date, ${depParam}::timestamptz, ${numParam}::int, ${idParam}::uuid)`,
    );
  }
  const limitParam = add(query.limit + 1);
  const rows = await pool.query<TripListRow>(
    `${TRIP_EVIDENCE_SELECT}
      WHERE ${listConditions.join(' AND ')}
      ORDER BY t.operational_date DESC,
               t.planned_departure_at DESC,
               t.trip_number DESC,
               t.id DESC
      LIMIT ${limitParam}`,
    values,
  );
  const hasMore = rows.rows.length > query.limit;
  const pageRows = hasMore ? rows.rows.slice(0, query.limit) : rows.rows;
  const items = pageRows.map(mapTripSummary);
  return {
    items,
    counts: { total: Number(countResult.rows[0]?.total ?? 0) },
    nextCursor: hasMore ? pageRows[pageRows.length - 1]!.id : null,
    serverTime: options.now.toISOString(),
  };
}

interface CrewEventRow {
  id: string;
  payload: Record<string, unknown> | null;
  created_at: Date | string;
  author_id: string | null;
  author_full_name: string | null;
}

function crewSide(value: unknown): CrewCorrectionEntry['previous'] {
  const record = (value ?? {}) as Record<string, unknown>;
  const assistantIds = Array.isArray(record.assistantIds)
    ? record.assistantIds.map((item) => String(item))
    : [];
  const assistantNames = Array.isArray(record.assistantNames)
    ? record.assistantNames.map((item) => String(item))
    : [];
  return {
    operatorId: String(record.operatorId ?? ''),
    operatorFullName: String(record.operatorFullName ?? ''),
    assistantIds,
    assistantNames,
  };
}

async function loadCrewHistory(
  pool: Pool,
  tripId: string,
): Promise<CrewCorrectionEntry[]> {
  const result = await pool.query<CrewEventRow>(
    `SELECT de.id, de.payload, de.created_at, de.author_id,
            u.full_name AS author_full_name
       FROM dispatch_events de
       LEFT JOIN users u ON u.id = de.author_id
      WHERE de.entity_type = 'trip'
        AND de.entity_id = $1
        AND de.event_type = 'crew_corrected'
      ORDER BY de.created_at ASC, de.id ASC`,
    [tripId],
  );
  return result.rows.map((row) => {
    const payload = (row.payload ?? {}) as Record<string, unknown>;
    return {
      id: row.id,
      correctedAt: toIso(row.created_at),
      author: { id: row.author_id ?? '', fullName: row.author_full_name ?? '' },
      previous: crewSide(payload.previous),
      next: crewSide(payload.next),
      reason: typeof payload.reason === 'string' ? payload.reason : null,
    };
  });
}

interface EvidenceJoinRow {
  trip_stop_id: string;
  sequence: number | string;
  label: string | null;
  order_id: string;
  erp_folio: string;
  order_status: EvidenceOrder['orderStatus'];
  event_id: string | null;
  event_trip_id: string | null;
  event_trip_stop_id: string | null;
  channel: DeliveryChannel | null;
  evidence_type: 'firma' | 'foto_documento' | null;
  occurred_at: Date | string | null;
  device_occurred_at: Date | string | null;
  clock_offset_ms: number | null;
  received_at: Date | string | null;
  recipient_name: string | null;
  recipient_role: string | null;
  recipient_note: string | null;
  missing_items_note: string | null;
  counter_observation: string | null;
  signature_id: string | null;
  sig_captured_at: Date | string | null;
  sig_device_captured_at: Date | string | null;
  sig_clock_offset_ms: number | null;
  sig_view_box_width: number | null;
  sig_view_box_height: number | null;
  sig_point_count: number | null;
  photo_id: string | null;
  photo_media_type: string | null;
  photo_byte_size: number | null;
  photo_sha256: Buffer | null;
  recorded_by_user_id: string | null;
  ru_username: string | null;
  ru_full_name: string | null;
  ru_role: string | null;
  mobile_device_id: string | null;
  md_alias: string | null;
}

async function loadEvidenceStops(
  pool: Pool,
  tripId: string,
  tripOperator: { id: string; fullName: string },
): Promise<EvidenceStop[]> {
  const result = await pool.query<EvidenceJoinRow>(
    `SELECT s.id AS trip_stop_id,
            s.sequence,
            s.label,
            o.id AS order_id,
            o.erp_folio,
            o.status AS order_status,
            e.id AS event_id,
            e.trip_id AS event_trip_id,
            e.trip_stop_id AS event_trip_stop_id,
            e.channel,
            e.evidence_type,
            e.occurred_at,
            e.device_occurred_at,
            e.clock_offset_ms,
            e.received_at,
            e.recipient_name,
            e.recipient_role,
            e.recipient_note,
            e.missing_items_note,
            e.counter_observation,
            e.signature_id,
            sig.captured_at AS sig_captured_at,
            sig.device_captured_at AS sig_device_captured_at,
            sig.clock_offset_ms AS sig_clock_offset_ms,
            sig.view_box_width AS sig_view_box_width,
            sig.view_box_height AS sig_view_box_height,
            sig.point_count AS sig_point_count,
            e.photo_id,
            ph.media_type AS photo_media_type,
            ph.byte_size AS photo_byte_size,
            ph.sha256 AS photo_sha256,
            e.recorded_by_user_id,
            ru.username AS ru_username,
            ru.full_name AS ru_full_name,
            ru.role AS ru_role,
            e.mobile_device_id,
            md.alias AS md_alias
       FROM trip_stops s
       JOIN trip_stop_orders tso ON tso.trip_stop_id = s.id
       JOIN orders o ON o.id = tso.order_id
       LEFT JOIN delivery_events e
         ON e.order_id = o.id
        AND e.trip_id = s.trip_id
        AND e.trip_stop_id = s.id
       LEFT JOIN delivery_signatures sig ON sig.id = e.signature_id
       LEFT JOIN delivery_document_photos ph ON ph.id = e.photo_id
       LEFT JOIN users ru ON ru.id = e.recorded_by_user_id
       LEFT JOIN mobile_devices md ON md.id = e.mobile_device_id
      WHERE s.trip_id = $1 AND s.stop_type = 'entrega'
      ORDER BY s.sequence ASC, o.erp_folio ASC, o.id ASC`,
    [tripId],
  );

  const stops = new Map<string, EvidenceStop>();
  for (const row of result.rows) {
    let stop = stops.get(row.trip_stop_id);
    if (!stop) {
      stop = {
        tripStopId: row.trip_stop_id,
        sequence: Number(row.sequence),
        label: row.label,
        orders: [],
      };
      stops.set(row.trip_stop_id, stop);
    }
    let event: DeliveryEventEvidence | null = null;
    if (
      row.event_id !== null &&
      row.channel !== null &&
      row.evidence_type !== null &&
      row.occurred_at !== null &&
      row.received_at !== null
    ) {
      const base = {
        id: row.event_id,
        orderId: row.order_id,
        tripId: row.event_trip_id ?? tripId,
        tripStopId: row.event_trip_stop_id ?? row.trip_stop_id,
        operator: tripOperator,
        occurredAt: toIso(row.occurred_at),
        deviceOccurredAt: toIsoNullable(row.device_occurred_at),
        clockOffsetMs: row.clock_offset_ms === null ? null : Number(row.clock_offset_ms),
        receivedAt: toIso(row.received_at),
        channel: row.channel,
        evidenceType: row.evidence_type,
        recipientName: row.recipient_name,
        recipientRole: row.recipient_role,
        recipientNote: row.recipient_note,
        missingItemsNote: row.missing_items_note,
        counterObservation: row.counter_observation,
        recordedByUser:
          row.recorded_by_user_id && row.ru_username && row.ru_full_name
            ? {
                id: row.recorded_by_user_id,
                username: row.ru_username,
                fullName: row.ru_full_name,
                role: row.ru_role ?? 'supervisor',
              }
            : null,
        recordedByMobileDevice:
          row.mobile_device_id && row.md_alias
            ? { id: row.mobile_device_id, alias: row.md_alias }
            : null,
      };
      if (row.evidence_type === 'firma' && row.signature_id !== null) {
        event = {
          ...base,
          evidence: {
            type: 'firma',
            signatureId: row.signature_id,
            capturedAt: toIso(row.sig_captured_at ?? row.occurred_at),
            deviceCapturedAt: toIso(row.sig_device_captured_at ?? row.occurred_at),
            clockOffsetMs: Number(row.sig_clock_offset_ms ?? 0),
            imageUrl: `/api/v1/deliveries/signatures/${row.signature_id}/image`,
            viewBoxWidth: Number(row.sig_view_box_width ?? 0),
            viewBoxHeight: Number(row.sig_view_box_height ?? 0),
            pointCount: Number(row.sig_point_count ?? 0),
          },
        };
      } else if (row.evidence_type === 'foto_documento' && row.photo_id !== null) {
        event = {
          ...base,
          evidence: {
            type: 'foto_documento',
            photoId: row.photo_id,
            imageUrl: `/api/v1/deliveries/photos/${row.photo_id}/content`,
            mediaType:
              row.photo_media_type === 'image/png' || row.photo_media_type === 'image/webp'
                ? row.photo_media_type
                : 'image/jpeg',
            byteSize: Number(row.photo_byte_size ?? 0),
            sha256Hex: row.photo_sha256 ? Buffer.from(row.photo_sha256).toString('hex') : '',
          },
        };
      }
    }
    stop.orders.push({
      orderId: row.order_id,
      erpFolio: row.erp_folio,
      orderStatus: row.order_status,
      event,
    });
  }
  return [...stops.values()].sort((a, b) => a.sequence - b.sequence);
}

interface TripDetailBaseRow extends TripListRow {
  operator_id: string;
  operator_full_name: string;
  operator_is_active: boolean;
  unit_is_active: boolean;
}

export async function getEvidenceTripDetail(
  pool: Pool,
  tripId: string,
): Promise<EvidenceTripDetail> {
  const tripResult = await pool.query<TripDetailBaseRow>(
    `SELECT x.*, t.operator_id,
            op.full_name AS operator_full_name,
            op.is_active AS operator_is_active,
            u.is_active AS unit_is_active
       FROM (${TRIP_EVIDENCE_SELECT} WHERE t.id = $1) x
       JOIN trips t ON t.id = x.id
       JOIN operators op ON op.id = t.operator_id
       JOIN units u ON u.id = t.unit_id`,
    [tripId],
  );
  const row = tripResult.rows[0];
  if (!row) {
    throw new AppError(404, ERROR_CODES.TRIP_NOT_FOUND, 'Viaje no encontrado.');
  }
  const assistantsResult = await pool.query<{
    assistant_id: string;
    full_name: string;
    position: number;
    is_active: boolean;
  }>(
    `SELECT ta.assistant_id, a.full_name, ta.position, a.is_active
       FROM trip_assistants ta
       JOIN assistants a ON a.id = ta.assistant_id
      WHERE ta.trip_id = $1
      ORDER BY ta.position ASC`,
    [tripId],
  );
  const crewHistory = await loadCrewHistory(pool, tripId);
  const tripSummary = mapTripSummary(row);
  const frozen = row.frozen_at !== null;
  let counterBlockReason: EvidenceTripDetail['eligibility']['counterBlockReason'] = null;
  if (row.status === 'asignado') counterBlockReason = 'asignado';
  else if (row.status === 'cancelado') counterBlockReason = 'cancelado';
  else if (frozen) counterBlockReason = 'veredicto_congelado';

  let crewBlockReason: EvidenceTripDetail['eligibility']['crewBlockReason'] = null;
  if (row.status === 'asignado') crewBlockReason = 'asignado';
  else if (row.status === 'en_curso') crewBlockReason = 'en_curso';
  else if (row.status === 'cancelado') crewBlockReason = 'cancelado';
  else if (frozen) crewBlockReason = 'veredicto_congelado';

  const operator = { id: row.operator_id, fullName: row.operator_full_name };
  const stops = await loadEvidenceStops(pool, tripId, operator);

  return {
    trip: tripSummary,
    verdict: tripSummary.verdict,
    crew: {
      unit: tripSummary.unit,
      operator: {
        id: row.operator_id,
        fullName: row.operator_full_name,
        isActive: row.operator_is_active,
      },
      assistants: assistantsResult.rows.map((assistant) => ({
        assistantId: assistant.assistant_id,
        fullName: assistant.full_name,
        position: Number(assistant.position),
        isActive: assistant.is_active,
      })),
    },
    crewHistory,
    eligibility: {
      canCaptureCounter: counterBlockReason === null,
      counterBlockReason,
      canCorrectCrew: crewBlockReason === null,
      crewBlockReason,
    },
    stops,
  };
}

export async function loadSignatureForImage(
  db: DbClient,
  signatureId: string,
): Promise<{
  viewBoxWidth: number;
  viewBoxHeight: number;
  strokes: unknown;
} | null> {
  const result = await db.query<{
    view_box_width: number;
    view_box_height: number;
    strokes: unknown;
  }>(
    `SELECT view_box_width, view_box_height, strokes
       FROM delivery_signatures WHERE id = $1`,
    [signatureId],
  );
  const row = result.rows[0];
  if (!row) return null;
  return {
    viewBoxWidth: Number(row.view_box_width),
    viewBoxHeight: Number(row.view_box_height),
    strokes: row.strokes,
  };
}
