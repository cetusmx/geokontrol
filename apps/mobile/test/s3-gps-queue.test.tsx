import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import {
  PHONE_GPS_INTERVAL_MOVING_SECONDS,
  PHONE_GPS_INTERVAL_STOPPED_SECONDS,
  QUEUE_STORAGE_BUDGET_BYTES,
  type PhonePointInput,
  type SyncRequest,
  type SyncResponse,
} from '@geokontrol/core';
import { MobileApiClient, MobileApiError, MobileNetworkError } from '../src/api/client.js';
import { ConnectivityBar } from '../src/components/ConnectivityBar.js';
import { DeliveryCaptureSheet } from '../src/components/DeliveryCaptureSheet.js';
import { GpsStatusBlock } from '../src/components/GpsStatus.js';
import { QueueScreen } from '../src/components/QueueScreen.js';
import { RouteSheetScreen } from '../src/components/RouteSheetScreen.js';
import { refreshMobileSession } from '../src/logic/session.js';
import {
  GpsCaptureController,
  buildPhonePointInput,
  gpsIntervalSecondsForSpeed,
  normalizeGpsHeading,
  saveGpsPointLocally,
  speedMpsToKmh,
  type GpsProvider,
  type GpsTripContext,
  type RawGpsFix,
} from '../src/logic/gps.js';
import {
  nextSyncBackoffDelayMs,
  retryDeliveryQueueItem,
  syncDeliveryQueue,
} from '../src/logic/sync.js';
import { LocalQueueDb, type QueueCounts, type StorageUsage } from '../src/storage/localDb.js';
import type { MobileSecureStore } from '../src/storage/secureStore.js';
import { createNodeSqliteAdapter, makeRouteSheet, makeRouteSheetResponse, textOf } from './fixtures.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const TRIP_ID = '01950000-0000-7000-8000-000000000042';
const UNIT_ID = '01950000-0000-7000-8000-000000000101';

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

function pressableByText(renderer: ReactTestRenderer, label: string): ReactTestInstance {
  const match = pressables(renderer).find((node) =>
    textOf(node.props.children).includes(label),
  );
  if (!match) throw new Error(`No se encontró el botón ${label}`);
  return match;
}

function memorySecureStore(token = 'gkm_test_token'): MobileSecureStore {
  return {
    async getCredential() {
      return token;
    },
    async setCredential() {},
    async deleteCredential() {},
    async getOrCreateClientId() {
      return '01950000-0000-7000-8000-000000000099';
    },
    async getClientId() {
      return '01950000-0000-7000-8000-000000000099';
    },
    async setClientId() {},
  } as MobileSecureStore;
}

function uuid7(seq: number): string {
  return `01950000-0000-7000-8000-${String(seq).padStart(12, '0')}`;
}

function pointPayload(seq: number, overrides: Partial<PhonePointInput> = {}): PhonePointInput {
  return {
    id: uuid7(seq),
    tripId: TRIP_ID,
    capturedAt: `2026-12-25T11:${String(seq % 60).padStart(2, '0')}:00.000Z`,
    lat: 21.1219,
    lng: -101.6824,
    accuracyM: 18,
    speedKmh: 32.5,
    headingDeg: 90,
    hasFix: true,
    ...overrides,
  };
}

class FakeGpsProvider implements GpsProvider {
  permission: 'granted' | 'denied' = 'granted';
  started = false;
  startCalls = 0;
  stopCalls = 0;
  intervalSeconds = 0;
  currentFix: RawGpsFix | null = null;
  listener: ((fix: RawGpsFix) => void) | null = null;

  async getPermissionStatus() {
    return this.permission;
  }

  async startForeground(onFix: (fix: RawGpsFix) => void, intervalSeconds: number) {
    this.started = true;
    this.startCalls += 1;
    this.intervalSeconds = intervalSeconds;
    this.listener = onFix;
  }

  async stopForeground() {
    this.started = false;
    this.stopCalls += 1;
    this.listener = null;
  }

  async getCurrentFix() {
    return this.currentFix;
  }
}

function fix(overrides: Partial<RawGpsFix> = {}): RawGpsFix {
  return {
    latitude: 21.1219,
    longitude: -101.6824,
    accuracyM: 18,
    speedMps: 2,
    headingDeg: 90,
    hasFix: true,
    ...overrides,
  };
}

