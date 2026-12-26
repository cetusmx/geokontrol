import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import type { CloseSignalSyncResult, SyncRequest, SyncResponse } from '@geokontrol/core';
import { MobileApiClient, MobileApiError } from '../src/api/client.js';
import { CloseSignalPanel } from '../src/components/CloseSignalPanel.js';
import { QueueScreen } from '../src/components/QueueScreen.js';
import { RouteSheetScreen } from '../src/components/RouteSheetScreen.js';
import {
  enqueueCloseSignalLocally,
  loadCloseSignalResult,
} from '../src/logic/closeSignal.js';
import { retryDeliveryQueueItem, syncDeliveryQueue } from '../src/logic/sync.js';
import { LocalQueueDb, type QueueCounts, type StorageUsage } from '../src/storage/localDb.js';
import type { MobileSecureStore } from '../src/storage/secureStore.js';
import { createNodeSqliteAdapter, makeRouteSheet, textOf } from './fixtures.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const TRIP_ID = '01950000-0000-7000-8000-000000000042';
const UNIT_ID = '01950000-0000-7000-8000-000000000101';
const SIGNAL_ID = '01950000-0000-7000-8000-000000000901';
const ALERT_ID = '01950000-0000-7000-8000-000000000902';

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

function closeSignalResult(
  overrides: Partial<CloseSignalSyncResult> = {},
): CloseSignalSyncResult {
  return {
    id: SIGNAL_ID,
    status: 'aceptada',
    duplicate: false,
    reasonCode: 'corralon_probado_antes_de_compuerta',
    message: 'Señal recibida, el supervisor confirmará el cierre.',
    alertId: ALERT_ID,
    alertOpened: true,
    capturedAt: '2026-12-25T11:55:00.000Z',
    deviceCapturedAt: '2026-12-25T10:00:00.000Z',
    clockOffsetMs: 300_000,
    ...overrides,
  };
}

