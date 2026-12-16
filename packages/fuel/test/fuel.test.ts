import { describe, expect, it } from 'vitest';
import { formatFuelDecimalCents } from '@geokontrol/core';
import {
  buildLoadSegmentAssignment,
  computeObservedDistance,
  deriveUnitSegments,
  distributeAttribution,
  l100kmToKmPerL,
  type FuelPoint,
  type SegmentLoadInput,
} from '../src/index.js';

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
    litersCents: BigInt(liters.replace('.', '')),
    costCents: BigInt(cost.replace('.', '')),
    isFull,
  };
}

function point(minute: number, lat: number, lng = -101.62, valid = true): FuelPoint {
  return {
    source: 'localizador',
    originTime: at(minute),
    lat,
    lng,
    valid,
  };
}

describe('E04-S2 @geokontrol/fuel — tramos, distancia y reparto', () => {
  it('deriva la secuencia de llenas y parciales sin contar la llena de apertura', () => {
    const segments = deriveUnitSegments([
      load('pre', 0, '5.00', '100.00', false),
      load('open', 10, '40.00', '800.00', true),
      load('mid1', 20, '10.00', '200.00', false),
      load('mid2', 25, '7.50', '150.00', false),
      load('close', 30, '30.00', '600.00', true),
      load('after', 40, '6.00', '120.00', false),
    ]);

    expect(segments).toHaveLength(2);
    expect(segments[0]).toMatchObject({
      openedByLoadId: 'open',
      closedByLoadId: 'close',
      status: 'cerrado',
      litersCents: 4750n,
      costCents: 95000n,
    });
    expect(segments[1]).toMatchObject({
      openedByLoadId: 'close',
      closedByLoadId: null,
      status: 'abierto',
      litersCents: 600n,
      costCents: 12000n,
    });

    const assignment = buildLoadSegmentAssignment(
      [
        { id: 'pre', isFull: false },
        { id: 'open', isFull: true },
        { id: 'mid1', isFull: false },
        { id: 'mid2', isFull: false },
        { id: 'close', isFull: true },
        { id: 'after', isFull: false },
      ],
      segments.map((segment, index) => ({
        id: `seg-${index + 1}`,
        opened_by_load_id: segment.openedByLoadId,
        closed_by_load_id: segment.closedByLoadId,
      })),
    );
    expect(assignment.get('pre')).toEqual({ segmentId: null, outsideSegment: true });
    expect(assignment.get('open')?.segmentId).toBe('seg-1');
    expect(assignment.get('mid1')?.segmentId).toBe('seg-1');
    expect(assignment.get('mid2')?.segmentId).toBe('seg-1');
    expect(assignment.get('close')?.segmentId).toBe('seg-1');
    expect(assignment.get('after')?.segmentId).toBe('seg-2');
  });

  it('suma la distancia observada entre puntos preferidos válidos e interpola el corte', () => {
    const points: FuelPoint[] = [
      point(0, 21.1),
      point(10, 21.11),
      point(20, 21.13),
      { ...point(5, 21.2), source: 'telefono', valid: true },
      point(8, 21.5, -101.62, false),
    ];

    const full = computeObservedDistance(points, at(0), at(20));
    const before = computeObservedDistance(points, at(0), at(10));
    const after = computeObservedDistance(points, at(10), at(20));
    expect(before).toBeGreaterThan(0);
    expect(after).toBeGreaterThan(0);
    expect(before + after).toBeGreaterThanOrEqual(full - 1);
    expect(before + after).toBeLessThanOrEqual(full + 1);

    const middle = computeObservedDistance(points, at(0), at(5));
    const rest = computeObservedDistance(points, at(5), at(20));
    expect(middle).toBeGreaterThan(0);
    expect(middle + rest).toBeGreaterThanOrEqual(full - 1);
    expect(middle + rest).toBeLessThanOrEqual(full + 1);

    // Un corte antes del primer punto no extrapola hacia atrás.
    expect(computeObservedDistance(points, at(-10), at(-1))).toBe(0);

    // Un punto sin fix lejano no se encadena a la trayectoria observada.
    const validOnly: FuelPoint[] = [point(0, 21.1), point(10, 21.11)];
    const withInvalidFar: FuelPoint[] = [
      ...validOnly,
      point(5, 21.6, -101.62, false),
    ];
    expect(computeObservedDistance(withInvalidFar, at(0), at(10))).toBe(
      computeObservedDistance(validOnly, at(0), at(10)),
    );
  });

  it('ignora un teléfono cubierto por localizador en la ventana de deduplicación', () => {
    const withCoveredPhone: FuelPoint[] = [
      {
        source: 'localizador',
        originTime: at(0),
        lat: 21.1,
        lng: -101.62,
        valid: true,
      },
      {
        source: 'telefono',
        originTime: at(1),
        lat: 21.1001,
        lng: -101.62,
        valid: true,
      },
      point(10, 21.11),
    ];
    const onlyLocator: FuelPoint[] = [
      {
        source: 'localizador',
        originTime: at(0),
        lat: 21.1,
        lng: -101.62,
        valid: true,
      },
      point(10, 21.11),
    ];
    expect(computeObservedDistance(withCoveredPhone, at(0), at(10))).toBe(
      computeObservedDistance(onlyLocator, at(0), at(10)),
    );
  });

  it('reparte en centésimas exactas con resto mayor y empate determinista', () => {
    const pieces = [
      { tripId: 'trip-3', portion: 'completa' as const, distanceM: 1000 },
      { tripId: 'trip-1', portion: 'completa' as const, distanceM: 1000 },
      { tripId: 'trip-2', portion: 'completa' as const, distanceM: 1000 },
    ];
    const rows = distributeAttribution(10000n, 25000n, pieces);
    expect(rows.map((row) => row.tripId)).toEqual(['trip-1', 'trip-2', 'trip-3']);
    expect(rows.map((row) => row.litersCents)).toEqual([3334n, 3333n, 3333n]);
    expect(rows.map((row) => row.costCents)).toEqual([8334n, 8333n, 8333n]);
    expect(rows.reduce((sum, row) => sum + row.litersCents, 0n)).toBe(10000n);
    expect(rows.reduce((sum, row) => sum + row.costCents, 0n)).toBe(25000n);
    expect(rows[0]?.shareRatio).toBe('0.33333333');

    const uneven = distributeAttribution(4550n, 113750n, [
      { tripId: 'a', portion: 'completa', distanceM: 1111 },
      { tripId: 'b', portion: 'completa', distanceM: 2222 },
      { tripId: 'c', portion: 'completa', distanceM: 3333 },
    ]);
    expect(formatFuelDecimalCents(uneven.reduce((sum, row) => sum + row.litersCents, 0n))).toBe(
      '45.50',
    );
    expect(formatFuelDecimalCents(uneven.reduce((sum, row) => sum + row.costCents, 0n))).toBe(
      '1137.50',
    );

    const zero = distributeAttribution(1000n, 2000n, [
      { tripId: 'a', portion: 'completa', distanceM: 0 },
    ]);
    expect(zero[0]).toMatchObject({
      shareRatio: '0.00000000',
      litersCents: 0n,
      costCents: 0n,
    });
  });

  it('convierte L/100 km a km/L con una sola función y cuatro decimales', () => {
    expect(l100kmToKmPerL('8.20')).toBe('12.1951');
    expect(l100kmToKmPerL(10)).toBe('10.0000');
    expect(l100kmToKmPerL(null)).toBeNull();
    expect(l100kmToKmPerL(0)).toBeNull();
  });
});
