import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import type { SyncRequest, SyncResponse } from '@geokontrol/core';
import { MobileApiClient, MobileApiError } from '../src/api/client.js';
import { CloseSignalPanel } from '../src/components/CloseSignalPanel.js';
import { QueueScreen } from '../src/components/QueueScreen.js';
import { enqueueCloseSignalLocally } from '../src/logic/closeSignal.js';
import { reportQueueIfPossible } from '../src/logic/session.js';
import { saveCapturedDeliveryLocally, syncDeliveryQueue } from '../src/logic/sync.js';
import { LocalQueueDb, type QueueCounts, type StorageUsage } from '../src/storage/localDb.js';
import type { MobileSecureStore } from '../src/storage/secureStore.js';
import { createNodeSqliteAdapter, textOf } from './fixtures.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const TRIP_ID = '01950000-0000-7000-8000-000000000042';
const UNIT_ID = '01950000-0000-7000-8000-000000000101';
const OLD_SIGNAL = '01950000-0000-7000-8000-000000000501';
const NEW_SIGNAL = '01950000-0000-7000-8000-000000000502';
const ITEM_1 = '01950000-0000-7000-8000-000000000511';
const ITEM_2 = '01950000-0000-7000-8000-000000000512';
const ITEM_3 = '01950000-0000-7000-8000-000000000513';
const INSTRUCTION_1 = '01950000-0000-7000-8000-000000000601';
const SUPERVISOR_ID = '01950000-0000-7000-8000-000000000701';
const CLIENT_ID = '01950000-0000-7000-8000-000000000801';

function memorySecureStore(token = 'gkm_test_token'): MobileSecureStore {
  return {
    async getCredential() {
      return token;
    },
    async setCredential() {},
    async deleteCredential() {},
    async getOrCreateClientId() {
      return CLIENT_ID;
    },
    async getClientId() {
      return CLIENT_ID;
    },
    async setClientId() {},
  } as MobileSecureStore;
}

function render(element: React.ReactElement): ReactTestRenderer {
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(element);
  });
  return renderer;
}

function allText(renderer: ReactTestRenderer): string {
  return renderer.root
    .findAll((node) => node.type === 'Text')
    .map((node) => textOf(node.props.children))
    .join('\n');
}

function pressables(renderer: ReactTestRenderer): ReactTestInstance[] {
  return renderer.root.findAll((node) => node.type === 'Pressable');
}

function pointPayload(id: string) {
  return {
    id,
    tripId: TRIP_ID,
    capturedAt: '2026-12-25T11:30:00.000Z',
    lat: 21.1219,
    lng: -101.6824,
    accuracyM: 18,
    speedKmh: 32.5,
    headingDeg: 90,
    hasFix: true,
  };
}

async function seedQueueItem(
  db: LocalQueueDb,
  input: {
    id: string;
    kind: 'delivery_event' | 'gps_point' | 'close_signal';
    capturedAt?: string;
    status?: 'pendiente' | 'error';
    errorCode?: string | null;
    errorMessage?: string | null;
    payloadJson?: string;
  },
) {
  const result = await db.saveQueueItem({
    id: input.id,
    kind: input.kind,
    tripId: TRIP_ID,
    unitId: UNIT_ID,
    payloadJson:
      input.payloadJson ??
      (input.kind === 'gps_point'
        ? JSON.stringify(pointPayload(input.id))
        : JSON.stringify({ id: input.id, tripId: TRIP_ID })),
    capturedAt: input.capturedAt ?? '2026-12-25T11:30:00.000Z',
    status: input.status ?? 'pendiente',
    errorCode: input.errorCode ?? null,
    errorMessage: input.errorMessage ?? null,
  });
  expect(result.saved).toBe(true);
}

