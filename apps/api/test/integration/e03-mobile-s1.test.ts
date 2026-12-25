import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { ERROR_CODES, normalizePairingCode } from '@geokontrol/core';
import { SESSION_COOKIE_NAME } from '../../src/auth/session.js';
import {
  TEST_DB_URL,
  createIntegrationEnvironment,
  createSessionUser,
  type IntegrationEnvironment,
} from '../support/index.js';

const MOBILE_HEADERS = {
  'x-gk-app-version': '1.0.0',
  'x-gk-app-build': '1',
};

function uniqueIp(seed: number): string {
  const a = 10 + (seed % 200);
  const b = 1 + ((seed * 7) % 250);
  const c = 1 + ((seed * 11) % 250);
  return `10.${a}.${b}.${c}`;
}

describe.skipIf(!TEST_DB_URL)('PostgreSQL 18 integration — E03-S1 mobile pairing and route sheet', () => {
  let env!: IntegrationEnvironment;
  let pool: Pool;
  let app: FastifyInstance;

  let supervisor: { userId: string; cookie: string };
  let dueno: { userId: string; cookie: string };
  let vendedor: { userId: string; cookie: string };
  let administrador: { userId: string; cookie: string };

  let tripA: string;
  let tripB: string;
  let tripC: string;
  let tripClosed: string;
  let tripCancelled: string;
  let orderId: string;
  let stopA1: string;
  let stopA2: string;

  let deviceA: string;
  let codeA: string;
  let tokenA: string;
  let deviceB: string;
  let tokenB: string;
  let deviceD: string;
  let tokenD: string;
  let ipCounter = 1;
  const nextIp = () => uniqueIp(ipCounter++);

  const supervisorCookies = () => ({ [SESSION_COOKIE_NAME]: supervisor.cookie });
  const mobileHeaders = (token?: string) => ({
    ...MOBILE_HEADERS,
    ...(token ? { authorization: `Bearer ${token}` } : {}),
  });

  async function createPairing(body: Record<string, unknown>, ip = nextIp()) {
    return app.inject({
      method: 'POST',
      url: '/api/v1/mobile-devices',
      cookies: supervisorCookies(),
      payload: body,
    });
  }

  async function redeem(code: string, clientId: string, ip = nextIp()) {
    return app.inject({
      method: 'POST',
      url: '/api/v1/mobile/pairing/redeem',
      headers: MOBILE_HEADERS,
      remoteAddress: ip,
      payload: { code, clientId, deviceModel: 'Pixel 8', osVersion: 'Android 15' },
    });
  }

  async function getSheet(token: string, headers: Record<string, string> = {}) {
    return app.inject({
      method: 'GET',
      url: '/api/v1/mobile/route-sheet',
      headers: { ...mobileHeaders(token), ...headers },
    });
  }

  async function queueStatus(token: string, queue: Record<string, unknown>) {
    return app.inject({
      method: 'POST',
      url: '/api/v1/mobile/queue-status',
      headers: mobileHeaders(token),
      payload: { queue },
    });
  }

  beforeAll(async () => {
    env = await createIntegrationEnvironment();
    pool = env.pool;
    app = env.app;

    supervisor = await createSessionUser(pool, {
      username: 's.mobile',
      fullName: 'Supervisora Móvil',
      role: 'supervisor',
      password: 'MobilePassword123!',
    });
    dueno = await createSessionUser(pool, {
      username: 'd.mobile',
      fullName: 'Dueño Móvil',
      role: 'dueno',
      password: 'MobilePassword123!',
    });
    vendedor = await createSessionUser(pool, {
      username: 'v.mobile',
      fullName: 'Vendedor Móvil',
      role: 'vendedor',
      password: 'MobilePassword123!',
    });
    administrador = await createSessionUser(pool, {
      username: 'a.mobile',
      fullName: 'Administrador Móvil',
      role: 'administrador',
      password: 'MobilePassword123!',
    });

    const unitIds: string[] = [];
    for (let index = 1; index <= 5; index += 1) {
      const result = await pool.query<{ id: string }>(
        `INSERT INTO units (code, plate, created_by) VALUES ($1, $2, $3) RETURNING id`,
        [`U-M${index}`, `PLM-000${index}`, supervisor.userId],
      );
      unitIds.push(result.rows[0]!.id);
    }
    const operator = await pool.query<{ id: string }>(
      `INSERT INTO operators (full_name, created_by) VALUES ('Luis Ramírez', $1) RETURNING id`,
      [supervisor.userId],
    );
    const operatorId = operator.rows[0]!.id;
    const assistant = await pool.query<{ id: string }>(
      `INSERT INTO assistants (full_name, created_by) VALUES ('Juan Pérez', $1) RETURNING id`,
      [supervisor.userId],
    );
    const assistantId = assistant.rows[0]!.id;

    const insertTrip = async (
      tripNumber: number,
      unitId: string,
      status: string,
    ): Promise<string> => {
      const result = await pool.query<{ id: string }>(
        `INSERT INTO trips (
           operational_date, trip_number, unit_id, operator_id, status,
           planned_departure_at, planned_return_at, started_at, closed_at, cancelled_at,
           created_by
         ) VALUES (
           DATE '2026-12-25', $1, $2, $3, $4,
           now(), now() + interval '4 hours',
           CASE WHEN $4 = 'en_curso' THEN now() END,
           CASE WHEN $4 = 'cerrado' THEN now() END,
           CASE WHEN $4 = 'cancelado' THEN now() END,
           $5
         ) RETURNING id`,
        [tripNumber, unitId, operatorId, status, supervisor.userId],
      );
      return result.rows[0]!.id;
    };

    tripA = await insertTrip(1, unitIds[0]!, 'en_curso');
    tripB = await insertTrip(2, unitIds[1]!, 'en_curso');
    tripC = await insertTrip(3, unitIds[2]!, 'asignado');
    tripClosed = await insertTrip(4, unitIds[3]!, 'cerrado');
    tripCancelled = await insertTrip(5, unitIds[4]!, 'cancelado');

    await pool.query(
      `INSERT INTO trip_assistants (trip_id, assistant_id, position) VALUES ($1, $2, 1)`,
      [tripA, assistantId],
    );

    const customer = await pool.query<{ id: string }>(
      `INSERT INTO customers (name, normalized_name, phone, created_by)
       VALUES ('Ferretería del Norte', 'ferreteria del norte', '477 222 3344', $1)
       RETURNING id`,
      [supervisor.userId],
    );
    const customerId = customer.rows[0]!.id;
    const deliveryPoint = await pool.query<{ id: string }>(
      `INSERT INTO delivery_points (
         customer_id, address_text, lat, lng, last_verified_at, created_by, updated_by
       ) VALUES ($1, 'Av. Industria 120', 21.11, -101.63, now(), $2, $2)
       RETURNING id`,
      [customerId, supervisor.userId],
    );
    const deliveryPointId = deliveryPoint.rows[0]!.id;
    const validation = await pool.query<{ id: string }>(
      `INSERT INTO osrm_validations (
         requested_by, origin_lat, origin_lng, dest_lat, dest_lng, outcome,
         eta_seconds, distance_meters, snap_distance_meters, http_status
       ) VALUES ($1, 21.10, -101.62, 21.11, -101.63, 'ruta_disponible', 1200, 15000, 20, 200)
       RETURNING id`,
      [supervisor.userId],
    );
    const validationId = validation.rows[0]!.id;
    const order = await pool.query<{ id: string }>(
      `INSERT INTO orders (
         erp_folio, probable_delivery_date, customer_id, customer_name_snapshot,
         delivery_point_id, delivery_address_snapshot, delivery_references_snapshot,
         delivery_lat, delivery_lng, contact_phone, delivery_window_text,
         dist_center_lat, dist_center_lng, initial_eta_seconds, initial_distance_meters,
         osrm_snap_distance_meters, osrm_validation_id, status, created_by
       ) VALUES (
         'ERP-10482', DATE '2026-12-25', $1, 'Ferretería del Norte',
         $2, 'Av. Industria 120', 'Portón azul',
         21.11, -101.63, '477 222 3344', '09:00 a 14:00',
         21.10, -101.62, 1200, 15000,
         20, $3, 'asignado', $4
       ) RETURNING id`,
      [customerId, deliveryPointId, validationId, supervisor.userId],
    );
    orderId = order.rows[0]!.id;

    const stop1 = await pool.query<{ id: string }>(
      `INSERT INTO trip_stops (
         trip_id, sequence, stop_type, delivery_point_id, label, lat, lng
       ) VALUES ($1, 1, 'entrega', $2, 'Ferretería del Norte', 21.11, -101.63)
       RETURNING id`,
      [tripA, deliveryPointId],
    );
    stopA1 = stop1.rows[0]!.id;
    const stop2 = await pool.query<{ id: string }>(
      `INSERT INTO trip_stops (
         trip_id, sequence, stop_type, label
       ) VALUES ($1, 2, 'comida', 'Comida en ruta')
       RETURNING id`,
      [tripA],
    );
    stopA2 = stop2.rows[0]!.id;
    await pool.query(
      `INSERT INTO trip_stop_orders (trip_stop_id, order_id) VALUES ($1, $2)`,
      [stopA1, orderId],
    );
  }, 120_000);

  afterAll(async () => {
    await env?.close();
  }, 30_000);

  it('enforces roles, cookie/device separation and additive migrations without empresa_id', async () => {
    const listSupervisor = await app.inject({
      method: 'GET',
      url: '/api/v1/mobile-devices',
      cookies: supervisorCookies(),
    });
    expect(listSupervisor.statusCode).toBe(200);
    expect(listSupervisor.json()).toMatchObject({
      items: [],
      counts: { total: 0, vinculado: 0, pendiente_canje: 0, revocado: 0 },
    });

    for (const cookie of [dueno.cookie, vendedor.cookie, administrador.cookie]) {
      const blocked = await app.inject({
        method: 'GET',
        url: '/api/v1/mobile-devices',
        cookies: { [SESSION_COOKIE_NAME]: cookie },
      });
      expect(blocked.statusCode).toBe(403);
      expect(blocked.json().code).toBe(ERROR_CODES.FORBIDDEN);
      const createBlocked = await app.inject({
        method: 'POST',
        url: '/api/v1/mobile-devices',
        cookies: { [SESSION_COOKIE_NAME]: cookie },
        payload: { tripId: tripA },
      });
      expect(createBlocked.statusCode).toBe(403);
    }

    const unauth = await app.inject({ method: 'GET', url: '/api/v1/mobile-devices' });
    expect(unauth.statusCode).toBe(401);

    // La cookie web no autoriza rutas móviles y el token de dispositivo no abre rutas web.
    const cookieOnMobile = await app.inject({
      method: 'GET',
      url: '/api/v1/mobile/route-sheet',
      cookies: supervisorCookies(),
      headers: MOBILE_HEADERS,
    });
    expect(cookieOnMobile.statusCode).toBe(401);

    // Sin empresa_id en tablas E03.
    const columns = await pool.query<{ table_name: string; column_name: string }>(
      `SELECT table_name, column_name
         FROM information_schema.columns
        WHERE table_name LIKE 'mobile_%' AND column_name = 'empresa_id'`,
    );
    expect(columns.rows).toEqual([]);

    // La migración 202612260005 tiene el índice único parcial de teléfono activo.
    const index = await pool.query<{ indexdef: string }>(
      `SELECT indexdef FROM pg_indexes WHERE indexname = 'mobile_devices_active_trip_uidx'`,
    );
    expect(index.rows[0]?.indexdef).toContain('UNIQUE');
    expect(index.rows[0]?.indexdef).toContain('status');
    expect(index.rows[0]?.indexdef).toContain('vinculado');
  });

  it('issues pairing codes for eligible trips, validates eligibility and reissues invalidating the old code', async () => {
    const closed = await createPairing({ tripId: tripClosed });
    expect(closed.statusCode).toBe(409);
    expect(closed.json().code).toBe(ERROR_CODES.PAIRING_TRIP_NOT_ELIGIBLE);
    const cancelled = await createPairing({ tripId: tripCancelled });
    expect(cancelled.statusCode).toBe(409);
    expect(cancelled.json().code).toBe(ERROR_CODES.PAIRING_TRIP_NOT_ELIGIBLE);
    const missing = await createPairing({ tripId: '01950000-0000-7000-8000-000000099999' });
    expect(missing.statusCode).toBe(404);
    expect(missing.json().code).toBe(ERROR_CODES.TRIP_NOT_FOUND);
    const badAlias = await createPairing({ tripId: tripA, alias: 'x'.repeat(61) });
    expect(badAlias.statusCode).toBe(400);
    expect(badAlias.json().code).toBe(ERROR_CODES.VALIDATION_ERROR);

    const created = await createPairing({ tripId: tripA });
    expect(created.statusCode).toBe(201);
    const createdBody = created.json();
    deviceA = createdBody.device.id;
    codeA = createdBody.pairingCode.code;
    expect(createdBody.device.alias).toBe('Teléfono 01');
    expect(createdBody.device.status).toBe('pendiente_canje');
    expect(createdBody.device.publishedTrip).toBeNull();
    expect(createdBody.device.activeCode).toMatchObject({
      tripId: tripA,
      tripNumber: 1,
      expired: false,
    });
    expect(codeA).toMatch(/^GK-[23456789A-HJ-NP-Z]{4}-[23456789A-HJ-NP-Z]{4}$/);
    expect(createdBody.pairingCode.pairingUri).toBe(`geokontrol://pair?code=${codeA}`);
    const expiresAt = new Date(createdBody.pairingCode.expiresAt).getTime();
    expect(expiresAt - Date.now()).toBeGreaterThan(580_000);
    expect(expiresAt - Date.now()).toBeLessThan(620_000);

    const stored = await pool.query<{ code_hash: Buffer; mobile_device_id: string }>(
      `SELECT code_hash, mobile_device_id FROM mobile_pairing_codes
        WHERE mobile_device_id = $1 AND consumed_at IS NULL AND invalidated_at IS NULL`,
      [deviceA],
    );
    expect(stored.rows).toHaveLength(1);
    expect(stored.rows[0]!.code_hash).toHaveLength(32);
    expect(stored.rows[0]!.code_hash.equals(crypto.createHash('sha256').update(codeA).digest())).toBe(true);

    const reissued = await app.inject({
      method: 'POST',
      url: `/api/v1/mobile-devices/${deviceA}/pairing-codes`,
      cookies: supervisorCookies(),
      payload: { tripId: tripA },
    });
    expect(reissued.statusCode).toBe(201);
    const reissuedBody = reissued.json();
    const newCode = reissuedBody.pairingCode.code;
    expect(newCode).not.toBe(codeA);
    const oldInvalidation = await pool.query<{
      invalidated_at: Date | null;
      invalidation_reason: string | null;
    }>(
      `SELECT c.invalidated_at, c.invalidation_reason
         FROM mobile_pairing_codes c
        WHERE c.mobile_device_id = $1 AND c.code_hash = $2`,
      [deviceA, crypto.createHash('sha256').update(codeA).digest()],
    );
    expect(oldInvalidation.rows[0]?.invalidated_at).not.toBeNull();
    expect(oldInvalidation.rows[0]?.invalidation_reason).toBe('reemitido');
    const activeCodes = await pool.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM mobile_pairing_codes
        WHERE mobile_device_id = $1 AND consumed_at IS NULL AND invalidated_at IS NULL`,
      [deviceA],
    );
    expect(Number(activeCodes.rows[0]!.count)).toBe(1);

    // Código reemitido/usado deja de servir.
    const oldRedeem = await redeem(codeA, crypto.randomUUID());
    expect(oldRedeem.statusCode).toBe(400);
    expect(oldRedeem.json().code).toBe(ERROR_CODES.PAIRING_CODE_INVALID);
    codeA = newCode;

    // Viaje B: código expirado.
    const createdB = await createPairing({ tripId: tripB, alias: 'Teléfono ruta sur' });
    expect(createdB.statusCode).toBe(201);
    deviceB = createdB.json().device.id;
    const expiredCode = createdB.json().pairingCode.code;
    await pool.query(
      `UPDATE mobile_pairing_codes
          SET created_at = now() - interval '20 minutes',
              expires_at = now() - interval '10 minutes'
        WHERE mobile_device_id = $1`,
      [deviceB],
    );
    const expiredRedeem = await redeem(expiredCode, crypto.randomUUID());
    expect(expiredRedeem.statusCode).toBe(400);
    expect(expiredRedeem.json().code).toBe(ERROR_CODES.PAIRING_CODE_INVALID);
    const noCredential = await pool.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM mobile_device_credentials WHERE mobile_device_id = $1`,
      [deviceB],
    );
    expect(Number(noCredential.rows[0]!.count)).toBe(0);

    // Reemitir B con el mismo viaje permitido e invalida el expirado aún activo.
    const reissuedB = await app.inject({
      method: 'POST',
      url: `/api/v1/mobile-devices/${deviceB}/pairing-codes`,
      cookies: supervisorCookies(),
      payload: { tripId: tripB },
    });
    expect(reissuedB.statusCode).toBe(201);
    const newCodeB = reissuedB.json().pairingCode.code;

    // Canje válido de A por código normalizado en mayúsculas/URI y cliente UUID estable.
    const clientA = '01950000-0000-7000-8000-000000100001';
    const redeemedA = await redeem(codeA.toLowerCase(), clientA);
    expect(redeemedA.statusCode).toBe(200);
    const redeemedBody = redeemedA.json();
    tokenA = redeemedBody.credential;
    expect(tokenA.startsWith('gkm_')).toBe(true);
    expect(redeemedBody.device).toMatchObject({
      deviceId: deviceA,
      alias: 'Teléfono 01',
      status: 'vinculado',
      appVersion: '1.0.0',
      appBuild: 1,
    });
    expect(redeemedBody.device.publishedTrip).toMatchObject({
      tripId: tripA,
      tripNumber: 1,
      status: 'en_curso',
      unit: { code: 'U-M1' },
    });
    expect(redeemedBody.sheetRevision).toEqual(expect.any(String));
    expect(redeemedBody.discardInstructions).toEqual([]);
    expect(redeemedBody.routeSheet.sheetState).toBe('activa');
    expect(redeemedBody.routeSheet.canCaptureDeliveries).toBe(true);
    expect(redeemedBody.routeSheet.canCaptureGps).toBe(true);
    expect(redeemedBody.routeSheet.canSignalClose).toBe(true);
    expect(redeemedBody.routeSheet.trip.assistants).toEqual([
      expect.objectContaining({ fullName: 'Juan Pérez', position: 1 }),
    ]);
    expect(redeemedBody.routeSheet.stops).toHaveLength(2);
    expect(redeemedBody.routeSheet.stops[0]).toMatchObject({
      id: stopA1,
      sequence: 1,
      stopType: 'entrega',
      label: 'Ferretería del Norte',
      orders: [
        {
          id: orderId,
          erpFolio: 'ERP-10482',
          customerNameSnapshot: 'Ferretería del Norte',
          deliveryAddressSnapshot: 'Av. Industria 120',
          deliveryReferencesSnapshot: 'Portón azul',
          contactPhone: '477 222 3344',
          deliveryWindowText: '09:00 a 14:00',
          status: 'asignado',
        },
      ],
    });
    expect(redeemedBody.routeSheet.stops[1]).toMatchObject({
      id: stopA2,
      sequence: 2,
      stopType: 'comida',
      orders: [],
    });
    expect(JSON.stringify(redeemedBody.routeSheet)).not.toMatch(/eta|geometry|distance|alert/i);

    // Reutilizar el código válido por segunda vez falla.
    const reuse = await redeem(codeA, clientA);
    expect(reuse.statusCode).toBe(400);
    expect(reuse.json().code).toBe(ERROR_CODES.PAIRING_CODE_INVALID);

    // Hash de credencial y publicación registrados.
    const credRows = await pool.query<{
      token_hash: Buffer;
      client_id: string;
      revoked_at: Date | null;
    }>(
      `SELECT token_hash, client_id, revoked_at FROM mobile_device_credentials
        WHERE mobile_device_id = $1`,
      [deviceA],
    );
    expect(credRows.rows).toHaveLength(1);
    expect(credRows.rows[0]!.revoked_at).toBeNull();
    expect(credRows.rows[0]!.client_id).toBe(clientA);
    expect(
      credRows.rows[0]!.token_hash.equals(
        crypto.createHash('sha256').update(tokenA).digest(),
      ),
    ).toBe(true);
    const publication = await pool.query(
      `SELECT * FROM mobile_publications WHERE mobile_device_id = $1 AND trip_id = $2`,
      [deviceA, tripA],
    );
    expect(publication.rows).toHaveLength(1);
    const codeConsumed = await pool.query<{
      consumed_at: Date | null;
      consumed_by_credential_id: string | null;
    }>(
      `SELECT consumed_at, consumed_by_credential_id FROM mobile_pairing_codes
        WHERE mobile_device_id = $1 AND code_hash = $2`,
      [deviceA, crypto.createHash('sha256').update(codeA).digest()],
    );
    expect(codeConsumed.rows[0]?.consumed_at).not.toBeNull();
    expect(codeConsumed.rows[0]?.consumed_by_credential_id).not.toBeNull();

    // B aún pendiente: canje con URI de pairing.
    const clientB = '01950000-0000-7000-8000-000000100002';
    const redeemedB = await redeem(`geokontrol://pair?code=${newCodeB}`, clientB);
    expect(redeemedB.statusCode).toBe(200);
    tokenB = redeemedB.json().credential;
    expect(redeemedB.json().device.publishedTrip.tripId).toBe(tripB);

    // La credencial no autoriza cookies web ni rutas de despacho.
    const deviceOnWeb = await app.inject({
      method: 'GET',
      url: '/api/v1/dispatch/trips?date=2026-12-25',
      headers: mobileHeaders(tokenA),
    });
    expect(deviceOnWeb.statusCode).toBe(401);
  });

  it('enforces a single active phone per published trip by code reservation and unique index', async () => {
    const conflictLinked = await createPairing({ tripId: tripA });
    expect(conflictLinked.statusCode).toBe(409);
    expect(conflictLinked.json()).toMatchObject({
      code: ERROR_CODES.MOBILE_TRIP_ALREADY_PAIRED,
      fields: { tripId: expect.any(Array) },
    });

    // Viaje C libre: D reserva con código activo vigente; otro teléfono no puede reservar.
    const createdD = await createPairing({ tripId: tripC, alias: 'Teléfono descarte' });
    expect(createdD.statusCode).toBe(201);
    deviceD = createdD.json().device.id;
    const codeD = createdD.json().pairingCode.code;
    const conflictReserved = await createPairing({ tripId: tripC });
    expect(conflictReserved.statusCode).toBe(409);
    expect(conflictReserved.json().code).toBe(ERROR_CODES.MOBILE_TRIP_ALREADY_PAIRED);
    const reissueSame = await app.inject({
      method: 'POST',
      url: `/api/v1/mobile-devices/${deviceD}/pairing-codes`,
      cookies: supervisorCookies(),
      payload: { tripId: tripC },
    });
    expect(reissueSame.statusCode).toBe(201);
    const currentCodeD = reissueSame.json().pairingCode.code;

    // Conflicto en canje contra viaje ocupado (rollback sin consumir ni emitir).
    const raceDevice = await pool.query<{ id: string }>(
      `INSERT INTO mobile_devices (alias, status, created_by) VALUES ('Teléfono carrera', 'pendiente_canje', $1)
       RETURNING id`,
      [supervisor.userId],
    );
    const raceDeviceId = raceDevice.rows[0]!.id;
    const raceCode = 'GK-CARR-ERAA';
    const raceHash = crypto.createHash('sha256').update(raceCode).digest();
    await pool.query(
      `INSERT INTO mobile_pairing_codes (
         mobile_device_id, trip_id, code_hash, created_by, created_at, expires_at
       ) VALUES ($1, $2, $3, $4, now(), now() + interval '10 minutes')`,
      [raceDeviceId, tripA, raceHash, supervisor.userId],
    );
    const raceRedeem = await redeem(raceCode, crypto.randomUUID());
    expect(raceRedeem.statusCode).toBe(409);
    expect(raceRedeem.json().code).toBe(ERROR_CODES.MOBILE_TRIP_ALREADY_PAIRED);
    const raceState = await pool.query<{ consumed_at: Date | null }>(
      `SELECT consumed_at FROM mobile_pairing_codes WHERE mobile_device_id = $1`,
      [raceDeviceId],
    );
    expect(raceState.rows[0]?.consumed_at).toBeNull();
    const raceCreds = await pool.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM mobile_device_credentials WHERE mobile_device_id = $1`,
      [raceDeviceId],
    );
    expect(Number(raceCreds.rows[0]!.count)).toBe(0);
    // Limpia la reserva sintética del escenario de carrera antes de continuar.
    const cleanupRace = await app.inject({
      method: 'POST',
      url: `/api/v1/mobile-devices/${raceDeviceId}/revoke`,
      cookies: supervisorCookies(),
      payload: {},
    });
    expect(cleanupRace.statusCode).toBe(200);

    // El índice único parcial rechaza dos vinculados en el mismo viaje.
    await expect(
      pool.query(
        `INSERT INTO mobile_devices (alias, status, published_trip_id, created_by)
         VALUES ('Duplicado', 'vinculado', $1, $2)`,
        [tripA, supervisor.userId],
      ),
    ).rejects.toMatchObject({ code: '23505', constraint: 'mobile_devices_active_trip_uidx' });

    // D canjea su código vigente y queda vinculado al viaje C (asignado).
    const clientD = '01950000-0000-7000-8000-000000100004';
    const redeemedD = await redeem(currentCodeD, clientD);
    expect(redeemedD.statusCode).toBe(200);
    tokenD = redeemedD.json().credential;
    expect(redeemedD.json().routeSheet.sheetState).toBe('activa');
    expect(redeemedD.json().routeSheet.canCaptureDeliveries).toBe(false);
    expect(redeemedD.json().routeSheet.canCaptureGps).toBe(false);
    expect(redeemedD.json().routeSheet.canSignalClose).toBe(false);
  });

  it('serves only the published route sheet, updates revision, enforces version gate and auth errors', async () => {
    expect((await getSheet(tokenA)).statusCode).toBe(200);
    const sheetRes = await getSheet(tokenA);
    const sheetBody = sheetRes.json();
    expect(sheetBody.routeSheet.trip.id).toBe(tripA);
    expect(sheetBody.pendingDiscardInstructions).toEqual([]);
    expect(sheetBody.routeSheet.stops[0].orders[0].erpFolio).toBe('ERP-10482');
    expect(sheetBody.routeSheet).not.toHaveProperty('plannedRoute');
    expect(sheetBody.routeSheet.stops[0]).not.toHaveProperty('etaAt');

    const revisionBefore = sheetBody.sheetRevision;
    await pool.query(
      `UPDATE orders SET delivery_address_snapshot = 'Av. Industria 120-B' WHERE id = $1`,
      [orderId],
    );
    const changed = (await getSheet(tokenA)).json();
    expect(changed.sheetRevision).not.toBe(revisionBefore);
    expect(changed.routeSheet.stops[0].orders[0].deliveryAddressSnapshot).toBe(
      'Av. Industria 120-B',
    );
    // La hoja no cambia pedidos/paradas/ruta por sí sola.
    const orderRow = await pool.query<{ status: string }>(
      `SELECT status FROM orders WHERE id = $1`,
      [orderId],
    );
    expect(orderRow.rows[0]?.status).toBe('asignado');

    const lowVersion = await getSheet(tokenA, {
      'x-gk-app-version': '0.9.9',
      'x-gk-app-build': '1',
    });
    expect(lowVersion.statusCode).toBe(426);
    expect(lowVersion.json()).toMatchObject({
      code: ERROR_CODES.APP_UPDATE_REQUIRED,
      minVersion: '1.0.0',
      minBuild: 1,
    });
    const missingHeaders = await app.inject({
      method: 'GET',
      url: '/api/v1/mobile/route-sheet',
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(missingHeaders.statusCode).toBe(426);
    const lowBuild = await getSheet(tokenA, {
      'x-gk-app-version': '1.0.0',
      'x-gk-app-build': '0',
    });
    expect(lowBuild.statusCode).toBe(426);

    const unknownToken = await getSheet('gkm_desconocido');
    expect(unknownToken.statusCode).toBe(401);
    expect(unknownToken.json().code).toBe(ERROR_CODES.UNAUTHORIZED);
    const lowVersionQueue = await app.inject({
      method: 'POST',
      url: '/api/v1/mobile/queue-status',
      headers: { ...mobileHeaders(tokenA), 'x-gk-app-version': '0.1.0' },
      payload: {
        queue: {
          total: 0,
          pending: 0,
          error: 0,
          byType: { deliveries: 0, points: 0, closeSignals: 0 },
          oldestAt: null,
        },
      },
    });
    expect(lowVersionQueue.statusCode).toBe(426);
    const lowVersionRedeem = await app.inject({
      method: 'POST',
      url: '/api/v1/mobile/pairing/redeem',
      headers: { 'x-gk-app-version': '0.9.0', 'x-gk-app-build': '1' },
      remoteAddress: nextIp(),
      payload: { code: 'GK-ABCD-2345', clientId: crypto.randomUUID() },
    });
    expect(lowVersionRedeem.statusCode).toBe(426);
  });

  it('rotates credentials on re-link and revokes immediately while preserving published trip and queue baseline', async () => {
    // Rotación: reemitir sobre A vinculado y canjear invalida la credencial anterior con revinculacion.
    const beforeCreds = await pool.query<{ id: string }>(
      `SELECT id FROM mobile_device_credentials WHERE mobile_device_id = $1 AND revoked_at IS NULL`,
      [deviceA],
    );
    const oldCredentialId = beforeCreds.rows[0]!.id;
    const reissueA = await app.inject({
      method: 'POST',
      url: `/api/v1/mobile-devices/${deviceA}/pairing-codes`,
      cookies: supervisorCookies(),
      payload: {},
    });
    expect(reissueA.statusCode).toBe(201);
    expect(reissueA.json().device.status).toBe('vinculado');
    expect(reissueA.json().device.publishedTrip.tripId).toBe(tripA);
    const rotated = await redeem(
      reissueA.json().pairingCode.code,
      '01950000-0000-7000-8000-000000100001',
    );
    expect(rotated.statusCode).toBe(200);
    const newTokenA = rotated.json().credential;
    expect(newTokenA).not.toBe(tokenA);
    const oldTokenAttempt = await getSheet(tokenA);
    expect(oldTokenAttempt.statusCode).toBe(401);
    expect(oldTokenAttempt.json().code).toBe(ERROR_CODES.MOBILE_DEVICE_REVOKED);
    const oldCredential = await pool.query<{
      revoked_at: Date | null;
      revoke_reason: string | null;
    }>(
      `SELECT revoked_at, revoke_reason FROM mobile_device_credentials WHERE id = $1`,
      [oldCredentialId],
    );
    expect(oldCredential.rows[0]?.revoked_at).not.toBeNull();
    expect(oldCredential.rows[0]?.revoke_reason).toBe('revinculacion');
    tokenA = newTokenA;
    expect((await getSheet(tokenA)).statusCode).toBe(200);

    // Revocación inmediata e idempotente de B.
    const revoke = await app.inject({
      method: 'POST',
      url: `/api/v1/mobile-devices/${deviceB}/revoke`,
      cookies: supervisorCookies(),
      payload: {},
    });
    expect(revoke.statusCode).toBe(200);
    const revokeBody = revoke.json();
    expect(revokeBody.status).toBe('revocado');
    expect(revokeBody.lastRevokedAt).toEqual(expect.any(String));
    expect(revokeBody.lastRevokedBy).toMatchObject({ fullName: 'Supervisora Móvil' });
    expect(revokeBody.publishedTrip.tripId).toBe(tripB);
    expect(revokeBody.activeCode).toBeNull();

    const oldB = await getSheet(tokenB);
    expect(oldB.statusCode).toBe(401);
    expect(oldB.json().code).toBe(ERROR_CODES.MOBILE_DEVICE_REVOKED);
    const queueOldB = await queueStatus(tokenB, {
      total: 0,
      pending: 0,
      error: 0,
      byType: { deliveries: 0, points: 0, closeSignals: 0 },
      oldestAt: null,
    });
    expect(queueOldB.statusCode).toBe(401);
    expect(queueOldB.json().code).toBe(ERROR_CODES.MOBILE_DEVICE_REVOKED);

    const revokeAgain = await app.inject({
      method: 'POST',
      url: `/api/v1/mobile-devices/${deviceB}/revoke`,
      cookies: supervisorCookies(),
      payload: {},
    });
    expect(revokeAgain.statusCode).toBe(200);
    expect(revokeAgain.json().status).toBe('revocado');
    expect(revokeAgain.json().publishedTrip.tripId).toBe(tripB);

    const revokedDetail = await app.inject({
      method: 'GET',
      url: `/api/v1/mobile-devices/${deviceB}`,
      cookies: supervisorCookies(),
    });
    expect(revokedDetail.statusCode).toBe(200);
    const revokedInstructions = await pool.query<{
      revoked_at: Date | null;
      revoke_reason: string | null;
    }>(
      `SELECT revoked_at, revoke_reason FROM mobile_device_credentials WHERE mobile_device_id = $1`,
      [deviceB],
    );
    expect(revokedInstructions.rows).toHaveLength(1);
    expect(revokedInstructions.rows[0]?.revoke_reason).toBe('revocacion');

    // Re-vincular el mismo teléfono revocado sin reactivar la credencial anterior.
    const reissueB = await app.inject({
      method: 'POST',
      url: `/api/v1/mobile-devices/${deviceB}/pairing-codes`,
      cookies: supervisorCookies(),
      payload: { tripId: tripB },
    });
    expect(reissueB.statusCode).toBe(201);
    expect(reissueB.json().device.status).toBe('pendiente_canje');
    expect(reissueB.json().device.activeCode.expired).toBe(false);
    const reRedeemB = await redeem(
      reissueB.json().pairingCode.code,
      '01950000-0000-7000-8000-000000100002',
    );
    expect(reRedeemB.statusCode).toBe(200);
    expect(reRedeemB.json().credential).not.toBe(tokenB);
    const oldStillRevoked = await getSheet(tokenB);
    expect(oldStillRevoked.statusCode).toBe(401);
    expect(oldStillRevoked.json().code).toBe(ERROR_CODES.MOBILE_DEVICE_REVOKED);
    const newTokenB = reRedeemB.json().credential;
    expect((await getSheet(newTokenB)).statusCode).toBe(200);
    tokenB = newTokenB;

    // Editar alias operativo no toca credencial, viaje ni cola.
    const patch = await app.inject({
      method: 'PATCH',
      url: `/api/v1/mobile-devices/${deviceB}`,
      cookies: supervisorCookies(),
      payload: { alias: '  Teléfono ruta sur editado  ' },
    });
    expect(patch.statusCode).toBe(200);
    expect(patch.json().alias).toBe('Teléfono ruta sur editado');
    expect(patch.json().publishedTrip.tripId).toBe(tripB);
    const missingDevice = await app.inject({
      method: 'PATCH',
      url: '/api/v1/mobile-devices/01950000-0000-7000-8000-000000099999',
      cookies: supervisorCookies(),
      payload: { alias: 'Otro' },
    });
    expect(missingDevice.statusCode).toBe(404);
    expect(missingDevice.json().code).toBe(ERROR_CODES.MOBILE_DEVICE_NOT_FOUND);
  });

  it('updates last queue count with queue-status and registers discard instructions hasta quantity', async () => {
    const withoutData = await app.inject({
      method: 'POST',
      url: `/api/v1/mobile-devices/${deviceD}/discard-instructions`,
      cookies: supervisorCookies(),
      payload: { quantity: 1 },
    });
    expect(withoutData.statusCode).toBe(409);
    expect(withoutData.json().code).toBe(ERROR_CODES.MOBILE_QUEUE_WITHOUT_DATA);

    const queue5 = {
      total: 5,
      pending: 4,
      error: 1,
      byType: { deliveries: 2, points: 2, closeSignals: 1 },
      oldestAt: '2026-12-25T10:00:00.000Z',
    };
    const badQueue = await queueStatus(tokenD, {
      ...queue5,
      total: 4,
    });
    expect(badQueue.statusCode).toBe(400);
    expect(badQueue.json().code).toBe(ERROR_CODES.VALIDATION_ERROR);

    const report = await queueStatus(tokenD, queue5);
    expect(report.statusCode).toBe(200);
    const reportBody = report.json();
    expect(reportBody.tripState).toMatchObject({
      tripId: tripC,
      status: 'asignado',
      sheetState: 'activa',
      canCaptureDeliveries: false,
    });
    expect(reportBody.sheetRevision).toEqual(expect.any(String));

    const deviceRow = await pool.query<{
      last_contact_at: Date | null;
      last_sync_at: Date | null;
      last_queue_count: number;
      last_queue_pending: number;
      last_queue_error: number;
      last_queue_deliveries: number;
      last_queue_points: number;
      last_queue_close_signals: number;
      last_queue_oldest_at: Date | null;
      last_queue_reported_at: Date | null;
    }>(
      `SELECT last_contact_at, last_sync_at, last_queue_count, last_queue_pending,
              last_queue_error, last_queue_deliveries, last_queue_points,
              last_queue_close_signals, last_queue_oldest_at, last_queue_reported_at
         FROM mobile_devices WHERE id = $1`,
      [deviceD],
    );
    expect(deviceRow.rows[0]).toMatchObject({
      last_queue_count: 5,
      last_queue_pending: 4,
      last_queue_error: 1,
      last_queue_deliveries: 2,
      last_queue_points: 2,
      last_queue_close_signals: 1,
    });
    expect(deviceRow.rows[0]!.last_contact_at).not.toBeNull();
    expect(deviceRow.rows[0]!.last_sync_at).toBeNull();
    expect(deviceRow.rows[0]!.last_queue_reported_at).not.toBeNull();

    const detail = await app.inject({
      method: 'GET',
      url: `/api/v1/mobile-devices/${deviceD}`,
      cookies: supervisorCookies(),
    });
    expect(detail.statusCode).toBe(200);
    expect(detail.json().lastQueue).toMatchObject({
      total: 5,
      pending: 4,
      error: 1,
      byType: { deliveries: 2, points: 2, closeSignals: 1 },
    });

    const invalidQty = await app.inject({
      method: 'POST',
      url: `/api/v1/mobile-devices/${deviceD}/discard-instructions`,
      cookies: supervisorCookies(),
      payload: { quantity: 0 },
    });
    expect(invalidQty.statusCode).toBe(400);
    expect(invalidQty.json().code).toBe(ERROR_CODES.VALIDATION_ERROR);

    const first = await app.inject({
      method: 'POST',
      url: `/api/v1/mobile-devices/${deviceD}/discard-instructions`,
      cookies: supervisorCookies(),
      payload: { quantity: 3 },
    });
    expect(first.statusCode).toBe(201);
    expect(first.json()).toMatchObject({
      quantity: 3,
      knownQueueCount: 5,
      requestedBy: { id: supervisor.userId, fullName: 'Supervisora Móvil' },
      status: 'pendiente',
      deliveredAt: null,
      appliedAt: null,
      appliedCount: null,
      appliedRemainingCount: null,
    });

    const overBalance = await app.inject({
      method: 'POST',
      url: `/api/v1/mobile-devices/${deviceD}/discard-instructions`,
      cookies: supervisorCookies(),
      payload: { quantity: 3 },
    });
    expect(overBalance.statusCode).toBe(409);
    expect(overBalance.json().code).toBe(ERROR_CODES.DISCARD_QUANTITY_EXCEEDS_KNOWN);

    const second = await app.inject({
      method: 'POST',
      url: `/api/v1/mobile-devices/${deviceD}/discard-instructions`,
      cookies: supervisorCookies(),
      payload: { quantity: 2 },
    });
    expect(second.statusCode).toBe(201);

    // El siguiente canje entrega las instrucciones pendientes y la hoja las sigue exponiendo hasta aplicarlas.
    const reissueD = await app.inject({
      method: 'POST',
      url: `/api/v1/mobile-devices/${deviceD}/pairing-codes`,
      cookies: supervisorCookies(),
      payload: {},
    });
    expect(reissueD.statusCode).toBe(201);
    const redeemedD = await redeem(
      reissueD.json().pairingCode.code,
      '01950000-0000-7000-8000-000000100004',
    );
    expect(redeemedD.statusCode).toBe(200);
    expect(redeemedD.json().discardInstructions).toHaveLength(2);
    expect(redeemedD.json().discardInstructions.map((i: { quantity: number }) => i.quantity)).toEqual([
      3, 2,
    ]);
    tokenD = redeemedD.json().credential;
    const sheetAfter = await getSheet(tokenD);
    expect(sheetAfter.statusCode).toBe(200);
    expect(sheetAfter.json().pendingDiscardInstructions).toHaveLength(2);
    const detailAfter = await app.inject({
      method: 'GET',
      url: `/api/v1/mobile-devices/${deviceD}`,
      cookies: supervisorCookies(),
    });
    expect(
      detailAfter
        .json()
        .discardInstructions.map((instruction: { status: string }) => instruction.status),
    ).toEqual(['entregada', 'entregada']);
    // El último conteo no baja a cero por instruir; sólo cambiaría al reportar el teléfono.
    expect(detailAfter.json().lastQueue.total).toBe(5);

    const emptyReport = await queueStatus(tokenD, {
      total: 0,
      pending: 0,
      error: 0,
      byType: { deliveries: 0, points: 0, closeSignals: 0 },
      oldestAt: null,
    });
    expect(emptyReport.statusCode).toBe(200);
    const emptyDiscard = await app.inject({
      method: 'POST',
      url: `/api/v1/mobile-devices/${deviceD}/discard-instructions`,
      cookies: supervisorCookies(),
      payload: { quantity: 1 },
    });
    expect(emptyDiscard.statusCode).toBe(409);
    expect(emptyDiscard.json().code).toBe(ERROR_CODES.MOBILE_QUEUE_EMPTY);

    const notFound = await app.inject({
      method: 'POST',
      url: '/api/v1/mobile-devices/01950000-0000-7000-8000-000000099998/discard-instructions',
      cookies: supervisorCookies(),
      payload: { quantity: 1 },
    });
    expect(notFound.statusCode).toBe(404);
    expect(notFound.json().code).toBe(ERROR_CODES.MOBILE_DEVICE_NOT_FOUND);
  });

  it('keeps credentials valid on close/cancel, serves read-only sheets and does not write other epics tables', async () => {
    const countsBefore = await pool.query<{
      devices: string;
      points: string;
      verdicts: string;
    }>(
      `SELECT
         (SELECT count(*)::text FROM devices) AS devices,
         (SELECT count(*)::text FROM telemetry_points) AS points,
         (SELECT count(*)::text FROM trip_verdicts) AS verdicts`,
    );

    // Cerrar viaje A: hoja en solo lectura sin revocar credencial ni borrar published_trip_id.
    await pool.query(
      `UPDATE trips SET status = 'cerrado', closed_at = now() WHERE id = $1`,
      [tripA],
    );
    const closedSheet = await getSheet(tokenA);
    expect(closedSheet.statusCode).toBe(200);
    expect(closedSheet.json().routeSheet).toMatchObject({
      sheetState: 'cerrada_solo_lectura',
      canCaptureDeliveries: false,
      canCaptureGps: false,
      canSignalClose: false,
    });
    expect(closedSheet.json().routeSheet.trip.status).toBe('cerrado');
    const deviceARow = await pool.query<{
      status: string;
      published_trip_id: string | null;
    }>(`SELECT status, published_trip_id FROM mobile_devices WHERE id = $1`, [deviceA]);
    expect(deviceARow.rows[0]).toEqual({ status: 'vinculado', published_trip_id: tripA });
    const credA = await pool.query<{ revoked_at: Date | null }>(
      `SELECT revoked_at FROM mobile_device_credentials
        WHERE mobile_device_id = $1 AND revoked_at IS NULL`,
      [deviceA],
    );
    expect(credA.rows).toHaveLength(1);
    expect(credA.rows[0]!.revoked_at).toBeNull();

    // La cola pendiente de viaje cerrado se sigue aceptando en queue-status.
    const closedQueue = await queueStatus(tokenA, {
      total: 1,
      pending: 1,
      error: 0,
      byType: { deliveries: 1, points: 0, closeSignals: 0 },
      oldestAt: '2026-12-25T10:00:00.000Z',
    });
    expect(closedQueue.statusCode).toBe(200);
    expect(closedQueue.json().tripState.sheetState).toBe('cerrada_solo_lectura');

    // Cancelar viaje B: mismo comportamiento sin revocar credencial.
    await pool.query(
      `UPDATE trips SET status = 'cancelado', cancelled_at = now() WHERE id = $1`,
      [tripB],
    );
    const cancelledSheet = await getSheet(tokenB);
    expect(cancelledSheet.statusCode).toBe(200);
    expect(cancelledSheet.json().routeSheet).toMatchObject({
      sheetState: 'cancelada_solo_lectura',
      canCaptureDeliveries: false,
      canCaptureGps: false,
      canSignalClose: false,
    });
    const deviceBRow = await pool.query<{
      status: string;
      published_trip_id: string | null;
    }>(`SELECT status, published_trip_id FROM mobile_devices WHERE id = $1`, [deviceB]);
    expect(deviceBRow.rows[0]).toEqual({ status: 'vinculado', published_trip_id: tripB });
    const credB = await pool.query<{ revoked_at: Date | null }>(
      `SELECT revoked_at FROM mobile_device_credentials
        WHERE mobile_device_id = $1 AND revoked_at IS NULL`,
      [deviceB],
    );
    expect(credB.rows).toHaveLength(1);

    // No se escribieron tablas de E07/E05/E02 ajenas.
    const countsAfter = await pool.query<{
      devices: string;
      points: string;
      verdicts: string;
      orders: string;
    }>(
      `SELECT
         (SELECT count(*)::text FROM devices) AS devices,
         (SELECT count(*)::text FROM telemetry_points) AS points,
         (SELECT count(*)::text FROM trip_verdicts) AS verdicts,
         (SELECT status FROM orders WHERE id = $1) AS orders`,
      [orderId],
    );
    expect(countsAfter.rows[0]!.devices).toBe(countsBefore.rows[0]!.devices);
    expect(countsAfter.rows[0]!.points).toBe(countsBefore.rows[0]!.points);
    expect(countsAfter.rows[0]!.verdicts).toBe(countsBefore.rows[0]!.verdicts);
    expect(countsAfter.rows[0]!.orders).toBe('asignado');
  });

  it('redeems a pairing code only once under concurrent requests', async () => {
    const unit = await pool.query<{ id: string }>(
      `INSERT INTO units (code, plate, created_by) VALUES ('U-M6', 'PLM-0006', $1) RETURNING id`,
      [supervisor.userId],
    );
    const operator = await pool.query<{ id: string }>(
      `SELECT id FROM operators ORDER BY created_at ASC LIMIT 1`,
    );
    const trip = await pool.query<{ id: string }>(
      `INSERT INTO trips (
         operational_date, trip_number, unit_id, operator_id, status,
         planned_departure_at, planned_return_at, started_at, created_by
       ) VALUES (
         DATE '2026-12-25', 6, $1, $2, 'en_curso',
         now(), now() + interval '2 hours', now(), $3
       ) RETURNING id`,
      [unit.rows[0]!.id, operator.rows[0]!.id, supervisor.userId],
    );
    const created = await createPairing({ tripId: trip.rows[0]!.id, alias: 'Teléfono concurso' });
    expect(created.statusCode).toBe(201);
    const deviceId = created.json().device.id as string;
    const code = created.json().pairingCode.code as string;
    const [first, second] = await Promise.all([
      redeem(code, crypto.randomUUID(), '198.51.100.11'),
      redeem(code, crypto.randomUUID(), '198.51.100.12'),
    ]);
    const statuses = [first.statusCode, second.statusCode].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 400]);
    const failed = first.statusCode === 400 ? first : second;
    expect(failed.json().code).toBe(ERROR_CODES.PAIRING_CODE_INVALID);
    const activeCreds = await pool.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM mobile_device_credentials
        WHERE mobile_device_id = $1 AND revoked_at IS NULL`,
      [deviceId],
    );
    expect(Number(activeCreds.rows[0]!.count)).toBe(1);
    const consumption = await pool.query<{ consumed_at: Date | null }>(
      `SELECT consumed_at FROM mobile_pairing_codes WHERE mobile_device_id = $1`,
      [deviceId],
    );
    expect(consumption.rows[0]?.consumed_at).not.toBeNull();
  });

  it('rate-limits redeem to 10 attempts per IP and minute', async () => {
    const ip = '203.0.113.77';
    for (let attempt = 1; attempt <= 10; attempt += 1) {
      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/mobile/pairing/redeem',
        headers: MOBILE_HEADERS,
        remoteAddress: ip,
        payload: {
          code: 'GK-ABCD-2345',
          clientId: crypto.randomUUID(),
        },
      });
      expect(response.statusCode).toBe(400);
      expect(response.json().code).toBe(ERROR_CODES.PAIRING_CODE_INVALID);
    }
    const eleventh = await app.inject({
      method: 'POST',
      url: '/api/v1/mobile/pairing/redeem',
      headers: MOBILE_HEADERS,
      remoteAddress: ip,
      payload: {
        code: 'GK-ABCD-2345',
        clientId: crypto.randomUUID(),
      },
    });
    expect(eleventh.statusCode).toBe(429);
    expect(eleventh.json().code).toBe(ERROR_CODES.RATE_LIMITED);
    const otherIp = await app.inject({
      method: 'POST',
      url: '/api/v1/mobile/pairing/redeem',
      headers: MOBILE_HEADERS,
      remoteAddress: '203.0.113.78',
      payload: {
        code: normalizePairingCode('GK-ABCD-2345') ?? 'GK-ABCD-2345',
        clientId: crypto.randomUUID(),
      },
    });
    expect(otherIp.statusCode).toBe(400);
  });
});
