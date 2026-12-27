import { isDeepStrictEqual } from 'node:util';
import type { Pool } from 'pg';
import {
  ANALYSIS_SUMMARY_CALCULATOR_VERSION,
  AnalysisCancelledSummaryPayloadSchema,
  AnalysisFuelBlockSchema,
  AnalysisSummaryPayloadSchema,
  DeliveryEventForAnalysisSchema,
  DeliveryEvidenceTypeSchema,
  evidenceReferenceForEvent,
  toAnalysisDeliveryEvent,
  type AnalysisCancelledSummaryPayload,
  type AnalysisCorridorBlock,
  type AnalysisFuelBlock,
  type AnalysisReason,
  type AnalysisSummaryPayload,
  type AnalysisTimeBlock,
  type AnalysisTripListItem,
  type DeliveryEventForAnalysis,
  type FuelSegmentReason,
  type TelemetrySource,
} from '@geokontrol/core';
import {
  analysisReason,
  assembleSummary,
  buildVerdictBlock,
  collectSummaryReasons,
  compareStopArrivals,
  compareTripTime,
  computeFreeze,
  evaluateCorridorDeviation,
  shapeFuelAttribution,
  type DeliveryStopInput,
  type FuelPieceInput,
  type SpecialStopInput,
} from '@geokontrol/analysis';
import { PHONE_MATCH_SECONDS } from '@geokontrol/telemetry';
import { withRepeatableReadReadOnly, type DbClient } from '../db.js';
import {
  ANALYSIS_TRIP_SELECT,
  isoOrNull,
  parseJsonArray,
  parseJsonObject,
  type AnalysisTripRow,
} from './shared.js';

interface StopRow {
  id: string;
  sequence: number | string;
  stop_type: 'entrega' | 'gasolinera' | 'comida' | 'almacen';
  label: string | null;
  lat: string | number | null;
  lng: string | number | null;
  eta_at: Date | string | null;
  order_id: string | null;
  erp_folio: string | null;
  order_status: DeliveryStopInput['orders'][number]['status'] | null;
}

interface AnalysisDeliveryEventRow {
  delivery_event_id: string;
  order_id: string;
  trip_id: string;
  occurred_at: Date | string;
  received_at: Date | string;
  channel: DeliveryEventForAnalysis['channel'];
  evidence: DeliveryEventForAnalysis['evidenceType'];
  signature_id: string | null;
  photo_id: string | null;
}

interface VerdictRow {
  verdict: 'completo' | 'incompleto' | 'excluido';
  coverage_ratio: string | number | null;
  threshold: string | number | null;
  rule_version: number | string | null;
  evaluated_at: Date | string | null;
  frozen_at: Date | string | null;
  excluded_by: string | null;
  excluded_by_name: string | null;
  exclusion_reason: string | null;
}

interface RouteDBRow {
  id: string;
  version: number | string;
  geometry: unknown;
}

interface PointRow {
  lat: string | number;
  lng: string | number;
  origin_time: Date | string;
  source: string;
  valid: boolean;
}

interface FuelPieceRow {
  segment_id: string;
  segment_status: 'abierto' | 'cerrado';
  opened_at: Date | string;
  closed_at: Date | string | null;
  segment_frozen_at: Date | string | null;
  portion: FuelPieceInput['portion'];
  attribution_kind: 'reparto_del_tramo';
  distance_observed_m: number | string;
  distance_estimated_m: number | string;
  distance_m: number | string;
  verdict: FuelPieceInput['verdict'];
  share_ratio: string;
  liters_attributed: string;
  cost_mxn_attributed: string;
  calculated_at: Date | string;
  segment_completeness: FuelPieceInput['segmentCompleteness'];
  incomplete_reasons: unknown;
}

function parseGeometry(raw: unknown): Array<{ lat: number; lng: number }> {
  if (!Array.isArray(raw)) return [];
  const result: Array<{ lat: number; lng: number }> = [];
  for (const entry of raw) {
    if (entry === null || typeof entry !== 'object') continue;
    const lat = Number((entry as { lat?: unknown }).lat);
    const lng = Number((entry as { lng?: unknown }).lng);
    if (Number.isFinite(lat) && Number.isFinite(lng)) result.push({ lat, lng });
  }
  return result;
}

