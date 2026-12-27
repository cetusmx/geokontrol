import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { SESSION_COOKIE_NAME } from '../../src/auth/session.js';
import { getTodayInTimezone } from '@geokontrol/core';
import {
  closeTrip,
  evaluateGeofences,
  evaluateTripVerdict,
  withTransactionOnClient,
} from '@geokontrol/telemetry';
import { runCorralonCheck } from '../../../worker/src/daily.js';
import {
  TEST_DB_URL,
  createIntegrationEnvironment,
  ensureBaseAdmin,
  ensureUser,
  loginAs,
  type IntegrationEnvironment,
} from '../support/index.js';

describe.skipIf(!TEST_DB_URL)('PostgreSQL 18 integration & concurrency suite — E09 catálogos y parámetros', () => {
  let env!: IntegrationEnvironment;
  let pool: Pool;
  let app: FastifyInstance;

  beforeAll(async () => {
    env = await createIntegrationEnvironment();
    pool = env.pool;
    app = env.app;
  }, 120_000);

  afterAll(async () => {
    await env?.close();
  }, 30_000);

  it('supports E09-S1 catálogos: audit columns, resolved author, deactivation and open trip intact on PostgreSQL 18', async () => {
    // Autosuficiente: esta prueba corre sola o después de las de E01/E02.
    await ensureBaseAdmin(pool);

    // El pedido y el viaje exigen centro de distribución configurado.
    await pool.query(
      `INSERT INTO company_settings (
         id, legal_name, trade_name, address_text, dist_center_lat, dist_center_lng
       )
       VALUES (1, 'Materiales del Bajío SA', 'Matriz Norte', 'Blvd Aeropuerto Km 3.2', 21.10421, -101.62184)
       ON CONFLICT (id) DO UPDATE SET
         dist_center_lat = EXCLUDED.dist_center_lat,
         dist_center_lng = EXCLUDED.dist_center_lng`,
    );

    await ensureUser(pool, 's.catalogos', 'Sofía Catálogos', 'supervisor', 'CatalogFinal123!');
    await ensureUser(pool, 'v.catalogos', 'Vendedor Catálogos', 'vendedor', 'CatalogFinal123!');
    await ensureUser(pool, 'a.catalogos', 'Ana Administradora', 'administrador', 'CatalogFinal123!');


    const adminCookie = await loginAs(app, 'r.salazar', 'AdminPassword123!');
    const supervisorCookie = await loginAs(app, 's.catalogos', 'CatalogFinal123!');
    const vendorCookie = await loginAs(app, 'v.catalogos', 'CatalogFinal123!');
    const secondAdminCookie = await loginAs(app, 'a.catalogos', 'CatalogFinal123!');
    const adminAuth = { [SESSION_COOKIE_NAME]: adminCookie };
    const supervisorAuth = { [SESSION_COOKIE_NAME]: supervisorCookie };
    const vendorAuth = { [SESSION_COOKIE_NAME]: vendorCookie };
    const secondAdminAuth = { [SESSION_COOKIE_NAME]: secondAdminCookie };

    const adminRow = await pool.query<{ id: string }>(
      `SELECT id FROM users WHERE lower(username) = 'r.salazar'`,
    );
    const adminId = adminRow.rows[0]!.id;
    const secondAdminRow = await pool.query<{ id: string }>(
      `SELECT id FROM users WHERE lower(username) = 'a.catalogos'`,
    );
    const secondAdminId = secondAdminRow.rows[0]!.id;

    const osrmMockPlan = async (url: string) => {
      const isTrip = url.includes('/trip/v1/driving/');
      const path = url.split('/driving/')[1]!.split('?')[0]!;
      const coordinateCount = path.split(';').length;
      const legCount = isTrip ? coordinateCount : coordinateCount - 1;
      const legs = Array.from({ length: legCount }, () => ({ duration: 600, distance: 9000 }));
      const geometry = {
        type: 'LineString',
        coordinates: [
          [-101.62184, 21.10421],
          [-101.35, 21.3],
          [-101.11, 21.43],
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
    };
    env.osrmMockHandler = osrmMockPlan;

    // ---- Alta de unidad, operador y ayudante con su autor resuelto ----
    const unitRes = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/catalogos/unidades',
      cookies: adminAuth,
      payload: { code: 'CAT-01', plate: 'JHM-9000-A' },
    });
    expect(unitRes.statusCode, JSON.stringify(unitRes.json())).toBe(201);
    const unit = unitRes.json() as { id: string; code: string; updatedByName: string | null };
    expect(unit).toMatchObject({ code: 'CAT-01', updatedByName: 'Roberto Salazar' });

    const operatorRes = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/catalogos/operadores',
      cookies: adminAuth,
      payload: { fullName: 'Catalina Operadora', phone: '477 111 0000' },
    });
    expect(operatorRes.statusCode, JSON.stringify(operatorRes.json())).toBe(201);
    const operator = operatorRes.json() as { id: string; updatedByName: string | null };
    expect(operator.updatedByName).toBe('Roberto Salazar');

    const assistantRes = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/catalogos/ayudantes',
      cookies: adminAuth,
      payload: { fullName: 'Ayudante Catálogo' },
    });
    expect(assistantRes.statusCode, JSON.stringify(assistantRes.json())).toBe(201);
    const assistant = assistantRes.json() as { id: string; updatedByName: string | null };
    expect(assistant.updatedByName).toBe('Roberto Salazar');

    // ---- Las cuatro columnas de auditoría en cada alta (E09-REQ-03, 26) ----
    for (const [table, row] of [
      ['units', unit],
      ['operators', operator],
      ['assistants', assistant],
    ] as const) {
      const audit = await pool.query<{
        created_by: string;
        created_at: Date;
        updated_by: string;
        updated_at: Date;
      }>(
        `SELECT created_by, created_at, updated_by, updated_at FROM ${table} WHERE id = $1`,
        [row.id],
      );
      expect(audit.rows[0]!.created_by).toBe(adminId);
      expect(audit.rows[0]!.updated_by).toBe(adminId);
      expect(audit.rows[0]!.created_at).toBeInstanceOf(Date);
      expect(audit.rows[0]!.updated_at).toBeInstanceOf(Date);
    }

    // ---- Orden fijo por SQL y autor resuelto en las tres listas (E09-REQ-01, 26) ----
    const extraUnitRes = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/catalogos/unidades',
      cookies: adminAuth,
      payload: { code: 'CAT-00' },
    });
    expect(extraUnitRes.statusCode, JSON.stringify(extraUnitRes.json())).toBe(201);
    const extraUnit = extraUnitRes.json() as { id: string };

    // El índice único real responde 409 en alta y en edición (E09-REQ-06).
    const duplicateUnit = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/catalogos/unidades',
      cookies: adminAuth,
      payload: { code: 'CAT-01' },
    });
    expect(duplicateUnit.statusCode).toBe(409);
    expect(duplicateUnit.json().code).toBe('UNIT_CODE_TAKEN');

    const duplicateOnEdit = await app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/catalogos/unidades/${extraUnit.id}`,
      cookies: adminAuth,
      payload: { code: 'CAT-01' },
    });
    expect(duplicateOnEdit.statusCode).toBe(409);
    expect(duplicateOnEdit.json().code).toBe('UNIT_CODE_TAKEN');

    const extraOperatorRes = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/catalogos/operadores',
      cookies: adminAuth,
      payload: { fullName: 'Abel Catálogo' },
    });
    expect(extraOperatorRes.statusCode, JSON.stringify(extraOperatorRes.json())).toBe(201);

    const extraAssistantRes = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/catalogos/ayudantes',
      cookies: adminAuth,
      payload: { fullName: 'Abel Ayudante' },
    });
    expect(extraAssistantRes.statusCode, JSON.stringify(extraAssistantRes.json())).toBe(201);

    const ordered = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/catalogos',
      cookies: adminAuth,
    });
    expect(ordered.statusCode).toBe(200);
    const orderedBody = ordered.json() as {
      units: Array<{ id: string; code: string; updatedByName: string | null }>;
      operators: Array<{ fullName: string; updatedByName: string | null }>;
      assistants: Array<{ id: string; fullName: string; updatedByName: string | null }>;
    };
    const unitCodes = orderedBody.units.map((row) => row.code);
    expect(unitCodes).toContain('CAT-00');
    expect(unitCodes).toContain('CAT-01');
    expect(unitCodes.indexOf('CAT-00')).toBeLessThan(unitCodes.indexOf('CAT-01'));
    const operatorNames = orderedBody.operators.map((row) => row.fullName);
    expect(operatorNames).toContain('Abel Catálogo');
    expect(operatorNames).toContain('Catalina Operadora');
    expect(operatorNames.indexOf('Abel Catálogo')).toBeLessThan(
      operatorNames.indexOf('Catalina Operadora'),
    );
    const assistantNames = orderedBody.assistants.map((row) => row.fullName);
    expect(assistantNames).toContain('Abel Ayudante');
    expect(assistantNames).toContain('Ayudante Catálogo');
    expect(assistantNames.indexOf('Abel Ayudante')).toBeLessThan(
      assistantNames.indexOf('Ayudante Catálogo'),
    );
    expect(orderedBody.units.find((row) => row.id === unit.id)!.updatedByName).toBe(
      'Roberto Salazar',
    );
    expect(
      orderedBody.operators.find((row) => row.fullName === 'Catalina Operadora')!.updatedByName,
    ).toBe('Roberto Salazar');
    expect(orderedBody.assistants.find((row) => row.id === assistant.id)!.updatedByName).toBe(
      'Roberto Salazar',
    );

    // ---- Una edición de otro administrador mueve autor y hora (E09-REQ-03, 26) ----
    const editedBySecond = await app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/catalogos/unidades/${extraUnit.id}`,
      cookies: secondAdminAuth,
      payload: { plate: 'GTO-0000-Z' },
    });
    expect(editedBySecond.statusCode, JSON.stringify(editedBySecond.json())).toBe(200);
    expect(editedBySecond.json().updatedByName).toBe('Ana Administradora');

    const auditAfterEdit = await pool.query<{
      updated_by: string;
      created_by: string;
      moved: boolean;
    }>(
      `SELECT updated_by, created_by, updated_at > created_at AS moved FROM units WHERE id = $1`,
      [extraUnit.id],
    );
    expect(auditAfterEdit.rows[0]!.updated_by).toBe(secondAdminId);
    expect(auditAfterEdit.rows[0]!.created_by).toBe(adminId);
    expect(auditAfterEdit.rows[0]!.moved).toBe(true);

    // ---- La misma auditoría en operadores y ayudantes (E09-REQ-03, 26) ----
    const editedOperator = await app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/catalogos/operadores/${operator.id}`,
      cookies: secondAdminAuth,
      payload: { phone: '477 000 1111' },
    });
    expect(editedOperator.statusCode, JSON.stringify(editedOperator.json())).toBe(200);
    expect(editedOperator.json().updatedByName).toBe('Ana Administradora');

    const editedAssistant = await app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/catalogos/ayudantes/${assistant.id}`,
      cookies: secondAdminAuth,
      payload: { fullName: 'Ayudante Catálogo Editado' },
    });
    expect(editedAssistant.statusCode, JSON.stringify(editedAssistant.json())).toBe(200);
    expect(editedAssistant.json().updatedByName).toBe('Ana Administradora');

    for (const [table, id] of [
      ['operators', operator.id],
      ['assistants', assistant.id],
    ] as const) {
      const audit = await pool.query<{ updated_by: string; created_by: string; moved: boolean }>(
        `SELECT updated_by, created_by, updated_at > created_at AS moved FROM ${table} WHERE id = $1`,
        [id],
      );
      expect(audit.rows[0]!.updated_by).toBe(secondAdminId);
      expect(audit.rows[0]!.created_by).toBe(adminId);
      expect(audit.rows[0]!.moved).toBe(true);
    }

    const afterEdits = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/catalogos',
      cookies: adminAuth,
    });
    const editedOperatorRow = (afterEdits.json().operators as Array<{
      id: string;
      updatedByName: string | null;
    }>).find((row) => row.id === operator.id);
    const editedAssistantRow = (afterEdits.json().assistants as Array<{
      id: string;
      updatedByName: string | null;
    }>).find((row) => row.id === assistant.id);
    expect(editedOperatorRow!.updatedByName).toBe('Ana Administradora');
    expect(editedAssistantRow!.updatedByName).toBe('Ana Administradora');

    // ---- Edición con autor y hora, y viaje abierto que usa la fila ----
    const today = getTodayInTimezone('America/Mexico_City');
    const midday = new Date(`${today}T12:00:00-06:00`).toISOString();

    const validation = await app.inject({
      method: 'POST',
      url: '/api/v1/orders/validate-pin',
      cookies: vendorAuth,
      payload: { lat: 21.5, lng: -101.5 },
    });
    expect(validation.statusCode).toBe(200);
    const orderRes = await app.inject({
      method: 'POST',
      url: '/api/v1/orders',
      cookies: vendorAuth,
      payload: {
        erpFolio: 'CAT-TRIP-1',
        probableDeliveryDate: today,
        customerName: 'Cliente Catálogo',
        deliveryAddressText: 'Calle Catálogo 300',
        contactPhone: '477 555 7788',
        deliveryWindowText: '09:00 a 14:00',
        lat: 21.5,
        lng: -101.5,
        validationId: validation.json().validationId,
      },
    });
    expect(orderRes.statusCode, JSON.stringify(orderRes.json())).toBe(201);
    const orderId = orderRes.json().order.id as string;

    // El envío se materializa al leer el despacho (AD-20).
    const materialize = await app.inject({
      method: 'GET',
      url: '/api/v1/dispatch/shipments',
      cookies: supervisorAuth,
    });
    expect(materialize.statusCode).toBe(200);
    const shipmentRow = await pool.query<{ shipment_id: string }>(
      'SELECT shipment_id FROM orders WHERE id = $1',
      [orderId],
    );
    const shipmentId = shipmentRow.rows[0]!.shipment_id;

    const draftId = crypto.randomUUID();
    const reserved = await app.inject({
      method: 'POST',
      url: `/api/v1/dispatch/drafts/${draftId}/reservations`,
      cookies: supervisorAuth,
      payload: { shipmentIds: [shipmentId] },
    });
    expect(reserved.statusCode, JSON.stringify(reserved.json())).toBe(200);

    const tripRes = await app.inject({
      method: 'POST',
      url: '/api/v1/dispatch/trips',
      cookies: supervisorAuth,
      payload: {
        draftId,
        departureAt: midday,
        orderMode: 'manual',
        unitId: unit.id,
        operatorId: operator.id,
        assistantIds: [assistant.id],
        stops: [{ clientId: 'e-1', stopType: 'entrega', shipmentIds: [shipmentId] }],
      },
    });
    expect(tripRes.statusCode, JSON.stringify(tripRes.json())).toBe(201);
    const tripId = tripRes.json().trip.id as string;
    const stopsBefore = tripRes.json().stops.length as number;

    const countRows = async () => {
      const trips = await pool.query<{ count: string }>('SELECT count(*)::text AS count FROM trips');
      const stops = await pool.query<{ count: string }>(
        'SELECT count(*)::text AS count FROM trip_stops WHERE trip_id = $1',
        [tripId],
      );
      return { trips: trips.rows[0]!.count, stops: stops.rows[0]!.count };
    };
    const before = await countRows();

    const patched = await app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/catalogos/unidades/${unit.id}`,
      cookies: adminAuth,
      payload: { plate: 'GTO-1111-B', isActive: false },
    });
    expect(patched.statusCode, JSON.stringify(patched.json())).toBe(200);
    expect(patched.json()).toMatchObject({
      id: unit.id,
      code: 'CAT-01',
      plate: 'GTO-1111-B',
      isActive: false,
      updatedByName: 'Roberto Salazar',
    });

    // ---- El viaje y sus paradas quedan intactos y el detalle resuelve la
    // unidad inactiva por id, sin filtro de estado (E09-REQ-25) ----
    const detail = await app.inject({
      method: 'GET',
      url: `/api/v1/dispatch/trips/${tripId}`,
      cookies: supervisorAuth,
    });
    expect(detail.statusCode, JSON.stringify(detail.json())).toBe(200);
    const detailBody = detail.json();
    expect(detailBody.trip.status).toBe('asignado');
    expect(detailBody.crew.unit).toMatchObject({ id: unit.id, code: 'CAT-01', isActive: false });
    expect(detailBody.stops).toHaveLength(stopsBefore);
    expect(await countRows()).toEqual(before);

    // ---- La lectura del despacho deja de ofrecerla y la devuelve al
    // reactivarla (E09-REQ-04, 08, 23, 24) ----
    const dispatchAfter = await app.inject({
      method: 'GET',
      url: '/api/v1/dispatch/catalogs',
      cookies: supervisorAuth,
    });
    expect(dispatchAfter.statusCode).toBe(200);
    expect(
      dispatchAfter.json().units.some((row: { code: string }) => row.code === 'CAT-01'),
    ).toBe(false);
    expect(
      dispatchAfter
        .json()
        .assistants.some((row: { id: string }) => row.id === assistant.id),
    ).toBe(true);

    const reactivated = await app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/catalogos/unidades/${unit.id}`,
      cookies: adminAuth,
      payload: { isActive: true },
    });
    expect(reactivated.statusCode).toBe(200);
    expect(reactivated.json().isActive).toBe(true);

    const dispatchBack = await app.inject({
      method: 'GET',
      url: '/api/v1/dispatch/catalogs',
      cookies: supervisorAuth,
    });
    expect(
      dispatchBack.json().units.some((row: { code: string }) => row.code === 'CAT-01'),
    ).toBe(true);

    // ---- La lectura de administración conserva la fila y su autor ----
    const adminList = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/catalogos',
      cookies: adminAuth,
    });
    expect(adminList.statusCode).toBe(200);
    const listed = adminList
      .json()
      .units.find((row: { id: string }) => row.id === unit.id) as {
      plate: string;
      updatedByName: string;
    };
    expect(listed.plate).toBe('GTO-1111-B');
    expect(listed.updatedByName).toBe('Roberto Salazar');

    // INV-15: ninguna de las cinco tablas lleva columna de empresa.
    const isolation = await pool.query<{ table_name: string }>(
      `SELECT table_name
       FROM information_schema.columns
       WHERE table_schema = 'public'
         AND column_name = 'empresa_id'
         AND table_name IN ('units', 'operators', 'assistants', 'fuel_stations', 'warehouses')`,
    );
    expect(isolation.rows).toHaveLength(0);
  }, 120_000);

  it('supports E09-S2: warehouse pin and minutes frozen in a saved trip on PostgreSQL 18', async () => {
    // Autosuficiente: corre sola o después de E01/E02/E09-S1.
    await ensureBaseAdmin(pool);
    await pool.query(
      `INSERT INTO company_settings (
         id, legal_name, trade_name, address_text, dist_center_lat, dist_center_lng
       )
       VALUES (1, 'Materiales del Bajío SA', 'Matriz Norte', 'Blvd Aeropuerto Km 3.2', 21.10421, -101.62184)
       ON CONFLICT (id) DO UPDATE SET
         dist_center_lat = EXCLUDED.dist_center_lat,
         dist_center_lng = EXCLUDED.dist_center_lng`,
    );

    await ensureUser(pool, 's.almacenes', 'Sofía Almacenes', 'supervisor', 'CatalogFinal123!');
    await ensureUser(pool, 'v.almacenes', 'Vendedor Almacenes', 'vendedor', 'CatalogFinal123!');


    const adminCookie = await loginAs(app, 'r.salazar', 'AdminPassword123!');
    const supervisorCookie = await loginAs(app, 's.almacenes', 'CatalogFinal123!');
    const vendorCookie = await loginAs(app, 'v.almacenes', 'CatalogFinal123!');
    const adminAuth = { [SESSION_COOKIE_NAME]: adminCookie };
    const supervisorAuth = { [SESSION_COOKIE_NAME]: supervisorCookie };
    const vendorAuth = { [SESSION_COOKIE_NAME]: vendorCookie };

    const osrmMockPlan = async (url: string) => {
      const isTrip = url.includes('/trip/v1/driving/');
      const path = url.split('/driving/')[1]!.split('?')[0]!;
      const coordinateCount = path.split(';').length;
      const legCount = isTrip ? coordinateCount : coordinateCount - 1;
      const legs = Array.from({ length: legCount }, () => ({ duration: 600, distance: 9000 }));
      const geometry = {
        type: 'LineString',
        coordinates: [
          [-101.62184, 21.10421],
          [-101.35, 21.3],
          [-101.11, 21.43],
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
    };
    env.osrmMockHandler = osrmMockPlan;

    // ---- Alta de gasolinera y almacén con pin y minutos desde la API (E09-REQ-13, 15) ----
    const warehouseRes = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/catalogos/almacenes',
      cookies: adminAuth,
      payload: {
        name: 'Bodega Cuarenta y Cinco',
        lat: 21.1308,
        lng: -101.6905,
        loadingMinutes: 45,
      },
    });
    expect(warehouseRes.statusCode, JSON.stringify(warehouseRes.json())).toBe(201);
    const warehouse = warehouseRes.json() as {
      id: string;
      name: string;
      lat: number;
      lng: number;
      loadingMinutes: number;
      updatedByName: string | null;
    };
    expect(warehouse).toMatchObject({
      loadingMinutes: 45,
      lat: 21.1308,
      lng: -101.6905,
      updatedByName: 'Roberto Salazar',
    });

    // El alta sin minutos deja que la base aplique 30 (E09-REQ-16).
    const defaultWarehouseRes = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/catalogos/almacenes',
      cookies: adminAuth,
      payload: { name: 'Bodega Treinta', lat: 21.135, lng: -101.695 },
    });
    expect(defaultWarehouseRes.statusCode, JSON.stringify(defaultWarehouseRes.json())).toBe(201);
    const defaultWarehouse = defaultWarehouseRes.json() as {
      id: string;
      loadingMinutes: number;
    };
    expect(defaultWarehouse.loadingMinutes).toBe(30);
    const defaultWarehouseRow = await pool.query<{ loading_minutes: number }>(
      'SELECT loading_minutes FROM warehouses WHERE id = $1',
      [defaultWarehouse.id],
    );
    expect(defaultWarehouseRow.rows[0]!.loading_minutes).toBe(30);

    const stationRes = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/catalogos/gasolineras',
      cookies: adminAuth,
      payload: { name: 'Pemex Carretera Cuarenta y Cinco', lat: 21.1219, lng: -101.6824 },
    });
    expect(stationRes.statusCode, JSON.stringify(stationRes.json())).toBe(201);
    const station = stationRes.json() as { id: string; updatedByName: string | null };
    expect(station.updatedByName).toBe('Roberto Salazar');

    // ---- La lectura del despacho las ofrece al armado (E09-REQ-04, 23; OKR-1) ----
    const dispatchCatalogs = await app.inject({
      method: 'GET',
      url: '/api/v1/dispatch/catalogs',
      cookies: supervisorAuth,
    });
    expect(dispatchCatalogs.statusCode).toBe(200);
    expect(
      dispatchCatalogs
        .json()
        .warehouses.find((row: { id: string }) => row.id === warehouse.id),
    ).toMatchObject({ loadingMinutes: 45, lat: 21.1308, lng: -101.6905 });
    expect(
      dispatchCatalogs.json().fuelStations.some((row: { id: string }) => row.id === station.id),
    ).toBe(true);

    // ---- Unidad, operador y pedidos para el viaje guardado ----
    const unitRes = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/catalogos/unidades',
      cookies: adminAuth,
      payload: { code: 'S2-01' },
    });
    expect(unitRes.statusCode, JSON.stringify(unitRes.json())).toBe(201);
    const unit = unitRes.json() as { id: string };
    const secondUnitRes = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/catalogos/unidades',
      cookies: adminAuth,
      payload: { code: 'S2-02' },
    });
    expect(secondUnitRes.statusCode, JSON.stringify(secondUnitRes.json())).toBe(201);
    const secondUnit = secondUnitRes.json() as { id: string };
    const operatorRes = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/catalogos/operadores',
      cookies: adminAuth,
      payload: { fullName: 'Operador Almacenes' },
    });
    expect(operatorRes.statusCode, JSON.stringify(operatorRes.json())).toBe(201);
    const operator = operatorRes.json() as { id: string };

    const today = getTodayInTimezone('America/Mexico_City');
    const midday = new Date(`${today}T12:00:00-06:00`).toISOString();

    const createOrder = async (folio: string, coords: { lat: number; lng: number }) => {
      const validation = await app.inject({
        method: 'POST',
        url: '/api/v1/orders/validate-pin',
        cookies: vendorAuth,
        payload: coords,
      });
      expect(validation.statusCode).toBe(200);
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/orders',
        cookies: vendorAuth,
        payload: {
          erpFolio: folio,
          probableDeliveryDate: today,
          customerName: `Cliente ${folio}`,
          deliveryAddressText: `Calle ${folio} 450`,
          contactPhone: '477 555 9900',
          deliveryWindowText: '09:00 a 14:00',
          lat: coords.lat,
          lng: coords.lng,
          validationId: validation.json().validationId,
        },
      });
      expect(res.statusCode, JSON.stringify(res.json())).toBe(201);
      return res.json().order as { id: string };
    };

    const orderA = await createOrder('CATS2-1', { lat: 21.7711, lng: -101.4411 });
    const orderB = await createOrder('CATS2-2', { lat: 21.7722, lng: -101.4422 });

    const materialize = await app.inject({
      method: 'GET',
      url: '/api/v1/dispatch/shipments',
      cookies: supervisorAuth,
    });
    expect(materialize.statusCode).toBe(200);
    const shipmentFor = async (orderId: string): Promise<string> => {
      const res = await pool.query<{ shipment_id: string }>(
        'SELECT shipment_id FROM orders WHERE id = $1',
        [orderId],
      );
      return res.rows[0]!.shipment_id;
    };
    const shipmentA = await shipmentFor(orderA.id);
    const shipmentB = await shipmentFor(orderB.id);

    const draftId = crypto.randomUUID();
    const reserved = await app.inject({
      method: 'POST',
      url: `/api/v1/dispatch/drafts/${draftId}/reservations`,
      cookies: supervisorAuth,
      payload: { shipmentIds: [shipmentA, shipmentB] },
    });
    expect(reserved.statusCode, JSON.stringify(reserved.json())).toBe(200);

    const tripRes = await app.inject({
      method: 'POST',
      url: '/api/v1/dispatch/trips',
      cookies: supervisorAuth,
      payload: {
        draftId,
        departureAt: midday,
        orderMode: 'manual',
        unitId: unit.id,
        operatorId: operator.id,
        stops: [
          { clientId: 's-a', stopType: 'entrega', shipmentIds: [shipmentA] },
          { clientId: 's-wh', stopType: 'almacen', warehouseId: warehouse.id },
          { clientId: 's-gas', stopType: 'gasolinera', fuelStationId: station.id },
          { clientId: 's-b', stopType: 'entrega', shipmentIds: [shipmentB] },
        ],
      },
    });
    expect(tripRes.statusCode, JSON.stringify(tripRes.json())).toBe(201);
    const tripId = tripRes.json().trip.id as string;

    interface StoredStop {
      stopType: string;
      warehouseId: string | null;
      fuelStationId: string | null;
      lat: number | null;
      lng: number | null;
      serviceMinutes: number;
      label: string | null;
    }
    const warehouseStop = (stops: StoredStop[]) =>
      stops.find((stop) => stop.stopType === 'almacen')!;
    const fuelStationStop = (stops: StoredStop[]) =>
      stops.find((stop) => stop.stopType === 'gasolinera')!;

    const savedWarehouseStop = warehouseStop(tripRes.json().stops as StoredStop[]);
    expect(savedWarehouseStop).toMatchObject({
      warehouseId: warehouse.id,
      lat: 21.1308,
      lng: -101.6905,
      serviceMinutes: 45,
    });
    expect(savedWarehouseStop.label).toContain('Bodega Cuarenta y Cinco');

    const savedFuelStop = fuelStationStop(tripRes.json().stops as StoredStop[]);
    expect(savedFuelStop).toMatchObject({
      fuelStationId: station.id,
      lat: 21.1219,
      lng: -101.6824,
      // La gasolinera suma 0 minutos por diseño (AD-27): el optimismo declarado.
      serviceMinutes: 0,
    });
    expect(savedFuelStop.label).toContain('Pemex Carretera Cuarenta y Cinco');

    // ---- Editar el almacén no mueve la parada guardada (E09-REQ-18) ----
    const editedWarehouse = await app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/catalogos/almacenes/${warehouse.id}`,
      cookies: adminAuth,
      payload: { lat: 21.1401, lng: -101.7002, loadingMinutes: 60 },
    });
    expect(editedWarehouse.statusCode, JSON.stringify(editedWarehouse.json())).toBe(200);
    expect(editedWarehouse.json()).toMatchObject({
      loadingMinutes: 60,
      lat: 21.1401,
      lng: -101.7002,
      updatedByName: 'Roberto Salazar',
    });

    const detailAfterEdit = await app.inject({
      method: 'GET',
      url: `/api/v1/dispatch/trips/${tripId}`,
      cookies: supervisorAuth,
    });
    expect(detailAfterEdit.statusCode).toBe(200);
    expect(warehouseStop(detailAfterEdit.json().stops as StoredStop[])).toMatchObject({
      warehouseId: warehouse.id,
      lat: 21.1308,
      lng: -101.6905,
      serviceMinutes: 45,
    });

    const storedStops = await pool.query<{
      lat: string;
      lng: string;
      service_minutes: number;
    }>(
      `SELECT lat, lng, service_minutes
       FROM trip_stops
       WHERE trip_id = $1 AND stop_type = 'almacen'`,
      [tripId],
    );
    expect(Number(storedStops.rows[0]!.lat)).toBe(21.1308);
    expect(Number(storedStops.rows[0]!.lng)).toBe(-101.6905);
    expect(storedStops.rows[0]!.service_minutes).toBe(45);

    // ---- La gasolinera se edita y se desactiva: la parada guardada manda ----
    const editedStation = await app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/catalogos/gasolineras/${station.id}`,
      cookies: adminAuth,
      payload: { name: 'Pemex Renombrada', lat: 21.098812, lng: -101.6743 },
    });
    expect(editedStation.statusCode, JSON.stringify(editedStation.json())).toBe(200);

    const deactivatedStation = await app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/catalogos/gasolineras/${station.id}`,
      cookies: adminAuth,
      payload: { isActive: false },
    });
    expect(deactivatedStation.statusCode, JSON.stringify(deactivatedStation.json())).toBe(200);

    // ---- Concluir una cancelación recalcula con los valores congelados ----
    const cancellation = await app.inject({
      method: 'POST',
      url: `/api/v1/orders/${orderB.id}/request-cancellation`,
      cookies: vendorAuth,
      payload: { reason: 'El cliente canceló' },
    });
    expect(cancellation.statusCode, JSON.stringify(cancellation.json())).toBe(200);

    const board = await app.inject({
      method: 'GET',
      url: '/api/v1/dispatch/board',
      cookies: supervisorAuth,
    });
    expect(board.statusCode).toBe(200);
    expect(
      board
        .json()
        .pendingCancellations.some(
          (notice: { orderId: string; tripId: string }) =>
            notice.orderId === orderB.id && notice.tripId === tripId,
        ),
    ).toBe(true);

    const concluded = await app.inject({
      method: 'POST',
      url: `/api/v1/dispatch/trips/${tripId}/conclude-cancellation`,
      cookies: supervisorAuth,
      payload: { orderId: orderB.id },
    });
    expect(concluded.statusCode, JSON.stringify(concluded.json())).toBe(200);
    const concludedBody = concluded.json() as {
      trip: { status: string };
      stops: StoredStop[];
    };
    expect(concludedBody.trip.status).toBe('asignado');
    expect(concludedBody.stops).toHaveLength(3);
    expect(warehouseStop(concludedBody.stops)).toMatchObject({
      warehouseId: warehouse.id,
      lat: 21.1308,
      lng: -101.6905,
      serviceMinutes: 45,
    });
    expect(fuelStationStop(concludedBody.stops)).toMatchObject({
      fuelStationId: station.id,
      lat: 21.1219,
      lng: -101.6824,
      serviceMinutes: 0,
    });
    expect(fuelStationStop(concludedBody.stops).label).toContain('Pemex Carretera Cuarenta y Cinco');

    const versions = await pool.query<{ version: number; is_current: boolean }>(
      `SELECT version, is_current FROM trip_planned_routes WHERE trip_id = $1 ORDER BY version`,
      [tripId],
    );
    expect(
      versions.rows.map((row) => ({ version: row.version, isCurrent: row.is_current })),
    ).toEqual([
      { version: 1, isCurrent: false },
      { version: 2, isCurrent: true },
    ]);
    expect(
      (await pool.query<{ service_minutes: number; lat: string }>(
        `SELECT service_minutes, lat FROM trip_stops
         WHERE trip_id = $1 AND stop_type = 'almacen'`,
        [tripId],
      )).rows[0]!,
    ).toMatchObject({ service_minutes: 45 });

    const cancelledOrder = await pool.query<{ status: string }>(
      'SELECT status FROM orders WHERE id = $1',
      [orderB.id],
    );
    expect(cancelledOrder.rows[0]!.status).toBe('cancelado');

    // ---- Un viaje nuevo sí suma los minutos vigentes (E09-REQ-17; OKR-1) ----
    const orderC = await createOrder('CATS2-3', { lat: 21.7733, lng: -101.4433 });
    const materializeC = await app.inject({
      method: 'GET',
      url: '/api/v1/dispatch/shipments',
      cookies: supervisorAuth,
    });
    expect(materializeC.statusCode).toBe(200);
    const shipmentC = await shipmentFor(orderC.id);
    const secondDraft = crypto.randomUUID();
    const reservedC = await app.inject({
      method: 'POST',
      url: `/api/v1/dispatch/drafts/${secondDraft}/reservations`,
      cookies: supervisorAuth,
      payload: { shipmentIds: [shipmentC] },
    });
    expect(reservedC.statusCode, JSON.stringify(reservedC.json())).toBe(200);
    const nextTrip = await app.inject({
      method: 'POST',
      url: '/api/v1/dispatch/trips',
      cookies: supervisorAuth,
      payload: {
        draftId: secondDraft,
        departureAt: midday,
        orderMode: 'manual',
        unitId: secondUnit.id,
        operatorId: operator.id,
        confirmOperatorBusy: true,
        stops: [
          { clientId: 's-c', stopType: 'entrega', shipmentIds: [shipmentC] },
          { clientId: 's-wh', stopType: 'almacen', warehouseId: warehouse.id },
        ],
      },
    });
    expect(nextTrip.statusCode, JSON.stringify(nextTrip.json())).toBe(201);
    expect(warehouseStop(nextTrip.json().stops as StoredStop[])).toMatchObject({
      lat: 21.1401,
      lng: -101.7002,
      serviceMinutes: 60,
    });

    // ---- Desactivar el almacén lo saca de la lectura del despacho (E09-REQ-04) ----
    const deactivatedWarehouse = await app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/catalogos/almacenes/${warehouse.id}`,
      cookies: adminAuth,
      payload: { isActive: false },
    });
    expect(deactivatedWarehouse.statusCode, JSON.stringify(deactivatedWarehouse.json())).toBe(200);
    expect(deactivatedWarehouse.json().isActive).toBe(false);
    expect(
      (
        await pool.query<{ is_active: boolean }>(
          'SELECT is_active FROM warehouses WHERE id = $1',
          [warehouse.id],
        )
      ).rows[0]!.is_active,
    ).toBe(false);

    const dispatchAfterWarehouseOff = await app.inject({
      method: 'GET',
      url: '/api/v1/dispatch/catalogs',
      cookies: supervisorAuth,
    });
    expect(dispatchAfterWarehouseOff.statusCode).toBe(200);
    expect(
      dispatchAfterWarehouseOff
        .json()
        .warehouses.some((row: { id: string }) => row.id === warehouse.id),
    ).toBe(false);
  }, 120_000);

  it('supports E09-S3: dispatch parameters drive the plan and the reservation expiry on PostgreSQL 18', async () => {
    // Autosuficiente: corre sola o después de E01/E02/E09-S1/S2.
    await ensureBaseAdmin(pool);

    await ensureUser(pool, 's.parametros', 'Sofía Parámetros', 'supervisor', 'ParametrosFinal123!');
    await ensureUser(pool, 'v.parametros', 'Vendedor Parámetros', 'vendedor', 'ParametrosFinal123!');


    const adminCookie = await loginAs(app, 'r.salazar', 'AdminPassword123!');
    const supervisorCookie = await loginAs(app, 's.parametros', 'ParametrosFinal123!');
    const vendorCookie = await loginAs(app, 'v.parametros', 'ParametrosFinal123!');
    const adminAuth = { [SESSION_COOKIE_NAME]: adminCookie };
    const supervisorAuth = { [SESSION_COOKIE_NAME]: supervisorCookie };
    const vendorAuth = { [SESSION_COOKIE_NAME]: vendorCookie };

    const adminRow = await pool.query<{ id: string }>(
      `SELECT id FROM users WHERE lower(username) = 'r.salazar'`,
    );
    const adminId = adminRow.rows[0]!.id;

    const osrmMockPlan = async (url: string) => {
      const isTrip = url.includes('/trip/v1/driving/');
      const path = url.split('/driving/')[1]!.split('?')[0]!;
      const coordinateCount = path.split(';').length;
      const legCount = isTrip ? coordinateCount : coordinateCount - 1;
      const legs = Array.from({ length: legCount }, () => ({ duration: 600, distance: 9000 }));
      const geometry = {
        type: 'LineString',
        coordinates: [
          [-101.62184, 21.10421],
          [-101.35, 21.3],
          [-101.11, 21.43],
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
    };
    env.osrmMockHandler = osrmMockPlan;

    const settingsRow = async () =>
      (
        await pool.query<{
          stop_service_minutes: number;
          dispatch_reservation_minutes: number;
          dispatch_settings_updated_by: string | null;
          dispatch_settings_updated_at: Date | null;
        }>(
          `SELECT stop_service_minutes,
                  dispatch_reservation_minutes,
                  dispatch_settings_updated_by,
                  dispatch_settings_updated_at
           FROM company_settings
           WHERE id = 1`,
        )
      ).rows[0];

    // Estado previo de la fila única: se restituye entera al final, con o sin
    // fallo, para no dejar la empresa vacía a las pruebas siguientes.
    const companySnapshot = (
      await pool.query<Record<string, unknown>>('SELECT * FROM company_settings WHERE id = 1')
    ).rows[0];
    const restoreCompany = async () => {
      if (!companySnapshot) {
        await pool.query('DELETE FROM company_settings WHERE id = 1');
        return;
      }
      const columns = Object.keys(companySnapshot);
      const assignments = columns
        .filter((column) => column !== 'id')
        .map((column) => `${column} = EXCLUDED.${column}`)
        .join(', ');
      await pool.query(
        `INSERT INTO company_settings (${columns.join(', ')})
         VALUES (${columns.map((_, index) => `$${index + 1}`).join(', ')})
         ON CONFLICT (id) DO UPDATE SET ${assignments}`,
        columns.map((column) => companySnapshot[column]),
      );
    };

    try {
      // ---- Sin fila de empresa, el PUT la crea con los valores y el autor ----
      await pool.query('DELETE FROM company_settings WHERE id = 1');
      expect(await settingsRow()).toBeUndefined();

      const created = await app.inject({
        method: 'PUT',
        url: '/api/v1/admin/catalogos/parametros',
        cookies: adminAuth,
        payload: { stopServiceMinutes: 20, dispatchReservationMinutes: 30 },
      });
      expect(created.statusCode, JSON.stringify(created.json())).toBe(200);
      expect(created.json()).toMatchObject({
        stopServiceMinutes: 20,
        dispatchReservationMinutes: 30,
        updatedByName: 'Roberto Salazar',
      });

      const createdRow = await settingsRow();
      expect(createdRow).toMatchObject({
        stop_service_minutes: 20,
        dispatch_reservation_minutes: 30,
        dispatch_settings_updated_by: adminId,
      });
      expect(createdRow!.dispatch_settings_updated_at).toBeInstanceOf(Date);
      const createdAuditAt = createdRow!.dispatch_settings_updated_at!.getTime();

      // ---- Los valores inválidos no escriben (E09-REQ-19, 20) ----
      for (const payload of [
        { stopServiceMinutes: 0, dispatchReservationMinutes: 30 },
        { stopServiceMinutes: 241, dispatchReservationMinutes: 30 },
        { stopServiceMinutes: 15.5, dispatchReservationMinutes: 30 },
        { stopServiceMinutes: 20, dispatchReservationMinutes: 241 },
      ]) {
        const invalid = await app.inject({
          method: 'PUT',
          url: '/api/v1/admin/catalogos/parametros',
          cookies: adminAuth,
          payload,
        });
        expect(invalid.statusCode, JSON.stringify(invalid.json())).toBe(400);
        expect(invalid.json().code).toBe('VALIDATION_ERROR');
      }
      expect(await settingsRow()).toMatchObject({
        stop_service_minutes: 20,
        dispatch_reservation_minutes: 30,
        dispatch_settings_updated_by: adminId,
      });

      // El centro de distribución se configura para poder armar el viaje.
      await pool.query(
        `UPDATE company_settings
         SET dist_center_lat = 21.10421, dist_center_lng = -101.62184
         WHERE id = 1`,
      );

      // ---- Con autor previo, guardar los mismos valores no mueve el pie ----
      const sameValues = await app.inject({
        method: 'PUT',
        url: '/api/v1/admin/catalogos/parametros',
        cookies: adminAuth,
        payload: { stopServiceMinutes: 20, dispatchReservationMinutes: 30 },
      });
      expect(sameValues.statusCode, JSON.stringify(sameValues.json())).toBe(200);
      expect(sameValues.json()).toMatchObject({
        stopServiceMinutes: 20,
        dispatchReservationMinutes: 30,
        updatedByName: 'Roberto Salazar',
      });
      expect((await settingsRow())!.dispatch_settings_updated_at!.getTime()).toBe(createdAuditAt);

      // ---- El despacho lee el valor vigente en la misma llamada ----
      const dispatchWithParams = await app.inject({
        method: 'GET',
        url: '/api/v1/dispatch/catalogs',
        cookies: supervisorAuth,
      });
      expect(dispatchWithParams.statusCode).toBe(200);
      expect(dispatchWithParams.json().settings).toEqual({
        stopServiceMinutes: 20,
        dispatchReservationMinutes: 30,
      });

      // ---- Catálogo y pedidos para el viaje ----
      const unitRes = await app.inject({
        method: 'POST',
        url: '/api/v1/admin/catalogos/unidades',
        cookies: adminAuth,
        payload: { code: 'S3-01' },
      });
      expect(unitRes.statusCode, JSON.stringify(unitRes.json())).toBe(201);
      const unit = unitRes.json() as { id: string };
      const operatorRes = await app.inject({
        method: 'POST',
        url: '/api/v1/admin/catalogos/operadores',
        cookies: adminAuth,
        payload: { fullName: 'Operador Parámetros' },
      });
      expect(operatorRes.statusCode, JSON.stringify(operatorRes.json())).toBe(201);
      const operator = operatorRes.json() as { id: string };

      const today = getTodayInTimezone('America/Mexico_City');
      const midday = new Date(`${today}T12:00:00-06:00`).toISOString();

      const createOrder = async (folio: string, coords: { lat: number; lng: number }) => {
        const validation = await app.inject({
          method: 'POST',
          url: '/api/v1/orders/validate-pin',
          cookies: vendorAuth,
          payload: coords,
        });
        expect(validation.statusCode, JSON.stringify(validation.json())).toBe(200);
        const res = await app.inject({
          method: 'POST',
          url: '/api/v1/orders',
          cookies: vendorAuth,
          payload: {
            erpFolio: folio,
            probableDeliveryDate: today,
            customerName: `Cliente ${folio}`,
            deliveryAddressText: `Calle ${folio} 700`,
            contactPhone: '477 555 3131',
            deliveryWindowText: '09:00 a 14:00',
            lat: coords.lat,
            lng: coords.lng,
            validationId: validation.json().validationId,
          },
        });
        expect(res.statusCode, JSON.stringify(res.json())).toBe(201);
        return res.json().order as { id: string };
      };

      const orderA = await createOrder('CATP-1', { lat: 21.7811, lng: -101.4511 });
      const orderB = await createOrder('CATP-2', { lat: 21.7822, lng: -101.4522 });

      const materialize = await app.inject({
        method: 'GET',
        url: '/api/v1/dispatch/shipments',
        cookies: supervisorAuth,
      });
      expect(materialize.statusCode, JSON.stringify(materialize.json())).toBe(200);
      const shipmentFor = async (orderId: string): Promise<string> => {
        const res = await pool.query<{ shipment_id: string }>(
          'SELECT shipment_id FROM orders WHERE id = $1',
          [orderId],
        );
        return res.rows[0]!.shipment_id;
      };
      const shipmentA = await shipmentFor(orderA.id);
      const shipmentB = await shipmentFor(orderB.id);

      // ---- El viaje con dos entregas suma 2 × 20 minutos sobre OSRM (E09-REQ-22) ----
      const draftId = crypto.randomUUID();
      const reserved = await app.inject({
        method: 'POST',
        url: `/api/v1/dispatch/drafts/${draftId}/reservations`,
        cookies: supervisorAuth,
        payload: { shipmentIds: [shipmentA, shipmentB] },
      });
      expect(reserved.statusCode, JSON.stringify(reserved.json())).toBe(200);

      const tripRes = await app.inject({
        method: 'POST',
        url: '/api/v1/dispatch/trips',
        cookies: supervisorAuth,
        payload: {
          draftId,
          departureAt: midday,
          orderMode: 'manual',
          unitId: unit.id,
          operatorId: operator.id,
          stops: [
            { clientId: 'p-a', stopType: 'entrega', shipmentIds: [shipmentA] },
            { clientId: 'p-b', stopType: 'entrega', shipmentIds: [shipmentB] },
          ],
        },
      });
      expect(tripRes.statusCode, JSON.stringify(tripRes.json())).toBe(201);
      const savedTrip = tripRes.json() as {
        trip: { id: string; totalDurationSeconds: number; plannedReturnAt: string };
        stops: Array<{ stopType: string; serviceMinutes: number; etaAt: string }>;
        plannedRoute: { serviceSeconds: number; totalDurationSeconds: number; computedAt: string };
      };
      const tripId = savedTrip.trip.id;
      const deliveries = savedTrip.stops.filter((stop) => stop.stopType === 'entrega');
      expect(deliveries).toHaveLength(2);
      expect(deliveries.map((stop) => stop.serviceMinutes)).toEqual([20, 20]);
      const osrmSeconds = 3 * 600; // salida → entrega → entrega → centro
      const serviceSeconds = 40 * 60; // 2 × 20 minutos de servicio
      expect(savedTrip.plannedRoute.serviceSeconds).toBe(serviceSeconds);
      expect(savedTrip.plannedRoute.totalDurationSeconds).toBe(osrmSeconds + serviceSeconds);
      expect(savedTrip.trip.totalDurationSeconds).toBe(osrmSeconds + serviceSeconds);
      expect(savedTrip.trip.plannedReturnAt).toBe(
        new Date(new Date(midday).getTime() + (osrmSeconds + serviceSeconds) * 1000).toISOString(),
      );
      const savedEtas = savedTrip.stops.map((stop) => stop.etaAt);
      const savedComputedAt = savedTrip.plannedRoute.computedAt;

      // ---- El plazo de 30 minutos vence la reserva de un envío nuevo ----
      const orderC = await createOrder('CATP-3', { lat: 21.7833, lng: -101.4533 });
      const materializeC = await app.inject({
        method: 'GET',
        url: '/api/v1/dispatch/shipments',
        cookies: supervisorAuth,
      });
      expect(materializeC.statusCode).toBe(200);
      const shipmentC = await shipmentFor(orderC.id);
      const expiryDraft = crypto.randomUUID();
      const reservedC = await app.inject({
        method: 'POST',
        url: `/api/v1/dispatch/drafts/${expiryDraft}/reservations`,
        cookies: supervisorAuth,
        payload: { shipmentIds: [shipmentC] },
      });
      expect(reservedC.statusCode, JSON.stringify(reservedC.json())).toBe(200);
      const reservation = reservedC.json().reservations[0] as {
        reservedAt: string;
        expiresAt: string;
      };
      expect(
        (new Date(reservation.expiresAt).getTime() - new Date(reservation.reservedAt).getTime()) /
          1000,
      ).toBe(30 * 60);
      const storedExpiry = await pool.query<{ seconds: number }>(
        `SELECT EXTRACT(EPOCH FROM (expires_at - last_action_at))::int AS seconds
         FROM dispatch_reservations
         WHERE shipment_id = $1 AND released_at IS NULL`,
        [shipmentC],
      );
      expect(storedExpiry.rows[0]!.seconds).toBe(30 * 60);
      await app.inject({
        method: 'DELETE',
        url: `/api/v1/dispatch/drafts/${expiryDraft}/reservations`,
        cookies: supervisorAuth,
      });

      // ---- Mover los parámetros no toca el viaje ya guardado (E09-REQ-22) ----
      const changed = await app.inject({
        method: 'PUT',
        url: '/api/v1/admin/catalogos/parametros',
        cookies: adminAuth,
        payload: { stopServiceMinutes: 45, dispatchReservationMinutes: 60 },
      });
      expect(changed.statusCode, JSON.stringify(changed.json())).toBe(200);
      expect(changed.json()).toMatchObject({
        stopServiceMinutes: 45,
        dispatchReservationMinutes: 60,
        updatedByName: 'Roberto Salazar',
      });
      const movedRow = await settingsRow();
      expect(movedRow).toMatchObject({
        stop_service_minutes: 45,
        dispatch_reservation_minutes: 60,
        dispatch_settings_updated_by: adminId,
      });
      expect(movedRow!.dispatch_settings_updated_at!.getTime()).toBeGreaterThan(createdAuditAt);

      const detailAfterChange = await app.inject({
        method: 'GET',
        url: `/api/v1/dispatch/trips/${tripId}`,
        cookies: supervisorAuth,
      });
      expect(detailAfterChange.statusCode, JSON.stringify(detailAfterChange.json())).toBe(200);
      const unchanged = detailAfterChange.json() as {
        trip: { totalDurationSeconds: number };
        stops: Array<{ serviceMinutes: number; etaAt: string }>;
        plannedRoute: { serviceSeconds: number; totalDurationSeconds: number; computedAt: string };
      };
      expect(unchanged.stops.map((stop) => stop.serviceMinutes)).toEqual(
        savedTrip.stops.map((stop) => stop.serviceMinutes),
      );
      expect(unchanged.stops.map((stop) => stop.etaAt)).toEqual(savedEtas);
      expect(unchanged.plannedRoute.serviceSeconds).toBe(serviceSeconds);
      expect(unchanged.plannedRoute.totalDurationSeconds).toBe(osrmSeconds + serviceSeconds);
      expect(unchanged.plannedRoute.computedAt).toBe(savedComputedAt);
      expect(unchanged.trip.totalDurationSeconds).toBe(osrmSeconds + serviceSeconds);

      const storedStops = await pool.query<{ service_minutes: number }>(
        `SELECT service_minutes FROM trip_stops WHERE trip_id = $1 ORDER BY sequence`,
        [tripId],
      );
      expect(storedStops.rows.map((row) => row.service_minutes)).toEqual([20, 20]);

      // ---- BUG-01/02: la conclusión de una cancelación no absorbe el parámetro ----
      const cancelRequest = await app.inject({
        method: 'POST',
        url: `/api/v1/orders/${orderA.id}/request-cancellation`,
        cookies: vendorAuth,
        payload: { reason: 'Prueba de costura' },
      });
      expect(cancelRequest.statusCode, JSON.stringify(cancelRequest.json())).toBe(200);
      const concludedTrip = await app.inject({
        method: 'POST',
        url: `/api/v1/dispatch/trips/${tripId}/conclude-cancellation`,
        cookies: supervisorAuth,
        payload: { orderId: orderA.id, reason: 'Prueba de costura' },
      });
      expect(concludedTrip.statusCode, JSON.stringify(concludedTrip.json())).toBe(200);
      const afterCancellation = concludedTrip.json() as {
        trip: { status: string; totalDurationSeconds: number; plannedReturnAt: string };
        stops: Array<{ stopType: string; serviceMinutes: number }>;
        plannedRoute: { serviceSeconds: number; totalDurationSeconds: number };
      };
      expect(afterCancellation.trip.status).toBe('asignado');
      expect(afterCancellation.stops).toHaveLength(1);
      expect(afterCancellation.stops[0]).toMatchObject({ stopType: 'entrega', serviceMinutes: 20 });
      const remainingOsrmSeconds = 2 * 600; // salida → entrega → centro
      expect(afterCancellation.plannedRoute.serviceSeconds).toBe(20 * 60);
      expect(afterCancellation.plannedRoute.totalDurationSeconds).toBe(
        remainingOsrmSeconds + 20 * 60,
      );
      expect(afterCancellation.trip.totalDurationSeconds).toBe(remainingOsrmSeconds + 20 * 60);
      expect(afterCancellation.trip.plannedReturnAt).toBe(
        new Date(new Date(midday).getTime() + (remainingOsrmSeconds + 20 * 60) * 1000).toISOString(),
      );
      const routeVersions = await pool.query<{
        version: number;
        is_current: boolean;
        service_seconds: number;
      }>(
        `SELECT version, is_current, service_seconds
         FROM trip_planned_routes
         WHERE trip_id = $1
         ORDER BY version`,
        [tripId],
      );
      expect(
        routeVersions.rows.map((row) => ({
          version: row.version,
          isCurrent: row.is_current,
          serviceSeconds: row.service_seconds,
        })),
      ).toEqual([
        { version: 1, isCurrent: false, serviceSeconds: 40 * 60 },
        { version: 2, isCurrent: true, serviceSeconds: 20 * 60 },
      ]);
      const remainingStops = await pool.query<{ service_minutes: number }>(
        `SELECT service_minutes FROM trip_stops WHERE trip_id = $1 ORDER BY sequence`,
        [tripId],
      );
      expect(remainingStops.rows.map((row) => row.service_minutes)).toEqual([20]);

      // INV-15: `company_settings` conserva exactamente sus columnas, sin
      // `empresa_id` ni ninguna otra llave de empresa. Los seis parámetros del
      // seguimiento llegan con E05 (`AD-39`) y su par de auditoría con la
      // migración aditiva de E09-S4, que no duplica el `updated_by` genérico;
      // E07 suma el radio de ciudad y la fase de puerta sin columna de empresa.
      const companyColumns = await pool.query<{ column_name: string }>(
        `SELECT column_name
         FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'company_settings'`,
      );
      expect(companyColumns.rows.map((row) => row.column_name).sort()).toEqual([
        'address_text',
        'corralon_expected_arrival',
        'corralon_tolerance_minutes',
        'device_city_radius_km',
        'device_gate_phase',
        'dispatch_reservation_minutes',
        'dispatch_settings_updated_at',
        'dispatch_settings_updated_by',
        'dist_center_lat',
        'dist_center_lng',
        'dist_center_updated_at',
        'dist_center_updated_by',
        'id',
        'legal_name',
        'monthly_min_comparable_km',
        'monthly_min_comparable_trips',
        'phone',
        'rfc',
        'stop_service_minutes',
        'telemetry_corridor_width_m',
        'telemetry_settings_updated_at',
        'telemetry_settings_updated_by',
        'telemetry_stop_radius_m',
        'trade_name',
        'updated_at',
        'updated_by',
        'verdict_min_coverage',
        'verdict_reconciliation_hours',
      ]);
    } finally {
      await restoreCompany();
    }
  }, 120_000);

  /* ------------------------------------------------------------------ *
   * E09-S4 — Corralón y parámetros del seguimiento (REQ-01..06, AD-39)
   * ------------------------------------------------------------------ */

  it('supports E09-S4: corralón y parámetros del seguimiento con autor y hora (REQ-01..06)', async () => {
    // Autosuficiente: corre sola o después de E01/E02/E09-S1..S3.
    const TZ_E09 = 'America/Mexico_City';
    await ensureBaseAdmin(pool);

    await ensureUser(pool, 's.corralon', 'Sofía Corralón', 'supervisor', 'Seguimiento123!');
    await ensureUser(pool, 'd.corralon', 'Dueña Corralón', 'dueno', 'Seguimiento123!');


    const adminAuth = {
      [SESSION_COOKIE_NAME]: await loginAs(app, 'r.salazar', 'AdminPassword123!'),
    };
    const supervisorAuth = {
      [SESSION_COOKIE_NAME]: await loginAs(app, 's.corralon', 'Seguimiento123!'),
    };
    const ownerAuth = {
      [SESSION_COOKIE_NAME]: await loginAs(app, 'd.corralon', 'Seguimiento123!'),
    };
    const adminId = (
      await pool.query<{ id: string }>(
        `SELECT id FROM users WHERE lower(username) = 'r.salazar'`,
      )
    ).rows[0]!.id;

    const companySnapshot = (
      await pool.query<Record<string, unknown>>('SELECT * FROM company_settings WHERE id = 1')
    ).rows[0];
    const restoreCompany = async () => {
      if (!companySnapshot) {
        await pool.query('DELETE FROM company_settings WHERE id = 1');
        return;
      }
      const columns = Object.keys(companySnapshot);
      const assignments = columns
        .filter((column) => column !== 'id')
        .map((column) => `${column} = EXCLUDED.${column}`)
        .join(', ');
      await pool.query(
        `INSERT INTO company_settings (${columns.join(', ')})
         VALUES (${columns.map((_, index) => `$${index + 1}`).join(', ')})
         ON CONFLICT (id) DO UPDATE SET ${assignments}`,
        columns.map((column) => companySnapshot[column]),
      );
    };

    const center = { lat: 21.10421, lng: -101.62184 };
    const corralonRows = () =>
      pool.query<{
        id: string;
        name: string;
        lat: string;
        lng: string;
        radius_m: number;
        is_active: boolean;
        created_by: string | null;
        updated_by: string | null;
        updated_at: Date;
      }>(
        `SELECT id, name, lat, lng, radius_m, is_active, created_by, updated_by, updated_at
           FROM geofences
          WHERE kind = 'corralon'
          ORDER BY created_at`,
      );
    const saveCenter = (lat: number, lng: number) =>
      app.inject({
        method: 'PUT',
        url: '/api/v1/admin/company',
        cookies: adminAuth,
        payload: {
          legalName: 'Materiales del Bajío SA',
          tradeName: 'Matriz Norte',
          addressText: 'Blvd Aeropuerto Km 3.2',
          distCenterLat: lat,
          distCenterLng: lng,
        },
      });

    const unitIds: string[] = [];
    /** La unidad de la evidencia no se borra: `geofence_events` es append-only. */
    const retiredUnitIds: string[] = [];
    const operatorIds: string[] = [];
    let closedTripId: string | null = null;
    let evalTripId: string | null = null;

    // La prueba borra y recrea corralones y abre avisos: se fotografía lo que
    // había para devolverlo tal cual y no tocar lo ajeno.
    const corralonSnapshot = (
      await pool.query<Record<string, unknown>>(
        `SELECT * FROM geofences WHERE kind = 'corralon' ORDER BY created_at`,
      )
    ).rows;
    const restoreCorralones = async () => {
      await pool.query(`DELETE FROM geofences WHERE kind = 'corralon'`);
      for (const row of corralonSnapshot) {
        const columns = Object.keys(row);
        await pool.query(
          `INSERT INTO geofences (${columns.join(', ')})
           VALUES (${columns.map((_, index) => `$${index + 1}`).join(', ')})`,
          columns.map((column) => row[column]),
        );
      }
    };
    const alertsBefore = new Set(
      (await pool.query<{ id: string }>(`SELECT id FROM alerts`)).rows.map((row) => row.id),
    );
    const nonce = () => Math.floor(Math.random() * 90_000) + 1;

    try {
      // ---- Una instalación sin corralón gana la geocerca al guardar el centro ----
      await pool.query(`DELETE FROM company_settings WHERE id = 1`);
      await pool.query(`DELETE FROM geofences WHERE kind = 'corralon'`);

      const savedCenter = await saveCenter(center.lat, center.lng);
      expect(savedCenter.statusCode, JSON.stringify(savedCenter.json())).toBe(200);

      const seeded = await corralonRows();
      expect(seeded.rows).toHaveLength(1);
      expect(seeded.rows[0]).toMatchObject({
        name: 'Corralón',
        radius_m: 200,
        is_active: true,
        // La siembra es un acto humano: lleva autor de alta (REQ-02).
        created_by: adminId,
        updated_by: null,
      });
      expect(Number(seeded.rows[0]!.lat)).toBeCloseTo(center.lat, 5);
      expect(Number(seeded.rows[0]!.lng)).toBeCloseTo(center.lng, 5);
      const corralonId = seeded.rows[0]!.id;

      // `corralonConfigured` sale de la geocerca, no del centro (REQ-05).
      const statusAfterSeed = await app.inject({
        method: 'GET',
        url: '/api/v1/telemetry/ingest/status',
        cookies: supervisorAuth,
      });
      expect(statusAfterSeed.statusCode).toBe(200);
      expect(statusAfterSeed.json().corralonConfigured).toBe(true);

      // ---- La pantalla lee el corralón y los parámetros con su autor ----
      const tracking = await app.inject({
        method: 'GET',
        url: '/api/v1/admin/seguimiento',
        cookies: adminAuth,
      });
      expect(tracking.statusCode, JSON.stringify(tracking.json())).toBe(200);
      expect(tracking.json().corralon).toMatchObject({
        id: corralonId,
        name: 'Corralón',
        radiusM: 200,
        isActive: true,
        // Sin `updated_by`, el autor del alta.
        updatedByName: 'Roberto Salazar',
      });
      expect(tracking.json().settings).toMatchObject({
        // Fila sembrada por migración: nadie la ha firmado (REQ-03).
        updatedAt: null,
        updatedByName: null,
        corridorWidthM: 500,
        stopRadiusM: 150,
        verdictMinCoverage: 0.8,
        verdictReconciliationHours: 72,
      });
      expect(tracking.json().settings.corralonExpectedArrival).toMatch(/^\d{2}:\d{2}$/);

      // ---- El corralón sembrado lo consume el evaluador (REQ-02, REQ-05) ----
      // Un viaje asignado de hoy y dos puntos —dentro del pin sembrado y fuera—
      // deben producir la salida y la señal de arranque: la geocerca que creó
      // guardar el centro es la misma que lee el ingestor.
      const evalUnit = await pool.query<{ id: string }>(
        `INSERT INTO units (code, plate) VALUES ('COR-EVAL', 'COR-EV-PL') RETURNING id`,
      );
      const evalUnitId = evalUnit.rows[0]!.id;
      retiredUnitIds.push(evalUnitId);
      const evalOperator = await pool.query<{ id: string }>(
        `INSERT INTO operators (full_name) VALUES ('Operador Evaluador') RETURNING id`,
      );
      const evalNow = new Date();
      const insideAt = new Date(evalNow.getTime() - 120_000);
      const outsideAt = new Date(evalNow.getTime() - 60_000);
      const evalDay = getTodayInTimezone(TZ_E09, outsideAt);
      const evalTripNumber = (
        await pool.query<{ next: string }>(
          `SELECT (coalesce(max(trip_number), 0) + 1)::text AS next
             FROM trips
            WHERE operational_date = $1::date`,
          [evalDay],
        )
      ).rows[0]!.next;
      const evalTrip = await pool.query<{ id: string }>(
        `INSERT INTO trips (
           operational_date, trip_number, unit_id, operator_id, status,
           planned_departure_at, planned_return_at, created_by
         )
         VALUES ($1::date, $2, $3, $4, 'asignado', $5, $6, $7)
         RETURNING id`,
        [
          evalDay,
          Number(evalTripNumber),
          evalUnitId,
          evalOperator.rows[0]!.id,
          new Date(evalNow.getTime() + 30 * 60_000),
          new Date(evalNow.getTime() + 90 * 60_000),
          adminId,
        ],
      );
      // El viaje del evaluador no se borra —`geofence_events.trip_id` lo
      // referencia y la evidencia es append-only—: se cancela en la limpieza.
      evalTripId = evalTrip.rows[0]!.id;
      const evalClient = await pool.connect();
      try {
        await withTransactionOnClient(evalClient, async (tx) => {
          await evaluateGeofences(
            tx,
            {
              unitId: evalUnitId,
              pointId: crypto.randomUUID(),
              originTime: insideAt,
              lat: center.lat,
              lng: center.lng,
            },
            { appTimezone: TZ_E09 },
          );
          const exit = await evaluateGeofences(
            tx,
            {
              unitId: evalUnitId,
              pointId: crypto.randomUUID(),
              originTime: outsideAt,
              lat: center.lat + 0.004,
              lng: center.lng,
            },
            { appTimezone: TZ_E09 },
          );
          expect(exit.startTrip).toEqual({ unitId: evalUnitId, occurredAt: outsideAt });
        });
      } finally {
        evalClient.release();
      }
      const exitEvents = await pool.query<{ event: string; geofence_key: string }>(
        `SELECT event, geofence_key
           FROM geofence_events
          WHERE unit_id = $1 AND event = 'salida'`,
        [evalUnitId],
      );
      expect(exitEvents.rows).toEqual([
        { event: 'salida', geofence_key: `corralon:${corralonId}` },
      ]);

      // ---- Mover el centro no pisa ni duplica el corralón (REQ-02) ----
      const moved = await saveCenter(21.2, -101.7);
      expect(moved.statusCode, JSON.stringify(moved.json())).toBe(200);
      const afterMove = await corralonRows();
      expect(afterMove.rows).toHaveLength(1);
      expect(afterMove.rows[0]!.id).toBe(corralonId);
      expect(Number(afterMove.rows[0]!.lat)).toBeCloseTo(center.lat, 5);
      expect(Number(afterMove.rows[0]!.lng)).toBeCloseTo(center.lng, 5);

      // ---- Alta manual: nombre, pin y radio con autor y hora (REQ-01) ----
      const manual = await app.inject({
        method: 'PUT',
        url: '/api/v1/admin/seguimiento/corralon',
        cookies: adminAuth,
        payload: { name: 'Patio Norte', lat: 21.11, lng: -101.63, radiusM: 5000 },
      });
      expect(manual.statusCode, JSON.stringify(manual.json())).toBe(200);
      expect(manual.json()).toMatchObject({
        id: corralonId,
        name: 'Patio Norte',
        lat: 21.11,
        lng: -101.63,
        radiusM: 5000,
        isActive: true,
        updatedByName: 'Roberto Salazar',
      });
      const afterManual = await corralonRows();
      expect(afterManual.rows[0]).toMatchObject({
        created_by: adminId,
        updated_by: adminId,
      });
      expect(afterManual.rows[0]!.updated_at).toBeInstanceOf(Date);

      // Pin vacío, media coordenada, `(0, 0)` y radio fuera del CHECK no escriben.
      for (const payload of [
        { name: 'Patio', lat: null, lng: null, radiusM: 200 },
        { name: 'Patio', lat: 21.1, lng: null, radiusM: 200 },
        { name: 'Patio', lat: 0, lng: 0, radiusM: 200 },
        { name: 'Patio', lat: 21.1, lng: -101.6, radiusM: 9 },
        { name: 'Patio', lat: 21.1, lng: -101.6, radiusM: 5001 },
      ]) {
        const invalid = await app.inject({
          method: 'PUT',
          url: '/api/v1/admin/seguimiento/corralon',
          cookies: adminAuth,
          payload,
        });
        expect(invalid.statusCode, JSON.stringify(payload)).toBe(400);
        expect(invalid.json().code).toBe('VALIDATION_ERROR');
        expect(
          Object.keys(invalid.json().fields).some((key) => key === 'pin' || key === 'radiusM'),
        ).toBe(true);
      }
      const unchanged = await corralonRows();
      expect(unchanged.rows).toHaveLength(1);
      expect(unchanged.rows[0]).toMatchObject({
        name: 'Patio Norte',
        radius_m: 5000,
        is_active: true,
      });
      expect(Number(unchanged.rows[0]!.lat)).toBeCloseTo(21.11, 5);

      // Solo un corralón activo (el índice parcial no se sortea).
      await expect(
        pool.query(
          `INSERT INTO geofences (kind, name, lat, lng, radius_m)
           VALUES ('corralon', 'Patio duplicado', 21.2, -101.7, 200)`,
        ),
      ).rejects.toMatchObject({ code: '23505' });

      // ---- La evidencia histórica sobrevive a la edición del pin (REQ-01) ----
      const evidenceUnit = await pool.query<{ id: string }>(
        `INSERT INTO units (code, plate) VALUES ('COR-EVIDENCIA', 'COR-EV-PL') RETURNING id`,
      );
      const evidenceUnitId = evidenceUnit.rows[0]!.id;
      retiredUnitIds.push(evidenceUnitId);
      await pool.query(
        `INSERT INTO geofence_events (
           unit_id, trip_id, geofence_kind, geofence_key, event, origin_time, point_id
         )
         VALUES ($1, NULL, 'corralon', $2, 'entrada', now() - interval '2 hours', $3)`,
        [evidenceUnitId, `corralon:${corralonId}`, crypto.randomUUID()],
      );

      // Estado derivado de una permanencia anterior: editar el pin debe
      // invalidarlo para que el siguiente punto no emita un cruce fantasma.
      await pool.query(
        `INSERT INTO unit_geofence_state (unit_id, geofence_key, inside, since, evidence_count)
         VALUES ($1, $2, true, now() - interval '10 minutes', 2)
         ON CONFLICT (unit_id, geofence_key) DO UPDATE SET
           inside = true,
           since = now() - interval '10 minutes',
           evidence_count = 2`,
        [evalUnitId, `corralon:${corralonId}`],
      );

      const pinEdit = await app.inject({
        method: 'PUT',
        url: '/api/v1/admin/seguimiento/corralon',
        cookies: adminAuth,
        payload: { name: 'Patio Norte', lat: 21.12, lng: -101.64, radiusM: 300 },
      });
      expect(pinEdit.statusCode, JSON.stringify(pinEdit.json())).toBe(200);
      const staleState = await pool.query(
        `SELECT 1 FROM unit_geofence_state WHERE geofence_key = $1`,
        [`corralon:${corralonId}`],
      );
      expect(staleState.rows).toHaveLength(0);

      const survived = await pool.query<{ geofence_key: string; event: string }>(
        `SELECT geofence_key, event
           FROM geofence_events
          WHERE unit_id = $1`,
        [evidenceUnitId],
      );
      expect(survived.rows).toHaveLength(1);
      expect(survived.rows[0]).toEqual({
        geofence_key: `corralon:${corralonId}`,
        event: 'entrada',
      });

      // ---- Los seis parámetros se validan contra el CHECK (REQ-03) ----
      const validParams = {
        corridorWidthM: 500,
        stopRadiusM: 150,
        corralonExpectedArrival: '00:00',
        corralonToleranceMinutes: 0,
        verdictMinCoverage: 0.95,
        verdictReconciliationHours: 48,
      };
      for (const payload of [
        { ...validParams, corridorWidthM: 50 },
        { ...validParams, corridorWidthM: 5001 },
        { ...validParams, stopRadiusM: 10 },
        { ...validParams, stopRadiusM: 1001 },
        { ...validParams, corralonExpectedArrival: '25:00' },
        { ...validParams, corralonToleranceMinutes: 721 },
        { ...validParams, verdictMinCoverage: 0 },
        { ...validParams, verdictMinCoverage: 1.5 },
        { ...validParams, verdictReconciliationHours: 0 },
        { ...validParams, verdictReconciliationHours: 721 },
      ]) {
        const invalid = await app.inject({
          method: 'PUT',
          url: '/api/v1/admin/seguimiento/parametros',
          cookies: adminAuth,
          payload,
        });
        expect(invalid.statusCode, JSON.stringify(payload)).toBe(400);
        expect(invalid.json().code).toBe('VALIDATION_ERROR');
        expect(Object.keys(invalid.json().fields).length).toBeGreaterThan(0);
      }

      const dispatchBefore = await pool.query<{
        stop_service_minutes: number;
        dispatch_reservation_minutes: number;
        dispatch_settings_updated_by: string | null;
        dispatch_settings_updated_at: Date | null;
      }>(
        `SELECT stop_service_minutes, dispatch_reservation_minutes,
                dispatch_settings_updated_by, dispatch_settings_updated_at
           FROM company_settings
          WHERE id = 1`,
      );

      const savedParams = await app.inject({
        method: 'PUT',
        url: '/api/v1/admin/seguimiento/parametros',
        cookies: adminAuth,
        payload: validParams,
      });
      expect(savedParams.statusCode, JSON.stringify(savedParams.json())).toBe(200);
      expect(savedParams.json()).toMatchObject({
        corridorWidthM: 500,
        stopRadiusM: 150,
        corralonExpectedArrival: '00:00',
        corralonToleranceMinutes: 0,
        verdictMinCoverage: 0.95,
        verdictReconciliationHours: 48,
        updatedByName: 'Roberto Salazar',
      });
      expect(savedParams.json().updatedAt).toEqual(expect.any(String));

      const settingsRow = await pool.query<{
        telemetry_settings_updated_by: string | null;
        telemetry_settings_updated_at: Date | null;
        stop_service_minutes: number;
        dispatch_reservation_minutes: number;
        dispatch_settings_updated_by: string | null;
        dispatch_settings_updated_at: Date | null;
        verdict_min_coverage: string;
        corralon_expected_arrival: string;
      }>(
        `SELECT telemetry_settings_updated_by, telemetry_settings_updated_at,
                stop_service_minutes, dispatch_reservation_minutes,
                dispatch_settings_updated_by, dispatch_settings_updated_at,
                verdict_min_coverage, corralon_expected_arrival::text
           FROM company_settings
          WHERE id = 1`,
      );
      expect(settingsRow.rows[0]).toMatchObject({
        telemetry_settings_updated_by: adminId,
        // El despacho conserva su propio autor y hora: otro grupo, otra fila.
        dispatch_settings_updated_by: dispatchBefore.rows[0]!.dispatch_settings_updated_by,
        stop_service_minutes: dispatchBefore.rows[0]!.stop_service_minutes,
      });
      expect(settingsRow.rows[0]!.telemetry_settings_updated_at).toBeInstanceOf(Date);
      expect(Number(settingsRow.rows[0]!.verdict_min_coverage)).toBeCloseTo(0.95, 4);
      expect(settingsRow.rows[0]!.corralon_expected_arrival).toBe('00:00:00');

      // ---- El alta habilita el aviso nocturno (REQ-05, KR-3.2) ----
      // Una unidad sin registro de entrada: la de la evidencia ya tiene uno y el
      // aviso busca la noche sin registro, no la permanencia.
      const alertUnit = await pool.query<{ id: string }>(
        `INSERT INTO units (code, plate) VALUES ('COR-ALERTA', 'COR-AL-PL') RETURNING id`,
      );
      const alertUnitId = alertUnit.rows[0]!.id;
      unitIds.push(alertUnitId);
      const checkRun = await runCorralonCheck({
        pool,
        appTimezone: TZ_E09,
        now: new Date(),
      });
      expect(checkRun.corralonConfigured).toBe(true);
      const outOfTimeAlerts = await pool.query<{ dedupe_key: string }>(
        `SELECT dedupe_key
           FROM alerts
          WHERE unit_id = $1 AND type = 'corralon_fuera_de_hora'`,
        [alertUnitId],
      );
      expect(outOfTimeAlerts.rows).toHaveLength(1);
      expect(outOfTimeAlerts.rows[0]!.dedupe_key).toMatch(/^corralon:/);

      // ---- El siguiente cierre usa el umbral vigente (0,95) (REQ-03) ----
      const operator = await pool.query<{ id: string }>(
        `INSERT INTO operators (full_name) VALUES ('Operador Corralón') RETURNING id`,
      );
      operatorIds.push(operator.rows[0]!.id);
      const closeOperatorId = operator.rows[0]!.id;
      const closeUnit = await pool.query<{ id: string }>(
        `INSERT INTO units (code, plate) VALUES ('COR-CIERRE', 'COR-CI-PL') RETURNING id`,
      );
      const closeUnitId = closeUnit.rows[0]!.id;
      unitIds.push(closeUnitId);

      const startedAt = new Date(Date.now() - 4 * 3600_000);
      const closedAt = new Date(Date.now() - 2 * 3600_000);
      // Fecha operativa y folio propios de la corrida: ninguna otra prueba ni
      // otra corrida simultánea puede chocar con este viaje.
      const closeDay = new Date(
        Date.UTC(2001, 0, 1) + Math.floor(Math.random() * 3650) * 86_400_000,
      )
        .toISOString()
        .slice(0, 10);
      const trip = await pool.query<{ id: string }>(
        `INSERT INTO trips (
           operational_date, trip_number, unit_id, operator_id, status,
           planned_departure_at, planned_return_at, started_at, start_source, created_by
         )
         VALUES ($1::date, $2, $3, $4, 'en_curso', $5, $6, $5, 'manual', $7)
         RETURNING id`,
        [closeDay, nonce(), closeUnitId, closeOperatorId, startedAt, closedAt, adminId],
      );
      closedTripId = trip.rows[0]!.id;
      await pool.query(
        `INSERT INTO trip_planned_routes (
           trip_id, version, is_current, order_mode, osrm_service, geometry, legs,
           total_duration_seconds, total_distance_meters, service_seconds, computed_at
         )
         VALUES ($1, 1, true, 'manual', 'route', '[]'::jsonb, '[]'::jsonb, 0, 0, 0, now())`,
        [closedTripId],
      );

      const closeClient = await pool.connect();
      try {
        await withTransactionOnClient(closeClient, (tx) =>
          closeTrip(tx, {
            tripId: closedTripId!,
            closeSource: 'manual',
            closedBy: adminId,
            closedAt,
          }),
        );
      } finally {
        closeClient.release();
      }

      const verdictRows = () =>
        pool.query<{
          verdict: string;
          threshold: string;
          evaluated_at: Date;
          frozen_at: Date | null;
        }>(
          `SELECT verdict, threshold, evaluated_at, frozen_at
             FROM trip_verdicts
            WHERE trip_id = $1`,
          [closedTripId],
        );
      const firstVerdict = await verdictRows();
      expect(firstVerdict.rows).toHaveLength(1);
      // El umbral guardado es el vigente al cerrar, no el de la migración.
      expect(Number(firstVerdict.rows[0]!.threshold)).toBeCloseTo(0.95, 4);

      // ---- Historia inmutable: congelado, umbral, rutas y viajes intactos (REQ-04) ----
      await pool.query(`UPDATE trip_verdicts SET frozen_at = now() WHERE trip_id = $1`, [
        closedTripId,
      ]);
      const frozenBefore = (await verdictRows()).rows[0]!;
      const tripBefore = (
        await pool.query<{ status: string; closed_at: Date; close_source: string }>(
          `SELECT status, closed_at, close_source FROM trips WHERE id = $1`,
          [closedTripId],
        )
      ).rows[0]!;
      const routesBefore = (
        await pool.query<{ version: number; is_current: boolean; geometry: unknown }>(
          `SELECT version, is_current, geometry
             FROM trip_planned_routes
            WHERE trip_id = $1`,
          [closedTripId],
        )
      ).rows;

      const lowerThreshold = await app.inject({
        method: 'PUT',
        url: '/api/v1/admin/seguimiento/parametros',
        cookies: adminAuth,
        payload: { ...validParams, verdictMinCoverage: 0.7, verdictReconciliationHours: 72 },
      });
      expect(lowerThreshold.statusCode, JSON.stringify(lowerThreshold.json())).toBe(200);

      const frozenAfter = (await verdictRows()).rows[0]!;
      expect(frozenAfter).toMatchObject({
        verdict: frozenBefore.verdict,
        threshold: frozenBefore.threshold,
      });
      expect(frozenAfter.evaluated_at.toISOString()).toBe(frozenBefore.evaluated_at.toISOString());
      expect(frozenAfter.frozen_at!.toISOString()).toBe(frozenBefore.frozen_at!.toISOString());
      const tripAfter = (
        await pool.query<{ status: string; closed_at: Date; close_source: string }>(
          `SELECT status, closed_at, close_source FROM trips WHERE id = $1`,
          [closedTripId],
        )
      ).rows[0]!;
      expect(tripAfter.status).toBe(tripBefore.status);
      expect(tripAfter.closed_at.toISOString()).toBe(tripBefore.closed_at.toISOString());
      expect(tripAfter.close_source).toBe(tripBefore.close_source);
      const routesAfter = (
        await pool.query<{ version: number; is_current: boolean; geometry: unknown }>(
          `SELECT version, is_current, geometry
             FROM trip_planned_routes
            WHERE trip_id = $1`,
          [closedTripId],
        )
      ).rows;
      expect(routesAfter).toEqual(routesBefore);

      // El evaluador tampoco reescribe un veredicto congelado: devuelve el
      // juicio guardado con `written: false` aunque el umbral vigente sea otro.
      const frozenEvalClient = await pool.connect();
      try {
        const frozenState = await evaluateTripVerdict(frozenEvalClient, {
          tripId: closedTripId,
        });
        expect(frozenState).toMatchObject({
          written: false,
          verdict: frozenBefore.verdict,
          threshold: Number(frozenBefore.threshold),
        });
        expect(frozenState!.frozenAt?.toISOString()).toBe(frozenBefore.frozen_at!.toISOString());
      } finally {
        frozenEvalClient.release();
      }
      const frozenRowAfterEval = (await verdictRows()).rows[0]!;
      expect(frozenRowAfterEval).toMatchObject({
        verdict: frozenBefore.verdict,
        threshold: frozenBefore.threshold,
      });
      expect(frozenRowAfterEval.evaluated_at.toISOString()).toBe(
        frozenBefore.evaluated_at.toISOString(),
      );

      // ---- Roles: supervisor y dueño leen el estado, no editan (REQ-06) ----
      for (const auth of [supervisorAuth, ownerAuth]) {
        const stateRead = await app.inject({
          method: 'GET',
          url: '/api/v1/telemetry/ingest/status',
          cookies: auth,
        });
        expect(stateRead.statusCode).toBe(200);

        const screen = await app.inject({
          method: 'GET',
          url: '/api/v1/admin/seguimiento',
          cookies: auth,
        });
        expect(screen.statusCode).toBe(403);
        expect(screen.json().code).toBe('FORBIDDEN');

        for (const [url, payload] of [
          [
            '/api/v1/admin/seguimiento/corralon',
            { name: 'Patio', lat: 21.1, lng: -101.6, radiusM: 200 },
          ],
          ['/api/v1/admin/seguimiento/parametros', validParams],
        ] as const) {
          const forbidden = await app.inject({
            method: 'PUT',
            url,
            cookies: auth,
            payload,
          });
          expect(forbidden.statusCode, url).toBe(403);
          expect(forbidden.json().code).toBe('FORBIDDEN');
        }
      }

      // ---- Un corralón de baja no se duplica y se reactiva al guardar (REQ-02) ----
      await pool.query(`UPDATE geofences SET is_active = false WHERE kind = 'corralon'`);
      const notSeeded = await saveCenter(center.lat, center.lng);
      expect(notSeeded.statusCode, JSON.stringify(notSeeded.json())).toBe(200);
      const afterDowngrade = await corralonRows();
      expect(afterDowngrade.rows).toHaveLength(1);
      expect(afterDowngrade.rows[0]).toMatchObject({ id: corralonId, is_active: false });

      const statusDowngraded = await app.inject({
        method: 'GET',
        url: '/api/v1/telemetry/ingest/status',
        cookies: supervisorAuth,
      });
      expect(statusDowngraded.json().corralonConfigured).toBe(false);

      const reactivated = await app.inject({
        method: 'PUT',
        url: '/api/v1/admin/seguimiento/corralon',
        cookies: adminAuth,
        payload: { name: 'Patio Norte', lat: 21.12, lng: -101.64, radiusM: 300 },
      });
      expect(reactivated.statusCode, JSON.stringify(reactivated.json())).toBe(200);
      expect(reactivated.json()).toMatchObject({ id: corralonId, radiusM: 300, isActive: true });
      const afterReactivate = await corralonRows();
      expect(afterReactivate.rows).toHaveLength(1);
      expect(afterReactivate.rows[0]).toMatchObject({ id: corralonId, is_active: true });

      const statusReactivated = await app.inject({
        method: 'GET',
        url: '/api/v1/telemetry/ingest/status',
        cookies: supervisorAuth,
      });
      expect(statusReactivated.json().corralonConfigured).toBe(true);

      // ---- El índice del nombre se traduce por la ruta (REQ-01) ----
      // Una segunda fila de baja con otro nombre hace saltar de verdad
      // `geofences_kind_name_uidx` al renombrar el corralón activo.
      const otherCorralon = await pool.query<{ id: string }>(
        `INSERT INTO geofences (kind, name, lat, lng, radius_m, is_active)
         VALUES ('corralon', 'Patio de apoyo', 21.3, -101.8, 100, false)
         RETURNING id`,
      );
      const nameTaken = await app.inject({
        method: 'PUT',
        url: '/api/v1/admin/seguimiento/corralon',
        cookies: adminAuth,
        payload: { name: 'Patio de apoyo', lat: 21.12, lng: -101.64, radiusM: 300 },
      });
      expect(nameTaken.statusCode, JSON.stringify(nameTaken.json())).toBe(400);
      expect(nameTaken.json().code).toBe('VALIDATION_ERROR');
      expect(nameTaken.json().fields.name).toBeTruthy();
      expect(JSON.stringify(nameTaken.json())).not.toMatch(/geofences_kind_name_uidx/);
      const afterNameConflict = await corralonRows();
      expect(afterNameConflict.rows).toHaveLength(2);
      expect(afterNameConflict.rows.find((row) => row.id === corralonId)).toMatchObject({
        name: 'Patio Norte',
        is_active: true,
      });
      expect(
        afterNameConflict.rows.some((row) => row.id === otherCorralon.rows[0]!.id),
      ).toBe(true);
    } finally {
      const alertUnitIds = [...unitIds, ...retiredUnitIds];
      if (alertUnitIds.length > 0) {
        await pool.query(`DELETE FROM alerts WHERE unit_id = ANY($1::uuid[])`, [alertUnitIds]);
      }
      // Solo las `corralon_fuera_de_hora` que no existían al empezar: las que
      // ya estaban no se tocan, y tampoco se borra por tipo a ciegas.
      await pool.query(
        `DELETE FROM alerts
          WHERE type = 'corralon_fuera_de_hora'
            AND NOT (id = ANY($1::uuid[]))`,
        [[...alertsBefore]],
      );
      if (closedTripId !== null) {
        // `dispatch_events` es append-only desde la migración 202612260004 (E03);
        // la bitácora del viaje de prueba se conserva y solo se retira el viaje.
        await pool.query(`DELETE FROM trips WHERE id = $1`, [closedTripId]);
      }
      // El viaje del evaluador queda referenciado por la evidencia: se cierra
      // como cancelado para que no cuente como abierto en el tablero.
      if (evalTripId !== null) {
        await pool.query(
          `UPDATE trips SET status = 'cancelado', cancelled_at = now() WHERE id = $1`,
          [evalTripId],
        );
      }
      if (unitIds.length > 0) {
        await pool.query(`DELETE FROM units WHERE id = ANY($1::uuid[])`, [unitIds]);
      }
      // La evidencia es append-only (`INV-17`): no se borra, así que la unidad
      // que la produjo se retira del barrido en vez de desaparecer con la fila.
      if (retiredUnitIds.length > 0) {
        await pool.query(`UPDATE units SET is_active = false WHERE id = ANY($1::uuid[])`, [
          retiredUnitIds,
        ]);
      }
      if (operatorIds.length > 0) {
        await pool.query(`DELETE FROM operators WHERE id = ANY($1::uuid[])`, [operatorIds]);
      }
      // Los corralones vuelven a como estaban antes de la prueba.
      await restoreCorralones();
      await restoreCompany();
    }
  }, 120_000);
});
