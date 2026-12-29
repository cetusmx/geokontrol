import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import type { CloseSignalSyncResult, MobileRouteSheet, SyncRequest, SyncResponse } from '@geokontrol/core';
import type { MobileApiClient } from '../src/api/client.js';
import { MobileApiError } from '../src/api/client.js';
import { MobileApp } from '../src/components/MobileApp.js';
import { loadCloseSignalResult } from '../src/logic/closeSignal.js';
import type { GpsProvider, RawGpsFix } from '../src/logic/gps.js';
import { LocalQueueDb } from '../src/storage/localDb.js';
import type { MobileSecureStore } from '../src/storage/secureStore.js';
import {
  createNodeSqliteAdapter,
  makeRouteSheet,
  makeRouteSheetResponse,
  textOf,
} from './fixtures.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const TRIP_ID = '01950000-0000-7000-8000-000000000042';
const UNIT_ID = '01950000-0000-7000-8000-000000000101';
const OPERATOR_ID = '01950000-0000-7000-8000-000000000201';
const ALERT_ID = '01950000-0000-7000-8000-000000000902';
const CLIENT_ID = '01950000-0000-7000-8000-000000000099';

function uuid7(seq: number): string {
  return `01950000-0000-7000-8000-${String(seq).padStart(12, '0')}`;
}

async function seedPendingPoint(db: LocalQueueDb): Promise<string> {
  const id = uuid7(9001);
  const saved = await db.saveQueueItem({
    id,
    kind: 'gps_point',
    tripId: TRIP_ID,
    unitId: UNIT_ID,
    payloadJson: JSON.stringify({
      id,
      tripId: TRIP_ID,
      capturedAt: '2026-12-25T11:59:00.000Z',
      lat: 21.1219,
      lng: -101.6824,
      accuracyM: 18,
      speedKmh: 20,
      headingDeg: 90,
      hasFix: true,
    }),
    capturedAt: '2026-12-25T11:59:00.000Z',
  });
  expect(saved.saved).toBe(true);
  return id;
}

function withSyncedPoints(
  response: SyncResponse,
  body: SyncRequest,
): SyncResponse {
  return {
    ...response,
    results: {
      ...response.results,
      points: body.points.map((point) => ({
        id: point.id,
        status: 'sincronizado' as const,
        duplicate: false,
        pointId: uuid7(9500),
      })),
    },
  };
}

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

async function flushMicrotasks(rounds = 40): Promise<void> {
  for (let index = 0; index < rounds; index += 1) {
    await act(async () => {
      await Promise.resolve();
    });
  }
}

