import { describe, expect, it } from 'vitest';
import { formatFuelDecimalCents } from '@geokontrol/core';
import {
  buildLoadSegmentAssignment,
  computeObservedDistance,
  computePieceDistance,
  computeAccumulatedConsumption,
  computeFleetContext,
  computeSegmentComparison,
  decideFuelGapRetry,
  deriveUnitSegments,
  detectTripGaps,
  distributeAttribution,
  fuelGapPairKey,
  l100kmToKmPerL,
  resolveFuelRoutingVersion,
  type FuelGapCacheEntry,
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

function gapPoint(id: string, minute: number, lat: number): FuelPoint {
  return {
    id,
    source: 'localizador',
    originTime: at(minute),
    lat,
    lng: -101.62,
    valid: true,
  };
}

describe('E04-S3 @geokontrol/fuel — huecos, estimación y comparación', () => {
  it('estima con OSRM el hueco entre puntos reales y excluye la cuerda observada', async () => {
    const points = [
      gapPoint('p-0', 0, 21.1),
      gapPoint('p-10', 10, 21.11),
      gapPoint('p-35', 35, 21.13),
    ];
    const calls: Array<{ originLat: number; destLat: number }> = [];
    const result = await computePieceDistance({
      points,
      tripStartedAt: at(0),
      tripEnd: at(40),
      pieceFrom: at(0),
      pieceTo: at(40),
      verdict: 'incompleto',
      route: {
        async route(input) {
          calls.push({ originLat: input.originLat, destLat: input.destLat });
          return { outcome: 'ruta_disponible', distanceMeters: 5000 };
        },
      },
    });

    expect(calls).toEqual([{ originLat: 21.11, destLat: 21.13 }]);
    expect(result.estimatedGaps).toEqual([
      {
        fromAt: at(10).toISOString(),
        toAt: at(35).toISOString(),
        fromPointId: 'p-10',
        fromOriginTime: at(10).toISOString(),
        toPointId: 'p-35',
        toOriginTime: at(35).toISOString(),
        distanceM: 5000,
        estimated: true,
      },
    ]);
    expect(result.distanceEstimatedM).toBe(5000);
    expect(result.distanceObservedM).toBe(
      computeObservedDistance(points.slice(0, 2), at(0), at(10)),
    );
    expect(result.distanceM).toBe(result.distanceObservedM + 5000);
    expect(result.cacheWrites).toHaveLength(1);
    expect(result.cacheWrites[0]).toMatchObject({
      fromPointId: 'p-10',
      toPointId: 'p-35',
      outcome: 'ruta_disponible',
      distanceMeters: 5000,
    });
    expect(result.unestimatedGaps).toEqual([]);
    expect(result.routeUnavailable).toBe(false);
  });

  it('excluye la cuerda de un hueco de borde aunque haya puntos vecinos fuera del viaje', async () => {
    const points = [
      gapPoint('p-before', -1, 21.1),
      gapPoint('p-first', 25, 21.11),
    ];
    const result = await computePieceDistance({
      points,
      tripStartedAt: at(0),
      tripEnd: at(45),
      pieceFrom: at(0),
      pieceTo: at(45),
      verdict: 'incompleto',
    });
    expect(result.distanceObservedM).toBe(0);
    expect(result.unestimatedGaps).toEqual([
      {
        fromAt: at(0).toISOString(),
        toAt: at(25).toISOString(),
        reason: 'sin_punto_antes',
        fromPointId: null,
        toPointId: 'p-first',
      },
      {
        fromAt: at(25).toISOString(),
        toAt: at(45).toISOString(),
        reason: 'sin_punto_despues',
        fromPointId: 'p-first',
        toPointId: null,
      },
    ]);
  });

  it('no consulta OSRM ni marca reintento por huecos fuera de la pieza', async () => {
    const points = [
      gapPoint('p-0', 0, 21.1),
      gapPoint('p-10', 10, 21.11),
      gapPoint('p-35', 35, 21.13),
      gapPoint('p-40', 40, 21.14),
      gapPoint('p-45', 45, 21.15),
      gapPoint('p-70', 70, 21.16),
      gapPoint('p-80', 80, 21.17),
    ];
    let calls = 0;
    const result = await computePieceDistance({
      points,
      tripStartedAt: at(0),
      tripEnd: at(80),
      pieceFrom: at(0),
      pieceTo: at(45),
      verdict: 'incompleto',
      route: {
        async route() {
          calls += 1;
          return { outcome: 'ruteo_no_disponible', distanceMeters: null };
        },
      },
    });
    expect(calls).toBe(1);
    expect(result.routeUnavailable).toBe(true);
    expect(result.unestimatedGaps).toHaveLength(1);
    expect(result.unestimatedGaps[0]?.reason).toBe('ruteo_no_disponible');

    let cleanCalls = 0;
    const clean = await computePieceDistance({
      points,
      tripStartedAt: at(0),
      tripEnd: at(80),
      pieceFrom: at(0),
      pieceTo: at(45),
      verdict: 'incompleto',
      route: {
        async route() {
          cleanCalls += 1;
          return { outcome: 'ruta_disponible', distanceMeters: 2000 };
        },
      },
    });
    expect(cleanCalls).toBe(1);
    expect(clean.unestimatedGaps).toEqual([]);
    expect(clean.estimatedGaps).toHaveLength(1);
  });

  it('un viaje completo no estima huecos y usa solo la distancia observada', async () => {
    const points = [
      gapPoint('p-0', 0, 21.1),
      gapPoint('p-10', 10, 21.11),
      gapPoint('p-35', 35, 21.13),
    ];
    let called = 0;
    const result = await computePieceDistance({
      points,
      tripStartedAt: at(0),
      tripEnd: at(40),
      pieceFrom: at(0),
      pieceTo: at(40),
      verdict: 'completo',
      route: {
        async route() {
          called += 1;
          return { outcome: 'ruta_disponible', distanceMeters: 5000 };
        },
      },
    });
    expect(called).toBe(0);
    expect(result.estimatedGaps).toEqual([]);
    expect(result.unestimatedGaps).toEqual([]);
    expect(result.distanceEstimatedM).toBe(0);
    expect(result.distanceObservedM).toBe(computeObservedDistance(points, at(0), at(40)));
    expect(result.distanceM).toBe(result.distanceObservedM);
  });

  it('parte la distancia estimada de un hueco entre las dos piezas por fracción temporal', async () => {
    const points = [
      gapPoint('p-0', 0, 21.1),
      gapPoint('p-10', 10, 21.11),
      gapPoint('p-35', 35, 21.13),
    ];
    const route = {
      async route() {
        return { outcome: 'ruta_disponible' as const, distanceMeters: 5000 };
      },
    };
    const before = await computePieceDistance({
      points,
      tripStartedAt: at(0),
      tripEnd: at(40),
      pieceFrom: at(0),
      pieceTo: at(22.5),
      verdict: 'incompleto',
      route,
    });
    const after = await computePieceDistance({
      points,
      tripStartedAt: at(0),
      tripEnd: at(40),
      pieceFrom: at(22.5),
      pieceTo: at(40),
      verdict: 'incompleto',
      route,
    });
    expect(before.distanceEstimatedM).toBe(2500);
    expect(after.distanceEstimatedM).toBe(2500);
    expect(before.distanceEstimatedM + after.distanceEstimatedM).toBe(5000);
    expect(before.estimatedGaps[0]?.distanceM).toBe(2500);
    expect(after.estimatedGaps[0]?.distanceM).toBe(2500);
  });

  it('deja los huecos de borde sin estimar con su motivo y no llama OSRM', async () => {
    let called = 0;
    const route = {
      async route() {
        called += 1;
        return { outcome: 'ruta_disponible' as const, distanceMeters: 1000 };
      },
    };
    const leading = await computePieceDistance({
      points: [gapPoint('p-25', 25, 21.1)],
      tripStartedAt: at(0),
      tripEnd: at(40),
      pieceFrom: at(0),
      pieceTo: at(40),
      verdict: 'incompleto',
      route,
    });
    expect(leading.unestimatedGaps).toEqual([
      {
        fromAt: at(0).toISOString(),
        toAt: at(25).toISOString(),
        reason: 'sin_punto_antes',
        fromPointId: null,
        toPointId: 'p-25',
      },
      {
        fromAt: at(25).toISOString(),
        toAt: at(40).toISOString(),
        reason: 'sin_punto_despues',
        fromPointId: 'p-25',
        toPointId: null,
      },
    ]);
    expect(leading.distanceEstimatedM).toBe(0);

    const trailing = await computePieceDistance({
      points: [gapPoint('p-0', 0, 21.1)],
      tripStartedAt: at(0),
      tripEnd: at(40),
      pieceFrom: at(0),
      pieceTo: at(40),
      verdict: null,
      route,
    });
    expect(trailing.unestimatedGaps).toEqual([
      {
        fromAt: at(0).toISOString(),
        toAt: at(40).toISOString(),
        reason: 'sin_punto_despues',
        fromPointId: 'p-0',
        toPointId: null,
      },
    ]);
    expect(called).toBe(0);

    const detected = detectTripGaps([gapPoint('p-0', 0, 21.1)], at(0), at(40));
    expect(detected).toHaveLength(1);
    expect(detected[0]?.boundaryReason).toBe('sin_punto_despues');
  });

  it('cachea ruta_disponible y fuera_de_cobertura, no cachea ruteo_no_disponible y corta las llamadas restantes', async () => {
    const points = [
      gapPoint('p-0', 0, 21.1),
      gapPoint('p-10', 10, 21.11),
      gapPoint('p-35', 35, 21.13),
      gapPoint('p-40', 40, 21.14),
      gapPoint('p-45', 45, 21.15),
      gapPoint('p-70', 70, 21.16),
      gapPoint('p-80', 80, 21.17),
    ];
    const cacheKey = fuelGapPairKey('p-10', at(10), 'p-35', at(35));
    const cached = new Map<string, FuelGapCacheEntry>([
      [cacheKey, { outcome: 'ruta_disponible', distanceMeters: 4200 }],
    ]);
    let calls = 0;
    const cachedResult = await computePieceDistance({
      points,
      tripStartedAt: at(0),
      tripEnd: at(80),
      pieceFrom: at(0),
      pieceTo: at(80),
      verdict: 'incompleto',
      cachedGaps: cached,
      route: {
        async route() {
          calls += 1;
          return { outcome: 'fuera_de_cobertura', distanceMeters: null };
        },
      },
    });
    expect(cachedResult.estimatedGaps[0]?.distanceM).toBe(4200);
    expect(cachedResult.unestimatedGaps.some((gap) => gap.reason === 'fuera_de_cobertura')).toBe(
      true,
    );
    expect(calls).toBe(1);

    let failedCalls = 0;
    const failed = await computePieceDistance({
      points,
      tripStartedAt: at(0),
      tripEnd: at(80),
      pieceFrom: at(0),
      pieceTo: at(80),
      verdict: 'incompleto',
      route: {
        async route() {
          failedCalls += 1;
          return { outcome: 'ruteo_no_disponible', distanceMeters: null };
        },
      },
    });
    expect(failedCalls).toBe(1);
    expect(failed.routeUnavailable).toBe(true);
    expect(failed.cacheWrites).toEqual([]);
    expect(
      failed.unestimatedGaps.filter((gap) => gap.reason === 'ruteo_no_disponible').length,
    ).toBeGreaterThanOrEqual(2);
  });

  it('resuelve la versión de ruteo (default v1) y decide reintentos 15/30/60 hasta dead-letter', () => {
    expect(resolveFuelRoutingVersion(undefined)).toBe('v1');
    expect(resolveFuelRoutingVersion('  ')).toBe('v1');
    expect(resolveFuelRoutingVersion(' v2 ')).toBe('v2');

    expect(decideFuelGapRetry(0)).toEqual({ attempts: 1, waitMinutes: 15, deadLetter: false });
    expect(decideFuelGapRetry(1)).toEqual({ attempts: 2, waitMinutes: 30, deadLetter: false });
    expect(decideFuelGapRetry(2)).toEqual({ attempts: 3, waitMinutes: 60, deadLetter: false });
    expect(decideFuelGapRetry(3)).toEqual({ attempts: 4, waitMinutes: null, deadLetter: true });
    expect(decideFuelGapRetry(4, true)).toEqual({
      attempts: 4,
      waitMinutes: null,
      deadLetter: true,
    });
  });

  it('calcula consumo, desviación y motivos de la comparación vigente', () => {
    const complete = computeSegmentComparison({
      liters: '8.00',
      distanceM: 100_000,
      completeness: 'completo',
      incompleteReasons: [],
      referenceL100km: '10.00',
    });
    expect(complete).toEqual({
      referenceL100km: '10.00',
      consumptionL100km: '8.0000',
      deviationPct: '-20.00',
      isComplete: true,
      incompleteReasons: [],
    });

    const noReference = computeSegmentComparison({
      liters: '8.00',
      distanceM: 100_000,
      completeness: 'completo',
      incompleteReasons: [],
      referenceL100km: null,
    });
    expect(noReference.isComplete).toBe(false);
    expect(noReference.deviationPct).toBeNull();
    expect(noReference.incompleteReasons).toEqual([
      { code: 'sin_referencia', tripId: null, detail: null },
    ]);

    const incomplete = computeSegmentComparison({
      liters: '8.00',
      distanceM: 100_000,
      completeness: 'incompleto',
      incompleteReasons: [{ code: 'viaje_incompleto', tripId: 't1', detail: null }],
      referenceL100km: '10.00',
    });
    expect(incomplete.isComplete).toBe(false);
    expect(incomplete.deviationPct).toBeNull();
    expect(incomplete.consumptionL100km).toBe('8.0000');
    expect(incomplete.incompleteReasons[0]?.code).toBe('viaje_incompleto');

    const noConsumption = computeSegmentComparison({
      liters: '8.00',
      distanceM: 0,
      completeness: 'incompleto',
      incompleteReasons: [{ code: 'sin_km', tripId: null, detail: null }],
      referenceL100km: '10.00',
    });
    expect(noConsumption.consumptionL100km).toBeNull();
    expect(noConsumption.incompleteReasons.map((reason) => reason.code)).toEqual([
      'sin_km',
      'sin_consumo',
    ]);
  });

  it('pondera el promedio de flota por kilómetros y deja el acumulado por unidad fuera del promedio', () => {
    const fleet = computeFleetContext(
      [
        { liters: '8.00', distanceM: 100_000 },
        { liters: '12.00', distanceM: 100_000 },
      ],
      2,
    );
    expect(fleet).toMatchObject({
      totalDistanceM: 200_000,
      totalLiters: '20.00',
      segmentCount: 2,
      incompleteSegmentCount: 2,
    });
    expect(fleet.averageL100km).toBe('10.0000');
    expect(fleet.averageKmPerL).toBe(l100kmToKmPerL('10.0000'));

    const weighted = computeFleetContext(
      [
        { liters: '8.00', distanceM: 100_000 },
        { liters: '9.00', distanceM: 50_000 },
      ],
      0,
    );
    // (8 + 9) L / 150 km * 100 = 11.3333 L/100 km, no el promedio simple 10.25.
    expect(weighted.averageL100km).toBe('11.3333');
    expect(weighted.averageKmPerL).toBe(l100kmToKmPerL('11.3333'));

    expect(computeFleetContext([], 3)).toMatchObject({
      averageL100km: null,
      averageKmPerL: null,
      totalDistanceM: 0,
      totalLiters: '0.00',
      segmentCount: 0,
      incompleteSegmentCount: 3,
    });
  });

  it('calcula el consumo acumulado de una unidad solo con sus tramos completos', () => {
    const accumulated = computeAccumulatedConsumption([
      { liters: '45.50', distanceM: 15_000 },
      { liters: '30.00', distanceM: 10_000 },
    ]);
    expect(accumulated.totalDistanceM).toBe(25_000);
    expect(accumulated.totalLiters).toBe('75.50');
    expect(accumulated.consumptionL100km).toBe('302.0000');
    expect(accumulated.consumptionKmPerL).toBe(l100kmToKmPerL('302.0000'));
    expect(computeAccumulatedConsumption([])).toEqual({
      totalDistanceM: 0,
      totalLiters: '0.00',
      consumptionL100km: null,
      consumptionKmPerL: null,
    });
  });
});
