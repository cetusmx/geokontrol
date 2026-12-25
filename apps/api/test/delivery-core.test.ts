import { describe, expect, it } from 'vitest';
import { ERROR_CODES } from '@geokontrol/core';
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
