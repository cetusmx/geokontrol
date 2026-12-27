import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import {
  ERROR_CODES,
  type QueueItemReport,
  type SyncResponse,
} from '@geokontrol/core';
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

const ID = {
  futSignal: '01950000-0000-7000-8000-000000050001',
  pendingPoint: '01950000-0000-7000-8000-000000050002',
  transientPoint: '01950000-0000-7000-8000-000000050003',
  conflictEvent: '01950000-0000-7000-8000-000000050004',
  replacement: '01950000-0000-7000-8000-000000050011',
  badDuplicate: '01950000-0000-7000-8000-000000050012',
  badKind: '01950000-0000-7000-8000-000000050013',
  badNotApplied: '01950000-0000-7000-8000-000000050014',
  badSameId: '01950000-0000-7000-8000-000000050015',
  badQuantity: '01950000-0000-7000-8000-000000050016',
};

function item(
  id: string,
  kind: QueueItemReport['kind'],
  status: QueueItemReport['status'],
  errorCode: string | null,
  tripId: string,
  unitId: string,
  capturedAt: string,
  overrides: Partial<QueueItemReport> = {},
): QueueItemReport {
  return {
    id,
    kind,
    status,
    errorCode,
    errorMessage: errorCode ? `Error ${errorCode}.` : null,
    tripId,
    unitId,
    capturedAt,
    ...overrides,
  };
}

function snapshot(items: QueueItemReport[]) {
  const pending = items.filter((entry) => entry.status === 'pendiente').length;
  const error = items.filter((entry) => entry.status === 'error').length;
  const byType = {
    deliveries: items.filter((entry) => entry.kind === 'delivery_event').length,
    points: items.filter((entry) => entry.kind === 'gps_point').length,
    closeSignals: items.filter((entry) => entry.kind === 'close_signal').length,
  };
  const dates = items
    .map((entry) => entry.capturedAt)
    .filter((value): value is string => Boolean(value))
    .sort();
  return {
    total: items.length,
    pending,
    error,
    byType,
    oldestAt: dates[0] ?? null,
    items,
  };
}

