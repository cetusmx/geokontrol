import crypto from 'node:crypto';
import type { Pool } from 'pg';
import { getTodayInTimezone } from '@geokontrol/core';
import { closeTrip, withTransactionOnClient } from '@geokontrol/telemetry';

export interface Point {
  lat: number;
  lng: number;
}

const DEFAULT_CENTER: Point = { lat: 21.10421, lng: -101.62184 };
const TZ = 'America/Mexico_City';
let autoImeiSeq = 0;

export async function createUnitWithDevice(
  pool: Pool,
  options: { code: string; imei?: string; plate?: string },
): Promise<{ unitId: string; imei: string }> {
  const imei = options.imei ?? `3569380399${String(++autoImeiSeq).padStart(5, '0')}`;
  const unit = await pool.query<{ id: string }>(
    `INSERT INTO units (code, plate) VALUES ($1, $2) RETURNING id`,
    [options.code, options.plate ?? `${options.code}-PL`],
  );
  const unitId = unit.rows[0]!.id;
  await pool.query(`INSERT INTO devices (imei, unit_id) VALUES ($1, $2)`, [imei, unitId]);
  return { unitId, imei };
}

export async function createOperator(pool: Pool, fullName: string): Promise<string> {
  const operator = await pool.query<{ id: string }>(
    `INSERT INTO operators (full_name) VALUES ($1) RETURNING id`,
    [fullName],
  );
  return operator.rows[0]!.id;
}

export async function ensureCompanyCenter(
  pool: Pool,
  center: Point = DEFAULT_CENTER,
  options: { overwrite?: boolean } = {},
): Promise<void> {
  await pool.query(`INSERT INTO company_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING`);
  if (options.overwrite) {
    await pool.query(
      `UPDATE company_settings
          SET dist_center_lat = $1, dist_center_lng = $2
        WHERE id = 1`,
      [center.lat, center.lng],
    );
    return;
  }
  await pool.query(
    `UPDATE company_settings
        SET dist_center_lat = coalesce(dist_center_lat, $1),
            dist_center_lng = coalesce(dist_center_lng, $2)
      WHERE id = 1`,
    [center.lat, center.lng],
  );
}

export async function ensureCorralon(
  pool: Pool,
  options: { name?: string; lat?: number; lng?: number; radiusM?: number } = {},
): Promise<string> {
  const existing = await pool.query<{ id: string }>(
    `SELECT id FROM geofences WHERE kind = 'corralon' AND is_active ORDER BY id LIMIT 1`,
  );
  if (existing.rows[0]) return existing.rows[0].id;
  const center = DEFAULT_CENTER;
  const inserted = await pool.query<{ id: string }>(
    `INSERT INTO geofences (kind, name, lat, lng, radius_m)
     VALUES ('corralon', $1, $2, $3, $4)
     RETURNING id`,
    [options.name ?? 'Corralón de pruebas', options.lat ?? center.lat, options.lng ?? center.lng, options.radiusM ?? 200],
  );
  return inserted.rows[0]!.id;
}

export async function nextTripNumber(pool: Pool, date: string): Promise<number> {
  const res = await pool.query<{ next: number | string }>(
    `SELECT COALESCE(MAX(trip_number), 0) + 1 AS next
       FROM trips
      WHERE operational_date = $1::date`,
    [date],
  );
  return Number(res.rows[0]!.next);
}

