import crypto from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { SESSION_COOKIE_NAME } from '../../src/auth/session.js';
import { getTodayInTimezone } from '@geokontrol/core';
import {
  BASE_ADMIN,
  TEST_DB_URL,
  createIntegrationEnvironment,
  loginAs,
  parseSetCookieValue,
  seedBaseAdmin,
  type IntegrationEnvironment,
} from '../support/index.js';

function validationRouteOsrmResponse(): Response {
  return new Response(
    JSON.stringify({
      code: 'Ok',
      routes: [
        {
          duration: 1800,
          distance: 24600,
          geometry: {
            type: 'LineString',
            coordinates: [
              [-101.62184, 21.10421],
              [-101.65, 21.11],
              [-101.6833, 21.1167],
            ],
          },
        },
      ],
      waypoints: [{ distance: 8 }, { distance: 35 }],
    }),
    { status: 200 },
  );
}

async function planOsrmResponse(url: string): Promise<Response> {
  const isTrip = url.includes('/trip/v1/driving/');
  const path = url.split('/driving/')[1]!.split('?')[0]!;
  const coordinateCount = path.split(';').length;
  // Dos coordenadas corresponden a validate-pin (centro → destino), no a un plan.
  if (coordinateCount === 2) {
    return validationRouteOsrmResponse();
  }
  const legCount = isTrip ? coordinateCount : coordinateCount - 1;
  const legs = Array.from({ length: legCount }, () => ({ duration: 600, distance: 9000 }));
  const geometry = {
    type: 'LineString',
    coordinates: [
      [-101.62184, 21.10421],
      [-101.5, 21.5],
      [-101.41, 21.61],
    ],
  };
  if (isTrip) {
    const stopCount = coordinateCount - 1;
    const waypoints = [{ waypoint_index: 0 }];
    for (let index = 0; index < stopCount; index += 1) {
      waypoints.push({ waypoint_index: stopCount - index });
    }
    return new Response(
      JSON.stringify({
        code: 'Ok',
        trips: [{ duration: legCount * 600, distance: legCount * 9000, geometry, legs }],
        waypoints,
      }),
      { status: 200 },
    );
  }
  return new Response(
    JSON.stringify({
      code: 'Ok',
      routes: [{ duration: legCount * 600, distance: legCount * 9000, geometry, legs }],
      waypoints: Array.from({ length: coordinateCount }, () => ({ distance: 6 })),
    }),
    { status: 200 },
  );
}

