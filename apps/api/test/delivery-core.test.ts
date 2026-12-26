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
  inspectDeliveryPhotoStructure,
  isDeliveryPhotoMediaType,
  validateDeliveryPhoto,
} from '../src/deliveries/photo.js';
import { makeJpeg, makePng, makeWebp } from './support/delivery-photos.js';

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
  const jpeg = makeJpeg({ width: 32, height: 24 });
  const png = makePng({ width: 32, height: 24 });
  const webp = makeWebp({ width: 32, height: 24 });

  function expectInvalid(type: string, content: Buffer) {
    let caught: unknown;
    try {
      validateDeliveryPhoto(type, Buffer.from(content));
    } catch (err) {
      caught = err;
    }
    expect(caught).toMatchObject({ statusCode: 400, code: ERROR_CODES.DELIVERY_PHOTO_INVALID });
  }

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
      expectInvalid(type, content);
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
    const atLimit = Buffer.concat([
      jpeg,
      Buffer.alloc(DELIVERY_PHOTO_MAX_BYTES - jpeg.length, 0x00),
    ]);
    expect(() => validateDeliveryPhoto('image/jpeg', atLimit)).not.toThrow();
    const overLimit = Buffer.concat([atLimit, Buffer.from([0x00])]);
    expect(() => validateDeliveryPhoto('image/jpeg', overLimit)).toThrow();
    const digest = deliveryPhotoSha256Hex(jpeg);
    expect(digest).toMatch(/^[0-9a-f]{64}$/);
    expect(deliveryPhotoSha256Hex(jpeg)).toBe(digest);
    expect(digest.length).toBe(64);
  });

  it('parses structural dimensions and boundaries for JPEG, PNG and WebP', () => {
    expect(inspectDeliveryPhotoStructure('image/jpeg', jpeg)).toEqual({ width: 32, height: 24 });
    expect(inspectDeliveryPhotoStructure('image/png', png)).toEqual({ width: 32, height: 24 });
    expect(inspectDeliveryPhotoStructure('image/webp', webp)).toEqual({ width: 32, height: 24 });
    expect(
      inspectDeliveryPhotoStructure('image/webp', makeWebp({ width: 40, height: 30, format: 'VP8L' })),
    ).toEqual({ width: 40, height: 30 });
    expect(
      inspectDeliveryPhotoStructure('image/webp', makeWebp({ width: 50, height: 20, format: 'VP8X' })),
    ).toEqual({ width: 50, height: 20 });
    expect(
      inspectDeliveryPhotoStructure('image/jpeg', makeJpeg({ width: 12000, height: 8333 })),
    ).toEqual({ width: 12000, height: 8333 });
    expect(
      inspectDeliveryPhotoStructure('image/png', makePng({ width: 12000, height: 1 })),
    ).toEqual({ width: 12000, height: 1 });
  });

  it('rejects structurally invalid JPEG, PNG and WebP images beyond magic bytes', () => {
    const missingEoi = makeJpeg();
    expectInvalid('image/jpeg', missingEoi.subarray(0, missingEoi.length - 2));
    expectInvalid(
      'image/jpeg',
      Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x20, 0x08]),
    );
    expectInvalid('image/jpeg', makeJpeg({ width: 12001, height: 10 }));
    expectInvalid('image/jpeg', makeJpeg({ width: 1000, height: 12001 }));
    expectInvalid('image/jpeg', makeJpeg({ width: 12000, height: 10000 }));
    expectInvalid('image/jpeg', makeJpeg({ width: 0, height: 10 }));
    const baseJpeg = makeJpeg();
    const sofStart = baseJpeg.indexOf(Buffer.from([0xff, 0xc0]));
    const sofLength = baseJpeg.readUInt16BE(sofStart + 2);
    const sofEnd = sofStart + 2 + sofLength;
    const duplicateSof = Buffer.concat([
      baseJpeg.subarray(0, sofEnd),
      baseJpeg.subarray(sofStart, sofEnd),
      baseJpeg.subarray(sofEnd),
    ]);
    expectInvalid('image/jpeg', duplicateSof);

    const badCrc = Buffer.from(makePng());
    badCrc[badCrc.length - 1] = badCrc[badCrc.length - 1]! ^ 0xff;
    expectInvalid('image/png', badCrc);
    expectInvalid('image/png', makePng().subarray(0, makePng().length - 12));
    expectInvalid('image/png', Buffer.concat([makePng(), Buffer.from([0x00])]));
    expectInvalid('image/png', makePng({ width: 12001, height: 10 }));
    expectInvalid('image/png', makePng({ width: 10000, height: 10001 }));

    const riffMismatch = Buffer.from(makeWebp());
    riffMismatch.writeUInt32LE(riffMismatch.readUInt32LE(4) + 1, 4);
    expectInvalid('image/webp', riffMismatch);
    expectInvalid('image/webp', makeWebp().subarray(0, makeWebp().length - 2));
    const badVp8 = Buffer.from(makeWebp());
    badVp8[12 + 8 + 3] = 0x00;
    expectInvalid('image/webp', badVp8);
    expectInvalid('image/webp', makeWebp({ width: 0, height: 10 }));
    expectInvalid('image/webp', makeWebp({ width: 12000, height: 10000 }));
    const noDimsBody = Buffer.concat([
      Buffer.from('WEBP', 'latin1'),
      Buffer.from('JUNK', 'latin1'),
      Buffer.from([0x02, 0x00, 0x00, 0x00, 0x01, 0x02]),
    ]);
    const noDimsHeader = Buffer.alloc(8);
    noDimsHeader.write('RIFF', 0, 4, 'latin1');
    noDimsHeader.writeUInt32LE(noDimsBody.length, 4);
    expectInvalid('image/webp', Buffer.concat([noDimsHeader, noDimsBody]));
    const badVp8l = Buffer.from(makeWebp({ format: 'VP8L' }));
    badVp8l[12 + 8] = 0x00;
    expectInvalid('image/webp', badVp8l);
    const badVp8x = makeWebp({ format: 'VP8X', width: 10, height: 10 });
    const truncatedVp8x = badVp8x.subarray(0, badVp8x.length - 4);
    expectInvalid('image/webp', truncatedVp8x);
  });

  it('generates server UUIDv7 values for counter events', () => {
    const now = new Date('2026-12-25T12:00:00.000Z');
    const first = newUuidV7(now);
    const second = newUuidV7(now);
    expect(first).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(second).not.toBe(first);
  });
});
