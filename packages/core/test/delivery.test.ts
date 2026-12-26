import { describe, expect, it } from 'vitest';
import {
  AnalysisDeliveryEventSchema,
  COUNTER_CAPTURE_TIMEOUT_MS,
  COUNTER_ELIGIBLE_DEFAULT_LIMIT,
  COUNTER_ELIGIBLE_MAX_LIMIT,
  COUNTER_ELIGIBLE_MAX_WINDOW_DAYS,
  COUNTER_PHOTO_MAX_DIMENSION_PX,
  COUNTER_PHOTO_MAX_PIXELS,
  COUNTER_PHOTO_PENDING_TTL_SECONDS,
  COUNTER_PHOTO_UPLOAD_TIMEOUT_MS,
  CounterCaptureResponseSchema,
  CounterEligibleTripsQuerySchema,
  CounterEligibleTripsResponseSchema,
  CounterPhotoUploadResponseSchema,
  CreateCounterCaptureRequestSchema,
  DELIVERY_PHOTO_STATUSES,
  DeliveryEventEvidenceSchema,
  DeliveryPhotoMetaSchema,
  DeliveryPhotoParamsSchema,
  DeliveryEventForAnalysisSchema,
  ERROR_CODES,
  EvidenceTripListQuerySchema,
  FieldDeliveryEventInputSchema,
  MISSING_ITEMS_NOTE_MAX,
  RECIPIENT_NAME_MAX,
  RECIPIENT_NOTE_MAX,
  RECIPIENT_ROLE_MAX,
  SIGNATURE_MAX_BYTES,
  SIGNATURE_MAX_POINTS,
  SIGNATURE_MAX_STROKES,
  SIGNATURE_VIEWBOX_MAX,
  SIGNATURE_VIEWBOX_MIN,
  SignatureInputSchema,
  SyncRequestSchema,
  isUuidV7,
  toAnalysisDeliveryEvent,
} from '../src/index.js';

const UUID7 = '01950000-0000-7000-8000-000000000001';
const UUID4 = '550e8400-e29b-41d4-a716-446655440000';
const TRIP_ID = '01950000-0000-7000-8000-000000000010';
const ORDER_ID = '01950000-0000-7000-8000-000000000020';

function validSignature(overrides: Record<string, unknown> = {}) {
  return {
    id: UUID7,
    capturedAt: '2026-12-25T10:24:00.000Z',
    viewBoxWidth: 1000,
    viewBoxHeight: 400,
    strokes: [
      [
        [10, 20],
        [30, 40],
      ],
    ],
    ...overrides,
  };
}

function validEvent(overrides: Record<string, unknown> = {}) {
  return {
    id: UUID7,
    tripId: TRIP_ID,
    orderId: ORDER_ID,
    signatureId: UUID7,
    occurredAt: '2026-12-25T10:24:00.000Z',
    recipientName: '  Ana Torres  ',
    recipientRole: null,
    recipientNote: null,
    missingItemsNote: null,
    ...overrides,
  };
}