/**
 * Quita del contenido recomputado solo los `evidenceReference: null` que el
 * default del esquema añadió a pedidos de un resumen antiguo. Si tras quitarlos
 * el contenido es idéntico al guardado, no hay un cambio real que persistir.
 */
function stripInjectedEvidenceDefaults(
  candidate: Record<string, unknown>,
  stored: Record<string, unknown>,
): Record<string, unknown> {
  const copy = JSON.parse(JSON.stringify(candidate)) as Record<string, unknown>;
  const storedStops = Array.isArray(stored.stops) ? stored.stops : [];
  const candidateStops = Array.isArray(copy.stops) ? copy.stops : [];
  for (const storedStop of storedStops) {
    if (storedStop === null || typeof storedStop !== 'object') continue;
    const storedStopObj = storedStop as Record<string, unknown>;
    const candidateStop = candidateStops.find(
      (entry) =>
        entry !== null &&
        typeof entry === 'object' &&
        (entry as Record<string, unknown>).tripStopId === storedStopObj.tripStopId,
    ) as Record<string, unknown> | undefined;
    if (!candidateStop || !Array.isArray(candidateStop.orders)) continue;
    const storedOrders = Array.isArray(storedStopObj.orders) ? storedStopObj.orders : [];
    const candidateOrders = candidateStop.orders as unknown[];
    for (const storedOrder of storedOrders) {
      if (storedOrder === null || typeof storedOrder !== 'object') continue;
      const storedOrderObj = storedOrder as Record<string, unknown>;
      if ('evidenceReference' in storedOrderObj) continue;
      const candidateOrder = candidateOrders.find(
        (entry) =>
          entry !== null &&
          typeof entry === 'object' &&
          (entry as Record<string, unknown>).orderId === storedOrderObj.orderId,
      ) as Record<string, unknown> | undefined;
      if (candidateOrder && candidateOrder.evidenceReference === null) {
        delete candidateOrder.evidenceReference;
      }
    }
  }
  return copy;
}

interface ExistingSummaryRow {
  content_frozen_at: Date | string | null;
  fuel_frozen_at: Date | string | null;
  content: unknown;
  fuel: unknown;
}

export interface AnalysisComputeOptions {
  now?: Date;
  calculatorVersion?: number;
}

export interface ComputedAnalysisSummary {
  tripId: string;
  /** Payload de respuesta normal, o `null` si el viaje está cancelado. */
  summary: AnalysisSummaryPayload | null;
  cancelledSummary: AnalysisCancelledSummaryPayload | null;
  /** JSONB `content` = resumen sin `fuel` (o payload de cancelación). */
  content: Record<string, unknown>;
  /** JSONB `fuel` = bloque de combustible separado. */
  fuel: AnalysisFuelBlock;
  contentFrozenAt: Date | null;
  fuelFrozenAt: Date | null;
  calculatorVersion: number;
  /**
   * Cuando el contenido congelado no se puede interpretar, conserva el JSONB
   * existente intacto en lugar de reescribirlo con una nueva versión.
   */
  preserveFrozenContent?: boolean;
}

