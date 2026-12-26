import { describe, expect, it } from 'vitest';
import {
  AnalysisDeliveryEventSchema,
  DeliveryEventEvidenceSchema,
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
