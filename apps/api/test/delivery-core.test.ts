import { describe, expect, it } from 'vitest';
import { DELIVERY_PHOTO_MAX_BYTES, ERROR_CODES } from '@geokontrol/core';
import {
  computeClockOffsetMs,
  correctedDeviceTime,
  normalizeDeviceTime,
  parseEventSlots,
  parseSignatureCandidates,
  validateEventContent,
} from '../src/deliveries/events.js';
import {
  buildSignatureSvg,
  canonicalizeSignature,
  signatureInvalidError,
} from '../src/deliveries/signature.js';
import { mapAnalysisRow } from '../src/deliveries/evidence.js';
import { newUuidV7 } from '../src/deliveries/counter.js';
import {
  deliveryPhotoSha256Hex,
  deliveryPhotoTooLargeError,
  deliveryPhotoUnsupportedTypeError,
  deliveryPhotoInvalidError,
  isDeliveryPhotoMediaType,
  validateDeliveryPhoto,
} from '../src/deliveries/photo.js';

const UUID7 = '01950000-0000-7000-8000-000000000001';
const UUID4 = '550e8400-e29b-41d4-a716-446655440000';
const TRIP_ID = '01950000-0000-7000-8000-000000000010';
const ORDER_ID = '01950000-0000-7000-8000-000000000020';

function signature(overrides: Record<string, unknown> = {}) {
  return {
    id: UUID7,
    capturedAt: '2026-12-25T10:24:00.000Z',
    viewBoxWidth: 1000,
    viewBoxHeight: 400,
    strokes: [
      [
        [10.25, 20],
        [30.5, 40.75],
      ],
    ],
    ...overrides,
  };
}

function event(overrides: Record<string, unknown> = {}) {
  return {
    id: UUID7,
    tripId: TRIP_ID,
    orderId: ORDER_ID,
    signatureId: UUID7,
    occurredAt: '2026-12-25T10:24:00.000Z',
    recipientName: '  Ana Torres  ',
    recipientRole: '  Encargada  ',
    recipientNote: null,
    missingItemsNote: '  Falta 1 bulto  ',
    ...overrides,
  };
}

describe('E03-S2 API delivery core', () => {
  it('canonicalizes signatures with stable SHA-256 excluding capturedAt', () => {
    const first = canonicalizeSignature(signature());
    const second = canonicalizeSignature(
      signature({ capturedAt: '2026-12-25T11:30:00.000Z' }),
    );
    expect(first.sha256).toHaveLength(32);
    expect(first.sha256.equals(second.sha256)).toBe(true);
    expect(first.strokeCount).toBe(1);
    expect(first.pointCount).toBe(2);
    expect(first.byteSize).toBe(Buffer.byteLength(first.canonicalJson, 'utf8'));
    expect(first.byteSize).toBeLessThanOrEqual(65536);
    expect(first.canonicalJson).toContain('"viewBoxWidth":1000');

    const other = canonicalizeSignature(
      signature({
        strokes: [
          [
            [10, 20],
            [31, 41],
          ],
        ],
      }),
    );
    expect(other.sha256.equals(first.sha256)).toBe(false);
  });

  it('rejects invalid signatures with SIGNATURE_INVALID', () => {
    for (const invalid of [
      signature({ viewBoxWidth: 99 }),
      signature({ strokes: [[[0, 0]]] }),
      signature({
        strokes: [
          [
            [10, 10],
            [1001, 10],
          ],
        ],
      }),
      signature({
        strokes: Array.from({ length: 9 }, () => [
          [1, 1],
          [2, 2],
        ]),
      }),
      signature({ strokes: 'not-array' }),
    ]) {
      let caught: unknown;
      try {
        canonicalizeSignature(invalid);
      } catch (err) {
        caught = err;
      }
      expect(caught).toMatchObject({ code: ERROR_CODES.SIGNATURE_INVALID });
    }
    expect(signatureInvalidError().code).toBe(ERROR_CODES.SIGNATURE_INVALID);
  });

  it('builds a safe SVG from validated strokes in the saved viewBox', () => {
    const svg = buildSignatureSvg(1000, 400, [
      [
        [10, 20],
        [30.456, 40],
      ],
      [[15, 25]],
    ]);
    expect(svg).toContain('viewBox="0 0 1000 400"');
    expect(svg).toContain('M 10 20 L 30.46 40');
    expect(svg).toContain('M 15 25');
    expect(svg).not.toContain('<script');
  });

  it('computes clock offset and normalizes offset-zone timestamps to UTC', () => {
    const serverNow = new Date('2026-12-25T12:00:00.000Z');
    const deviceNow = normalizeDeviceTime('2026-12-25T05:30:00.000-06:00');
    expect(deviceNow.toISOString()).toBe('2026-12-25T11:30:00.000Z');
    const offset = computeClockOffsetMs(serverNow, deviceNow);
    expect(offset).toBe(1_800_000);
    const raw = normalizeDeviceTime('2026-12-25T05:25:00.000-06:00');
    expect(raw.toISOString()).toBe('2026-12-25T11:25:00.000Z');
    expect(correctedDeviceTime(raw, offset).toISOString()).toBe('2026-12-25T11:55:00.000Z');
  });

  it('validates event content and batch structural ids', () => {
    const parsed = validateEventContent(event());
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.value.recipientName).toBe('Ana Torres');
      expect(parsed.value.recipientRole).toBe('Encargada');
      expect(parsed.value.recipientNote).toBeNull();
      expect(parsed.value.missingItemsNote).toBe('Falta 1 bulto');
    }
    expect(validateEventContent(event({ recipientName: '   ' }))).toMatchObject({
      ok: false,
      message: expect.any(String),
    });
    expect(parseEventSlots([event()])).toHaveLength(1);
    expect(() => parseEventSlots([event({ id: UUID4 })])).toThrow();
    expect(() => parseEventSlots([event({ signatureId: UUID4 })])).toThrow();
    const candidates = parseSignatureCandidates([signature()]);
    expect(candidates.get(UUID7)).toHaveLength(1);
    expect(() => parseSignatureCandidates([signature({ id: UUID4 })])).toThrow();
  });

  it('maps delivery_event_analysis_v rows to DeliveryEventForAnalysis', () => {
    const mapped = mapAnalysisRow({
      delivery_event_id: UUID7,
      order_id: ORDER_ID,
      trip_id: TRIP_ID,
      occurred_at: new Date('2026-12-25T11:56:00.000Z'),
      received_at: new Date('2026-12-25T12:00:00.000Z'),
      channel: 'campo',
      evidence: 'firma',
      signature_id: UUID7,
      photo_id: null,
    });
    expect(mapped).toEqual({
      orderId: ORDER_ID,
      eventId: UUID7,
      occurredAt: '2026-12-25T11:56:00.000Z',
      channel: 'campo',
      evidenceType: 'firma',
      evidenceReference: `firma:${UUID7}`,
      receivedAt: '2026-12-25T12:00:00.000Z',
    });
  });
});