describe('E03-S3 mobile GPS de respaldo y cola local', () => {
  it('converts speed/heading and chooses 60 s or 300 s cadence from last known speed', () => {
    expect(speedMpsToKmh(2)).toBe(7.2);
    expect(speedMpsToKmh(0)).toBe(0);
    expect(speedMpsToKmh(null)).toBeNull();
    expect(speedMpsToKmh(-1)).toBeNull();
    expect(gpsIntervalSecondsForSpeed(5)).toBe(PHONE_GPS_INTERVAL_MOVING_SECONDS);
    expect(gpsIntervalSecondsForSpeed(4.99)).toBe(PHONE_GPS_INTERVAL_STOPPED_SECONDS);
    expect(gpsIntervalSecondsForSpeed(null)).toBe(PHONE_GPS_INTERVAL_STOPPED_SECONDS);
    expect(normalizeGpsHeading(-10)).toBe(350);
    expect(normalizeGpsHeading(360)).toBe(0);
    expect(normalizeGpsHeading(null)).toBeNull();

    const input = buildPhonePointInput({
      id: uuid7(1),
      tripId: TRIP_ID,
      capturedAt: new Date('2026-12-25T11:00:00.000Z'),
      fix: fix({ accuracyM: 18.4, speedMps: 2.123, headingDeg: 90.4 }),
    });
    expect(input).toMatchObject({
      id: uuid7(1),
      tripId: TRIP_ID,
      capturedAt: '2026-12-25T11:00:00.000Z',
      lat: 21.1219,
      lng: -101.6824,
      accuracyM: 18,
      speedKmh: 7.64,
      headingDeg: 90,
      hasFix: true,
    });
  });

  it('captures only while en_curso, always as backup, with 60/300 cadence and no precision discard', async () => {
    const db = new LocalQueueDb(createNodeSqliteAdapter());
    await db.initialize();
    const provider = new FakeGpsProvider();
    let now = new Date('2026-12-25T10:00:00.000Z');
    const trip: GpsTripContext = {
      tripId: TRIP_ID,
      unitId: UNIT_ID,
      tripStatus: 'en_curso',
      credentialValid: true,
    };
    const snapshots: string[] = [];
    const controller = new GpsCaptureController({
      db,
      provider,
      now: () => now,
      getTripContext: () => trip,
      onSnapshot: (snapshot) => snapshots.push(snapshot.state),
    });

    await controller.syncState();
    expect(provider.started).toBe(true);
    expect(provider.startCalls).toBe(1);
    expect(provider.intervalSeconds).toBe(60);
    expect(provider.listener).toBeTruthy();
    expect(controller.snapshot().state).toBe('activo');

    // Primer punto inmediato (movimiento 7.2 km/h), aunque haya localizador:
    // la app no consulta localizadores ni descarta el punto.
    expect(await controller.ingestFix(fix())).toBe(true);
    expect((await db.getQueueCounts()).byType.points).toBe(1);
    now = new Date('2026-12-25T10:00:59.000Z');
    expect(await controller.ingestFix(fix())).toBe(false);
    now = new Date('2026-12-25T10:01:00.000Z');
    expect(await controller.ingestFix(fix())).toBe(true);
    expect((await db.getQueueCounts()).byType.points).toBe(2);

    // Velocidad < 5 km/h: espera 300 s desde el último punto.
    now = new Date('2026-12-25T10:01:30.000Z');
    expect(await controller.ingestFix(fix({ speedMps: 1 }))).toBe(false);
    now = new Date('2026-12-25T10:02:00.000Z');
    expect(await controller.ingestFix(fix({ speedMps: 1 }))).toBe(false);
    now = new Date('2026-12-25T10:05:59.000Z');
    expect(await controller.ingestFix(fix({ speedMps: 1 }))).toBe(false);
    now = new Date('2026-12-25T10:06:00.000Z');
    expect(await controller.ingestFix(fix({ speedMps: 1 }))).toBe(true);
    now = new Date('2026-12-25T10:10:59.000Z');
    expect(await controller.ingestFix(fix({ speedMps: null }))).toBe(false);
    now = new Date('2026-12-25T10:11:00.000Z');
    expect(await controller.ingestFix(fix({ speedMps: null }))).toBe(true);

    // Precisión > 100 m y sin fix se encolan igual; el servidor los marcará no válidos.
    now = new Date('2026-12-25T10:16:00.000Z');
    expect(
      await controller.ingestFix(
        fix({ accuracyM: 140, hasFix: false, speedMps: null, headingDeg: null }),
      ),
    ).toBe(true);
    const items = await db.listQueueItems();
    expect(items).toHaveLength(5);
    const last = JSON.parse(items[items.length - 1]!.payloadJson) as PhonePointInput;
    expect(last).toMatchObject({
      tripId: TRIP_ID,
      accuracyM: 140,
      hasFix: false,
      speedKmh: null,
      headingDeg: null,
    });
    expect(last.id).toMatch(/-7[0-9a-f-]{1,}/);
    expect(controller.snapshot().lastAccuracyM).toBe(140);
    expect(controller.snapshot().lastHasFix).toBe(false);

    // El viaje deja de estar en curso o se revoca: se detiene el servicio.
    trip.tripStatus = 'cerrado';
    await controller.syncState();
    expect(provider.started).toBe(false);
    expect(controller.snapshot().state).toBe('en_pausa');
    expect(await controller.ingestFix(fix())).toBe(false);

    trip.tripStatus = 'en_curso';
    trip.credentialValid = false;
    await controller.syncState();
    expect(provider.started).toBe(false);
    expect(controller.snapshot().state).toBe('en_pausa');
    expect(snapshots).toContain('activo');
  });

  it('shows permission notice without blocking deliveries and starts when permission is granted', async () => {
    const db = new LocalQueueDb(createNodeSqliteAdapter());
    await db.initialize();
    const provider = new FakeGpsProvider();
    provider.permission = 'denied';
    const trip: GpsTripContext = {
      tripId: TRIP_ID,
      unitId: UNIT_ID,
      tripStatus: 'en_curso',
      credentialValid: true,
    };
    const controller = new GpsCaptureController({
      db,
      provider,
      now: () => new Date('2026-12-25T10:00:00.000Z'),
      getTripContext: () => trip,
    });
    await controller.syncState();
    expect(controller.snapshot().state).toBe('sin_permiso');
    expect(provider.started).toBe(false);
    expect(await controller.ingestFix(fix())).toBe(false);
    expect((await db.getQueueCounts()).total).toBe(0);

    provider.permission = 'granted';
    provider.currentFix = fix();
    await controller.retryPermission();
    expect(controller.snapshot().state).toBe('activo');
    expect(provider.started).toBe(true);
    expect((await db.getQueueCounts()).byType.points).toBe(1);

    trip.tripStatus = 'asignado';
    await controller.syncState();
    expect(controller.snapshot().state).toBe('en_pausa');
  });

  it('surfaces blocked GPS saves from the controller without losing queued points', async () => {
    const adapter = createNodeSqliteAdapter();
    const db = new LocalQueueDb(adapter);
    await db.initialize();
    const provider = new FakeGpsProvider();
    const trip: GpsTripContext = {
      tripId: TRIP_ID,
      unitId: UNIT_ID,
      tripStatus: 'en_curso',
      credentialValid: true,
    };
    const blocked: string[] = [];
    const controller = new GpsCaptureController({
      db,
      provider,
      now: () => new Date('2026-12-25T10:00:00.000Z'),
      getTripContext: () => trip,
      onSaveBlocked: (reason) => blocked.push(reason),
    });
    await controller.syncState();
    await db.setMeta(
      'storage_overhead_queue',
      String(Math.floor(QUEUE_STORAGE_BUDGET_BYTES * 0.95)),
    );
    expect(await controller.ingestFix(fix())).toBe(false);
    expect(blocked).toEqual(['storage_blocked']);
    expect(controller.snapshot().storageBlocked).toBe(true);
    expect((await db.getQueueCounts()).total).toBe(0);

    await db.setMeta('storage_overhead_queue', '0');
    adapter.setFailOnQueueInsert(true);
    expect(await controller.ingestFix(fix())).toBe(false);
    expect(blocked).toEqual(['storage_blocked', 'sqlite_full']);
    expect((await db.getQueueCounts()).total).toBe(0);

    adapter.setFailOnQueueInsert(false);
    expect(await controller.ingestFix(fix())).toBe(true);
    expect(controller.snapshot().storageBlocked).toBe(false);
    expect((await db.getQueueCounts()).total).toBe(1);
  });

  it('blocks new GPS saves at 95 % or SQLITE_FULL without discarding existing items', async () => {
    const adapter = createNodeSqliteAdapter();
    const db = new LocalQueueDb(adapter);
    await db.initialize();
    const first = await saveGpsPointLocally(db, {
      tripId: TRIP_ID,
      unitId: UNIT_ID,
      payload: pointPayload(1),
    });
    expect(first.saved).toBe(true);
    await db.setMeta(
      'storage_overhead_queue',
      String(Math.floor(QUEUE_STORAGE_BUDGET_BYTES * 0.95)),
    );
    const blocked = await saveGpsPointLocally(db, {
      tripId: TRIP_ID,
      unitId: UNIT_ID,
      payload: pointPayload(2),
    });
    expect(blocked).toMatchObject({ saved: false, reason: 'storage_blocked' });
    expect((await db.getQueueCounts()).total).toBe(1);

    await db.setMeta('storage_overhead_queue', '0');
    adapter.setFailOnQueueInsert(true);
    const full = await saveGpsPointLocally(db, {
      tripId: TRIP_ID,
      unitId: UNIT_ID,
      payload: pointPayload(3),
    });
    expect(full).toMatchObject({ saved: false, reason: 'sqlite_full' });
    expect((await db.getQueueCounts()).total).toBe(1);
  });
});

