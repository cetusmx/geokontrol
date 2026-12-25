import crypto from 'node:crypto';
import type { Pool } from 'pg';
import {
  AppError,
  DEVICE_FIXTURE_SCHEMA,
  DEVICE_FIXTURE_SCHEMA_VERSION,
  DeviceFixtureV1Schema,
  ERROR_CODES,
  deviceFixtureFilename,
  type AuthUser,
  type CloseSource,
  type DeviceEligibleTrip,
  type DeviceEligibleTripsResponse,
  type DeviceFixtureGeofenceEvent,
  type DeviceFixturePlannedRoute,
  type DeviceFixturePoint,
  type DeviceFixtureStop,
  type DeviceFixtureStopOrder,
  type DeviceFixtureV1,
  type GeofenceEventKind,
  type GeofenceKind,
  type OrderStatus,
  type TelemetrySource,
} from '@geokontrol/core';
import { withRepeatableReadReadOnly, withTransaction } from '../db.js';
import { loadGateWithDb } from './gate.js';
import { iso, isoRequired, numberOrNull, type Queryable } from './shared.js';

interface EligibleTripRow {
  trip_id: string;
  trip_number: number | string;
  operational_date: string;
  unit_id: string;
  unit_code: string;
  unit_plate: string | null;
  unit_is_active: boolean;
  closed_at: Date;
  close_source: string | null;
  verdict: string;
  evaluated_at: Date;
  frozen_at: Date | null;
  export_count: number | string;
  last_exported_at: Date | null;
}

export async function listEligibleDeviceTrips(
  pool: Pool,
  query: { limit?: number } = {},
): Promise<DeviceEligibleTripsResponse> {
  const limit = query.limit ?? 50;
  return withRepeatableReadReadOnly(pool, async (client) => {
    const res = await client.query<EligibleTripRow>(
      `SELECT t.id AS trip_id,
              t.trip_number,
              t.operational_date::text AS operational_date,
              u.id AS unit_id,
              u.code AS unit_code,
              u.plate AS unit_plate,
              u.is_active AS unit_is_active,
              t.closed_at,
              t.close_source,
              v.verdict,
              v.evaluated_at,
              v.frozen_at,
              e.export_count,
              e.last_exported_at
         FROM trips t
         JOIN units u ON u.id = t.unit_id
         JOIN trip_verdicts v ON v.trip_id = t.id
         LEFT JOIN LATERAL (
           SELECT count(*)::int AS export_count,
                  max(x.exported_at) AS last_exported_at
             FROM device_fixture_exports x
            WHERE x.trip_id = t.id
         ) e ON true
        WHERE t.status = 'cerrado'
          AND v.verdict = 'completo'
          AND t.started_at IS NOT NULL
          AND t.closed_at IS NOT NULL
          AND EXISTS (
            SELECT 1
              FROM trip_planned_routes r
             WHERE r.trip_id = t.id
               AND r.is_current = true
          )
          AND EXISTS (
            SELECT 1
              FROM device_links l
              JOIN devices d ON d.id = l.device_id
             WHERE l.unit_id = t.unit_id
               AND l.unlinked_at IS NULL
               AND d.model = 'FMC130'
          )
        ORDER BY t.closed_at DESC, t.trip_number DESC
        LIMIT $1`,
      [limit],
    );
    const items: DeviceEligibleTrip[] = res.rows.map((row) => {
      const exportCount = Math.max(0, Number(row.export_count ?? 0));
      return {
        tripId: row.trip_id,
        tripNumber: Number(row.trip_number),
        operationalDate: row.operational_date,
        unit: {
          id: row.unit_id,
          code: row.unit_code,
          plate: row.unit_plate,
          isActive: row.unit_is_active,
        },
        closedAt: isoRequired(row.closed_at),
        closeSource: (row.close_source as CloseSource | null) ?? null,
        verdict: 'completo',
        evaluatedAt: isoRequired(row.evaluated_at),
        frozenAt: iso(row.frozen_at),
        exported: exportCount > 0,
        exportCount,
        lastExportedAt: iso(row.last_exported_at),
      };
    });
    return { items };
  });
}

function canonicalJsonValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalJsonValue);
  if (value !== null && typeof value === 'object') {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      sorted[key] = canonicalJsonValue((value as Record<string, unknown>)[key]);
    }
    return sorted;
  }
  return value;
}

function canonicalFixture(fixture: DeviceFixtureV1): DeviceFixtureV1 {
  return {
    schema: fixture.schema,
    schemaVersion: fixture.schemaVersion,
    exportedAt: fixture.exportedAt,
    trip: {
      id: fixture.trip.id,
      tripNumber: fixture.trip.tripNumber,
      operationalDate: fixture.trip.operationalDate,
      status: fixture.trip.status,
      unit: {
        id: fixture.trip.unit.id,
        code: fixture.trip.unit.code,
        plate: fixture.trip.unit.plate,
      },
      plannedDepartureAt: fixture.trip.plannedDepartureAt,
      plannedReturnAt: fixture.trip.plannedReturnAt,
      startedAt: fixture.trip.startedAt,
      closedAt: fixture.trip.closedAt,
      closeSource: fixture.trip.closeSource,
      verdict: {
        verdict: fixture.trip.verdict.verdict,
        coverageRatio: fixture.trip.verdict.coverageRatio,
        threshold: fixture.trip.verdict.threshold,
        ruleVersion: fixture.trip.verdict.ruleVersion,
        evaluatedAt: fixture.trip.verdict.evaluatedAt,
        frozenAt: fixture.trip.verdict.frozenAt,
      },
      stops: fixture.trip.stops.map((stop) => ({
        id: stop.id,
        sequence: stop.sequence,
        stopType: stop.stopType,
        label: stop.label,
        lat: stop.lat,
        lng: stop.lng,
        etaAt: stop.etaAt,
        orders: stop.orders.map((order) => ({
          orderId: order.orderId,
          erpFolio: order.erpFolio,
          status: order.status,
        })),
      })),
    },
    plannedRoute: {
      id: fixture.plannedRoute.id,
      version: fixture.plannedRoute.version,
      isCurrent: fixture.plannedRoute.isCurrent,
      orderMode: fixture.plannedRoute.orderMode,
      osrmService: fixture.plannedRoute.osrmService,
      geometry: fixture.plannedRoute.geometry.map((point) => ({
        lat: point.lat,
        lng: point.lng,
      })),
      legs: canonicalJsonValue(fixture.plannedRoute.legs) as Array<Record<string, unknown>>,
      totalDurationSeconds: fixture.plannedRoute.totalDurationSeconds,
      totalDistanceMeters: fixture.plannedRoute.totalDistanceMeters,
      serviceSeconds: fixture.plannedRoute.serviceSeconds,
      computedAt: fixture.plannedRoute.computedAt,
    },
    points: fixture.points.map((point) => ({
      originTime: point.originTime,
      lat: point.lat,
      lng: point.lng,
      speedKmh: point.speedKmh,
      headingDeg: point.headingDeg,
      ignition: point.ignition,
      valid: point.valid,
      source: point.source,
    })),
    geofenceEvents: fixture.geofenceEvents.map((event) => ({
      geofenceKind: event.geofenceKind,
      geofenceKey: event.geofenceKey,
      event: event.event,
      originTime: event.originTime,
    })),
  };
}

/** Serialización determinista con orden de claves fijo (AD-79). */
export function serializeDeviceFixture(fixture: DeviceFixtureV1): string {
  return JSON.stringify(canonicalFixture(fixture));
}

interface FixtureTripRow {
  id: string;
  trip_number: number | string;
  operational_date: string;
  status: string;
  unit_id: string;
  unit_code: string;
  unit_plate: string | null;
  planned_departure_at: Date;
  planned_return_at: Date | null;
  started_at: Date | null;
  closed_at: Date | null;
  close_source: string | null;
  verdict: string | null;
  coverage_ratio: string | number | null;
  threshold: string | number | null;
  rule_version: number | string | null;
  evaluated_at: Date | null;
  frozen_at: Date | null;
  unit_has_fmc130: boolean;
}

