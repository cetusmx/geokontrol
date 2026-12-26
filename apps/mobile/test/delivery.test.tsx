import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import type { MobileRouteSheet, MobileStopOrder, SyncRequest, SyncResponse } from '@geokontrol/core';
import { MobileApiClient, MobileApiError, MobileNetworkError } from '../src/api/client.js';
import { DeliveryCaptureSheet } from '../src/components/DeliveryCaptureSheet.js';
import { ImmutableEventCard } from '../src/components/ImmutableEventCard.js';
import { RouteSheetScreen } from '../src/components/RouteSheetScreen.js';
import { SignaturePad } from '../src/components/SignaturePad.js';
import {
  buildCapturedDelivery,
  createEmptyDraft,
  validateCaptureDraft,
} from '../src/logic/capture.js';
import { saveCapturedDeliveryLocally, syncDeliveryQueue, retryDeliveryQueueItem } from '../src/logic/sync.js';
import { generateUuidV7 } from '../src/logic/uuidv7.js';
import { LocalQueueDb, type QueueCounts, type StorageUsage } from '../src/storage/localDb.js';
import type { MobileSecureStore } from '../src/storage/secureStore.js';
import { createNodeSqliteAdapter, makeRouteSheet, textOf } from './fixtures.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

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

function inputByTestId(renderer: ReactTestRenderer, testId: string): ReactTestInstance {
  return renderer.root.find(
    (node) => node.type === 'TextInput' && node.props.testID === testId,
  );
}

function drawSignature(renderer: ReactTestRenderer) {
  const pad = () =>
    renderer.root.find(
      (node) => node.type === 'View' && node.props.testID === 'signature-pad',
    );
  act(() => {
    pad().props.onResponderGrant({ nativeEvent: { locationX: 10, locationY: 20 } });
  });
  act(() => {
    pad().props.onResponderMove({ nativeEvent: { locationX: 30, locationY: 40 } });
  });
  act(() => {
    pad().props.onResponderRelease({ nativeEvent: { locationX: 30, locationY: 40 } });
  });
}