function syncResponseFor(body: SyncRequest, serverTime = '2026-12-25T12:00:00.000Z'): SyncResponse {
  return {
    serverTime,
    clockOffsetMs: 0,
    tripState: null,
    sheetRevision: null,
    results: {
      events: body.events.map((event) => ({
        id: event.id,
        status: 'sincronizado',
        duplicate: false,
      })),
      points: body.points.map((point) => ({
        id: point.id,
        status: 'sincronizado',
        duplicate: false,
        pointId: uuid7(900000 + Number(point.id.slice(-6))),
      })),
      closeSignals: [],
      discardAcks: body.discardAcks.map((ack) => ({
        instructionId: ack.instructionId,
        applied: true,
        duplicate: false,
        appliedCount: ack.appliedCount,
        remainingCount: ack.remainingCount,
      })),
    },
  };
}

async function seedBatchQueue(db: LocalQueueDb, events: number, points: number): Promise<void> {
  await db.saveRouteSheetCache({
    tripId: TRIP_ID,
    unitId: UNIT_ID,
    revision: 'rev-1',
    routeSheet: makeRouteSheet(),
    downloadedAt: '2026-12-25T10:00:00.000Z',
  });
  for (let index = 1; index <= events; index += 1) {
    const signatureId = uuid7(1000 + index);
    await db.saveLocalSignature({
      id: signatureId,
      payloadJson: JSON.stringify({
        viewBoxWidth: 1000,
        viewBoxHeight: 400,
        strokes: [
          [
            [10, 20],
            [30, 40],
          ],
        ],
      }),
      createdAt: `2026-12-25T11:${String(index % 60).padStart(2, '0')}:00.000Z`,
    });
    const payload = {
      id: uuid7(2000 + index),
      tripId: TRIP_ID,
      orderId: uuid7(3000 + index),
      signatureId,
      occurredAt: `2026-12-25T11:${String(index % 60).padStart(2, '0')}:00.000Z`,
      recipientName: 'Ana Torres',
      recipientRole: null,
      recipientNote: null,
      missingItemsNote: null,
    };
    const saved = await db.saveQueueItem({
      id: payload.id,
      kind: 'delivery_event',
      tripId: TRIP_ID,
      unitId: UNIT_ID,
      payloadJson: JSON.stringify(payload),
      capturedAt: payload.occurredAt,
    });
    expect(saved.saved).toBe(true);
  }
  for (let index = 1; index <= points; index += 1) {
    const payload = pointPayload(4000 + index);
    const saved = await db.saveQueueItem({
      id: payload.id,
      kind: 'gps_point',
      tripId: TRIP_ID,
      unitId: UNIT_ID,
      payloadJson: JSON.stringify(payload),
      capturedAt: payload.capturedAt,
    });
    expect(saved.saved).toBe(true);
  }
}