function responseWithSignals(
  body: SyncRequest,
  closeSignals: CloseSignalSyncResult[],
): SyncResponse {
  return {
    serverTime: '2026-12-25T12:00:00.000Z',
    clockOffsetMs: 0,
    tripState: null,
    sheetRevision: null,
    results: {
      events: [],
      points: [],
      closeSignals,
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

async function seedOfflineSignal(db: LocalQueueDb) {
  await db.saveRouteSheetCache({
    tripId: TRIP_ID,
    unitId: UNIT_ID,
    revision: 'rev-1',
    routeSheet: makeRouteSheet(),
    downloadedAt: '2026-12-25T10:00:00.000Z',
  });
  return enqueueCloseSignalLocally(db, {
    tripId: TRIP_ID,
    unitId: UNIT_ID,
    now: new Date('2026-12-25T10:00:00.000Z'),
    generateId: async () => SIGNAL_ID,
  });
}

describe('E03-S5 mobile cierre sugerido', () => {
  it('enqueues one offline close_signal with UUIDv7 and raw time without duplicating on double tap', async () => {
    const db = new LocalQueueDb(createNodeSqliteAdapter());
    await db.initialize();
    const first = await enqueueCloseSignalLocally(db, {
      tripId: TRIP_ID,
      unitId: UNIT_ID,
      now: new Date('2026-12-25T10:00:00.000Z'),
      generateId: async () => SIGNAL_ID,
    });
    expect(first).toEqual({ saved: true, id: SIGNAL_ID, duplicate: false });
    const second = await enqueueCloseSignalLocally(db, {
      tripId: TRIP_ID,
      unitId: UNIT_ID,
      now: new Date('2026-12-25T10:01:00.000Z'),
      generateId: async () => '01950000-0000-7000-8000-000000000999',
    });
    expect(second).toEqual({ saved: true, id: SIGNAL_ID, duplicate: true });
    const items = await db.listQueueItems();
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      id: SIGNAL_ID,
      kind: 'close_signal',
      tripId: TRIP_ID,
      unitId: UNIT_ID,
      status: 'pendiente',
      capturedAt: '2026-12-25T10:00:00.000Z',
    });
    expect(JSON.parse(items[0]!.payloadJson)).toEqual({
      id: SIGNAL_ID,
      tripId: TRIP_ID,
      capturedAt: '2026-12-25T10:00:00.000Z',
    });
    expect((await db.getQueueCounts()).byType.closeSignals).toBe(1);

    const concurrentDb = new LocalQueueDb(createNodeSqliteAdapter());
    await concurrentDb.initialize();
    let generated = 0;
    const [firstConcurrent, secondConcurrent] = await Promise.all([
      enqueueCloseSignalLocally(concurrentDb, {
        tripId: TRIP_ID,
        unitId: UNIT_ID,
        now: new Date('2026-12-25T10:00:00.000Z'),
        generateId: async () => {
          generated += 1;
          return generated === 1 ? SIGNAL_ID : '01950000-0000-7000-8000-000000000998';
        },
      }),
      enqueueCloseSignalLocally(concurrentDb, {
        tripId: TRIP_ID,
        unitId: UNIT_ID,
        now: new Date('2026-12-25T10:00:01.000Z'),
        generateId: async () => {
          generated += 1;
          return generated === 1 ? SIGNAL_ID : '01950000-0000-7000-8000-000000000999';
        },
      }),
    ]);
    expect([firstConcurrent.duplicate, secondConcurrent.duplicate].sort()).toEqual([
      false,
      true,
    ]);
    expect(firstConcurrent.id).toBe(secondConcurrent.id);
    expect(await concurrentDb.listQueueItems()).toHaveLength(1);
  });

  it('sends closeSignals in sync, stores accepted and no_procede results, and keeps errors for retry', async () => {
    const db = new LocalQueueDb(createNodeSqliteAdapter());
    await db.initialize();
    await seedOfflineSignal(db);
    const accepted = closeSignalResult();
    const calls: SyncRequest[] = [];
    const api = {
      sync: vi.fn(async (_token: string, body: SyncRequest) => {
        calls.push(body);
        return responseWithSignals(body, [accepted]);
      }),
      reportQueueStatus: vi.fn(async () => ({
        serverTime: '2026-12-25T12:00:00.000Z',
        tripState: null,
        sheetRevision: null,
      })),
    } as unknown as MobileApiClient;
    const outcome = await syncDeliveryQueue({
      db,
      api,
      secureStore: memorySecureStore(),
      now: () => new Date('2026-12-25T12:05:00.000Z'),
      online: true,
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.closeSignals).toEqual([
      { id: SIGNAL_ID, tripId: TRIP_ID, capturedAt: '2026-12-25T10:00:00.000Z' },
    ]);
    expect(outcome.synced).toContain(SIGNAL_ID);
    expect(outcome.acks).toEqual([
      { id: SIGNAL_ID, kind: 'close_signal', syncedAt: '2026-12-25T12:00:00.000Z' },
    ]);
    expect(outcome.closeSignalResultsById[SIGNAL_ID]?.status).toBe('aceptada');
    expect(await db.listQueueItems()).toEqual([]);
    expect(await loadCloseSignalResult(db, TRIP_ID)).toMatchObject({
      status: 'aceptada',
      alertId: ALERT_ID,
      alertOpened: true,
      capturedAt: '2026-12-25T11:55:00.000Z',
      deviceCapturedAt: '2026-12-25T10:00:00.000Z',
      clockOffsetMs: 300_000,
    });

    // no_procede: terminal para la cola local, conserva el último resultado.
    await enqueueCloseSignalLocally(db, {
      tripId: TRIP_ID,
      unitId: UNIT_ID,
      now: new Date('2026-12-25T10:10:00.000Z'),
      generateId: async () => SIGNAL_ID,
    });
    expect(await loadCloseSignalResult(db, TRIP_ID)).toBeNull();
    expect(await db.getQueueItem(SIGNAL_ID)).toMatchObject({ status: 'pendiente' });
    const noProceed: CloseSignalSyncResult = closeSignalResult({
      status: 'no_procede',
      reasonCode: 'trip_no_en_curso',
      message: 'Viaje ya no está en curso.',
      alertId: null,
      alertOpened: false,
      capturedAt: '2026-12-25T10:20:00.000Z',
      deviceCapturedAt: '2026-12-25T10:10:00.000Z',
      clockOffsetMs: 0,
    });
    const noProceedApi = {
      sync: vi.fn(async (_token: string, body: SyncRequest) =>
        responseWithSignals(body, [noProceed]),
      ),
      reportQueueStatus: vi.fn(async () => ({
        serverTime: '2026-12-25T12:00:00.000Z',
        tripState: null,
        sheetRevision: null,
      })),
    } as unknown as MobileApiClient;
    const noProceedOutcome = await syncDeliveryQueue({
      db,
      api: noProceedApi,
      secureStore: memorySecureStore(),
      now: () => new Date('2026-12-25T12:10:00.000Z'),
      online: true,
    });
    expect(noProceedOutcome.synced).not.toContain(SIGNAL_ID);
    expect(await db.listQueueItems()).toEqual([]);
    expect(await loadCloseSignalResult(db, TRIP_ID)).toMatchObject({
      status: 'no_procede',
      reasonCode: 'trip_no_en_curso',
      alertId: null,
      alertOpened: false,
    });

    // Error de ítem: se conserva en cola como error con motivo y Reintentar.
    await enqueueCloseSignalLocally(db, {
      tripId: TRIP_ID,
      unitId: UNIT_ID,
      now: new Date('2026-12-25T10:15:00.000Z'),
      generateId: async () => SIGNAL_ID,
    });
    const futureError: CloseSignalSyncResult = closeSignalResult({
      status: 'error',
      reasonCode: null,
      message: 'La hora de captura de la señal está en el futuro.',
      alertId: null,
      alertOpened: null,
      capturedAt: null,
      deviceCapturedAt: null,
      clockOffsetMs: null,
      code: 'CLOSE_SIGNAL_TIME_IN_FUTURE',
    });
    const errorApi = {
      sync: vi.fn(async (_token: string, body: SyncRequest) =>
        responseWithSignals(body, [futureError]),
      ),
      reportQueueStatus: vi.fn(async () => ({
        serverTime: '2026-12-25T12:00:00.000Z',
        tripState: null,
        sheetRevision: null,
      })),
    } as unknown as MobileApiClient;
    await syncDeliveryQueue({
      db,
      api: errorApi,
      secureStore: memorySecureStore(),
      now: () => new Date('2026-12-25T12:15:00.000Z'),
      online: true,
    });
    expect(await db.getQueueItem(SIGNAL_ID)).toMatchObject({
      status: 'error',
      errorCode: 'CLOSE_SIGNAL_TIME_IN_FUTURE',
      errorMessage: 'La hora de captura de la señal está en el futuro.',
    });

    const retryApi = {
      sync: vi.fn(async (_token: string, body: SyncRequest) =>
        responseWithSignals(body, [closeSignalResult()]),
      ),
      reportQueueStatus: vi.fn(async () => ({
        serverTime: '2026-12-25T12:00:00.000Z',
        tripState: null,
        sheetRevision: null,
      })),
    } as unknown as MobileApiClient;
    await retryDeliveryQueueItem(
      {
        db,
        api: retryApi,
        secureStore: memorySecureStore(),
        now: () => new Date('2026-12-25T12:20:00.000Z'),
        online: true,
      },
      SIGNAL_ID,
    );
    expect(await db.listQueueItems()).toEqual([]);
  });

  it('keeps the signal queued and the sheet untouched on 426 APP_UPDATE_REQUIRED', async () => {
    const db = new LocalQueueDb(createNodeSqliteAdapter());
    await db.initialize();
    await seedOfflineSignal(db);
    const api = {
      sync: vi.fn(async () => {
        throw new MobileApiError(426, {
          code: 'APP_UPDATE_REQUIRED',
          message: 'Actualiza la app.',
          minVersion: '2.0.0',
          minBuild: 10,
        });
      }),
      reportQueueStatus: vi.fn(),
    } as unknown as MobileApiClient;
    const outcome = await syncDeliveryQueue({
      db,
      api,
      secureStore: memorySecureStore(),
      now: () => new Date('2026-12-25T12:00:00.000Z'),
      online: true,
    });
    expect(outcome.updateRequired).toEqual({ minVersion: '2.0.0', minBuild: 10 });
    expect(await db.getQueueItem(SIGNAL_ID)).toMatchObject({ status: 'pendiente' });
    expect(await db.getRouteSheetCache()).not.toBeNull();
  });

  it('renders the action only for en_curso and explains confirmation without closing the trip', async () => {
    const onSignal = vi.fn(async () => ({ saved: true }));
    const renderer = render(
      <CloseSignalPanel
        tripStatus="en_curso"
        canSignalClose
        pending={null}
        result={null}
        onSignal={onSignal}
        onRetry={() => {}}
      />,
    );
    expect(allText(renderer)).toContain('Señalar regreso al corralón');
    act(() => {
      pressableByText(renderer, 'Señalar regreso al corralón').props.onPress();
    });
    const confirmingText = allText(renderer);
    expect(confirmingText).toContain(
      'No cierra el viaje; el cierre lo confirma el supervisor en Geokontrol.',
    );
    expect(confirmingText).toContain(
      'Solo aplica con el viaje en curso y si la telemetría prueba que la unidad está en el corralón.',
    );
    act(() => {
      pressableByText(renderer, 'Cancelar').props.onPress();
    });
    expect(allText(renderer)).not.toContain('No cierra el viaje;');
    act(() => {
      pressableByText(renderer, 'Señalar regreso al corralón').props.onPress();
    });
    await act(async () => {
      await pressableByText(renderer, 'Señalar regreso').props.onPress();
    });
    expect(onSignal).toHaveBeenCalledTimes(1);

    const failedSave = render(
      <CloseSignalPanel
        tripStatus="en_curso"
        canSignalClose
        pending={null}
        result={null}
        onSignal={async () => ({
          saved: false,
          errorMessage: 'Sin espacio local para guardar la señal.',
        })}
        onRetry={() => {}}
      />,
    );
    act(() => {
      pressableByText(failedSave, 'Señalar regreso al corralón').props.onPress();
    });
    await act(async () => {
      await pressableByText(failedSave, 'Señalar regreso').props.onPress();
    });
    expect(allText(failedSave)).toContain('Sin espacio local para guardar la señal.');
    expect(allText(failedSave)).toContain('No cierra el viaje;');

    const rejectedSave = render(
      <CloseSignalPanel
        tripStatus="en_curso"
        canSignalClose
        pending={null}
        result={null}
        onSignal={async () => {
          throw new Error('Fallo de almacenamiento');
        }}
        onRetry={() => {}}
      />,
    );
    act(() => {
      pressableByText(rejectedSave, 'Señalar regreso al corralón').props.onPress();
    });
    await act(async () => {
      await pressableByText(rejectedSave, 'Señalar regreso').props.onPress();
    });
    expect(allText(rejectedSave)).toContain('Fallo de almacenamiento');

    const assigned = render(
      <CloseSignalPanel
        tripStatus="asignado"
        canSignalClose={false}
        pending={null}
        result={null}
        onSignal={onSignal}
        onRetry={() => {}}
      />,
    );
    expect(allText(assigned)).toContain('El viaje aún no está en curso.');
    const closed = render(
      <CloseSignalPanel
        tripStatus="cerrado"
        canSignalClose={false}
        pending={null}
        result={null}
        onSignal={onSignal}
        onRetry={() => {}}
      />,
    );
    expect(allText(closed)).toContain('El viaje ya está cerrado.');
  });

  it('renders en cola, señal recibida, no procede with each reason, and error reintentar without "viaje cerrado"', async () => {
    const onRetry = vi.fn();
    const queued = render(
      <CloseSignalPanel
        tripStatus="en_curso"
        canSignalClose
        pending={{
          id: SIGNAL_ID,
          capturedAt: '2026-12-25T10:00:00.000Z',
          status: 'pendiente',
        }}
        result={null}
        onSignal={async () => ({ saved: true })}
        onRetry={onRetry}
      />,
    );
    const queuedText = allText(queued);
    expect(queuedText).toContain('en cola');
    expect(queuedText).toContain('Señal de cierre pendiente');
    expect(queuedText).toContain('UUIDv7: ' + SIGNAL_ID);
    expect(queuedText).toContain('Capturada: 2026-12-25T10:00:00.000Z');
    expect(
      pressables(queued).find((node) => textOf(node.props.children).includes('Señal de cierre pendiente'))
        ?.props.disabled,
    ).toBe(true);

    const accepted = render(
      <CloseSignalPanel
        tripStatus="en_curso"
        canSignalClose
        pending={null}
        result={closeSignalResult()}
        onSignal={async () => ({ saved: true })}
        onRetry={onRetry}
      />,
    );
    const acceptedText = allText(accepted);
    expect(acceptedText).toContain('señal recibida, el supervisor confirmará el cierre');
    expect(acceptedText).toContain('el viaje sigue en curso');
    expect(acceptedText.toLowerCase()).not.toContain('viaje cerrado');

    const reasons: Array<[string, string]> = [
      ['trip_no_en_curso', 'Viaje ya no está en curso.'],
      ['trip_no_publicado', 'Viaje no publicado en este teléfono.'],
      [
        'sin_prueba_corralon',
        'Sin prueba de corralón/telemetría: la telemetría preferida de E05 no prueba que la unidad esté en el corralón a esa hora.',
      ],
      [
        'en_o_despues_de_compuerta',
        'La señal ocurrió en o después de la compuerta: no se abre cierre_sugerido y el cierre sigue el camino de E05.',
      ],
    ];
    for (const [reasonCode, message] of reasons) {
      const noProceed = render(
        <CloseSignalPanel
          tripStatus="en_curso"
          canSignalClose
          pending={null}
          result={closeSignalResult({
            status: 'no_procede',
            reasonCode: reasonCode as CloseSignalSyncResult['reasonCode'],
            alertId: null,
            alertOpened: false,
            message,
          })}
          onSignal={async () => ({ saved: true })}
          onRetry={onRetry}
        />,
      );
      const text = allText(noProceed);
      expect(text).toContain('no procede');
      expect(text).toContain(message);
      expect(text.toLowerCase()).not.toContain('viaje cerrado');
    }

    const errored = render(
      <CloseSignalPanel
        tripStatus="en_curso"
        canSignalClose
        pending={{
          id: SIGNAL_ID,
          capturedAt: '2026-12-25T10:00:00.000Z',
          status: 'error',
          errorMessage: 'La señal será evaluada al reintentar.',
        }}
        result={null}
        onSignal={async () => ({ saved: true })}
        onRetry={onRetry}
      />,
    );
    expect(allText(errored)).toContain('error, reintentar');
    expect(allText(errored)).toContain('La señal será evaluada al reintentar.');
    act(() => {
      pressableByText(errored, 'Reintentar').props.onPress();
    });
    expect(onRetry).toHaveBeenCalledWith(SIGNAL_ID);

    const sheet = render(
      <RouteSheetScreen
        routeSheet={makeRouteSheet()}
        sheetRevision="revision-activa-1"
        online={false}
        counts={{ ...COUNTS, total: 1, pending: 1, byType: { deliveries: 0, points: 0, closeSignals: 1 } }}
        storage={STORAGE}
        updateRequired={null}
        onOpenQueue={() => {}}
        closeSignalPending={{
          id: SIGNAL_ID,
          capturedAt: '2026-12-25T10:00:00.000Z',
          status: 'pendiente',
        }}
        onSignalClose={async () => ({ saved: true })}
        onRetryCloseSignal={onRetry}
      />,
    );
    expect(allText(sheet)).toContain('Cierre sugerido');
    expect(allText(sheet)).toContain('Señal de cierre pendiente');

    const queue = render(
      <QueueScreen
        online={false}
        counts={COUNTS}
        storage={STORAGE}
        items={[]}
        onBack={() => {}}
        closeSignalResult={closeSignalResult({
          status: 'no_procede',
          reasonCode: 'trip_no_en_curso',
          alertId: null,
          alertOpened: false,
          message: 'Viaje ya no está en curso.',
        })}
      />,
    );
    expect(allText(queue)).toContain('no procede');
    expect(allText(queue)).toContain('Viaje ya no está en curso.');
    expect(allText(queue)).not.toContain('Sin elementos en la cola.');
    expect(allText(queue).toLowerCase()).not.toContain('viaje cerrado');
  });
});
