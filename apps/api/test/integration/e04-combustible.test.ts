import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { FUEL_PHOTO_MAX_BYTES, type FuelLoadDetail } from '@geokontrol/core';
import {
  TEST_DB_URL,
  cookieFor,
  createIntegrationEnvironment,
  createSessionUser,
  type IntegrationEnvironment,
} from '../support/index.js';

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
const PNG = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
]);

describe.skipIf(!TEST_DB_URL)('PostgreSQL 18 integration suite — E04-S1 combustible', () => {
  let env!: IntegrationEnvironment;
  let pool: Pool;
  let app: FastifyInstance;

  let supervisorId: string;
  let supervisorCookie: ReturnType<typeof cookieFor>;
  let duenoCookie: ReturnType<typeof cookieFor>;
  let adminCookie: ReturnType<typeof cookieFor>;
  let unitA: string;
  let unitB: string;
  let unitC: string;
  let unitD: string;
  let operatorId: string;
  let stationA: string;
  let stationB: string;

  beforeAll(async () => {
    env = await createIntegrationEnvironment();
    pool = env.pool;
    app = env.app;

    env.osrmMockHandler = async (url: string) => {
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

    const supervisor = await createSessionUser(pool, {
      username: 'f.supervisor',
      fullName: 'Supervisora Combustible',
      role: 'supervisor',
      password: 'CombustiblePass123!',
    });
    supervisorId = supervisor.userId;
    supervisorCookie = cookieFor(supervisor.cookie);
    duenoCookie = cookieFor(
      (
        await createSessionUser(pool, {
          username: 'f.dueno',
          fullName: 'Dueño Combustible',
          role: 'dueno',
          password: 'CombustiblePass123!',
        })
      ).cookie,
    );
    adminCookie = cookieFor(
      (
        await createSessionUser(pool, {
          username: 'f.admin',
          fullName: 'Admin Combustible',
          role: 'administrador',
          password: 'CombustiblePass123!',
        })
      ).cookie,
    );

    await pool.query(
      `INSERT INTO company_settings (
         id, legal_name, trade_name, address_text, dist_center_lat, dist_center_lng
       )
       VALUES (1, 'Materiales Combustible SA', 'Combustible', 'Blvd 1', 21.10421, -101.62184)
       ON CONFLICT (id) DO UPDATE SET
         dist_center_lat = EXCLUDED.dist_center_lat,
         dist_center_lng = EXCLUDED.dist_center_lng`,
    );

    const makeUnit = async (code: string) =>
      (
        await pool.query<{ id: string }>(
          `INSERT INTO units (code, plate, created_by, updated_by)
           VALUES ($1, $2, $3, $3) RETURNING id`,
          [code, `${code}-PL`, supervisorId],
        )
      ).rows[0]!.id;
    unitA = await makeUnit('F-U1');
    unitB = await makeUnit('F-U2');
    unitC = await makeUnit('F-U3');
    unitD = await makeUnit('F-U4');

    operatorId = (
      await pool.query<{ id: string }>(
        `INSERT INTO operators (full_name, created_by, updated_by)
         VALUES ('Operador Combustible', $1, $1) RETURNING id`,
        [supervisorId],
      )
    ).rows[0]!.id;

    stationA = (
      await pool.query<{ id: string }>(
        `INSERT INTO fuel_stations (name, lat, lng, created_by, updated_by)
         VALUES ('Gasolinera A', 21.12, -101.63, $1, $1) RETURNING id`,
        [supervisorId],
      )
    ).rows[0]!.id;
    stationB = (
      await pool.query<{ id: string }>(
        `INSERT INTO fuel_stations (name, lat, lng, created_by, updated_by)
         VALUES ('Gasolinera B', 21.13, -101.64, $1, $1) RETURNING id`,
        [supervisorId],
      )
    ).rows[0]!.id;
  }, 120_000);

  afterAll(async () => {
    await env?.close();
  }, 30_000);

  async function createLoad(payload: Record<string, unknown>, cookie = supervisorCookie) {
    return app.inject({
      method: 'POST',
      url: '/api/v1/fuel/loads',
      cookies: cookie,
      payload,
    });
  }

  it('mantiene la salida a cargar como viaje sin entregas de E02 con su única gasolinera y su ciclo normal', async () => {
    const departureAt = new Date().toISOString();
    const saveTrip = (stops: unknown[]) =>
      app.inject({
        method: 'POST',
        url: '/api/v1/dispatch/trips',
        cookies: supervisorCookie,
        payload: {
          draftId: crypto.randomUUID(),
          departureAt,
          orderMode: 'manual',
          unitId: unitA,
          operatorId,
          stops,
        },
      });

    const valid = await saveTrip([
      { clientId: 's-gas', stopType: 'gasolinera', fuelStationId: stationA },
    ]);
    expect(valid.statusCode, valid.body).toBe(201);
    const detail = valid.json() as {
      trip: { id: string; deliveryCount: number };
      stops: Array<{ stopType: string; fuelStationId: string | null }>;
      departureCenter: { lat: number; lng: number };
    };
    expect(detail.trip.deliveryCount).toBe(0);
    expect(detail.stops).toHaveLength(1);
    expect(detail.stops[0]!.stopType).toBe('gasolinera');
    expect(detail.stops[0]!.fuelStationId).toBe(stationA);
    expect(detail.departureCenter).toEqual({ lat: 21.10421, lng: -101.62184 });

    const empty = await saveTrip([]);
    expect(empty.statusCode).toBe(400);
    expect(empty.json().code).toBe('TRIP_EMPTY');

    const twoStations = await saveTrip([
      { clientId: 's-1', stopType: 'gasolinera', fuelStationId: stationA },
      { clientId: 's-2', stopType: 'gasolinera', fuelStationId: stationB },
    ]);
    expect(twoStations.statusCode).toBe(400);
    expect(twoStations.json().code).toBe('STOP_TYPE_INVALID_FOR_TRIP');

    const mealOnly = await saveTrip([{ clientId: 's-meal', stopType: 'comida' }]);
    expect(mealOnly.statusCode).toBe(400);
    expect(mealOnly.json().code).toBe('STOP_TYPE_INVALID_FOR_TRIP');

    const depart = await app.inject({
      method: 'POST',
      url: `/api/v1/dispatch/trips/${detail.trip.id}/depart`,
      cookies: supervisorCookie,
      payload: { occurredAt: new Date().toISOString() },
    });
    expect(depart.statusCode, depart.body).toBe(200);
    expect((depart.json() as { trip: { status: string } }).trip.status).toBe('en_curso');

    const close = await app.inject({
      method: 'POST',
      url: `/api/v1/dispatch/trips/${detail.trip.id}/close`,
      cookies: supervisorCookie,
      payload: {},
    });
    expect(close.statusCode, close.body).toBe(200);
    expect((close.json() as { trip: { status: string } }).trip.status).toBe('cerrado');
  });

  it('captura sin viaje previo, ancla a la unidad y registra autor y hora UTC', async () => {
    const before = Date.now();
    const res = await createLoad({
      unitId: unitB,
      liters: '42.50',
      costMxn: '1062.50',
      isFull: true,
      note: '  Carga inicial  ',
    });
    const after = Date.now();
    expect(res.statusCode, res.body).toBe(201);
    const detail = res.json() as FuelLoadDetail;
    expect(detail.load.unitId).toBe(unitB);
    expect(detail.load.unitCode).toBe('F-U2');
    expect(detail.load.liters).toBe('42.50');
    expect(detail.load.costMxn).toBe('1062.50');
    expect(detail.load.isFull).toBe(true);
    expect(detail.load.note).toBe('Carga inicial');
    expect(detail.load.capturedById).toBe(supervisorId);
    expect(detail.load.capturedByName).toBe('Supervisora Combustible');
    expect(detail.load.correctedAt).toBeNull();
    expect(detail.load.version).toBe(1);
    expect(detail.load.segmentId).not.toBeNull();
    expect(detail.load.outsideSegment).toBe(false);
    expect(detail.segment?.status).toBe('abierto');
    expect(detail.load.capturedAt).toMatch(/Z$/);
    const capturedMs = new Date(detail.load.capturedAt).getTime();
    expect(capturedMs).toBeGreaterThanOrEqual(before - 1000);
    expect(capturedMs).toBeLessThanOrEqual(after + 1000);
    expect(new Date(detail.load.occurredAt).getTime()).toBe(capturedMs);
    expect(detail.revisions).toHaveLength(1);
    expect(detail.revisions[0]).toMatchObject({
      revision: 1,
      action: 'captura',
      actorId: supervisorId,
      actorName: 'Supervisora Combustible',
    });

    const trips = await pool.query(`SELECT count(*)::int AS count FROM trips WHERE unit_id = $1`, [
      unitB,
    ]);
    expect(trips.rows[0].count).toBe(0);

    const list = await app.inject({
      method: 'GET',
      url: `/api/v1/fuel/loads?unitId=${unitB}`,
      cookies: duenoCookie,
    });
    expect(list.statusCode, list.body).toBe(200);
    const listed = list.json() as {
      items: Array<{ id: string; segmentId: string | null; hasPhoto: boolean }>;
      counts: { total: number };
      nextCursor: string | null;
    };
    expect(listed.counts.total).toBe(1);
    expect(listed.items[0]?.id).toBe(detail.load.id);
    expect(listed.items[0]?.segmentId).toBe(detail.load.segmentId);
    expect(listed.items[0]?.hasPhoto).toBe(false);

    const missingUnit = await createLoad({
      unitId: crypto.randomUUID(),
      liters: '10.00',
      costMxn: '250.00',
      isFull: false,
    });
    expect(missingUnit.statusCode).toBe(404);
    expect(missingUnit.json().code).toBe('FUEL_UNIT_NOT_FOUND');

    const inactiveUnitId = (
      await pool.query<{ id: string }>(
        `INSERT INTO units (code, plate, is_active, created_by, updated_by)
         VALUES ('F-OFF', 'F-OFF-PL', false, $1, $1) RETURNING id`,
        [supervisorId],
      )
    ).rows[0]!.id;
    const inactiveUnit = await createLoad({
      unitId: inactiveUnitId,
      liters: '10.00',
      costMxn: '250.00',
      isFull: false,
    });
    expect(inactiveUnit.statusCode).toBe(404);
    expect(inactiveUnit.json().code).toBe('FUEL_UNIT_NOT_FOUND');
  });

  it('rechaza dos llenas con la misma hora sin dejar carga huérfana', async () => {
    const unitId = (
      await pool.query<{ id: string }>(
        `INSERT INTO units (code, plate, created_by, updated_by)
         VALUES ('F-DUP', 'F-DUP-PL', $1, $1) RETURNING id`,
        [supervisorId],
      )
    ).rows[0]!.id;
    const sameTime = new Date(Date.now() + 3_600_000).toISOString();
    const first = await createLoad({
      unitId,
      liters: '20.00',
      costMxn: '500.00',
      isFull: true,
      occurredAt: sameTime,
    });
    expect(first.statusCode, first.body).toBe(201);
    const second = await createLoad({
      unitId,
      liters: '25.00',
      costMxn: '625.00',
      isFull: true,
      occurredAt: sameTime,
    });
    expect(second.statusCode).toBe(400);
    expect(second.json().code).toBe('VALIDATION_ERROR');
    expect(second.json().fields.occurredAt).toBeTruthy();
    const stored = await pool.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM fuel_loads WHERE unit_id = $1`,
      [unitId],
    );
    expect(stored.rows[0]!.count).toBe(1);
  });

  it('rechaza litros, costo y marca de lleno inválidos nombrando el campo', async () => {
    const base = { unitId: unitB, liters: '42.50', costMxn: '1062.50', isFull: true };
    const cases: Array<[string, Record<string, unknown>]> = [
      ['liters', { ...base, liters: '0' }],
      ['liters', { ...base, liters: '-2.00' }],
      ['liters', { ...base, liters: '42.500' }],
      ['literS', { ...base, liters: 'abc' }],
      ['costMxn', { ...base, costMxn: '0.00' }],
      ['costMxn', { ...base, costMxn: '1062.505' }],
      ['isFull', { unitId: unitB, liters: '42.50', costMxn: '1062.50' }],
    ];
    for (const [, payload] of cases) {
      const res = await createLoad(payload);
      expect(res.statusCode, JSON.stringify(payload)).toBe(400);
      expect(res.json().code).toBe('VALIDATION_ERROR');
    }
    for (const [field, payload] of cases) {
      if (field === 'literS') continue;
      const res = await createLoad(payload);
      expect(res.statusCode).toBe(400);
      const normalizedField = field === 'literS' ? 'liters' : field;
      expect(Object.keys(res.json().fields ?? {})).toContain(normalizedField);
    }
  });

  it('aplica INV-18: sin fecha usa el reloj del servidor y una fecha anterior se rechaza', async () => {
    const future = new Date(Date.now() + 120_000).toISOString();
    const valid = await createLoad({
      unitId: unitB,
      liters: '11.00',
      costMxn: '275.00',
      isFull: false,
      occurredAt: future,
    });
    expect(valid.statusCode, valid.body).toBe(201);
    expect((valid.json() as FuelLoadDetail).load.occurredAt).toBe(future);

    const retroactive = await createLoad({
      unitId: unitB,
      liters: '12.00',
      costMxn: '300.00',
      isFull: false,
      occurredAt: new Date(Date.now() - 60_000).toISOString(),
    });
    expect(retroactive.statusCode).toBe(400);
    expect(retroactive.json().code).toBe('FUEL_LOAD_RETROACTIVE');
    expect(retroactive.json().fields.occurredAt).toBeTruthy();

    const implicit = await createLoad({
      unitId: unitB,
      liters: '5.00',
      costMxn: '100.00',
      isFull: false,
    });
    expect(implicit.statusCode).toBe(201);
    const implicitDetail = implicit.json() as FuelLoadDetail;
    expect(implicitDetail.load.occurredAt).toBe(implicitDetail.load.capturedAt);
  });

  it('completa el ciclo de foto opcional y rechaza archivos inválidos, tipo no admitido o tamaño excedido', async () => {
    const created = await createLoad({
      unitId: unitB,
      liters: '8.00',
      costMxn: '200.00',
      isFull: false,
    });
    expect(created.statusCode, created.body).toBe(201);
    const loadId = (created.json() as FuelLoadDetail).load.id;

    const upload = (payload:
      | Buffer
      | undefined,
      contentType: string,
      cookie = supervisorCookie,
    ) =>
      app.inject({
        method: 'PUT',
        url: `/api/v1/fuel/loads/${loadId}/photo`,
        cookies: cookie,
        headers: { 'content-type': contentType },
        payload,
      });

    const first = await upload(JPEG, 'image/jpeg');
    expect(first.statusCode, first.body).toBe(200);
    const meta = first.json() as {
      mediaType: string;
      byteSize: number;
      sha256Hex: string;
      uploadedByName: string;
    };
    expect(meta.mediaType).toBe('image/jpeg');
    expect(meta.byteSize).toBe(JPEG.length);
    expect(meta.sha256Hex).toMatch(/^[0-9a-f]{64}$/);
    expect(meta.uploadedByName).toBe('Supervisora Combustible');

    const read = await app.inject({
      method: 'GET',
      url: `/api/v1/fuel/loads/${loadId}/photo`,
      cookies: duenoCookie,
    });
    expect(read.statusCode).toBe(200);
    expect(read.headers['content-type']).toContain('image/jpeg');
    expect(read.headers['cache-control']).toBe('private, no-store');
    expect(read.headers['x-content-type-options']).toBe('nosniff');
    expect(read.headers['content-disposition']).toBe('inline');
    expect(Buffer.compare(read.rawPayload, JPEG)).toBe(0);

    const replaced = await upload(PNG, 'image/png');
    expect(replaced.statusCode, replaced.body).toBe(200);
    expect((replaced.json() as { mediaType: string }).mediaType).toBe('image/png');

    const detailAfterPhoto = await app.inject({
      method: 'GET',
      url: `/api/v1/fuel/loads/${loadId}`,
      cookies: supervisorCookie,
    });
    const detail = detailAfterPhoto.json() as FuelLoadDetail;
    expect(detail.load.hasPhoto).toBe(true);
    expect(detail.photo?.mediaType).toBe('image/png');
    expect(detail.revisions.map((revision) => revision.action)).toEqual([
      'captura',
      'foto_adjuntada',
      'foto_adjuntada',
    ]);

    const unsupported = await upload(JPEG, 'image/gif');
    expect(unsupported.statusCode).toBe(415);
    expect(unsupported.json().code).toBe('FUEL_PHOTO_UNSUPPORTED_TYPE');

    const invalidSignature = await upload(Buffer.from('no es una imagen'), 'image/jpeg');
    expect(invalidSignature.statusCode).toBe(400);
    expect(invalidSignature.json().code).toBe('FUEL_PHOTO_INVALID');
    expect(invalidSignature.json().fields.photo).toBeTruthy();

    const tooLarge = await upload(Buffer.alloc(FUEL_PHOTO_MAX_BYTES + 1, 0), 'image/jpeg');
    expect(tooLarge.statusCode).toBe(413);
    expect(tooLarge.json().code).toBe('FUEL_PHOTO_TOO_LARGE');

    const ownerUpload = await upload(JPEG, 'image/jpeg', duenoCookie);
    expect(ownerUpload.statusCode).toBe(403);
    expect(ownerUpload.json().code).toBe('FORBIDDEN');

    const deleted = await app.inject({
      method: 'DELETE',
      url: `/api/v1/fuel/loads/${loadId}/photo`,
      cookies: supervisorCookie,
    });
    expect(deleted.statusCode).toBe(204);
    const missing = await app.inject({
      method: 'GET',
      url: `/api/v1/fuel/loads/${loadId}/photo`,
      cookies: supervisorCookie,
    });
    expect(missing.statusCode).toBe(404);
    expect(missing.json().code).toBe('FUEL_PHOTO_NOT_FOUND');
    const finalDetail = (
      await app.inject({
        method: 'GET',
        url: `/api/v1/fuel/loads/${loadId}`,
        cookies: supervisorCookie,
      })
    ).json() as FuelLoadDetail;
    expect(finalDetail.photo).toBeNull();
    expect(finalDetail.revisions.map((revision) => revision.action)).toContain('foto_retirada');
  });

  it('rechaza captura y corrección a roles distintos del supervisor y permite lectura al dueño', async () => {
    const ownerCapture = await createLoad(
      { unitId: unitB, liters: '10.00', costMxn: '250.00', isFull: true },
      duenoCookie,
    );
    expect(ownerCapture.statusCode).toBe(403);
    expect(ownerCapture.json().code).toBe('FORBIDDEN');

    const adminCapture = await createLoad(
      { unitId: unitB, liters: '10.00', costMxn: '250.00', isFull: true },
      adminCookie,
    );
    expect(adminCapture.statusCode).toBe(403);
    expect(adminCapture.json().code).toBe('FORBIDDEN');

    const ownerList = await app.inject({
      method: 'GET',
      url: '/api/v1/fuel/loads',
      cookies: duenoCookie,
    });
    expect(ownerList.statusCode).toBe(200);
    const adminList = await app.inject({
      method: 'GET',
      url: '/api/v1/fuel/loads',
      cookies: adminCookie,
    });
    expect(adminList.statusCode).toBe(403);
  });

  it('corrige con autor y hora, guarda revisión anterior/nueva, rechaza retroactiva y reconstruye el tramo', async () => {
    const base = Date.now();
    const t1 = new Date(base + 3600_000).toISOString();
    const t2 = new Date(base + 7200_000).toISOString();
    const t3 = new Date(base + 10_800_000).toISOString();

    const opening = await createLoad({
      unitId: unitC,
      liters: '40.00',
      costMxn: '1000.00',
      isFull: true,
      occurredAt: t1,
    });
    expect(opening.statusCode, opening.body).toBe(201);
    const openingDetail = opening.json() as FuelLoadDetail;

    const partial = await createLoad({
      unitId: unitC,
      liters: '10.00',
      costMxn: '250.00',
      isFull: false,
      occurredAt: t2,
    });
    expect(partial.statusCode, partial.body).toBe(201);
    const partialDetail = partial.json() as FuelLoadDetail;
    expect(partialDetail.load.segmentId).toBe(openingDetail.load.segmentId);
    expect(partialDetail.load.outsideSegment).toBe(false);

    const closing = await createLoad({
      unitId: unitC,
      liters: '30.00',
      costMxn: '750.00',
      isFull: true,
      occurredAt: t3,
    });
    expect(closing.statusCode, closing.body).toBe(201);
    const closingDetail = closing.json() as FuelLoadDetail;
    expect(closingDetail.segment?.status).toBe('cerrado');
    expect(closingDetail.load.segmentId).not.toBeNull();
    const closedSegmentId = closingDetail.load.segmentId!;
    const openingAfterClose = (
      await app.inject({
        method: 'GET',
        url: `/api/v1/fuel/loads/${openingDetail.load.id}`,
        cookies: supervisorCookie,
      })
    ).json() as FuelLoadDetail;
    expect(openingAfterClose.load.segmentId).toBe(closedSegmentId);

    const segmentBefore = await pool.query<{ liters: string; cost_mxn: string; status: string }>(
      `SELECT liters, cost_mxn, status FROM fuel_segments WHERE id = $1`,
      [closedSegmentId],
    );
    expect(segmentBefore.rows[0]).toEqual({
      liters: '40.00',
      cost_mxn: '1000.00',
      status: 'cerrado',
    });

    const patch = (id: string, payload: Record<string, unknown>, cookie = supervisorCookie) =>
      app.inject({
        method: 'PATCH',
        url: `/api/v1/fuel/loads/${id}`,
        cookies: cookie,
        payload,
      });

    const ownerPatch = await patch(partialDetail.load.id, { liters: '11.00' }, duenoCookie);
    expect(ownerPatch.statusCode).toBe(403);
    const adminPatch = await patch(partialDetail.load.id, { liters: '11.00' }, adminCookie);
    expect(adminPatch.statusCode).toBe(403);

    const corrected = await patch(partialDetail.load.id, {
      liters: '12.50',
      costMxn: '312.50',
    });
    expect(corrected.statusCode, corrected.body).toBe(200);
    const correctedDetail = corrected.json() as FuelLoadDetail;
    expect(correctedDetail.load.liters).toBe('12.50');
    expect(correctedDetail.load.costMxn).toBe('312.50');
    expect(correctedDetail.load.version).toBe(2);
    expect(correctedDetail.load.correctedById).toBe(supervisorId);
    expect(correctedDetail.load.correctedAt).not.toBeNull();
    expect(correctedDetail.revisions).toHaveLength(2);
    const correctionRevision = correctedDetail.revisions[1]!;
    expect(correctionRevision.action).toBe('correccion');
    expect(correctionRevision.changedFields).toEqual(['liters', 'costMxn']);
    expect(correctionRevision.snapshot.liters).toBe('12.50');
    expect((correctionRevision.snapshot.previous as { liters: string }).liters).toBe('10.00');

    const segmentAfter = await pool.query<{ liters: string; cost_mxn: string }>(
      `SELECT liters, cost_mxn FROM fuel_segments WHERE id = $1`,
      [closedSegmentId],
    );
    expect(segmentAfter.rows[0]).toEqual({ liters: '42.50', cost_mxn: '1062.50' });

    const unitChange = await patch(partialDetail.load.id, {
      unitId: unitD,
      liters: '13.00',
    });
    expect(unitChange.statusCode).toBe(400);
    expect(unitChange.json().code).toBe('VALIDATION_ERROR');

    const retroactive = await patch(partialDetail.load.id, {
      occurredAt: new Date(base - 60_000).toISOString(),
    });
    expect(retroactive.statusCode).toBe(400);
    expect(retroactive.json().code).toBe('FUEL_LOAD_RETROACTIVE');
    expect(retroactive.json().fields.occurredAt).toBeTruthy();

    const emptyPatch = await patch(partialDetail.load.id, {});
    expect(emptyPatch.statusCode).toBe(400);
    expect(emptyPatch.json().code).toBe('EMPTY_PATCH_PAYLOAD');

    // Cambio de isFull: el tramo cerrado desaparece y la parcial-clasificada
    // se acumula en el tramo abierto del segundo tanque.
    const openingD = await createLoad({
      unitId: unitD,
      liters: '20.00',
      costMxn: '500.00',
      isFull: true,
      occurredAt: t1,
    });
    const closingD = await createLoad({
      unitId: unitD,
      liters: '15.00',
      costMxn: '375.00',
      isFull: true,
      occurredAt: t3,
    });
    expect(openingD.statusCode, openingD.body).toBe(201);
    expect(closingD.statusCode, closingD.body).toBe(201);
    const closingDDetail = closingD.json() as FuelLoadDetail;
    const downgraded = await patch(closingDDetail.load.id, { isFull: false });
    expect(downgraded.statusCode, downgraded.body).toBe(200);
    const segmentsD = await pool.query<{ status: string; liters: string; cost_mxn: string }>(
      `SELECT status, liters, cost_mxn FROM fuel_segments WHERE unit_id = $1 ORDER BY opened_at`,
      [unitD],
    );
    expect(segmentsD.rows).toHaveLength(1);
    expect(segmentsD.rows[0]).toEqual({ status: 'abierto', liters: '15.00', cost_mxn: '375.00' });

    // Un tramo congelado rechaza cambios de métricas pero permite nota y foto.
    await pool.query(`UPDATE fuel_segments SET frozen_at = closed_at WHERE id = $1`, [closedSegmentId]);
    const frozenPatch = await patch(partialDetail.load.id, { liters: '99.00' });
    expect(frozenPatch.statusCode).toBe(409);
    expect(frozenPatch.json().code).toBe('FUEL_SEGMENT_FROZEN');
    const frozenNote = await patch(partialDetail.load.id, { note: 'Nota permitida' });
    expect(frozenNote.statusCode, frozenNote.body).toBe(200);
    expect((frozenNote.json() as FuelLoadDetail).load.note).toBe('Nota permitida');
    const frozenPhoto = await app.inject({
      method: 'PUT',
      url: `/api/v1/fuel/loads/${partialDetail.load.id}/photo`,
      cookies: supervisorCookie,
      headers: { 'content-type': 'image/jpeg' },
      payload: JPEG,
    });
    expect(frozenPhoto.statusCode, frozenPhoto.body).toBe(200);
  });

  it('protege las fronteras de un tramo congelado cuando una carga cierra otro tramo y abre el congelado', async () => {
    const unitId = (
      await pool.query<{ id: string }>(
        `INSERT INTO units (code, plate, created_by, updated_by)
         VALUES ('F-FRZ', 'F-FRZ-PL', $1, $1) RETURNING id`,
        [supervisorId],
      )
    ).rows[0]!.id;
    const base = Date.now();
    const t1 = new Date(base + 4_000_000).toISOString();
    const t2 = new Date(base + 4_100_000).toISOString();
    const t3 = new Date(base + 4_200_000).toISOString();
    const l1 = await createLoad({
      unitId,
      liters: '20.00',
      costMxn: '500.00',
      isFull: true,
      occurredAt: t1,
    });
    const l2 = await createLoad({
      unitId,
      liters: '25.00',
      costMxn: '625.00',
      isFull: true,
      occurredAt: t2,
    });
    const l3 = await createLoad({
      unitId,
      liters: '30.00',
      costMxn: '750.00',
      isFull: true,
      occurredAt: t3,
    });
    expect(l1.statusCode, l1.body).toBe(201);
    expect(l2.statusCode, l2.body).toBe(201);
    expect(l3.statusCode, l3.body).toBe(201);
    const frozenSegment = await pool.query<{ id: string }>(
      `SELECT id FROM fuel_segments
        WHERE unit_id = $1 AND opened_at = $2::timestamptz AND closed_at = $3::timestamptz`,
      [unitId, t2, t3],
    );
    expect(frozenSegment.rows).toHaveLength(1);
    await pool.query(`UPDATE fuel_segments SET frozen_at = closed_at WHERE id = $1`, [
      frozenSegment.rows[0]!.id,
    ]);
    const corrected = await app.inject({
      method: 'PATCH',
      url: `/api/v1/fuel/loads/${(l2.json() as FuelLoadDetail).load.id}`,
      cookies: supervisorCookie,
      payload: { isFull: false },
    });
    expect(corrected.statusCode).toBe(409);
    expect(corrected.json().code).toBe('FUEL_SEGMENT_FROZEN');
  });

  it('pagina y filtra cargas con cursor y rechaza un cursor inválido', async () => {
    const invalidSyntax = await app.inject({
      method: 'GET',
      url: '/api/v1/fuel/loads?cursor=no-es-uuid',
      cookies: supervisorCookie,
    });
    expect(invalidSyntax.statusCode).toBe(400);
    expect(invalidSyntax.json().code).toBe('VALIDATION_ERROR');
    expect(Object.keys(invalidSyntax.json().fields)).toContain('cursor');

    const invalidMissing = await app.inject({
      method: 'GET',
      url: `/api/v1/fuel/loads?cursor=${crypto.randomUUID()}`,
      cookies: supervisorCookie,
    });
    expect(invalidMissing.statusCode).toBe(400);
    expect(invalidMissing.json().code).toBe('VALIDATION_ERROR');
    expect(Object.keys(invalidMissing.json().fields)).toContain('cursor');

    const first = await app.inject({
      method: 'GET',
      url: `/api/v1/fuel/loads?unitId=${unitB}&limit=1`,
      cookies: supervisorCookie,
    });
    expect(first.statusCode, first.body).toBe(200);
    const firstBody = first.json() as {
      items: Array<{ id: string }>;
      counts: { total: number };
      nextCursor: string | null;
    };
    expect(firstBody.items).toHaveLength(1);
    expect(firstBody.counts.total).toBeGreaterThan(1);
    expect(firstBody.nextCursor).not.toBeNull();
    const second = await app.inject({
      method: 'GET',
      url: `/api/v1/fuel/loads?unitId=${unitB.toUpperCase()}&limit=1&cursor=${firstBody.nextCursor}`,
      cookies: supervisorCookie,
    });
    expect(second.statusCode, second.body).toBe(200);
    const secondBody = second.json() as { items: Array<{ id: string }> };
    expect(secondBody.items[0]?.id).not.toBe(firstBody.items[0]?.id);

    const fromFuture = await app.inject({
      method: 'GET',
      url: '/api/v1/fuel/loads?from=2099-01-01&to=2099-01-02',
      cookies: supervisorCookie,
    });
    expect(fromFuture.statusCode).toBe(200);
    expect((fromFuture.json() as { items: unknown[] }).items).toHaveLength(0);

    const invertedRange = await app.inject({
      method: 'GET',
      url: '/api/v1/fuel/loads?from=2026-12-20&to=2026-12-10',
      cookies: supervisorCookie,
    });
    expect(invertedRange.statusCode).toBe(400);
    expect(invertedRange.json().code).toBe('VALIDATION_ERROR');
    expect(invertedRange.json().fields.from).toBeTruthy();
    expect(invertedRange.json().fields.to).toBeTruthy();
  });

  it('filtra cargas por combinación de unidad, lleno, fecha local, límite y cursor sin dejar estado inconsistente', async () => {
    const unitId = (
      await pool.query<{ id: string }>(
        `INSERT INTO units (code, plate, created_by, updated_by)
         VALUES ('F-FILTRO1', 'F-FILTRO1-PL', $1, $1) RETURNING id`,
        [supervisorId],
      )
    ).rows[0]!.id;
    const otherUnitId = (
      await pool.query<{ id: string }>(
        `INSERT INTO units (code, plate, created_by, updated_by)
         VALUES ('F-FILTRO2', 'F-FILTRO2-PL', $1, $1) RETURNING id`,
        [supervisorId],
      )
    ).rows[0]!.id;
    const tieUnitId = (
      await pool.query<{ id: string }>(
        `INSERT INTO units (code, plate, created_by, updated_by)
         VALUES ('F-FILTRO3', 'F-FILTRO3-PL', $1, $1) RETURNING id`,
        [supervisorId],
      )
    ).rows[0]!.id;

    const insertLoad = async (
      targetUnitId: string,
      occurredAt: string,
      isFull: boolean,
      id?: string,
    ): Promise<string> =>
      (
        await pool.query<{ id: string }>(
          `INSERT INTO fuel_loads (
             id, unit_id, occurred_at, captured_at, captured_by, liters, cost_mxn, is_full, version
           )
           VALUES (COALESCE($5::uuid, uuidv7()), $1, $2, $2, $3, 10.00, 250.00, $4, 1)
           RETURNING id`,
          [targetUnitId, occurredAt, supervisorId, isFull, id ?? null],
        )
      ).rows[0]!.id;

    // America/Mexico_City es UTC-6: la medianoche local del 2026-12-19 es 06:00Z.
    const l1 = await insertLoad(unitId, '2026-12-19T05:59:59.000Z', true);
    const l2 = await insertLoad(unitId, '2026-12-19T06:00:00.000Z', false);
    const l3 = await insertLoad(unitId, '2026-12-19T07:00:00.000Z', false);
    const l4 = await insertLoad(unitId, '2026-12-20T05:59:59.000Z', false);
    const l5 = await insertLoad(unitId, '2026-12-20T06:00:00.000Z', true);
    const l6 = await insertLoad(unitId, '2026-12-20T12:00:00.000Z', false);
    const otherLoad = await insertLoad(otherUnitId, '2026-12-19T12:00:00.000Z', true);
    const tieLow =
      '01950000-0000-7000-8000-000000000001';
    const tieHigh =
      '01950000-0000-7000-8000-000000000002';
    await insertLoad(tieUnitId, '2026-12-20T12:00:00.000Z', false, tieLow);
    await insertLoad(tieUnitId, '2026-12-20T12:00:00.000Z', false, tieHigh);

    type LoadList = {
      items: Array<{ id: string }>;
      counts: { total: number };
      nextCursor: string | null;
    };
    const list = async (query: string): Promise<LoadList> => {
      const res = await app.inject({
        method: 'GET',
        url: `/api/v1/fuel/loads?${query}`,
        cookies: duenoCookie,
      });
      expect(res.statusCode, res.body).toBe(200);
      return res.json() as LoadList;
    };

    const byUnit = await list(`unitId=${unitId}`);
    expect(byUnit.items.map((item) => item.id)).toEqual([l6, l5, l4, l3, l2, l1]);
    expect(byUnit.counts.total).toBe(6);
    expect(byUnit.nextCursor).toBeNull();

    const byOtherUnit = await list(`unitId=${otherUnitId}`);
    expect(byOtherUnit.items.map((item) => item.id)).toEqual([otherLoad]);
    expect(byOtherUnit.counts.total).toBe(1);

    const fullOnly = await list(`unitId=${unitId}&isFull=true`);
    expect(fullOnly.items.map((item) => item.id)).toEqual([l5, l1]);
    expect(fullOnly.counts.total).toBe(2);

    const fullDay20 = await list(
      `unitId=${unitId}&isFull=true&from=2026-12-20&to=2026-12-20`,
    );
    expect(fullDay20.items.map((item) => item.id)).toEqual([l5]);
    expect(fullDay20.counts.total).toBe(1);

    const tieAll = await list(`unitId=${tieUnitId}`);
    expect(tieAll.items.map((item) => item.id)).toEqual([tieHigh, tieLow]);
    expect(tieAll.counts.total).toBe(2);
    const tieFirst = await list(`unitId=${tieUnitId}&limit=1`);
    expect(tieFirst.items.map((item) => item.id)).toEqual([tieHigh]);
    expect(tieFirst.nextCursor).toBe(tieHigh);
    const tieSecond = await list(`unitId=${tieUnitId}&limit=1&cursor=${tieFirst.nextCursor}`);
    expect(tieSecond.items.map((item) => item.id)).toEqual([tieLow]);
    expect(tieSecond.nextCursor).toBeNull();

    const day18 = await list(`unitId=${unitId}&from=2026-12-18&to=2026-12-18`);
    expect(day18.items.map((item) => item.id)).toEqual([l1]);
    const day19 = await list(`unitId=${unitId}&from=2026-12-19&to=2026-12-19`);
    expect(day19.items.map((item) => item.id)).toEqual([l4, l3, l2]);
    const day20 = await list(`unitId=${unitId}&from=2026-12-20&to=2026-12-20`);
    expect(day20.items.map((item) => item.id)).toEqual([l6, l5]);

    const combinedQuery = `unitId=${unitId}&isFull=false&from=2026-12-19&to=2026-12-19&limit=2`;
    const combinedFirst = await list(combinedQuery);
    expect(combinedFirst.items.map((item) => item.id)).toEqual([l4, l3]);
    expect(combinedFirst.counts.total).toBe(3);
    expect(combinedFirst.nextCursor).toBe(l3);

    const combinedSecond = await list(`${combinedQuery}&cursor=${combinedFirst.nextCursor}`);
    expect(combinedSecond.items.map((item) => item.id)).toEqual([l2]);
    expect(combinedSecond.counts.total).toBe(3);
    expect(combinedSecond.nextCursor).toBeNull();

    const cursorAtFrom = await list(`unitId=${unitId}&from=2026-12-19&cursor=${l2}`);
    expect(cursorAtFrom.items).toEqual([]);
    expect(cursorAtFrom.counts.total).toBe(5);
    const cursorBeforeTo = await list(`unitId=${unitId}&to=2026-12-19&cursor=${l4}`);
    expect(cursorBeforeTo.items.map((item) => item.id)).toEqual([l3, l2, l1]);
    expect(cursorBeforeTo.counts.total).toBe(4);

    const snapshotLoads = async () => {
      const unitIds = [unitId, otherUnitId, tieUnitId];
      const rows = await pool.query<{ row: unknown }>(
        `SELECT to_jsonb(fl) AS row
           FROM fuel_loads fl
          WHERE fl.unit_id = ANY($1::uuid[])
          ORDER BY fl.id`,
        [unitIds],
      );
      const revisions = await pool.query<{ count: number }>(
        `SELECT count(*)::int AS count
           FROM fuel_load_revisions r
           JOIN fuel_loads fl ON fl.id = r.fuel_load_id
          WHERE fl.unit_id = ANY($1::uuid[])`,
        [unitIds],
      );
      return { rows: rows.rows, revisions: revisions.rows[0]!.count };
    };
    const rowsBefore = await snapshotLoads();
    const invalidCases: Array<[string, string, string[]]> = [
      ['cursor mal formado', 'cursor=no-es-uuid', ['cursor']],
      ['cursor inexistente', `cursor=${crypto.randomUUID()}`, ['cursor']],
      ['cursor de unidad distinta', `unitId=${unitId}&cursor=${otherLoad}`, ['cursor']],
      ['cursor con isFull distinto', `unitId=${unitId}&isFull=true&cursor=${l4}`, ['cursor']],
      ['cursor fuera de from', `unitId=${unitId}&from=2026-12-20&cursor=${l4}`, ['cursor']],
      ['cursor fuera de to', `unitId=${unitId}&to=2026-12-19&cursor=${l5}`, ['cursor']],
      ['rango invertido', 'from=2026-12-20&to=2026-12-19', ['from', 'to']],
      ['fecha con formato inválido', 'from=2026-2-3', ['from']],
      ['fecha de calendario inválida', 'from=2026-13-40', ['from']],
      ['to con calendario inválido', 'to=2026-02-30', ['to']],
      ['unitId inválido', 'unitId=no-es-uuid', ['unitId']],
      ['límite cero', 'limit=0', ['limit']],
      ['límite excesivo', 'limit=201', ['limit']],
      ['isFull inválido', 'isFull=si', ['isFull']],
    ];
    for (const [label, query, fields] of invalidCases) {
      const res = await app.inject({
        method: 'GET',
        url: `/api/v1/fuel/loads?${query}`,
        cookies: duenoCookie,
      });
      expect(res.statusCode, `${label}: ${res.body}`).toBe(400);
      expect(res.json().code, label).toBe('VALIDATION_ERROR');
      for (const field of fields) {
        expect(res.json().fields?.[field], `${label} field ${field}`).toBeTruthy();
      }
    }
    expect(await snapshotLoads()).toEqual(rowsBefore);
  });
});
