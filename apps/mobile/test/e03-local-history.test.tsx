import React from 'react';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it, vi } from 'vitest';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import type { SyncRequest, SyncResponse } from '@geokontrol/core';
import type { MobileApiClient } from '../src/api/client.js';
import { MobileApp } from '../src/components/MobileApp.js';
import { RouteSheetScreen } from '../src/components/RouteSheetScreen.js';
import type { GpsProvider } from '../src/logic/gps.js';
import { buildOrderEventsFromQueue } from '../src/components/mobile-app/state.js';
import { createEmptyDraft, buildCapturedDelivery } from '../src/logic/capture.js';
import { saveCapturedDeliveryLocally, syncDeliveryQueue } from '../src/logic/sync.js';
import { generateUuidV7 } from '../src/logic/uuidv7.js';
import { LocalQueueDb, type QueueCounts, type StorageUsage } from '../src/storage/localDb.js';
import type { MobileSecureStore } from '../src/storage/secureStore.js';
import { createNodeSqliteAdapter, makeRouteSheet, textOf } from './fixtures.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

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

function allText(renderer: ReactTestRenderer): string {
  return renderer.root
    .findAll((node) => node.type === 'Text')
    .map((node) => textOf(node.props.children))
    .join('\n');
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

async function makeBundleWithOrders() {
  const routeSheet = makeRouteSheet();
  const primary = routeSheet.stops[0]!.orders[0]!;
  const sharedOrder = {
    ...primary,
    id: '01950000-0000-7000-8000-000000000502',
    erpFolio: 'ERP-10483',
  };
  const draft = createEmptyDraft([
    { orderId: sharedOrder.id, erpFolio: sharedOrder.erpFolio },
  ]);
  draft.strokes = [
    [
      [10.456, 20.789],
      [30.123, 40.987],
    ],
  ];
  draft.recipientName = 'Ana Torres';
  draft.missingItemsNote = 'Faltó 1 bulto';
  draft.sharedOrders[0] = {
    ...draft.sharedOrders[0]!,
    selected: true,
  };
  let tick = 0;
  const bundle = await buildCapturedDelivery({
    tripId: routeSheet.trip.id,
    primaryOrder: primary,
    draft,
    now: () => new Date(`2026-12-25T16:08:0${tick++}.000Z`),
    generateId: generateUuidV7,
  });
  return { routeSheet, primary, sharedOrder, bundle };
}

describe('E03-S2 local history of synced delivery orders (REQ-06)', () => {
  it('keeps a synced event on the route sheet after a logical app restart without re-queuing it', async () => {
    const database = new DatabaseSync(':memory:');
    const adapter = createNodeSqliteAdapter(database);
    const firstRun = new LocalQueueDb(adapter);
    await firstRun.initialize();
    const { routeSheet, primary, sharedOrder, bundle } = await makeBundleWithOrders();
    const saved = await saveCapturedDeliveryLocally(firstRun, {
      unitId: routeSheet.trip.unit.id,
      bundle,
    });
    expect(saved.saved).toBe(true);
    expect((await firstRun.listQueueItems()).length).toBe(2);

    const api = {
      sync: vi.fn(async (_token: string, body: SyncRequest): Promise<SyncResponse> => ({
        serverTime: '2026-12-25T17:36:00.000Z',
        clockOffsetMs: 0,
        tripState: null,
        sheetRevision: null,
        results: {
          events: body.events.map((event) => ({
            id: event.id,
            status: 'sincronizado',
            duplicate: false,
          })),
          points: [],
          closeSignals: [],
          discardAcks: [],
        },
      })),
    } as unknown as MobileApiClient;
    const outcome = await syncDeliveryQueue({
      db: firstRun,
      api,
      secureStore: memorySecureStore(),
      now: () => new Date('2026-12-25T16:08:05.000Z'),
      online: true,
    });
    expect(outcome.synced).toHaveLength(2);
    expect(await firstRun.listQueueItems()).toHaveLength(0);
    expect(await firstRun.listSyncedDeliveryEvents()).toHaveLength(2);

    // Reinicio lógico: nueva instancia de LocalQueueDb sobre el mismo SQLite persistido.
    const restarted = new LocalQueueDb(adapter);
    await restarted.initialize();
    expect(await restarted.getQueueCounts()).toMatchObject({ total: 0 });
    const syncedRows = await restarted.listSyncedDeliveryEvents();
    expect(syncedRows).toHaveLength(2);
    expect(syncedRows.map((row) => row.orderId).sort()).toEqual(
      [primary.id, sharedOrder.id].sort(),
    );

    const projected = buildOrderEventsFromQueue({}, [], new Map(), syncedRows);
    expect(Object.keys(projected).sort()).toEqual([primary.id, sharedOrder.id].sort());
    expect(Object.values(projected).every((state) => state.status === 'sincronizado')).toBe(true);
    expect(Object.values(projected).every((state) => state.signature !== null)).toBe(true);

    routeSheet.stops[0]!.orders = [primary, sharedOrder];
    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(
      <RouteSheetScreen
        routeSheet={routeSheet}
        sheetRevision="rev-1"
        online={false}
        counts={COUNTS}
        storage={STORAGE}
        updateRequired={null}
        onOpenQueue={() => {}}
        deliveryEventsByOrder={Object.fromEntries(
          Object.entries(projected).map(([orderId, state]) => [
            orderId,
            { status: state.status, errorMessage: state.errorMessage },
          ]),
        )}
      />,
      );
    });
    const text = allText(renderer);
    expect(text).not.toContain('Sin evento de entrega');
    expect(text.match(/Evento guardado · sincronizado/g)).toHaveLength(2);
    act(() => {
      renderer.unmount();
    });
    expect(await restarted.listQueueItems()).toHaveLength(0);
  });

  it('wires the SQLite synced history into MobileApp after a logical restart', async () => {
    const adapter = createNodeSqliteAdapter(new DatabaseSync(':memory:'));
    const firstRun = new LocalQueueDb(adapter);
    await firstRun.initialize();
    const { routeSheet, primary, sharedOrder, bundle } = await makeBundleWithOrders();
    routeSheet.stops[0]!.orders = [primary, sharedOrder];
    await saveCapturedDeliveryLocally(firstRun, {
      unitId: routeSheet.trip.unit.id,
      bundle,
    });
    const api = {
      sync: vi.fn(async (_token: string, body: SyncRequest): Promise<SyncResponse> => ({
        serverTime: '2026-12-25T17:36:00.000Z',
        clockOffsetMs: 0,
        tripState: null,
        sheetRevision: null,
        results: {
          events: body.events.map((event) => ({
            id: event.id,
            status: 'sincronizado',
            duplicate: false,
          })),
          points: [],
          closeSignals: [],
          discardAcks: [],
        },
      })),
      reportQueueStatus: vi.fn(async () => ({ queueReport: { rejected: [] } })),
    } as unknown as MobileApiClient;
    await syncDeliveryQueue({
      db: firstRun,
      api,
      secureStore: memorySecureStore(),
      now: () => new Date('2026-12-25T16:08:05.000Z'),
      online: true,
    });
    await firstRun.saveRouteSheetCache({
      tripId: routeSheet.trip.id,
      unitId: routeSheet.trip.unit.id,
      revision: 'rev-1',
      routeSheet,
      downloadedAt: '2026-12-25T16:00:00.000Z',
    });

    const restarted = new LocalQueueDb(adapter);
    await restarted.initialize();
    const gpsProvider: GpsProvider = {
      async getPermissionStatus() {
        return 'denied';
      },
      async startForeground() {},
      async stopForeground() {},
      async getCurrentFix() {
        return null;
      },
    };
    let renderer!: ReactTestRenderer;
    await act(async () => {
      renderer = create(
        <MobileApp
          db={restarted}
          api={api}
          secureStore={memorySecureStore()}
          online={false}
          now={() => new Date('2026-12-25T16:08:05.000Z')}
          gpsProvider={gpsProvider}
        />,
      );
    });
    for (let attempt = 0; attempt < 30; attempt += 1) {
      if (allText(renderer).includes('Evento guardado · sincronizado')) break;
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
    }
    const text = allText(renderer);
    expect(text).not.toContain('Sin evento de entrega');
    expect(text.match(/Evento guardado · sincronizado/g)).toHaveLength(2);
    expect(await restarted.listQueueItems()).toHaveLength(0);
    act(() => {
      renderer.unmount();
    });
  });

  it('migrates user_version from v3 to the current schema preserving existing queue items', async () => {
    const database = new DatabaseSync(':memory:');
    const adapter = createNodeSqliteAdapter(database);
    const initial = new LocalQueueDb(adapter);
    await initial.initialize();
    const saved = await initial.saveQueueItem({
      id: '01950000-0000-7000-8000-000000009999',
      kind: 'delivery_event',
      tripId: '01950000-0000-7000-8000-000000000042',
      unitId: '01950000-0000-7000-8000-000000000101',
      payloadJson: '{"id":"01950000-0000-7000-8000-000000009999"}',
      capturedAt: '2026-12-25T16:08:00.000Z',
    });
    expect(saved.saved).toBe(true);
    // Simula una base local v3 sin la tabla de historial y con user_version 3.
    await adapter.execAsync(`DROP TABLE synced_delivery_events; PRAGMA user_version = 3;`);
    const migrated = new LocalQueueDb(adapter);
    await migrated.initialize();
    const versionRow = await adapter.getFirstAsync<{ user_version: number }>(
      `PRAGMA user_version`,
    );
    expect(Number(versionRow?.user_version)).toBe(5);
    expect(await migrated.listQueueItems()).toHaveLength(1);
    expect(await migrated.listSyncedDeliveryEvents()).toEqual([]);
  });
});