export async function createTrip(
  pool: Pool,
  options: {
    unitId: string;
    operatorId: string;
    authorId: string;
    status?: 'asignado' | 'en_curso' | 'cancelado' | 'cerrado';
    plannedDepartureAt: Date;
    plannedReturnAt?: Date | null;
    defaultReturnAfterMs?: number;
    startedAt?: Date | null;
    operationalDate?: string;
    withRoute?: boolean;
    routeCenter?: Point;
  },
): Promise<string> {
  const operationalDate =
    options.operationalDate ?? getTodayInTimezone(TZ, options.plannedDepartureAt);
  const plannedReturnAt =
    options.plannedReturnAt !== undefined
      ? options.plannedReturnAt
      : options.defaultReturnAfterMs !== undefined
        ? new Date(options.plannedDepartureAt.getTime() + options.defaultReturnAfterMs)
        : null;
  const startedAt = options.startedAt ?? null;
  const trip = await pool.query<{ id: string }>(
    `INSERT INTO trips (
       operational_date, trip_number, unit_id, operator_id, status,
       planned_departure_at, planned_return_at, started_at, started_by,
       start_source, created_by
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
     RETURNING id`,
    [
      operationalDate,
      await nextTripNumber(pool, operationalDate),
      options.unitId,
      options.operatorId,
      options.status ?? 'en_curso',
      options.plannedDepartureAt,
      plannedReturnAt,
      startedAt,
      startedAt === null ? null : options.authorId,
      startedAt === null ? null : 'manual',
      options.authorId,
    ],
  );
  const tripId = trip.rows[0]!.id;
  if (options.withRoute !== false) {
    const center = options.routeCenter ?? DEFAULT_CENTER;
    await pool.query(
      `INSERT INTO trip_planned_routes (
         trip_id, version, is_current, order_mode, osrm_service, geometry, legs,
         total_duration_seconds, total_distance_meters, service_seconds, computed_at
       )
       VALUES ($1, 1, true, 'propuesto', 'trip', $2::jsonb, '[]'::jsonb, 7200, 60000, 0, now())`,
      [
        tripId,
        JSON.stringify([
          { lat: center.lat, lng: center.lng },
          { lat: center.lat + 0.05, lng: center.lng },
        ]),
      ],
    );
  }
  return tripId;
}

export async function addRoute(
  pool: Pool,
  tripId: string,
  version: number,
  geometry: Array<{ lat: number; lng: number }>,
): Promise<void> {
  await pool.query(
    `INSERT INTO trip_planned_routes (
       trip_id, version, is_current, order_mode, osrm_service, geometry, legs,
       total_duration_seconds, total_distance_meters, service_seconds, computed_at
     )
     VALUES ($1, $2, true, 'propuesto', 'trip', $3::jsonb, '[]'::jsonb, 3600, 50000, 0, now())`,
    [tripId, version, JSON.stringify(geometry)],
  );
}

export async function addStop(
  pool: Pool,
  tripId: string,
  sequence: number,
  lat: number | null,
  lng: number | null,
  etaAt: Date | null,
): Promise<string> {
  const stop = await pool.query<{ id: string }>(
    `INSERT INTO trip_stops (
       trip_id, sequence, stop_type, label, lat, lng, service_minutes, eta_at
     )
     VALUES ($1, $2, $3, $4, $5, $6, 15, $7)
     RETURNING id`,
    [
      tripId,
      sequence,
      lat === null ? 'comida' : 'entrega',
      lat === null ? 'Comida' : `Parada ${sequence}`,
      lat,
      lng,
      etaAt,
    ],
  );
  return stop.rows[0]!.id;
}