function makeStop(): MobileRouteSheet['stops'][number] {
  const routeSheet = makeRouteSheet();
  return {
    ...routeSheet.stops[0]!,
    orders: [
      routeSheet.stops[0]!.orders[0]!,
      {
        ...routeSheet.stops[0]!.orders[0]!,
        id: '01950000-0000-7000-8000-000000000502',
        erpFolio: 'ERP-10483',
      },
      {
        ...routeSheet.stops[0]!.orders[0]!,
        id: '01950000-0000-7000-8000-000000000503',
        erpFolio: 'ERP-10484',
      },
    ],
  };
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

describe('E03-S2 mobile capture, immutable event and no-signature states', () => {
  it('generates UUIDv7 identifiers with expo-crypto', async () => {
    const now = new Date('2026-12-25T16:08:00.000Z');
    const first = await generateUuidV7(now);
    const second = await generateUuidV7(now);
    expect(first).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    expect(first).not.toBe(second);
    const timestampHex = Math.floor(now.getTime()).toString(16).padStart(12, '0');
    expect(first.replace(/-/g, '').slice(0, 12)).toBe(timestampHex);
  });

  it('blocks save without signature/name, edits before save and captures shared signature per order', async () => {
    const stop = makeStop();
    stop.orders[2] = { ...stop.orders[2]!, status: 'cancelado' };
    const primary = stop.orders[0]!;
    const onSave = vi.fn(async () => ({ saved: true }));
    const onCancel = vi.fn();
    const fixedNow = new Date('2026-12-25T16:08:00.000Z');
    const renderer = render(
      <DeliveryCaptureSheet
        tripId="01950000-0000-7000-8000-000000000042"
        stop={stop}
        order={primary}
        onSave={onSave}
        onCancel={onCancel}
        now={() => fixedNow}
      />,
    );

    expect(allText(renderer)).toContain('Entrega · ERP-10482');
    expect(allText(renderer)).toContain('Firma vacía');
    expect(allText(renderer)).toContain(
      'Falta la firma del cliente y el nombre de quien recibe.',
    );
    expect(
      renderer.root.find((node) => node.props.testID === 'save-delivery-button').props.disabled,
    ).toBe(true);

    act(() => {
      inputByTestId(renderer, 'recipient-name-input').props.onChangeText('Ana Torres');
    });
    expect(allText(renderer)).toContain('Falta la firma del cliente.');
    expect(
      renderer.root.find((node) => node.props.testID === 'save-delivery-button').props.disabled,
    ).toBe(true);

    drawSignature(renderer);
    expect(allText(renderer)).toContain('Firma capturada');
    expect(
      renderer.root.find((node) => node.props.testID === 'save-delivery-button').props.disabled,
    ).toBe(false);

    act(() => {
      pressableByText(renderer, 'Borrar firma').props.onPress();
    });
    expect(allText(renderer)).toContain('Firma vacía');
    expect(allText(renderer)).toContain('Falta la firma del cliente.');

    drawSignature(renderer);
    act(() => {
      inputByTestId(renderer, 'recipient-role-input').props.onChangeText('Encargada de obra');
    });
    act(() => {
      inputByTestId(renderer, 'recipient-note-input').props.onChangeText('Recibió en obra');
    });
    act(() => {
      inputByTestId(renderer, 'missing-items-note-input').props.onChangeText(
        'Faltó 1 bulto de cemento',
      );
    });
    expect(allText(renderer)).toContain('Firma compartida en la parada');
    expect(allText(renderer)).not.toContain(
      'Aplicar la misma firma y datos de recepción a ERP-10484',
    );
    act(() => {
      renderer.root
        .find((node) => node.props.testID === `share-order-${stop.orders[1]!.id}`)
        .props.onPress();
    });
    expect(allText(renderer)).toContain(
      'Aplicar la misma firma y datos de recepción a ERP-10483',
    );
    act(() => {
      inputByTestId(renderer, `shared-missing-note-${stop.orders[1]!.id}`).props.onChangeText(
        'Falta 1 caja',
      );
    });
    expect(allText(renderer)).toContain(
      'Se guardará un evento por cada pedido seleccionado; cada pedido conserva su propio evento, UUIDv7 y hora de captura.',
    );
    expect(allText(renderer)).toContain(
      'Al guardar, la firma, el nombre, el rol o parentesco y la nota de faltantes quedan inmutables',
    );

    await act(async () => {
      await pressableByText(renderer, 'Guardar entrega').props.onPress();
    });
    expect(onSave).toHaveBeenCalledTimes(1);
    const [bundle] = onSave.mock.calls[0] as unknown as [
      Awaited<ReturnType<typeof buildCapturedDelivery>>,
    ];
    expect(bundle.signature.id).toMatch(/-7[0-9a-f-]{1,}/);
    expect(bundle.events).toHaveLength(2);
    expect(bundle.events[0]!.orderId).toBe(primary.id);
    expect(bundle.events[1]!.orderId).toBe(stop.orders[1]!.id);
    expect(bundle.events[0]!.id).not.toBe(bundle.events[1]!.id);
    expect(bundle.events[0]!.signatureId).toBe(bundle.signatureId);
    expect(bundle.events[1]!.signatureId).toBe(bundle.signatureId);
    expect(bundle.events[0]).toMatchObject({
      channel: 'campo',
      evidenceType: 'firma',
      recipientName: 'Ana Torres',
      recipientRole: 'Encargada de obra',
      recipientNote: 'Recibió en obra',
      missingItemsNote: 'Faltó 1 bulto de cemento',
      occurredAt: fixedNow.toISOString(),
    });
    expect(bundle.events[1]).toMatchObject({
      channel: 'campo',
      evidenceType: 'firma',
      recipientName: 'Ana Torres',
      recipientRole: 'Encargada de obra',
      recipientNote: 'Recibió en obra',
      missingItemsNote: 'Falta 1 caja',
    });
    expect(bundle.events.some((event) => event.orderId === stop.orders[2]!.id)).toBe(false);
  });

  it('supports the no-signature state without creating an event or substitute note', () => {
    const stop = makeStop();
    const onSave = vi.fn(async () => ({ saved: true }));
    const onCancel = vi.fn();
    const renderer = render(
      <DeliveryCaptureSheet
        tripId="01950000-0000-7000-8000-000000000042"
        stop={stop}
        order={stop.orders[0]!}
        onSave={onSave}
        onCancel={onCancel}
      />,
    );
    act(() => {
      inputByTestId(renderer, 'missing-items-note-input').props.onChangeText('No debe guardarse');
    });
    act(() => {
      pressableByText(renderer, 'El cliente no firma').props.onPress();
    });
    const text = allText(renderer);
    expect(text).toContain('Sin firma');
    expect(text).toContain('El cliente no firmó este pedido');
    expect(text).toContain('Sin firma no se guarda evento de entrega para este pedido.');
    expect(text).not.toContain('Guardar entrega');
    expect(text).not.toContain('Nota de faltantes');
    expect(onSave).not.toHaveBeenCalled();
    act(() => {
      pressableByText(renderer, 'Volver a la captura').props.onPress();
    });
    expect(allText(renderer)).toContain('Guardar entrega');
    expect(inputByTestId(renderer, 'missing-items-note-input').props.value).toBe(
      'No debe guardarse',
    );
    act(() => {
      pressableByText(renderer, 'El cliente no firma').props.onPress();
    });
    act(() => {
      pressableByText(renderer, 'Continuar sin evento').props.onPress();
    });
    expect(onCancel).toHaveBeenCalledTimes(1);

    const draft = createEmptyDraft([{ orderId: stop.orders[1]!.id, erpFolio: 'ERP-10483' }]);
    draft.missingItemsNote = 'No guardar sin firma';
    expect(validateCaptureDraft(draft)).toMatchObject({
      hasSignature: false,
      canSave: false,
      missingReason: 'Falta la firma del cliente y el nombre de quien recibe.',
    });
    draft.strokes = [
      [
        [10, 20],
        [10, 20],
      ],
    ];
    draft.recipientName = 'Ana Torres';
    expect(validateCaptureDraft(draft)).toMatchObject({
      hasSignature: false,
      canSave: false,
      missingReason: 'Falta la firma del cliente.',
    });
  });

  it('renders the signature pad with a bounded viewBox and clear action', () => {
    const onChange = vi.fn();
    const renderer = render(
      <SignaturePad
        strokes={[]}
        viewBoxWidth={1000}
        viewBoxHeight={400}
        onChange={onChange}
      />,
    );
    drawSignature(renderer);
    expect(onChange).toHaveBeenCalled();
    const last = onChange.mock.calls[onChange.mock.calls.length - 1]![0] as Array<
      Array<[number, number]>
    >;
    expect(last).toHaveLength(1);
    expect(last[0]).toEqual([
      [10, 20],
      [30, 40],
    ]);

    const scaledOnChange = vi.fn();
    const scaled = render(
      <SignaturePad
        strokes={[]}
        viewBoxWidth={1000}
        viewBoxHeight={400}
        onChange={scaledOnChange}
      />,
    );
    const pad = () =>
      scaled.root.find(
        (node) => node.type === 'View' && node.props.testID === 'signature-pad',
      );
    act(() => {
      pad().props.onLayout({
        nativeEvent: { layout: { width: 300, height: 160 } },
      });
    });
    act(() => {
      pad().props.onResponderGrant({ nativeEvent: { locationX: 150, locationY: 80 } });
    });
    act(() => {
      pad().props.onResponderMove({ nativeEvent: { locationX: 400, locationY: 500 } });
    });
    act(() => {
      pad().props.onResponderRelease({ nativeEvent: { locationX: 400, locationY: 500 } });
    });
    const scaledLast = scaledOnChange.mock.calls[scaledOnChange.mock.calls.length - 1]![0] as Array<
      Array<[number, number]>
    >;
    expect(scaledLast[0]![0]).toEqual([500, 200]);
    expect(scaledLast[0]![1]).toEqual([1000, 400]);
  });

  it('shows the immutable event card without edit/delete actions and retries errors', () => {
    const onBack = vi.fn();
    const onRetry = vi.fn();
    const now = new Date('2026-12-25T16:08:00.000Z');
    const view = {
      event: {
        id: '01950000-0000-7000-8000-000000000901',
        orderId: '01950000-0000-7000-8000-000000000501',
        tripId: '01950000-0000-7000-8000-000000000042',
        signatureId: '01950000-0000-7000-8000-000000000902',
        occurredAt: now.toISOString(),
        channel: 'campo' as const,
        evidenceType: 'firma' as const,
        recipientName: 'Ana Torres',
        recipientRole: null,
        recipientNote: null,
        missingItemsNote: 'Faltó 1 bulto',
      },
      erpFolio: 'ERP-10482',
      signature: {
        viewBoxWidth: 1000,
        viewBoxHeight: 400,
        strokes: [
          [
            [10, 20],
            [30, 40],
          ],
        ] as Array<Array<[number, number]>>,
      },
      status: 'error' as const,
      errorMessage: 'Este pedido ya tiene evento de entrega.',
    };
    const renderer = render(
      <ImmutableEventCard view={view} onBack={onBack} onRetry={onRetry} />,
    );
    const text = allText(renderer);
    expect(text).toContain('Evento de entrega · ERP-10482');
    expect(text).toContain('Ana Torres');
    expect(text).toContain('sin dato');
    expect(text).toContain('Faltó 1 bulto');
    expect(text).toContain('Canal');
    expect(text).toContain('campo');
    expect(text).toContain('Tipo de evidencia');
    expect(text).toContain('firma');
    expect(text).toContain('01950000…0901');
    expect(text).toContain('Evento inmutable: una vez guardado no se edita ni se borra (INV-16).');
    expect(text).toContain('Este pedido ya tiene evento de entrega.');
    expect(text).not.toContain('Editar');
    expect(text).not.toContain('Borrar');
    expect(text).not.toContain('Eliminar');
    act(() => {
      pressableByText(renderer, 'Volver a la parada').props.onPress();
    });
    expect(onBack).toHaveBeenCalled();
    act(() => {
      pressableByText(renderer, 'Reintentar').props.onPress();
    });
    expect(onRetry).toHaveBeenCalled();
  });

  it('shows order event states on the route sheet and exposes capture/view actions', () => {
    const onCapture = vi.fn();
    const onView = vi.fn();
    const routeSheet = makeRouteSheet();
    const firstOrder = routeSheet.stops[0]!.orders[0]!;
    const renderer = render(
      <RouteSheetScreen
        routeSheet={routeSheet}
        sheetRevision="rev-1"
        online={true}
        counts={COUNTS}
        storage={STORAGE}
        updateRequired={null}
        onOpenQueue={() => {}}
        deliveryEventsByOrder={{
          [firstOrder.id]: { status: 'pendiente' },
        }}
        onCaptureOrder={onCapture}
        onViewEvent={onView}
      />,
    );
    expect(allText(renderer)).toContain('Evento guardado · pendiente');
    expect(allText(renderer)).toContain('Ver evento (solo lectura)');
    expect(
      pressables(renderer).some((node) =>
        textOf(node.props.children).includes('Capturar entrega'),
      ),
    ).toBe(false);
    act(() => {
      pressableByText(renderer, 'Ver evento (solo lectura)').props.onPress();
    });
    expect(onView).toHaveBeenCalledWith(firstOrder.id);

    const secondRouteSheet = makeRouteSheet();
    secondRouteSheet.stops[0]!.orders = [
      {
        ...firstOrder,
        id: '01950000-0000-7000-8000-000000000599',
        erpFolio: 'ERP-10500',
      },
    ];
    const second = render(
      <RouteSheetScreen
        routeSheet={secondRouteSheet}
        sheetRevision="rev-1"
        online={false}
        counts={COUNTS}
        storage={STORAGE}
        updateRequired={null}
        onOpenQueue={() => {}}
        onCaptureOrder={onCapture}
      />,
    );
    act(() => {
      pressableByText(second, 'Capturar entrega').props.onPress();
    });
    expect(onCapture).toHaveBeenCalled();

    const closedRouteSheet = makeRouteSheet();
    closedRouteSheet.canCaptureDeliveries = false;
    closedRouteSheet.sheetState = 'cerrada_solo_lectura';
    const closed = render(
      <RouteSheetScreen
        routeSheet={closedRouteSheet}
        sheetRevision="rev-1"
        online={true}
        counts={COUNTS}
        storage={STORAGE}
        updateRequired={null}
        onOpenQueue={() => {}}
        onCaptureOrder={onCapture}
      />,
    );
    expect(
      pressables(closed).some((node) =>
        textOf(node.props.children).includes('Capturar entrega'),
      ),
    ).toBe(false);

    const cancelledRouteSheet = makeRouteSheet();
    cancelledRouteSheet.stops[0]!.orders = [
      { ...firstOrder, id: '01950000-0000-7000-8000-000000000598', status: 'cancelado' },
    ];
    const cancelled = render(
      <RouteSheetScreen
        routeSheet={cancelledRouteSheet}
        sheetRevision="rev-1"
        online={true}
        counts={COUNTS}
        storage={STORAGE}
        updateRequired={null}
        onOpenQueue={() => {}}
        onCaptureOrder={onCapture}
      />,
    );
    expect(allText(cancelled)).toContain(
      'Pedido cancelado: no admite evento de entrega.',
    );
    expect(
      pressables(cancelled).some((node) =>
        textOf(node.props.children).includes('Capturar entrega'),
      ),
    ).toBe(false);
  });
});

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

async function makeBundle() {
  const stop = makeStop();
  const draft = createEmptyDraft([{ orderId: stop.orders[1]!.id, erpFolio: 'ERP-10483' }]);
  draft.strokes = [
    [
      [10, 20],
      [30, 40],
    ],
  ];
  draft.recipientName = 'Ana Torres';
  draft.missingItemsNote = 'Faltó 1 bulto';
  draft.sharedOrders[0] = {
    ...draft.sharedOrders[0]!,
    selected: true,
    missingItemsNote: 'Falta 1 caja',
  };
  let tick = 0;
  return buildCapturedDelivery({
    tripId: '01950000-0000-7000-8000-000000000042',
    primaryOrder: stop.orders[0]!,
    draft,
    now: () => new Date(`2026-12-25T16:08:0${tick++}.000Z`),
    generateId: generateUuidV7,
  });
}

describe('E03-S2 mobile local queue and sync', () => {
  it('persists signature and one queue event per order with UUIDv7, then syncs and cleans up', async () => {
    const db = new LocalQueueDb(createNodeSqliteAdapter());
    await db.initialize();
    const bundle = await makeBundle();
    const saved = await saveCapturedDeliveryLocally(db, {
      unitId: '01950000-0000-7000-8000-000000000101',
      bundle,
    });
    expect(saved.saved).toBe(true);
    const counts = await db.getQueueCounts();
    expect(counts.total).toBe(2);
    expect(counts.byType.deliveries).toBe(2);
    const items = await db.listQueueItems();
    expect(items).toHaveLength(2);
    expect(items.every((item) => item.kind === 'delivery_event')).toBe(true);
    expect(items.every((item) => item.status === 'pendiente')).toBe(true);
    expect(items[0]!.payloadJson).not.toContain('strokes');
    expect(items[0]!.payloadJson).toContain(bundle.signatureId);
    expect((await db.getLocalSignature(bundle.signatureId))?.payloadJson).toContain('strokes');

    let sentBody: SyncRequest | null = null;
    const api = {
      sync: vi.fn(async (_token: string, body: SyncRequest): Promise<SyncResponse> => {
        sentBody = body;
        return {
          serverTime: '2026-12-25T17:36:00.000Z',
          clockOffsetMs: 1_800_000,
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
        };
      }),
    } as unknown as MobileApiClient;
    const outcome = await syncDeliveryQueue({
      db,
      api,
      secureStore: memorySecureStore(),
      now: () => new Date('2026-12-25T16:08:05.000Z'),
      online: true,
    });
    expect(outcome.attempted).toBe(2);
    expect(outcome.synced).toHaveLength(2);
    expect(outcome.pending).toBe(0);
    expect(sentBody!.signatures).toHaveLength(1);
    expect(sentBody!.signatures[0]!.id).toBe(bundle.signatureId);
    expect(sentBody!.events).toHaveLength(2);
    expect(sentBody!.deviceNow).toBe('2026-12-25T16:08:05.000Z');
    expect(sentBody!.events[0]!.occurredAt).toMatch(/^2026-12-25T16:08:0[0-9]\.000Z$/);
    expect((await db.listQueueItems())).toHaveLength(0);
    expect(await db.getLocalSignature(bundle.signatureId)).toBeNull();
  });

  it('keeps pending offline, marks permanent errors and allows manual retry with the same UUIDv7', async () => {
    const db = new LocalQueueDb(createNodeSqliteAdapter());
    await db.initialize();
    const bundle = await makeBundle();
    await saveCapturedDeliveryLocally(db, {
      unitId: '01950000-0000-7000-8000-000000000101',
      bundle,
    });
    const eventId = bundle.events[0]!.id;
    const offline = await syncDeliveryQueue({
      db,
      api: { sync: vi.fn() } as unknown as MobileApiClient,
      secureStore: memorySecureStore(),
      now: () => new Date('2026-12-25T16:09:00.000Z'),
      online: false,
    });
    expect(offline.offline).toBe(true);
    expect(offline.pending).toBe(2);

    const api = {
      sync: vi.fn(async (_token: string, body: SyncRequest): Promise<SyncResponse> => ({
        serverTime: '2026-12-25T17:36:00.000Z',
        clockOffsetMs: 0,
        tripState: null,
        sheetRevision: null,
        results: {
          events: body.events.map((event) =>
            event.id === eventId
              ? {
                  id: event.id,
                  status: 'error',
                  duplicate: false,
                  code: 'DELIVERY_EVENT_ALREADY_EXISTS',
                  message: 'Este pedido ya tiene evento de entrega.',
                }
              : { id: event.id, status: 'sincronizado', duplicate: false },
          ),
          points: [],
          closeSignals: [],
          discardAcks: [],
        },
      })),
    } as unknown as MobileApiClient;
    const first = await syncDeliveryQueue({
      db,
      api,
      secureStore: memorySecureStore(),
      now: () => new Date('2026-12-25T16:09:05.000Z'),
      online: true,
    });
    expect(first.errors).toEqual([
      expect.objectContaining({
        id: eventId,
        code: 'DELIVERY_EVENT_ALREADY_EXISTS',
      }),
    ]);
    const errored = await db.getQueueItem(eventId);
    expect(errored).toMatchObject({
      status: 'error',
      errorCode: 'DELIVERY_EVENT_ALREADY_EXISTS',
      errorMessage: 'Este pedido ya tiene evento de entrega.',
      attempts: 1,
    });

    const autoAgain = await syncDeliveryQueue({
      db,
      api,
      secureStore: memorySecureStore(),
      now: () => new Date('2026-12-25T16:10:00.000Z'),
      online: true,
    });
    expect(autoAgain.attempted).toBe(0);
    expect(api.sync).toHaveBeenCalledTimes(1);

    (api.sync as ReturnType<typeof vi.fn>).mockImplementation(
      async (_token: string, body: SyncRequest) => ({
        serverTime: '2026-12-25T17:36:00.000Z',
        clockOffsetMs: 0,
        tripState: null,
        sheetRevision: null,
        results: {
          events: body.events.map((event) => ({
            id: event.id,
            status: 'sincronizado',
            duplicate: true,
          })),
          points: [],
          closeSignals: [],
          discardAcks: [],
        },
      }),
    );
    const manual = await retryDeliveryQueueItem(
      {
        db,
        api,
        secureStore: memorySecureStore(),
        now: () => new Date('2026-12-25T16:11:00.000Z'),
        online: true,
      },
      eventId,
    );
    expect(manual.duplicates).toEqual([eventId]);
    expect(await db.getQueueItem(eventId)).toBeNull();
    expect(api.sync).toHaveBeenCalledTimes(2);
    const retriedBody = (api.sync as ReturnType<typeof vi.fn>).mock.calls[1]![1] as SyncRequest;
    expect(retriedBody.events[0]!.id).toBe(eventId);
  });

  it('maps network, revoked and update-required sync errors while keeping queue pending', async () => {
    const bundle = await makeBundle();

    const networkDb = new LocalQueueDb(createNodeSqliteAdapter());
    await networkDb.initialize();
    await saveCapturedDeliveryLocally(networkDb, {
      unitId: '01950000-0000-7000-8000-000000000101',
      bundle,
    });
    const networkOutcome = await syncDeliveryQueue({
      db: networkDb,
      api: {
        sync: vi.fn(async () => {
          throw new MobileNetworkError();
        }),
      } as unknown as MobileApiClient,
      secureStore: memorySecureStore(),
      now: () => new Date('2026-12-25T16:12:00.000Z'),
      online: true,
    });
    expect(networkOutcome).toMatchObject({
      attempted: 2,
      offline: true,
      pending: 2,
    });
    const attempts = await networkDb.getQueueItem(bundle.events[0]!.id);
    expect(attempts).toMatchObject({ status: 'pendiente', attempts: 1 });

    const revokedDb = new LocalQueueDb(createNodeSqliteAdapter());
    await revokedDb.initialize();
    await saveCapturedDeliveryLocally(revokedDb, {
      unitId: '01950000-0000-7000-8000-000000000101',
      bundle,
    });
    const revokedOutcome = await syncDeliveryQueue({
      db: revokedDb,
      api: {
        sync: vi.fn(async () => {
          throw new MobileApiError(401, {
            code: 'MOBILE_DEVICE_REVOKED',
            message: 'Teléfono revocado.',
          });
        }),
      } as unknown as MobileApiClient,
      secureStore: memorySecureStore(),
      now: () => new Date('2026-12-25T16:12:00.000Z'),
      online: true,
    });
    expect(revokedOutcome.revoked).toBe(true);
    expect(revokedOutcome.pending).toBe(2);
    expect((await revokedDb.listQueueItems()).every((item) => item.status === 'pendiente')).toBe(
      true,
    );

    const updateDb = new LocalQueueDb(createNodeSqliteAdapter());
    await updateDb.initialize();
    await saveCapturedDeliveryLocally(updateDb, {
      unitId: '01950000-0000-7000-8000-000000000101',
      bundle,
    });
    const updateOutcome = await syncDeliveryQueue({
      db: updateDb,
      api: {
        sync: vi.fn(async () => {
          throw new MobileApiError(426, {
            code: 'APP_UPDATE_REQUIRED',
            message: 'Actualiza la app.',
            minVersion: '2.0.0',
            minBuild: 3,
          });
        }),
      } as unknown as MobileApiClient,
      secureStore: memorySecureStore(),
      now: () => new Date('2026-12-25T16:12:00.000Z'),
      online: true,
    });
    expect(updateOutcome.updateRequired).toEqual({ minVersion: '2.0.0', minBuild: 3 });
    expect(updateOutcome.pending).toBe(2);
  });

  it('marks malformed local payloads as error without poisoning the batch', async () => {
    const db = new LocalQueueDb(createNodeSqliteAdapter());
    await db.initialize();
    await db.saveQueueItem({
      id: '01950000-0000-7000-8000-000000009001',
      kind: 'delivery_event',
      tripId: '01950000-0000-7000-8000-000000000042',
      unitId: '01950000-0000-7000-8000-000000000101',
      payloadJson: JSON.stringify({ id: 'bad' }),
      capturedAt: '2026-12-25T16:08:00.000Z',
    });
    const api = { sync: vi.fn() } as unknown as MobileApiClient;
    const outcome = await syncDeliveryQueue({
      db,
      api,
      secureStore: memorySecureStore(),
      now: () => new Date('2026-12-25T16:12:00.000Z'),
      online: true,
    });
    expect(outcome.attempted).toBe(0);
    expect(api.sync).not.toHaveBeenCalled();
    expect(await db.getQueueItem('01950000-0000-7000-8000-000000009001')).toMatchObject({
      status: 'error',
      errorCode: 'SYNC_ITEM_INVALID_PAYLOAD',
    });
  });

  it('does not save partially when local storage is blocked or SQLITE_FULL', async () => {
    const adapter = createNodeSqliteAdapter();
    const db = new LocalQueueDb(adapter);
    await db.initialize();
    adapter.setFailOnQueueInsert(true);
    const bundle = await makeBundle();
    const failed = await saveCapturedDeliveryLocally(db, {
      unitId: '01950000-0000-7000-8000-000000000101',
      bundle,
    });
    expect(failed.saved).toBe(false);
    expect(failed.reason).toBe('sqlite_full');
    expect(await db.getQueueCounts()).toMatchObject({ total: 0 });
    expect(await db.getLocalSignature(bundle.signatureId)).toBeNull();

    adapter.setFailOnQueueInsert(false);
    adapter.setFailOnQueueInsertAfter(1);
    const secondFailed = await saveCapturedDeliveryLocally(db, {
      unitId: '01950000-0000-7000-8000-000000000101',
      bundle,
    });
    expect(secondFailed.saved).toBe(false);
    expect(secondFailed.reason).toBe('sqlite_full');
    expect(await db.getQueueCounts()).toMatchObject({ total: 0 });
    expect(await db.getLocalSignature(bundle.signatureId)).toBeNull();

    adapter.setFailOnQueueInsertAfter(null);
    await db.setMeta('storage_overhead_queue', String(20_971_520));
    const blocked = await saveCapturedDeliveryLocally(db, {
      unitId: '01950000-0000-7000-8000-000000000101',
      bundle,
    });
    expect(blocked.saved).toBe(false);
    expect(blocked.reason).toBe('storage_blocked');
    expect(await db.getQueueCounts()).toMatchObject({ total: 0 });
  });
});
