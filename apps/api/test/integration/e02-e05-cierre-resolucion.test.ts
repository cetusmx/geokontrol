import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Pool, PoolClient } from 'pg';
import { ERROR_CODES } from '@geokontrol/core';
import { closeTrip, type CloseTripResult } from '@geokontrol/telemetry';
import { SESSION_COOKIE_NAME } from '../../src/auth/session.js';
import { withTransaction } from '../../src/db.js';
import { processFieldDeliveryEvent, SyncItemError } from '../../src/deliveries/events.js';
import {
  TEST_DB_URL,
  addDeliveryStop,
  addStopEntry,
  createIntegrationEnvironment,
  createOperator,
  createSessionUser,
  createTrip,
  createUnitWithDevice,
  ensureCompanyCenter,
  type IntegrationEnvironment,
} from '../support/index.js';

function newUuidV7(): string {
  const bytes = crypto.randomBytes(16);
  const ms = BigInt(Date.now());
  bytes[0] = Number((ms >> 40n) & 0xffn);
  bytes[1] = Number((ms >> 32n) & 0xffn);
  bytes[2] = Number((ms >> 24n) & 0xffn);
  bytes[3] = Number((ms >> 16n) & 0xffn);
  bytes[4] = Number((ms >> 8n) & 0xffn);
  bytes[5] = Number(ms & 0xffn);
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x70;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

const UUID7_SAFE = (): string => newUuidV7();

function signature(id: string) {
  return {
    id,
    capturedAt: new Date().toISOString(),
    viewBoxWidth: 1000,
    viewBoxHeight: 400,
    strokes: [
      [
        [10.25, 20],
        [30.5, 40.75],
        [50, 60],
      ],
    ],
  };
}

function fieldEvent(
  id: string,
  tripId: string,
  orderId: string,
  signatureId: string,
) {
  return {
    id,
    tripId,
    orderId,
    signatureId,
    occurredAt: new Date().toISOString(),
    recipientName: 'Ana Torres',
    recipientRole: 'Encargada de obra',
    recipientNote: null,
    missingItemsNote: null,
  };
}

async function waitForBlockedLock(pool: Pool, timeoutMs = 8_000): Promise<void> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const res = await pool.query<{ total: number }>(
      `SELECT count(*)::int AS total FROM pg_locks WHERE NOT granted`,
    );
    if (Number(res.rows[0]?.total ?? 0) > 0) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error('Timed out waiting for a blocked PostgreSQL lock');
}

