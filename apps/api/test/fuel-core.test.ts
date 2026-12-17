import { describe, expect, it } from 'vitest';
import {
  CreateFuelLoadRequestSchema,
  ERROR_CODES,
  FUEL_PHOTO_MAX_BYTES,
  UpdateFuelLoadRequestSchema,
} from '@geokontrol/core';
import {
  buildLoadSegmentAssignment,
  deriveUnitSegments,
  type SegmentLoadInput,
} from '@geokontrol/fuel';
import { loadApiConfig } from '../src/config.js';
import { validatePhoto } from '../src/fuel/photo.js';

const DAY = new Date('2026-12-15T12:00:00.000Z');
const at = (minutes: number) => new Date(DAY.getTime() + minutes * 60_000);

function load(
  id: string,
  minute: number,
  liters: string,
  cost: string,
  isFull: boolean,
): SegmentLoadInput {
  return {
    id,
    occurredAt: at(minute),
    capturedAt: at(minute + 1),
    litersCents: BigInt(liters.replace('.', '')) * 1n,
    costCents: BigInt(cost.replace('.', '')),
    isFull,
  };
}

function errorCode(fn: () => void): string | null {
  try {
    fn();
    return null;
  } catch (err) {
    return (err as { code?: string }).code ?? null;
  }
}

describe('E04-S1 combustible — reglas puras y validación', () => {
  it('valida litros y costo como decimales exactos de dos cifras', () => {
    const valid = CreateFuelLoadRequestSchema.safeParse({
      unitId: '01950000-0000-7000-8000-000000000001',
      liters: '42.5',
      costMxn: '1062.50',
      isFull: true,
    });
    expect(valid.success).toBe(true);
    if (valid.success) {
      expect(valid.data.liters).toBe('42.50');
      expect(valid.data.costMxn).toBe('1062.50');
    }

    for (const [field, patch] of [
      ['liters', { liters: '0' }],
      ['liters', { liters: '-1.00' }],
      ['liters', { liters: '42.500' }],
      ['costMxn', { costMxn: '0.00' }],
      ['costMxn', { costMxn: '1.234' }],
      ['isFull', { isFull: undefined }],
    ] as const) {
      const parsed = CreateFuelLoadRequestSchema.safeParse({
        unitId: '01950000-0000-7000-8000-000000000001',
        liters: '42.50',
        costMxn: '1062.50',
        isFull: true,
        ...patch,
      });
      expect(parsed.success).toBe(false);
      if (!parsed.success) {
        const fields = parsed.error.issues.map((issue) => issue.path.join('.'));
        expect(fields).toContain(field);
      }
    }
  });

  it('rechaza unitId en la corrección por strict y acepta la nota nula', () => {
    const withUnit = UpdateFuelLoadRequestSchema.safeParse({
      unitId: '01950000-0000-7000-8000-000000000001',
      liters: '10.00',
    });
    expect(withUnit.success).toBe(false);
    const noteOnly = UpdateFuelLoadRequestSchema.safeParse({ note: null });
    expect(noteOnly.success).toBe(true);
    if (noteOnly.success) expect(noteOnly.data.note).toBeNull();
  });

  it('deriva tramos: la apertura no suma, las parciales intermedias sí y las previas quedan fuera', () => {
    const segments = deriveUnitSegments([
      load('pre', 0, '5.00', '100.00', false),
      load('open', 10, '40.00', '800.00', true),
      load('mid', 20, '10.00', '200.00', false),
      load('close', 30, '30.00', '600.00', true),
      load('after', 40, '7.50', '150.00', false),
    ]);
    expect(segments).toHaveLength(2);
    expect(segments[0]).toMatchObject({
      openedByLoadId: 'open',
      closedByLoadId: 'close',
      status: 'cerrado',
      litersCents: 4000n,
      costCents: 80000n,
    });
    expect(segments[1]).toMatchObject({
      openedByLoadId: 'close',
      closedByLoadId: null,
      status: 'abierto',
      litersCents: 750n,
      costCents: 15000n,
    });

    const assignment = buildLoadSegmentAssignment(
      [
        { id: 'pre', isFull: false },
        { id: 'open', isFull: true },
        { id: 'mid', isFull: false },
        { id: 'close', isFull: true },
        { id: 'after', isFull: false },
      ],
      segments.map((segment, index) => ({
        id: `seg-${index + 1}`,
        opened_by_load_id: segment.openedByLoadId,
        closed_by_load_id: segment.closedByLoadId,
      })),
    );
    expect(assignment.get('pre')?.outsideSegment).toBe(true);
    expect(assignment.get('open')?.segmentId).toBe('seg-1');
    expect(assignment.get('mid')?.segmentId).toBe('seg-1');
    expect(assignment.get('close')?.segmentId).toBe('seg-1');
    expect(assignment.get('after')?.segmentId).toBe('seg-2');
  });

  it('lee OSRM_ROUTING_VERSION con default v1 (AD-57)', () => {
    const base = { DATABASE_URL: 'postgres://user:pass@localhost/db' };
    expect(loadApiConfig(base).osrmRoutingVersion).toBe('v1');
    expect(loadApiConfig({ ...base, OSRM_ROUTING_VERSION: 'v2' }).osrmRoutingVersion).toBe('v2');
    expect(loadApiConfig({ ...base, OSRM_ROUTING_VERSION: '   ' }).osrmRoutingVersion).toBe('v1');
  });

  it('valida firma mágica, tipo y tamaño de la foto con los códigos del contrato', () => {
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const webp = Buffer.from('RIFF0000WEBP', 'ascii');
    expect(() => validatePhoto('image/jpeg', jpeg, FUEL_PHOTO_MAX_BYTES)).not.toThrow();
    expect(() => validatePhoto('image/png', png, FUEL_PHOTO_MAX_BYTES)).not.toThrow();
    expect(() => validatePhoto('image/webp', webp, FUEL_PHOTO_MAX_BYTES)).not.toThrow();

    expect(
      errorCode(() => validatePhoto('image/jpeg', Buffer.from('no es imagen'), FUEL_PHOTO_MAX_BYTES)),
    ).toBe(ERROR_CODES.FUEL_PHOTO_INVALID);
    expect(
      errorCode(() => validatePhoto('image/gif', jpeg, FUEL_PHOTO_MAX_BYTES)),
    ).toBe(ERROR_CODES.FUEL_PHOTO_UNSUPPORTED_TYPE);
    expect(errorCode(() => validatePhoto('image/jpeg', jpeg, 3))).toBe(
      ERROR_CODES.FUEL_PHOTO_TOO_LARGE,
    );
    expect(errorCode(() => validatePhoto('image/jpeg', png, FUEL_PHOTO_MAX_BYTES))).toBe(
      ERROR_CODES.FUEL_PHOTO_INVALID,
    );
  });
});