async function loadStops(
  client: DbClient,
  tripId: string,
  unitId: string,
): Promise<{
  deliveryStops: DeliveryStopInput[];
  specialStops: SpecialStopInput[];
  tripStopIds: string[];
  orderIds: string[];
}> {
  const res = await client.query<StopRow>(
    `SELECT s.id,
            s.sequence,
            s.stop_type,
            s.label,
            s.lat,
            s.lng,
            s.eta_at,
            o.id AS order_id,
            o.erp_folio,
            o.status AS order_status
       FROM trip_stops s
       LEFT JOIN trip_stop_orders tso ON tso.trip_stop_id = s.id
       LEFT JOIN orders o ON o.id = tso.order_id
      WHERE s.trip_id = $1
      ORDER BY s.sequence ASC, o.erp_folio ASC`,
    [tripId],
  );

  const eventsRes = await client.query<{ geofence_key: string; origin_time: Date | string }>(
    `SELECT DISTINCT ON (geofence_key) geofence_key, origin_time
       FROM geofence_events
      WHERE unit_id = $2
        AND trip_id = $1
        AND geofence_kind = 'parada'
        AND event = 'entrada'
      ORDER BY geofence_key, origin_time ASC`,
    [tripId, unitId],
  );
  const arrivals = new Map<string, Date | string>();
  for (const row of eventsRes.rows) {
    arrivals.set(row.geofence_key, row.origin_time);
  }

  const byStop = new Map<
    string,
    {
      id: string;
      sequence: number;
      stopType: StopRow['stop_type'];
      label: string | null;
      lat: number | null;
      lng: number | null;
      etaAt: Date | string | null;
      orders: DeliveryStopInput['orders'];
    }
  >();
  const orderIds: string[] = [];
  for (const row of res.rows) {
    let stop = byStop.get(row.id);
    if (!stop) {
      stop = {
        id: row.id,
        sequence: Number(row.sequence),
        stopType: row.stop_type,
        label: row.label,
        lat: row.lat === null ? null : Number(row.lat),
        lng: row.lng === null ? null : Number(row.lng),
        etaAt: row.eta_at,
        orders: [],
      };
      byStop.set(row.id, stop);
    }
    if (row.order_id !== null && row.order_status !== null) {
      if (!orderIds.includes(row.order_id)) orderIds.push(row.order_id);
      stop.orders.push({
        orderId: row.order_id,
        erpFolio: row.erp_folio ?? '',
        status: row.order_status,
        deliveryEvent: null,
        evidenceReference: null,
      });
    }
  }

  if (orderIds.length > 0) {
    const analysisEventsRes = await client.query<AnalysisDeliveryEventRow>(
      `SELECT delivery_event_id,
              order_id,
              trip_id,
              occurred_at,
              received_at,
              channel,
              evidence,
              signature_id,
              photo_id
         FROM delivery_event_analysis_v
        WHERE trip_id = $1
          AND order_id = ANY($2::uuid[])
        ORDER BY delivery_event_id ASC`,
      [tripId, orderIds],
    );
    const eventsByOrder = new Map<string, DeliveryEventForAnalysis>();
    for (const row of analysisEventsRes.rows) {
      const occurredAt = isoOrNull(row.occurred_at);
      const receivedAt = isoOrNull(row.received_at);
      const evidenceType = DeliveryEvidenceTypeSchema.safeParse(row.evidence);
      if (occurredAt === null || receivedAt === null || !evidenceType.success) continue;
      const parsed = DeliveryEventForAnalysisSchema.safeParse({
        orderId: row.order_id,
        eventId: row.delivery_event_id,
        occurredAt,
        channel: row.channel,
        evidenceType: evidenceType.data,
        evidenceReference: evidenceReferenceForEvent({
          evidenceType: evidenceType.data,
          signatureId: row.signature_id,
          photoId: row.photo_id,
        }),
        receivedAt,
      });
      if (parsed.success) eventsByOrder.set(parsed.data.orderId, parsed.data);
    }
    for (const stop of byStop.values()) {
      for (const order of stop.orders) {
        const event = eventsByOrder.get(order.orderId);
        if (event) {
          order.deliveryEvent = toAnalysisDeliveryEvent(event);
          order.evidenceReference = event.evidenceReference;
        }
      }
    }
  }

  const stops = [...byStop.values()].sort((a, b) => a.sequence - b.sequence);
  const deliveryStops: DeliveryStopInput[] = stops
    .filter((stop) => stop.stopType === 'entrega')
    .map((stop) => ({
      tripStopId: stop.id,
      sequence: stop.sequence,
      label: stop.label,
      lat: stop.lat ?? 0,
      lng: stop.lng ?? 0,
      etaAt: stop.etaAt,
      arrivedAt: arrivals.get(`parada:${stop.id}`) ?? null,
      orders: stop.orders,
    }));
  const specialStops: SpecialStopInput[] = stops
    .filter((stop) => stop.stopType !== 'entrega')
    .map((stop) => ({
      tripStopId: stop.id,
      sequence: stop.sequence,
      stopType: stop.stopType as SpecialStopInput['stopType'],
      label: stop.label,
      lat: stop.lat,
      lng: stop.lng,
      arrivedAt: arrivals.get(`parada:${stop.id}`) ?? null,
    }));

  return {
    deliveryStops,
    specialStops,
    tripStopIds: stops.map((stop) => stop.id),
    orderIds,
  };
}

