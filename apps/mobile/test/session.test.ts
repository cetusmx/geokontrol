import { describe, expect, it, vi } from 'vitest';
import { MobileApiClient, MobileApiError, MobileNetworkError } from '../src/api/client.js';
import { refreshMobileSession, type MobileSessionDeps } from '../src/logic/session.js';
import { createMobileSecureStore, type SecureStoreAdapter } from '../src/storage/secureStore.js';
import { LocalQueueDb } from '../src/storage/localDb.js';
import { createNodeSqliteAdapter, makeRouteSheetResponse } from './fixtures.js';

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

async function makeDeps(): Promise<{
  deps: MobileSessionDeps;
  db: LocalQueueDb;
  secureStore: ReturnType<typeof createMobileSecureStore>;
  secureAdapter: SecureStoreAdapter & { values: Map<string, string> };
}> {
  const db = new LocalQueueDb(createNodeSqliteAdapter());
  await db.initialize();
  const secureAdapter = memorySecureAdapter();
  const secureStore = createMobileSecureStore(secureAdapter, () => 'client-1');
  await secureStore.setCredential('gkm_token');
  return { deps: { api: {} as MobileApiClient, secureStore, db }, db, secureStore, secureAdapter };
}

describe('E03 mobile session refresh and API client', () => {
  it('skips already applied discard instructions on repeated route-sheet refreshes and reports post-apply counts', async () => {
    const { deps, db } = await makeDeps();
    for (const [id, capturedAt] of [
      ['i1', '2026-12-25T10:01:00.000Z'],
      ['i2', '2026-12-25T10:02:00.000Z'],
      ['i3', '2026-12-25T10:03:00.000Z'],
      ['i4', '2026-12-25T10:04:00.000Z'],
    ] as const) {
      await db.saveQueueItem({
        id,
        kind: 'delivery_event',
        tripId: 'trip',
        unitId: 'unit',
        payloadJson: JSON.stringify({ id }),
        capturedAt,
      });
    }
    const reported: number[] = [];
    const response = makeRouteSheetResponse({
      pendingDiscardInstructions: [
        { id: 'disc-remote-1', quantity: 2, requestedAt: '2026-12-25T10:10:00.000Z' },
      ],
    });
    const api = {
      getRouteSheet: vi.fn(async () => response),
      reportQueueStatus: vi.fn(async (_token: string, queue: { total: number }) => {
        reported.push(queue.total);
        return {
          serverTime: '2026-12-25T10:24:35.000Z',
          tripState: null,
          sheetRevision: 'rev',
        };
      }),
    } as unknown as MobileApiClient;
    const sessionDeps = { ...deps, api };

    const first = await refreshMobileSession(sessionDeps, { online: true });
    expect(first.revoked).toBe(false);
    expect((await db.getQueueCounts()).total).toBe(2);

    const second = await refreshMobileSession(sessionDeps, { online: true });
    expect(second.revoked).toBe(false);
    expect((await db.getQueueCounts()).total).toBe(2);
    expect(reported).toEqual([2, 2]);
    const acks = JSON.parse((await db.getMeta('pending_discard_acks')) ?? '[]') as unknown[];
    expect(acks).toHaveLength(1);
  });

  it('distinguishes UNAUTHORIZED from MOBILE_DEVICE_REVOKED and maps 426/offline outcomes', async () => {
    const { deps, db, secureStore, secureAdapter } = await makeDeps();
    await db.saveQueueItem({
      id: 'q1',
      kind: 'gps_point',
      tripId: 'trip',
      unitId: 'unit',
      payloadJson: '{"id":"q1"}',
      capturedAt: '2026-12-25T10:00:00.000Z',
    });
    await db.saveRouteSheetCache({
      tripId: 'trip',
      unitId: 'unit',
      revision: 'rev-1',
      routeSheet: makeRouteSheetResponse().routeSheet,
      downloadedAt: '2026-12-25T10:00:00.000Z',
    });

    const unauthorized = {
      getRouteSheet: async () => {
        throw new MobileApiError(401, { code: 'UNAUTHORIZED', message: 'Credencial inválida.' });
      },
    } as unknown as MobileApiClient;
    const unauthorizedOutcome = await refreshMobileSession(
      { ...deps, api: unauthorized },
      { online: true },
    );
    expect(unauthorizedOutcome.revoked).toBe(false);
    expect(unauthorizedOutcome.errorMessage).toBe('Credencial inválida.');
    expect(await secureStore.getCredential()).toBe('gkm_token');
    expect(await db.getMeta('device_revoked')).toBeNull();

    const required = {
      getRouteSheet: async () => {
        throw new MobileApiError(426, {
          code: 'APP_UPDATE_REQUIRED',
          message: 'Actualiza.',
          minVersion: '1.1.0',
          minBuild: 5,
        });
      },
    } as unknown as MobileApiClient;
    const updateOutcome = await refreshMobileSession({ ...deps, api: required }, { online: true });
    expect(updateOutcome.updateRequired).toEqual({ minVersion: '1.1.0', minBuild: 5 });
    expect(updateOutcome.routeSheet?.trip.tripNumber).toBe(42);
    expect((await db.getQueueCounts()).total).toBe(1);
    expect((await db.getRouteSheetCache())?.revision).toBe('rev-1');

    const offlineApi = {
      getRouteSheet: async () => {
        throw new MobileNetworkError();
      },
    } as unknown as MobileApiClient;
    const offlineOutcome = await refreshMobileSession({ ...deps, api: offlineApi }, { online: true });
    expect(offlineOutcome.offline).toBe(true);
    expect(offlineOutcome.routeSheet?.trip.tripNumber).toBe(42);
    expect(secureAdapter.values.get('gk.mobileCredential')).toBe('gkm_token');

    const revoked = {
      getRouteSheet: async () => {
        throw new MobileApiError(401, {
          code: 'MOBILE_DEVICE_REVOKED',
          message: 'Revocado.',
        });
      },
    } as unknown as MobileApiClient;
    const revokedOutcome = await refreshMobileSession({ ...deps, api: revoked }, { online: true });
    expect(revokedOutcome.revoked).toBe(true);
    expect(await secureStore.getCredential()).toBeNull();
    expect(await db.getMeta('device_revoked')).toBe('1');
  });

  it('sends version/build headers, Bearer token and maps API/network errors', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    let nextResponse: Response | Error = new Response(
      JSON.stringify(makeRouteSheetResponse()),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
    const fetchImpl = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: String(url), init: init ?? {} });
      if (nextResponse instanceof Error) throw nextResponse;
      return nextResponse;
    });
    const client = new MobileApiClient({
      baseUrl: 'https://api.example/api/v1/',
      fetchImpl: fetchImpl as unknown as typeof fetch,
      appInfo: () => ({ version: '1.2.3', build: 7, deviceModel: 'Android', osVersion: '15' }),
    });

    await client.getRouteSheet('gkm_abc');
    expect(calls[0]!.url).toBe('https://api.example/api/v1/mobile/route-sheet');
    expect(calls[0]!.init.headers).toMatchObject({
      'x-gk-app-version': '1.2.3',
      'x-gk-app-build': '7',
      Authorization: 'Bearer gkm_abc',
    });

    nextResponse = new Response(
      JSON.stringify({ code: 'APP_UPDATE_REQUIRED', message: 'Actualiza.', minVersion: '2.0.0', minBuild: 3 }),
      { status: 426, headers: { 'Content-Type': 'application/json' } },
    );
    await expect(client.redeem({ code: 'GK-ABCD-2345', clientId: 'u' })).rejects.toMatchObject({
      status: 426,
      code: 'APP_UPDATE_REQUIRED',
      minVersion: '2.0.0',
      minBuild: 3,
    });
    expect(calls[1]!.url).toBe('https://api.example/api/v1/mobile/pairing/redeem');
    expect(calls[1]!.init.headers).not.toHaveProperty('Authorization');

    nextResponse = new Response('not-json', {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
    await expect(client.getRouteSheet('gkm_abc')).rejects.toMatchObject({
      status: 200,
      code: 'INTERNAL_ERROR',
    });

    nextResponse = new Error('socket hang up');
    await expect(client.getRouteSheet('gkm_abc')).rejects.toBeInstanceOf(MobileNetworkError);
  });
});
