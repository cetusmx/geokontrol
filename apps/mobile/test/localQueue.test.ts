import { describe, expect, it } from 'vitest';
import {
  QUEUE_STORAGE_BUDGET_BYTES,
  type DeliveredDiscardInstruction,
  type RedeemPairingResponse,
} from '@geokontrol/core';
import { createNodeSqliteAdapter, makeRouteSheet } from './fixtures.js';
import { LocalQueueDb } from '../src/storage/localDb.js';
import {
  createMobileSecureStore,
  type SecureStoreAdapter,
} from '../src/storage/secureStore.js';
import {
  markDeviceRevoked,
  redeemAndStore,
} from '../src/logic/session.js';
import type { MobileApiClient } from '../src/api/client.js';

function memorySecureAdapter(): SecureStoreAdapter & { values: Map<string, string> } {
  const values = new Map<string, string>();
  return {
    values,
    async getItemAsync(key) {
      return values.get(key) ?? null;
    },
    async setItemAsync(key, value) {
      values.set(key, value);
    },
    async deleteItemAsync(key) {
      values.delete(key);
    },
  };
}

async function seedItems(
  db: LocalQueueDb,
  entries: Array<{ id: string; capturedAt: string; kind?: 'delivery_event' | 'gps_point' | 'close_signal'; status?: 'pendiente' | 'error' }>,
) {
  for (const entry of entries) {
    const result = await db.saveQueueItem({
      id: entry.id,
      kind: entry.kind ?? 'delivery_event',
      tripId: 'trip-1',
      unitId: 'unit-1',
      payloadJson: JSON.stringify({ id: entry.id }),
      capturedAt: entry.capturedAt,
      status: entry.status ?? 'pendiente',
    });
    expect(result.saved).toBe(true);
  }
}

