import React from 'react';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import type { SyncRequest, SyncResponse } from '@geokontrol/core';
import { MobileApiError, type MobileApiClient } from '../src/api/client.js';
import { MobileApp } from '../src/components/MobileApp.js';
import type { GpsProvider, RawGpsFix } from '../src/logic/gps.js';
import {
  flushBufferedGpsFixesToQueue,
  persistBufferedGpsFix,
} from '../src/logic/gpsBuffer.js';
import {
  GPS_TASK_ERROR_META_KEY,
  GPS_TASK_NAME,
  setGpsTaskErrorListener,
  setGpsTaskListener,
  setGpsTaskStorageProvider,
} from '../src/location/gpsTask.js';
import { LocalQueueDb } from '../src/storage/localDb.js';
import type { MobileSecureStore } from '../src/storage/secureStore.js';
import {
  createNodeSqliteAdapter,
  makeRouteSheet,
  makeRouteSheetResponse,
  textOf,
} from './fixtures.js';
import { __getTaskExecutor } from './mocks/expo-task-manager.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const TRIP_ID = '01950000-0000-7000-8000-000000000042';
const UNIT_ID = '01950000-0000-7000-8000-000000000101';
const CLIENT_ID = '01950000-0000-7000-8000-000000000099';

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

function allText(renderer: ReactTestRenderer): string {
  return renderer.root
    .findAll((node) => node.type === 'Text')
    .map((node) => textOf(node.props.children))
    .join('\n');
}

function pressableByText(renderer: ReactTestRenderer, label: string) {
  const match = renderer.root
    .findAll((node) => node.type === 'Pressable')
    .find((node) => textOf(node.props.children).includes(label));
  if (!match) throw new Error(`No se encontró el botón ${label}`);
  return match;
}

function locationObject(overrides: {
  timestamp?: number;
  coords?: Record<string, unknown>;
} = {}) {
  return {
    coords: {
      latitude: 21.1219,
      longitude: -101.6824,
      altitude: null,
      accuracy: 18,
      altitudeAccuracy: null,
      heading: 90,
      speed: 2,
      ...overrides.coords,
    },
    timestamp: overrides.timestamp ?? Date.parse('2026-12-25T11:00:00.000Z'),
  };
}

function pointFix(overrides: Partial<RawGpsFix> = {}): RawGpsFix {
  return {
    latitude: 21.1219,
    longitude: -101.6824,
    accuracyM: 18,
    speedMps: 2,
    headingDeg: 90,
    hasFix: true,
    capturedAt: new Date('2026-12-25T11:00:00.000Z'),
    ...overrides,
  };
}

function uuid7(seq: number): string {
  return `01950000-0000-7000-8000-${String(seq).padStart(12, '0')}`;
}

function deniedGpsProvider(): GpsProvider {
  return {
    async getPermissionStatus() {
      return 'denied';
    },
    async startForeground() {},
    async stopForeground() {},
    async getCurrentFix() {
      return null;
    },
  };
}