describe('E03-S2 core delivery contracts', () => {
  it('defines signature/event constants and error codes from contract v1.1.0', () => {
    expect(SIGNATURE_VIEWBOX_MIN).toBe(100);
    expect(SIGNATURE_VIEWBOX_MAX).toBe(10000);
    expect(SIGNATURE_MAX_STROKES).toBe(8);
    expect(SIGNATURE_MAX_POINTS).toBe(2000);
    expect(SIGNATURE_MAX_BYTES).toBe(65536);
    expect(RECIPIENT_NAME_MAX).toBe(120);
    expect(RECIPIENT_ROLE_MAX).toBe(80);
    expect(RECIPIENT_NOTE_MAX).toBe(300);
    expect(MISSING_ITEMS_NOTE_MAX).toBe(500);
    for (const code of [
      'DELIVERY_EVENT_ALREADY_EXISTS',
      'DELIVERY_ORDER_NOT_IN_TRIP',
      'DELIVERY_ORDER_CANCELLED',
      'DELIVERY_TRIP_CANCELLED',
      'DELIVERY_TRIP_NOT_STARTED',
      'DELIVERY_SIGNATURE_NOT_FOUND',
      'SIGNATURE_INVALID',
      'SIGNATURE_ID_CONFLICT',
      'SYNC_ITEM_OUTSIDE_AUTHORIZED_UNIT',
      'SYNC_ITEM_ID_CONFLICT',
      'PAYLOAD_TOO_LARGE',
    ]) {
      expect(ERROR_CODES[code as keyof typeof ERROR_CODES]).toBe(code);
    }
  });

  it('validates UUIDv7 for signature and event ids', () => {
    expect(isUuidV7(UUID7)).toBe(true);
    expect(isUuidV7(UUID4)).toBe(false);
    expect(SignatureInputSchema.safeParse(validSignature({ id: UUID4 })).success).toBe(false);
    expect(
      FieldDeliveryEventInputSchema.safeParse(validEvent({ id: UUID4 })).success,
    ).toBe(false);
    expect(
      FieldDeliveryEventInputSchema.safeParse(validEvent({ signatureId: UUID4 })).success,
    ).toBe(false);
  });

  it('validates viewBox, strokes, points and coordinates', () => {
    expect(SignatureInputSchema.safeParse(validSignature()).success).toBe(true);
    expect(
      SignatureInputSchema.safeParse(validSignature({ viewBoxWidth: 99 })).success,
    ).toBe(false);
    expect(
      SignatureInputSchema.safeParse(validSignature({ viewBoxHeight: 10001 })).success,
    ).toBe(false);
    expect(SignatureInputSchema.safeParse(validSignature({ strokes: [] })).success).toBe(false);
    expect(
      SignatureInputSchema.safeParse(
        validSignature({ strokes: [[[10, 10]]] }),
      ).success,
    ).toBe(false);
    expect(
      SignatureInputSchema.safeParse(
        validSignature({
          strokes: [
            [
              [10, 10],
              [1001, 10],
            ],
          ],
        }),
      ).success,
    ).toBe(false);
    expect(
      SignatureInputSchema.safeParse(
        validSignature({
          strokes: [
            [
              [10, 20],
              [10, 20],
            ],
          ],
        }),
      ).success,
    ).toBe(false);
    expect(
      SignatureInputSchema.safeParse(
        validSignature({
          strokes: Array.from({ length: 9 }, () => [
            [1, 1],
            [2, 2],
          ]),
        }),
      ).success,
    ).toBe(false);
    expect(
      SignatureInputSchema.safeParse(
        validSignature({
          strokes: [
            Array.from({ length: 2001 }, (_, index) => [index % 100, 10]),
          ],
        }),
      ).success,
    ).toBe(false);
  });

  it('trims recipientName and optional texts, and enforces length bounds', () => {
    const parsed = FieldDeliveryEventInputSchema.parse(
      validEvent({
        recipientName: '  Ana Torres  ',
        recipientRole: '  Encargada de obra  ',
        recipientNote: '   ',
        missingItemsNote: '  Faltó 1 bulto  ',
      }),
    );
    expect(parsed.recipientName).toBe('Ana Torres');
    expect(parsed.recipientRole).toBe('Encargada de obra');
    expect(parsed.recipientNote).toBeNull();
    expect(parsed.missingItemsNote).toBe('Faltó 1 bulto');
    expect(
      FieldDeliveryEventInputSchema.safeParse(validEvent({ recipientName: '   ' })).success,
    ).toBe(false);
    expect(
      FieldDeliveryEventInputSchema.safeParse(
        validEvent({ recipientName: 'x'.repeat(121) }),
      ).success,
    ).toBe(false);
    expect(
      FieldDeliveryEventInputSchema.safeParse(
        validEvent({ recipientRole: 'x'.repeat(81) }),
      ).success,
    ).toBe(false);
    expect(
      FieldDeliveryEventInputSchema.safeParse(
        validEvent({ recipientNote: 'x'.repeat(301) }),
      ).success,
    ).toBe(false);
    expect(
      FieldDeliveryEventInputSchema.safeParse(
        validEvent({ missingItemsNote: 'x'.repeat(501) }),
      ).success,
    ).toBe(false);
  });

  it('parses the sync envelope with signatures and events', () => {
    const parsed = SyncRequestSchema.parse({
      deviceNow: '2026-12-25T10:24:00.000Z',
      queue: {
        total: 2,
        pending: 2,
        error: 0,
        byType: { deliveries: 2, points: 0, closeSignals: 0 },
        oldestAt: '2026-12-25T10:23:00.000Z',
      },
      signatures: [validSignature()],
      events: [validEvent()],
    });
    expect(parsed.signatures).toHaveLength(1);
    expect(parsed.events).toHaveLength(1);
    expect(parsed.points).toEqual([]);
  });

  it('keeps the E08 mapping additive and optional with { occurredAt, channel, evidence }', () => {
    const analysisEvent = {
      orderId: ORDER_ID,
      eventId: UUID7,
      occurredAt: '2026-12-25T10:25:00.000Z',
      channel: 'campo',
      evidenceType: 'firma',
      evidenceReference: `firma:${UUID7}`,
      receivedAt: '2026-12-25T10:25:02.000Z',
    };
    expect(DeliveryEventForAnalysisSchema.safeParse(analysisEvent).success).toBe(true);
    expect(toAnalysisDeliveryEvent(null)).toBeNull();
    const mapped = toAnalysisDeliveryEvent(analysisEvent as never)!;
    expect(mapped).toEqual({
      occurredAt: '2026-12-25T10:25:00.000Z',
      channel: 'campo',
      evidence: 'firma',
    });
    expect(Object.keys(mapped).sort()).toEqual(['channel', 'evidence', 'occurredAt']);
    expect(AnalysisDeliveryEventSchema.parse(mapped)).toEqual(mapped);
    expect(DeliveryEventEvidenceSchema.safeParse({}).success).toBe(false);
  });

  it('validates calendar dates in evidence filters', () => {
    expect(EvidenceTripListQuerySchema.safeParse({ date: '2026-12-25' }).success).toBe(true);
    expect(EvidenceTripListQuerySchema.safeParse({ date: '2026-02-31' }).success).toBe(false);
    expect(EvidenceTripListQuerySchema.safeParse({ date: '2026-13-01' }).success).toBe(false);
    expect(EvidenceTripListQuerySchema.safeParse({ date: '25-12-2026' }).success).toBe(false);
  });
});