describe('E03 mobile local SQLite queue and secure storage', () => {
  it('persists queue items, counts by type and storage thresholds 80/95/SQLITE_FULL', async () => {
    const adapter = createNodeSqliteAdapter();
    const db = new LocalQueueDb(adapter);
    await db.initialize();
    const tables = await adapter.getAllAsync<{ name: string }>(
      `SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name`,
    );
    expect(tables.map((row) => row.name)).toEqual(
      expect.arrayContaining([
        'discard_audit',
        'local_meta',
        'local_signatures',
        'pending_discard_instructions',
        'queue_items',
        'route_sheet_cache',
      ]),
    );

    const saved = await db.saveQueueItem({
      id: 'item-1',
      kind: 'delivery_event',
      tripId: 'trip-1',
      unitId: 'unit-1',
      payloadJson: JSON.stringify({ id: 'item-1', data: 'x'.repeat(200) }),
      capturedAt: '2026-12-25T10:00:00.000Z',
    });
    expect(saved.saved).toBe(true);
    const counts = await db.getQueueCounts();
    expect(counts).toMatchObject({
      total: 1,
      pending: 1,
      error: 0,
      byType: { deliveries: 1, points: 0, closeSignals: 0 },
      oldestAt: '2026-12-25T10:00:00.000Z',
    });

    // 79 %: sin aviso.
    const used79 = Math.floor(QUEUE_STORAGE_BUDGET_BYTES * 0.79);
    await db.setMeta('storage_overhead_bytes', String(used79));
    const storage79 = await db.getStorageUsage();
    expect(storage79.percentage).toBe(79);
    expect(storage79.warning).toBe(false);
    expect(storage79.blocked).toBe(false);

    // 80 %: aviso sin bloqueo.
    const used80 = Math.floor(QUEUE_STORAGE_BUDGET_BYTES * 0.8);
    await db.setMeta('storage_overhead_bytes', String(used80));
    const storage80 = await db.getStorageUsage();
    expect(storage80.percentage).toBe(80);
    expect(storage80.warning).toBe(true);
    expect(storage80.blocked).toBe(false);

    // 95 %: bloquea nuevos guardados conservando la cola.
    const used95 = Math.floor(QUEUE_STORAGE_BUDGET_BYTES * 0.95);
    await db.setMeta('storage_overhead_bytes', String(used95));
    const storage95 = await db.getStorageUsage();
    expect(storage95.percentage).toBeGreaterThanOrEqual(95);
    expect(storage95.blocked).toBe(true);
    const blocked = await db.saveQueueItem({
      id: 'item-2',
      kind: 'gps_point',
      tripId: 'trip-1',
      unitId: 'unit-1',
      payloadJson: '{"id":"item-2"}',
      capturedAt: '2026-12-25T10:01:00.000Z',
    });
    expect(blocked).toMatchObject({ saved: false, reason: 'storage_blocked' });
    expect((await db.getQueueCounts()).total).toBe(1);

    // SQLITE_FULL: bloquea sin borrar lo existente.
    await db.setMeta('storage_overhead_bytes', '0');
    adapter.setFailOnQueueInsert(true);
    const full = await db.saveQueueItem({
      id: 'item-3',
      kind: 'gps_point',
      tripId: 'trip-1',
      unitId: 'unit-1',
      payloadJson: '{"id":"item-3"}',
      capturedAt: '2026-12-25T10:02:00.000Z',
    });
    expect(full).toMatchObject({ saved: false, reason: 'sqlite_full' });
    expect((await db.getQueueCounts()).total).toBe(1);
  });

  it('applies discard instructions hasta quantity in captured_at ASC, id ASC order', async () => {
    // 5 -> 3
    {
      const adapter = createNodeSqliteAdapter();
      const db = new LocalQueueDb(adapter);
      await seedItems(db, [
        { id: 't1', capturedAt: '2026-12-25T10:01:00.000Z' },
        { id: 't2', capturedAt: '2026-12-25T10:02:00.000Z' },
        { id: 't3', capturedAt: '2026-12-25T10:03:00.000Z' },
        { id: 't4', capturedAt: '2026-12-25T10:04:00.000Z' },
        { id: 't5', capturedAt: '2026-12-25T10:05:00.000Z' },
      ]);
      const results = await db.applyDiscardInstructions([
        { id: 'i1', quantity: 3, requestedAt: '2026-12-25T10:10:00.000Z' },
      ]);
      expect(results).toEqual([{ instructionId: 'i1', appliedCount: 3, remainingCount: 2 }]);
      expect((await db.listQueueItems()).map((item) => item.id)).toEqual(['t4', 't5']);
    }

    // 2 -> 5: descarta los disponibles y reporta real.
    {
      const db = new LocalQueueDb(createNodeSqliteAdapter());
      await seedItems(db, [
        { id: 'a', capturedAt: '2026-12-25T10:01:00.000Z' },
        { id: 'b', capturedAt: '2026-12-25T10:02:00.000Z' },
      ]);
      const results = await db.applyDiscardInstructions([
        { id: 'i2', quantity: 5, requestedAt: '2026-12-25T10:10:00.000Z' },
      ]);
      expect(results).toEqual([{ instructionId: 'i2', appliedCount: 2, remainingCount: 0 }]);
      expect(await db.listQueueItems()).toEqual([]);
    }

    // 5 con 3 sincronizados antes de aplicar: quedan 2 y se descartan.
    {
      const adapter = createNodeSqliteAdapter();
      const db = new LocalQueueDb(adapter);
      await seedItems(db, [
        { id: 's1', capturedAt: '2026-12-25T10:01:00.000Z' },
        { id: 's2', capturedAt: '2026-12-25T10:02:00.000Z' },
        { id: 's3', capturedAt: '2026-12-25T10:03:00.000Z' },
        { id: 'left1', capturedAt: '2026-12-25T10:04:00.000Z' },
        { id: 'left2', capturedAt: '2026-12-25T10:05:00.000Z' },
      ]);
      await adapter.runAsync(`DELETE FROM queue_items WHERE id IN ('s1','s2','s3')`);
      const results = await db.applyDiscardInstructions([
        { id: 'i3', quantity: 3, requestedAt: '2026-12-25T10:10:00.000Z' },
      ]);
      expect(results).toEqual([{ instructionId: 'i3', appliedCount: 2, remainingCount: 0 }]);
    }

    // Dos instrucciones 2+2 sobre 3: 2 quedan 1, luego 1 queda 0.
    {
      const db = new LocalQueueDb(createNodeSqliteAdapter());
      await seedItems(db, [
        { id: '1', capturedAt: '2026-12-25T10:01:00.000Z' },
        { id: '2', capturedAt: '2026-12-25T10:02:00.000Z' },
        { id: '3', capturedAt: '2026-12-25T10:03:00.000Z' },
      ]);
      const instructions: DeliveredDiscardInstruction[] = [
        { id: 'later', quantity: 2, requestedAt: '2026-12-25T10:20:00.000Z' },
        { id: 'first', quantity: 2, requestedAt: '2026-12-25T10:10:00.000Z' },
      ];
      const results = await db.applyDiscardInstructions(instructions);
      expect(results).toEqual([
        { instructionId: 'first', appliedCount: 2, remainingCount: 1 },
        { instructionId: 'later', appliedCount: 1, remainingCount: 0 },
      ]);
    }

    // Error más nuevo no se prioriza sobre pendiente más antiguo.
    {
      const db = new LocalQueueDb(createNodeSqliteAdapter());
      await seedItems(db, [
        { id: 'old-pending', capturedAt: '2026-12-25T10:01:00.000Z', status: 'pendiente' },
        { id: 'new-error', capturedAt: '2026-12-25T10:02:00.000Z', status: 'error' },
      ]);
      const results = await db.applyDiscardInstructions([
        { id: 'i4', quantity: 1, requestedAt: '2026-12-25T10:10:00.000Z' },
      ]);
      expect(results[0]).toMatchObject({ appliedCount: 1, remainingCount: 1 });
      expect((await db.listQueueItems()).map((item) => item.id)).toEqual(['new-error']);
    }

    // Una instrucción re-entregada (mismo id) no vuelve a descartar ni duplica acuses.
    {
      const db = new LocalQueueDb(createNodeSqliteAdapter());
      await seedItems(db, [
        { id: 'r1', capturedAt: '2026-12-25T10:01:00.000Z' },
        { id: 'r2', capturedAt: '2026-12-25T10:02:00.000Z' },
        { id: 'r3', capturedAt: '2026-12-25T10:03:00.000Z' },
        { id: 'r4', capturedAt: '2026-12-25T10:04:00.000Z' },
      ]);
      const instruction = {
        id: 'repeat-1',
        quantity: 2,
        requestedAt: '2026-12-25T10:10:00.000Z',
      };
      const first = await db.applyDiscardInstructions([instruction]);
      expect(first).toEqual([
        { instructionId: 'repeat-1', appliedCount: 2, remainingCount: 2 },
      ]);
      const second = await db.applyDiscardInstructions([instruction]);
      expect(second).toEqual([]);
      expect((await db.listQueueItems()).map((item) => item.id)).toEqual(['r3', 'r4']);
      const acks = JSON.parse((await db.getMeta('pending_discard_acks')) ?? '[]') as unknown[];
      expect(acks).toHaveLength(1);
    }
  });

  it('does not discard without instruction and cleans orphan signatures only when no item references them', async () => {
    const db = new LocalQueueDb(createNodeSqliteAdapter());
    await db.saveLocalSignature({
      id: 'sig-1',
      payloadJson: '{"strokes":[[[1,1],[2,2]]]}',
      createdAt: '2026-12-25T10:00:00.000Z',
    });
    await db.saveLocalSignature({
      id: 'sig-2',
      payloadJson: '{"strokes":[[[3,3],[4,4]]]}',
      createdAt: '2026-12-25T10:00:00.000Z',
    });
    await db.saveQueueItem({
      id: 'ev-1',
      kind: 'delivery_event',
      tripId: 'trip-1',
      unitId: 'unit-1',
      payloadJson: JSON.stringify({ id: 'ev-1', signatureId: 'sig-1' }),
      capturedAt: '2026-12-25T10:01:00.000Z',
    });
    await db.applyDiscardInstructions([]);
    expect((await db.listQueueItems()).length).toBe(1);
    expect((await db.listLocalSignatures()).map((sig) => sig.id)).toEqual(['sig-1', 'sig-2']);

    await db.applyDiscardInstructions([
      { id: 'i5', quantity: 1, requestedAt: '2026-12-25T10:10:00.000Z' },
    ]);
    expect(await db.listQueueItems()).toEqual([]);
    expect(await db.listLocalSignatures()).toEqual([]);
  });

  it('preserves local queue and signatures on revoke and replaces sheet cache without touching queue', async () => {
    const adapter = createNodeSqliteAdapter();
    const db = new LocalQueueDb(adapter);
    const secureAdapter = memorySecureAdapter();
    const secureStore = createMobileSecureStore(secureAdapter, () => 'client-uuid-1');
    await secureStore.setCredential('gkm_old');
    await secureStore.setClientId('client-uuid-1');
    expect(secureAdapter.values.has('gk.mobileCredential')).toBe(true);
    expect(secureAdapter.values.has('gk.mobileClientId')).toBe(true);
    expect(await secureStore.getOrCreateClientId()).toBe('client-uuid-1');

    await db.saveLocalSignature({
      id: 'sig-keep',
      payloadJson: '{"strokes":[]}',
      createdAt: '2026-12-25T10:00:00.000Z',
    });
    await seedItems(db, [
      { id: 'q1', capturedAt: '2026-12-25T10:01:00.000Z' },
      { id: 'q2', capturedAt: '2026-12-25T10:02:00.000Z' },
      { id: 'q3', capturedAt: '2026-12-25T10:03:00.000Z' },
    ]);
    await db.saveRouteSheetCache({
      tripId: 'trip-1',
      unitId: 'unit-1',
      revision: 'rev-1',
      routeSheet: makeRouteSheet(),
      downloadedAt: '2026-12-25T10:00:00.000Z',
    });

    await markDeviceRevoked({ db, secureStore });
    expect(await secureStore.getCredential()).toBeNull();
    expect(await db.getMeta('device_revoked')).toBe('1');
    expect((await db.getQueueCounts()).total).toBe(3);
    expect((await db.listLocalSignatures()).map((sig) => sig.id)).toEqual(['sig-keep']);

    // Publicar otro viaje reemplaza la hoja visible sin borrar la cola.
    await db.saveRouteSheetCache({
      tripId: 'trip-2',
      unitId: 'unit-2',
      revision: 'rev-2',
      routeSheet: makeRouteSheet({
        trip: { ...makeRouteSheet().trip, id: '01950000-0000-7000-8000-000000000043' },
      }),
      downloadedAt: '2026-12-25T10:30:00.000Z',
    });
    expect((await db.getRouteSheetCache())?.revision).toBe('rev-2');
    expect((await db.getQueueCounts()).total).toBe(3);

    // Re-vinculación: nueva credencial, aplica descarte entregado y conserva el resto.
    const response: RedeemPairingResponse = {
      credential: 'gkm_new',
      device: {
        deviceId: 'device-1',
        alias: 'Teléfono 01',
        status: 'vinculado',
        publishedTrip: null,
        appVersion: '1.0.0',
        appBuild: 1,
      },
      routeSheet: makeRouteSheet(),
      sheetRevision: 'rev-3',
      serverTime: '2026-12-25T11:00:00.000Z',
      discardInstructions: [
        { id: 'disc-1', quantity: 2, requestedAt: '2026-12-25T10:40:00.000Z' },
      ],
    };
    const fakeApi = {
      redeem: async () => response,
    } as unknown as MobileApiClient;
    const redeemResult = await redeemAndStore(
      {
        api: fakeApi,
        secureStore,
        db,
        now: () => new Date('2026-12-25T11:00:00.000Z'),
      },
      'GK-7F3K-92AB',
    );
    expect(redeemResult.discardResults).toEqual([
      { instructionId: 'disc-1', appliedCount: 2, remainingCount: 1 },
    ]);
    expect(await secureStore.getCredential()).toBe('gkm_new');
    expect((await db.listQueueItems()).map((item) => item.id)).toEqual(['q3']);
    expect(await db.getRouteSheetCache()).toMatchObject({
      tripId: response.routeSheet.trip.id,
      revision: 'rev-3',
    });
    expect(await db.getMeta('device_revoked')).toBeNull();
  });
});