const DELIVERED_ELEMENT_INSTRUCTION = {
  id: INSTRUCTION_1,
  scope: 'elemento' as const,
  quantity: 1,
  itemId: ITEM_1,
  itemKind: 'close_signal' as const,
  itemErrorCode: 'CLOSE_SIGNAL_TIME_IN_FUTURE',
  reason: 'Reloj adelantado del teléfono',
  requestedBy: { id: SUPERVISOR_ID, fullName: 'Supervisora Campo' },
  requestedAt: '2026-12-25T11:50:00.000Z',
};

describe('E03 salida contractual de errores permanentes de cola (móvil)', () => {
  it('migrates a legacy local schema preserving pending instructions as cantidad and creates discard_audit', async () => {
    const adapter = createNodeSqliteAdapter();
    await adapter.execAsync(`
      CREATE TABLE pending_discard_instructions (
        id TEXT PRIMARY KEY,
        quantity INTEGER NOT NULL CHECK (quantity >= 1),
        requested_at TEXT NOT NULL
      );
      INSERT INTO pending_discard_instructions (id, quantity, requested_at)
      VALUES ('legacy-1', 2, '2026-12-25T10:00:00.000Z');
    `);
    const db = new LocalQueueDb(adapter);
    await db.initialize();
    const columns = await adapter.getAllAsync<{ name: string }>(
      `PRAGMA table_info(pending_discard_instructions)`,
    );
    expect(columns.map((column) => column.name)).toEqual(
      expect.arrayContaining([
        'scope',
        'item_id',
        'item_kind',
        'item_error_code',
        'reason',
        'requested_by_id',
        'requested_by_name',
      ]),
    );
    const tables = await adapter.getAllAsync<{ name: string }>(
      `SELECT name FROM sqlite_master WHERE type = 'table'`,
    );
    expect(tables.map((row) => row.name)).toContain('discard_audit');
    const pending = await db.listPendingDiscardInstructions();
    expect(pending).toEqual([
      expect.objectContaining({ id: 'legacy-1', scope: 'cantidad', quantity: 2 }),
    ]);
  });

  it('applies element instructions only to the exact id+kind, audits and keeps other items', async () => {
    const db = new LocalQueueDb(createNodeSqliteAdapter());
    await db.initialize();
    await seedQueueItem(db, { id: ITEM_1, kind: 'close_signal', capturedAt: '2026-12-25T11:30:00.000Z' });
    await seedQueueItem(db, { id: ITEM_2, kind: 'delivery_event', capturedAt: '2026-12-25T11:31:00.000Z' });

    const applied = await db.applyDiscardInstructions(
      [DELIVERED_ELEMENT_INSTRUCTION],
      new Date('2026-12-25T12:00:00.000Z'),
    );
    expect(applied).toEqual([
      { instructionId: INSTRUCTION_1, appliedCount: 1, remainingCount: 1 },
    ]);
    expect((await db.listQueueItems()).map((item) => item.id)).toEqual([ITEM_2]);
    const audit = await db.listDiscardAudit();
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      instructionId: INSTRUCTION_1,
      scope: 'elemento',
      itemId: ITEM_1,
      itemKind: 'close_signal',
      reason: 'Reloj adelantado del teléfono',
      requestedById: SUPERVISOR_ID,
      requestedByName: 'Supervisora Campo',
      appliedCount: 1,
      remainingCount: 1,
    });
    const acks = await db.getPendingDiscardAcks();
    expect(acks).toEqual([
      {
        instructionId: INSTRUCTION_1,
        itemId: ITEM_1,
        itemKind: 'close_signal',
        appliedCount: 1,
        remainingCount: 1,
        appliedAt: '2026-12-25T12:00:00.000Z',
      },
    ]);

    // Elemento ausente o con kind distinto: no borra otro, appliedCount=0 con aviso.
    const mismatch = await db.applyDiscardInstructions(
      [
        {
          ...DELIVERED_ELEMENT_INSTRUCTION,
          id: '01950000-0000-7000-8000-000000000602',
          itemId: ITEM_2,
          itemKind: 'close_signal',
        },
      ],
      new Date('2026-12-25T12:01:00.000Z'),
    );
    expect(mismatch[0]).toMatchObject({
      appliedCount: 0,
      remainingCount: 1,
      warning: expect.stringContaining('no se descartó otro elemento'),
    });
    expect((await db.listQueueItems()).map((item) => item.id)).toEqual([ITEM_2]);
    expect(await db.listDiscardAudit()).toHaveLength(2);
  });

  it('links a replacement UUIDv7 after explicit discard and reports replacesItemId once', async () => {
    const db = new LocalQueueDb(createNodeSqliteAdapter());
    await db.initialize();
    await seedQueueItem(db, {
      id: OLD_SIGNAL,
      kind: 'close_signal',
      status: 'error',
      errorCode: 'CLOSE_SIGNAL_TIME_IN_FUTURE',
      errorMessage: 'Hora futura.',
      payloadJson: JSON.stringify({
        id: OLD_SIGNAL,
        tripId: TRIP_ID,
        capturedAt: '2030-01-01T00:00:00.000Z',
      }),
    });
    await db.applyDiscardInstructions(
      [{ ...DELIVERED_ELEMENT_INSTRUCTION, itemId: OLD_SIGNAL }],
      new Date('2026-12-25T12:00:00.000Z'),
    );
    expect(await db.listQueueItems()).toEqual([]);
    const now = new Date('2026-12-25T12:05:00.000Z');
    const enqueued = await enqueueCloseSignalLocally(db, {
      tripId: TRIP_ID,
      unitId: UNIT_ID,
      now,
      generateId: async () => NEW_SIGNAL,
    });
    expect(enqueued).toMatchObject({ saved: true, id: NEW_SIGNAL, duplicate: false });
    expect(NEW_SIGNAL).not.toBe(OLD_SIGNAL);
    const audit = await db.listDiscardAudit();
    expect(audit[0]).toMatchObject({
      replacementItemId: NEW_SIGNAL,
      replacementKind: 'close_signal',
      replacementAt: now.toISOString(),
    });

    const first = await db.buildQueueItemReports();
    expect(first.items).toHaveLength(1);
    expect(first.items[0]).toMatchObject({
      id: NEW_SIGNAL,
      kind: 'close_signal',
      replacesItemId: OLD_SIGNAL,
    });
    expect(first.replacementsToMark).toEqual([NEW_SIGNAL]);

    const reportedBodies: SyncRequest['queue'][] = [];
    let reportCall = 0;
    const reportApi = {
      reportQueueStatus: vi.fn(async (_token: string, queue: SyncRequest['queue']) => {
        reportedBodies.push(queue);
        reportCall += 1;
        return {
          serverTime: '2026-12-25T12:06:00.000Z',
          tripState: null,
          sheetRevision: null,
          queueReport: {
            accepted: queue.items?.length ?? 0,
            rejected:
              reportCall === 1
                ? [
                    {
                      itemId: NEW_SIGNAL,
                      code: 'DISCARD_REPLACEMENT_INVALID',
                      message: 'Rechazo temporal.',
                    },
                  ]
                : [],
          },
        };
      }),
    } as unknown as MobileApiClient;
    await reportQueueIfPossible({ api: reportApi, db }, 'gkm_token');
    expect(reportedBodies[0]!.items?.[0]?.replacesItemId).toBe(OLD_SIGNAL);
    await reportQueueIfPossible({ api: reportApi, db }, 'gkm_token');
    // Un reemplazo rechazado no se marca como reportado: se reintenta.
    expect(reportedBodies[1]!.items?.[0]?.replacesItemId).toBe(OLD_SIGNAL);
    await reportQueueIfPossible({ api: reportApi, db }, 'gkm_token');
    expect(reportedBodies[2]!.items?.[0]?.replacesItemId).toBeUndefined();
    expect((await db.buildQueueItemReports()).replacementsToMark).toEqual([]);
  });

  it('does not link a replacement from another trip/order and does link the matching delivery event', async () => {
    const db = new LocalQueueDb(createNodeSqliteAdapter());
    await db.initialize();
    await seedQueueItem(db, {
      id: ITEM_1,
      kind: 'delivery_event',
      status: 'error',
      errorCode: 'SYNC_ITEM_ID_CONFLICT',
      errorMessage: 'Conflicto.',
      payloadJson: JSON.stringify({
        id: ITEM_1,
        tripId: TRIP_ID,
        orderId: '01950000-0000-7000-8000-000000001001',
        signatureId: '01950000-0000-7000-8000-000000001002',
        occurredAt: '2026-12-25T11:30:00.000Z',
        recipientName: 'Ana',
      }),
    });
    await db.applyDiscardInstructions(
      [
        {
          ...DELIVERED_ELEMENT_INSTRUCTION,
          itemId: ITEM_1,
          itemKind: 'delivery_event',
          itemErrorCode: 'SYNC_ITEM_ID_CONFLICT',
          reason: 'Evento con UUID repetido',
        },
      ],
      new Date('2026-12-25T12:00:00.000Z'),
    );
    const makeBundle = (orderId: string, tripId: string, eventId: string) => ({
      signatureId: '01950000-0000-7000-8000-000000001002',
      signature: {
        id: '01950000-0000-7000-8000-000000001002',
        capturedAt: '2026-12-25T12:05:00.000Z',
        viewBoxWidth: 1000,
        viewBoxHeight: 400,
        strokes: [
          [
            [10, 20],
            [30, 40],
          ],
        ],
      },
      signaturePayload: {
        viewBoxWidth: 1000,
        viewBoxHeight: 400,
        strokes: [
          [
            [10, 20],
            [30, 40],
          ],
        ],
      },
      events: [
        {
          id: eventId,
          orderId,
          tripId,
          signatureId: '01950000-0000-7000-8000-000000001002',
          occurredAt: '2026-12-25T12:05:00.000Z',
          channel: 'campo' as const,
          evidenceType: 'firma' as const,
          recipientName: 'Ana',
          recipientRole: null,
          recipientNote: null,
          missingItemsNote: null,
        },
      ],
    });
    const unrelated = await saveCapturedDeliveryLocally(db, {
      unitId: UNIT_ID,
      bundle: makeBundle(
        '01950000-0000-7000-8000-000000001999',
        TRIP_ID,
        '01950000-0000-7000-8000-000000001021',
      ),
    });
    expect(unrelated.saved).toBe(true);
    expect((await db.listDiscardAudit())[0]!.replacementItemId).toBeNull();
    await db.deleteQueueItem('01950000-0000-7000-8000-000000001021');

    const matching = await saveCapturedDeliveryLocally(db, {
      unitId: UNIT_ID,
      bundle: makeBundle(
        '01950000-0000-7000-8000-000000001001',
        TRIP_ID,
        '01950000-0000-7000-8000-000000001022',
      ),
    });
    expect(matching.saved).toBe(true);
    expect((await db.listDiscardAudit())[0]).toMatchObject({
      replacementItemId: '01950000-0000-7000-8000-000000001022',
      replacementKind: 'delivery_event',
      orderId: '01950000-0000-7000-8000-000000001001',
      tripId: TRIP_ID,
    });
  });

  it('caps inventory reports at 500 items prioritizing permanent errors', async () => {
    const adapter = createNodeSqliteAdapter();
    const db = new LocalQueueDb(adapter);
    await db.initialize();
    for (let index = 1; index <= 500; index += 1) {
      const id = `01950000-0000-7000-8000-${String(100000 + index).padStart(12, '0')}`;
      await adapter.runAsync(
        `INSERT INTO queue_items (
           id, kind, trip_id, unit_id, payload_json, status, attempts, captured_at
         ) VALUES (?, 'gps_point', ?, ?, '{}', 'pendiente', 0, ?)`,
        [id, TRIP_ID, UNIT_ID, `2026-12-25T11:${String(index % 60).padStart(2, '0')}:00.000Z`],
      );
    }
    await adapter.runAsync(
      `INSERT INTO queue_items (
         id, kind, trip_id, unit_id, payload_json, status, error_code, error_message,
         attempts, captured_at
       ) VALUES (?, 'close_signal', ?, ?, '{}', 'error', 'CLOSE_SIGNAL_TIME_IN_FUTURE',
                 'Hora futura.', 0, '2026-12-25T12:30:00.000Z')`,
      [ITEM_1, TRIP_ID, UNIT_ID],
    );
    const report = await db.buildQueueItemReports();
    expect(report.items).toHaveLength(500);
    expect(report.items[0]).toMatchObject({
      id: ITEM_1,
      status: 'error',
      errorCode: 'CLOSE_SIGNAL_TIME_IN_FUTURE',
    });
  });

  it('preserves malformed ack entries when removing a valid ack and handles invalid GPS payloads as permanent', async () => {
    const db = new LocalQueueDb(createNodeSqliteAdapter());
    await db.initialize();
    const validInstruction = '01950000-0000-7000-8000-000000000603';
    await db.setMeta(
      'pending_discard_acks',
      JSON.stringify([
        { instructionId: validInstruction, appliedCount: 1, remainingCount: 0, appliedAt: '2026-12-25T12:00:00.000Z' },
        { instructionId: 'malformado', appliedCount: 'x' },
        null,
      ]),
    );
    await db.removePendingDiscardAcks([validInstruction]);
    expect(await db.getPendingDiscardAckEntries()).toEqual([
      { instructionId: 'malformado', appliedCount: 'x' },
      null,
    ]);
    await db.setMeta('pending_discard_acks', '{no-es-json');
    expect(await db.getPendingDiscardAckEntries()).toEqual([{ malformedRaw: '{no-es-json' }]);

    const dbPoints = new LocalQueueDb(createNodeSqliteAdapter());
    await dbPoints.initialize();
    await dbPoints.saveQueueItem({
      id: '01950000-0000-7000-8000-000000009011',
      kind: 'gps_point',
      tripId: TRIP_ID,
      unitId: UNIT_ID,
      payloadJson: JSON.stringify({ id: 'bad-point' }),
      capturedAt: '2026-12-25T11:30:00.000Z',
    });
    const api = { sync: vi.fn() } as unknown as MobileApiClient;
    await syncDeliveryQueue({
      db: dbPoints,
      api,
      secureStore: memorySecureStore(),
      now: () => new Date('2026-12-25T12:00:00.000Z'),
      online: true,
    });
    expect(api.sync).not.toHaveBeenCalled();
    expect(await dbPoints.getQueueItem('01950000-0000-7000-8000-000000009011')).toMatchObject({
      status: 'error',
      errorCode: 'SYNC_ITEM_INVALID_PAYLOAD',
    });
  });

  it('reports queue.items with error details, applies a delivered element instruction and keeps malformed/rejected acks', async () => {
    const db = new LocalQueueDb(createNodeSqliteAdapter());
    await db.initialize();
    await seedQueueItem(db, {
      id: ITEM_1,
      kind: 'close_signal',
      payloadJson: JSON.stringify({ id: 'bad-close-signal' }),
    });
    await seedQueueItem(db, { id: ITEM_2, kind: 'gps_point' });

    const bodies: SyncRequest[] = [];
    const reported: unknown[] = [];
    const api = {
      sync: vi.fn(async (_token: string, body: SyncRequest): Promise<SyncResponse> => {
        bodies.push(body);
        return {
          serverTime: '2026-12-25T12:00:00.000Z',
          clockOffsetMs: 0,
          tripState: null,
          sheetRevision: null,
          queueReport: { accepted: body.queue.items?.length ?? 0, rejected: [] },
          pendingDiscardInstructions: [DELIVERED_ELEMENT_INSTRUCTION],
          results: {
            events: [],
            points: body.points.map((point) => ({
              id: point.id,
              status: 'sincronizado',
              duplicate: false,
              pointId: '01950000-0000-7000-8000-000000000901',
            })),
            closeSignals: [],
            discardAcks: [],
          },
        };
      }),
      reportQueueStatus: vi.fn(async (_token: string, queue: SyncRequest['queue']) => {
        reported.push(queue);
        return {
          serverTime: '2026-12-25T12:00:00.000Z',
          tripState: null,
          sheetRevision: null,
          queueReport: { accepted: queue.items?.length ?? 0, rejected: [] },
        };
      }),
    } as unknown as MobileApiClient;

    const outcome = await syncDeliveryQueue({
      db,
      api,
      secureStore: memorySecureStore(),
      now: () => new Date('2026-12-25T12:00:00.000Z'),
      online: true,
    });
    expect(bodies).toHaveLength(1);
    const sentItems = bodies[0]!.queue.items ?? [];
    expect(sentItems).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: ITEM_1,
          kind: 'close_signal',
          status: 'error',
          errorCode: 'SYNC_ITEM_INVALID_PAYLOAD',
        }),
        expect.objectContaining({ id: ITEM_2, kind: 'gps_point', status: 'pendiente' }),
      ]),
    );
    expect(outcome.synced).toEqual([ITEM_2]);
    expect(outcome.discardResults).toEqual([
      { instructionId: INSTRUCTION_1, appliedCount: 1, remainingCount: 0 },
    ]);
    expect(await db.listQueueItems()).toEqual([]);
    const acks = await db.getPendingDiscardAcks();
    expect(acks).toEqual([
      expect.objectContaining({
        instructionId: INSTRUCTION_1,
        itemId: ITEM_1,
        itemKind: 'close_signal',
        appliedCount: 1,
        remainingCount: 0,
      }),
    ]);
    expect(reported).toEqual([
      expect.objectContaining({ total: 0, items: [] }),
    ]);

    // El siguiente sync envía el acuse por elemento con itemId/itemKind.
    const ackBodies: SyncRequest[] = [];
    const ackApi = {
      sync: vi.fn(async (_token: string, body: SyncRequest): Promise<SyncResponse> => {
        ackBodies.push(body);
        return {
          serverTime: '2026-12-25T12:00:30.000Z',
          clockOffsetMs: 0,
          tripState: null,
          sheetRevision: null,
          queueReport: { accepted: 0, rejected: [] },
          pendingDiscardInstructions: [],
          results: {
            events: [],
            points: [],
            closeSignals: [],
            discardAcks: body.discardAcks.map((ack) => ({
              instructionId: ack.instructionId,
              itemId: ack.itemId ?? null,
              itemKind: ack.itemKind ?? null,
              applied: true,
              duplicate: false,
              appliedCount: ack.appliedCount,
              remainingCount: ack.remainingCount,
            })),
          },
        };
      }),
      reportQueueStatus: vi.fn(async () => ({
        serverTime: '2026-12-25T12:00:30.000Z',
        tripState: null,
        sheetRevision: null,
        queueReport: { accepted: 0, rejected: [] },
      })),
    } as unknown as MobileApiClient;
    await syncDeliveryQueue({
      db,
      api: ackApi,
      secureStore: memorySecureStore(),
      now: () => new Date('2026-12-25T12:00:30.000Z'),
      online: true,
    });
    expect(ackBodies).toHaveLength(1);
    expect(ackBodies[0]!.discardAcks).toEqual([
      expect.objectContaining({
        instructionId: INSTRUCTION_1,
        itemId: ITEM_1,
        itemKind: 'close_signal',
      }),
    ]);
    expect(await db.getPendingDiscardAcks()).toEqual([]);

    // Un acuse malformado se conserva y no se envía ni se descarta nada.
    await db.setMeta(
      'pending_discard_acks',
      JSON.stringify([{ instructionId: 'malformado', appliedCount: 'x' }]),
    );
    const malformed = await syncDeliveryQueue({
      db,
      api: { sync: vi.fn() } as unknown as MobileApiClient,
      secureStore: memorySecureStore(),
      now: () => new Date('2026-12-25T12:01:00.000Z'),
      online: true,
    });
    expect(malformed.errorMessage).toContain('malformado');
    expect(await db.getPendingDiscardAckEntries()).toEqual([
      { instructionId: 'malformado', appliedCount: 'x' },
    ]);
    expect(await db.listDiscardAudit()).toHaveLength(1);
  });

  it('keeps retrying transient network/429 errors without offering discard and preserves rejected acks', async () => {
    const db = new LocalQueueDb(createNodeSqliteAdapter());
    await db.initialize();
    await seedQueueItem(db, { id: ITEM_3, kind: 'gps_point' });
    const rateLimited = vi.fn(async () => {
      throw new MobileApiError(429, {
        code: 'RATE_LIMITED',
        message: 'Demasiados intentos.',
      });
    });
    const transient = await syncDeliveryQueue({
      db,
      api: { sync: rateLimited } as unknown as MobileApiClient,
      secureStore: memorySecureStore(),
      now: () => new Date('2026-12-25T12:00:00.000Z'),
      online: true,
    });
    expect(transient.transientFailure).toBe(true);
    expect(await db.getQueueItem(ITEM_3)).toMatchObject({
      status: 'pendiente',
      attempts: 1,
    });
    expect(transient.errors).toEqual([]);

    // Acuse rechazado por el servidor: se conserva local sin borrar instrucción/auditoría.
    const db2 = new LocalQueueDb(createNodeSqliteAdapter());
    await db2.initialize();
    await seedQueueItem(db2, { id: ITEM_3, kind: 'gps_point' });
    await db2.applyDiscardInstructions(
      [{ id: INSTRUCTION_1, quantity: 1, requestedAt: '2026-12-25T11:50:00.000Z' }],
      new Date('2026-12-25T12:00:00.000Z'),
    );
    const rejectedApi = {
      sync: vi.fn(async (_token: string, body: SyncRequest): Promise<SyncResponse> => ({
        serverTime: '2026-12-25T12:00:00.000Z',
        clockOffsetMs: 0,
        tripState: null,
        sheetRevision: null,
        queueReport: { accepted: 0, rejected: [] },
        pendingDiscardInstructions: [],
        results: {
          events: [],
          points: [],
          closeSignals: [],
          discardAcks: body.discardAcks.map((ack) => ({
            instructionId: ack.instructionId,
            itemId: ack.itemId ?? null,
            itemKind: ack.itemKind ?? null,
            applied: false,
            duplicate: false,
            appliedCount: null,
            remainingCount: null,
            code: 'DISCARD_INSTRUCTION_NOT_FOUND',
            message: 'La instrucción no existe.',
          })),
        },
      })),
      reportQueueStatus: vi.fn(async () => ({
        serverTime: '2026-12-25T12:00:00.000Z',
        tripState: null,
        sheetRevision: null,
        queueReport: { accepted: 0, rejected: [] },
      })),
    } as unknown as MobileApiClient;
    const rejected = await syncDeliveryQueue({
      db: db2,
      api: rejectedApi,
      secureStore: memorySecureStore(),
      now: () => new Date('2026-12-25T12:01:00.000Z'),
      online: true,
    });
    expect(rejected.errorMessage).toContain('La instrucción no existe.');
    expect(await db2.getPendingDiscardAcks()).toHaveLength(1);
  });

  it('renders permanent/transient states, explicit discard audit and replacement without a discard button', () => {
    const counts: QueueCounts = {
      total: 3,
      pending: 1,
      error: 2,
      byType: { deliveries: 0, points: 2, closeSignals: 1 },
      oldestAt: '2026-12-25T11:30:00.000Z',
    };
    const storage: StorageUsage = {
      usedBytes: 1000,
      budgetBytes: 20_971_520,
      percentage: 1,
      warning: false,
      blocked: false,
    };
    const queue = render(
      <QueueScreen
        online
        counts={counts}
        storage={storage}
        items={[
          {
            id: ITEM_1,
            kind: 'close_signal',
            tripId: TRIP_ID,
            unitId: UNIT_ID,
            payloadJson: '{}',
            status: 'error',
            errorCode: 'CLOSE_SIGNAL_TIME_IN_FUTURE',
            errorMessage: 'La señal está en el futuro.',
            attempts: 1,
            capturedAt: '2026-12-25T11:30:00.000Z',
            lastAttemptAt: '2026-12-25T11:31:00.000Z',
          },
          {
            id: ITEM_2,
            kind: 'gps_point',
            tripId: TRIP_ID,
            unitId: UNIT_ID,
            payloadJson: '{}',
            status: 'pendiente',
            errorCode: null,
            errorMessage: null,
            attempts: 0,
            capturedAt: '2026-12-25T11:31:00.000Z',
            lastAttemptAt: null,
          },
          {
            id: ITEM_3,
            kind: 'gps_point',
            tripId: TRIP_ID,
            unitId: UNIT_ID,
            payloadJson: '{}',
            status: 'error',
            errorCode: 'RATE_LIMITED',
            errorMessage: 'Demasiados intentos.',
            attempts: 1,
            capturedAt: '2026-12-25T11:32:00.000Z',
            lastAttemptAt: '2026-12-25T11:33:00.000Z',
          },
        ]}
        discardAudit={[
          {
            instructionId: INSTRUCTION_1,
            scope: 'elemento',
            itemId: OLD_SIGNAL,
            itemKind: 'close_signal',
            reason: 'Reloj adelantado',
            requestedById: SUPERVISOR_ID,
            requestedByName: 'Supervisora Campo',
            requestedAt: '2026-12-25T11:50:00.000Z',
            appliedAt: '2026-12-25T12:00:00.000Z',
            appliedCount: 1,
            remainingCount: 0,
            replacementItemId: NEW_SIGNAL,
            replacementKind: 'close_signal',
            replacementAt: '2026-12-25T12:05:00.000Z',
          },
        ]}
        onBack={() => {}}
      />,
    );
    const text = allText(queue);
    expect(text).toContain('error permanente');
    expect(text).toContain('error transitorio');
    expect(text).toContain('Motivo: RATE_LIMITED');
    expect(text.match(/Error permanente:/g)).toHaveLength(1);
    expect(text).toContain('fallo transitorio; se reintenta automáticamente');
    expect(text).toContain('Error permanente: se conserva en cola hasta la instrucción explícita');
    expect(text).toContain('Descartes explícitos del supervisor');
    expect(text).toContain('Reloj adelantado');
    expect(text).toContain('Reemplazo auditado con UUIDv7 nuevo');
    expect(text).toContain(NEW_SIGNAL);
    const labels = pressables(queue).map((node) => textOf(node.props.children));
    expect(labels.some((label) => /descartar|borrar/i.test(label))).toBe(false);

    const signal = render(
      <CloseSignalPanel
        tripStatus="en_curso"
        canSignalClose
        pending={{
          id: OLD_SIGNAL,
          capturedAt: '2030-01-01T00:00:00.000Z',
          status: 'error',
          errorCode: 'CLOSE_SIGNAL_TIME_IN_FUTURE',
          errorMessage: 'La señal está en el futuro.',
        }}
        result={null}
        onSignal={async () => ({ saved: true })}
        onRetry={() => {}}
      />,
    );
    const signalText = allText(signal);
    expect(signalText).toContain('error permanente');
    expect(signalText).toContain('la app no ofrece descarte');
    expect(signalText).toContain('CLOSE_SIGNAL_TIME_IN_FUTURE');
  });
});