interface FixtureRouteRow {
  id: string;
  version: number | string;
  order_mode: string;
  osrm_service: string;
  geometry: unknown;
  legs: unknown;
  total_duration_seconds: number | string;
  total_distance_meters: number | string;
  service_seconds: number | string;
  computed_at: Date;
}

interface FixtureStopRow {
  id: string;
  sequence: number | string;
  stop_type: string;
  label: string | null;
  lat: string | number | null;
  lng: string | number | null;
  eta_at: Date | null;
  order_id: string | null;
  erp_folio: string | null;
  order_status: string | null;
}

interface FixturePointRow {
  origin_time: Date;
  lat: string | number;
  lng: string | number;
  speed_kmh: string | number | null;
  heading_deg: number | string | null;
  ignition: boolean | null;
  valid: boolean;
  source: string;
}

interface FixtureGeofenceRow {
  geofence_kind: string;
  geofence_key: string;
  event: string;
  origin_time: Date;
}

export interface ExportedDeviceFixture {
  exportId: string;
  filename: string;
  sha256Hex: string;
  byteSize: number;
  bytes: Buffer;
  fixture: DeviceFixtureV1;
  gateOpenAtExport: boolean;
  exportedAt: string;
}

function parseGeometry(raw: unknown): Array<{ lat: number; lng: number }> {
  if (!Array.isArray(raw)) {
    throw notEligibleError('La ruta planeada vigente no tiene geometría válida para exportar.');
  }
  const points: Array<{ lat: number; lng: number }> = [];
  for (const entry of raw) {
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
      throw notEligibleError('La ruta planeada vigente no tiene geometría válida para exportar.');
    }
    const lat = Number((entry as { lat?: unknown }).lat);
    const lng = Number((entry as { lng?: unknown }).lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      throw notEligibleError('La ruta planeada vigente no tiene geometría válida para exportar.');
    }
    points.push({ lat, lng });
  }
  return points;
}

function parseLegs(raw: unknown): Array<Record<string, unknown>> {
  if (!Array.isArray(raw)) {
    throw notEligibleError('La ruta planeada vigente no tiene tramos válidos para exportar.');
  }
  const legs: Array<Record<string, unknown>> = [];
  for (const entry of raw) {
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
      throw notEligibleError('La ruta planeada vigente no tiene tramos válidos para exportar.');
    }
    legs.push(entry as Record<string, unknown>);
  }
  return legs;
}

function notEligibleError(message: string): AppError {
  return new AppError(409, ERROR_CODES.DEVICE_TRIP_NOT_ELIGIBLE, message);
}