async function computeCancelledSummary(
  client: DbClient,
  trip: AnalysisTripRow,
  options: Required<Pick<AnalysisComputeOptions, 'now' | 'calculatorVersion'>>,
): Promise<ComputedAnalysisSummary> {
  const stops = await loadStops(client, trip.id, trip.unit_id);
  const reasons: AnalysisReason[] = [analysisReason('viaje_cancelado', 'viaje')];
  const cancelled: AnalysisCancelledSummaryPayload = {
    tripId: trip.id,
    unitId: trip.unit_id,
    operationalDate: trip.operational_date,
    cancelled: true,
    cancelledAt: trip.cancelled_at === null ? null : new Date(trip.cancelled_at).toISOString(),
    cancelReason: trip.cancel_reason,
    isLoadOnly: stops.deliveryStops.length === 0,
    reasons,
    inputs: {
      tripStopIds: stops.tripStopIds,
      orderIds: stops.orderIds,
    },
  };
  const parsed = AnalysisCancelledSummaryPayloadSchema.parse(cancelled);
  const fuel = shapeFuelAttribution({
    pieces: [],
    recalcPendingSegmentIds: [],
    openSegment: null,
    trip: {
      startedAt: trip.started_at,
      closedAt: trip.closed_at,
      plannedDepartureAt: trip.planned_departure_at,
      cancelled: true,
      now: options.now,
    },
    verdictComparable: false,
  });
  return {
    tripId: trip.id,
    summary: null,
    cancelledSummary: parsed,
    content: parsed as unknown as Record<string, unknown>,
    fuel,
    contentFrozenAt: null,
    fuelFrozenAt: null,
    calculatorVersion: options.calculatorVersion,
  };
}

function parseStoredFuelBlock(value: unknown): AnalysisFuelBlock | null {
  const candidate = parseJsonObject(value) ?? value;
  const parsed = AnalysisFuelBlockSchema.safeParse(candidate);
  return parsed.success ? parsed.data : null;
}