async function waitFor(
  predicate: () => boolean,
  message: string,
  rounds = 200,
): Promise<void> {
  for (let index = 0; index < rounds; index += 1) {
    if (predicate()) return;
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
  if (!predicate()) throw new Error(`Tiempo agotado esperando: ${message}`);
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

class FakeGpsProvider implements GpsProvider {
  permission: 'granted' | 'denied' = 'granted';
  started = false;
  startCalls = 0;
  stopCalls = 0;
  intervalSeconds = 0;
  listener: ((fix: RawGpsFix) => void) | null = null;
  currentFix: RawGpsFix | null = null;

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

function emptySyncResponse(): SyncResponse {
  return {
    serverTime: '2026-12-25T12:00:00.000Z',
    clockOffsetMs: 0,
    tripState: null,
    sheetRevision: null,
    results: {
      events: [],
      points: [],
      closeSignals: [],
      discardAcks: [],
    },
  };
}

function syncResponseWithSignal(
  body: SyncRequest,
  result: CloseSignalSyncResult,
): SyncResponse {
  return {
    serverTime: '2026-12-25T12:00:00.000Z',
    clockOffsetMs: 0,
    tripState: null,
    sheetRevision: null,
    results: {
      events: [],
      points: [],
      closeSignals: [result],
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

function closeSignalResult(
  overrides: Partial<CloseSignalSyncResult> = {},
): CloseSignalSyncResult {
  return {
    id: '01950000-0000-7000-8000-000000000901',
    status: 'aceptada',
    duplicate: false,
    reasonCode: 'corralon_probado_antes_de_compuerta',
    message: 'Señal recibida, el supervisor confirmará el cierre.',
    alertId: ALERT_ID,
    alertOpened: true,
    capturedAt: '2026-12-25T12:05:00.000Z',
    deviceCapturedAt: '2026-12-25T12:00:00.000Z',
    clockOffsetMs: 300_000,
    ...overrides,
  };
}

function makeApi(overrides: {
  getRouteSheet?: MobileApiClient['getRouteSheet'];
  sync?: MobileApiClient['sync'];
} = {}): MobileApiClient {
  return {
    getRouteSheet:
      overrides.getRouteSheet ??
      vi.fn(async () => makeRouteSheetResponse()),
    sync:
      overrides.sync ??
      vi.fn(async (_token: string, body: SyncRequest) => syncResponseWithSignal(
        body,
        closeSignalResult(),
      )),
    reportQueueStatus: vi.fn(async () => ({
      serverTime: '2026-12-25T12:00:00.000Z',
      tripState: null,
      sheetRevision: null,
      queueReport: { accepted: 0, rejected: [] },
    })),
  } as unknown as MobileApiClient;
}

function asignadoSheet(): MobileRouteSheet {
  const base = makeRouteSheet();
  return {
    ...base,
    trip: { ...base.trip, status: 'asignado' },
    canCaptureDeliveries: false,
    canCaptureGps: false,
    canSignalClose: false,
  };
}

function enCursoTripState(): NonNullable<SyncResponse['tripState']> {
  return {
    tripId: TRIP_ID,
    tripNumber: 42,
    status: 'en_curso',
    sheetState: 'activa',
    unitId: UNIT_ID,
    unitCode: 'U-01',
    operator: { id: OPERATOR_ID, fullName: 'Luis Ramírez' },
    canCaptureDeliveries: true,
    canCaptureGps: true,
    canSignalClose: true,
    sheetRevision: 'revision-en-curso-2',
  };
}

function cerradoTripState(): NonNullable<SyncResponse['tripState']> {
  return {
    tripId: TRIP_ID,
    tripNumber: 42,
    status: 'cerrado',
    sheetState: 'cerrada_solo_lectura',
    unitId: UNIT_ID,
    unitCode: 'U-01',
    operator: { id: OPERATOR_ID, fullName: 'Luis Ramírez' },
    canCaptureDeliveries: false,
    canCaptureGps: false,
    canSignalClose: false,
    sheetRevision: 'revision-cerrada-3',
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('REQ-08 montaje de MobileApp: backoff y controlador GPS', () => {
  it('reintenta automáticamente con backoff 15/30/60/300 s usando temporizador simulado', async () => {
    vi.useFakeTimers();
    const db = new LocalQueueDb(createNodeSqliteAdapter());
    await db.initialize();
    await seedPendingPoint(db);
    const sheet = asignadoSheet();
    const requests: SyncRequest[] = [];
    const sync = vi.fn(async (_token: string, body: SyncRequest): Promise<SyncResponse> => {
      requests.push(body);
      if (requests.length <= 4) {
        throw new MobileApiError(503, {
          code: 'INTERNAL_ERROR',
          message: 'Sin servicio.',
        });
      }
      return withSyncedPoints(emptySyncResponse(), body);
    });
    const api = makeApi({
      getRouteSheet: vi.fn(async () => makeRouteSheetResponse({ routeSheet: sheet })),
      sync,
    });
    const gpsProvider = new FakeGpsProvider();
    let renderer!: ReactTestRenderer;
    await act(async () => {
      renderer = create(
        <MobileApp
          db={db}
          api={api}
          secureStore={memorySecureStore()}
          online
          now={() => new Date('2026-12-25T12:00:00.000Z')}
          gpsProvider={gpsProvider}
        />,
      );
    });
    for (let attempt = 0; attempt < 80 && requests.length === 0; attempt += 1) {
      await flushMicrotasks(1);
    }
    expect(requests).toHaveLength(1);
    expect(gpsProvider.startCalls).toBe(0);

    const advance = async (ms: number) => {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(ms);
      });
      await flushMicrotasks(10);
    };

    await advance(14_999);
    expect(sync).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(sync).toHaveBeenCalledTimes(2);
    await advance(29_999);
    expect(sync).toHaveBeenCalledTimes(2);
    await advance(1);
    expect(sync).toHaveBeenCalledTimes(3);
    await advance(59_999);
    expect(sync).toHaveBeenCalledTimes(3);
    await advance(1);
    expect(sync).toHaveBeenCalledTimes(4);
    await advance(299_999);
    expect(sync).toHaveBeenCalledTimes(4);
    await advance(1);
    expect(sync).toHaveBeenCalledTimes(5);
    // Tras el éxito no quedan reintentos programados.
    await advance(600_000);
    expect(sync).toHaveBeenCalledTimes(5);
    expect(allText(renderer)).toContain('Hoja de ruta');

    act(() => {
      renderer.unmount();
    });
  });

  it('cancela el reintento automático con backoff al desmontar la app', async () => {
    vi.useFakeTimers();
    const db = new LocalQueueDb(createNodeSqliteAdapter());
    await db.initialize();
    await seedPendingPoint(db);
    const sync = vi.fn(async () => {
      throw new MobileApiError(503, { code: 'INTERNAL_ERROR', message: 'Sin servicio.' });
    });
    const api = makeApi({
      getRouteSheet: vi.fn(async () =>
        makeRouteSheetResponse({ routeSheet: asignadoSheet() }),
      ),
      sync,
    });
    let renderer!: ReactTestRenderer;
    await act(async () => {
      renderer = create(
        <MobileApp
          db={db}
          api={api}
          secureStore={memorySecureStore()}
          online
          now={() => new Date('2026-12-25T12:00:00.000Z')}
          gpsProvider={new FakeGpsProvider()}
        />,
      );
    });
    for (let attempt = 0; attempt < 80 && sync.mock.calls.length === 0; attempt += 1) {
      await flushMicrotasks(1);
    }
    expect(sync).toHaveBeenCalledTimes(1);
    act(() => {
      renderer.unmount();
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600_000);
    });
    await flushMicrotasks(10);
    expect(sync).toHaveBeenCalledTimes(1);
  });

  it('no programa reintentos si una sincronización en vuelo termina después de desmontar', async () => {
    vi.useFakeTimers();
    const db = new LocalQueueDb(createNodeSqliteAdapter());
    await db.initialize();
    await seedPendingPoint(db);
    const pending = deferred<SyncResponse>();
    const sync = vi.fn(async () => pending.promise);
    const api = makeApi({
      getRouteSheet: vi.fn(async () =>
        makeRouteSheetResponse({ routeSheet: asignadoSheet() }),
      ),
      sync,
    });
    let renderer!: ReactTestRenderer;
    await act(async () => {
      renderer = create(
        <MobileApp
          db={db}
          api={api}
          secureStore={memorySecureStore()}
          online
          now={() => new Date('2026-12-25T12:00:00.000Z')}
          gpsProvider={new FakeGpsProvider()}
        />,
      );
    });
    for (let attempt = 0; attempt < 80 && sync.mock.calls.length === 0; attempt += 1) {
      await flushMicrotasks(1);
    }
    expect(sync).toHaveBeenCalledTimes(1);
    act(() => {
      renderer.unmount();
    });
    await act(async () => {
      pending.reject(new MobileApiError(503, { code: 'INTERNAL_ERROR', message: 'Sin servicio.' }));
      await Promise.resolve();
    });
    await flushMicrotasks(20);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600_000);
    });
    await flushMicrotasks(10);
    expect(sync).toHaveBeenCalledTimes(1);
  });

  it('activa el GPS cuando el viaje pasa de asignado a en_curso', async () => {
    const db = new LocalQueueDb(createNodeSqliteAdapter());
    await db.initialize();
    await seedPendingPoint(db);
    const sheet = asignadoSheet();
    const syncDeferred = deferred<SyncResponse>();
    const api = makeApi({
      getRouteSheet: vi.fn(async () => makeRouteSheetResponse({ routeSheet: sheet })),
      sync: vi.fn(async (_token: string, body: SyncRequest) =>
        withSyncedPoints(await syncDeferred.promise, body),
      ),
    });
    const gpsProvider = new FakeGpsProvider();
    let renderer!: ReactTestRenderer;
    await act(async () => {
      renderer = create(
        <MobileApp
          db={db}
          api={api}
          secureStore={memorySecureStore()}
          online
          now={() => new Date('2026-12-25T12:00:00.000Z')}
          gpsProvider={gpsProvider}
        />,
      );
    });
    await waitFor(
      () => (api.sync as ReturnType<typeof vi.fn>).mock.calls.length > 0,
      'primer sync en curso con viaje asignado',
    );
    expect(gpsProvider.startCalls).toBe(0);

    await act(async () => {
      syncDeferred.resolve({
        ...emptySyncResponse(),
        tripState: enCursoTripState(),
        sheetRevision: 'revision-en-curso-2',
      });
    });
    await waitFor(
      () =>
        gpsProvider.startCalls === 1 &&
        gpsProvider.started &&
        allText(renderer).includes('Hoja de ruta') &&
        allText(renderer).includes('GPS activo'),
      'inicio del GPS al pasar a en_curso',
    );
    expect(gpsProvider.intervalSeconds).toBe(60);
    expect(allText(renderer)).toContain('en_curso');

    act(() => {
      renderer.unmount();
    });
  });

  it('detiene el GPS cuando el viaje deja de estar en_curso', async () => {
    const db = new LocalQueueDb(createNodeSqliteAdapter());
    await db.initialize();
    await seedPendingPoint(db);
    const syncDeferred = deferred<SyncResponse>();
    const api = makeApi({
      getRouteSheet: vi.fn(async () => makeRouteSheetResponse()),
      sync: vi.fn(async (_token: string, body: SyncRequest) =>
        withSyncedPoints(await syncDeferred.promise, body),
      ),
    });
    const gpsProvider = new FakeGpsProvider();
    let renderer!: ReactTestRenderer;
    await act(async () => {
      renderer = create(
        <MobileApp
          db={db}
          api={api}
          secureStore={memorySecureStore()}
          online
          now={() => new Date('2026-12-25T12:00:00.000Z')}
          gpsProvider={gpsProvider}
        />,
      );
    });
    await waitFor(() => gpsProvider.startCalls === 1, 'inicio inicial del GPS');
    expect(gpsProvider.started).toBe(true);

    await act(async () => {
      syncDeferred.resolve({
        ...emptySyncResponse(),
        tripState: cerradoTripState(),
        sheetRevision: 'revision-cerrada-3',
      });
    });
    await waitFor(
      () =>
        gpsProvider.stopCalls >= 1 &&
        !gpsProvider.started &&
        allText(renderer).includes('Hoja de ruta') &&
        allText(renderer).includes('GPS en pausa') &&
        allText(renderer).includes('Viaje cerrado'),
      'detención del GPS al cerrar el viaje',
    );

    act(() => {
      renderer.unmount();
    });
  });

  it('conserva la prohibición de ETA, alertas y OSRM en la app', () => {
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
    expect(source).not.toMatch(/\/osrm|OSRM_BASE|osrm-routed|\/api\/v1\/alerts/i);
    expect(source).not.toMatch(/calculateEta|computeEta|eta_seconds|etaMinutes/i);
    expect(source).not.toMatch(/\/api\/v1\/telemetry/);
  });
});

describe('REQ-09 montaje de MobileApp: cierre sugerido de encolado a resultado terminal', () => {
  it('confirma en línea, sincroniza y muestra el resultado en hoja y cola sin cerrar el viaje', async () => {
    const db = new LocalQueueDb(createNodeSqliteAdapter());
    await db.initialize();
    const routeSheet = makeRouteSheet();
    const syncBodies: SyncRequest[] = [];
    const sync = vi.fn(async (_token: string, body: SyncRequest): Promise<SyncResponse> => {
      syncBodies.push(body);
      const signal = body.closeSignals[0];
      if (!signal) return emptySyncResponse();
      return syncResponseWithSignal(
        body,
        closeSignalResult({ id: signal.id, status: 'aceptada' }),
      );
    });
    const api = makeApi({
      getRouteSheet: vi.fn(async () =>
        makeRouteSheetResponse({ routeSheet, pendingDiscardInstructions: [] }),
      ),
      sync,
    });
    let renderer!: ReactTestRenderer;
    await act(async () => {
      renderer = create(
        <MobileApp
          db={db}
          api={api}
          secureStore={memorySecureStore()}
          online
          now={() => new Date('2026-12-25T12:00:00.000Z')}
          gpsProvider={new FakeGpsProvider()}
        />,
      );
    });
    await waitFor(
      () =>
        allText(renderer).includes('Señalar regreso al corralón') &&
        allText(renderer).includes('Hoja de ruta'),
      'hoja lista para cierre sugerido',
    );
    act(() => {
      pressableByText(renderer, 'Señalar regreso al corralón').props.onPress();
    });
    expect(allText(renderer)).toContain('No cierra el viaje');
    await act(async () => {
      await pressableByText(renderer, 'Señalar regreso').props.onPress();
    });
    await waitFor(
      () => allText(renderer).includes('señal recibida, el supervisor confirmará el cierre'),
      'resultado terminal en hoja',
    );
    expect(syncBodies).toHaveLength(1);
    expect(syncBodies[0]!.closeSignals).toHaveLength(1);
    expect(syncBodies[0]!.closeSignals[0]).toMatchObject({
      tripId: TRIP_ID,
      capturedAt: '2026-12-25T12:00:00.000Z',
    });
    expect(syncBodies[0]!.events).toEqual([]);
    expect(syncBodies[0]!.points).toEqual([]);
    expect(await db.listQueueItems()).toEqual([]);
    expect(await loadCloseSignalResult(db, TRIP_ID)).toMatchObject({
      status: 'aceptada',
      alertOpened: true,
    });
    expect((await db.getRouteSheetCache())?.routeSheet.trip.status).toBe('en_curso');
    const sheetText = allText(renderer);
    expect(sheetText).toContain('el viaje sigue en curso');
    expect(sheetText.toLowerCase()).not.toContain('viaje cerrado');
    expect(sheetText).toContain('en_curso');

    act(() => {
      pressableByText(renderer, 'Cola y sincronización').props.onPress();
    });
    await waitFor(
      () => allText(renderer).includes('Cola y sincronización') && allText(renderer).includes('señal recibida'),
      'resultado terminal en cola',
    );
    const queueText = allText(renderer);
    expect(queueText).toContain('Cierre sugerido');
    expect(queueText).toContain('señal recibida');
    expect(queueText).not.toContain('Sin elementos en la cola.');
    expect(queueText.toLowerCase()).not.toContain('viaje cerrado');

    act(() => {
      renderer.unmount();
    });
  });

  it('conserva un error permanente de cierre sugerido y muestra el resultado terminal al reintentar', async () => {
    const db = new LocalQueueDb(createNodeSqliteAdapter());
    await db.initialize();
    const routeSheet = makeRouteSheet();
    const syncBodies: SyncRequest[] = [];
    const sync = vi.fn(async (_token: string, body: SyncRequest): Promise<SyncResponse> => {
      syncBodies.push(body);
      const signal = body.closeSignals[0];
      if (!signal) return emptySyncResponse();
      if (syncBodies.length === 1) {
        return syncResponseWithSignal(
          body,
          closeSignalResult({
            id: signal.id,
            status: 'error',
            reasonCode: null,
            message: 'La hora de captura de la señal está en el futuro.',
            alertId: null,
            alertOpened: null,
            capturedAt: null,
            deviceCapturedAt: null,
            clockOffsetMs: null,
            code: 'CLOSE_SIGNAL_TIME_IN_FUTURE',
          }),
        );
      }
      return syncResponseWithSignal(
        body,
        closeSignalResult({ id: signal.id, status: 'aceptada' }),
      );
    });
    const api = makeApi({
      getRouteSheet: vi.fn(async () =>
        makeRouteSheetResponse({ routeSheet, pendingDiscardInstructions: [] }),
      ),
      sync,
    });
    const gpsProvider = new FakeGpsProvider();
    gpsProvider.permission = 'denied';
    let renderer!: ReactTestRenderer;
    await act(async () => {
      renderer = create(
        <MobileApp
          db={db}
          api={api}
          secureStore={memorySecureStore()}
          online
          now={() => new Date('2026-12-25T12:00:00.000Z')}
          gpsProvider={gpsProvider}
        />,
      );
    });
    await waitFor(
      () => allText(renderer).includes('Señalar regreso al corralón'),
      'hoja lista para cierre con error',
    );
    act(() => {
      pressableByText(renderer, 'Señalar regreso al corralón').props.onPress();
    });
    await act(async () => {
      await pressableByText(renderer, 'Señalar regreso').props.onPress();
    });
    await waitFor(
      () =>
        allText(renderer).includes('error permanente · error, reintentar') &&
        allText(renderer).includes('CLOSE_SIGNAL_TIME_IN_FUTURE'),
      'error permanente visible en hoja',
    );
    expect(syncBodies).toHaveLength(1);
    const queued = await db.listQueueItems();
    expect(queued).toHaveLength(1);
    expect(queued[0]).toMatchObject({
      kind: 'close_signal',
      status: 'error',
      errorCode: 'CLOSE_SIGNAL_TIME_IN_FUTURE',
    });

    await act(async () => {
      await pressableByText(renderer, 'Reintentar').props.onPress();
    });
    await waitFor(
      () =>
        syncBodies.length === 2 &&
        allText(renderer).includes('señal recibida, el supervisor confirmará el cierre'),
      'resultado terminal tras reintentar error permanente',
    );
    expect(await db.listQueueItems()).toEqual([]);
    expect(await loadCloseSignalResult(db, TRIP_ID)).toMatchObject({
      status: 'aceptada',
    });
    expect(allText(renderer).toLowerCase()).not.toContain('viaje cerrado');

    act(() => {
      renderer.unmount();
    });
  });

  it('encola sin red, muestra el pendiente en hoja y cola, y al volver la red muestra el resultado terminal', async () => {
    const db = new LocalQueueDb(createNodeSqliteAdapter());
    await db.initialize();
    const routeSheet = makeRouteSheet();
    await db.saveRouteSheetCache({
      tripId: TRIP_ID,
      unitId: UNIT_ID,
      revision: 'revision-activa-1',
      routeSheet,
      downloadedAt: '2026-12-25T11:00:00.000Z',
    });
    const syncBodies: SyncRequest[] = [];
    const sync = vi.fn(async (_token: string, body: SyncRequest): Promise<SyncResponse> => {
      syncBodies.push(body);
      const signal = body.closeSignals[0];
      if (!signal) return emptySyncResponse();
      return syncResponseWithSignal(
        body,
        closeSignalResult({
          id: signal.id,
          status: 'no_procede',
          reasonCode: 'sin_prueba_corralon',
          message: 'Sin prueba de regreso al corralón.',
          alertId: null,
          alertOpened: false,
        }),
      );
    });
    const api = makeApi({
      getRouteSheet: vi.fn(async () =>
        makeRouteSheetResponse({ routeSheet, pendingDiscardInstructions: [] }),
      ),
      sync,
    });
    const renderApp = (online: boolean) => (
      <MobileApp
        db={db}
        api={api}
        secureStore={memorySecureStore()}
        online={online}
        now={() => new Date('2026-12-25T12:00:00.000Z')}
        gpsProvider={new FakeGpsProvider()}
      />
    );
    let renderer!: ReactTestRenderer;
    await act(async () => {
      renderer = create(renderApp(false));
    });
    await waitFor(
      () => allText(renderer).includes('Señalar regreso al corralón'),
      'hoja sin red',
    );
    act(() => {
      pressableByText(renderer, 'Señalar regreso al corralón').props.onPress();
    });
    await act(async () => {
      await pressableByText(renderer, 'Señalar regreso').props.onPress();
    });
    await waitFor(
      () =>
        allText(renderer).includes('Señal de cierre pendiente') &&
        allText(renderer).includes('en cola'),
      'señal pendiente en hoja',
    );
    expect(sync).not.toHaveBeenCalled();
    expect(await db.listQueueItems()).toHaveLength(1);
    expect(allText(renderer)).toContain('Cola y sincronización (1)');

    act(() => {
      pressableByText(renderer, 'Cola y sincronización').props.onPress();
    });
    await waitFor(
      () =>
        allText(renderer).includes('Cierre sugerido') &&
        allText(renderer).includes('en cola · se evaluará'),
      'señal pendiente en cola',
    );
    const pendingQueueText = allText(renderer);
    expect(pendingQueueText).not.toContain('Sin elementos en la cola.');
    expect(pendingQueueText.toLowerCase()).not.toContain('viaje cerrado');

    act(() => {
      pressableByText(renderer, 'Atrás').props.onPress();
    });
    await waitFor(
      () => allText(renderer).includes('Hoja de ruta'),
      'regreso a hoja',
    );

    await act(async () => {
      renderer.update(renderApp(true));
    });
    await waitFor(
      () => syncBodies.length === 1 && allText(renderer).includes('no procede'),
      'resultado terminal tras reconectar',
    );
    expect(syncBodies[0]!.closeSignals).toHaveLength(1);
    expect(syncBodies[0]!.closeSignals[0]!.tripId).toBe(TRIP_ID);
    expect(await db.listQueueItems()).toEqual([]);
    expect(await loadCloseSignalResult(db, TRIP_ID)).toMatchObject({
      status: 'no_procede',
      reasonCode: 'sin_prueba_corralon',
      alertOpened: false,
    });
    expect((await db.getRouteSheetCache())?.routeSheet.trip.status).toBe('en_curso');
    const sheetText = allText(renderer);
    expect(sheetText).toContain('no procede');
    expect(sheetText).toContain('Sin prueba de regreso al corralón');
    expect(sheetText).toContain('en_curso');
    expect(sheetText.toLowerCase()).not.toContain('viaje cerrado');

    act(() => {
      pressableByText(renderer, 'Cola y sincronización').props.onPress();
    });
    await waitFor(
      () =>
        allText(renderer).includes('Cierre sugerido') &&
        allText(renderer).includes('no procede'),
      'resultado terminal en cola tras reconectar',
    );
    const queueText = allText(renderer);
    expect(queueText).not.toContain('Sin elementos en la cola.');
    expect(queueText).toContain('Sin prueba de regreso al corralón');
    expect(queueText.toLowerCase()).not.toContain('viaje cerrado');

    act(() => {
      renderer.unmount();
    });
  });
});
