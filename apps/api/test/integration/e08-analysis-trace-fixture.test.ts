import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Pool } from 'pg';
import {
  DEVICE_FIXTURE_REPO_DIR,
  DeviceFixtureV1Schema,
  type DeviceFixtureV1,
} from '@geokontrol/core';
import { ensureTelemetryPartitions } from '@geokontrol/telemetry';
import { computeAnalysisSummary, persistAnalysisSummary } from '../../src/analysis/builder.js';
import {
  TEST_DB_URL,
  createIntegrationEnvironment,
  createOperator,
  createSessionUser,
  ensureCompanyCenter,
  type IntegrationEnvironment,
} from '../support/index.js';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../../..');
const FIXTURE_DIR = path.join(REPO_ROOT, DEVICE_FIXTURE_REPO_DIR);
const CENTER = { lat: 21.10421, lng: -101.62184 };

function discoverTraceFixtures(): Array<{ filename: string; filePath: string }> {
  try {
    return fs
      .readdirSync(FIXTURE_DIR)
      .filter((name) => /^traza-real-V\d+-v1\.json$/.test(name))
      .sort()
      .map((filename) => ({ filename, filePath: path.join(FIXTURE_DIR, filename) }));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
}

const traceFixtures = discoverTraceFixtures();

/**
 * Compuerta dura de E08-S1/E08 (AD-79): cuando operación guarde el archivo
 * `traza-real-V<n>-v1.json` exportado por E07 en Fase 1, esta suite lo consume
 * de punta a punta sembrando la base con el contenido del fixture y calculando
 * el resumen materializado de E08 sin cambiar su API ni sus DTOs. Sin archivo
 * real la prueba queda pendiente y no se fabrica un fixture falso.
 */
describe.skipIf(!TEST_DB_URL)(
  'PostgreSQL 18 integration suite — E08 aceptación con fixture real de E07 Fase 1',
  () => {
    describe.skipIf(traceFixtures.length === 0)('consume el fixture v1 exportado', () => {
      let env!: IntegrationEnvironment;
      let pool: Pool;

      async function seedFixture(fixture: DeviceFixtureV1): Promise<{ supervisorId: string }> {
        const supervisor = await createSessionUser(pool, {
          username: `trace.${fixture.trip.tripNumber}`,
          fullName: 'Operador Fixture Real',
          role: 'supervisor',
          password: 'TraceFixture123!',
        });
        const operatorId = await createOperator(pool, 'Operador Fixture Real');
        const client = await pool.connect();
        try {
          await ensureTelemetryPartitions(client, {
            now: new Date(fixture.trip.startedAt),
            ahead: 1,
          });
        } finally {
          client.release();
        }

        await pool.query(
          `INSERT INTO units (id, code, plate, is_active, created_by)
           VALUES ($1, $2, $3, true, $4)
           ON CONFLICT (id) DO NOTHING`,
          [
            fixture.trip.unit.id,
            fixture.trip.unit.code,
            fixture.trip.unit.plate,
            supervisor.userId,
          ],
        );

        await pool.query(
          `INSERT INTO trips (
             id, operational_date, trip_number, unit_id, operator_id, status,
             planned_departure_at, planned_return_at, started_at, started_by,
             start_source, closed_at, closed_by, close_source, created_by
           )
           VALUES ($1, $2::date, $3, $4, $5, 'cerrado', $6, $7, $8, $9, 'manual', $10,
                   $9, $11, $9)`,
          [
            fixture.trip.id,
            fixture.trip.operationalDate,
            fixture.trip.tripNumber,
            fixture.trip.unit.id,
            operatorId,
            fixture.trip.plannedDepartureAt,
            fixture.trip.plannedReturnAt,
            fixture.trip.startedAt,
            supervisor.userId,
            fixture.trip.closedAt,
            fixture.trip.closeSource ?? 'manual',
          ],
        );
        await pool.query(
          `INSERT INTO trip_verdicts (
             trip_id, verdict, coverage_ratio, threshold, rule_version, evidence,
             evaluated_at, frozen_at, excluded_by, exclusion_reason
           )
           VALUES ($1, 'completo', $2, $3, $4, '{}'::jsonb, $5, $6, NULL, NULL)`,
          [
            fixture.trip.id,
            fixture.trip.verdict.coverageRatio,
            fixture.trip.verdict.threshold,
            fixture.trip.verdict.ruleVersion,
            fixture.trip.verdict.evaluatedAt,
            fixture.trip.verdict.frozenAt,
          ],
        );
        await pool.query(
          `INSERT INTO trip_planned_routes (
             id, trip_id, version, is_current, order_mode, osrm_service, geometry, legs,
             total_duration_seconds, total_distance_meters, service_seconds, computed_at
           )
           VALUES ($1, $2, $3, true, $4, $5, $6::jsonb, $7::jsonb, $8, $9, $10, $11)`,
          [
            fixture.plannedRoute.id,
            fixture.trip.id,
            fixture.plannedRoute.version,
            fixture.plannedRoute.orderMode,
            fixture.plannedRoute.osrmService,
            JSON.stringify(fixture.plannedRoute.geometry),
            JSON.stringify(fixture.plannedRoute.legs),
            fixture.plannedRoute.totalDurationSeconds,
            fixture.plannedRoute.totalDistanceMeters,
            fixture.plannedRoute.serviceSeconds,
            fixture.plannedRoute.computedAt,
          ],
        );

        for (const stop of fixture.trip.stops) {
          let fuelStationId: string | null = null;
          let warehouseId: string | null = null;
          const stopLat = stop.lat ?? CENTER.lat;
          const stopLng = stop.lng ?? CENTER.lng;
          if (stop.stopType === 'gasolinera') {
            const res = await pool.query<{ id: string }>(
              `INSERT INTO fuel_stations (name, lat, lng, created_by)
               VALUES ($1, $2, $3, $4) RETURNING id`,
              [`Gasolinera fixture ${stop.id.slice(0, 8)}`, stopLat, stopLng, supervisor.userId],
            );
            fuelStationId = res.rows[0]!.id;
          } else if (stop.stopType === 'almacen') {
            const res = await pool.query<{ id: string }>(
              `INSERT INTO warehouses (name, lat, lng, created_by)
               VALUES ($1, $2, $3, $4) RETURNING id`,
              [`Almacén fixture ${stop.id.slice(0, 8)}`, stopLat, stopLng, supervisor.userId],
            );
            warehouseId = res.rows[0]!.id;
          }
          await pool.query(
            `INSERT INTO trip_stops (
               id, trip_id, sequence, stop_type, delivery_point_id, fuel_station_id,
               warehouse_id, label, lat, lng, eta_at
             )
             VALUES ($1, $2, $3, $4, NULL, $5, $6, $7, $8, $9, $10)`,
            [
              stop.id,
              fixture.trip.id,
              stop.sequence,
              stop.stopType,
              fuelStationId,
              warehouseId,
              stop.label,
              stop.lat,
              stop.lng,
              stop.etaAt,
            ],
          );
          for (const order of stop.orders) {
            const customer = await pool.query<{ id: string }>(
              `INSERT INTO customers (name, normalized_name, phone, created_by)
               VALUES ($1, $1, '5550000000', $2) RETURNING id`,
              [`Cliente fixture ${order.erpFolio}`, supervisor.userId],
            );
            const point = await pool.query<{ id: string }>(
              `INSERT INTO delivery_points (
                 customer_id, address_text, lat, lng, last_verified_at, created_by, updated_by
               )
               VALUES ($1, 'Punto fixture', $2, $3, now(), $4, $4) RETURNING id`,
              [customer.rows[0]!.id, stopLat, stopLng, supervisor.userId],
            );
            const validation = await pool.query<{ id: string }>(
              `INSERT INTO osrm_validations (
                 requested_by, origin_lat, origin_lng, dest_lat, dest_lng, outcome
               )
               VALUES ($1, $2, $3, $4, $5, 'ruta_disponible') RETURNING id`,
              [supervisor.userId, CENTER.lat, CENTER.lng, stopLat, stopLng],
            );
            await pool.query(
              `INSERT INTO orders (
                 id, erp_folio, probable_delivery_date, customer_id, customer_name_snapshot,
                 delivery_point_id, delivery_address_snapshot, delivery_lat, delivery_lng,
                 contact_phone, delivery_window_text, dist_center_lat, dist_center_lng,
                 initial_eta_seconds, initial_distance_meters, osrm_snap_distance_meters,
                 osrm_validation_id, status, created_by
               )
               VALUES (
                 $1, $2, $3::date, $4, $5, $6, 'Punto fixture', $7, $8, '5550000000',
                 '09:00-18:00', $9, $10, 0, 0, 0, $11, $12, $13
               )`,
              [
                order.orderId,
                order.erpFolio,
                fixture.trip.operationalDate,
                customer.rows[0]!.id,
                `Cliente fixture ${order.erpFolio}`,
                point.rows[0]!.id,
                stopLat,
                stopLng,
                CENTER.lat,
                CENTER.lng,
                validation.rows[0]!.id,
                order.status,
                supervisor.userId,
              ],
            );
            await pool.query(
              `INSERT INTO trip_stop_orders (trip_stop_id, order_id) VALUES ($1, $2)`,
              [stop.id, order.orderId],
            );
          }
        }

        for (const [index, point] of fixture.points.entries()) {
          const hash = crypto
            .createHash('sha256')
            .update(`fixture-v1|${fixture.trip.id}|${index}|${point.originTime}`)
            .digest();
          await pool.query(
            `INSERT INTO telemetry_points (
               unit_id, device_id, source, origin_time, lat, lng, speed_kmh, heading_deg,
               ignition, valid, content_hash
             )
             VALUES ($1, NULL, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
            [
              fixture.trip.unit.id,
              point.source,
              point.originTime,
              point.lat,
              point.lng,
              point.speedKmh,
              point.headingDeg,
              point.ignition,
              point.valid,
              hash,
            ],
          );
        }

        for (const event of fixture.geofenceEvents) {
          await pool.query(
            `INSERT INTO geofence_events (
               unit_id, trip_id, geofence_kind, geofence_key, event, origin_time, point_id
             )
             VALUES ($1, $2, $3, $4, $5, $6, $7)`,
            [
              fixture.trip.unit.id,
              fixture.trip.id,
              event.geofenceKind,
              event.geofenceKey,
              event.event,
              event.originTime,
              crypto.randomUUID(),
            ],
          );
        }
        return { supervisorId: supervisor.userId };
      }

      beforeAll(async () => {
        env = await createIntegrationEnvironment();
        pool = env.pool;
        await ensureCompanyCenter(pool, CENTER, { overwrite: true });
      }, 120_000);

      afterAll(async () => {
        await env?.close();
      }, 30_000);

      it('consume cada fixture v1 real de punta a punta en el cálculo de E08', async () => {
        for (const { filename, filePath } of traceFixtures) {
          const raw = fs.readFileSync(filePath, 'utf8');
          const fixture = DeviceFixtureV1Schema.parse(JSON.parse(raw)) as DeviceFixtureV1;
          await seedFixture(fixture);
          const computed = await computeAnalysisSummary(pool, fixture.trip.id, {
            now: new Date(fixture.exportedAt),
          });
          expect(computed, filename).not.toBeNull();
          expect(computed!.summary, filename).not.toBeNull();
          const summary = computed!.summary!;
          expect(summary.tripId).toBe(fixture.trip.id);
          expect(summary.unitId).toBe(fixture.trip.unit.id);
          expect(summary.operationalDate).toBe(fixture.trip.operationalDate);
          expect(summary.routeVersion).toBe(fixture.plannedRoute.version);
          expect(summary.routeVersionId).toBe(fixture.plannedRoute.id);
          expect(summary.verdict.comparable).toBe(true);
          expect(summary.verdict.verdict).toBe('completo');
          expect(summary.inputs.tripStopIds).toEqual(
            fixture.trip.stops.map((stop) => stop.id),
          );
          for (const stop of fixture.trip.stops) {
            for (const order of stop.orders) {
              expect(summary.inputs.orderIds).toContain(order.orderId);
            }
          }
          expect(summary.corridor.routeVersionId).toBe(fixture.plannedRoute.id);
          expect(summary.corridor.pointCounts.localizador).toBe(
            fixture.points.filter((point) => point.source === 'localizador').length,
          );
          expect(summary.corridor.pointCounts.phone).toBe(
            fixture.points.filter((point) => point.source === 'telefono').length,
          );
          expect(summary.corridor.pointCounts.invalid).toBe(
            fixture.points.filter((point) => !point.valid).length,
          );
          expect(summary.corridor.pointCounts.preferredValid).toBeGreaterThanOrEqual(2);
          expect(summary.corridor.deviation).toMatchObject({
            complete: true,
            comparable: true,
            reasons: [],
          });
          expect(summary.time.reasons.map((reason) => reason.code)).not.toEqual(
            expect.arrayContaining(['sin_ruta_planeada', 'sin_started_at', 'sin_closed_at']),
          );
          expect(summary.stops.map((stop) => stop.tripStopId)).toEqual(
            fixture.trip.stops
              .filter((stop) => stop.stopType === 'entrega')
              .map((stop) => stop.id),
          );
          expect(
            summary.reasons.some((reason) =>
              ['sin_ruta_planeada', 'sin_puntos_validos', 'puntos_insuficientes'].includes(
                reason.code,
              ),
            ),
          ).toBe(false);
          const persisted = await persistAnalysisSummary(pool, computed!, {
            now: new Date(fixture.exportedAt),
          });
          expect(persisted).toBe('listo');
          const stored = await pool.query<{ status: string; calculator_version: number }>(
            `SELECT status, calculator_version FROM analysis_trip_summaries WHERE trip_id = $1`,
            [fixture.trip.id],
          );
          expect(stored.rows[0]?.status).toBe('listo');
          expect(stored.rows[0]?.calculator_version).toBe(computed!.calculatorVersion);
        }
      });
    });
  },
);