async function loadFuelBlock(
  client: DbClient,
  trip: AnalysisTripRow,
  options: { now: Date; verdictComparable: boolean },
): Promise<AnalysisFuelBlock> {
  const fuelRes = await client.query<FuelPieceRow>(
    `SELECT st.segment_id,
            s.status AS segment_status,
            s.opened_at,
            s.closed_at,
            s.frozen_at AS segment_frozen_at,
            st.portion,
            st.attribution_kind,
            st.distance_observed_m,
            st.distance_estimated_m,
            st.distance_m,
            st.verdict,
            st.share_ratio,
            st.liters_attributed,
            st.cost_mxn_attributed,
            st.calculated_at,
            s.completeness AS segment_completeness,
            s.incomplete_reasons
       FROM fuel_segment_trips st
       JOIN fuel_segments s ON s.id = st.segment_id
      WHERE st.trip_id = $1
      ORDER BY s.opened_at ASC, st.id ASC`,
    [trip.id],
  );
  const tripStart = trip.started_at ?? trip.planned_departure_at;
  const tripEnd = trip.closed_at ?? options.now;
  const recalcRes = await client.query<{ segment_id: string }>(
    `SELECT r.segment_id
       FROM fuel_segment_recalc_requests r
       JOIN fuel_segment_trips st ON st.segment_id = r.segment_id
      WHERE st.trip_id = $1
        AND r.dead_lettered_at IS NULL
     UNION
     SELECT s.id AS segment_id
       FROM fuel_segments s
      WHERE s.unit_id = $2
        AND s.status = 'cerrado'
        AND (
          s.completeness = 'sin_calcular'
          OR EXISTS (
            SELECT 1
              FROM fuel_segment_recalc_requests r2
             WHERE r2.segment_id = s.id
               AND r2.dead_lettered_at IS NULL
          )
        )
        AND s.opened_at < COALESCE($4::timestamptz, $5::timestamptz)
        AND COALESCE(s.closed_at, $5::timestamptz) > $3::timestamptz`,
    [trip.id, trip.unit_id, tripStart, tripEnd, options.now],
  );
  const openSegmentRes = await client.query<{ id: string; opened_at: Date | string }>(
    `SELECT id, opened_at
       FROM fuel_segments
      WHERE unit_id = $1 AND status = 'abierto'
      ORDER BY opened_at DESC
      LIMIT 1`,
    [trip.unit_id],
  );
  const pieces: FuelPieceInput[] = fuelRes.rows.map((row) => ({
    segmentId: row.segment_id,
    segmentStatus: row.segment_status,
    openedAt: row.opened_at,
    closedAt: row.closed_at,
    segmentFrozenAt: row.segment_frozen_at,
    portion: row.portion,
    attributionKind: row.attribution_kind,
    distanceObservedM: Number(row.distance_observed_m),
    distanceEstimatedM: Number(row.distance_estimated_m),
    distanceM: Number(row.distance_m),
    verdict: row.verdict,
    shareRatio: String(row.share_ratio),
    litersAttributed: String(row.liters_attributed),
    costMxnAttributed: String(row.cost_mxn_attributed),
    calculatedAt: row.calculated_at,
    segmentCompleteness: row.segment_completeness,
    segmentIncompleteReasons: parseJsonArray<FuelSegmentReason>(row.incomplete_reasons),
  }));
  return shapeFuelAttribution({
    pieces,
    recalcPendingSegmentIds: recalcRes.rows.map((row) => row.segment_id),
    openSegment: openSegmentRes.rows[0]
      ? { id: openSegmentRes.rows[0].id, openedAt: openSegmentRes.rows[0].opened_at }
      : null,
    trip: {
      startedAt: trip.started_at,
      closedAt: trip.closed_at,
      plannedDepartureAt: trip.planned_departure_at,
      cancelled: false,
      now: options.now,
    },
    verdictComparable: options.verdictComparable,
  });
}