describe('E03-S4 core counter and evidence photo contracts', () => {
  const PHOTO_ID = '01950000-0000-7000-8000-000000000030';
  const ORDER_B = '01950000-0000-7000-8000-000000000021';

  it('defines counter and photo error codes and constants', () => {
    for (const code of [
      'COUNTER_TRIP_NOT_ELIGIBLE',
      'TRIP_VERDICT_FROZEN',
      'DELIVERY_PHOTO_ALREADY_USED',
      'DELIVERY_PHOTO_EXPIRED',
      'COUNTER_CAPTURE_ID_CONFLICT',
      'DELIVERY_PHOTO_INVALID',
      'DELIVERY_PHOTO_TOO_LARGE',
      'DELIVERY_PHOTO_UNSUPPORTED_TYPE',
      'DELIVERY_PHOTO_NOT_FOUND',
    ]) {
      expect(ERROR_CODES).toHaveProperty(code);
    }
    expect(DELIVERY_PHOTO_STATUSES).toEqual(['pendiente', 'referenciada', 'expirada']);
    expect(COUNTER_PHOTO_PENDING_TTL_SECONDS).toBe(86400);
    expect(COUNTER_PHOTO_MAX_DIMENSION_PX).toBe(12000);
    expect(COUNTER_PHOTO_MAX_PIXELS).toBe(100000000);
    expect(COUNTER_ELIGIBLE_MAX_WINDOW_DAYS).toBe(31);
    expect(COUNTER_ELIGIBLE_DEFAULT_LIMIT).toBe(50);
    expect(COUNTER_ELIGIBLE_MAX_LIMIT).toBe(200);
    expect(COUNTER_PHOTO_UPLOAD_TIMEOUT_MS).toBe(60000);
    expect(COUNTER_CAPTURE_TIMEOUT_MS).toBe(30000);
  });

  it('validates CreateCounterCaptureRequest strictly with deduped orders and optional observation', () => {
    const REQUEST_ID = '01950000-0000-7000-8000-000000000040';
    const base = {
      requestId: REQUEST_ID,
      tripId: TRIP_ID,
      orderIds: [ORDER_ID, ORDER_B],
      photoId: PHOTO_ID,
    };
    const parsed = CreateCounterCaptureRequestSchema.parse(base);
    expect(parsed.observation).toBeNull();
    expect(
      CreateCounterCaptureRequestSchema.safeParse({
        tripId: TRIP_ID,
        orderIds: [ORDER_ID, ORDER_B],
        photoId: PHOTO_ID,
      }).success,
    ).toBe(false);
    expect(
      CreateCounterCaptureRequestSchema.safeParse({ ...base, requestId: 'no-uuid' }).success,
    ).toBe(false);
    const withObservation = CreateCounterCaptureRequestSchema.parse({
      ...base,
      observation: '  El teléfono se quedó sin batería  ',
    });
    expect(withObservation.observation).toBe('El teléfono se quedó sin batería');
    expect(
      CreateCounterCaptureRequestSchema.parse({ ...base, observation: '   ' }).observation,
    ).toBeNull();
    expect(
      CreateCounterCaptureRequestSchema.safeParse({ ...base, observation: 'x'.repeat(501) })
        .success,
    ).toBe(false);
    expect(
      CreateCounterCaptureRequestSchema.safeParse({ ...base, orderIds: [ORDER_ID, ORDER_ID] })
        .success,
    ).toBe(false);
    expect(
      CreateCounterCaptureRequestSchema.safeParse({
        ...base,
        orderIds: [ORDER_ID.toUpperCase(), ORDER_ID],
      }).success,
    ).toBe(false);
    expect(
      CreateCounterCaptureRequestSchema.safeParse({ ...base, orderIds: [] }).success,
    ).toBe(false);
    expect(
      CreateCounterCaptureRequestSchema.safeParse({ ...base, orderIds: ['no-uuid'] }).success,
    ).toBe(false);
    for (const extra of [
      { occurredAt: '2026-12-25T10:00:00.000Z' },
      { date: '2026-12-25' },
      { retroactiveDate: '2026-12-25' },
      { recipientName: 'Ana Torres' },
      { recipientRole: 'Encargada' },
      { recipientNote: 'Nota' },
      { missingItemsNote: 'Faltó' },
    ]) {
      expect(CreateCounterCaptureRequestSchema.safeParse({ ...base, ...extra }).success).toBe(
        false,
      );
    }
  });

  it('validates DeliveryPhotoMeta and photo params', () => {
    expect(
      DeliveryPhotoParamsSchema.safeParse({ photoId: PHOTO_ID }).success,
    ).toBe(true);
    expect(DeliveryPhotoParamsSchema.safeParse({ photoId: 'bad' }).success).toBe(false);
    const meta = {
      id: PHOTO_ID,
      mediaType: 'image/jpeg',
      byteSize: 3,
      sha256Hex: 'a'.repeat(64),
      status: 'pendiente',
      expiresAt: '2026-12-26T12:00:00.000Z',
      referencedAt: null,
      uploadedBy: { id: ORDER_ID, fullName: 'Supervisor' },
      uploadedAt: '2026-12-25T12:00:00.000Z',
      imageUrl: `/api/v1/deliveries/photos/${PHOTO_ID}/content`,
    };
    expect(DeliveryPhotoMetaSchema.parse(meta)).toEqual(meta);
    expect(DeliveryPhotoMetaSchema.safeParse({ ...meta, mediaType: 'image/gif' }).success).toBe(
      false,
    );
    expect(DeliveryPhotoMetaSchema.safeParse({ ...meta, byteSize: 0 }).success).toBe(false);
    expect(DeliveryPhotoMetaSchema.safeParse({ ...meta, sha256Hex: 'abc' }).success).toBe(false);
    expect(DeliveryPhotoMetaSchema.safeParse({ ...meta, status: 'otro' }).success).toBe(false);
    const upload = CounterPhotoUploadResponseSchema.parse({ ...meta, reused: true });
    expect(upload.reused).toBe(true);
    expect(CounterPhotoUploadResponseSchema.safeParse({ ...meta }).success).toBe(false);
  });

  it('validates eligible trips query, counts, order stop fields and counter capture duplicate', () => {
    expect(CounterEligibleTripsQuerySchema.parse({})).toEqual({ limit: 50 });
    expect(
      CounterEligibleTripsQuerySchema.parse({
        from: '2026-12-20',
        to: '2026-12-25',
        limit: '10',
        cursor: PHOTO_ID,
      }),
    ).toEqual({ from: '2026-12-20', to: '2026-12-25', limit: 10, cursor: PHOTO_ID });
    expect(CounterEligibleTripsQuerySchema.safeParse({ limit: 0 }).success).toBe(false);
    expect(CounterEligibleTripsQuerySchema.safeParse({ limit: 201 }).success).toBe(false);
    expect(CounterEligibleTripsQuerySchema.safeParse({ from: '2026-02-31' }).success).toBe(false);
    expect(CounterEligibleTripsQuerySchema.safeParse({ cursor: 'bad' }).success).toBe(false);
    expect(
      CounterEligibleTripsResponseSchema.parse({
        items: [],
        counts: { total: 0 },
        nextCursor: null,
        serverTime: '2026-12-25T12:00:00.000Z',
      }),
    ).toEqual({
      items: [],
      counts: { total: 0 },
      nextCursor: null,
      serverTime: '2026-12-25T12:00:00.000Z',
    });
    const eligible = CounterEligibleTripsResponseSchema.parse({
      items: [
        {
          trip: {
            tripId: TRIP_ID,
            tripNumber: 42,
            operationalDate: '2026-12-25',
            status: 'en_curso',
            unit: { id: ORDER_ID, code: 'U-01', plate: null },
            plannedDepartureAt: '2026-12-25T08:00:00.000Z',
            plannedReturnAt: null,
            startedAt: '2026-12-25T08:05:00.000Z',
            closedAt: null,
            verdict: null,
            deliveryStopCount: 1,
            deliveryOrderCount: 2,
            ordersWithEvidenceCount: 0,
            channels: [],
          },
          orders: [
            {
              orderId: ORDER_ID,
              erpFolio: 'ERP-1',
              customerName: 'Ferretería del Norte',
              orderStatus: 'asignado',
              tripStopId: TRIP_ID,
              stopSequence: 1,
              stopLabel: 'Ferretería del Norte',
              hasEvent: false,
              eligible: true,
              reason: null,
            },
            {
              orderId: ORDER_B,
              erpFolio: 'ERP-2',
              customerName: 'Ferretería del Norte',
              orderStatus: 'cancelado',
              tripStopId: TRIP_ID,
              stopSequence: 2,
              stopLabel: null,
              hasEvent: false,
              eligible: false,
              reason: 'cancelado',
            },
          ],
        },
      ],
      counts: { total: 1 },
      nextCursor: null,
      serverTime: '2026-12-25T12:00:00.000Z',
    });
    expect(eligible.items[0]!.orders[1]!.eligible).toBe(false);
    expect(
      CounterEligibleTripsResponseSchema.safeParse({
        items: [],
        serverTime: '2026-12-25T12:00:00.000Z',
      }).success,
    ).toBe(false);
    expect(
      CounterEligibleTripsQuerySchema.safeParse({ from: '2026-12-20' }).success,
    ).toBe(true);

    const event = {
      id: PHOTO_ID,
      orderId: ORDER_ID,
      tripId: TRIP_ID,
      tripStopId: ORDER_B,
      occurredAt: '2026-12-25T12:00:00.000Z',
      deviceOccurredAt: null,
      clockOffsetMs: null,
      receivedAt: '2026-12-25T12:00:00.000Z',
      channel: 'mostrador',
      evidenceType: 'foto_documento',
      recipientName: null,
      recipientRole: null,
      recipientNote: null,
      missingItemsNote: null,
      counterObservation: 'Sin teléfono',
      operator: { id: ORDER_B, fullName: 'Luis Ramírez' },
      recordedByUser: {
        id: ORDER_B,
        username: 'm.lopez',
        fullName: 'María López',
        role: 'supervisor',
      },
      recordedByMobileDevice: null,
      evidence: {
        type: 'foto_documento',
        photoId: PHOTO_ID,
        imageUrl: `/api/v1/deliveries/photos/${PHOTO_ID}/content`,
        mediaType: 'image/jpeg',
        byteSize: 3,
        sha256Hex: 'a'.repeat(64),
      },
    };
    const response = CounterCaptureResponseSchema.parse({
      events: [event],
      photo: {
        id: PHOTO_ID,
        mediaType: 'image/jpeg',
        byteSize: 3,
        sha256Hex: 'a'.repeat(64),
        status: 'referenciada',
        expiresAt: '2026-12-26T12:00:00.000Z',
        referencedAt: '2026-12-25T12:00:00.000Z',
        uploadedBy: { id: ORDER_B, fullName: 'María López' },
        uploadedAt: '2026-12-25T12:00:00.000Z',
        imageUrl: `/api/v1/deliveries/photos/${PHOTO_ID}/content`,
      },
      duplicate: false,
    });
    expect(response.events[0]!.evidence.type).toBe('foto_documento');
    expect(response.duplicate).toBe(false);
    expect(
      CounterCaptureResponseSchema.safeParse({ events: [event], photo: response.photo }).success,
    ).toBe(false);
    expect(CounterCaptureResponseSchema.safeParse({ events: [event] }).success).toBe(false);
  });
});