describe.skipIf(!TEST_DB_URL)('PostgreSQL 18 integration & concurrency suite — E02 despacho', () => {
  let env!: IntegrationEnvironment;
  let pool: Pool;
  let app: FastifyInstance;

  beforeAll(async () => {
    env = await createIntegrationEnvironment();
    pool = env.pool;
    app = env.app;
  }, 120_000);

  beforeEach(async () => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      // Base desechable del suite: se limpian todas las filas de auth, comercial
      // y despacho creadas por esta suite. dispatch_events es append-only; solo
      // se desactiva su trigger de DELETE durante la limpieza y se reactiva
      // antes del COMMIT (un fallo hace ROLLBACK y conserva el estado previo).
      await client.query('ALTER TABLE dispatch_events DISABLE TRIGGER dispatch_events_immutable');
      const tables = [
        'alerts',
        'trip_stop_orders',
        'trip_stops',
        'trip_assistants',
        'trip_planned_routes',
        'dispatch_events',
        'order_audit_events',
        'order_board_notices',
        'trips',
        'dispatch_reservations',
        'orders',
        'operational_incidents',
        'dispatch_shipments',
        'delivery_points',
        'customers',
        'osrm_validations',
        'fuel_stations',
        'warehouses',
        'assistants',
        'operators',
        'units',
        'sessions',
        'company_settings',
        'geofences',
        'users',
      ];
      for (const table of tables) {
        await client.query(`DELETE FROM ${table}`);
      }
      await client.query('ALTER TABLE dispatch_events ENABLE TRIGGER dispatch_events_immutable');
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
    const triggerState = await pool.query<{ tgenabled: string }>(
      "SELECT tgenabled FROM pg_trigger WHERE tgname = 'dispatch_events_immutable'",
    );
    expect(triggerState.rows[0]?.tgenabled).toBe('O');
    env.osrmMockHandler = async () => validationRouteOsrmResponse();
  });

  afterAll(async () => {
    await env?.close();
  }, 30_000);

  const seedAdminAndCompany = async (): Promise<string> => {
    await seedBaseAdmin(pool);
    const adminCookie = await loginAs(app, BASE_ADMIN.username, BASE_ADMIN.password);
    const setCompany = await app.inject({
      method: 'PUT',
      url: '/api/v1/admin/company',
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      payload: {
        legalName: 'Materiales SA',
        tradeName: 'Matriz',
        addressText: 'Blvd 1',
        distCenterLat: 21.10421,
        distCenterLng: -101.62184,
      },
    });
    expect(setCompany.statusCode).toBe(200);
    return adminCookie;
  };

  const createRoleUser = async (
    adminCookie: string,
    username: string,
    role: 'supervisor' | 'dueno' | 'vendedor',
    options: { fullName?: string; temporaryPassword?: string; finalPassword?: string } = {},
  ): Promise<string> => {
    const temporaryPassword = options.temporaryPassword ?? 'TempDispatch123!';
    const finalPassword = options.finalPassword ?? 'DispatchFinal123!';
    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/users',
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      payload: {
        username,
        fullName: options.fullName ?? username,
        role,
        temporaryPassword,
      },
    });
    expect(created.statusCode).toBe(201);
    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { username, password: temporaryPassword },
    });
    expect(loginRes.statusCode).toBe(200);
    const cookie = parseSetCookieValue(loginRes.headers['set-cookie']);
    const changed = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/change-password',
      cookies: { [SESSION_COOKIE_NAME]: cookie },
      payload: { currentPassword: temporaryPassword, newPassword: finalPassword },
    });
    expect(changed.statusCode).toBe(200);
    return cookie;
  };

  const createTestOrder = async (
    vendorCookie: string,
    folio: string,
    coords: { lat: number; lng: number },
    options: {
      date?: string;
      addressText?: string;
      contactPhone?: string;
      deliveryWindowText?: string;
      customerName?: string;
    } = {},
  ) => {
    const validation = await app.inject({
      method: 'POST',
      url: '/api/v1/orders/validate-pin',
      cookies: { [SESSION_COOKIE_NAME]: vendorCookie },
      payload: coords,
    });
    expect(validation.statusCode).toBe(200);
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/orders',
      cookies: { [SESSION_COOKIE_NAME]: vendorCookie },
      payload: {
        erpFolio: folio,
        probableDeliveryDate:
          options.date ?? getTodayInTimezone('America/Mexico_City'),
        customerName: options.customerName ?? `Cliente ${folio}`,
        deliveryAddressText: options.addressText ?? `Calle ${folio} 100`,
        contactPhone: options.contactPhone ?? '477 555 1122',
        deliveryWindowText: options.deliveryWindowText ?? '09:00 a 14:00',
        lat: coords.lat,
        lng: coords.lng,
        validationId: validation.json().validationId,
      },
    });
    expect(res.statusCode).toBe(201);
    return res.json().order as { id: string; customerId: string; deliveryPointId: string };
  };

  const shipmentFor = async (orderId: string): Promise<string> => {
    const res = await pool.query<{ shipment_id: string | null }>(
      'SELECT shipment_id FROM orders WHERE id = $1',
      [orderId],
    );
    const shipmentId = res.rows[0]?.shipment_id;
    if (!shipmentId) {
      throw new Error(`El pedido ${orderId} no tiene shipment_id materializado.`);
    }
    return shipmentId;
  };

  it('supports E02-S1 shipment grouping by coordinate, unique pin index, merge, and reservation/trip fixtures on PostgreSQL 18', async () => {
    env.osrmMockHandler = async () => validationRouteOsrmResponse();
    const adminCookie = await seedAdminAndCompany();
    const supervisorCookie = await createRoleUser(adminCookie, 's.dispatch', 'supervisor');
    const duenoCookie = await createRoleUser(adminCookie, 'd.dispatch', 'dueno');
    const vendorCookie = await createRoleUser(adminCookie, 'v.dispatch', 'vendedor');

    const todayMx = getTodayInTimezone('America/Mexico_City');
    const yesterdayMx = getTodayInTimezone(
      'America/Mexico_City',
      new Date(Date.now() - 86_400_000),
    );

    const createOrder = (
      folio: string,
      coords: { lat: number; lng: number },
      date = todayMx,
    ) => createTestOrder(vendorCookie, folio, coords, { date });

    const shared = { lat: 21.11, lng: -101.63 };
    const o1 = await createOrder('DSP-1', shared);
    const o2 = await createOrder('DSP-2', shared);
    const nearby = await createOrder('DSP-3', { lat: 21.1101, lng: -101.63 });
    const far = await createOrder('DSP-4', { lat: 21.25, lng: -101.75 });
    const overdueOrder = await createOrder('DSP-5', { lat: 21.35, lng: -101.85 });
    await pool.query('UPDATE orders SET probable_delivery_date = $2::date WHERE id = $1', [
      overdueOrder.id,
      yesterdayMx,
    ]);
    const cancelledOrder = await createOrder('DSP-6', { lat: 21.45, lng: -101.95 });
    await pool.query(`UPDATE orders SET status = 'cancelado' WHERE id = $1`, [cancelledOrder.id]);

    // Vendedor no puede leer el despacho.
    const vendorList = await app.inject({
      method: 'GET',
      url: '/api/v1/dispatch/shipments',
      cookies: { [SESSION_COOKIE_NAME]: vendorCookie },
    });
    expect(vendorList.statusCode).toBe(403);

    const listRes = await app.inject({
      method: 'GET',
      url: '/api/v1/dispatch/shipments',
      cookies: { [SESSION_COOKIE_NAME]: supervisorCookie },
    });
    expect(listRes.statusCode).toBe(200);
    const list = listRes.json() as {
      items: Array<{
        id: string;
        orderCount: number;
        customerCount: number;
        orderIds: string[];
        jointDelivery: boolean;
        earliestDeliveryDate: string;
      }>;
      overdue: Array<{ id: string; orderIds: string[]; earliestDeliveryDate: string }>;
      suggestedPairs: Array<{ aShipmentId: string; bShipmentId: string; distanceMeters: number }>;
      counts: { today: number; upcoming: number; overdue: number };
    };

    const ownerList = await app.inject({
      method: 'GET',
      url: '/api/v1/dispatch/shipments',
      cookies: { [SESSION_COOKIE_NAME]: duenoCookie },
    });
    expect(ownerList.statusCode).toBe(200);

    const sharedShipment = list.items.find((item) => item.orderIds.includes(o1.id))!;
    expect(sharedShipment).toBeDefined();
    expect(sharedShipment.orderCount).toBe(2);
    expect(sharedShipment.customerCount).toBe(2);
    expect(sharedShipment.orderIds.sort()).toEqual([o1.id, o2.id].sort());
    expect(sharedShipment.earliestDeliveryDate).toBe(todayMx);

    expect(list.overdue).toHaveLength(1);
    expect(list.overdue[0]!.orderIds).toEqual([overdueOrder.id]);
    expect(list.counts.overdue).toBe(1);

    // Los pedidos cancelados nunca se materializan.
    const cancelledRow = await pool.query<{ shipment_id: string | null }>(
      'SELECT shipment_id FROM orders WHERE id = $1',
      [cancelledOrder.id],
    );
    expect(cancelledRow.rows[0]!.shipment_id).toBeNull();

    // El índice único (lat, lng) es la garantía de AD-20.
    const sharedRow = await pool.query<{ lat: string; lng: string }>(
      'SELECT lat, lng FROM dispatch_shipments WHERE id = $1',
      [sharedShipment.id],
    );
    await expect(
      pool.query('INSERT INTO dispatch_shipments (lat, lng) VALUES ($1, $2)', [
        sharedRow.rows[0]!.lat,
        sharedRow.rows[0]!.lng,
      ]),
    ).rejects.toMatchObject({ code: '23505' });

    // El par a 30 m se propone, no se une.
    const nearbyShipmentId = (
      await pool.query<{ shipment_id: string }>('SELECT shipment_id FROM orders WHERE id = $1', [
        nearby.id,
      ])
    ).rows[0]!.shipment_id;
    expect(nearbyShipmentId).not.toBe(sharedShipment.id);
    expect(
      list.suggestedPairs.some(
        (pair) =>
          (pair.aShipmentId === sharedShipment.id && pair.bShipmentId === nearbyShipmentId) ||
          (pair.bShipmentId === sharedShipment.id && pair.aShipmentId === nearbyShipmentId),
      ),
    ).toBe(true);

    // Ruta efímera: no escribe validaciones ni incidentes.
    const validationsBefore = await pool.query<{ count: string }>(
      'SELECT count(*)::text AS count FROM osrm_validations',
    );
    const routeRes = await app.inject({
      method: 'GET',
      url: `/api/v1/dispatch/shipments/${sharedShipment.id}/route`,
      cookies: { [SESSION_COOKIE_NAME]: supervisorCookie },
    });
    expect(routeRes.statusCode).toBe(200);
    expect(routeRes.json().outcome).toBe('ruta_disponible');
    expect(routeRes.json().durationSeconds).toBe(1800);
    expect(routeRes.json().geometry).toHaveLength(3);
    const validationsAfter = await pool.query<{ count: string }>(
      'SELECT count(*)::text AS count FROM osrm_validations',
    );
    expect(validationsAfter.rows[0]!.count).toBe(validationsBefore.rows[0]!.count);

    // Dos aperturas simultáneas: la materialización no duplica el envío ni deja
    // pedidos huérfanos, porque la coordenada es la identidad (AD-20, E02-REQ-05).
    const raceOrder = await createOrder('DSP-7', { lat: 21.52, lng: -101.42 });
    const [openA, openB] = await Promise.all([
      app.inject({
        method: 'GET',
        url: '/api/v1/dispatch/shipments',
        cookies: { [SESSION_COOKIE_NAME]: supervisorCookie },
      }),
      app.inject({
        method: 'GET',
        url: '/api/v1/dispatch/shipments',
        cookies: { [SESSION_COOKIE_NAME]: duenoCookie },
      }),
    ]);
    expect(openA.statusCode).toBe(200);
    expect(openB.statusCode).toBe(200);
    const raceShipment = await pool.query<{ shipment_id: string | null }>(
      'SELECT shipment_id FROM orders WHERE id = $1',
      [raceOrder.id],
    );
    expect(raceShipment.rows[0]!.shipment_id).not.toBeNull();
    const raceShipmentCount = await pool.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM dispatch_shipments WHERE lat = $1 AND lng = $2',
      [21.52, -101.42],
    );
    expect(raceShipmentCount.rows[0]!.count).toBe(1);
    const orphanOrders = await pool.query<{ count: number }>(
      "SELECT count(*)::int AS count FROM orders WHERE status = 'capturado' AND shipment_id IS NULL",
    );
    expect(orphanOrders.rows[0]!.count).toBe(0);

    // Fusión real: pedidos al conservado, sobrante eliminado y bitácora con autor.
    const mergeRes = await app.inject({
      method: 'POST',
      url: `/api/v1/dispatch/shipments/${sharedShipment.id}/merge`,
      cookies: { [SESSION_COOKIE_NAME]: supervisorCookie },
      payload: { targetShipmentId: nearbyShipmentId },
    });
    expect(mergeRes.statusCode).toBe(200);
    expect(mergeRes.json().mergedShipmentIds).toEqual([nearbyShipmentId]);
    expect(mergeRes.json().shipment.orderCount).toBe(3);
    expect(mergeRes.json().shipment.customerCount).toBe(3);

    const absorbedOrders = await pool.query<{ count: string }>(
      'SELECT count(*)::text AS count FROM orders WHERE shipment_id = $1',
      [nearbyShipmentId],
    );
    expect(absorbedOrders.rows[0]!.count).toBe('0');
    const absorbedShipment = await pool.query<{ count: string }>(
      'SELECT count(*)::text AS count FROM dispatch_shipments WHERE id = $1',
      [nearbyShipmentId],
    );
    expect(absorbedShipment.rows[0]!.count).toBe('0');
    const mergedEvent = await pool.query<{
      event_type: string;
      entity_id: string;
      author_id: string;
      payload: { absorbedShipmentId: string };
    }>(
      `SELECT event_type, entity_id, author_id, payload
       FROM dispatch_events
       WHERE entity_type = 'shipment' AND entity_id = $1`,
      [sharedShipment.id],
    );
    expect(mergedEvent.rows).toHaveLength(1);
    expect(mergedEvent.rows[0]!.event_type).toBe('shipment_merged');
    expect(mergedEvent.rows[0]!.payload.absorbedShipmentId).toBe(nearbyShipmentId);

    // Fusionar pines lejanos se rechaza sin mover pedidos.
    const farShipmentId = (
      await pool.query<{ shipment_id: string }>('SELECT shipment_id FROM orders WHERE id = $1', [
        far.id,
      ])
    ).rows[0]!.shipment_id;
    const tooFar = await app.inject({
      method: 'POST',
      url: `/api/v1/dispatch/shipments/${sharedShipment.id}/merge`,
      cookies: { [SESSION_COOKIE_NAME]: supervisorCookie },
      payload: { targetShipmentId: farShipmentId },
    });
    expect(tooFar.statusCode).toBe(409);
    expect(tooFar.json().code).toBe('SHIPMENT_MERGE_TOO_FAR');
    const farOrders = await pool.query<{ count: string }>(
      'SELECT count(*)::text AS count FROM orders WHERE shipment_id = $1',
      [farShipmentId],
    );
    expect(farOrders.rows[0]!.count).toBe('1');

    // Fixture de reserva ajena: bloquea la fusión.
    const duenoRow = await pool.query<{ id: string }>(
      `SELECT id FROM users WHERE lower(username) = 'd.dispatch'`,
    );
    await pool.query(
      `INSERT INTO dispatch_reservations (shipment_id, draft_id, supervisor_id, expires_at, last_action_at)
       VALUES ($1, uuidv7(), $2, now() + interval '10 minutes', now())`,
      [farShipmentId, duenoRow.rows[0]!.id],
    );
    const reservedMerge = await app.inject({
      method: 'POST',
      url: `/api/v1/dispatch/shipments/${sharedShipment.id}/merge`,
      cookies: { [SESSION_COOKIE_NAME]: supervisorCookie },
      payload: { targetShipmentId: farShipmentId },
    });
    expect(reservedMerge.statusCode).toBe(409);
    expect(reservedMerge.json().code).toBe('SHIPMENT_RESERVED');
    await pool.query('DELETE FROM dispatch_reservations WHERE shipment_id = $1', [farShipmentId]);

    // Fixture de pedido `asignado`: bloquea la fusión con otro envío a 30 m.
    const tripOrder = await createOrder('DSP-7', { lat: 21.1101, lng: -101.63 });
    await app.inject({
      method: 'GET',
      url: '/api/v1/dispatch/shipments',
      cookies: { [SESSION_COOKIE_NAME]: supervisorCookie },
    });
    const tripShipmentRes = await pool.query<{ shipment_id: string }>(
      'SELECT shipment_id FROM orders WHERE id = $1',
      [tripOrder.id],
    );
    await pool.query(`UPDATE orders SET status = 'asignado' WHERE id = $1`, [tripOrder.id]);
    const tripMerge = await app.inject({
      method: 'POST',
      url: `/api/v1/dispatch/shipments/${sharedShipment.id}/merge`,
      cookies: { [SESSION_COOKIE_NAME]: supervisorCookie },
      payload: { targetShipmentId: tripShipmentRes.rows[0]!.shipment_id },
    });
    expect(tripMerge.statusCode).toBe(409);
    expect(tripMerge.json().code).toBe('SHIPMENT_MERGE_DIFFERENT_TRIP');
  }, 60_000);

  it('supports E02-S2 trip assembly: folio, unit index, double save, cancelled order and audit on PostgreSQL 18', async () => {
    const adminCookie = await seedAdminAndCompany();
    const userOptions = {
      fullName: 'Usuario de viajes',
      temporaryPassword: 'TempTrips123!',
      finalPassword: 'TripsFinal123!',
    };
    const supervisorCookie = await createRoleUser(
      adminCookie,
      's.trips',
      'supervisor',
      userOptions,
    );
    const duenoCookie = await createRoleUser(adminCookie, 'd.trips', 'dueno', userOptions);
    const vendorCookie = await createRoleUser(adminCookie, 'v.trips', 'vendedor', userOptions);

    const supervisorRow = await pool.query<{ id: string }>(
      `SELECT id FROM users WHERE lower(username) = 's.trips'`,
    );
    const supervisorId = supervisorRow.rows[0]!.id;
    const today = getTodayInTimezone('America/Mexico_City');

    const createOrder = (folio: string, coords: { lat: number; lng: number }) =>
      createTestOrder(vendorCookie, folio, coords, { date: today });

    const tripA1 = await createOrder('TRP-1', { lat: 21.61, lng: -101.41 });
    const tripA2 = await createOrder('TRP-2', { lat: 21.62, lng: -101.42 });
    const tripB = await createOrder('TRP-3', { lat: 21.63, lng: -101.43 });
    const tripC = await createOrder('TRP-4', { lat: 21.64, lng: -101.44 });

    const materialize = await app.inject({
      method: 'GET',
      url: '/api/v1/dispatch/shipments',
      cookies: { [SESSION_COOKIE_NAME]: supervisorCookie },
    });
    expect(materialize.statusCode).toBe(200);

    const shipmentA1 = await shipmentFor(tripA1.id);
    const shipmentA2 = await shipmentFor(tripA2.id);
    const shipmentB = await shipmentFor(tripB.id);
    const shipmentC = await shipmentFor(tripC.id);
    expect(new Set([shipmentA1, shipmentA2, shipmentB, shipmentC]).size).toBe(4);

    const unitOne = (
      await pool.query<{ id: string }>(`INSERT INTO units (code) VALUES ('TRIP-01') RETURNING id`)
    ).rows[0]!.id;
    const unitTwo = (
      await pool.query<{ id: string }>(`INSERT INTO units (code) VALUES ('TRIP-02') RETURNING id`)
    ).rows[0]!.id;
    const unitThree = (
      await pool.query<{ id: string }>(`INSERT INTO units (code) VALUES ('TRIP-03') RETURNING id`)
    ).rows[0]!.id;
    const operatorOne = (
      await pool.query<{ id: string }>(
        `INSERT INTO operators (full_name) VALUES ('Operador Uno') RETURNING id`,
      )
    ).rows[0]!.id;

    // /trip devuelve las paradas en orden inverso: el pivote nunca se fija primero.
    env.osrmMockHandler = planOsrmResponse;

    const reserve = async (draftId: string, shipmentIds: string[]) => {
      const res = await app.inject({
        method: 'POST',
        url: `/api/v1/dispatch/drafts/${draftId}/reservations`,
        cookies: { [SESSION_COOKIE_NAME]: supervisorCookie },
        payload: { shipmentIds },
      });
      expect(res.statusCode).toBe(200);
      return res.json() as {
        reservations: Array<{ mine: boolean; expiresAt: string }>;
        conflicts: unknown[];
      };
    };

    const draftA = crypto.randomUUID();
    const reservedA = await reserve(draftA, [shipmentA1, shipmentA2]);
    expect(reservedA.reservations).toHaveLength(2);
    expect(reservedA.reservations.every((reservation) => reservation.mine)).toBe(true);

    // Salida fija del día operativo: no debe cruzar la medianoche local.
    const departureAt = new Date(`${today}T12:00:00-06:00`).toISOString();
    const planRes = await app.inject({
      method: 'POST',
      url: `/api/v1/dispatch/drafts/${draftA}/plan`,
      cookies: { [SESSION_COOKIE_NAME]: supervisorCookie },
      payload: {
        departureAt,
        orderMode: 'propuesto',
        pivotShipmentId: shipmentA1,
        stops: [
          { clientId: 's-1', stopType: 'entrega', shipmentIds: [shipmentA1] },
          { clientId: 's-2', stopType: 'entrega', shipmentIds: [shipmentA2] },
        ],
      },
    });
    expect(planRes.statusCode).toBe(200);
    const plan = planRes.json() as {
      stops: Array<{ clientId: string; sequence: number; etaAt: string }>;
      route: { totalDurationSeconds: number; serviceSeconds: number; legs: unknown[] };
      returnAt: string;
    };
    expect(plan.stops.map((stop) => stop.clientId)).toEqual(['s-2', 's-1']);
    expect(plan.route.legs).toHaveLength(3);
    expect(plan.route.serviceSeconds).toBe(1800);
    expect(plan.route.totalDurationSeconds).toBe(3 * 600 + 1800);

    const saveTrip = (body: Record<string, unknown>) =>
      app.inject({
        method: 'POST',
        url: '/api/v1/dispatch/trips',
        cookies: { [SESSION_COOKIE_NAME]: supervisorCookie },
        payload: body,
      });

    const savedA = await saveTrip({
      draftId: draftA,
      departureAt,
      orderMode: 'propuesto',
      pivotShipmentId: shipmentA1,
      unitId: unitOne,
      operatorId: operatorOne,
      stops: [
        { clientId: 's-1', stopType: 'entrega', shipmentIds: [shipmentA1] },
        { clientId: 's-2', stopType: 'entrega', shipmentIds: [shipmentA2] },
      ],
    });
    expect(savedA.statusCode).toBe(201);
    const detailA = savedA.json() as {
      trip: { id: string; tripNumber: number; status: string; totalDurationSeconds: number };
      stops: Array<{ sequence: number; etaAt: string | null; serviceMinutes: number }>;
      plannedRoute: { legs: unknown[]; geometry: unknown[]; orderMode: string };
      auditEvents: Array<{ eventType: string }>;
    };
    expect(detailA.trip.tripNumber).toBe(1);
    expect(detailA.trip.status).toBe('asignado');
    expect(detailA.stops.map((stop) => stop.sequence)).toEqual([1, 2]);
    expect(detailA.stops.every((stop) => stop.etaAt !== null)).toBe(true);
    expect(detailA.stops[0]!.serviceMinutes).toBe(15);
    expect(detailA.plannedRoute.geometry.length).toBe(3);
    expect(detailA.plannedRoute.legs).toHaveLength(3);
    expect(detailA.plannedRoute.orderMode).toBe('propuesto');
    expect(detailA.auditEvents.map((event) => event.eventType)).toEqual(['trip_created']);

    // Ruta v1 persistida en su propia tabla, con geometría de corredor.
    const routeRow = await pool.query<{
      version: number;
      is_current: boolean;
      osrm_service: string;
      services: number;
      geometry: unknown;
      legs: unknown;
    }>(
      `SELECT version, is_current, osrm_service, service_seconds AS services, geometry, legs
       FROM trip_planned_routes WHERE trip_id = $1`,
      [detailA.trip.id],
    );
    expect(routeRow.rows).toHaveLength(1);
    expect(routeRow.rows[0]!.version).toBe(1);
    expect(routeRow.rows[0]!.osrm_service).toBe('trip');
    expect(routeRow.rows[0]!.geometry).toHaveLength(3);
    expect(routeRow.rows[0]!.legs).toHaveLength(3);

    // Pedidos asignados con evento auditado por autor y hora.
    const assignedRes = await pool.query<{ status: string; shipment_id: string }>(
      'SELECT status, shipment_id FROM orders WHERE id = ANY($1::uuid[])',
      [[tripA1.id, tripA2.id]],
    );
    expect(assignedRes.rows.every((row) => row.status === 'asignado')).toBe(true);
    const auditRes = await pool.query<{
      event_type: string;
      author_id: string;
      payload: { tripNumber: number };
    }>(
      `SELECT event_type, author_id, payload
       FROM order_audit_events
       WHERE order_id = ANY($1::uuid[])
         AND event_type = 'assigned'`,
      [[tripA1.id, tripA2.id]],
    );
    expect(auditRes.rows).toHaveLength(2);
    expect(auditRes.rows.every((row) => row.event_type === 'assigned')).toBe(true);
    expect(auditRes.rows.every((row) => row.author_id === supervisorId)).toBe(true);
    expect(auditRes.rows.every((row) => row.payload.tripNumber === 1)).toBe(true);

    // Detalle consultable por el dueño, con paradas, orden, ruta y horas.
    const readDetail = await app.inject({
      method: 'GET',
      url: `/api/v1/dispatch/trips/${detailA.trip.id}`,
      cookies: { [SESSION_COOKIE_NAME]: duenoCookie },
    });
    expect(readDetail.statusCode).toBe(200);
    expect(readDetail.json().stops).toHaveLength(2);
    expect(readDetail.json().plannedRoute.legs).toHaveLength(3);

    // Escribir el viaje sigue siendo exclusivo del supervisor.
    const vendorSave = await app.inject({
      method: 'POST',
      url: '/api/v1/dispatch/trips',
      cookies: { [SESSION_COOKIE_NAME]: vendorCookie },
      payload: {
        draftId: draftA,
        departureAt,
        orderMode: 'manual',
        unitId: unitOne,
        operatorId: operatorOne,
        stops: [{ clientId: 's-1', stopType: 'entrega', shipmentIds: [shipmentA1] }],
      },
    });
    expect(vendorSave.statusCode).toBe(403);

    // Unidad con viaje abierto: el índice parcial único responde con su folio.
    const draftB = crypto.randomUUID();
    await reserve(draftB, [shipmentB]);
    const busy = await saveTrip({
      draftId: draftB,
      departureAt,
      orderMode: 'manual',
      unitId: unitOne,
      operatorId: operatorOne,
      stops: [{ clientId: 's-1', stopType: 'entrega', shipmentIds: [shipmentB] }],
    });
    expect(busy.statusCode).toBe(409);
    expect(busy.json().code).toBe('TRIP_UNIT_BUSY');
    expect(busy.json().fields).toMatchObject({
      unitCode: ['TRIP-01'],
      conflictTripNumber: ['V-01'],
    });

    // Folio consecutivo por fecha: el segundo viaje es V-02. El operador ya va
    // en V-01, así que se confirma explícitamente (E02-REQ-40).
    const savedB = await saveTrip({
      draftId: draftB,
      departureAt,
      orderMode: 'manual',
      unitId: unitTwo,
      operatorId: operatorOne,
      confirmOperatorBusy: true,
      stops: [{ clientId: 's-1', stopType: 'entrega', shipmentIds: [shipmentB] }],
    });
    expect(savedB.statusCode).toBe(201);
    expect(savedB.json().trip.tripNumber).toBe(2);

    // Doble guardado del mismo armado: sin segundo viaje ni reservas activas.
    const doubleSave = await saveTrip({
      draftId: draftA,
      departureAt,
      orderMode: 'propuesto',
      unitId: unitOne,
      operatorId: operatorOne,
      stops: [
        { clientId: 's-1', stopType: 'entrega', shipmentIds: [shipmentA1] },
        { clientId: 's-2', stopType: 'entrega', shipmentIds: [shipmentA2] },
      ],
    });
    expect(doubleSave.statusCode).toBe(409);
    expect(doubleSave.json().code).toBe('DRAFT_EXPIRED');

    const tripsCount = await pool.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM trips',
    );
    expect(tripsCount.rows[0]!.count).toBe(2);
    const routeCount = await pool.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM trip_planned_routes WHERE trip_id = $1',
      [detailA.trip.id],
    );
    expect(routeCount.rows[0]!.count).toBe(1);
    const activeReservations = await pool.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM dispatch_reservations WHERE released_at IS NULL AND expires_at > now()',
    );
    expect(activeReservations.rows[0]!.count).toBe(0);

    // Pedido cancelado durante el armado: nada se guarda.
    const draftC = crypto.randomUUID();
    await reserve(draftC, [shipmentC]);
    await pool.query(`UPDATE orders SET status = 'cancelado' WHERE shipment_id = $1`, [shipmentC]);
    const changed = await saveTrip({
      draftId: draftC,
      departureAt,
      orderMode: 'manual',
      unitId: unitThree,
      operatorId: operatorOne,
      stops: [{ clientId: 's-1', stopType: 'entrega', shipmentIds: [shipmentC] }],
    });
    expect(changed.statusCode).toBe(409);
    expect(changed.json().code).toBe('SHIPMENT_CHANGED');
    const tripsAfterChanged = await pool.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM trips',
    );
    expect(tripsAfterChanged.rows[0]!.count).toBe(2);
    const emptyStops = await pool.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM trip_stops WHERE trip_id NOT IN (SELECT id FROM trips)',
    );
    expect(emptyStops.rows[0]!.count).toBe(0);
  }, 60_000);

  it('supports E02-S3 crew, confirmed busy operator and unit release on PostgreSQL 18', async () => {
    env.osrmMockHandler = planOsrmResponse;
    const adminCookie = await seedAdminAndCompany();
    const userOptions = {
      fullName: 'Usuario de tripulación',
      temporaryPassword: 'TempCrew123!',
      finalPassword: 'CrewFinal123!',
    };
    const supervisorCookie = await createRoleUser(adminCookie, 's.crew', 'supervisor', userOptions);
    const duenoCookie = await createRoleUser(adminCookie, 'd.crew', 'dueno', userOptions);
    const vendorCookie = await createRoleUser(adminCookie, 'v.crew', 'vendedor', userOptions);
    const supervisorRow = await pool.query<{ id: string }>(
      `SELECT id FROM users WHERE lower(username) = 's.crew'`,
    );
    const supervisorId = supervisorRow.rows[0]!.id;
    const today = getTodayInTimezone('America/Mexico_City');

    const createOrder = (folio: string, coords: { lat: number; lng: number }) =>
      createTestOrder(vendorCookie, folio, coords, { date: today });
    // Salida fija del día operativo: no debe cruzar la medianoche local.
    const departureAt = new Date(`${today}T12:00:00-06:00`).toISOString();
    const reserve = async (draftId: string, shipmentIds: string[]) => {
      const res = await app.inject({
        method: 'POST',
        url: `/api/v1/dispatch/drafts/${draftId}/reservations`,
        cookies: { [SESSION_COOKIE_NAME]: supervisorCookie },
        payload: { shipmentIds },
      });
      expect(res.statusCode).toBe(200);
    };
    const saveTrip = (body: Record<string, unknown>) =>
      app.inject({
        method: 'POST',
        url: '/api/v1/dispatch/trips',
        cookies: { [SESSION_COOKIE_NAME]: supervisorCookie },
        payload: body,
      });

    // Dos viajes abiertos semilla reproducen los folios V-01/V-02 previos a E02-S3
    // y dejan a Operador Uno ocupado para probar TRIP_OPERATOR_BUSY.
    const unitOne = (
      await pool.query<{ id: string }>(`INSERT INTO units (code) VALUES ('TRIP-01') RETURNING id`)
    ).rows[0]!.id;
    const unitTwo = (
      await pool.query<{ id: string }>(`INSERT INTO units (code) VALUES ('TRIP-02') RETURNING id`)
    ).rows[0]!.id;
    const unitThree = (
      await pool.query<{ id: string }>(`INSERT INTO units (code) VALUES ('TRIP-03') RETURNING id`)
    ).rows[0]!.id;
    const operatorOne = (
      await pool.query<{ id: string }>(
        `INSERT INTO operators (full_name) VALUES ('Operador Uno') RETURNING id`,
      )
    ).rows[0]!.id;
    const seedOrderOne = await createOrder('TRP-SEED-1', { lat: 21.69, lng: -101.49 });
    const seedOrderTwo = await createOrder('TRP-SEED-2', { lat: 21.7, lng: -101.5 });
    const seedMaterialize = await app.inject({
      method: 'GET',
      url: '/api/v1/dispatch/shipments',
      cookies: { [SESSION_COOKIE_NAME]: supervisorCookie },
    });
    expect(seedMaterialize.statusCode).toBe(200);
    const seedShipmentOne = await shipmentFor(seedOrderOne.id);
    const seedShipmentTwo = await shipmentFor(seedOrderTwo.id);
    const seedDraftOne = crypto.randomUUID();
    await reserve(seedDraftOne, [seedShipmentOne]);
    const seedTripOne = await saveTrip({
      draftId: seedDraftOne,
      departureAt,
      orderMode: 'manual',
      unitId: unitOne,
      operatorId: operatorOne,
      stops: [{ clientId: 's-1', stopType: 'entrega', shipmentIds: [seedShipmentOne] }],
    });
    expect(seedTripOne.statusCode, JSON.stringify(seedTripOne.json())).toBe(201);
    expect((seedTripOne.json() as { trip: { tripNumber: number } }).trip.tripNumber).toBe(1);
    const seedDraftTwo = crypto.randomUUID();
    await reserve(seedDraftTwo, [seedShipmentTwo]);
    const seedTripTwo = await saveTrip({
      draftId: seedDraftTwo,
      departureAt,
      orderMode: 'manual',
      unitId: unitTwo,
      operatorId: operatorOne,
      confirmOperatorBusy: true,
      stops: [{ clientId: 's-1', stopType: 'entrega', shipmentIds: [seedShipmentTwo] }],
    });
    expect(seedTripTwo.statusCode, JSON.stringify(seedTripTwo.json())).toBe(201);
    expect((seedTripTwo.json() as { trip: { tripNumber: number } }).trip.tripNumber).toBe(2);

    // ---------------------------------------------------------------
    // E02-S3: ayudantes, operador ocupado confirmado y unidad liberada
    // ---------------------------------------------------------------
    const assistantOne = (
      await pool.query<{ id: string }>(
        `INSERT INTO assistants (full_name) VALUES ('Jorge Salas') RETURNING id`,
      )
    ).rows[0]!.id;
    const assistantTwo = (
      await pool.query<{ id: string }>(
        `INSERT INTO assistants (full_name) VALUES ('Miriam Cruz') RETURNING id`,
      )
    ).rows[0]!.id;
    const unitFour = (
      await pool.query<{ id: string }>(`INSERT INTO units (code) VALUES ('TRIP-04') RETURNING id`)
    ).rows[0]!.id;
    const operatorTwo = (
      await pool.query<{ id: string }>(
        `INSERT INTO operators (full_name) VALUES ('Operador Dos') RETURNING id`,
      )
    ).rows[0]!.id;
    const operatorThree = (
      await pool.query<{ id: string }>(
        `INSERT INTO operators (full_name) VALUES ('Operador Tres') RETURNING id`,
      )
    ).rows[0]!.id;
    const operatorFour = (
      await pool.query<{ id: string }>(
        `INSERT INTO operators (full_name) VALUES ('Operador Cuatro') RETURNING id`,
      )
    ).rows[0]!.id;

    const crewOrder = await createOrder('TRP-5', { lat: 21.65, lng: -101.45 });
    const confirmOrder = await createOrder('TRP-6', { lat: 21.66, lng: -101.46 });
    const cancelReleaseOrder = await createOrder('TRP-7', { lat: 21.67, lng: -101.47 });
    const closeReleaseOrder = await createOrder('TRP-8', { lat: 21.68, lng: -101.48 });
    await app.inject({
      method: 'GET',
      url: '/api/v1/dispatch/shipments',
      cookies: { [SESSION_COOKIE_NAME]: supervisorCookie },
    });
    const crewShipment = await shipmentFor(crewOrder.id);
    const confirmShipment = await shipmentFor(confirmOrder.id);
    const cancelShipment = await shipmentFor(cancelReleaseOrder.id);
    const closeShipment = await shipmentFor(closeReleaseOrder.id);

    // Los ayudantes se guardan en el orden enviado, con posición 1..5.
    const draftCrew = crypto.randomUUID();
    await reserve(draftCrew, [crewShipment]);
    const savedCrew = await saveTrip({
      draftId: draftCrew,
      departureAt,
      orderMode: 'manual',
      unitId: unitThree,
      operatorId: operatorTwo,
      assistantIds: [assistantTwo, assistantOne],
      stops: [{ clientId: 's-1', stopType: 'entrega', shipmentIds: [crewShipment] }],
    });
    expect(savedCrew.statusCode).toBe(201);
    const crewDetail = savedCrew.json() as {
      trip: { id: string; tripNumber: number; assistantCount: number };
      crew: { assistants: Array<{ assistantId: string; fullName: string; position: number }> };
      stops: Array<{
        sequence: number;
        etaAt: string | null;
        orders: Array<{
          erpFolio: string;
          customerNameSnapshot: string;
          deliveryAddressSnapshot: string;
          contactPhone: string;
          deliveryWindowText: string;
        }>;
      }>;
    };
    expect(crewDetail.trip.tripNumber).toBe(3);
    expect(crewDetail.crew.assistants).toEqual([
      { assistantId: assistantTwo, fullName: 'Miriam Cruz', position: 1, isActive: true },
      { assistantId: assistantOne, fullName: 'Jorge Salas', position: 2, isActive: true },
    ]);
    expect(crewDetail.trip.assistantCount).toBe(2);
    const assistantRows = await pool.query<{ assistant_id: string; position: number }>(
      'SELECT assistant_id, position FROM trip_assistants WHERE trip_id = $1 ORDER BY position',
      [crewDetail.trip.id],
    );
    expect(assistantRows.rows.map((row) => row.assistant_id)).toEqual([
      assistantTwo,
      assistantOne,
    ]);
    expect(assistantRows.rows.map((row) => row.position)).toEqual([1, 2]);
    // E02-REQ-42: el detalle trae paradas, horas y datos de entrega por pedido.
    expect(crewDetail.stops[0]!.sequence).toBe(1);
    expect(crewDetail.stops[0]!.etaAt).not.toBeNull();
    expect(crewDetail.stops[0]!.orders[0]).toMatchObject({
      erpFolio: 'TRP-5',
      customerNameSnapshot: 'Cliente TRP-5',
      deliveryAddressSnapshot: 'Calle TRP-5 100',
      contactPhone: '477 555 1122',
      deliveryWindowText: '09:00 a 14:00',
    });

    // Operador ya en otro viaje abierto: sin confirmar se rechaza (E02-REQ-40).
    const draftConfirm = crypto.randomUUID();
    await reserve(draftConfirm, [confirmShipment]);
    const operatorBusy = await saveTrip({
      draftId: draftConfirm,
      departureAt,
      orderMode: 'manual',
      unitId: unitFour,
      operatorId: operatorOne,
      stops: [{ clientId: 's-1', stopType: 'entrega', shipmentIds: [confirmShipment] }],
    });
    expect(operatorBusy.statusCode).toBe(409);
    expect(operatorBusy.json().code).toBe('TRIP_OPERATOR_BUSY');
    expect(operatorBusy.json().fields).toMatchObject({
      operatorName: ['Operador Uno'],
      conflictTripNumber: ['V-01'],
    });
    const tripsAfterOperatorRejection = await pool.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM trips',
    );
    expect(tripsAfterOperatorRejection.rows[0]!.count).toBe(3);

    const confirmed = await saveTrip({
      draftId: draftConfirm,
      departureAt,
      orderMode: 'manual',
      unitId: unitFour,
      operatorId: operatorOne,
      confirmOperatorBusy: true,
      stops: [{ clientId: 's-1', stopType: 'entrega', shipmentIds: [confirmShipment] }],
    });
    expect(confirmed.statusCode).toBe(201);
    const confirmedTrip = confirmed.json() as {
      trip: { id: string; tripNumber: number };
    };
    expect(confirmedTrip.trip.tripNumber).toBe(4);
    const tripCreated = await pool.query<{
      payload: { operatorBusyConfirmed: boolean; conflictTripNumber: string | null };
      author_id: string;
      created_at: Date;
    }>(
      `SELECT payload, author_id, created_at
       FROM dispatch_events
       WHERE entity_type = 'trip'
         AND entity_id = $1
         AND event_type = 'trip_created'`,
      [confirmedTrip.trip.id],
    );
    expect(tripCreated.rows).toHaveLength(1);
    expect(tripCreated.rows[0]!.payload.operatorBusyConfirmed).toBe(true);
    expect(tripCreated.rows[0]!.payload.conflictTripNumber).toBe('V-01');
    expect(tripCreated.rows[0]!.author_id).toBe(supervisorId);
    expect(tripCreated.rows[0]!.created_at).toBeInstanceOf(Date);

    // La ocupación se lee antes de guardar y es solo del supervisor.
    const availabilityBusy = await app.inject({
      method: 'GET',
      url: `/api/v1/dispatch/crew-availability?unitId=${unitFour}`,
      cookies: { [SESSION_COOKIE_NAME]: supervisorCookie },
    });
    expect(availabilityBusy.statusCode).toBe(200);
    expect(availabilityBusy.json().unit).toMatchObject({ tripNumber: 4, status: 'asignado' });
    const availabilityDenied = await app.inject({
      method: 'GET',
      url: `/api/v1/dispatch/crew-availability?unitId=${unitFour}`,
      cookies: { [SESSION_COOKIE_NAME]: duenoCookie },
    });
    expect(availabilityDenied.statusCode).toBe(403);

    // Un viaje cancelado libera la unidad para otro viaje el mismo día.
    await pool.query(
      `UPDATE trips SET status = 'cancelado', cancelled_at = now(), cancelled_by = $2 WHERE id = $1`,
      [confirmedTrip.trip.id, supervisorId],
    );
    const availabilityCancelled = await app.inject({
      method: 'GET',
      url: `/api/v1/dispatch/crew-availability?unitId=${unitFour}`,
      cookies: { [SESSION_COOKIE_NAME]: supervisorCookie },
    });
    expect(availabilityCancelled.json().unit).toBeNull();

    const draftCancelRelease = crypto.randomUUID();
    await reserve(draftCancelRelease, [cancelShipment]);
    const afterCancel = await saveTrip({
      draftId: draftCancelRelease,
      departureAt,
      orderMode: 'manual',
      unitId: unitFour,
      operatorId: operatorThree,
      stops: [{ clientId: 's-1', stopType: 'entrega', shipmentIds: [cancelShipment] }],
    });
    expect(afterCancel.statusCode).toBe(201);
    const afterCancelTrip = afterCancel.json() as { trip: { id: string; tripNumber: number } };
    expect(afterCancelTrip.trip.tripNumber).toBe(5);

    // Un viaje cerrado también libera la unidad.
    await pool.query(
      `UPDATE trips SET status = 'cerrado', closed_at = now() WHERE id = $1`,
      [afterCancelTrip.trip.id],
    );
    const availabilityClosed = await app.inject({
      method: 'GET',
      url: `/api/v1/dispatch/crew-availability?unitId=${unitFour}`,
      cookies: { [SESSION_COOKIE_NAME]: supervisorCookie },
    });
    expect(availabilityClosed.json().unit).toBeNull();

    const draftCloseRelease = crypto.randomUUID();
    await reserve(draftCloseRelease, [closeShipment]);
    const afterClose = await saveTrip({
      draftId: draftCloseRelease,
      departureAt,
      orderMode: 'manual',
      unitId: unitFour,
      operatorId: operatorFour,
      stops: [{ clientId: 's-1', stopType: 'entrega', shipmentIds: [closeShipment] }],
    });
    expect(afterClose.statusCode).toBe(201);
    expect((afterClose.json() as { trip: { tripNumber: number } }).trip.tripNumber).toBe(6);

    // La migración 003 dejó las cinco tablas del viaje.
    const tables = await pool.query<{ table_name: string }>(
      `SELECT table_name
       FROM information_schema.tables
       WHERE table_schema = 'public'
         AND table_name = ANY($1::text[])`,
      [['trips', 'trip_assistants', 'trip_stops', 'trip_stop_orders', 'trip_planned_routes']],
    );
    expect(tables.rows.map((row) => row.table_name).sort()).toEqual([
      'trip_assistants',
      'trip_planned_routes',
      'trip_stop_orders',
      'trip_stops',
      'trips',
    ]);
  }, 60_000);

  it('supports E02-S4 special stops: fuel, meal and warehouse on PostgreSQL 18', async () => {
    const adminCookie = await seedAdminAndCompany();
    const userOptions = {
      fullName: 'Usuario de paradas especiales',
      temporaryPassword: 'TempSpecial123!',
      finalPassword: 'SpecialFinal123!',
    };
    const supervisorCookie = await createRoleUser(
      adminCookie,
      's.special',
      'supervisor',
      userOptions,
    );
    const vendorCookie = await createRoleUser(adminCookie, 'v.special', 'vendedor', userOptions);
    const today = getTodayInTimezone('America/Mexico_City');

    const createOrder = (folio: string, coords: { lat: number; lng: number }) =>
      createTestOrder(vendorCookie, folio, coords, { date: today });

    const deliveries = [
      await createOrder('SPC-1', { lat: 21.91, lng: -101.71 }),
      await createOrder('SPC-2', { lat: 21.92, lng: -101.72 }),
      await createOrder('SPC-3', { lat: 21.93, lng: -101.73 }),
    ];
    // El envío se materializa al leer el despacho (AD-20).
    const materialized = await app.inject({
      method: 'GET',
      url: '/api/v1/dispatch/shipments',
      cookies: { [SESSION_COOKIE_NAME]: supervisorCookie },
    });
    expect(materialized.statusCode).toBe(200);
    const shipments = [
      await shipmentFor(deliveries[0]!.id),
      await shipmentFor(deliveries[1]!.id),
      await shipmentFor(deliveries[2]!.id),
    ];
    expect(new Set(shipments).size).toBe(3);

    // Catálogo de paradas especiales: el tiempo de carga vive en el almacén
    // (E02-REQ-51).
    const fuelStation = (
      await pool.query<{ id: string }>(
        `INSERT INTO fuel_stations (name, lat, lng)
         VALUES ('Pemex Tula Norte', 21.05, -101.55) RETURNING id`,
      )
    ).rows[0]!.id;
    const warehouseThirty = (
      await pool.query<{ id: string }>(
        `INSERT INTO warehouses (name, lat, lng, loading_minutes)
         VALUES ('Almacén Norte', 21.02, -101.5, 30) RETURNING id`,
      )
    ).rows[0]!.id;
    const warehouseFortyFive = (
      await pool.query<{ id: string }>(
        `INSERT INTO warehouses (name, lat, lng, loading_minutes)
         VALUES ('Almacén Sur', 21.18, -101.42, 45) RETURNING id`,
      )
    ).rows[0]!.id;
    // El valor por defecto de la columna es 30 minutos.
    const warehouseDefault = (
      await pool.query<{ id: string; loading_minutes: number }>(
        `INSERT INTO warehouses (name, lat, lng)
         VALUES ('Almacén Centro', 21.06, -101.56) RETURNING id, loading_minutes`,
      )
    ).rows[0]!;
    expect(warehouseDefault.loading_minutes).toBe(30);

    const unitOne = (
      await pool.query<{ id: string }>(`INSERT INTO units (code) VALUES ('SPC-01') RETURNING id`)
    ).rows[0]!.id;
    const unitTwo = (
      await pool.query<{ id: string }>(`INSERT INTO units (code) VALUES ('SPC-02') RETURNING id`)
    ).rows[0]!.id;
    const operatorOne = (
      await pool.query<{ id: string }>(
        `INSERT INTO operators (full_name) VALUES ('Operador Especial Uno') RETURNING id`,
      )
    ).rows[0]!.id;
    const operatorTwo = (
      await pool.query<{ id: string }>(
        `INSERT INTO operators (full_name) VALUES ('Operador Especial Dos') RETURNING id`,
      )
    ).rows[0]!.id;

    let osrmCalls = 0;
    env.osrmMockHandler = async (url) => {
      osrmCalls += 1;
      return planOsrmResponse(url);
    };

    const plan = (body: Record<string, unknown>) =>
      app.inject({
        method: 'POST',
        url: `/api/v1/dispatch/drafts/${crypto.randomUUID()}/plan`,
        cookies: { [SESSION_COOKIE_NAME]: supervisorCookie },
        payload: body,
      });
    const saveTrip = (body: Record<string, unknown>) =>
      app.inject({
        method: 'POST',
        url: '/api/v1/dispatch/trips',
        cookies: { [SESSION_COOKIE_NAME]: supervisorCookie },
        payload: body,
      });
    const reserve = async (draftId: string, shipmentIds: string[]) => {
      const res = await app.inject({
        method: 'POST',
        url: `/api/v1/dispatch/drafts/${draftId}/reservations`,
        cookies: { [SESSION_COOKIE_NAME]: supervisorCookie },
        payload: { shipmentIds },
      });
      expect(res.statusCode).toBe(200);
    };

    const entrega = (clientId: string, shipmentId: string) => ({
      clientId,
      stopType: 'entrega',
      shipmentIds: [shipmentId],
    });
    const meal = { clientId: 's-meal', stopType: 'comida' };
    // Salida fija del día operativo: no debe cruzar la medianoche local.
    const departureAt = new Date(`${today}T12:00:00-06:00`).toISOString();

    // Una comida como única parada: sin ids de catálogo, sin pin y sin OSRM.
    const callsBeforeMealOnly = osrmCalls;
    const mealOnly = await plan({
      departureAt,
      orderMode: 'manual',
      stops: [meal],
    });
    expect(mealOnly.statusCode).toBe(200);
    expect(osrmCalls).toBe(callsBeforeMealOnly);
    const mealOnlyPlan = mealOnly.json() as {
      stops: Array<{ lat: number | null; lng: number | null; serviceMinutes: number }>;
      route: { legs: unknown[]; geometry: unknown[]; totalDurationSeconds: number };
      returnAt: string;
    };
    expect(mealOnlyPlan.stops[0]!.lat).toBeNull();
    expect(mealOnlyPlan.stops[0]!.lng).toBeNull();
    expect(mealOnlyPlan.stops[0]!.serviceMinutes).toBe(60);
    expect(mealOnlyPlan.route.legs).toEqual([]);
    expect(mealOnlyPlan.route.geometry).toEqual([]);
    expect(mealOnlyPlan.route.totalDurationSeconds).toBe(3600);
    expect(new Date(mealOnlyPlan.returnAt).getTime()).toBe(
      new Date(departureAt).getTime() + 3600_000,
    );

    // Tres entregas con una comida entre la segunda y la tercera: +60 minutos.
    const plainPlan = await plan({
      departureAt,
      orderMode: 'manual',
      stops: [
        entrega('s-1', shipments[0]!),
        entrega('s-2', shipments[1]!),
        entrega('s-3', shipments[2]!),
      ],
    });
    expect(plainPlan.statusCode).toBe(200);
    const plainBody = plainPlan.json() as {
      route: { legs: unknown[]; totalDurationSeconds: number };
      returnAt: string;
    };

    const mealPlan = await plan({
      departureAt,
      orderMode: 'manual',
      stops: [
        entrega('s-1', shipments[0]!),
        entrega('s-2', shipments[1]!),
        meal,
        entrega('s-3', shipments[2]!),
      ],
    });
    expect(mealPlan.statusCode).toBe(200);
    const mealBody = mealPlan.json() as {
      stops: Array<{ sequence: number; clientId: string; etaAt: string }>;
      route: { legs: unknown[]; totalDurationSeconds: number };
      returnAt: string;
    };
    expect(mealBody.stops.map((stop) => stop.sequence)).toEqual([1, 2, 3, 4]);
    expect(mealBody.stops.map((stop) => stop.clientId)).toEqual(['s-1', 's-2', 's-meal', 's-3']);
    // Un tramo por arista ruteable: la comida no abre tramo.
    expect(mealBody.route.legs).toHaveLength(4);
    expect(plainBody.route.legs).toHaveLength(4);
    expect(mealBody.route.totalDurationSeconds).toBe(
      plainBody.route.totalDurationSeconds + 3600,
    );
    expect(new Date(mealBody.stops[3]!.etaAt).getTime()).toBe(
      new Date(plainPlan.json().stops[2].etaAt).getTime() + 3600_000,
    );
    expect(new Date(mealBody.returnAt).getTime()).toBe(
      new Date(plainBody.returnAt).getTime() + 3600_000,
    );

    // El viaje se guarda con las tres paradas especiales y sus minutos.
    const draftFull = crypto.randomUUID();
    await reserve(draftFull, [shipments[0]!]);
    const fullStops = [
      { clientId: 's-wh', stopType: 'almacen', warehouseId: warehouseFortyFive },
      { clientId: 's-gas', stopType: 'gasolinera', fuelStationId: fuelStation },
      entrega('s-1', shipments[0]!),
      meal,
    ];
    const fullSaved = await saveTrip({
      draftId: draftFull,
      departureAt,
      orderMode: 'manual',
      unitId: unitOne,
      operatorId: operatorOne,
      stops: fullStops,
    });
    expect(fullSaved.statusCode, JSON.stringify(fullSaved.json())).toBe(201);
    const fullDetail = fullSaved.json() as {
      trip: { id: string; deliveryCount: number };
      stops: Array<{
        stopType: string;
        sequence: number;
        warehouseId: string | null;
        fuelStationId: string | null;
        lat: number | null;
        lng: number | null;
        serviceMinutes: number;
        etaAt: string | null;
        label: string | null;
      }>;
      plannedRoute: { serviceSeconds: number; legs: unknown[]; totalDurationSeconds: number };
    };
    expect(fullDetail.trip.deliveryCount).toBe(1);
    expect(fullDetail.stops.map((stop) => stop.stopType)).toEqual([
      'almacen',
      'gasolinera',
      'entrega',
      'comida',
    ]);
    expect(fullDetail.stops[0]!.warehouseId).toBe(warehouseFortyFive);
    expect(fullDetail.stops[0]!.label).toBe('Almacén · Almacén Sur');
    expect(fullDetail.stops[1]!.fuelStationId).toBe(fuelStation);
    expect(fullDetail.stops[1]!.label).toBe('Gasolinera · Pemex Tula Norte');
    expect(fullDetail.stops[3]!.label).toBe('Comida');
    expect(fullDetail.stops[3]!.lat).toBeNull();
    expect(fullDetail.stops[3]!.lng).toBeNull();
    expect(fullDetail.stops.map((stop) => stop.serviceMinutes)).toEqual([45, 0, 15, 60]);
    expect(fullDetail.plannedRoute.serviceSeconds).toBe(120 * 60);
    expect(fullDetail.plannedRoute.totalDurationSeconds).toBe(4 * 600 + 120 * 60);
    expect(fullDetail.stops.every((stop) => stop.etaAt !== null)).toBe(true);

    const storedStops = await pool.query<{
      sequence: number;
      stop_type: string;
      warehouse_id: string | null;
      fuel_station_id: string | null;
      lat: string | null;
      lng: string | null;
      service_minutes: number;
    }>(
      `SELECT sequence, stop_type, warehouse_id, fuel_station_id, lat, lng, service_minutes
       FROM trip_stops
       WHERE trip_id = $1
       ORDER BY sequence`,
      [fullDetail.trip.id],
    );
    expect(storedStops.rows.map((row) => row.stop_type)).toEqual([
      'almacen',
      'gasolinera',
      'entrega',
      'comida',
    ]);
    expect(storedStops.rows[0]!.warehouse_id).toBe(warehouseFortyFive);
    expect(storedStops.rows[1]!.fuel_station_id).toBe(fuelStation);
    expect(storedStops.rows[2]!.warehouse_id).toBeNull();
    expect(storedStops.rows[3]!.lat).toBeNull();
    expect(storedStops.rows[3]!.lng).toBeNull();
    expect(storedStops.rows.map((row) => row.service_minutes)).toEqual([45, 0, 15, 60]);

    const tripsBefore = (
      await pool.query<{ count: number }>('SELECT count(*)::int AS count FROM trips')
    ).rows[0]!.count;

    // Sin `warehouseId` el plan y el guardado se rechazan con 409.
    for (const response of [
      await plan({
        departureAt,
        orderMode: 'manual',
        stops: [{ clientId: 's-wh', stopType: 'almacen' }],
      }),
      await saveTrip({
        draftId: crypto.randomUUID(),
        departureAt,
        orderMode: 'manual',
        unitId: unitTwo,
        operatorId: operatorTwo,
        stops: [{ clientId: 's-wh', stopType: 'almacen' }],
      }),
    ]) {
      expect(response.statusCode).toBe(409);
      expect(response.json().code).toBe('WAREHOUSE_NOT_CONFIGURED');
    }

    // Sin ninguna parada: TRIP_EMPTY. Solo un almacén: forma inválida.
    const empty = await saveTrip({
      draftId: crypto.randomUUID(),
      departureAt,
      orderMode: 'manual',
      unitId: unitTwo,
      operatorId: operatorTwo,
      stops: [],
    });
    expect(empty.statusCode).toBe(400);
    expect(empty.json().code).toBe('TRIP_EMPTY');

    const warehouseOnly = await saveTrip({
      draftId: crypto.randomUUID(),
      departureAt,
      orderMode: 'manual',
      unitId: unitTwo,
      operatorId: operatorTwo,
      stops: [{ clientId: 's-wh', stopType: 'almacen', warehouseId: warehouseThirty }],
    });
    expect(warehouseOnly.statusCode).toBe(400);
    expect(warehouseOnly.json().code).toBe('STOP_TYPE_INVALID_FOR_TRIP');

    // Solo carga de combustible: se guarda `asignado` sin entregas.
    const fuelOnly = await saveTrip({
      draftId: crypto.randomUUID(),
      departureAt,
      orderMode: 'manual',
      unitId: unitTwo,
      operatorId: operatorTwo,
      stops: [{ clientId: 's-gas', stopType: 'gasolinera', fuelStationId: fuelStation }],
    });
    expect(fuelOnly.statusCode).toBe(201);
    const fuelOnlyDetail = fuelOnly.json() as {
      trip: { id: string; status: string; deliveryCount: number; stopCount: number };
      stops: Array<{ stopType: string; orders: unknown[] }>;
      plannedRoute: { legs: unknown[]; serviceSeconds: number };
    };
    expect(fuelOnlyDetail.trip.status).toBe('asignado');
    expect(fuelOnlyDetail.trip.deliveryCount).toBe(0);
    expect(fuelOnlyDetail.trip.stopCount).toBe(1);
    expect(fuelOnlyDetail.stops[0]!.stopType).toBe('gasolinera');
    expect(fuelOnlyDetail.stops[0]!.orders).toEqual([]);
    expect(fuelOnlyDetail.plannedRoute.legs).toHaveLength(2);
    expect(fuelOnlyDetail.plannedRoute.serviceSeconds).toBe(0);
    const fuelOnlyOrders = await pool.query<{ count: number }>(
      `SELECT count(*)::int AS count
       FROM trip_stop_orders tso
       JOIN trip_stops ts ON ts.id = tso.trip_stop_id
       WHERE ts.trip_id = $1`,
      [fuelOnlyDetail.trip.id],
    );
    expect(fuelOnlyOrders.rows[0]!.count).toBe(0);

    // Los rechazos no dejaron viajes: solo el completo y el de carga.
    const tripsAfterNegatives = (
      await pool.query<{ count: number }>('SELECT count(*)::int AS count FROM trips')
    ).rows[0]!.count;
    expect(tripsAfterNegatives).toBe(tripsBefore + 1);

    // Dos almacenes: OSRM ordena en propuesto y el manual conserva lo enviado.
    const twoWarehouses = [
      { clientId: 's-w1', stopType: 'almacen', warehouseId: warehouseThirty },
      { clientId: 's-w2', stopType: 'almacen', warehouseId: warehouseFortyFive },
    ];
    const proposed = await plan({
      departureAt,
      orderMode: 'propuesto',
      stops: twoWarehouses,
    });
    expect(proposed.statusCode).toBe(200);
    expect(
      (proposed.json() as { stops: Array<{ clientId: string }> }).stops.map(
        (stop) => stop.clientId,
      ),
    ).toEqual(['s-w2', 's-w1']);

    const manual = await plan({ departureAt, orderMode: 'manual', stops: twoWarehouses });
    expect(manual.statusCode).toBe(200);
    const manualBodyPlan = manual.json() as {
      stops: Array<{ clientId: string }>;
      route: { orderMode: string; totalDurationSeconds: number };
    };
    expect(manualBodyPlan.stops.map((stop) => stop.clientId)).toEqual(['s-w1', 's-w2']);
    expect(manualBodyPlan.route.orderMode).toBe('manual');
    // 30 + 45 minutos de carga en el total (E02-REQ-51).
    expect(manualBodyPlan.route.totalDurationSeconds).toBe(3 * 600 + (30 + 45) * 60);
  }, 60_000);

  it('supports E02-S5 trip life cycle: edit, start, crew, cancel, conclude and board on PostgreSQL 18', async () => {
    const adminCookie = await seedAdminAndCompany();
    const userOptions = {
      fullName: 'Usuario de vida del viaje',
      temporaryPassword: 'TempLife123!',
      finalPassword: 'LifeFinal123!',
    };
    const supervisorCookie = await createRoleUser(
      adminCookie,
      's.life',
      'supervisor',
      userOptions,
    );
    const vendorCookie = await createRoleUser(adminCookie, 'v.life', 'vendedor', userOptions);
    const duenoCookie = await createRoleUser(adminCookie, 'd.life', 'dueno', userOptions);
    const auth = { [SESSION_COOKIE_NAME]: supervisorCookie };
    const today = getTodayInTimezone('America/Mexico_City');
    // Una salida fija del día operativo: mover la hora no debe cruzar la fecha.
    const midday = new Date(`${today}T12:00:00-06:00`).toISOString();

    const createOrder = (folio: string, coords: { lat: number; lng: number }) =>
      createTestOrder(vendorCookie, folio, coords, {
        date: today,
        addressText: `Calle ${folio} 200`,
        contactPhone: '477 555 3344',
      });

    const seedUnit = async (code: string) =>
      (
        await pool.query<{ id: string }>('INSERT INTO units (code) VALUES ($1) RETURNING id', [code])
      ).rows[0]!.id;
    const seedOperator = async (fullName: string) =>
      (
        await pool.query<{ id: string }>(
          'INSERT INTO operators (full_name) VALUES ($1) RETURNING id',
          [fullName],
        )
      ).rows[0]!.id;

    const osrmMockPlan = planOsrmResponse;
    env.osrmMockHandler = osrmMockPlan;

    /** Arma, reserva y guarda un viaje manual de una parada por envío. */
    const saveTrip = async (options: {
      unitId: string;
      operatorId: string;
      orderIds: string[];
      departureAt?: string;
    }) => {
      // El envío se materializa al leer el despacho (AD-20).
      const materialize = await app.inject({
        method: 'GET',
        url: '/api/v1/dispatch/shipments',
        cookies: auth,
      });
      expect(materialize.statusCode).toBe(200);
      const shipmentIds = await Promise.all(options.orderIds.map((id) => shipmentFor(id)));
      const draftId = crypto.randomUUID();
      const reserved = await app.inject({
        method: 'POST',
        url: `/api/v1/dispatch/drafts/${draftId}/reservations`,
        cookies: auth,
        payload: { shipmentIds },
      });
      expect(reserved.statusCode, JSON.stringify(reserved.json())).toBe(200);
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/dispatch/trips',
        cookies: auth,
        payload: {
          draftId,
          departureAt: options.departureAt ?? midday,
          orderMode: 'manual',
          unitId: options.unitId,
          operatorId: options.operatorId,
          stops: shipmentIds.map((shipmentId, index) => ({
            clientId: `s-${index + 1}`,
            stopType: 'entrega',
            shipmentIds: [shipmentId],
          })),
        },
      });
      expect(res.statusCode, JSON.stringify(res.json())).toBe(201);
      return res.json() as {
        trip: { id: string; tripNumber: number; status: string };
        stops: Array<{ sequence: number; shipmentIds: string[]; etaAt: string | null }>;
        plannedRoute: { totalDurationSeconds: number; legs: unknown[] };
      };
    };

    const requestCancellation = async (orderId: string) => {
      const res = await app.inject({
        method: 'POST',
        url: `/api/v1/orders/${orderId}/request-cancellation`,
        cookies: { [SESSION_COOKIE_NAME]: vendorCookie },
        payload: { reason: 'El cliente canceló' },
      });
      expect(res.statusCode, JSON.stringify(res.json())).toBe(200);
    };

    const orderStatus = async (orderId: string) =>
      (
        await pool.query<{ status: string }>('SELECT status FROM orders WHERE id = $1', [orderId])
      ).rows[0]!.status;

    const noticeStatus = async (orderId: string) =>
      (
        await pool.query<{ status: string }>(
          `SELECT status FROM order_board_notices WHERE order_id = $1 ORDER BY created_at DESC LIMIT 1`,
          [orderId],
        )
      ).rows[0]?.status ?? null;

    const routeVersions = async (tripId: string) =>
      (
        await pool.query<{ version: number; is_current: boolean }>(
          `SELECT version, is_current FROM trip_planned_routes
           WHERE trip_id = $1 ORDER BY version`,
          [tripId],
        )
      ).rows;

    const dispatchEvents = async (tripId: string) =>
      (
        await pool.query<{ event_type: string; author_id: string | null }>(
          'SELECT event_type, author_id FROM dispatch_events WHERE entity_id = $1',
          [tripId],
        )
      ).rows;

    // ---- E02-REQ-23: editar paradas y salida deja versión nueva ----
    const editOrders = [
      await createOrder('LIFE-1', { lat: 21.41, lng: -101.11 }),
      await createOrder('LIFE-2', { lat: 21.42, lng: -101.12 }),
      await createOrder('LIFE-3', { lat: 21.43, lng: -101.13 }),
    ];
    const materialized = await app.inject({
      method: 'GET',
      url: '/api/v1/dispatch/shipments',
      cookies: auth,
    });
    expect(materialized.statusCode).toBe(200);
    const editShipments = await Promise.all(editOrders.map((order) => shipmentFor(order.id)));

    const unitEdit = await seedUnit('LIFE-01');
    const operatorEdit = await seedOperator('Operador Vida Uno');
    const editTrip = await saveTrip({
      unitId: unitEdit,
      operatorId: operatorEdit,
      orderIds: editOrders.map((order) => order.id),
    });
    expect(editTrip.stops).toHaveLength(3);
    expect(await routeVersions(editTrip.trip.id)).toHaveLength(1);

    const reversed = [...editShipments].reverse();
    const moved = await app.inject({
      method: 'PATCH',
      url: `/api/v1/dispatch/trips/${editTrip.trip.id}/stops`,
      cookies: auth,
      payload: {
        departureAt: new Date(`${today}T13:30:00-06:00`).toISOString(),
        orderMode: 'manual',
        stops: reversed.map((shipmentId, index) => ({
          clientId: `s-${index + 1}`,
          stopType: 'entrega',
          shipmentIds: [shipmentId],
        })),
      },
    });
    expect(moved.statusCode, JSON.stringify(moved.json())).toBe(200);
    const movedDetail = moved.json() as {
      trip: { plannedDepartureAt: string };
      stops: Array<{ sequence: number; shipmentIds: string[] }>;
      auditEvents: Array<{ eventType: string }>;
    };
    expect(movedDetail.trip.plannedDepartureAt).toBe(
      new Date(`${today}T13:30:00-06:00`).toISOString(),
    );
    expect(movedDetail.stops.map((stop) => stop.shipmentIds[0])).toEqual(reversed);
    expect(movedDetail.auditEvents.some((event) => event.eventType === 'stops_updated')).toBe(true);
    const versionsAfterEdit = await routeVersions(editTrip.trip.id);
    expect(versionsAfterEdit.map((row) => row.version)).toEqual([1, 2]);
    expect(versionsAfterEdit.map((row) => row.is_current)).toEqual([false, true]);

    // ---- E02-REQ-24: salida manual con autor y hora ----
    const departed = await app.inject({
      method: 'POST',
      url: `/api/v1/dispatch/trips/${editTrip.trip.id}/depart`,
      cookies: auth,
      payload: {},
    });
    expect(departed.statusCode).toBe(200);
    const departedDetail = departed.json() as {
      trip: { status: string; startSource: string | null; startedAt: string | null };
    };
    expect(departedDetail.trip.status).toBe('en_curso');
    expect(departedDetail.trip.startSource).toBe('manual');
    expect(departedDetail.trip.startedAt).toBeTruthy();
    const editEvents = await dispatchEvents(editTrip.trip.id);
    expect(editEvents.some((event) => event.event_type === 'trip_started' && event.author_id)).toBe(
      true,
    );

    // ---- E02-REQ-23, E02-REQ-25: con el viaje en curso no se editan paradas ----
    const lockedEdit = await app.inject({
      method: 'PATCH',
      url: `/api/v1/dispatch/trips/${editTrip.trip.id}/stops`,
      cookies: auth,
      payload: {
        orderMode: 'manual',
        stops: reversed.map((shipmentId, index) => ({
          clientId: `s-${index + 1}`,
          stopType: 'entrega',
          shipmentIds: [shipmentId],
        })),
      },
    });
    expect(lockedEdit.statusCode).toBe(409);
    expect(lockedEdit.json().code).toBe('TRIP_NOT_EDITABLE_IN_STATUS');
    expect(await routeVersions(editTrip.trip.id)).toHaveLength(2);

    // ---- E02-REQ-26, E02-REQ-27: corregir tripulación sin cambiar la unidad ----
    const crewOrders = [
      await createOrder('LIFE-4', { lat: 21.44, lng: -101.14 }),
      await createOrder('LIFE-5', { lat: 21.45, lng: -101.15 }),
    ];
    const unitCrew = await seedUnit('LIFE-02');
    const operatorCrew = await seedOperator('Operador Vida Dos');
    const replacementOperator = await seedOperator('Operador Vida Tres');
    const inactiveProbeOperator = await seedOperator('Operador Vida Cuatro');
    const assistant = (
      await pool.query<{ id: string }>(
        `INSERT INTO assistants (full_name) VALUES ('Ayudante Vida') RETURNING id`,
      )
    ).rows[0]!.id;
    const crewTrip = await saveTrip({
      unitId: unitCrew,
      operatorId: operatorCrew,
      orderIds: crewOrders.map((order) => order.id),
    });

    const crewAsignado = await app.inject({
      method: 'PATCH',
      url: `/api/v1/dispatch/trips/${crewTrip.trip.id}/crew`,
      cookies: auth,
      payload: { operatorId: replacementOperator, assistantIds: [assistant] },
    });
    expect(crewAsignado.statusCode, JSON.stringify(crewAsignado.json())).toBe(200);
    const crewDetail = crewAsignado.json() as {
      crew: { operator: { id: string }; assistants: Array<{ assistantId: string }> };
      auditEvents: Array<{ eventType: string; payload: Record<string, unknown> }>;
    };
    expect(crewDetail.crew.operator.id).toBe(replacementOperator);
    expect(crewDetail.crew.assistants.map((row) => row.assistantId)).toEqual([assistant]);
    const crewEvent = crewDetail.auditEvents.find((event) => event.eventType === 'crew_corrected');
    expect(crewEvent?.payload).toMatchObject({
      previous: { operatorId: operatorCrew },
      next: { operatorId: replacementOperator, assistantIds: [assistant] },
    });

    // ---- BUG-01..BUG-06: un ayudante desactivado no bloquea la corrección ----
    // El miembro inactivo sigue asignado y el detalle lo declara (BUG-01); la
    // escritura conserva la regla del dueño y lo rechaza mientras siga en el
    // payload (BUG-05), y acepta en cuanto el supervisor lo quita (BUG-02..04).
    await pool.query('UPDATE assistants SET is_active = false WHERE id = $1', [assistant]);
    const detailWithInactive = await app.inject({
      method: 'GET',
      url: `/api/v1/dispatch/trips/${crewTrip.trip.id}`,
      cookies: auth,
    });
    expect(detailWithInactive.statusCode).toBe(200);
    const detailWithInactiveBody = detailWithInactive.json() as {
      crew: {
        assistants: Array<{
          assistantId: string;
          fullName: string;
          position: number;
          isActive: boolean;
        }>;
      };
    };
    expect(detailWithInactiveBody.crew.assistants).toEqual([
      { assistantId: assistant, fullName: 'Ayudante Vida', position: 1, isActive: false },
    ]);

    // Un cambio real que conserva al ayudante inactivo en el payload sí pasa
    // por la validación de activos y se rechaza (BUG-05). La misma tripulación
    // exacta sería no-op TRIP_CREW_NO_CHANGE antes de validar (AD-90).
    const rejectedInactive = await app.inject({
      method: 'PATCH',
      url: `/api/v1/dispatch/trips/${crewTrip.trip.id}/crew`,
      cookies: auth,
      payload: { operatorId: inactiveProbeOperator, assistantIds: [assistant] },
    });
    expect(rejectedInactive.statusCode).toBe(400);
    expect(rejectedInactive.json().code).toBe('VALIDATION_ERROR');
    expect(rejectedInactive.json().fields).toMatchObject({ assistantIds: expect.any(Array) });

    const acceptedWithoutInactive = await app.inject({
      method: 'PATCH',
      url: `/api/v1/dispatch/trips/${crewTrip.trip.id}/crew`,
      cookies: auth,
      payload: { operatorId: replacementOperator, assistantIds: [] },
    });
    expect(acceptedWithoutInactive.statusCode, JSON.stringify(acceptedWithoutInactive.json())).toBe(
      200,
    );
    const cleanedCrew = acceptedWithoutInactive.json() as {
      trip: { unit: { id: string } };
      crew: { operator: { id: string }; assistants: unknown[] };
    };
    expect(cleanedCrew.crew.operator.id).toBe(replacementOperator);
    expect(cleanedCrew.crew.assistants).toEqual([]);
    // La unidad del viaje no se toca al cambiar la tripulación (BUG-06, INV-19).
    expect(cleanedCrew.trip.unit.id).toBe(unitCrew);

    const cleanedEvent = (
      await pool.query<{
        author_id: string | null;
        created_at: Date;
        payload: Record<string, unknown>;
      }>(
        `SELECT author_id, created_at, payload FROM dispatch_events
         WHERE entity_id = $1 AND event_type = 'crew_corrected'
         ORDER BY created_at DESC
         LIMIT 1`,
        [crewTrip.trip.id],
      )
    ).rows[0]!;
    expect(cleanedEvent.author_id).toBeTruthy();
    expect(cleanedEvent.created_at).toBeInstanceOf(Date);
    expect(cleanedEvent.payload).toMatchObject({
      previous: { assistantIds: [assistant] },
      next: { assistantIds: [] },
    });

    // La baja se revierte para no afectar a los casos que siguen.
    await pool.query('UPDATE assistants SET is_active = true WHERE id = $1', [assistant]);

    // ---- E02-REQ-24: costura interna idempotente y unidad sin viaje ----
    const seam = await app.inject({
      method: 'POST',
      url: '/api/v1/internal/dispatch/trips/start-by-unit',
      headers: { 'x-internal-token': 'itest-internal-token' },
      payload: { unitId: unitCrew, occurredAt: new Date().toISOString() },
    });
    expect(seam.statusCode).toBe(200);
    expect(seam.json()).toMatchObject({ started: true, trip: { status: 'en_curso' } });
    const startedAtSeam = (
      await pool.query<{ started_at: Date; start_source: string }>(
        'SELECT started_at, start_source FROM trips WHERE id = $1',
        [crewTrip.trip.id],
      )
    ).rows[0]!;
    expect(startedAtSeam.start_source).toBe('telemetria');
    expect(
      (await dispatchEvents(crewTrip.trip.id)).some((event) => event.event_type === 'trip_started'),
    ).toBe(false);

    const repeatedSeam = await app.inject({
      method: 'POST',
      url: '/api/v1/internal/dispatch/trips/start-by-unit',
      headers: { 'x-internal-token': 'itest-internal-token' },
      payload: { unitId: unitCrew, occurredAt: new Date().toISOString() },
    });
    expect(repeatedSeam.statusCode).toBe(200);
    expect(repeatedSeam.json().started).toBe(false);
    const startedAtAfter = (
      await pool.query<{ started_at: Date }>('SELECT started_at FROM trips WHERE id = $1', [
        crewTrip.trip.id,
      ])
    ).rows[0]!.started_at;
    expect(startedAtAfter.getTime()).toBe(startedAtSeam.started_at.getTime());

    const freeUnit = await seedUnit('LIFE-03');
    const orphanSeam = await app.inject({
      method: 'POST',
      url: '/api/v1/internal/dispatch/trips/start-by-unit',
      headers: { 'x-internal-token': 'itest-internal-token' },
      payload: { unitId: freeUnit, occurredAt: new Date().toISOString() },
    });
    expect(orphanSeam.statusCode).toBe(200);
    expect(orphanSeam.json()).toEqual({ trip: null, started: false });

    const withoutToken = await app.inject({
      method: 'POST',
      url: '/api/v1/internal/dispatch/trips/start-by-unit',
      payload: { unitId: freeUnit, occurredAt: new Date().toISOString() },
    });
    expect(withoutToken.statusCode).toBe(401);

    // ---- E02-REQ-26, E02-REQ-27: en curso sí, otra unidad no, cerrado no ----
    const crewEnCurso = await app.inject({
      method: 'PATCH',
      url: `/api/v1/dispatch/trips/${crewTrip.trip.id}/crew`,
      cookies: auth,
      payload: { operatorId: operatorCrew, assistantIds: [] },
    });
    expect(crewEnCurso.statusCode, JSON.stringify(crewEnCurso.json())).toBe(200);
    expect((crewEnCurso.json() as { crew: { operator: { id: string } } }).crew.operator.id).toBe(
      operatorCrew,
    );

    const otherUnit = await seedUnit('LIFE-04');
    const unitImmutable = await app.inject({
      method: 'PATCH',
      url: `/api/v1/dispatch/trips/${crewTrip.trip.id}/crew`,
      cookies: auth,
      payload: { operatorId: operatorCrew, unitId: otherUnit },
    });
    expect(unitImmutable.statusCode).toBe(409);
    expect(unitImmutable.json().code).toBe('TRIP_UNIT_IMMUTABLE');

    // E03-S5: la extensión aditiva permite corregir tripulación de un viaje
    // cerrado mientras el veredicto de E05 no esté congelado (aquí no hay fila
    // en trip_verdicts) y registra el motivo.
    await pool.query(`UPDATE trips SET status = 'cerrado', closed_at = now() WHERE id = $1`, [
      crewTrip.trip.id,
    ]);
    const closedCrew = await app.inject({
      method: 'PATCH',
      url: `/api/v1/dispatch/trips/${crewTrip.trip.id}/crew`,
      cookies: auth,
      payload: {
        operatorId: replacementOperator,
        assistantIds: [assistant],
        reason: 'Corrección posterior al cierre',
      },
    });
    expect(closedCrew.statusCode, JSON.stringify(closedCrew.json())).toBe(200);
    const closedDetail = closedCrew.json() as {
      crew: { operator: { id: string }; assistants: Array<{ assistantId: string }> };
      auditEvents: Array<{ eventType: string; payload: Record<string, unknown> }>;
    };
    expect(closedDetail.crew.operator.id).toBe(replacementOperator);
    expect(closedDetail.crew.assistants.map((row) => row.assistantId)).toEqual([assistant]);
    expect(
      closedDetail.auditEvents.filter((event) => event.eventType === 'crew_corrected').at(-1)
        ?.payload,
    ).toMatchObject({ reason: 'Corrección posterior al cierre' });

    // ---- E02-REQ-43: el pedido en cancelación solicitada llega al tablero ----
    const cancelOrders = [
      await createOrder('LIFE-6', { lat: 21.46, lng: -101.16 }),
      await createOrder('LIFE-7', { lat: 21.47, lng: -101.17 }),
    ];
    const unitCancel = await seedUnit('LIFE-05');
    const operatorCancel = await seedOperator('Operador Vida Cinco');
    const cancelTrip = await saveTrip({
      unitId: unitCancel,
      operatorId: operatorCancel,
      orderIds: cancelOrders.map((order) => order.id),
    });
    await requestCancellation(cancelOrders[0]!.id);
    const boardWithNotice = await app.inject({
      method: 'GET',
      url: '/api/v1/dispatch/board',
      cookies: auth,
    });
    expect(boardWithNotice.statusCode).toBe(200);
    const boardBody = boardWithNotice.json() as {
      pendingCancellations: Array<{ orderId: string; tripId: string; tripNumber: number }>;
      notStarted: Array<{ tripId: string }>;
      serverTime: string;
    };
    expect(boardBody.serverTime).toBeTruthy();
    const notice = boardBody.pendingCancellations.find(
      (item) => item.orderId === cancelOrders[0]!.id,
    );
    expect(notice?.tripId).toBe(cancelTrip.trip.id);
    expect(notice?.tripNumber).toBe(cancelTrip.trip.tripNumber);

    // ---- E02-REQ-29, E02-REQ-30: anular antes del arranque libera unidad ----
    const cancelled = await app.inject({
      method: 'POST',
      url: `/api/v1/dispatch/trips/${cancelTrip.trip.id}/cancel`,
      cookies: auth,
      payload: { reason: 'Camión averiado' },
    });
    expect(cancelled.statusCode, JSON.stringify(cancelled.json())).toBe(200);
    const cancelledDetail = cancelled.json() as {
      trip: { status: string; cancelledAt: string | null };
      stops: Array<{ orders: Array<{ id: string; status: string }> }>;
    };
    expect(cancelledDetail.trip.status).toBe('cancelado');
    expect(cancelledDetail.trip.cancelledAt).toBeTruthy();
    expect(await orderStatus(cancelOrders[0]!.id)).toBe('cancelado');
    expect(await orderStatus(cancelOrders[1]!.id)).toBe('capturado');
    expect(await noticeStatus(cancelOrders[0]!.id)).toBe('resolved');
    const cancelReason = (
      await pool.query<{ cancel_reason: string; cancelled_by: string }>(
        'SELECT cancel_reason, cancelled_by FROM trips WHERE id = $1',
        [cancelTrip.trip.id],
      )
    ).rows[0]!;
    expect(cancelReason.cancel_reason).toBe('Camión averiado');
    expect(cancelReason.cancelled_by).toBeTruthy();
    // Los pedidos devueltos y la unidad quedan libres para otro viaje del día.
    const reuseTrip = await saveTrip({
      unitId: unitCancel,
      operatorId: operatorCancel,
      orderIds: [cancelOrders[1]!.id],
    });
    expect(reuseTrip.trip.status).toBe('asignado');

    const startedCancelOrders = [await createOrder('LIFE-8', { lat: 21.48, lng: -101.18 })];
    const unitStarted = await seedUnit('LIFE-06');
    const operatorStarted = await seedOperator('Operador Vida Seis');
    const startedTrip = await saveTrip({
      unitId: unitStarted,
      operatorId: operatorStarted,
      orderIds: startedCancelOrders.map((order) => order.id),
    });
    const startIt = await app.inject({
      method: 'POST',
      url: `/api/v1/dispatch/trips/${startedTrip.trip.id}/depart`,
      cookies: auth,
      payload: {},
    });
    expect(startIt.statusCode).toBe(200);
    const cancelStarted = await app.inject({
      method: 'POST',
      url: `/api/v1/dispatch/trips/${startedTrip.trip.id}/cancel`,
      cookies: auth,
      payload: { reason: 'Ya salió' },
    });
    expect(cancelStarted.statusCode).toBe(409);
    expect(cancelStarted.json().code).toBe('TRIP_NOT_CANCELLABLE');

    // ---- E02-REQ-44, E02-REQ-45: concluir con el viaje asignado recalcula ----
    const concludeOrders = [
      await createOrder('LIFE-9', { lat: 21.49, lng: -101.19 }),
      await createOrder('LIFE-10', { lat: 21.5, lng: -101.2 }),
    ];
    const unitConclude = await seedUnit('LIFE-07');
    const operatorConclude = await seedOperator('Operador Vida Siete');
    const concludeTrip = await saveTrip({
      unitId: unitConclude,
      operatorId: operatorConclude,
      orderIds: concludeOrders.map((order) => order.id),
    });
    const etaBefore = (
      await pool.query<{ eta_at: Date }>(
        `SELECT eta_at FROM trip_stops WHERE trip_id = $1 ORDER BY sequence LIMIT 1`,
        [concludeTrip.trip.id],
      )
    ).rows[0]!.eta_at;
    await requestCancellation(concludeOrders[1]!.id);
    const concluded = await app.inject({
      method: 'POST',
      url: `/api/v1/dispatch/trips/${concludeTrip.trip.id}/conclude-cancellation`,
      cookies: auth,
      payload: { orderId: concludeOrders[1]!.id, reason: 'Cliente canceló' },
    });
    expect(concluded.statusCode, JSON.stringify(concluded.json())).toBe(200);
    const concludedDetail = concluded.json() as {
      trip: { id: string; status: string; stopCount: number };
      stops: Array<{ sequence: number; etaAt: string | null }>;
    };
    expect(concludedDetail.trip.status).toBe('asignado');
    expect(concludedDetail.trip.stopCount).toBe(1);
    expect(concludedDetail.stops).toHaveLength(1);
    expect(await orderStatus(concludeOrders[1]!.id)).toBe('cancelado');
    expect(await noticeStatus(concludeOrders[1]!.id)).toBe('resolved');
    const versionsAfterConclude = await routeVersions(concludeTrip.trip.id);
    expect(versionsAfterConclude.map((row) => row.version)).toEqual([1, 2]);
    expect(versionsAfterConclude[1]!.is_current).toBe(true);
    const etaAfter = new Date(concludedDetail.stops[0]!.etaAt!).getTime();
    expect(etaAfter).toBeLessThanOrEqual(etaBefore.getTime());
    expect(
      (await dispatchEvents(concludeTrip.trip.id)).some(
        (event) => event.event_type === 'cancellation_concluded',
      ),
    ).toBe(true);

    // ---- E02-REQ-44, E02-REQ-46: con el viaje en curso no se reescribe la ruta ----
    const enCursoOrders = [
      await createOrder('LIFE-11', { lat: 21.51, lng: -101.21 }),
      await createOrder('LIFE-12', { lat: 21.52, lng: -101.22 }),
    ];
    const unitEnCurso = await seedUnit('LIFE-08');
    const operatorEnCurso = await seedOperator('Operador Vida Ocho');
    const enCursoTrip = await saveTrip({
      unitId: unitEnCurso,
      operatorId: operatorEnCurso,
      orderIds: enCursoOrders.map((order) => order.id),
    });
    await app.inject({
      method: 'POST',
      url: `/api/v1/dispatch/trips/${enCursoTrip.trip.id}/depart`,
      cookies: auth,
      payload: {},
    });
    await requestCancellation(enCursoOrders[1]!.id);
    const concludedEnCurso = await app.inject({
      method: 'POST',
      url: `/api/v1/dispatch/trips/${enCursoTrip.trip.id}/conclude-cancellation`,
      cookies: auth,
      payload: { orderId: enCursoOrders[1]!.id },
    });
    expect(concludedEnCurso.statusCode, JSON.stringify(concludedEnCurso.json())).toBe(200);
    const enCursoDetail = concludedEnCurso.json() as {
      trip: { status: string };
      stops: Array<{ sequence: number }>;
    };
    expect(enCursoDetail.trip.status).toBe('en_curso');
    expect(enCursoDetail.stops).toHaveLength(1);
    // La parada retirada no renumera: su hueco queda como rastro.
    expect(enCursoDetail.stops[0]!.sequence).toBe(1);
    expect(await routeVersions(enCursoTrip.trip.id)).toHaveLength(1);

    // ---- E02-REQ-46: concluir la última parada anula el viaje y libera ----
    const lastOrders = [await createOrder('LIFE-13', { lat: 21.53, lng: -101.23 })];
    const unitLast = await seedUnit('LIFE-09');
    const operatorLast = await seedOperator('Operador Vida Nueve');
    const lastTrip = await saveTrip({
      unitId: unitLast,
      operatorId: operatorLast,
      orderIds: lastOrders.map((order) => order.id),
    });
    await requestCancellation(lastOrders[0]!.id);
    const lastConcluded = await app.inject({
      method: 'POST',
      url: `/api/v1/dispatch/trips/${lastTrip.trip.id}/conclude-cancellation`,
      cookies: auth,
      payload: { orderId: lastOrders[0]!.id },
    });
    expect(lastConcluded.statusCode, JSON.stringify(lastConcluded.json())).toBe(200);
    const lastDetail = lastConcluded.json() as {
      trip: { status: string; cancelledAt: string | null };
      stops: unknown[];
    };
    expect(lastDetail.trip.status).toBe('cancelado');
    expect(lastDetail.trip.cancelledAt).toBeTruthy();
    expect(lastDetail.stops).toHaveLength(0);
    const afterLastCancel = await createOrder('LIFE-14', { lat: 21.54, lng: -101.24 });
    const reusedAfterLastCancel = await saveTrip({
      unitId: unitLast,
      operatorId: operatorLast,
      orderIds: [afterLastCancel.id],
    });
    expect(reusedAfterLastCancel.trip.status).toBe('asignado');

    // ---- E02-REQ-44 (fallo): sin solicitud pendiente y con el ruteo caído ----
    const noRequestOrders = [await createOrder('LIFE-15', { lat: 21.55, lng: -101.25 })];
    const unitNoRequest = await seedUnit('LIFE-10');
    const operatorNoRequest = await seedOperator('Operador Vida Diez');
    const noRequestTrip = await saveTrip({
      unitId: unitNoRequest,
      operatorId: operatorNoRequest,
      orderIds: noRequestOrders.map((order) => order.id),
    });
    const withoutRequest = await app.inject({
      method: 'POST',
      url: `/api/v1/dispatch/trips/${noRequestTrip.trip.id}/conclude-cancellation`,
      cookies: auth,
      payload: { orderId: noRequestOrders[0]!.id },
    });
    expect(withoutRequest.statusCode).toBe(409);
    expect(withoutRequest.json().code).toBe('SHIPMENT_CHANGED');

    const routeDownOrders = [
      await createOrder('LIFE-16', { lat: 21.56, lng: -101.26 }),
      await createOrder('LIFE-17', { lat: 21.57, lng: -101.27 }),
    ];
    const unitRouteDown = await seedUnit('LIFE-11');
    const operatorRouteDown = await seedOperator('Operador Vida Once');
    const routeDownTrip = await saveTrip({
      unitId: unitRouteDown,
      operatorId: operatorRouteDown,
      orderIds: routeDownOrders.map((order) => order.id),
    });
    await requestCancellation(routeDownOrders[1]!.id);
    env.osrmMockHandler = async () => new Response('{"code":"Error"}', { status: 500 });
    const routeDown = await app.inject({
      method: 'POST',
      url: `/api/v1/dispatch/trips/${routeDownTrip.trip.id}/conclude-cancellation`,
      cookies: auth,
      payload: { orderId: routeDownOrders[1]!.id },
    });
    expect(routeDown.statusCode).toBe(409);
    expect(routeDown.json().code).toBe('ROUTE_UNAVAILABLE');
    expect(await orderStatus(routeDownOrders[1]!.id)).toBe('cancelacion_solicitada');
    expect(await routeVersions(routeDownTrip.trip.id)).toHaveLength(1);
    env.osrmMockHandler = osrmMockPlan;

    // ---- E02-REQ-54: el viaje veintiún minutos tarde aparece en el tablero ----
    const lateOrders = [await createOrder('LIFE-18', { lat: 21.58, lng: -101.28 })];
    const unitLate = await seedUnit('LIFE-12');
    const operatorLate = await seedOperator('Operador Vida Doce');
    const lateTrip = await saveTrip({
      unitId: unitLate,
      operatorId: operatorLate,
      orderIds: lateOrders.map((order) => order.id),
    });
    // La salida se corre sin tocar la fecha operativa (E02-REQ-54) y sin
    // depender de la hora del reloj: siempre queda 25 minutos tarde.
    await pool.query(
      `UPDATE trips SET planned_departure_at = now() - interval '25 minutes'
       WHERE id = $1`,
      [lateTrip.trip.id],
    );
    const boardLate = await app.inject({
      method: 'GET',
      url: '/api/v1/dispatch/board',
      cookies: auth,
    });
    expect(boardLate.statusCode).toBe(200);
    const notStarted = (boardLate.json() as { notStarted: Array<{ tripId: string; minutesLate: number }> })
      .notStarted;
    const lateNotice = notStarted.find((item) => item.tripId === lateTrip.trip.id);
    expect(lateNotice?.minutesLate).toBeGreaterThanOrEqual(20);
    await app.inject({
      method: 'POST',
      url: `/api/v1/internal/dispatch/trips/start-by-unit`,
      headers: { 'x-internal-token': 'itest-internal-token' },
      payload: { unitId: unitLate, occurredAt: new Date().toISOString() },
    });
    const boardAfterStart = await app.inject({
      method: 'GET',
      url: '/api/v1/dispatch/board',
      cookies: auth,
    });
    expect(
      (boardAfterStart.json() as { notStarted: Array<{ tripId: string }> }).notStarted.some(
        (item) => item.tripId === lateTrip.trip.id,
      ),
    ).toBe(false);

    // ---- Listado del día: conteo, cursor y roles ----
    const list = await app.inject({
      method: 'GET',
      url: `/api/v1/dispatch/trips?date=${today}`,
      cookies: auth,
    });
    expect(list.statusCode).toBe(200);
    const listBody = list.json() as {
      items: Array<{ id: string; totalDurationSeconds: number }>;
      counts: { total: number };
      nextCursor: string | null;
    };
    expect(listBody.items.some((item) => item.id === editTrip.trip.id)).toBe(true);
    expect(listBody.counts.total).toBeGreaterThanOrEqual(listBody.items.length);
    expect(
      listBody.items.find((item) => item.id === editTrip.trip.id)!.totalDurationSeconds,
    ).toBeGreaterThan(0);

    const foreignCursor = await app.inject({
      method: 'GET',
      url: `/api/v1/dispatch/trips?date=${today}&cursor=${crypto.randomUUID()}`,
      cookies: auth,
    });
    expect(foreignCursor.statusCode).toBe(400);
    expect(foreignCursor.json().code).toBe('VALIDATION_ERROR');

    const ownerList = await app.inject({
      method: 'GET',
      url: `/api/v1/dispatch/trips?date=${today}`,
      cookies: { [SESSION_COOKIE_NAME]: duenoCookie },
    });
    expect(ownerList.statusCode).toBe(200);
    const vendorList = await app.inject({
      method: 'GET',
      url: `/api/v1/dispatch/trips?date=${today}`,
      cookies: { [SESSION_COOKIE_NAME]: vendorCookie },
    });
    expect(vendorList.statusCode).toBe(403);
  }, 120_000);
});