export async function computeAnalysisSummary(
  pool: Pool,
  tripId: string,
  options: AnalysisComputeOptions = {},
): Promise<ComputedAnalysisSummary | null> {
  const now = options.now ?? new Date();
  const calculatorVersion =
    options.calculatorVersion ?? ANALYSIS_SUMMARY_CALCULATOR_VERSION;

  return withRepeatableReadReadOnly(pool, async (client) => {
    const tripRes = await client.query<AnalysisTripRow>(
      `${ANALYSIS_TRIP_SELECT}
        WHERE t.id = $1`,
      [tripId],
    );
    const trip = tripRes.rows[0];
    if (!trip) return null;
    if (trip.status !== 'cerrado' && trip.status !== 'cancelado') return null;

    const existingRes = await client.query<ExistingSummaryRow>(
      `SELECT content_frozen_at, fuel_frozen_at, content, fuel
         FROM analysis_trip_summaries
        WHERE trip_id = $1`,
      [tripId],
    );
    const existing = existingRes.rows[0] ?? null;
    const storedContent =
      existing?.content_frozen_at != null ? parseJsonObject(existing.content) : null;

    if (trip.status === 'cancelado') {
      if (existing?.content_frozen_at != null && storedContent?.cancelled === true) {
        const parsedCancelled = AnalysisCancelledSummaryPayloadSchema.safeParse(storedContent);
        if (parsedCancelled.success) {
          const storedFuel = parseStoredFuelBlock(existing.fuel);
          const fuel =
            storedFuel ??
            shapeFuelAttribution({
              pieces: [],
              recalcPendingSegmentIds: [],
              openSegment: null,
              trip: {
                startedAt: trip.started_at,
                closedAt: trip.closed_at,
                plannedDepartureAt: trip.planned_departure_at,
                cancelled: true,
                now,
              },
              verdictComparable: false,
            });
          return {
            tripId: trip.id,
            summary: null,
            cancelledSummary: parsedCancelled.data,
            content: parsedCancelled.data as unknown as Record<string, unknown>,
            fuel,
            contentFrozenAt: new Date(existing.content_frozen_at),
            fuelFrozenAt:
              existing.fuel_frozen_at === null ? null : new Date(existing.fuel_frozen_at),
            calculatorVersion,
          };
        }
      }
      const cancelled = await computeCancelledSummary(client, trip, { now, calculatorVersion });
      if (existing?.content_frozen_at != null) {
        cancelled.contentFrozenAt = new Date(existing.content_frozen_at);
        cancelled.preserveFrozenContent = true;
      }
      return cancelled;
    }

    if (existing?.content_frozen_at != null && storedContent && storedContent.cancelled !== true) {
      const storedVerdict = parseJsonObject(storedContent.verdict);
      const verdictComparable = storedVerdict?.comparable === true;
      const frozenFuel = parseStoredFuelBlock(existing.fuel);
      const fuel =
        existing.fuel_frozen_at != null && frozenFuel !== null
          ? frozenFuel
          : await loadFuelBlock(client, trip, { now, verdictComparable });
      const merged = AnalysisSummaryPayloadSchema.safeParse({
        ...storedContent,
        calculatorVersion: storedContent.calculatorVersion ?? calculatorVersion,
        fuel,
      });
      let summary: AnalysisSummaryPayload | null = null;
      let content = storedContent;
      let recomposed = false;
      if (merged.success) {
        const base = merged.data;
        const reasons = collectSummaryReasons({
          verdict: base.verdict,
          time: base.time,
          stops: base.stops,
          corridor: base.corridor,
          fuel: base.fuel,
        });
        const fuelSegmentIds = [
          ...new Set(base.fuel.items.map((item) => item.segmentId)),
        ];
        const updated: AnalysisSummaryPayload = {
          ...base,
          reasons,
          inputs: { ...base.inputs, fuelSegmentIds },
          freeze: computeFreeze(base.verdict, base.fuel),
        };
        const parsedUpdated = AnalysisSummaryPayloadSchema.safeParse(updated);
        if (parsedUpdated.success) {
          summary = parsedUpdated.data;
          const { fuel: _fuel, ...contentWithoutFuel } = parsedUpdated.data;
          const candidateContent = contentWithoutFuel as unknown as Record<string, unknown>;
          if (
            isDeepStrictEqual(
              stripInjectedEvidenceDefaults(candidateContent, storedContent),
              storedContent,
            )
          ) {
            content = storedContent;
          } else {
            content = candidateContent;
            recomposed = true;
          }
        }
      }
      return {
        tripId: trip.id,
        summary,
        cancelledSummary: null,
        content,
        fuel,
        contentFrozenAt: new Date(existing.content_frozen_at),
        fuelFrozenAt:
          fuel.status === 'con_atribucion' && fuel.isFrozen && fuel.frozenAt
            ? new Date(fuel.frozenAt)
            : existing.fuel_frozen_at === null
              ? null
              : new Date(existing.fuel_frozen_at),
        calculatorVersion,
        preserveFrozenContent: !recomposed,
      };
    }

    const verdictRes = await client.query<VerdictRow>(
      `SELECT v.verdict,
              v.coverage_ratio,
              v.threshold,
              v.rule_version,
              v.evaluated_at,
              v.frozen_at,
              v.excluded_by,
              ue.full_name AS excluded_by_name,
              v.exclusion_reason
         FROM trip_verdicts v
         LEFT JOIN users ue ON ue.id = v.excluded_by
        WHERE v.trip_id = $1`,
      [tripId],
    );
    const verdictRow = verdictRes.rows[0] ?? null;
    const verdict = buildVerdictBlock(
      verdictRow === null
        ? null
        : {
            verdict: verdictRow.verdict,
            coverageRatio:
              verdictRow.coverage_ratio === null ? null : Number(verdictRow.coverage_ratio),
            threshold: verdictRow.threshold === null ? null : Number(verdictRow.threshold),
            ruleVersion:
              verdictRow.rule_version === null ? null : Number(verdictRow.rule_version),
            evaluatedAt: verdictRow.evaluated_at,
            frozenAt: verdictRow.frozen_at,
            excludedBy: verdictRow.excluded_by,
            excludedByName: verdictRow.excluded_by_name,
            exclusionReason: verdictRow.exclusion_reason,
          },
    );
    const verdictComparable = verdict.comparable;

    const routeRes = await client.query<RouteDBRow>(
      `SELECT id, version, geometry
         FROM trip_planned_routes
        WHERE trip_id = $1 AND is_current`,
      [tripId],
    );
    const routeRow = routeRes.rows[0] ?? null;
    const geometry = routeRow === null ? [] : parseGeometry(routeRow.geometry);
    const routeValid = routeRow !== null && geometry.length >= 2;
    const route = routeValid
      ? { id: routeRow.id, version: Number(routeRow.version), geometry }
      : null;

    const settingsRes = await client.query<{ telemetry_corridor_width_m: number | string }>(
      `SELECT telemetry_corridor_width_m FROM company_settings WHERE id = 1`,
    );
    const corridorWidthM =
      settingsRes.rows[0] === undefined
        ? null
        : Number(settingsRes.rows[0].telemetry_corridor_width_m);

    const stops = await loadStops(client, tripId, trip.unit_id);

    let pointRows: PointRow[] = [];
    const startedAtDate = trip.started_at === null ? null : new Date(trip.started_at);
    const closedAtDate = trip.closed_at === null ? null : new Date(trip.closed_at);
    if (
      startedAtDate !== null &&
      closedAtDate !== null &&
      closedAtDate.getTime() >= startedAtDate.getTime()
    ) {
      const matchMs = PHONE_MATCH_SECONDS * 1000;
      const pointsRes = await client.query<PointRow>(
        `SELECT lat, lng, origin_time, source, valid
           FROM telemetry_points
          WHERE unit_id = $1
            AND origin_time >= $2
            AND origin_time <= $3
          ORDER BY origin_time ASC, source ASC`,
        [
          trip.unit_id,
          new Date(startedAtDate.getTime() - matchMs),
          new Date(closedAtDate.getTime() + matchMs),
        ],
      );
      pointRows = pointsRes.rows;
    }

    const time: AnalysisTimeBlock = compareTripTime({
      plannedDepartureAt: trip.planned_departure_at,
      plannedReturnAt: trip.planned_return_at,
      startedAt: trip.started_at,
      closedAt: trip.closed_at,
      hasCurrentRoute: routeValid,
      verdictComparable,
    });

    const stopsResult = compareStopArrivals({
      stops: stops.deliveryStops,
      specialStops: stops.specialStops,
      verdictComparable,
    });

    const corridor: AnalysisCorridorBlock = evaluateCorridorDeviation({
      route,
      corridorWidthM,
      points: pointRows.map((row) => ({
        lat: Number(row.lat),
        lng: Number(row.lng),
        at: row.origin_time,
        source: row.source as TelemetrySource,
        valid: row.valid,
      })),
      startedAt: trip.started_at,
      closedAt: trip.closed_at,
      verdictComparable,
    });

    const frozenFuel = parseStoredFuelBlock(existing?.fuel);
    const fuel =
      existing?.fuel_frozen_at != null && frozenFuel !== null
        ? frozenFuel
        : await loadFuelBlock(client, trip, { now, verdictComparable });
    const fuelSegmentIds = fuel.items.map((item) => item.segmentId);
    const uniqueFuelSegmentIds = [...new Set(fuelSegmentIds)];
    const summary = assembleSummary({
      tripId: trip.id,
      unitId: trip.unit_id,
      operationalDate: trip.operational_date,
      routeVersion: route?.version ?? null,
      routeVersionId: route?.id ?? null,
      computedAt: now,
      calculatorVersion,
      verdict,
      time,
      stops: stopsResult.stops,
      specialStops: stopsResult.specialStops,
      corridor,
      fuel,
      inputs: {
        routeVersionId: route?.id ?? null,
        tripStopIds: stops.tripStopIds,
        orderIds: stops.orderIds,
        fuelSegmentIds: uniqueFuelSegmentIds,
      },
    });
    const parsed = AnalysisSummaryPayloadSchema.parse(summary);
    const { fuel: parsedFuel, ...content } = parsed;

    return {
      tripId: trip.id,
      summary: parsed,
      cancelledSummary: null,
      content: content as unknown as Record<string, unknown>,
      fuel: parsedFuel,
      contentFrozenAt:
        existing?.content_frozen_at != null
          ? new Date(existing.content_frozen_at)
          : parsed.verdict.frozenAt === null
            ? null
            : new Date(parsed.verdict.frozenAt),
      fuelFrozenAt:
        existing?.fuel_frozen_at != null
          ? new Date(existing.fuel_frozen_at)
          : parsedFuel.status === 'con_atribucion' && parsedFuel.isFrozen && parsedFuel.frozenAt
            ? new Date(parsedFuel.frozenAt)
            : null,
      calculatorVersion,
      preserveFrozenContent: existing?.content_frozen_at != null,
    };
  });
}