describe('E03-S3 mobile sync iterativo, reintentos, acuses y backoff', () => {
  it('splits batches iteratively by 25 events/10 signatures/300 points and reports queue-status', async () => {
    const db = new LocalQueueDb(createNodeSqliteAdapter());
    await db.initialize();
    await seedBatchQueue(db, 27, 305);
    const calls: SyncRequest[] = [];
    const reported: QueueCounts[] = [];
    const api = {
      sync: vi.fn(async (_token: string, body: SyncRequest) => {
        calls.push(body);
        return syncResponseFor(body);
      }),
      reportQueueStatus: vi.fn(async (_token: string, queue: SyncRequest['queue']) => {
        reported.push(queue as QueueCounts);
        return { serverTime: '2026-12-25T12:00:00.000Z', tripState: null, sheetRevision: null };
      }),
    } as unknown as MobileApiClient;
    const outcome = await syncDeliveryQueue({
      db,
      api,
      secureStore: memorySecureStore(),
      now: () => new Date('2026-12-25T11:45:00.000Z'),
      online: true,
    });
    expect(calls).toHaveLength(3);
    expect(calls.map((call) => call.events.length)).toEqual([10, 10, 7]);
    expect(calls.map((call) => call.points.length)).toEqual([300, 5, 0]);
    expect(calls.every((call) => call.signatures.length <= 10)).toBe(true);
    expect(calls.every((call) => call.closeSignals.length === 0)).toBe(true);
    expect(calls.every((call) => JSON.stringify(call).length <= 2_097_152)).toBe(true);
    const eventIds = calls.flatMap((call) => call.events.map((event) => event.id));
    expect(new Set(eventIds).size).toBe(27);
    const pointIds = calls.flatMap((call) => call.points.map((point) => point.id));
    expect(new Set(pointIds).size).toBe(305);
    expect(outcome.attempted).toBe(332);
    expect(outcome.synced).toHaveLength(332);
    expect(outcome.acks).toHaveLength(332);
    expect(outcome.pending).toBe(0);
    expect(await db.listQueueItems()).toEqual([]);
    expect(await db.listLocalSignatures()).toEqual([]);
    expect(reported).toHaveLength(1);
    expect(reported[0]!.total).toBe(0);
  });

  it('keeps pending items on 5xx/network transient failures and marks permanent errors with reason', async () => {
    const db = new LocalQueueDb(createNodeSqliteAdapter());
    await db.initialize();
    const payload = pointPayload(1);
    await db.saveQueueItem({
      id: payload.id,
      kind: 'gps_point',
      tripId: TRIP_ID,
      unitId: UNIT_ID,
      payloadJson: JSON.stringify(payload),
      capturedAt: payload.capturedAt,
    });
    const sync = vi
      .fn()
      .mockRejectedValueOnce(
        new MobileApiError(503, { code: 'INTERNAL_ERROR', message: 'Sin servicio.' }),
      )
      .mockRejectedValueOnce(new MobileNetworkError())
      .mockImplementation(async (_token: string, body: SyncRequest) => syncResponseFor(body));
    const reportQueueStatus = vi.fn(async () => ({
      serverTime: '2026-12-25T12:00:00.000Z',
      tripState: null,
      sheetRevision: null,
    }));
    const api = { sync, reportQueueStatus } as unknown as MobileApiClient;
    const first = await syncDeliveryQueue({
      db,
      api,
      secureStore: memorySecureStore(),
      now: () => new Date('2026-12-25T11:45:00.000Z'),
      online: true,
    });
    expect(first).toMatchObject({ pending: 1, transientFailure: true, attempted: 1 });
    expect(await db.getQueueItem(payload.id)).toMatchObject({
      status: 'pendiente',
      attempts: 1,
    });
    const second = await syncDeliveryQueue({
      db,
      api,
      secureStore: memorySecureStore(),
      now: () => new Date('2026-12-25T11:45:30.000Z'),
      online: true,
    });
    expect(second).toMatchObject({ offline: true, transientFailure: true, pending: 1 });
    expect(await db.getQueueItem(payload.id)).toMatchObject({
      status: 'pendiente',
      attempts: 2,
    });
    const third = await syncDeliveryQueue({
      db,
      api,
      secureStore: memorySecureStore(),
      now: () => new Date('2026-12-25T11:46:00.000Z'),
      online: true,
    });
    expect(third).toMatchObject({ pending: 0, transientFailure: false });
    expect(reportQueueStatus).toHaveBeenCalledTimes(1);

    // Error permanente devuelto en el resultado del servidor: se conserva con motivo.
    const secondPayload = pointPayload(2);
    await db.saveQueueItem({
      id: secondPayload.id,
      kind: 'gps_point',
      tripId: TRIP_ID,
      unitId: UNIT_ID,
      payloadJson: JSON.stringify(secondPayload),
      capturedAt: secondPayload.capturedAt,
    });
    const errorApi = {
      sync: vi.fn(async (_token: string, body: SyncRequest): Promise<SyncResponse> => ({
        serverTime: '2026-12-25T12:00:00.000Z',
        clockOffsetMs: 0,
        tripState: null,
        sheetRevision: null,
        results: {
          events: [],
          points: body.points.map((point) => ({
            id: point.id,
            status: 'error',
            duplicate: false,
            pointId: null,
            code: 'TELEMETRY_QUARANTINED',
            message: 'Punto en cuarentena de E05: fuera_de_ventana.',
          })),
          closeSignals: [],
          discardAcks: [],
        },
      })),
      reportQueueStatus: vi.fn(async () => ({
        serverTime: '2026-12-25T12:00:00.000Z',
        tripState: null,
        sheetRevision: null,
      })),
    } as unknown as MobileApiClient;
    const errored = await syncDeliveryQueue({
      db,
      api: errorApi,
      secureStore: memorySecureStore(),
      now: () => new Date('2026-12-25T11:47:00.000Z'),
      online: true,
    });
    expect(errored.errors).toEqual([
      expect.objectContaining({ id: secondPayload.id, code: 'TELEMETRY_QUARANTINED' }),
    ]);
    expect(await db.getQueueItem(secondPayload.id)).toMatchObject({
      status: 'error',
      errorCode: 'TELEMETRY_QUARANTINED',
    });
    // Un error permanente no se reintenta automáticamente.
    const autoAgain = await syncDeliveryQueue({
      db,
      api: errorApi,
      secureStore: memorySecureStore(),
      now: () => new Date('2026-12-25T11:48:00.000Z'),
      online: true,
    });
    expect(autoAgain.attempted).toBe(0);

    const retryApi = {
      sync: vi.fn(async (_token: string, body: SyncRequest) => syncResponseFor(body)),
      reportQueueStatus: vi.fn(async () => ({
        serverTime: '2026-12-25T12:00:00.000Z',
        tripState: null,
        sheetRevision: null,
      })),
    } as unknown as MobileApiClient;
    const manual = await retryDeliveryQueueItem(
      {
        db,
        api: retryApi,
        secureStore: memorySecureStore(),
        now: () => new Date('2026-12-25T11:49:00.000Z'),
        online: true,
      },
      secondPayload.id,
    );
    expect(manual.pending).toBe(0);
  });

  it('uses bounded backoff 15/30/60 s and then 5 min, reset on manual retry', () => {
    expect(nextSyncBackoffDelayMs(1)).toBe(15_000);
    expect(nextSyncBackoffDelayMs(2)).toBe(30_000);
    expect(nextSyncBackoffDelayMs(3)).toBe(60_000);
    expect(nextSyncBackoffDelayMs(4)).toBe(300_000);
    expect(nextSyncBackoffDelayMs(10)).toBe(300_000);
    expect(nextSyncBackoffDelayMs(0)).toBe(15_000);
  });

  it('sends discardAcks and reports queue-status after applying discards and cleaning synced rows', async () => {
    const db = new LocalQueueDb(createNodeSqliteAdapter());
    await db.initialize();
    for (const [seq, kindStatus] of [
      [1, 'pendiente'],
      [2, 'pendiente'],
      [3, 'error'],
    ] as const) {
      const payload = pointPayload(seq);
      await db.saveQueueItem({
        id: payload.id,
        kind: 'gps_point',
        tripId: TRIP_ID,
        unitId: UNIT_ID,
        payloadJson: JSON.stringify(payload),
        capturedAt: payload.capturedAt,
        status: kindStatus,
        errorCode: kindStatus === 'error' ? 'TELEMETRY_QUARANTINED' : null,
        errorMessage: kindStatus === 'error' ? 'Cuarentena.' : null,
      });
    }
    const instructionId = uuid7(7000);
    const applied = await db.applyDiscardInstructions(
      [{ id: instructionId, quantity: 2, requestedAt: '2026-12-25T11:50:00.000Z' }],
      new Date('2026-12-25T12:00:00.000Z'),
    );
    expect(applied).toEqual([
      { instructionId, appliedCount: 2, remainingCount: 1 },
    ]);
    expect((await db.getQueueCounts()).total).toBe(1);
    const pendingAcks = await db.getPendingDiscardAcks();
    expect(pendingAcks).toEqual([
      {
        instructionId,
        appliedCount: 2,
        remainingCount: 1,
        appliedAt: '2026-12-25T12:00:00.000Z',
      },
    ]);

    const bodies: SyncRequest[] = [];
    const reported: Array<{ total: number; error: number }> = [];
    const api = {
      sync: vi.fn(async (_token: string, body: SyncRequest) => {
        bodies.push(body);
        return syncResponseFor(body);
      }),
      reportQueueStatus: vi.fn(async (_token: string, queue: { total: number; error: number }) => {
        reported.push(queue);
        return { serverTime: '2026-12-25T12:00:00.000Z', tripState: null, sheetRevision: null };
      }),
    } as unknown as MobileApiClient;
    const outcome = await syncDeliveryQueue({
      db,
      api,
      secureStore: memorySecureStore(),
      now: () => new Date('2026-12-25T12:01:00.000Z'),
      online: true,
    });
    expect(bodies).toHaveLength(1);
    expect(bodies[0]!.events).toEqual([]);
    expect(bodies[0]!.points).toEqual([]);
    expect(bodies[0]!.discardAcks).toEqual([
      {
        instructionId,
        itemId: null,
        itemKind: null,
        appliedCount: 2,
        remainingCount: 1,
        appliedAt: '2026-12-25T12:00:00.000Z',
      },
    ]);
    expect(outcome.discardAckResults).toEqual([
      {
        instructionId,
        applied: true,
        duplicate: false,
        appliedCount: 2,
        remainingCount: 1,
      },
    ]);
    expect(await db.getPendingDiscardAcks()).toEqual([]);
    expect(reported).toHaveLength(1);
    expect(reported[0]).toMatchObject({ total: 1, error: 1 });
  });

  it('stops instead of looping when a batch 4xx contains a pending discard ack and keeps the ack', async () => {
    const db = new LocalQueueDb(createNodeSqliteAdapter());
    await db.initialize();
    const payload = pointPayload(20);
    await db.saveQueueItem({
      id: payload.id,
      kind: 'gps_point',
      tripId: TRIP_ID,
      unitId: UNIT_ID,
      payloadJson: JSON.stringify(payload),
      capturedAt: payload.capturedAt,
    });
    const instructionId = uuid7(7100);
    await db.applyDiscardInstructions(
      [{ id: instructionId, quantity: 1, requestedAt: '2026-12-25T11:50:00.000Z' }],
      new Date('2026-12-25T12:00:00.000Z'),
    );
    const sync = vi.fn(async () => {
      throw new MobileApiError(400, {
        code: 'VALIDATION_ERROR',
        message: 'El reloj del dispositivo está fuera del rango permitido.',
      });
    });
    const api = { sync } as unknown as MobileApiClient;
    const outcome = await syncDeliveryQueue({
      db,
      api,
      secureStore: memorySecureStore(),
      now: () => new Date('2026-12-25T12:01:00.000Z'),
      online: true,
    });
    expect(sync).toHaveBeenCalledTimes(1);
    expect(outcome.errorMessage).toContain('reloj del dispositivo');
    expect(await db.getPendingDiscardAcks()).toHaveLength(1);
  });

  it('keeps a discard ack when the server answers a permanent ack error', async () => {
    const db = new LocalQueueDb(createNodeSqliteAdapter());
    await db.initialize();
    const payload = pointPayload(21);
    await db.saveQueueItem({
      id: payload.id,
      kind: 'gps_point',
      tripId: TRIP_ID,
      unitId: UNIT_ID,
      payloadJson: JSON.stringify(payload),
      capturedAt: payload.capturedAt,
    });
    const instructionId = uuid7(7101);
    await db.applyDiscardInstructions(
      [{ id: instructionId, quantity: 1, requestedAt: '2026-12-25T11:50:00.000Z' }],
      new Date('2026-12-25T12:00:00.000Z'),
    );
    const api = {
      sync: vi.fn(async (_token: string, body: SyncRequest): Promise<SyncResponse> => ({
        serverTime: '2026-12-25T12:00:00.000Z',
        clockOffsetMs: 0,
        tripState: null,
        sheetRevision: null,
        results: {
          events: [],
          points: [],
          closeSignals: [],
          discardAcks: body.discardAcks.map((ack) => ({
            instructionId: ack.instructionId,
            applied: false,
            duplicate: false,
            appliedCount: null,
            remainingCount: null,
            code: 'DISCARD_INSTRUCTION_NOT_FOUND',
            message: 'La instrucción no existe.',
          })),
        },
      })),
    } as unknown as MobileApiClient;
    const outcome = await syncDeliveryQueue({
      db,
      api,
      secureStore: memorySecureStore(),
      now: () => new Date('2026-12-25T12:01:00.000Z'),
      online: true,
    });
    expect(outcome.discardAckResults[0]).toMatchObject({
      code: 'DISCARD_INSTRUCTION_NOT_FOUND',
    });
    expect(outcome.errorMessage).toContain('La instrucción no existe.');
    expect(await db.getPendingDiscardAcks()).toHaveLength(1);
  });

  it('syncs eligible items before applying delivered discard instructions on refresh', async () => {
    const db = new LocalQueueDb(createNodeSqliteAdapter());
    await db.initialize();
    for (const seq of [1, 2, 3]) {
      await db.saveQueueItem({
        id: uuid7(7200 + seq),
        kind: 'gps_point',
        tripId: TRIP_ID,
        unitId: UNIT_ID,
        payloadJson: JSON.stringify(pointPayload(seq)),
        capturedAt: `2026-12-25T11:0${seq}:00.000Z`,
      });
    }
    let syncCalledBeforeDiscard = false;
    const api = {
      getRouteSheet: vi.fn(async () =>
        makeRouteSheetResponse({
          pendingDiscardInstructions: [
            { id: uuid7(7300), quantity: 2, requestedAt: '2026-12-25T11:50:00.000Z' },
          ],
        }),
      ),
      reportQueueStatus: vi.fn(async () => ({
        serverTime: '2026-12-25T12:00:00.000Z',
        tripState: null,
        sheetRevision: null,
      })),
    } as unknown as MobileApiClient;
    await refreshMobileSession(
      {
        api,
        secureStore: memorySecureStore(),
        db,
        now: () => new Date('2026-12-25T12:01:00.000Z'),
        attemptSyncEligible: async () => {
          syncCalledBeforeDiscard = true;
          // Simula que la sincronización normal confirmó el elemento más antiguo.
          await db.deleteQueueItem(uuid7(7201));
        },
      },
      { online: true },
    );
    expect(syncCalledBeforeDiscard).toBe(true);
    expect(await db.listQueueItems()).toEqual([]);
  });

  it('marks permanent 400 response as error while keeping the item retryable', async () => {
    const db = new LocalQueueDb(createNodeSqliteAdapter());
    await db.initialize();
    const payload = pointPayload(10);
    await db.saveQueueItem({
      id: payload.id,
      kind: 'gps_point',
      tripId: TRIP_ID,
      unitId: UNIT_ID,
      payloadJson: JSON.stringify(payload),
      capturedAt: payload.capturedAt,
    });
    const api = {
      sync: vi.fn(async () => {
        throw new MobileApiError(400, {
          code: 'VALIDATION_ERROR',
          message: 'Datos de entrada inválidos.',
        });
      }),
    } as unknown as MobileApiClient;
    const outcome = await syncDeliveryQueue({
      db,
      api,
      secureStore: memorySecureStore(),
      now: () => new Date('2026-12-25T11:45:00.000Z'),
      online: true,
    });
    expect(outcome.errors).toEqual([
      expect.objectContaining({ id: payload.id, code: 'VALIDATION_ERROR' }),
    ]);
    expect(await db.getQueueItem(payload.id)).toMatchObject({
      status: 'error',
      errorCode: 'VALIDATION_ERROR',
    });
  });
});