describe('E03-S4 API delivery photo and counter core', () => {
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
  const webp = Buffer.concat([
    Buffer.from('RIFF', 'ascii'),
    Buffer.from([0x24, 0x00, 0x00, 0x00]),
    Buffer.from('WEBP', 'ascii'),
    Buffer.from([0x56, 0x50, 0x38, 0x20]),
  ]);

  it('validates magic bytes, declared type, limit and sha256', () => {
    expect(isDeliveryPhotoMediaType('image/jpeg')).toBe(true);
    expect(isDeliveryPhotoMediaType('image/gif')).toBe(false);
    expect(() => validateDeliveryPhoto('image/jpeg', jpeg)).not.toThrow();
    expect(() => validateDeliveryPhoto('image/png', png)).not.toThrow();
    expect(() => validateDeliveryPhoto('image/webp', webp)).not.toThrow();
    for (const [type, content] of [
      ['image/jpeg', png],
      ['image/png', jpeg],
      ['image/webp', jpeg],
      ['image/jpeg', Buffer.alloc(0)],
    ] as const) {
      let caught: unknown;
      try {
        validateDeliveryPhoto(type, Buffer.from(content));
      } catch (err) {
        caught = err;
      }
      expect(caught).toMatchObject({ statusCode: 400, code: ERROR_CODES.DELIVERY_PHOTO_INVALID });
    }
    expect(deliveryPhotoInvalidError().code).toBe(ERROR_CODES.DELIVERY_PHOTO_INVALID);
    expect(deliveryPhotoTooLargeError()).toMatchObject({
      statusCode: 413,
      code: ERROR_CODES.DELIVERY_PHOTO_TOO_LARGE,
    });
    expect(deliveryPhotoUnsupportedTypeError()).toMatchObject({
      statusCode: 415,
      code: ERROR_CODES.DELIVERY_PHOTO_UNSUPPORTED_TYPE,
    });
    expect(() => validateDeliveryPhoto('image/gif', jpeg)).toThrow();
    expect(() => validateDeliveryPhoto('image/jpeg', jpeg, 5)).toThrow();
    const atLimit = Buffer.alloc(DELIVERY_PHOTO_MAX_BYTES, 0x00);
    atLimit[0] = 0xff;
    atLimit[1] = 0xd8;
    atLimit[2] = 0xff;
    expect(() => validateDeliveryPhoto('image/jpeg', atLimit)).not.toThrow();
    const overLimit = Buffer.concat([atLimit, Buffer.from([0x00])]);
    expect(() => validateDeliveryPhoto('image/jpeg', overLimit)).toThrow();
    const digest = deliveryPhotoSha256Hex(jpeg);
    expect(digest).toMatch(/^[0-9a-f]{64}$/);
    expect(deliveryPhotoSha256Hex(jpeg)).toBe(digest);
    expect(digest.length).toBe(64);
  });

  it('generates server UUIDv7 values for counter events', () => {
    const now = new Date('2026-12-25T12:00:00.000Z');
    const first = newUuidV7(now);
    const second = newUuidV7(now);
    expect(first).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(second).not.toBe(first);
  });
});