export async function addDeliveryStop(
  pool: Pool,
  tripId: string,
  sequence: number,
  options: { withOrder?: boolean; etaAt?: Date | null },
  context: { userId: string; center?: Point },
): Promise<{ stopId: string; orderId: string | null }> {
  const center = context.center ?? DEFAULT_CENTER;
  const stop = await pool.query<{ id: string }>(
    `INSERT INTO trip_stops (
       trip_id, sequence, stop_type, label, lat, lng, service_minutes, eta_at
     )
     VALUES ($1, $2, 'entrega', $3, $4, $5, 15, $6)
     RETURNING id`,
    [
      tripId,
      sequence,
      `Parada ${sequence}`,
      center.lat + sequence * 0.01,
      center.lng + sequence * 0.01,
      options.etaAt ?? null,
    ],
  );
  const stopId = stop.rows[0]!.id;
  if (!options.withOrder) return { stopId, orderId: null };

  const customer = await pool.query<{ id: string }>(
    `INSERT INTO customers (name, normalized_name, phone, created_by)
     VALUES ('Cliente cierre', 'cliente cierre', '5550000000', $1) RETURNING id`,
    [context.userId],
  );
  const point = await pool.query<{ id: string }>(
    `INSERT INTO delivery_points (
       customer_id, address_text, lat, lng, last_verified_at, created_by, updated_by
     )
     VALUES ($1, 'Calle de prueba', $2, $3, now(), $4, $4) RETURNING id`,
    [
      customer.rows[0]!.id,
      center.lat + sequence * 0.01,
      center.lng + sequence * 0.01,
      context.userId,
    ],
  );
  const validation = await pool.query<{ id: string }>(
    `INSERT INTO osrm_validations (
       requested_by, origin_lat, origin_lng, dest_lat, dest_lng, outcome
     )
     VALUES ($1, $2, $3, $4, $5, 'ruta_disponible') RETURNING id`,
    [
      context.userId,
      center.lat,
      center.lng,
      center.lat + sequence * 0.01,
      center.lng,
    ],
  );
  const order = await pool.query<{ id: string }>(
    `INSERT INTO orders (
       erp_folio, probable_delivery_date, customer_id, customer_name_snapshot,
       delivery_point_id, delivery_address_snapshot, delivery_lat, delivery_lng,
       contact_phone, delivery_window_text, dist_center_lat, dist_center_lng,
       initial_eta_seconds, initial_distance_meters, osrm_snap_distance_meters,
       osrm_validation_id, status, created_by
     )
     VALUES (
       $1, CURRENT_DATE, $2, 'Cliente cierre', $3, 'Calle de prueba',
       $4, $5, '5550000000', '09:00-18:00', $6, $7, 900, 5000, 10, $8, 'asignado', $9
     )
     RETURNING id`,
    [
      `CIERRE-${stopId.slice(0, 8)}`,
      customer.rows[0]!.id,
      point.rows[0]!.id,
      center.lat + sequence * 0.01,
      center.lng + sequence * 0.01,
      center.lat,
      center.lng,
      validation.rows[0]!.id,
      context.userId,
    ],
  );
  const orderId = order.rows[0]!.id;
  await pool.query(`INSERT INTO trip_stop_orders (trip_stop_id, order_id) VALUES ($1, $2)`, [
    stopId,
    orderId,
  ]);
  return { stopId, orderId };
}

export async function addCorralonEvent(
  pool: Pool,
  corralonId: string,
  unitId: string,
  tripId: string | null,
  event: 'entrada' | 'salida',
  originTime: Date,
): Promise<void> {
  await pool.query(
    `INSERT INTO geofence_events (
       unit_id, trip_id, geofence_kind, geofence_key, event, origin_time, point_id
     )
     VALUES ($1, $2, 'corralon', $3, $4, $5, $6)`,
    [unitId, tripId, `corralon:${corralonId}`, event, originTime, crypto.randomUUID()],
  );
}

export async function addCorralonExit(
  pool: Pool,
  corralonId: string,
  unitId: string,
  tripId: string | null,
  at: Date,
): Promise<void> {
  await addCorralonEvent(pool, corralonId, unitId, tripId, 'salida', at);
}

export async function addCorralonEntry(
  pool: Pool,
  corralonId: string,
  unitId: string,
  tripId: string | null,
  at: Date,
): Promise<void> {
  await addCorralonEvent(pool, corralonId, unitId, tripId, 'entrada', at);
}