const COUNTS: QueueCounts = {
  total: 0,
  pending: 0,
  error: 0,
  byType: { deliveries: 0, points: 0, closeSignals: 0 },
  oldestAt: null,
};

const STORAGE: StorageUsage = {
  usedBytes: 1000,
  budgetBytes: 20_971_520,
  percentage: 1,
  warning: false,
  blocked: false,
};

describe('E03-S3 mobile UI: GPS, cola y borrador bloqueado', () => {
  it('shows GPS backup states, expandable detail, precision notice and permission settings action', () => {
    const active = render(
      <GpsStatusBlock
        state="activo"
        queuedPoints={4}
        lastAccuracyM={18}
        lastHasFix
      />,
    );
    expect(allText(active)).toContain('GPS activo · respaldo · 4 en cola');
    expect(allText(active)).not.toMatch(/ETA|OSRM|alerta de demora|ruta calculada/i);
    act(() => {
      pressableByText(active, 'GPS activo').props.onPress();
    });
    const expanded = allText(active);
    expect(expanded).toContain('Cadencia: 60 s en movimiento · 300 s detenido');
    expect(expanded).toContain('Última precisión: 18 m · fix válido');
    expect(expanded).toContain('Puntos en cola: 4');
    expect(expanded).toContain('nunca define presencia frente al localizador');

    const high = render(
      <GpsStatusBlock
        state="activo"
        queuedPoints={1}
        lastAccuracyM={140}
        lastHasFix={false}
        storageBlocked
      />,
    );
    act(() => {
      pressableByText(high, 'GPS activo').props.onPress();
    });
    expect(allText(high)).toContain('Precisión > 100 m: se guarda como no válida');
    expect(allText(high)).toContain('sin fix válido');
    expect(allText(high)).toContain('Sin espacio local para guardar el punto');

    const paused = render(
      <GpsStatusBlock state="en_pausa" queuedPoints={0} lastAccuracyM={null} lastHasFix={null} />,
    );
    expect(allText(paused)).toContain('GPS en pausa · solo con viaje en curso');

    const onOpenSettings = vi.fn();
    const denied = render(
      <GpsStatusBlock
        state="sin_permiso"
        queuedPoints={0}
        lastAccuracyM={null}
        lastHasFix={null}
        onOpenSettings={onOpenSettings}
      />,
    );
    expect(allText(denied)).toContain('GPS sin permiso');
    expect(allText(denied)).toContain('Permiso de ubicación requerido');
    expect(allText(denied)).toContain('La captura de entregas sigue funcionando.');
    act(() => {
      pressableByText(denied, 'Abrir ajustes').props.onPress();
    });
    expect(onOpenSettings).toHaveBeenCalled();
  });

  it('shows queue filters, GPS precision detail, ephemeral synced ack and never a discard action', () => {
    const gps = pointPayload(1, { accuracyM: 140, hasFix: true });
    const eventPayload = JSON.stringify({
      id: uuid7(50),
      tripId: TRIP_ID,
      orderId: uuid7(60),
      signatureId: uuid7(70),
      occurredAt: '2026-12-25T11:00:00.000Z',
      recipientName: 'Ana Torres',
    });
    const renderer = render(
      <QueueScreen
        online
        counts={{
          total: 2,
          pending: 2,
          error: 0,
          byType: { deliveries: 1, points: 1, closeSignals: 0 },
          oldestAt: '2026-12-25T11:00:00.000Z',
        }}
        storage={{ ...STORAGE, percentage: 80, warning: true }}
        items={[
          {
            id: eventPayload ? uuid7(50) : 'x',
            kind: 'delivery_event',
            tripId: TRIP_ID,
            unitId: UNIT_ID,
            payloadJson: eventPayload,
            status: 'pendiente',
            errorCode: null,
            errorMessage: null,
            attempts: 0,
            capturedAt: '2026-12-25T11:00:00.000Z',
            lastAttemptAt: null,
          },
          {
            id: gps.id,
            kind: 'gps_point',
            tripId: TRIP_ID,
            unitId: UNIT_ID,
            payloadJson: JSON.stringify(gps),
            status: 'pendiente',
            errorCode: null,
            errorMessage: null,
            attempts: 0,
            capturedAt: gps.capturedAt,
            lastAttemptAt: null,
          },
        ]}
        acks={[
          {
            id: uuid7(80),
            kind: 'delivery_event',
            syncedAt: '2026-12-25T12:00:00.000Z',
          },
        ]}
        orderFolios={{ [uuid7(60)]: 'ERP-10482' }}
        onBack={() => {}}
        onRetryAll={() => {}}
        onRetryItem={() => {}}
      />,
    );
    const text = allText(renderer);
    expect(text).toContain('Almacenamiento de la cola: 80 % usado');
    expect(text).toContain('Queda poco espacio en este teléfono');
    expect(text).toContain('Todo (2)');
    expect(text).toContain('Entregas (1)');
    expect(text).toContain('GPS (1)');
    expect(text).toContain('Entrega · ERP-10482');
    expect(text).toContain('Precisión 140 m · se marcará no válida (> 100 m)');
    expect(text).toContain('Se envía con fuente teléfono');
    expect(text).toContain('sincronizado');
    expect(text).toContain('Sincronizado 12:00');
    const labels = pressables(renderer).map((node) => textOf(node.props.children));
    expect(labels.some((label) => /descartar|borrar/i.test(label))).toBe(false);

    act(() => {
      pressableByText(renderer, 'GPS (1)').props.onPress();
    });
    expect(allText(renderer)).toContain('Punto GPS');
    expect(allText(renderer)).not.toContain('Entrega · ERP-10482');
  });

  it('keeps the delivery draft editable when local storage blocks saving', async () => {
    const routeSheet = makeRouteSheet();
    const stop = routeSheet.stops[0]!;
    const order = stop.orders[0]!;
    const onSave = vi.fn(async () => ({
      saved: false,
      errorMessage:
        'Sin espacio local para guardar. Conserva este borrador y sincroniza o libera espacio antes de guardar. No se descartó nada; la evidencia nunca se borra.',
    }));
    const renderer = render(
      <DeliveryCaptureSheet
        tripId={TRIP_ID}
        stop={stop}
        order={order}
        onSave={onSave}
        onCancel={() => {}}
        now={() => new Date('2026-12-25T16:08:00.000Z')}
      />,
    );
    act(() => {
      renderer.root
        .find((node) => node.type === 'TextInput' && node.props.testID === 'recipient-name-input')
        .props.onChangeText('Ana Torres');
    });
    const pad = () =>
      renderer.root.find((node) => node.type === 'View' && node.props.testID === 'signature-pad');
    act(() => {
      pad().props.onResponderGrant({ nativeEvent: { locationX: 10, locationY: 20 } });
    });
    act(() => {
      pad().props.onResponderMove({ nativeEvent: { locationX: 30, locationY: 40 } });
    });
    act(() => {
      pad().props.onResponderRelease({ nativeEvent: { locationX: 30, locationY: 40 } });
    });
    await act(async () => {
      await pressableByText(renderer, 'Guardar entrega').props.onPress();
    });
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(allText(renderer)).toContain('Sin espacio local para guardar.');
    expect(allText(renderer)).toContain('Firma capturada');
    expect(
      renderer.root.find(
        (node) => node.type === 'TextInput' && node.props.testID === 'recipient-name-input',
      ).props.value,
    ).toBe('Ana Torres');
  });

  it('renders syncing state and new route-sheet storage/GPS props', () => {
    const bar = render(
      <ConnectivityBar
        online
        counts={COUNTS}
        syncing
        syncingCount={3}
      />,
    );
    expect(allText(bar)).toContain('Sincronizando 3 elementos…');
    expect(allText(bar)).not.toContain('Conectado · cola al día');

    const onOpenGpsSettings = vi.fn();
    const sheet = render(
      <RouteSheetScreen
        routeSheet={makeRouteSheet()}
        sheetRevision="rev-1"
        online
        counts={COUNTS}
        storage={STORAGE}
        updateRequired={null}
        storageErrorMessage="Sin espacio local para guardar el punto GPS."
        gpsState="sin_permiso"
        gpsStorageBlocked
        onOpenGpsSettings={onOpenGpsSettings}
        onOpenQueue={() => {}}
      />,
    );
    const text = allText(sheet);
    expect(text).toContain('Sin espacio local para guardar el punto GPS.');
    expect(text).toContain('GPS sin permiso');
    expect(text).toContain('Permiso de ubicación requerido');
    act(() => {
      pressableByText(sheet, 'Abrir ajustes').props.onPress();
    });
    expect(onOpenGpsSettings).toHaveBeenCalled();
  });

  it('does not depend on OSRM or telemetry ETA/alert clients in the mobile app', () => {
    const pkg = JSON.parse(
      readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
    ) as { dependencies: Record<string, string> };
    expect(Object.keys(pkg.dependencies).some((name) => /osrm/i.test(name))).toBe(false);
    const srcRoot = path.resolve(import.meta.dirname, '../src');
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir)) {
        const full = path.join(dir, entry);
        if (statSync(full).isDirectory()) walk(full);
        else if (/\.(ts|tsx)$/.test(entry)) files.push(full);
      }
    };
    walk(srcRoot);
    const source = files.map((file) => readFileSync(file, 'utf8')).join('\n');
    expect(source).not.toMatch(/\/osrm|OSRM_BASE|osrm-routed/i);
    expect(source).not.toMatch(/calculateEta|computeEta|eta_seconds/i);
    expect(source).not.toMatch(/\/api\/v1\/telemetry/);
    expect(source).not.toMatch(/\/api\/v1\/deliveries\/counter/);
  });
});