describe.skipIf(!TEST_DB_URL)(
  'PostgreSQL 18 integration - cierre automático seguro, resolución de abiertos y carreras (E02/E05)',
  () => {
    let env!: IntegrationEnvironment;
    let pool: Pool;
    let app: FastifyInstance;
    let supervisor: { userId: string; cookie: string };
    let dueno: { userId: string; cookie: string };
    let vendedor: { userId: string; cookie: string };
    let operatorId: string;
    let sequence = 0;

    beforeAll(async () => {
      env = await createIntegrationEnvironment();
      pool = env.pool;
      app = env.app;
      await ensureCompanyCenter(pool);
      supervisor = await createSessionUser(pool, {
        username: 'cr.supervisor',
        fullName: 'Supervisora Cierre',
        role: 'supervisor',
        password: 'CierreSupervisor123!',
      });
      dueno = await createSessionUser(pool, {
        username: 'cr.dueno',
        fullName: 'Dueño Cierre',
        role: 'dueno',
        password: 'CierreSupervisor123!',
      });
      vendedor = await createSessionUser(pool, {
        username: 'cr.vendedor',
        fullName: 'Vendedor Cierre',
        role: 'vendedor',
        password: 'CierreSupervisor123!',
      });
      operatorId = await createOperator(pool, 'Operador Cierre');
    }, 120_000);

    afterAll(async () => {
      await env?.close();
    }, 30_000);

    const supervisorCookies = () => ({ [SESSION_COOKIE_NAME]: supervisor.cookie });
    const vendorCookies = () => ({ [SESSION_COOKIE_NAME]: vendedor.cookie });

    const post = async (url: string, cookies: Record<string, string>, payload: unknown = {}) => {
      const res = await app.inject({ method: 'POST', url, cookies, payload: payload as Record<string, unknown> });
      return { statusCode: res.statusCode, body: res.json() as Record<string, unknown> };
    };

    async function newUnit(code?: string): Promise<string> {
      sequence += 1;
      const created = await createUnitWithDevice(pool, {
        code: code ?? `CR-${String(sequence).padStart(2, '0')}`,
      });
      return created.unitId;
    }

    async function makeTrip(options: {
      status?: 'asignado' | 'en_curso' | 'cerrado' | 'cancelado';
      withStop?: boolean;
      code?: string;
    } = {}): Promise<{
      tripId: string;
      unitId: string;
      stopId: string | null;
      orderId: string | null;
    }> {
      const status = options.status ?? 'en_curso';
      const unitId = await newUnit(options.code);
      const startedAt = new Date(Date.now() - 2 * 3_600_000);
      const tripId = await createTrip(pool, {
        unitId,
        operatorId,
        authorId: supervisor.userId,
        status: status === 'asignado' ? 'asignado' : 'en_curso',
        plannedDepartureAt: startedAt,
        plannedReturnAt: new Date(startedAt.getTime() + 3_600_000),
        startedAt: status === 'asignado' ? null : startedAt,
      });
      let stopId: string | null = null;
      let orderId: string | null = null;
      if (options.withStop !== false) {
        const stop = await addDeliveryStop(
          pool,
          tripId,
          1,
          { withOrder: true },
          { userId: supervisor.userId },
        );
        stopId = stop.stopId;
        orderId = stop.orderId;
      }
      if (status === 'cerrado') {
        await pool.query(
          `UPDATE trips
              SET status = 'cerrado', closed_at = now(), close_source = 'manual', closed_by = $2
            WHERE id = $1`,
          [tripId, supervisor.userId],
        );
      }
      if (status === 'cancelado') {
        await pool.query(
          `UPDATE trips
              SET status = 'cancelado', cancelled_at = now(), cancelled_by = $2
            WHERE id = $1`,
          [tripId, supervisor.userId],
        );
      }
      return { tripId, unitId, stopId, orderId };
    }

    async function requestCancellationRecord(orderId: string): Promise<void> {
      await pool.query(
        `UPDATE orders SET status = 'cancelacion_solicitada', updated_by = $2, updated_at = now()
          WHERE id = $1`,
        [orderId, supervisor.userId],
      );
      await pool.query(
        `INSERT INTO order_board_notices (
           order_id, notice_type, status, erp_folio_snapshot, customer_name_snapshot,
           reason, created_by
         )
         SELECT id, 'cancellation_requested', 'pending', erp_folio, customer_name_snapshot,
                'prueba integración', $2
           FROM orders WHERE id = $1`,
        [orderId, supervisor.userId],
      );
    }

    async function insertDeliveredEvent(
      tripId: string,
      stopId: string,
      orderId: string,
    ): Promise<void> {
      const photoId = crypto.randomUUID();
      const content = crypto.randomBytes(16);
      const sha = crypto.createHash('sha256').update(content).digest();
      await pool.query(
        `INSERT INTO delivery_document_photos (
           id, media_type, byte_size, sha256, content, uploaded_by
         ) VALUES ($1, 'image/jpeg', $2, $3, $4, $5)`,
        [photoId, content.length, sha, content, supervisor.userId],
      );
      await pool.query(
        `INSERT INTO delivery_events (
           id, order_id, trip_id, trip_stop_id, channel, evidence_type,
           occurred_at, received_at, photo_id, recorded_by_user_id
         ) VALUES ($1, $2, $3, $4, 'mostrador', 'foto_documento', now(), now(), $5, $6)`,
        [crypto.randomUUID(), orderId, tripId, stopId, photoId, supervisor.userId],
      );
    }

    async function newMobilePublication(tripId: string): Promise<{
      id: string;
      credentialId: string;
      clientId: string;
      publishedTripId: string;
    }> {
      const device = await pool.query<{ id: string }>(
        `INSERT INTO mobile_devices (alias, status, published_trip_id, published_at, created_by)
         VALUES ($1, 'vinculado', $2, now(), $3)
         RETURNING id`,
        [`Equipo ${crypto.randomUUID().slice(0, 6)}`, tripId, supervisor.userId],
      );
      const deviceId = device.rows[0]!.id;
      await pool.query(
        `INSERT INTO mobile_publications (mobile_device_id, trip_id)
         VALUES ($1, $2)`,
        [deviceId, tripId],
      );
      return {
        id: deviceId,
        credentialId: crypto.randomUUID(),
        clientId: crypto.randomUUID(),
        publishedTripId: tripId,
      };
    }

    async function captureFieldFor(
      client: PoolClient,
      device: Awaited<ReturnType<typeof newMobilePublication>>,
      tripId: string,
      orderId: string,
    ) {
      const sigId = UUID7_SAFE();
      const eventId = UUID7_SAFE();
      return processFieldDeliveryEvent(client, {
        device,
        clock: { serverNow: new Date(), clockOffsetMs: 0 },
        input: fieldEvent(eventId, tripId, orderId, sigId),
        signatureCandidates: new Map([[sigId, [signature(sigId)]]]),
      });
    }

    it('CONCLUDE_LAST_STOP: asignado se cancela/excluye y en_curso queda sin paradas sin reescribir plan y luego cierra', async () => {
      // Asignado: la última cancelación anula el viaje y excluye el veredicto.
      const assigned = await makeTrip({ status: 'asignado' });
      await requestCancellationRecord(assigned.orderId!);
      const concludedAssigned = await post(
        `/api/v1/dispatch/trips/${assigned.tripId}/conclude-cancellation`,
        supervisorCookies(),
        { orderId: assigned.orderId, reason: 'Se canceló la única parada' },
      );
      expect(concludedAssigned.statusCode, JSON.stringify(concludedAssigned.body)).toBe(200);
      const assignedDetail = concludedAssigned.body as {
        trip: { status: string };
        stops: unknown[];
      };
      expect(assignedDetail.trip.status).toBe('cancelado');
      expect(assignedDetail.stops).toHaveLength(0);
      const assignedVerdict = await pool.query<{ verdict: string; exclusion_reason: string }>(
        `SELECT verdict, exclusion_reason FROM trip_verdicts WHERE trip_id = $1`,
        [assigned.tripId],
      );
      expect(assignedVerdict.rows[0]).toMatchObject({
        verdict: 'excluido',
        exclusion_reason: 'cancelado',
      });

      // En curso: queda en_curso sin paradas y la ruta vigente no se versiona.
      const active = await makeTrip({ status: 'en_curso' });
      await requestCancellationRecord(active.orderId!);
      const routesBefore = await pool.query<{ version: number; is_current: boolean }>(
        `SELECT version, is_current FROM trip_planned_routes WHERE trip_id = $1 ORDER BY version`,
        [active.tripId],
      );
      const concludedActive = await post(
        `/api/v1/dispatch/trips/${active.tripId}/conclude-cancellation`,
        supervisorCookies(),
        { orderId: active.orderId },
      );
      expect(concludedActive.statusCode, JSON.stringify(concludedActive.body)).toBe(200);
      const activeDetail = concludedActive.body as {
        trip: { status: string };
        stops: unknown[];
        resolvableOrders: unknown[];
      };
      expect(activeDetail.trip.status).toBe('en_curso');
      expect(activeDetail.stops).toHaveLength(0);
      expect(activeDetail.resolvableOrders).toEqual([]);
      const routesAfter = await pool.query<{ version: number; is_current: boolean }>(
        `SELECT version, is_current FROM trip_planned_routes WHERE trip_id = $1 ORDER BY version`,
        [active.tripId],
      );
      expect(routesAfter.rows).toEqual(routesBefore.rows);
      const notice = await pool.query<{ status: string }>(
        `SELECT status FROM order_board_notices WHERE order_id = $1 ORDER BY created_at DESC LIMIT 1`,
        [active.orderId],
      );
      expect(notice.rows[0]?.status).toBe('resolved');

      // Luego se puede cerrar manualmente (sin paradas, sin pendientes).
      const closed = await post(
        `/api/v1/dispatch/trips/${active.tripId}/close`,
        supervisorCookies(),
        { reason: 'Cierre tras concluir la última cancelación' },
      );
      expect(closed.statusCode, JSON.stringify(closed.body)).toBe(200);
      expect((closed.body as { trip: { status: string } }).trip.status).toBe('cerrado');

      // Otro viaje en curso que queda sin paradas también puede cerrarse automáticamente.
      const auto = await makeTrip({ status: 'en_curso' });
      await requestCancellationRecord(auto.orderId!);
      const autoConcluded = await post(
        `/api/v1/dispatch/trips/${auto.tripId}/conclude-cancellation`,
        supervisorCookies(),
        { orderId: auto.orderId },
      );
      expect(autoConcluded.statusCode, JSON.stringify(autoConcluded.body)).toBe(200);
      const autoResult = await withTransaction(pool, (client) =>
        closeTrip(client, {
          tripId: auto.tripId,
          closeSource: 'automatico',
          closedAt: new Date(),
        }),
      );
      expect(autoResult).toMatchObject({ closed: true, skippedReason: null });
    });

    it('GUARD: el vendedor no puede solicitar cancelación en viaje cerrado/cancelado o pedido entregado', async () => {
      const closedTrip = await makeTrip({ status: 'cerrado' });
      const closedRes = await post(
        `/api/v1/orders/${closedTrip.orderId}/request-cancellation`,
        vendorCookies(),
        { reason: 'Intento' },
      );
      expect(closedRes.statusCode).toBe(409);
      expect(closedRes.body.code).toBe(ERROR_CODES.ORDER_CANCELLATION_TRIP_NOT_OPEN);
      expect(
        (
          await pool.query<{ status: string }>(`SELECT status FROM orders WHERE id = $1`, [
            closedTrip.orderId,
          ])
        ).rows[0]!.status,
      ).toBe('asignado');
      expect(
        (
          await pool.query<{ total: number }>(
            `SELECT count(*)::int AS total FROM order_board_notices WHERE order_id = $1`,
            [closedTrip.orderId],
          )
        ).rows[0]!.total,
      ).toBe(0);

      const cancelledTrip = await makeTrip({ status: 'cancelado' });
      const cancelledRes = await post(
        `/api/v1/orders/${cancelledTrip.orderId}/request-cancellation`,
        vendorCookies(),
        {},
      );
      expect(cancelledRes.statusCode).toBe(409);
      expect(cancelledRes.body.code).toBe(ERROR_CODES.ORDER_CANCELLATION_TRIP_NOT_OPEN);

      const deliveredTrip = await makeTrip({ status: 'en_curso' });
      await insertDeliveredEvent(
        deliveredTrip.tripId,
        deliveredTrip.stopId!,
        deliveredTrip.orderId!,
      );
      const deliveredRes = await post(
        `/api/v1/orders/${deliveredTrip.orderId}/request-cancellation`,
        vendorCookies(),
        {},
      );
      expect(deliveredRes.statusCode).toBe(409);
      expect(deliveredRes.body.code).toBe(ERROR_CODES.ORDER_CANCELLATION_TRIP_NOT_OPEN);
      expect(
        (
          await pool.query<{ total: number }>(
            `SELECT count(*)::int AS total FROM order_board_notices WHERE order_id = $1`,
            [deliveredTrip.orderId],
          )
        ).rows[0]!.total,
      ).toBe(0);
    });

    it('A1 auto: no cierra si falta evento de entrega; queda en_curso y abre cierre_sugerido una vez', async () => {
      const trip = await makeTrip({ status: 'en_curso' });
      await addStopEntry(
        pool,
        trip.unitId,
        trip.tripId,
        trip.stopId!,
        new Date(Date.now() - 30 * 60_000),
      );
      const first = await withTransaction(pool, (client) =>
        closeTrip(client, {
          tripId: trip.tripId,
          closeSource: 'automatico',
          closedAt: new Date(),
        }),
      );
      expect(first).toMatchObject({
        closed: false,
        skippedReason: 'incomplete_delivery',
        verdict: null,
      });
      const tripAfter = await pool.query<{ status: string }>(
        `SELECT status FROM trips WHERE id = $1`,
        [trip.tripId],
      );
      expect(tripAfter.rows[0]!.status).toBe('en_curso');
      const verdict = await pool.query(`SELECT 1 FROM trip_verdicts WHERE trip_id = $1`, [
        trip.tripId,
      ]);
      expect(verdict.rows).toHaveLength(0);
      const alerts = await pool.query<{ detail: Record<string, unknown> }>(
        `SELECT detail FROM alerts
          WHERE type = 'cierre_sugerido' AND status = 'activa' AND trip_id = $1`,
        [trip.tripId],
      );
      expect(alerts.rows).toHaveLength(1);
      expect(alerts.rows[0]!.detail).toMatchObject({
        reason: 'incomplete_delivery',
        openOrderCount: 1,
      });

      // Reintento idempotente: no duplica la sugerencia.
      const retry = await withTransaction(pool, (client) =>
        closeTrip(client, {
          tripId: trip.tripId,
          closeSource: 'automatico',
          closedAt: new Date(),
        }),
      );
      expect(retry).toMatchObject({ closed: false, skippedReason: 'incomplete_delivery' });
      const alertsRetry = await pool.query(
        `SELECT 1 FROM alerts
          WHERE type = 'cierre_sugerido' AND trip_id = $1`,
        [trip.tripId],
      );
      expect(alertsRetry.rows).toHaveLength(1);
    });

    it('MANUAL_PENDING_CANCEL: el cierre manual rechaza 409 con folios y concluir primero sin cambios', async () => {
      const trip = await makeTrip({ status: 'en_curso' });
      await requestCancellationRecord(trip.orderId!);
      const res = await post(`/api/v1/dispatch/trips/${trip.tripId}/close`, supervisorCookies(), {
        reason: 'Intento',
      });
      expect(res.statusCode).toBe(409);
      expect(res.body.code).toBe(ERROR_CODES.TRIP_HAS_PENDING_CANCELLATIONS);
      const folio = await pool.query<{ erp_folio: string }>(
        `SELECT erp_folio FROM orders WHERE id = $1`,
        [trip.orderId],
      );
      expect(String(res.body.message)).toContain(folio.rows[0]!.erp_folio);
      expect(String(res.body.message)).toMatch(/concluir primero/i);
      const after = await pool.query<{ status: string; closed_at: Date | null }>(
        `SELECT status, closed_at FROM trips WHERE id = $1`,
        [trip.tripId],
      );
      expect(after.rows[0]).toMatchObject({ status: 'en_curso', closed_at: null });
      const events = await pool.query(
        `SELECT 1 FROM dispatch_events
          WHERE entity_id = $1 AND event_type = 'trip_closed'`,
        [trip.tripId],
      );
      expect(events.rows).toHaveLength(0);
    });

    it('B1: resuelve con dos destinos, conserva historia, audita y bloquea captura/reasignación', async () => {
      const trip = await makeTrip({ status: 'cerrado', withStop: false });
      // Tres pedidos: asignado, cancelación solicitada y entregado histórico.
      const stops = await Promise.all([
        addDeliveryStop(pool, trip.tripId, 1, { withOrder: true }, { userId: supervisor.userId }),
        addDeliveryStop(pool, trip.tripId, 2, { withOrder: true }, { userId: supervisor.userId }),
        addDeliveryStop(pool, trip.tripId, 3, { withOrder: true }, { userId: supervisor.userId }),
      ]);
      const [openOrder, requestedOrder, deliveredOrder] = stops;
      await requestCancellationRecord(requestedOrder.orderId!);
      await insertDeliveredEvent(trip.tripId, deliveredOrder.stopId, deliveredOrder.orderId!);

      const before = await app.inject({
        method: 'GET',
        url: `/api/v1/dispatch/trips/${trip.tripId}`,
        cookies: supervisorCookies(),
      });
      expect(before.statusCode).toBe(200);
      const beforeDetail = before.json() as {
        resolvableOrders: Array<{ orderId: string; erpFolio: string; effect: string }>;
      };
      expect(beforeDetail.resolvableOrders).toHaveLength(2);
      const effectsBefore = new Map(
        beforeDetail.resolvableOrders.map((row) => [row.orderId, row.effect]),
      );
      expect(effectsBefore.get(openOrder.orderId!)).toBe('capturado');
      expect(effectsBefore.get(requestedOrder.orderId!)).toBe('cancelado');

      const resolved = await post(
        `/api/v1/dispatch/trips/${trip.tripId}/resolve-open-orders`,
        supervisorCookies(),
        { reason: 'Dependencia cerrada' },
      );
      expect(resolved.statusCode, JSON.stringify(resolved.body)).toBe(200);
      const body = resolved.body as {
        resolvedOrders: Array<{ orderId: string; effect: string }>;
        trip: { resolvableOrders: unknown[] };
      };
      expect(body.resolvedOrders).toHaveLength(2);
      const effectsAfter = new Map(
        body.resolvedOrders.map((row) => [row.orderId, row.effect]),
      );
      expect(effectsAfter.get(openOrder.orderId!)).toBe('capturado');
      expect(effectsAfter.get(requestedOrder.orderId!)).toBe('cancelado');
      expect(body.trip.resolvableOrders).toEqual([]);

      const statuses = await pool.query<{ id: string; status: string }>(
        `SELECT id, status FROM orders WHERE id = ANY($1::uuid[])`,
        [[openOrder.orderId, requestedOrder.orderId, deliveredOrder.orderId]],
      );
      const byId = new Map(statuses.rows.map((row) => [row.id, row.status]));
      expect(byId.get(openOrder.orderId!)).toBe('capturado');
      expect(byId.get(requestedOrder.orderId!)).toBe('cancelado');
      // El pedido entregado con cancelación pendiente no se toca.
      expect(byId.get(deliveredOrder.orderId!)).toBe('asignado');

      // El resumen de elegibles de mostrador ya no cuenta los liberados.
      const opDate = await pool.query<{ operational_date: string }>(
        `SELECT operational_date::text AS operational_date FROM trips WHERE id = $1`,
        [trip.tripId],
      );
      const eligible = await app.inject({
        method: 'GET',
        url: `/api/v1/deliveries/counter/eligible-trips?from=${opDate.rows[0]!.operational_date}&to=${opDate.rows[0]!.operational_date}`,
        cookies: supervisorCookies(),
      });
      expect(eligible.statusCode).toBe(200);
      const eligibleTrip = (
        eligible.json() as {
          items: Array<{
            trip: { tripId: string; deliveryOrderCount: number };
            orders: unknown[];
          }>;
        }
      ).items.find((item) => item.trip.tripId === trip.tripId);
      expect(eligibleTrip).toBeTruthy();
      expect(eligibleTrip!.orders).toHaveLength(1);
      expect(eligibleTrip!.trip.deliveryOrderCount).toBe(1);

      const notice = await pool.query<{ status: string; resolved_by: string | null }>(
        `SELECT status, resolved_by FROM order_board_notices WHERE order_id = $1`,
        [requestedOrder.orderId],
      );
      expect(notice.rows[0]).toMatchObject({ status: 'resolved', resolved_by: supervisor.userId });

      const links = await pool.query<{
        order_id: string;
        released_at: Date | null;
        released_by: string | null;
        release_reason: string | null;
      }>(
        `SELECT order_id, released_at, released_by, release_reason
           FROM trip_stop_orders
          WHERE trip_stop_id = ANY($1::uuid[])`,
        [stops.map((stop) => stop.stopId)],
      );
      expect(links.rows).toHaveLength(3);
      const released = links.rows.filter((row) => row.released_at !== null);
      expect(released.map((row) => row.order_id).sort()).toEqual(
        [openOrder.orderId, requestedOrder.orderId].sort(),
      );
      for (const link of released) {
        expect(link.released_by).toBe(supervisor.userId);
        expect(link.release_reason).toBe('Dependencia cerrada');
      }
      const untouched = links.rows.find((row) => row.order_id === deliveredOrder.orderId)!;
      expect(untouched.released_at).toBeNull();

      const audit = await pool.query<{ order_id: string; payload: Record<string, unknown> }>(
        `SELECT order_id, payload FROM order_audit_events
          WHERE event_type = 'released_from_closed_trip'
            AND order_id = ANY($1::uuid[])`,
        [[openOrder.orderId, requestedOrder.orderId, deliveredOrder.orderId]],
      );
      expect(audit.rows).toHaveLength(2);
      const dispatch = await pool.query<{ event_type: string; author_id: string }>(
        `SELECT event_type, author_id FROM dispatch_events
          WHERE entity_id = $1 AND event_type = 'open_orders_resolved'`,
        [trip.tripId],
      );
      expect(dispatch.rows).toHaveLength(1);
      expect(dispatch.rows[0]!.author_id).toBe(supervisor.userId);

      // La captura en el viaje viejo se rechaza; el pedido capturado puede
      // reasignarse a un viaje nuevo y entregarse ahí.
      const oldDevice = await newMobilePublication(trip.tripId);
      const oldClient = await pool.connect();
      try {
        await oldClient.query('BEGIN');
        await expect(
          captureFieldFor(oldClient, oldDevice, trip.tripId, openOrder.orderId!),
        ).rejects.toMatchObject({ code: ERROR_CODES.DELIVERY_ORDER_NOT_IN_TRIP });
        await oldClient.query('ROLLBACK');
      } finally {
        oldClient.release();
      }

      // Reasignación directa a un viaje nuevo en curso.
      const newTrip = await makeTrip({ status: 'en_curso', withStop: false });
      const newStop = await pool.query<{ id: string }>(
        `INSERT INTO trip_stops (trip_id, sequence, stop_type, label, lat, lng, service_minutes)
         VALUES ($1, 1, 'entrega', 'Parada reasignada', 21.12, -101.67, 15)
         RETURNING id`,
        [newTrip.tripId],
      );
      await pool.query(
        `INSERT INTO trip_stop_orders (trip_stop_id, order_id) VALUES ($1, $2)`,
        [newStop.rows[0]!.id, openOrder.orderId],
      );
      await pool.query(
        `UPDATE orders SET status = 'asignado' WHERE id = $1`,
        [openOrder.orderId],
      );
      const newDevice = await newMobilePublication(newTrip.tripId);
      const newClient = await pool.connect();
      try {
        await newClient.query('BEGIN');
        const captured = await captureFieldFor(
          newClient,
          newDevice,
          newTrip.tripId,
          openOrder.orderId!,
        );
        expect(captured).toMatchObject({ status: 'sincronizado', duplicate: false });
        await newClient.query('COMMIT');
      } finally {
        newClient.release();
      }
      const delivered = await pool.query<{ trip_id: string }>(
        `SELECT trip_id FROM delivery_events WHERE order_id = $1`,
        [openOrder.orderId],
      );
      expect(delivered.rows[0]?.trip_id).toBe(newTrip.tripId);

      // Sin pedidos elegibles, un segundo intento responde 409 sin cambios.
      const emptyTrip = await makeTrip({ status: 'cerrado' });
      await insertDeliveredEvent(emptyTrip.tripId, emptyTrip.stopId!, emptyTrip.orderId!);
      const empty = await post(
        `/api/v1/dispatch/trips/${emptyTrip.tripId}/resolve-open-orders`,
        supervisorCookies(),
        {},
      );
      expect(empty.statusCode).toBe(409);
      expect(empty.body.code).toBe(ERROR_CODES.TRIP_NOT_RESOLVABLE);
      const notClosed = await makeTrip({ status: 'en_curso' });
      const stateRes = await post(
        `/api/v1/dispatch/trips/${notClosed.tripId}/resolve-open-orders`,
        supervisorCookies(),
        {},
      );
      expect(stateRes.statusCode).toBe(409);
      expect(stateRes.body.code).toBe(ERROR_CODES.TRIP_NOT_RESOLVABLE);
      const forbidden = await app.inject({
        method: 'POST',
        url: `/api/v1/dispatch/trips/${notClosed.tripId}/resolve-open-orders`,
        cookies: { [SESSION_COOKIE_NAME]: dueno.cookie },
        payload: {},
      });
      expect(forbidden.statusCode).toBe(403);
    });

    it('SANEAMIENTO: pedido con entrega y cancelación solicitada en viaje cerrado queda intacto y la consulta lo reporta', async () => {
      const trip = await makeTrip({ status: 'cerrado' });
      await requestCancellationRecord(trip.orderId!);
      await insertDeliveredEvent(trip.tripId, trip.stopId!, trip.orderId!);

      const resolved = await post(
        `/api/v1/dispatch/trips/${trip.tripId}/resolve-open-orders`,
        supervisorCookies(),
        { reason: 'Intento de saneamiento' },
      );
      expect(resolved.statusCode, JSON.stringify(resolved.body)).toBe(409);
      expect(resolved.body.code).toBe(ERROR_CODES.TRIP_NOT_RESOLVABLE);

      const order = await pool.query<{ status: string }>(
        `SELECT status FROM orders WHERE id = $1`,
        [trip.orderId],
      );
      expect(order.rows[0]?.status).toBe('cancelacion_solicitada');
      const notice = await pool.query<{
        status: string;
        resolved_by: string | null;
        resolved_at: Date | null;
      }>(
        `SELECT status, resolved_by, resolved_at FROM order_board_notices
          WHERE order_id = $1 AND notice_type = 'cancellation_requested'`,
        [trip.orderId],
      );
      expect(notice.rows[0]).toMatchObject({
        status: 'pending',
        resolved_by: null,
        resolved_at: null,
      });
      const link = await pool.query<{ released_at: Date | null }>(
        `SELECT released_at FROM trip_stop_orders
          WHERE trip_stop_id = $1 AND order_id = $2`,
        [trip.stopId, trip.orderId],
      );
      expect(link.rows[0]?.released_at).toBeNull();
      const audit = await pool.query(
        `SELECT 1 FROM order_audit_events
          WHERE order_id = $1 AND event_type = 'released_from_closed_trip'`,
        [trip.orderId],
      );
      expect(audit.rows).toHaveLength(0);

      // La consulta read-only de saneamiento marca el renglón como NO accionable.
      const diagnosticSql = readFileSync(
        new URL(
          '../../../../infra/diagnostics/cancelacion_solicitada_viaje_cerrado.sql',
          import.meta.url,
        ),
        'utf8',
      );
      const diagnostic = await pool.query<{
        trip_id: string;
        order_id: string;
        order_status: string;
        has_delivery_event: boolean;
        notice_status: string | null;
      }>(diagnosticSql);
      const row = diagnostic.rows.find(
        (candidate) =>
          candidate.trip_id === trip.tripId && candidate.order_id === trip.orderId,
      );
      expect(row).toMatchObject({
        order_status: 'cancelacion_solicitada',
        has_delivery_event: true,
        notice_status: 'pending',
      });
    });

    it('RACE CLOSE_VS_CONCLUDE: el cierre manual espera a la conclusión y nunca cierra con pendiente', async () => {
      const trip = await makeTrip({ status: 'en_curso' });
      await requestCancellationRecord(trip.orderId!);
      const conclusion = await pool.connect();
      let closePromise: ReturnType<typeof app.inject> | null = null;
      try {
        // Dos conexiones: la conclusión mantiene el lock del viaje; el cierre
        // manual entra por la otra conexión y espera. Al confirmar la
        // conclusión, el cierre relee el estado real y no deja pendientes.
        await conclusion.query('BEGIN');
        await conclusion.query(`SELECT id FROM trips WHERE id = $1 FOR UPDATE`, [trip.tripId]);
        closePromise = app.inject({
          method: 'POST',
          url: `/api/v1/dispatch/trips/${trip.tripId}/close`,
          cookies: supervisorCookies(),
          payload: {},
        });
        await waitForBlockedLock(pool);
        await conclusion.query(
          `UPDATE orders
              SET status = 'cancelado', cancelled_by = $2, cancelled_at = now(),
                  updated_by = $2, updated_at = now()
            WHERE id = $1`,
          [trip.orderId, supervisor.userId],
        );
        await conclusion.query(
          `UPDATE order_board_notices
              SET status = 'resolved', resolved_by = $2, resolved_at = now()
            WHERE order_id = $1 AND status = 'pending'`,
          [trip.orderId, supervisor.userId],
        );
        await conclusion.query(`DELETE FROM trip_stops WHERE trip_id = $1`, [trip.tripId]);
        await conclusion.query(
          `INSERT INTO dispatch_events (entity_type, entity_id, event_type, payload, author_id)
           VALUES ('trip', $1, 'cancellation_concluded', $2::jsonb, $3)`,
          [
            trip.tripId,
            JSON.stringify({ orderId: trip.orderId, tripCancelled: false }),
            supervisor.userId,
          ],
        );
        await conclusion.query('COMMIT');
      } catch (error) {
        await conclusion.query('ROLLBACK').catch(() => undefined);
        if (closePromise) await closePromise.catch(() => undefined);
        throw error;
      } finally {
        conclusion.release();
      }

      const closeRes = await closePromise!;
      expect(closeRes.statusCode, closeRes.body).toBe(200);
      expect((closeRes.json() as { trip: { status: string } }).trip.status).toBe('cerrado');
      const pending = await pool.query<{ total: number }>(
        `SELECT count(*)::int AS total
           FROM orders o
           JOIN trip_stop_orders tso ON tso.order_id = o.id
           JOIN trip_stops ts ON ts.id = tso.trip_stop_id
          WHERE ts.trip_id = $1 AND o.status = 'cancelacion_solicitada'`,
        [trip.tripId],
      );
      expect(pending.rows[0]!.total).toBe(0);
    });

    it('RACE RESOLVE_VS_CAPTURE: si la captura gana, la resolución no libera ni concluye el pedido', async () => {
      const trip = await makeTrip({ status: 'cerrado' });
      const device = await newMobilePublication(trip.tripId);
      const client = await pool.connect();
      let resolverPromise: ReturnType<typeof app.inject> | null = null;
      try {
        await client.query('BEGIN');
        const capture = await captureFieldFor(client, device, trip.tripId, trip.orderId!);
        expect(capture).toMatchObject({ status: 'sincronizado', duplicate: false });

        // Con la transacción de captura abierta (locks del viaje/pedido), la
        // resolución entra por la otra conexión y queda esperando.
        resolverPromise = app.inject({
          method: 'POST',
          url: `/api/v1/dispatch/trips/${trip.tripId}/resolve-open-orders`,
          cookies: supervisorCookies(),
          payload: { reason: 'Carrera' },
        });
        await waitForBlockedLock(pool);
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        if (resolverPromise) await resolverPromise.catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }

      const resolved = await resolverPromise!;
      expect(resolved.statusCode).toBe(409);
      expect((resolved.json() as { code: string }).code).toBe(ERROR_CODES.TRIP_NOT_RESOLVABLE);
      const order = await pool.query<{ status: string }>(
        `SELECT status FROM orders WHERE id = $1`,
        [trip.orderId],
      );
      expect(order.rows[0]!.status).toBe('asignado');
      const link = await pool.query<{ released_at: Date | null }>(
        `SELECT tso.released_at
           FROM trip_stop_orders tso
           JOIN trip_stops ts ON ts.id = tso.trip_stop_id
          WHERE ts.trip_id = $1 AND tso.order_id = $2`,
        [trip.tripId, trip.orderId],
      );
      expect(link.rows[0]!.released_at).toBeNull();
      const events = await pool.query(
        `SELECT 1 FROM delivery_events WHERE order_id = $1 AND trip_id = $2`,
        [trip.orderId, trip.tripId],
      );
      expect(events.rows).toHaveLength(1);
      const audit = await pool.query(
        `SELECT 1 FROM order_audit_events
          WHERE order_id = $1 AND event_type = 'released_from_closed_trip'`,
        [trip.orderId],
      );
      expect(audit.rows).toHaveLength(0);
    });

    it('RACE AUTO_CLOSE_VS_REQUEST: no cierra con la cancelación solicitada creada en la carrera', async () => {
      const trip = await makeTrip({ status: 'en_curso' });
      await addStopEntry(
        pool,
        trip.unitId,
        trip.tripId,
        trip.stopId!,
        new Date(Date.now() - 20 * 60_000),
      );

      const requester = await pool.connect();
      let autoPromise: Promise<CloseTripResult> | null = null;
      try {
        await requester.query('BEGIN');
        // La solicitud del vendedor bloquea el pedido; el cierre automático ya
        // tomó el viaje y espera este mismo pedido en orden determinista.
        await requester.query(
          `UPDATE orders
              SET status = 'cancelacion_solicitada', updated_by = $2, updated_at = now()
            WHERE id = $1`,
          [trip.orderId, vendedor.userId],
        );
        await requester.query(
          `INSERT INTO order_board_notices (
             order_id, notice_type, status, erp_folio_snapshot, customer_name_snapshot,
             reason, created_by
           )
           SELECT id, 'cancellation_requested', 'pending', erp_folio, customer_name_snapshot,
                  'carrera', $2
             FROM orders WHERE id = $1`,
          [trip.orderId, vendedor.userId],
        );

        autoPromise = withTransaction(pool, (client) =>
          closeTrip(client, {
            tripId: trip.tripId,
            closeSource: 'automatico',
            closedAt: new Date(),
          }),
        );
        await waitForBlockedLock(pool);
        await requester.query('COMMIT');
      } catch (error) {
        await requester.query('ROLLBACK').catch(() => undefined);
        if (autoPromise) await autoPromise.catch(() => undefined);
        throw error;
      } finally {
        requester.release();
      }

      const autoResult = await autoPromise!;
      expect(autoResult).toMatchObject({
        closed: false,
        skippedReason: 'incomplete_delivery',
        verdict: null,
      });
      const tripRow = await pool.query<{ status: string }>(
        `SELECT status FROM trips WHERE id = $1`,
        [trip.tripId],
      );
      expect(tripRow.rows[0]!.status).toBe('en_curso');
      const orderRow = await pool.query<{ status: string }>(
        `SELECT status FROM orders WHERE id = $1`,
        [trip.orderId],
      );
      expect(orderRow.rows[0]!.status).toBe('cancelacion_solicitada');
      const suggestions = await pool.query<{ detail: Record<string, unknown> }>(
        `SELECT detail FROM alerts
          WHERE type = 'cierre_sugerido' AND status = 'activa' AND trip_id = $1`,
        [trip.tripId],
      );
      expect(suggestions.rows).toHaveLength(1);
      const verdict = await pool.query(`SELECT 1 FROM trip_verdicts WHERE trip_id = $1`, [
        trip.tripId,
      ]);
      expect(verdict.rows).toHaveLength(0);
      const events = await pool.query(
        `SELECT 1 FROM dispatch_events WHERE entity_id = $1 AND event_type = 'trip_closed'`,
        [trip.tripId],
      );
      expect(events.rows).toHaveLength(0);
    });

    it('RACE AUTO_CLOSE_VS_REQUEST (evento): si la entrega se crea en la carrera, el cierre ve el evento', async () => {
      const trip = await makeTrip({ status: 'en_curso' });
      await addStopEntry(
        pool,
        trip.unitId,
        trip.tripId,
        trip.stopId!,
        new Date(Date.now() - 20 * 60_000),
      );
      const device = await newMobilePublication(trip.tripId);

      const capturer = await pool.connect();
      let autoPromise: Promise<CloseTripResult> | null = null;
      try {
        await capturer.query('BEGIN');
        await captureFieldFor(capturer, device, trip.tripId, trip.orderId!);
        autoPromise = withTransaction(pool, (client) =>
          closeTrip(client, {
            tripId: trip.tripId,
            closeSource: 'automatico',
            closedAt: new Date(),
          }),
        );
        await waitForBlockedLock(pool);
        await capturer.query('COMMIT');
      } catch (error) {
        await capturer.query('ROLLBACK').catch(() => undefined);
        if (autoPromise) await autoPromise.catch(() => undefined);
        throw error;
      } finally {
        capturer.release();
      }

      const autoResult = await autoPromise!;
      expect(autoResult).toMatchObject({ closed: true, skippedReason: null });
      const events = await pool.query(
        `SELECT 1 FROM delivery_events WHERE order_id = $1 AND trip_id = $2`,
        [trip.orderId, trip.tripId],
      );
      expect(events.rows).toHaveLength(1);
    });
  },
);