describe.skipIf(!TEST_DB_URL)(
  'PostgreSQL 18 integration — E03 v1.3.0 salida contractual de errores permanentes de cola',
  () => {
    let env!: IntegrationEnvironment;
    let pool: Pool;
    let app: FastifyInstance;
    let currentNow = new Date('2026-12-25T12:00:00.000Z');

    let supervisor: { userId: string; cookie: string };
    let dueno: { userId: string; cookie: string };
    let tripId: string;
    let unitId: string;
    let deviceId: string;
    let token: string;
    let clientId: string;

    const supervisorCookies = () => ({ [SESSION_COOKIE_NAME]: supervisor.cookie });
    const mobileHeaders = (value: string) => ({
      ...MOBILE_HEADERS,
      authorization: `Bearer ${value}`,
    });

    async function queueStatus(items: QueueItemReport[]) {
      return app.inject({
        method: 'POST',
        url: '/api/v1/mobile/queue-status',
        headers: mobileHeaders(token),
        payload: { queue: snapshot(items) },
      });
    }

    async function sync(body: Record<string, unknown>) {
      return app.inject({
        method: 'POST',
        url: '/api/v1/mobile/sync',
        headers: mobileHeaders(token),
        payload: {
          deviceNow: currentNow.toISOString(),
          queue: snapshot([]),
          ...body,
        },
      });
    }

    async function getSheet() {
      return app.inject({
        method: 'GET',
        url: '/api/v1/mobile/route-sheet',
        headers: mobileHeaders(token),
      });
    }

    async function detail() {
      return app.inject({
        method: 'GET',
        url: `/api/v1/mobile-devices/${deviceId}`,
        cookies: supervisorCookies(),
      });
    }

    async function createInstruction(payload: Record<string, unknown>) {
      return app.inject({
        method: 'POST',
        url: `/api/v1/mobile-devices/${deviceId}/discard-instructions`,
        cookies: supervisorCookies(),
        payload,
      });
    }

    beforeAll(async () => {
      env = await createIntegrationEnvironment({ mobileNow: () => currentNow });
      pool = env.pool;
      app = env.app;

      supervisor = await createSessionUser(pool, {
        username: 's.permanentes',
        fullName: 'Supervisora Permanentes',
        role: 'supervisor',
        password: 'PermPassword123!',
      });
      dueno = await createSessionUser(pool, {
        username: 'd.permanentes',
        fullName: 'Dueño Permanentes',
        role: 'dueno',
        password: 'PermPassword123!',
      });

      const operator = await pool.query<{ id: string }>(
        `INSERT INTO operators (full_name, created_by) VALUES ('Operador Permanentes', $1)
         RETURNING id`,
        [supervisor.userId],
      );
      const unit = await pool.query<{ id: string }>(
        `INSERT INTO units (code, plate, created_by) VALUES ('UPERM-01', 'PERM-01', $1)
         RETURNING id`,
        [supervisor.userId],
      );
      unitId = unit.rows[0]!.id;
      const trip = await pool.query<{ id: string }>(
        `INSERT INTO trips (
           operational_date, trip_number, unit_id, operator_id, status,
           planned_departure_at, planned_return_at, started_at, created_by
         ) VALUES (
           DATE '2026-12-25', 501, $1, $2, 'en_curso',
           '2026-12-25T11:00:00.000Z', '2026-12-25T13:00:00.000Z',
           '2026-12-25T11:00:00.000Z', $3
         ) RETURNING id`,
        [unitId, operator.rows[0]!.id, supervisor.userId],
      );
      tripId = trip.rows[0]!.id;

      const created = await app.inject({
        method: 'POST',
        url: '/api/v1/mobile-devices',
        cookies: supervisorCookies(),
        payload: { alias: 'Teléfono Permanentes', tripId },
      });
      expect(created.statusCode).toBe(201);
      deviceId = created.json().device.id as string;
      clientId = crypto.randomUUID();
      const redeemed = await app.inject({
        method: 'POST',
        url: '/api/v1/mobile/pairing/redeem',
        headers: MOBILE_HEADERS,
        remoteAddress: '10.60.1.1',
        payload: {
          code: created.json().pairingCode.code,
          clientId,
          deviceModel: 'Pixel 8',
          osVersion: 'Android 15',
        },
      });
      expect(redeemed.statusCode).toBe(200);
      token = redeemed.json().credential as string;
    }, 120_000);

    afterAll(async () => {
      await env?.close();
    }, 30_000);

    it('stores reported inventory, exposes queueItems and validates element instructions against permanent errors', async () => {
      currentNow = new Date('2026-12-25T12:00:00.000Z');
      const items: QueueItemReport[] = [
        item(ID.futSignal, 'close_signal', 'error', 'CLOSE_SIGNAL_TIME_IN_FUTURE', tripId, unitId, '2026-12-25T11:00:00.000Z'),
        item(ID.pendingPoint, 'gps_point', 'pendiente', null, tripId, unitId, '2026-12-25T11:01:00.000Z'),
        item(ID.transientPoint, 'gps_point', 'error', 'RATE_LIMITED', tripId, unitId, '2026-12-25T11:02:00.000Z'),
        item(ID.conflictEvent, 'delivery_event', 'error', 'SYNC_ITEM_ID_CONFLICT', tripId, unitId, '2026-12-25T11:03:00.000Z'),
      ];
      const reported = await queueStatus(items);
      expect(reported.statusCode).toBe(200);
      expect(reported.json().queueReport).toEqual({ accepted: 4, rejected: [] });
      expect(reported.json().tripState?.tripId).toBe(tripId);

      const afterReport = await detail();
      expect(afterReport.statusCode).toBe(200);
      expect(afterReport.json().lastSyncAt).toBeNull();
      expect(afterReport.json().lastContactAt).toBe('2026-12-25T12:00:00.000Z');
      expect(afterReport.json().queueItems).toEqual([
        expect.objectContaining({
          id: ID.futSignal,
          kind: 'close_signal',
          status: 'error',
          errorCode: 'CLOSE_SIGNAL_TIME_IN_FUTURE',
          tripId,
          unitId,
          capturedAt: '2026-12-25T11:00:00.000Z',
          reportedAt: '2026-12-25T12:00:00.000Z',
        }),
        expect.objectContaining({ id: ID.pendingPoint, status: 'pendiente' }),
        expect.objectContaining({ id: ID.transientPoint, errorCode: 'RATE_LIMITED' }),
        expect.objectContaining({ id: ID.conflictEvent, errorCode: 'SYNC_ITEM_ID_CONFLICT' }),
      ]);

      const forbidden = await app.inject({
        method: 'GET',
        url: `/api/v1/mobile-devices/${deviceId}`,
        cookies: { [SESSION_COOKIE_NAME]: dueno.cookie },
      });
      expect(forbidden.statusCode).toBe(403);
      expect(forbidden.json().code).toBe(ERROR_CODES.FORBIDDEN);

      // Validaciones de forma/alcance contra el inventario reportado.
      expect((await createInstruction({
        itemId: ID.pendingPoint,
        itemKind: 'gps_point',
        reason: 'No aplica',
      })).json()).toMatchObject({ code: ERROR_CODES.DISCARD_ITEM_INELIGIBLE });
      expect((await createInstruction({
        itemId: ID.transientPoint,
        itemKind: 'gps_point',
        reason: 'Error transitorio',
      })).statusCode).toBe(409);
      expect((await createInstruction({
        itemId: ID.transientPoint,
        itemKind: 'gps_point',
        reason: 'Error transitorio',
      })).json().code).toBe(ERROR_CODES.DISCARD_ITEM_INELIGIBLE);
      expect((await createInstruction({
        itemId: '01950000-0000-7000-8000-000000059999',
        itemKind: 'close_signal',
        reason: 'No reportado',
      })).json().code).toBe(ERROR_CODES.DISCARD_ITEM_NOT_REPORTED);
      expect((await createInstruction({
        itemId: ID.futSignal,
        itemKind: 'gps_point',
        reason: 'Tipo distinto',
      })).json().code).toBe(ERROR_CODES.DISCARD_ITEM_NOT_REPORTED);
      expect((await createInstruction({
        itemId: ID.futSignal,
        itemKind: 'close_signal',
      })).statusCode).toBe(400);

      currentNow = new Date('2026-12-25T12:04:00.000Z');
      const created = await createInstruction({
        itemId: ID.futSignal,
        itemKind: 'close_signal',
        reason: '  Reloj adelantado del teléfono  ',
      });
      expect(created.statusCode).toBe(201);
      expect(created.json()).toMatchObject({
        scope: 'elemento',
        quantity: 1,
        knownQueueCount: 4,
        itemId: ID.futSignal,
        itemKind: 'close_signal',
        itemErrorCode: 'CLOSE_SIGNAL_TIME_IN_FUTURE',
        reason: 'Reloj adelantado del teléfono',
        requestedBy: { id: supervisor.userId, fullName: 'Supervisora Permanentes' },
        requestedAt: '2026-12-25T12:04:00.000Z',
        status: 'pendiente',
        deliveredAt: null,
        deliveredVia: null,
        appliedAt: null,
        appliedVia: null,
        appliedCount: null,
        appliedRemainingCount: null,
        ackItemId: null,
        ackItemKind: null,
        replacement: null,
      });
      const duplicate = await createInstruction({
        itemId: ID.futSignal,
        itemKind: 'close_signal',
        reason: 'Otra vez',
      });
      expect(duplicate.statusCode).toBe(409);
      expect(duplicate.json().code).toBe(ERROR_CODES.DISCARD_ITEM_ALREADY_INSTRUCTED);
    });

    it('delivers pending instructions via route_sheet, sync and canje, keeping them pending until ack', async () => {
      // La instrucción aún no aplicada no se entrega hasta route-sheet/sync/canje.
      const beforeDelivery = await detail();
      expect(beforeDelivery.json().discardInstructions[0]).toMatchObject({
        status: 'pendiente',
        deliveredAt: null,
        deliveredVia: null,
      });

      currentNow = new Date('2026-12-25T12:05:00.000Z');
      const sheet1 = await getSheet();
      expect(sheet1.statusCode).toBe(200);
      expect(sheet1.json().pendingDiscardInstructions).toEqual([
        expect.objectContaining({
          scope: 'elemento',
          quantity: 1,
          itemId: ID.futSignal,
          itemKind: 'close_signal',
          itemErrorCode: 'CLOSE_SIGNAL_TIME_IN_FUTURE',
          reason: 'Reloj adelantado del teléfono',
          requestedBy: { id: supervisor.userId, fullName: 'Supervisora Permanentes' },
        }),
      ]);
      const afterSheet = await detail();
      expect(afterSheet.json().discardInstructions[0]).toMatchObject({
        status: 'entregada',
        deliveredAt: '2026-12-25T12:05:00.000Z',
        deliveredVia: 'route_sheet',
      });

      currentNow = new Date('2026-12-25T12:06:00.000Z');
      const second = await createInstruction({
        itemId: ID.conflictEvent,
        itemKind: 'delivery_event',
        reason: 'Conflicto de UUIDv7 del evento',
      });
      expect(second.statusCode).toBe(201);
      expect(second.json()).toMatchObject({
        scope: 'elemento',
        itemKind: 'delivery_event',
        itemErrorCode: 'SYNC_ITEM_ID_CONFLICT',
      });

      currentNow = new Date('2026-12-25T12:07:00.000Z');
      const items: QueueItemReport[] = [
        item(ID.futSignal, 'close_signal', 'error', 'CLOSE_SIGNAL_TIME_IN_FUTURE', tripId, unitId, '2026-12-25T11:00:00.000Z'),
        item(ID.pendingPoint, 'gps_point', 'pendiente', null, tripId, unitId, '2026-12-25T11:01:00.000Z'),
        item(ID.transientPoint, 'gps_point', 'error', 'RATE_LIMITED', tripId, unitId, '2026-12-25T11:02:00.000Z'),
        item(ID.conflictEvent, 'delivery_event', 'error', 'SYNC_ITEM_ID_CONFLICT', tripId, unitId, '2026-12-25T11:03:00.000Z'),
      ];
      const synced = await sync({ queue: snapshot(items) });
      expect(synced.statusCode).toBe(200);
      const syncBody = synced.json() as SyncResponse;
      expect(syncBody.queueReport).toEqual({ accepted: 4, rejected: [] });
      expect(syncBody.pendingDiscardInstructions.map((entry) => entry.id)).toHaveLength(2);
      const byId = new Map(syncBody.pendingDiscardInstructions.map((entry) => [entry.id, entry]));
      expect(byId.get(second.json().id)).toMatchObject({
        scope: 'elemento',
        itemKind: 'delivery_event',
        reason: 'Conflicto de UUIDv7 del evento',
      });
      const afterSync = await detail();
      const instructions = afterSync.json().discardInstructions as Array<{
        id: string;
        deliveredVia: string;
        status: string;
      }>;
      const deliveredSecond = instructions.find((entry) => entry.id === second.json().id);
      expect(deliveredSecond).toMatchObject({
        status: 'entregada',
        deliveredVia: 'sync',
      });
      expect(afterSync.json().lastSyncAt).toBe('2026-12-25T12:07:00.000Z');

      // Saldo: 4 conocidos - 2 instrucciones activas = 2 disponibles.
      currentNow = new Date('2026-12-25T12:08:00.000Z');
      expect((await createInstruction({ quantity: 3 })).json().code).toBe(
        ERROR_CODES.DISCARD_QUANTITY_EXCEEDS_KNOWN,
      );
      const quantity = await createInstruction({ quantity: 2 });
      expect(quantity.statusCode).toBe(201);
      expect(quantity.json()).toMatchObject({
        scope: 'cantidad',
        quantity: 2,
        reason: null,
        itemId: null,
        itemKind: null,
        itemErrorCode: null,
      });

      // El canje entrega solo la nueva instrucción pendiente con delivered_via='canje'.
      const reissued = await app.inject({
        method: 'POST',
        url: `/api/v1/mobile-devices/${deviceId}/pairing-codes`,
        cookies: supervisorCookies(),
        payload: { tripId },
      });
      expect(reissued.statusCode).toBe(201);
      currentNow = new Date('2026-12-25T12:09:00.000Z');
      const redeemed = await app.inject({
        method: 'POST',
        url: '/api/v1/mobile/pairing/redeem',
        headers: MOBILE_HEADERS,
        remoteAddress: '10.60.1.2',
        payload: { code: reissued.json().pairingCode.code, clientId },
      });
      expect(redeemed.statusCode).toBe(200);
      expect(redeemed.json().discardInstructions).toEqual([
        expect.objectContaining({
          scope: 'cantidad',
          quantity: 2,
          reason: null,
          itemId: null,
          itemKind: null,
          requestedBy: { id: supervisor.userId, fullName: 'Supervisora Permanentes' },
          requestedAt: '2026-12-25T12:08:00.000Z',
        }),
      ]);
      token = redeemed.json().credential as string;

      const sheet2 = await getSheet();
      expect(sheet2.statusCode).toBe(200);
      expect(sheet2.json().pendingDiscardInstructions.map((entry: { scope: string }) => entry.scope)).toEqual([
        'elemento',
        'elemento',
        'cantidad',
      ]);
      const finalDetail = await detail();
      const statuses = finalDetail.json().discardInstructions.map(
        (entry: { scope: string; deliveredVia: string }) => `${entry.scope}:${entry.deliveredVia}`,
      );
      expect(statuses).toEqual(
        expect.arrayContaining(['elemento:sync', 'elemento:route_sheet', 'cantidad:canje']),
      );
    });

    it('acks by element with mismatch, idempotency, 0/1 count and audits the replacement UUIDv7', async () => {
      const finalDetailBefore = await detail();
      const instructions = finalDetailBefore.json().discardInstructions as Array<{
        id: string;
        scope: string;
        itemId: string | null;
        deliveredVia: string;
      }>;
      const element1 = instructions.find(
        (entry) => entry.scope === 'elemento' && entry.itemId === ID.futSignal,
      )!;
      const element2 = instructions.find(
        (entry) => entry.scope === 'elemento' && entry.itemId === ID.conflictEvent,
      )!;
      const quantity = instructions.find((entry) => entry.scope === 'cantidad')!;

      currentNow = new Date('2026-12-25T12:10:00.000Z');
      const malformed = await sync({
        discardAcks: [
          {
            instructionId: element1.id,
            itemId: ID.futSignal,
            itemKind: 'close_signal',
            appliedCount: 'uno',
            remainingCount: 3,
            appliedAt: currentNow.toISOString(),
          },
        ],
      });
      expect(malformed.statusCode).toBe(400);
      expect(malformed.json().code).toBe(ERROR_CODES.VALIDATION_ERROR);

      const missingItem = await sync({
        discardAcks: [
          {
            instructionId: element1.id,
            appliedCount: 1,
            remainingCount: 3,
            appliedAt: currentNow.toISOString(),
          },
        ],
      });
      expect(missingItem.statusCode).toBe(200);
      expect((missingItem.json() as SyncResponse).results.discardAcks[0]).toMatchObject({
        instructionId: element1.id,
        applied: false,
        code: ERROR_CODES.DISCARD_ITEM_MISMATCH,
      });

      const wrongKind = await sync({
        discardAcks: [
          {
            instructionId: element1.id,
            itemId: ID.futSignal,
            itemKind: 'gps_point',
            appliedCount: 1,
            remainingCount: 3,
            appliedAt: currentNow.toISOString(),
          },
        ],
      });
      expect((wrongKind.json() as SyncResponse).results.discardAcks[0]).toMatchObject({
        applied: false,
        code: ERROR_CODES.DISCARD_ITEM_MISMATCH,
      });

      const invalidCount = await sync({
        discardAcks: [
          {
            instructionId: element1.id,
            itemId: ID.futSignal,
            itemKind: 'close_signal',
            appliedCount: 2,
            remainingCount: 2,
            appliedAt: currentNow.toISOString(),
          },
        ],
      });
      expect((invalidCount.json() as SyncResponse).results.discardAcks[0]).toMatchObject({
        applied: false,
        code: ERROR_CODES.VALIDATION_ERROR,
      });

      const notAppliedYet = await pool.query<{ applied_at: Date | null }>(
        `SELECT applied_at FROM mobile_discard_instructions WHERE id = $1`,
        [element1.id],
      );
      expect(notAppliedYet.rows[0]!.applied_at).toBeNull();

      currentNow = new Date('2026-12-25T12:11:00.000Z');
      const applied = await sync({
        discardAcks: [
          {
            instructionId: element1.id,
            itemId: ID.futSignal,
            itemKind: 'close_signal',
            appliedCount: 1,
            remainingCount: 3,
            appliedAt: '2026-12-25T12:00:00.000Z',
          },
        ],
      });
      expect(applied.statusCode).toBe(200);
      expect((applied.json() as SyncResponse).results.discardAcks).toEqual([
        {
          instructionId: element1.id,
          itemId: ID.futSignal,
          itemKind: 'close_signal',
          applied: true,
          duplicate: false,
          appliedCount: 1,
          remainingCount: 3,
        },
      ]);
      const stored = await pool.query<{
        applied_at: Date;
        applied_via: string;
        applied_count: number;
        applied_remaining_count: number;
        ack_item_id: string;
        ack_item_kind: string;
      }>(
        `SELECT applied_at, applied_via, applied_count, applied_remaining_count,
                ack_item_id, ack_item_kind
           FROM mobile_discard_instructions WHERE id = $1`,
        [element1.id],
      );
      expect(stored.rows[0]).toMatchObject({
        applied_via: 'sync',
        applied_count: 1,
        applied_remaining_count: 3,
        ack_item_id: ID.futSignal,
        ack_item_kind: 'close_signal',
      });
      expect(stored.rows[0]!.applied_at.toISOString()).toBe('2026-12-25T12:11:00.000Z');

      const duplicate = await sync({
        discardAcks: [
          {
            instructionId: element1.id,
            itemId: ID.futSignal,
            itemKind: 'close_signal',
            appliedCount: 1,
            remainingCount: 3,
            appliedAt: currentNow.toISOString(),
          },
        ],
      });
      expect((duplicate.json() as SyncResponse).results.discardAcks[0]).toMatchObject({
        applied: true,
        duplicate: true,
        appliedCount: 1,
        remainingCount: 3,
      });
      const conflict = await sync({
        discardAcks: [
          {
            instructionId: element1.id,
            itemId: ID.futSignal,
            itemKind: 'close_signal',
            appliedCount: 0,
            remainingCount: 4,
            appliedAt: currentNow.toISOString(),
          },
        ],
      });
      expect((conflict.json() as SyncResponse).results.discardAcks[0]).toMatchObject({
        applied: false,
        code: ERROR_CODES.DISCARD_ALREADY_APPLIED,
      });

      const zeroApplied = await sync({
        discardAcks: [
          {
            instructionId: element2.id,
            itemId: ID.conflictEvent,
            itemKind: 'delivery_event',
            appliedCount: 0,
            remainingCount: 3,
            appliedAt: currentNow.toISOString(),
          },
        ],
      });
      expect((zeroApplied.json() as SyncResponse).results.discardAcks[0]).toMatchObject({
        applied: true,
        duplicate: false,
        appliedCount: 0,
        remainingCount: 3,
      });

      // Reemplazo válido con UUIDv7 nuevo + inventario actualizado.
      currentNow = new Date('2026-12-25T12:12:00.000Z');
      const withReplacement: QueueItemReport[] = [
        item(ID.pendingPoint, 'gps_point', 'pendiente', null, tripId, unitId, '2026-12-25T11:01:00.000Z'),
        item(ID.transientPoint, 'gps_point', 'error', 'RATE_LIMITED', tripId, unitId, '2026-12-25T11:02:00.000Z'),
        item(ID.replacement, 'close_signal', 'pendiente', null, tripId, unitId, '2026-12-25T12:12:00.000Z', {
          replacesItemId: ID.futSignal,
        }),
      ];
      const replaced = await queueStatus(withReplacement);
      expect(replaced.statusCode).toBe(200);
      expect(replaced.json().queueReport).toEqual({ accepted: 3, rejected: [] });
      const replacementRow = await pool.query<{
        instruction_id: string;
        original_item_id: string;
        original_item_kind: string;
        replacement_item_id: string;
        replacement_item_kind: string;
      }>(
        `SELECT instruction_id, original_item_id, original_item_kind,
                replacement_item_id, replacement_item_kind
           FROM mobile_discard_replacements WHERE instruction_id = $1`,
        [element1.id],
      );
      expect(replacementRow.rows[0]).toEqual({
        instruction_id: element1.id,
        original_item_id: ID.futSignal,
        original_item_kind: 'close_signal',
        replacement_item_id: ID.replacement,
        replacement_item_kind: 'close_signal',
      });

      const detailWithReplacement = await detail();
      const history1 = detailWithReplacement
        .json()
        .discardInstructions.find((entry: { id: string }) => entry.id === element1.id);
      expect(history1).toMatchObject({
        scope: 'elemento',
        reason: 'Reloj adelantado del teléfono',
        ackItemId: ID.futSignal,
        ackItemKind: 'close_signal',
        replacement: {
          instructionId: element1.id,
          originalItemId: ID.futSignal,
          originalItemKind: 'close_signal',
          replacementItemId: ID.replacement,
          replacementItemKind: 'close_signal',
        },
      });
      expect(
        detailWithReplacement
          .json()
          .queueItems.map((entry: { id: string }) => entry.id),
      ).toEqual([ID.pendingPoint, ID.transientPoint, ID.replacement]);

      // Un reporte sin items (teléfono/versión anterior) conserva el inventario.
      const noItemsReport = await app.inject({
        method: 'POST',
        url: '/api/v1/mobile/queue-status',
        headers: mobileHeaders(token),
        payload: {
          queue: {
            total: 3,
            pending: 2,
            error: 1,
            byType: { deliveries: 0, points: 2, closeSignals: 1 },
            oldestAt: '2026-12-25T11:01:00.000Z',
          },
        },
      });
      expect(noItemsReport.statusCode).toBe(200);
      expect(noItemsReport.json().queueReport).toEqual({ accepted: 0, rejected: [] });
      expect(
        (await detail())
          .json()
          .queueItems.map((entry: { id: string }) => entry.id),
      ).toEqual([ID.pendingPoint, ID.transientPoint, ID.replacement]);

      // Instrucción por elemento entregada pero aún no aplicada con el mismo kind:
      // un reemplazo contra ella debe rechazarse; también un UUIDv4.
      const unappliedOriginal = '01950000-0000-7000-8000-000000050020';
      const unappliedReplacement = '01950000-0000-7000-8000-000000050021';
      currentNow = new Date('2026-12-25T12:12:30.000Z');
      expect(
        (await queueStatus([
          item(ID.pendingPoint, 'gps_point', 'pendiente', null, tripId, unitId, '2026-12-25T11:01:00.000Z'),
          item(ID.transientPoint, 'gps_point', 'error', 'RATE_LIMITED', tripId, unitId, '2026-12-25T11:02:00.000Z'),
          item(ID.replacement, 'close_signal', 'pendiente', null, tripId, unitId, '2026-12-25T12:12:00.000Z'),
          item(
            unappliedOriginal,
            'delivery_event',
            'error',
            'DELIVERY_EVENT_ALREADY_EXISTS',
            tripId,
            unitId,
            '2026-12-25T12:12:20.000Z',
          ),
        ])).statusCode,
      ).toBe(200);
      const unappliedInstruction = await createInstruction({
        itemId: unappliedOriginal,
        itemKind: 'delivery_event',
        reason: 'Pedido ya tiene evento',
      });
      expect(unappliedInstruction.statusCode).toBe(201);
      expect((await getSheet()).statusCode).toBe(200);

      // Reemplazos inválidos: no borran el elemento reportado ni la instrucción.
      const badV4Id = crypto.randomUUID();
      const withInvalid: QueueItemReport[] = [
        item(ID.pendingPoint, 'gps_point', 'pendiente', null, tripId, unitId, '2026-12-25T11:01:00.000Z'),
        item(ID.transientPoint, 'gps_point', 'error', 'RATE_LIMITED', tripId, unitId, '2026-12-25T11:02:00.000Z'),
        item(ID.replacement, 'close_signal', 'pendiente', null, tripId, unitId, '2026-12-25T12:12:00.000Z', {
          replacesItemId: ID.futSignal,
        }),
        item(unappliedOriginal, 'delivery_event', 'error', 'DELIVERY_EVENT_ALREADY_EXISTS', tripId, unitId, '2026-12-25T12:12:20.000Z'),
        item(ID.badDuplicate, 'close_signal', 'pendiente', null, tripId, unitId, '2026-12-25T12:13:00.000Z', {
          replacesItemId: ID.futSignal,
        }),
        item(ID.badKind, 'gps_point', 'pendiente', null, tripId, unitId, '2026-12-25T12:14:00.000Z', {
          replacesItemId: ID.futSignal,
        }),
        item(ID.badNotApplied, 'gps_point', 'pendiente', null, tripId, unitId, '2026-12-25T12:15:00.000Z', {
          replacesItemId: ID.conflictEvent,
        }),
        item(ID.futSignal, 'close_signal', 'pendiente', null, tripId, unitId, '2026-12-25T12:16:00.000Z', {
          replacesItemId: ID.futSignal,
        }),
        item(
          ID.badQuantity,
          'delivery_event',
          'pendiente',
          null,
          tripId,
          unitId,
          '2026-12-25T12:17:00.000Z',
          { replacesItemId: quantity.id },
        ),
        item(
          badV4Id,
          'delivery_event',
          'pendiente',
          null,
          tripId,
          unitId,
          '2026-12-25T12:18:00.000Z',
          { replacesItemId: ID.conflictEvent },
        ),
        item(
          unappliedReplacement,
          'delivery_event',
          'pendiente',
          null,
          tripId,
          unitId,
          '2026-12-25T12:19:00.000Z',
          { replacesItemId: unappliedOriginal },
        ),
      ];
      const rejectedReport = await queueStatus(withInvalid);
      expect(rejectedReport.statusCode).toBe(200);
      const report = rejectedReport.json().queueReport as {
        accepted: number;
        rejected: Array<{ itemId: string; code: string }>;
      };
      expect(report.accepted).toBe(withInvalid.length);
      expect(report.rejected).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ itemId: ID.badDuplicate, code: ERROR_CODES.DISCARD_REPLACEMENT_INVALID }),
          expect.objectContaining({ itemId: ID.badKind, code: ERROR_CODES.DISCARD_REPLACEMENT_INVALID }),
          expect.objectContaining({ itemId: ID.badNotApplied, code: ERROR_CODES.DISCARD_REPLACEMENT_INVALID }),
          expect.objectContaining({ itemId: ID.futSignal, code: ERROR_CODES.DISCARD_REPLACEMENT_INVALID }),
          expect.objectContaining({ itemId: ID.badQuantity, code: ERROR_CODES.DISCARD_REPLACEMENT_INVALID }),
          expect.objectContaining({ itemId: badV4Id, code: ERROR_CODES.DISCARD_REPLACEMENT_INVALID }),
          expect.objectContaining({ itemId: unappliedReplacement, code: ERROR_CODES.DISCARD_REPLACEMENT_INVALID }),
        ]),
      );
      const replacementCount = await pool.query<{ total: string }>(
        `SELECT count(*)::text AS total FROM mobile_discard_replacements`,
      );
      expect(replacementCount.rows[0]!.total).toBe('1');
      const stillPresent = await pool.query<{ total: string }>(
        `SELECT count(*)::text AS total FROM mobile_queue_reported_items
          WHERE mobile_device_id = $1 AND item_id = ANY($2::uuid[])`,
        [
          deviceId,
          [
            ID.badDuplicate,
            ID.badKind,
            ID.badNotApplied,
            ID.futSignal,
            ID.badQuantity,
            badV4Id,
            unappliedReplacement,
          ],
        ],
      );
      expect(stillPresent.rows[0]!.total).toBe('7');

      // Limpiar instrucciones activas (cantidad y elemento no aplicado) acusando.
      const ackCleanup = await sync({
        discardAcks: [
          {
            instructionId: quantity.id,
            appliedCount: 0,
            remainingCount: 0,
            appliedAt: currentNow.toISOString(),
          },
          {
            instructionId: unappliedInstruction.json().id,
            itemId: unappliedOriginal,
            itemKind: 'delivery_event',
            appliedCount: 0,
            remainingCount: 0,
            appliedAt: currentNow.toISOString(),
          },
        ],
      });
      expect(ackCleanup.statusCode).toBe(200);
      expect((ackCleanup.json() as SyncResponse).results.discardAcks.every((ack) => ack.applied)).toBe(true);
    });

    it('audits a replacement reported in the same sync that acknowledges its element discard', async () => {
      const original = '01950000-0000-7000-8000-000000050022';
      const replacement = '01950000-0000-7000-8000-000000050023';
      currentNow = new Date('2026-12-25T12:30:00.000Z');
      const report = await queueStatus([
        item(original, 'delivery_event', 'error', 'DELIVERY_EVENT_ALREADY_EXISTS', tripId, unitId, '2026-12-25T12:29:00.000Z'),
      ]);
      expect(report.statusCode).toBe(200);
      const instruction = await createInstruction({
        itemId: original,
        itemKind: 'delivery_event',
        reason: 'Evento duplicado; recapturar',
      });
      expect(instruction.statusCode).toBe(201);
      const instructionId = instruction.json().id as string;
      currentNow = new Date('2026-12-25T12:31:00.000Z');
      expect((await getSheet()).statusCode).toBe(200);

      currentNow = new Date('2026-12-25T12:32:00.000Z');
      const sameSync = await sync({
        queue: snapshot([
          item(replacement, 'delivery_event', 'pendiente', null, tripId, unitId, '2026-12-25T12:32:00.000Z', {
            replacesItemId: original,
          }),
        ]),
        discardAcks: [
          {
            instructionId,
            itemId: original,
            itemKind: 'delivery_event',
            appliedCount: 1,
            remainingCount: 1,
            appliedAt: currentNow.toISOString(),
          },
        ],
      });
      expect(sameSync.statusCode).toBe(200);
      expect((sameSync.json() as SyncResponse).results.discardAcks[0]).toMatchObject({
        instructionId,
        applied: true,
        duplicate: false,
        appliedCount: 1,
      });
      expect((sameSync.json() as SyncResponse).queueReport).toEqual({ accepted: 1, rejected: [] });
      const audited = await pool.query<{
        instruction_id: string;
        replacement_item_id: string;
        original_item_id: string;
      }>(
        `SELECT instruction_id, replacement_item_id, original_item_id
           FROM mobile_discard_replacements WHERE instruction_id = $1`,
        [instructionId],
      );
      expect(audited.rows[0]).toEqual({
        instruction_id: instructionId,
        replacement_item_id: replacement,
        original_item_id: original,
      });

      // Reintento idempotente del mismo reporte de reemplazo no lo rechaza.
      const replay = await sync({
        queue: snapshot([
          item(replacement, 'delivery_event', 'pendiente', null, tripId, unitId, '2026-12-25T12:32:00.000Z', {
            replacesItemId: original,
          }),
        ]),
      });
      expect(replay.statusCode).toBe(200);
      expect((replay.json() as SyncResponse).queueReport).toEqual({ accepted: 1, rejected: [] });
    });
  },
);