export async function addStopEntry(
  pool: Pool,
  unitId: string,
  tripId: string,
  stopId: string,
  originTime: Date,
): Promise<void> {
  await pool.query(
    `INSERT INTO geofence_events (
       unit_id, trip_id, geofence_kind, geofence_key, event, origin_time, point_id
     )
     VALUES ($1, $2, 'parada', $3, 'entrada', $4, $5)`,
    [unitId, tripId, `parada:${stopId}`, originTime, crypto.randomUUID()],
  );
}

export async function addValidPoint(
  pool: Pool,
  unitId: string,
  originTime: Date,
  center: Point = DEFAULT_CENTER,
): Promise<void> {
  await pool.query(
    `INSERT INTO telemetry_points (unit_id, source, origin_time, lat, lng, valid, content_hash)
     VALUES ($1, 'localizador', $2, $3, $4, true,
             decode(md5($1::uuid::text || $2::timestamptz::text), 'hex'))`,
    [unitId, originTime, center.lat, center.lng],
  );
}

export async function insertPoint(
  pool: Pool,
  options: {
    unitId: string;
    at: Date;
    lat?: number;
    lng?: number;
    source?: 'localizador' | 'telefono';
    valid?: boolean;
  },
  defaults: { center?: Point; speedKmh?: number } = {},
): Promise<string> {
  const center = defaults.center ?? DEFAULT_CENTER;
  const lat = options.lat ?? center.lat;
  const lng = options.lng ?? center.lng;
  const source = options.source ?? 'localizador';
  const res = await pool.query<{ id: string }>(
    `INSERT INTO telemetry_points (
       unit_id, source, origin_time, lat, lng, speed_kmh, valid, content_hash
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, sha256(convert_to($8, 'UTF8')))
     RETURNING id`,
    [
      options.unitId,
      source,
      options.at,
      lat,
      lng,
      defaults.speedKmh ?? 20,
      options.valid ?? true,
      `${options.unitId}:${source}:${options.at.toISOString()}:${Math.random()}`,
    ],
  );
  return res.rows[0]!.id;
}

export async function activeAlerts(pool: Pool, unitId: string, type?: string) {
  const res = await pool.query<{
    id: string;
    type: string;
    status: string;
    dedupe_key: string;
    origin_time: Date;
    resolved_by: string | null;
    resolution_note: string | null;
  }>(
    `SELECT id, type, status, dedupe_key, origin_time, resolved_by, resolution_note
       FROM alerts
      WHERE unit_id = $1
        AND ($2::text IS NULL OR type = $2)
      ORDER BY origin_time ASC`,
    [unitId, type ?? null],
  );
  return res.rows;
}

export async function closeForCleanup(
  pool: Pool,
  tripId: string,
  userId: string,
): Promise<void> {
  const client = await pool.connect();
  try {
    await withTransactionOnClient(client, (tx) =>
      closeTrip(tx, {
        tripId,
        closeSource: 'manual',
        closedBy: userId,
        closedAt: new Date(),
        reason: 'limpieza de la prueba',
      }),
    );
  } finally {
    client.release();
  }
}

export async function verdictOf(pool: Pool, tripId: string) {
  const res = await pool.query<{
    verdict: string;
    coverage_ratio: string | null;
    threshold: string;
    rule_version: number;
    frozen_at: Date | null;
    excluded_by: string | null;
    exclusion_reason: string | null;
    evidence: Record<string, unknown>;
  }>(
    `SELECT verdict, coverage_ratio, threshold, rule_version, frozen_at,
            excluded_by, exclusion_reason, evidence
       FROM trip_verdicts
      WHERE trip_id = $1`,
    [tripId],
  );
  return res.rows[0] ?? null;
}

export async function tripRow(pool: Pool, tripId: string) {
  const res = await pool.query<{
    status: string;
    closed_at: Date | null;
    closed_by: string | null;
    close_source: string | null;
  }>(`SELECT status, closed_at, closed_by, close_source FROM trips WHERE id = $1`, [tripId]);
  return res.rows[0]!;
}