export async function exportDeviceFixture(
  pool: Pool,
  actor: AuthUser,
  tripIdInput: string,
  now: Date = new Date(),
  appTimezone: string,
): Promise<ExportedDeviceFixture> {
  const tripId = tripIdInput.toLowerCase();
  const prepared = await withRepeatableReadReadOnly(pool, async (client: Queryable) => {
    const tripRes = await client.query<FixtureTripRow>(
      `SELECT t.id,
              t.trip_number,
              t.operational_date::text AS operational_date,
              t.status,
              t.unit_id,
              u.code AS unit_code,
              u.plate AS unit_plate,
              t.planned_departure_at,
              t.planned_return_at,
              t.started_at,
              t.closed_at,
              t.close_source,
              v.verdict,
              v.coverage_ratio,
              v.threshold,
              v.rule_version,
              v.evaluated_at,
              v.frozen_at,
              EXISTS (
                SELECT 1
                  FROM device_links l
                  JOIN devices d ON d.id = l.device_id
                 WHERE l.unit_id = t.unit_id
                   AND l.unlinked_at IS NULL
                   AND d.model = 'FMC130'
              ) AS unit_has_fmc130
         FROM trips t
         JOIN units u ON u.id = t.unit_id
         LEFT JOIN trip_verdicts v ON v.trip_id = t.id
        WHERE t.id = $1`,
      [tripId],
    );
    const trip = tripRes.rows[0];
    if (!trip) {
      throw new AppError(404, ERROR_CODES.TRIP_NOT_FOUND, 'Viaje no encontrado.');
    }
    if (!trip.unit_has_fmc130) {
      throw notEligibleError(
        'El viaje pertenece a una unidad sin localizador FMC130 vigente; la captura de traza real es solo FMC130.',
      );
    }
    if (trip.status !== 'cerrado' || trip.verdict !== 'completo') {
      throw notEligibleError(
        'Solo se puede exportar un viaje cerrado con veredicto completo.',
      );
    }
    if (trip.started_at === null || trip.closed_at === null || trip.evaluated_at === null) {
      throw notEligibleError(
        'El viaje cerrado no tiene relojes o veredicto completos para exportar.',
      );
    }

    const routeRes = await client.query<FixtureRouteRow>(
      `SELECT id,
              version,
              order_mode,
              osrm_service,
              geometry,
              legs,
              total_duration_seconds,
              total_distance_meters,
              service_seconds,
              computed_at
         FROM trip_planned_routes
        WHERE trip_id = $1
          AND is_current = true
        LIMIT 1`,
      [tripId],
    );
    const route = routeRes.rows[0];
    if (!route) {
      throw notEligibleError('El viaje no tiene ruta planeada vigente para exportar.');
    }

    const stopsRes = await client.query<FixtureStopRow>(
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
        ORDER BY s.sequence ASC, o.erp_folio ASC NULLS LAST, o.id ASC`,
      [tripId],
    );
    const stopsById = new Map<string, DeviceFixtureStop>();
    for (const row of stopsRes.rows) {
      let stop = stopsById.get(row.id);
      if (!stop) {
        stop = {
          id: row.id,
          sequence: Number(row.sequence),
          stopType: row.stop_type as DeviceFixtureStop['stopType'],
          label: row.label,
          lat: numberOrNull(row.lat),
          lng: numberOrNull(row.lng),
          etaAt: iso(row.eta_at),
          orders: [],
        };
        stopsById.set(row.id, stop);
      }
      if (row.order_id !== null && row.order_status !== null) {
        const order: DeviceFixtureStopOrder = {
          orderId: row.order_id,
          erpFolio: row.erp_folio ?? '',
          status: row.order_status as OrderStatus,
        };
        stop.orders.push(order);
      }
    }
    const stops = [...stopsById.values()].sort((a, b) => a.sequence - b.sequence);

    const pointsRes = await client.query<FixturePointRow>(
      `SELECT origin_time,
              lat,
              lng,
              speed_kmh,
              heading_deg,
              ignition,
              valid,
              source
         FROM telemetry_points
        WHERE unit_id = $1
          AND origin_time >= $2::timestamptz
          AND origin_time <= $3::timestamptz
        ORDER BY origin_time ASC, id ASC`,
      [trip.unit_id, trip.started_at, trip.closed_at],
    );
    const points: DeviceFixturePoint[] = pointsRes.rows.map((row) => ({
      originTime: isoRequired(row.origin_time),
      lat: Number(row.lat),
      lng: Number(row.lng),
      speedKmh: numberOrNull(row.speed_kmh),
      headingDeg:
        numberOrNull(row.heading_deg) === null
          ? null
          : Math.trunc(numberOrNull(row.heading_deg) as number),
      ignition: row.ignition,
      valid: row.valid,
      source: row.source as TelemetrySource,
    }));

    const geofenceRes = await client.query<FixtureGeofenceRow>(
      `SELECT geofence_kind,
              geofence_key,
              event,
              origin_time
         FROM geofence_events
        WHERE trip_id = $1
          AND unit_id = $2
        ORDER BY origin_time ASC, id ASC`,
      [tripId, trip.unit_id],
    );
    const geofenceEvents: DeviceFixtureGeofenceEvent[] = geofenceRes.rows.map((row) => ({
      geofenceKind: row.geofence_kind as GeofenceKind,
      geofenceKey: row.geofence_key,
      event: row.event as GeofenceEventKind,
      originTime: isoRequired(row.origin_time),
    }));

    const geometry = parseGeometry(route.geometry);
    if (geometry.length < 2) {
      throw notEligibleError(
        'La ruta planeada vigente no tiene puntos suficientes para exportar el fixture.',
      );
    }
    const plannedRoute: DeviceFixturePlannedRoute = {
      id: route.id,
      version: Number(route.version),
      isCurrent: true,
      orderMode: route.order_mode as DeviceFixturePlannedRoute['orderMode'],
      osrmService: route.osrm_service as DeviceFixturePlannedRoute['osrmService'],
      geometry,
      legs: parseLegs(route.legs),
      totalDurationSeconds: Number(route.total_duration_seconds),
      totalDistanceMeters: Number(route.total_distance_meters),
      serviceSeconds: Number(route.service_seconds),
      computedAt: isoRequired(route.computed_at),
    };

    const fixture = DeviceFixtureV1Schema.parse({
      schema: DEVICE_FIXTURE_SCHEMA,
      schemaVersion: DEVICE_FIXTURE_SCHEMA_VERSION,
      exportedAt: isoRequired(now),
      trip: {
        id: trip.id,
        tripNumber: Number(trip.trip_number),
        operationalDate: trip.operational_date,
        status: 'cerrado',
        unit: {
          id: trip.unit_id,
          code: trip.unit_code,
          plate: trip.unit_plate,
        },
        plannedDepartureAt: isoRequired(trip.planned_departure_at),
        plannedReturnAt: iso(trip.planned_return_at),
        startedAt: isoRequired(trip.started_at),
        closedAt: isoRequired(trip.closed_at),
        closeSource: (trip.close_source as CloseSource | null) ?? null,
        verdict: {
          verdict: 'completo',
          coverageRatio: numberOrNull(trip.coverage_ratio),
          threshold: numberOrNull(trip.threshold) ?? 0,
          ruleVersion: Number(trip.rule_version ?? 1),
          evaluatedAt: isoRequired(trip.evaluated_at),
          frozenAt: iso(trip.frozen_at),
        },
        stops,
      },
      plannedRoute,
      points,
      geofenceEvents,
    });

    const gate = await loadGateWithDb(client, now, appTimezone);
    const serialized = serializeDeviceFixture(fixture);
    const bytes = Buffer.from(serialized, 'utf8');
    const sha256 = crypto.createHash('sha256').update(bytes).digest();
    return {
      fixture,
      serialized,
      bytes,
      sha256,
      byteSize: bytes.length,
      filename: deviceFixtureFilename(fixture.trip.tripNumber),
      unitId: trip.unit_id,
      routeVersionId: route.id,
      gateOpenAtExport: gate.gateOpen,
      exportedAt: fixture.exportedAt,
    };
  });

  const inserted = await withTransaction(pool, async (client) => {
    const res = await client.query<{ id: string }>(
      `INSERT INTO device_fixture_exports (
         trip_id,
         unit_id,
         route_version_id,
         schema_name,
         schema_version,
         filename,
         sha256,
         byte_size,
         content,
         exported_by,
         exported_at,
         gate_open_at_export
       )
       VALUES (
         $1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11::timestamptz, $12
       )
       RETURNING id`,
      [
        tripId,
        prepared.unitId,
        prepared.routeVersionId,
        DEVICE_FIXTURE_SCHEMA,
        DEVICE_FIXTURE_SCHEMA_VERSION,
        prepared.filename,
        prepared.sha256,
        prepared.byteSize,
        prepared.serialized,
        actor.id,
        prepared.exportedAt,
        prepared.gateOpenAtExport,
      ],
    );
    return res.rows[0]!;
  });

  return {
    exportId: inserted.id,
    filename: prepared.filename,
    sha256Hex: prepared.sha256.toString('hex'),
    byteSize: prepared.byteSize,
    bytes: prepared.bytes,
    fixture: prepared.fixture,
    gateOpenAtExport: prepared.gateOpenAtExport,
    exportedAt: prepared.exportedAt,
  };
}