export interface PersistAnalysisSummaryOptions {
  /** Versión reclamada; si llegó una señal nueva la fila queda pendiente. */
  startedVersion?: string | number | null;
  now?: Date;
}

export async function persistAnalysisSummary(
  pool: Pool,
  computed: ComputedAnalysisSummary,
  options: PersistAnalysisSummaryOptions = {},
): Promise<'listo' | 'pendiente'> {
  const now = options.now ?? new Date();
  const fuel = AnalysisFuelBlockSchema.parse(computed.fuel);
  const versioned = options.startedVersion !== undefined && options.startedVersion !== null;
  const res = await pool.query<{ status: 'listo' | 'pendiente' }>(
    `INSERT INTO analysis_trip_summaries (
       trip_id, status, requested_at, requested_reason, request_version,
       calculated_at, attempts, next_attempt_at, last_error, calculator_version,
       content_frozen_at, fuel_frozen_at, content, fuel
     )
     VALUES ($1, 'listo', $2, 'cierre', 1, $2, 0, $2, NULL, $3, $6, $7, $4::jsonb, $5::jsonb)
     ON CONFLICT (trip_id) DO UPDATE
       SET status = CASE
             WHEN $9::boolean AND analysis_trip_summaries.request_version <> $8::bigint
               THEN 'pendiente'
             ELSE 'listo'
           END,
           calculated_at = $2,
           calculator_version = $3,
           content = CASE
             WHEN $10::boolean AND analysis_trip_summaries.content_frozen_at IS NOT NULL
               THEN analysis_trip_summaries.content
             ELSE $4::jsonb
           END,
           fuel = CASE
             WHEN analysis_trip_summaries.fuel_frozen_at IS NOT NULL
               THEN analysis_trip_summaries.fuel
             ELSE $5::jsonb
           END,
           content_frozen_at = COALESCE(analysis_trip_summaries.content_frozen_at, $6),
           fuel_frozen_at = COALESCE(analysis_trip_summaries.fuel_frozen_at, $7),
           started_at = NULL,
           started_version = NULL,
           last_error = NULL,
           attempts = 0,
           next_attempt_at = $2
     RETURNING status`,
    [
      computed.tripId,
      now,
      computed.calculatorVersion,
      JSON.stringify(computed.content),
      JSON.stringify(fuel),
      computed.contentFrozenAt,
      computed.fuelFrozenAt,
      options.startedVersion ?? null,
      versioned,
      computed.preserveFrozenContent === true,
    ],
  );
  return res.rows[0]?.status ?? 'pendiente';
}

export async function buildAnalysisSummary(
  pool: Pool,
  tripId: string,
  options: AnalysisComputeOptions = {},
): Promise<ComputedAnalysisSummary | null> {
  const computed = await computeAnalysisSummary(pool, tripId, options);
  if (computed === null) return null;
  await persistAnalysisSummary(pool, computed, { now: options.now });
  return computed;
}

export function parseStoredSummaryContent(
  content: unknown,
): Record<string, unknown> | null {
  return parseJsonObject(content);
}