async function waitFor(
  predicate: () => boolean,
  message: string,
  rounds = 300,
): Promise<void> {
  for (let index = 0; index < rounds; index += 1) {
    if (predicate()) return;
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
  if (!predicate()) throw new Error(`Tiempo agotado esperando: ${message}`);
}

afterEach(() => {
  setGpsTaskStorageProvider(null);
  setGpsTaskListener(null);
  setGpsTaskErrorListener(null);
});

describe('REQ-10 persistencia headless y buffer durable de fixes GPS', () => {
  it('migra user_version v4 a v5 creando gps_fix_buffer sin perder cola ni auditoría', async () => {
    const adapter = createNodeSqliteAdapter();
    const initial = new LocalQueueDb(adapter);
    await initial.initialize();
    await initial.saveQueueItem({
      id: uuid7(1),
      kind: 'gps_point',
      tripId: TRIP_ID,
      unitId: UNIT_ID,
      payloadJson: JSON.stringify({ id: uuid7(1) }),
      capturedAt: '2026-12-25T11:00:00.000Z',
    });
    await initial.saveQueueItem({
      id: uuid7(2),
      kind: 'gps_point',
      tripId: TRIP_ID,
      unitId: UNIT_ID,
      payloadJson: JSON.stringify({ id: uuid7(2) }),
      capturedAt: '2026-12-25T11:01:00.000Z',
    });
    const applied = await initial.applyDiscardInstructions(
      [{ id: uuid7(50), quantity: 1, requestedAt: '2026-12-25T11:05:00.000Z' }],
      new Date('2026-12-25T12:00:00.000Z'),
    );
    expect(applied[0]).toMatchObject({ appliedCount: 1, remainingCount: 1 });
    await initial.savePendingDiscardInstructions([
      { id: uuid7(60), quantity: 2, requestedAt: '2026-12-25T11:10:00.000Z' },
    ]);
    await initial.saveSyncedDeliveryEvent({
      eventId: uuid7(70),
      orderId: uuid7(71),
      tripId: TRIP_ID,
      signatureId: uuid7(72),
      payloadJson: JSON.stringify({ id: uuid7(70), tripId: TRIP_ID }),
      syncedAt: '2026-12-25T11:20:00.000Z',
    });

    // Simula una base local v4 previa al buffer headless.
    await adapter.execAsync(`DROP TABLE gps_fix_buffer; PRAGMA user_version = 4;`);

    const migrated = new LocalQueueDb(adapter);
    await migrated.initialize();
    const versionRow = await adapter.getFirstAsync<{ user_version: number }>(
      `PRAGMA user_version`,
    );
    expect(Number(versionRow?.user_version)).toBe(5);
    const tables = await adapter.getAllAsync<{ name: string }>(
      `SELECT name FROM sqlite_master WHERE type = 'table'`,
    );
    expect(tables.map((row) => row.name)).toContain('gps_fix_buffer');
    expect((await migrated.listQueueItems()).map((item) => item.id)).toEqual([uuid7(2)]);
    expect(await migrated.listDiscardAudit()).toHaveLength(1);
    expect(await migrated.listPendingDiscardInstructions()).toEqual([
      expect.objectContaining({ id: uuid7(60), quantity: 2 }),
    ]);
    expect(await migrated.listSyncedDeliveryEvents()).toHaveLength(1);
    expect(await migrated.getQueueCounts()).toMatchObject({ total: 1, pending: 1 });
    expect(await migrated.listBufferedGpsFixes()).toEqual([]);
  });

  it('conserva el buffer sin hoja publicada y ante SQLITE_FULL, y lo vacía al poder', async () => {
    const adapter = createNodeSqliteAdapter();
    const db = new LocalQueueDb(adapter);
    await db.initialize();
    const saved = await persistBufferedGpsFix(db, pointFix(), {
      now: new Date('2026-12-25T11:00:05.000Z'),
      generateId: async () => uuid7(10),
    });
    expect(saved).toMatchObject({ saved: true, duplicate: false, id: uuid7(10) });

    const withoutSheet = await flushBufferedGpsFixesToQueue(db);
    expect(withoutSheet).toEqual({ restored: 0, duplicates: 0, retained: 1 });
    expect(await db.listBufferedGpsFixes()).toHaveLength(1);
    expect(await db.listQueueItems()).toEqual([]);

    await db.saveRouteSheetCache({
      tripId: TRIP_ID,
      unitId: UNIT_ID,
      revision: 'rev-1',
      routeSheet: makeRouteSheet(),
      downloadedAt: '2026-12-25T10:00:00.000Z',
    });
    adapter.setFailOnQueueInsert(true);
    const full = await flushBufferedGpsFixesToQueue(db);
    expect(full).toEqual({ restored: 0, duplicates: 0, retained: 1 });
    expect(await db.listBufferedGpsFixes()).toHaveLength(1);
    expect(await db.listQueueItems()).toEqual([]);

    adapter.setFailOnQueueInsert(false);
    const restored = await flushBufferedGpsFixesToQueue(db);
    expect(restored).toEqual({ restored: 1, duplicates: 0, retained: 0 });
    expect(await db.listBufferedGpsFixes()).toEqual([]);
    const items = await db.listQueueItems();
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      id: uuid7(10),
      kind: 'gps_point',
      tripId: TRIP_ID,
      unitId: UNIT_ID,
      status: 'pendiente',
      capturedAt: '2026-12-25T11:00:00.000Z',
    });
    expect(JSON.parse(items[0]!.payloadJson)).toMatchObject({
      id: uuid7(10),
      tripId: TRIP_ID,
      capturedAt: '2026-12-25T11:00:00.000Z',
      lat: 21.1219,
      lng: -101.6824,
      accuracyM: 18,
      speedKmh: 7.2,
      headingDeg: 90,
      hasFix: true,
    });
  });

  it('no duplica si el id del fix ya estaba en la cola y retira solo el buffer', async () => {
    const db = new LocalQueueDb(createNodeSqliteAdapter());
    await db.initialize();
    await db.saveRouteSheetCache({
      tripId: TRIP_ID,
      unitId: UNIT_ID,
      revision: 'rev-1',
      routeSheet: makeRouteSheet(),
      downloadedAt: '2026-12-25T10:00:00.000Z',
    });
    const id = uuid7(20);
    await persistBufferedGpsFix(db, pointFix(), {
      now: new Date('2026-12-25T11:00:05.000Z'),
      generateId: async () => id,
    });
    await db.saveQueueItem({
      id,
      kind: 'gps_point',
      tripId: TRIP_ID,
      unitId: UNIT_ID,
      payloadJson: JSON.stringify({
        id,
        tripId: TRIP_ID,
        capturedAt: '2026-12-25T11:00:00.000Z',
        lat: 21.1219,
        lng: -101.6824,
        accuracyM: 18,
        speedKmh: 7.2,
        headingDeg: 90,
        hasFix: true,
      }),
      capturedAt: '2026-12-25T11:00:00.000Z',
    });
    const result = await flushBufferedGpsFixesToQueue(db);
    expect(result).toEqual({ restored: 0, duplicates: 1, retained: 0 });
    expect(await db.listBufferedGpsFixes()).toEqual([]);
    expect(await db.listQueueItems()).toHaveLength(1);
  });

  it('conserva el viaje y la unidad capturados aunque cambie la hoja publicada', async () => {
    const db = new LocalQueueDb(createNodeSqliteAdapter());
    await db.initialize();
    const original = makeRouteSheet();
    await db.saveRouteSheetCache({
      tripId: TRIP_ID,
      unitId: UNIT_ID,
      revision: 'rev-1',
      routeSheet: original,
      downloadedAt: '2026-12-25T10:00:00.000Z',
    });
    const id = uuid7(30);
    await persistBufferedGpsFix(db, pointFix(), {
      now: new Date('2026-12-25T11:00:05.000Z'),
      generateId: async () => id,
    });
    const otherTripId = '01950000-0000-7000-8000-000000000043';
    const otherUnitId = '01950000-0000-7000-8000-000000000102';
    await db.saveRouteSheetCache({
      tripId: otherTripId,
      unitId: otherUnitId,
      revision: 'rev-2',
      routeSheet: {
        ...original,
        trip: { ...original.trip, id: otherTripId, unit: { ...original.trip.unit, id: otherUnitId } },
      },
      downloadedAt: '2026-12-25T11:30:00.000Z',
    });
    const result = await flushBufferedGpsFixesToQueue(db);
    expect(result).toEqual({ restored: 1, duplicates: 0, retained: 0 });
    const items = await db.listQueueItems();
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ id, tripId: TRIP_ID, unitId: UNIT_ID });
  });

  it('reporta fallo de almacenamiento al error listener, conserva el fix siguiente y deja aviso durable', async () => {
    const adapter = createNodeSqliteAdapter();
    const db = new LocalQueueDb(adapter);
    await db.initialize();
    const originalRun = adapter.runAsync;
    let failFirst = true;
    adapter.runAsync = async (sql: string, params: unknown[] = []) => {
      if (/INSERT OR IGNORE INTO gps_fix_buffer/i.test(sql) && failFirst) {
        failFirst = false;
        const error = new Error('SQLITE_FULL: database or disk is full');
        (error as Error & { code?: string }).code = 'SQLITE_FULL';
        throw error;
      }
      return originalRun(sql, params);
    };
    let seq = 0;
    setGpsTaskStorageProvider(async () => ({
      db,
      now: () => new Date('2026-12-25T11:00:05.000Z'),
      generateId: async () => uuid7(40 + ++seq),
    }));
    const errors: unknown[] = [];
    setGpsTaskErrorListener((error) => errors.push(error));
    const executor = __getTaskExecutor(GPS_TASK_NAME) as (body: {
      data: unknown;
      error: unknown;
      executionInfo: Record<string, unknown>;
    }) => Promise<unknown>;
    await expect(
      executor({
        data: {
          locations: [
            locationObject(),
            locationObject({ timestamp: Date.parse('2026-12-25T11:00:10.000Z') }),
          ],
        },
        error: null,
        executionInfo: { eventId: '1', taskName: GPS_TASK_NAME },
      }),
    ).resolves.toBeUndefined();
    expect(errors).toHaveLength(1);
    expect(String(errors[0])).toContain('SQLITE_FULL');
    const buffered = await db.listBufferedGpsFixes();
    expect(buffered).toHaveLength(1);
    expect(buffered[0]).toMatchObject({
      id: uuid7(42),
      capturedAt: '2026-12-25T11:00:10.000Z',
    });
    expect(await db.getMeta(GPS_TASK_ERROR_META_KEY)).toContain('SQLITE_FULL');
  });

  it('registra aviso durable aunque no haya errorListener y no lanza si falla el proveedor', async () => {
    const executor = __getTaskExecutor(GPS_TASK_NAME) as (body: {
      data: unknown;
      error: unknown;
      executionInfo: Record<string, unknown>;
    }) => Promise<unknown>;
    setGpsTaskErrorListener(null);
    setGpsTaskStorageProvider(async () => {
      throw new Error('No se pudo abrir SQLite.');
    });
    await expect(
      executor({
        data: { locations: [locationObject()] },
        error: null,
        executionInfo: { eventId: '1', taskName: GPS_TASK_NAME },
      }),
    ).resolves.toBeUndefined();

    const adapter = createNodeSqliteAdapter();
    const db = new LocalQueueDb(adapter);
    await db.initialize();
    const originalRun = adapter.runAsync;
    adapter.runAsync = async (sql: string, params: unknown[] = []) => {
      if (/INSERT OR IGNORE INTO gps_fix_buffer/i.test(sql)) {
        const error = new Error('SQLITE_FULL: database or disk is full');
        (error as Error & { code?: string }).code = 'SQLITE_FULL';
        throw error;
      }
      return originalRun(sql, params);
    };
    setGpsTaskStorageProvider(async () => ({
      db,
      now: () => new Date('2026-12-25T11:00:05.000Z'),
      generateId: async () => uuid7(50),
    }));
    await expect(
      executor({
        data: { locations: [locationObject()] },
        error: null,
        executionInfo: { eventId: '1', taskName: GPS_TASK_NAME },
      }),
    ).resolves.toBeUndefined();
    expect(await db.getMeta(GPS_TASK_ERROR_META_KEY)).toContain('SQLITE_FULL');
  });

  it('incluye el buffer activo en el uso de almacenamiento y conserva el fallback de hora sin duplicar', async () => {
    const db = new LocalQueueDb(createNodeSqliteAdapter());
    await db.initialize();
    const before = await db.getStorageUsage();
    const first = await persistBufferedGpsFix(
      db,
      pointFix({ capturedAt: new Date(Number.NaN) }),
      {
        now: new Date('2026-12-25T11:00:05.000Z'),
        generateId: async () => uuid7(60),
      },
    );
    expect(first).toMatchObject({ saved: true, duplicate: false });
    const buffered = await db.listBufferedGpsFixes();
    expect(buffered).toHaveLength(1);
    expect(buffered[0]).toMatchObject({ capturedAt: '2026-12-25T11:00:05.000Z' });
    const after = await db.getStorageUsage();
    expect(after.usedBytes - before.usedBytes).toBeGreaterThanOrEqual(
      buffered[0]!.payloadJson.length,
    );
    const redelivered = await persistBufferedGpsFix(
      db,
      pointFix({ capturedAt: new Date(Number.NaN) }),
      {
        now: new Date('2026-12-25T11:05:00.000Z'),
        generateId: async () => uuid7(61),
      },
    );
    expect(redelivered.duplicate).toBe(true);
    expect(await db.listBufferedGpsFixes()).toHaveLength(1);
  });

  it('no atribuye un fix sin contexto a una hoja descargada después de su captura', async () => {
    const db = new LocalQueueDb(createNodeSqliteAdapter());
    await db.initialize();
    await persistBufferedGpsFix(db, pointFix(), {
      now: new Date('2026-12-25T11:00:05.000Z'),
      generateId: async () => uuid7(70),
    });
    await db.saveRouteSheetCache({
      tripId: TRIP_ID,
      unitId: UNIT_ID,
      revision: 'rev-1',
      routeSheet: makeRouteSheet(),
      downloadedAt: '2026-12-25T12:00:00.000Z',
    });
    const result = await flushBufferedGpsFixesToQueue(db);
    expect(result).toEqual({ restored: 0, duplicates: 0, retained: 1 });
    expect(await db.listQueueItems()).toEqual([]);
    expect(await db.listBufferedGpsFixes()).toHaveLength(1);
  });

  it('vacía el buffer al abrir la app aunque la hoja publicada llegue en línea', async () => {
    const adapter = createNodeSqliteAdapter();
    const db = new LocalQueueDb(adapter);
    await db.initialize();
    const id = uuid7(200);
    await persistBufferedGpsFix(db, pointFix(), {
      now: new Date('2026-12-25T11:00:05.000Z'),
      generateId: async () => id,
    });
    expect(await db.listBufferedGpsFixes()).toHaveLength(1);
    const routeSheet = makeRouteSheet();
    const syncBodies: SyncRequest[] = [];
    const api = {
      getRouteSheet: vi.fn(async () =>
        makeRouteSheetResponse({ routeSheet, pendingDiscardInstructions: [] }),
      ),
      sync: vi.fn(async (_token: string, body: SyncRequest): Promise<SyncResponse> => {
        syncBodies.push(body);
        return {
          serverTime: '2026-12-25T12:00:00.000Z',
          clockOffsetMs: 0,
          tripState: null,
          sheetRevision: null,
          results: {
            events: [],
            points: body.points.map((point) => ({
              id: point.id,
              status: 'sincronizado',
              duplicate: false,
              pointId: uuid7(201),
            })),
            closeSignals: [],
            discardAcks: [],
          },
        };
      }),
      reportQueueStatus: vi.fn(async () => ({
        serverTime: '2026-12-25T12:00:00.000Z',
        tripState: null,
        sheetRevision: null,
        queueReport: { accepted: 0, rejected: [] },
      })),
    } as unknown as MobileApiClient;
    let renderer!: ReactTestRenderer;
    await act(async () => {
      renderer = create(
        <MobileApp
          db={db}
          api={api}
          secureStore={memorySecureStore()}
          online
          now={() => new Date('2026-12-25T10:30:00.000Z')}
          gpsProvider={deniedGpsProvider()}
        />,
      );
    });
    await waitFor(
      () =>
        syncBodies.length === 1 &&
        allText(renderer).includes('Hoja de ruta') &&
        syncBodies[0]!.points.length === 1,
      'sync del buffer tras recibir hoja en línea',
    );
    expect(syncBodies[0]!.points[0]!.id).toBe(id);
    expect(await db.listBufferedGpsFixes()).toEqual([]);
    expect(await db.listQueueItems()).toEqual([]);
    act(() => {
      renderer.unmount();
    });
  });

  it('vuelca el buffer retenido y sincroniza al pulsar Reintentar en la hoja', async () => {
    const adapter = createNodeSqliteAdapter();
    const db = new LocalQueueDb(adapter);
    await db.initialize();
    const routeSheet = makeRouteSheet();
    await db.saveRouteSheetCache({
      tripId: TRIP_ID,
      unitId: UNIT_ID,
      revision: 'rev-1',
      routeSheet,
      downloadedAt: '2026-12-25T10:00:00.000Z',
    });
    const id = uuid7(300);
    await persistBufferedGpsFix(db, pointFix(), {
      now: new Date('2026-12-25T11:00:05.000Z'),
      generateId: async () => id,
    });
    adapter.setFailOnQueueInsert(true);
    const syncBodies: SyncRequest[] = [];
    let getCalls = 0;
    const api = {
      getRouteSheet: vi.fn(async () => {
        getCalls += 1;
        if (getCalls === 1) {
          throw new MobileApiError(503, {
            code: 'INTERNAL_ERROR',
            message: 'Sin servicio.',
          });
        }
        return makeRouteSheetResponse({ routeSheet, pendingDiscardInstructions: [] });
      }),
      sync: vi.fn(async (_token: string, body: SyncRequest): Promise<SyncResponse> => {
        syncBodies.push(body);
        return {
          serverTime: '2026-12-25T12:01:00.000Z',
          clockOffsetMs: 0,
          tripState: null,
          sheetRevision: null,
          results: {
            events: [],
            points: body.points.map((point) => ({
              id: point.id,
              status: 'sincronizado',
              duplicate: false,
              pointId: uuid7(301),
            })),
            closeSignals: [],
            discardAcks: [],
          },
        };
      }),
      reportQueueStatus: vi.fn(async () => ({
        serverTime: '2026-12-25T12:01:00.000Z',
        tripState: null,
        sheetRevision: null,
        queueReport: { accepted: 0, rejected: [] },
      })),
    } as unknown as MobileApiClient;
    let renderer!: ReactTestRenderer;
    await act(async () => {
      renderer = create(
        <MobileApp
          db={db}
          api={api}
          secureStore={memorySecureStore()}
          online
          now={() => new Date('2026-12-25T12:00:00.000Z')}
          gpsProvider={deniedGpsProvider()}
        />,
      );
    });
    await waitFor(
      () =>
        allText(renderer).includes('No se pudo actualizar la hoja') &&
        allText(renderer).includes('Hoja de ruta'),
      'hoja con error y Reintentar',
    );
    expect(await db.listBufferedGpsFixes()).toHaveLength(1);
    expect(syncBodies).toHaveLength(0);
    adapter.setFailOnQueueInsert(false);
    await act(async () => {
      await pressableByText(renderer, 'Reintentar').props.onPress();
    });
    await waitFor(
      () => syncBodies.length === 1 && syncBodies[0]!.points.length === 1,
      'sync del buffer retenido tras Reintentar',
    );
    expect(syncBodies[0]!.points[0]!.id).toBe(id);
    expect(await db.listBufferedGpsFixes()).toEqual([]);
    expect(await db.listQueueItems()).toEqual([]);
    act(() => {
      renderer.unmount();
    });
  });

  it('persiste locations en la tarea headless sin listener, deduplica y sincroniza una vez al abrir la app', async () => {
    const database = new DatabaseSync(':memory:');
    const adapter = createNodeSqliteAdapter(database);
    const seeded = new LocalQueueDb(adapter);
    await seeded.initialize();
    const routeSheet = makeRouteSheet();
    await seeded.saveRouteSheetCache({
      tripId: TRIP_ID,
      unitId: UNIT_ID,
      revision: 'rev-1',
      routeSheet,
      downloadedAt: '2026-12-25T10:00:00.000Z',
    });

    // Recreación del proceso Android: nueva instancia sobre el mismo SQLite y sin listener.
    const headlessDb = new LocalQueueDb(adapter);
    await headlessDb.initialize();
    setGpsTaskListener(null);
    let generated = 0;
    setGpsTaskStorageProvider(async () => ({
      db: headlessDb,
      now: () => new Date('2026-12-25T11:02:00.000Z'),
      generateId: async () => {
        generated += 1;
        return uuid7(100 + generated);
      },
    }));
    const executor = __getTaskExecutor(GPS_TASK_NAME) as (body: {
      data: unknown;
      error: unknown;
      executionInfo: Record<string, unknown>;
    }) => Promise<unknown>;
    expect(executor).toBeTruthy();
    const locations = [
      locationObject(),
      locationObject({
        timestamp: Date.parse('2026-12-25T11:01:00.000Z'),
        coords: { latitude: 21.1225, accuracy: 12, speed: null, heading: null },
      }),
    ];
    await executor({
      data: { locations },
      error: null,
      executionInfo: { eventId: '1', taskName: GPS_TASK_NAME },
    });
    expect(await headlessDb.listQueueItems()).toEqual([]);
    let buffered = await headlessDb.listBufferedGpsFixes();
    expect(buffered).toHaveLength(2);
    expect(buffered[0]).toMatchObject({
      id: uuid7(101),
      capturedAt: '2026-12-25T11:00:00.000Z',
      receivedAt: '2026-12-25T11:02:00.000Z',
    });
    expect(JSON.parse(buffered[0]!.payloadJson)).toMatchObject({
      latitude: 21.1219,
      longitude: -101.6824,
      accuracyM: 18,
      speedMps: 2,
      headingDeg: 90,
      hasFix: true,
      capturedAt: '2026-12-25T11:00:00.000Z',
    });

    // La misma entrega repetida de TaskManager no duplica el buffer.
    await executor({
      data: { locations },
      error: null,
      executionInfo: { eventId: '1', taskName: GPS_TASK_NAME },
    });
    buffered = await headlessDb.listBufferedGpsFixes();
    expect(buffered).toHaveLength(2);
    expect(await headlessDb.listQueueItems()).toEqual([]);

    // Apertura de la app: vuelca el buffer a la cola y sincroniza una sola vez.
    const appDb = new LocalQueueDb(adapter);
    await appDb.initialize();
    const syncBodies: SyncRequest[] = [];
    const sync = vi.fn(async (_token: string, body: SyncRequest): Promise<SyncResponse> => {
      syncBodies.push(body);
      return {
        serverTime: '2026-12-25T12:00:00.000Z',
        clockOffsetMs: 0,
        tripState: null,
        sheetRevision: null,
        results: {
          events: [],
          points: body.points.map((point) => ({
            id: point.id,
            status: 'sincronizado',
            duplicate: false,
            pointId: uuid7(900 + Number(point.id.slice(-6))),
          })),
          closeSignals: [],
          discardAcks: [],
        },
      };
    });
    const api = {
      getRouteSheet: vi.fn(async () =>
        makeRouteSheetResponse({ routeSheet, pendingDiscardInstructions: [] }),
      ),
      sync,
      reportQueueStatus: vi.fn(async () => ({
        serverTime: '2026-12-25T12:00:00.000Z',
        tripState: null,
        sheetRevision: null,
        queueReport: { accepted: 0, rejected: [] },
      })),
    } as unknown as MobileApiClient;

    let renderer!: ReactTestRenderer;
    await act(async () => {
      renderer = create(
        <MobileApp
          db={appDb}
          api={api}
          secureStore={memorySecureStore()}
          online
          now={() => new Date('2026-12-25T12:00:00.000Z')}
          gpsProvider={deniedGpsProvider()}
        />,
      );
    });
    await waitFor(
      () =>
        syncBodies.length > 0 &&
        allText(renderer).includes('Hoja de ruta') &&
        allText(renderer).includes('GPS sin permiso'),
      'apertura de app con sincronización de fixes',
    );
    expect(syncBodies).toHaveLength(1);
    expect(syncBodies[0]!.points).toHaveLength(2);
    expect(syncBodies[0]!.points.map((point) => point.id).sort()).toEqual(
      [uuid7(101), uuid7(102)].sort(),
    );
    expect(syncBodies[0]!.points[0]).toMatchObject({
      tripId: TRIP_ID,
      capturedAt: '2026-12-25T11:00:00.000Z',
      lat: 21.1219,
      lng: -101.6824,
      accuracyM: 18,
      speedKmh: 7.2,
      headingDeg: 90,
      hasFix: true,
    });
    expect(await appDb.listBufferedGpsFixes()).toEqual([]);
    expect(await appDb.listQueueItems()).toEqual([]);
    expect(await appDb.getQueueCounts()).toMatchObject({ total: 0 });
    act(() => {
      renderer.unmount();
    });

    // Una entrega tardía del mismo fix tras el vaciado tampoco lo reencola.
    await executor({
      data: { locations },
      error: null,
      executionInfo: { eventId: '1', taskName: GPS_TASK_NAME },
    });
    expect(await appDb.listBufferedGpsFixes()).toEqual([]);
    expect(await appDb.listQueueItems()).toEqual([]);

    // Reapertura lógica: no se reenvían ni duplican los fixes ya sincronizados.
    const syncReopen = vi.fn(async () => {
      throw new Error('No debería sincronizar de nuevo sin elementos en cola.');
    });
    const apiReopen = {
      getRouteSheet: vi.fn(async () =>
        makeRouteSheetResponse({ routeSheet, pendingDiscardInstructions: [] }),
      ),
      sync: syncReopen,
      reportQueueStatus: vi.fn(async () => ({
        serverTime: '2026-12-25T12:00:00.000Z',
        tripState: null,
        sheetRevision: null,
        queueReport: { accepted: 0, rejected: [] },
      })),
    } as unknown as MobileApiClient;
    const reopenedDb = new LocalQueueDb(adapter);
    await reopenedDb.initialize();
    let reopened!: ReactTestRenderer;
    await act(async () => {
      reopened = create(
        <MobileApp
          db={reopenedDb}
          api={apiReopen}
          secureStore={memorySecureStore()}
          online
          now={() => new Date('2026-12-25T12:05:00.000Z')}
          gpsProvider={deniedGpsProvider()}
        />,
      );
    });
    await waitFor(
      () =>
        allText(reopened).includes('Hoja de ruta') &&
        (apiReopen.getRouteSheet as ReturnType<typeof vi.fn>).mock.calls.length > 0,
      'reapertura de app',
    );
    expect(syncReopen).not.toHaveBeenCalled();
    expect(await reopenedDb.listBufferedGpsFixes()).toEqual([]);
    expect(await reopenedDb.listQueueItems()).toEqual([]);
    act(() => {
      reopened.unmount();
    });
  });
});
