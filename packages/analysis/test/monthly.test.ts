import { describe, expect, it } from 'vitest';
import {
  ANALYSIS_MONTHLY_METHOD_NOTE,
  type AnalysisSummaryPayload,
  type MonthlyTripMetrics,
} from '@geokontrol/core';
import { l100kmToKmPerL } from '@geokontrol/fuel';
import {
  aggregateFleetContext,
  aggregateUnitMonth,
  buildCoverage,
  buildIncompleteSegments,
  buildTripMetrics,
  buildUnitComparisons,
  buildUnitTrackerCoverage,
  classifyMonthlyTrip,
  formatSignedDecimal,
  lastDayOfMonth,
  monthBoundsLocal,
  previousMonth,
  resolveTrackedUnitIds,
  retentionStartMonth,
  sameMonthLastYear,
  trackerCoversMonth,
  type AggregateTripInput,
  type FuelPieceForMonthly,
} from '../src/index.js';

function basePayload(overrides: Record<string, unknown> = {}): AnalysisSummaryPayload {
  return {
    tripId: '01950000-0000-7000-8000-000000000201',
    unitId: '01950000-0000-7000-8000-000000000101',
    operationalDate: '2026-11-10',
    routeVersion: 1,
    routeVersionId: '01950000-0000-7000-8000-000000000501',
    computedAt: '2026-11-11T00:00:00.000Z',
    calculatorVersion: 2,
    verdict: {
      verdict: 'completo',
      comparable: true,
      coverageRatio: 1,
      threshold: 0.8,
      ruleVersion: 1,
      evaluatedAt: '2026-11-11T00:00:00.000Z',
      frozenAt: '2026-11-12T00:00:00.000Z',
      excludedBy: null,
      excludedByName: null,
      excludedAt: null,
      exclusionReason: null,
      reasons: [],
    },
    time: {
      plannedDepartureAt: '2026-11-10T14:00:00.000Z',
      plannedReturnAt: '2026-11-10T22:00:00.000Z',
      startedAt: '2026-11-10T14:10:00.000Z',
      closedAt: '2026-11-10T22:25:00.000Z',
      plannedDurationSeconds: 28800,
      actualDurationSeconds: 29700,
      departureDiffSeconds: 600,
      departureDiffMinutes: 10,
      returnDiffSeconds: 1500,
      returnDiffMinutes: 25,
      totalDiffSeconds: 900,
      totalDiffMinutes: 15,
      complete: true,
      comparable: true,
      reasons: [],
    },
    stops: [
      {
        tripStopId: '01950000-0000-7000-8000-000000000301',
        sequence: 1,
        stopType: 'entrega',
        label: 'Cliente',
        lat: 21,
        lng: -101,
        etaAt: '2026-11-10T16:00:00.000Z',
        arrivedAt: '2026-11-10T16:05:00.000Z',
        arrivalDiffSeconds: 300,
        arrivalDiffMinutes: 5,
        hasEta: true,
        hasArrival: true,
        complete: true,
        comparable: true,
        reasons: [],
        orders: [],
      },
    ],
    specialStops: [],
    corridor: {
      routeVersion: 1,
      routeVersionId: '01950000-0000-7000-8000-000000000501',
      corridorWidthM: 500,
      hysteresis: { points: 2, minutes: 5, minPreferredValidPoints: 2 },
      pointCounts: { total: 10, preferredValid: 8, invalid: 1, phone: 1, localizador: 9 },
      deviation: {
        complete: true,
        comparable: true,
        sustainedExits: 1,
        distanceOutsideM: 1200,
        timeOutsideSeconds: 240,
        timeOutsideMinutes: 4,
        maxDistanceOutsideM: 800,
        segments: [],
        reasons: [],
      },
    },
    fuel: {
      status: 'con_atribucion',
      attributionKind: 'reparto_del_tramo',
      complete: true,
      comparable: true,
      items: [],
      totals: null,
      openSegment: null,
      frozenAt: '2026-11-12T00:00:00.000Z',
      isFrozen: true,
      reasons: [],
    },
    freeze: {
      time: { state: 'firme', frozenAt: '2026-11-12T00:00:00.000Z' },
      corridor: { state: 'firme', frozenAt: '2026-11-12T00:00:00.000Z' },
      verdict: { state: 'firme', frozenAt: '2026-11-12T00:00:00.000Z' },
      fuel: { state: 'firme', frozenAt: '2026-11-12T00:00:00.000Z' },
    },
    reasons: [],
    inputs: { routeVersionId: null, tripStopIds: [], orderIds: [], fuelSegmentIds: [] },
    ...overrides,
  } as AnalysisSummaryPayload;
}

function classify(overrides: {
  status?: 'asignado' | 'en_curso' | 'cerrado' | 'cancelado';
  verdict?: 'completo' | 'incompleto' | 'excluido' | null;
  summaryStatus?: 'pendiente' | 'en_calculo' | 'listo' | null;
  contentFrozenAt?: string | null;
  payload?: AnalysisSummaryPayload | null;
  outOfPeriod?: boolean;
  frozenAt?: string | null;
}) {
  return classifyMonthlyTrip({
    trip: {
      id: '01950000-0000-7000-8000-000000000201',
      tripNumber: 7,
      operationalDate: '2026-11-10',
      status: overrides.status ?? 'cerrado',
      unitId: '01950000-0000-7000-8000-000000000101',
      cancelledAt: null,
      cancelReason: null,
      deliveryStopCount: 1,
    },
    verdict:
      overrides.verdict === null
        ? null
        : {
            verdict: overrides.verdict ?? 'completo',
            evaluatedAt: '2026-11-11T00:00:00.000Z',
            frozenAt: overrides.frozenAt === undefined ? '2026-11-12T00:00:00.000Z' : overrides.frozenAt,
            excludedByName: overrides.verdict === 'excluido' ? 'Supervisora' : null,
            exclusionReason: overrides.verdict === 'excluido' ? 'Carga ajena' : null,
          },
    summary: {
      status: overrides.summaryStatus === undefined ? 'listo' : overrides.summaryStatus,
      calculatedAt: '2026-11-11T00:00:00.000Z',
      contentFrozenAt:
        overrides.contentFrozenAt === undefined
          ? '2026-11-12T00:00:00.000Z'
          : overrides.contentFrozenAt,
      fuelFrozenAt: '2026-11-12T00:00:00.000Z',
      payload:
        overrides.payload === undefined ? basePayload() : overrides.payload,
    },
    outOfPeriod: overrides.outOfPeriod,
    month: '2026-11',
  });
}

function metrics(overrides: Partial<MonthlyTripMetrics> = {}): MonthlyTripMetrics {
  return {
    corridor: {
      sustainedExits: 1,
      distanceOutsideM: 1200,
      timeOutsideSeconds: 240,
      timeOutsideMinutes: 4,
      complete: true,
    },
    expectedTime: {
      totalDiffSeconds: 900,
      totalDiffMinutes: 15,
      complete: true,
    },
    arrival: {
      measuredStops: 2,
      totalStops: 2,
      measuredOrders: 3,
      totalOrders: 3,
      arrivalDiffSecondsTotal: 600,
      arrivalDiffMinutesTotal: 10,
      complete: true,
    },
    ...overrides,
  };
}

function piece(overrides: Partial<FuelPieceForMonthly> = {}): FuelPieceForMonthly {
  return {
    tripId: 'trip-1',
    segmentId: 'seg-1',
    unitId: 'unit-1',
    portion: 'completa',
    distanceM: 400_000,
    shareRatio: '1.00000000',
    litersAttributed: '30.00',
    costMxnAttributed: '600.00',
    attributionKind: 'reparto_del_tramo',
    calculatedAt: '2026-11-10T00:00:00.000Z',
    segmentStatus: 'cerrado',
    openedAt: '2026-11-01T00:00:00.000Z',
    closedAt: '2026-11-10T00:00:00.000Z',
    segmentFrozenAt: null,
    completeness: 'completo',
    incompleteReasons: [],
    segmentLiters: '30.00',
    segmentCostMxn: '600.00',
    segmentCalculatedAt: '2026-11-10T00:00:00.000Z',
    referenceL100km: '8.10',
    comparisonEvaluatedAt: '2026-11-10T00:00:00.000Z',
    ...overrides,
  };
}

function aggTrip(overrides: Partial<AggregateTripInput> = {}): AggregateTripInput {
  return {
    tripId: 'trip-1',
    unitId: 'unit-1',
    isLoadOnly: false,
    comparable: true,
    metrics: metrics(),
    ...overrides,
  };
}

const UNIT = {
  id: 'unit-1',
  code: 'U-01',
  plate: 'JHM-2481-A',
  isActive: true,
  fuelReferenceL100km: '8.10',
};
const UNIT_CODES = new Map([['unit-1', 'U-01']]);

function unitAggregate(overrides: {
  unit?: Partial<typeof UNIT>;
  trips?: AggregateTripInput[];
  pieces?: FuelPieceForMonthly[];
  minTrips?: number;
  minKm?: number;
} = {}) {
  return aggregateUnitMonth({
    unit: { ...UNIT, ...overrides.unit },
    trips: overrides.trips ?? [aggTrip()],
    pieces: overrides.pieces ?? [piece()],
    minComparableTrips: overrides.minTrips ?? 1,
    minComparableKm: overrides.minKm ?? 100,
    unitCodeById: UNIT_CODES,
  });
}

describe('E06 monthly calendar', () => {
  it('validates months and computes local bounds and reconciliation deadline', () => {
    expect(previousMonth('2026-01')).toBe('2025-12');
    expect(sameMonthLastYear('2026-11')).toBe('2025-11');
    expect(lastDayOfMonth('2024-02')).toBe('2024-02-29');
    const bounds = monthBoundsLocal('2026-12', 'America/Mexico_City', 72);
    expect(bounds.periodStartDate).toBe('2026-12-01');
    expect(bounds.periodEndDate).toBe('2026-12-31');
    expect(bounds.nextPeriodStartDate).toBe('2027-01-01');
    expect(bounds.monthStartUtc.toISOString()).toBe('2026-12-01T06:00:00.000Z');
    expect(bounds.nextMonthStartUtc.toISOString()).toBe('2027-01-01T06:00:00.000Z');
    expect(bounds.closeDeadlineAt.toISOString()).toBe('2027-01-04T06:00:00.000Z');
  });

  it('computes retention start month with the 36 month floor', () => {
    expect(retentionStartMonth(new Date('2026-12-27T18:00:00.000Z'), 'America/Mexico_City')).toBe(
      '2023-12',
    );
  });
});

describe('E06 trip classification', () => {
  it('marks a frozen closed trip with complete verdict/time/deviation as comparable', () => {
    const result = classify({});
    expect(result.comparable).toBe(true);
    expect(result.label).toBe('comparable');
    expect(result.reasonCode).toBeNull();
  });

  it('classifies non comparable trips with priority and reasons', () => {
    expect(classify({ status: 'cancelado' }).label).toBe('cancelado');
    expect(classify({ status: 'asignado' }).label).toBe('viaje_abierto');
    expect(classify({ verdict: null }).label).toBe('sin_veredicto');
    expect(classify({ verdict: 'excluido' }).label).toBe('excluido');
    expect(classify({ verdict: 'incompleto' }).label).toBe('incompleto');
    expect(classify({ summaryStatus: 'pendiente' }).label).toBe('resumen_pendiente');
    expect(classify({ summaryStatus: 'en_calculo' }).label).toBe('resumen_en_calculo');
    expect(classify({ payload: null }).label).toBe('resumen_pendiente');
    expect(classify({ contentFrozenAt: null }).label).toBe('sin_congelar');
    expect(classify({ outOfPeriod: true }).label).toBe('fuera_de_periodo');
  });

  it('classifies missing route and insufficient corridor evidence from materialized reasons', () => {
    const missingRoute = basePayload({
      corridor: {
        ...basePayload().corridor,
        deviation: {
          ...basePayload().corridor.deviation,
          complete: false,
          reasons: [{ code: 'sin_ruta_planeada', scope: 'desvio', tripStopId: null, orderId: null, detail: null }],
        },
      },
    });
    const result = classify({ payload: missingRoute });
    expect(result.label).toBe('sin_ruta');
    expect(result.reasonCode).toBe('sin_ruta_planeada');

    const noPoints = basePayload({
      corridor: {
        ...basePayload().corridor,
        deviation: {
          ...basePayload().corridor.deviation,
          complete: false,
          reasons: [{ code: 'sin_puntos_validos', scope: 'desvio', tripStopId: null, orderId: null, detail: null }],
        },
      },
    });
    const noPointsResult = classify({ payload: noPoints });
    expect(noPointsResult.label).toBe('evidencia_insuficiente');
    expect(noPointsResult.reasonCode).toBe('sin_puntos_validos');
  });
});

describe('E06 monthly aggregation', () => {
  it('aggregates weighted consumption in L/100 km and presents km/L with a single conversion', () => {
    const result = unitAggregate({
      trips: [aggTrip({ tripId: 'trip-1' }), aggTrip({ tripId: 'trip-2' })],
      pieces: [
        piece({ tripId: 'trip-1', segmentId: 'seg-1', litersAttributed: '30.00', distanceM: 400_000 }),
        piece({ tripId: 'trip-2', segmentId: 'seg-2', litersAttributed: '20.00', distanceM: 250_000 }),
      ],
      minTrips: 3,
      minKm: 100,
    });
    expect(result.consumption.consumptionL100km).toBe('7.6923');
    expect(result.consumption.consumptionKmPerL).toBe(l100kmToKmPerL('7.6923'));
    expect(result.consumption.deviationPct).toBe('-5.03');
    expect(result.consumption.deviationDirection).toBe('consume_menos');
    expect(result.sample.periodDistanceKm).toBe('650.00');
    expect(result.sample.meetsThreshold).toBe(true);
    expect(result.comparabilityState).toBe('comparable');
    expect(result.reference.source).toBe('fuel_segment_comparisons');
    expect(result.reference.referenceL100km).toBe('8.10');
  });

  it('excludes open/incomplete segments from comparable consumption and lists them apart', () => {
    const result = unitAggregate({
      trips: [aggTrip()],
      pieces: [
        piece({ tripId: 'trip-1', segmentId: 'seg-1' }),
        piece({
          tripId: 'trip-1',
          segmentId: 'seg-open',
          segmentStatus: 'abierto',
          closedAt: null,
          completeness: 'sin_calcular',
          litersAttributed: '99.00',
          distanceM: 999_000,
          referenceL100km: null,
        }),
      ],
    });
    expect(result.consumption.consumptionL100km).toBe('7.5000');
    expect(result.incompleteSegments).toHaveLength(1);
    expect(result.incompleteSegments[0]!.reasonCodes).toContain('tramo_abierto');
    expect(result.incompleteSegments[0]!.attributionKind).toBe('reparto_del_tramo');
  });

  it('marks muestra insuficiente, sin referencia and sin datos without inventing deviation', () => {
    const insufficient = unitAggregate({
      trips: [aggTrip({ tripId: 'trip-1' }), aggTrip({ tripId: 'trip-2' })],
      pieces: [
        piece({ tripId: 'trip-1', distanceM: 32_000, litersAttributed: '2.75' }),
        piece({ tripId: 'trip-2', distanceM: 32_000, litersAttributed: '2.75' }),
      ],
      minTrips: 3,
      minKm: 100,
    });
    expect(insufficient.sample.periodDistanceKm).toBe('64.00');
    expect(insufficient.comparabilityState).toBe('muestra_insuficiente');
    expect(insufficient.consumption.consumptionL100km).not.toBeNull();
    expect(insufficient.consumption.deviationPct).toBeNull();
    expect(insufficient.consumption.comparable).toBe(false);

    const noReference = unitAggregate({
      unit: { fuelReferenceL100km: null },
      pieces: [piece({ referenceL100km: null, comparisonEvaluatedAt: null })],
    });
    expect(noReference.comparabilityState).toBe('sin_referencia');
    expect(noReference.consumption.deviationPct).toBeNull();
    expect(noReference.reference.source).toBe('ninguna');

    const unitSnapshot = unitAggregate({
      unit: { fuelReferenceL100km: '8.10' },
      pieces: [piece({ referenceL100km: null, comparisonEvaluatedAt: null })],
    });
    expect(unitSnapshot.reference).toMatchObject({
      source: 'units_snapshot',
      referenceL100km: '8.10',
      hasReference: true,
    });
    expect(unitSnapshot.comparabilityState).toBe('comparable');
    expect(unitSnapshot.consumption.deviationPct).toBe('-7.41');

    const noData = unitAggregate({ trips: [], pieces: [] });
    expect(noData.comparabilityState).toBe('sin_datos_suficientes');
    expect(noData.consumption.consumptionL100km).toBeNull();
    expect(noData.consumption.reasons.some((r) => r.code === 'sin_datos_suficientes')).toBe(true);
  });

  it('aggregates deviation, expected time and arrival with completeness flags', () => {
    const result = unitAggregate({
      trips: [
        aggTrip({ tripId: 'trip-1' }),
        aggTrip({
          tripId: 'trip-2',
          metrics: metrics({
            corridor: {
              sustainedExits: 0,
              distanceOutsideM: 0,
              timeOutsideSeconds: 0,
              timeOutsideMinutes: 0,
              complete: true,
            },
            expectedTime: { totalDiffSeconds: -180, totalDiffMinutes: -3, complete: true },
            arrival: {
              measuredStops: 1,
              totalStops: 2,
              measuredOrders: 2,
              totalOrders: 3,
              arrivalDiffSecondsTotal: -120,
              arrivalDiffMinutesTotal: -2,
              complete: false,
            },
          }),
        }),
      ],
      pieces: [
        piece({ tripId: 'trip-1' }),
        piece({ tripId: 'trip-2', segmentId: 'seg-2' }),
      ],
    });
    expect(result.deviation.sustainedExitsTotal).toBe(1);
    expect(result.deviation.distanceOutsideMTotal).toBe(1200);
    expect(result.deviation.timeOutsideSecondsTotal).toBe(240);
    expect(result.deviation.timeOutsideMinutesTotal).toBe(4);
    expect(result.expectedTime.totalDiffSeconds).toBe(720);
    expect(result.expectedTime.totalDiffMinutes).toBe(12);
    expect(result.expectedTime.averageDiffMinutes).toBe(6);
    expect(result.arrival.measuredStops).toBe(3);
    expect(result.arrival.excludedStops).toBe(1);
    expect(result.arrival.complete).toBe(false);
    expect(result.arrival.comparable).toBe(false);
    expect(result.arrival.reasons.some((r) => r.code === 'arribo_incompleto')).toBe(true);
  });

  it('rounds signed half boundaries deterministically and keeps load-only arrival incomplete', () => {
    expect(formatSignedDecimal(1.005, 2)).toBe('+1.01');
    expect(formatSignedDecimal(-1.005, 2)).toBe('-1.01');
    expect(formatSignedDecimal(0, 2)).toBe('0.00');
    const loadOnly = unitAggregate({
      trips: [
        aggTrip({
          isLoadOnly: true,
          metrics: metrics({
            arrival: {
              measuredStops: 0,
              totalStops: 0,
              measuredOrders: 0,
              totalOrders: 0,
              arrivalDiffSecondsTotal: null,
              arrivalDiffMinutesTotal: null,
              complete: true,
            },
          }),
        }),
      ],
      pieces: [piece()],
    });
    expect(loadOnly.arrival.measuredStops).toBe(0);
    expect(loadOnly.arrival.complete).toBe(false);
    expect(loadOnly.arrival.comparable).toBe(false);
    expect(loadOnly.arrival.reasons.some((r) => r.code === 'sin_paradas_de_entrega')).toBe(true);
  });

  it('computes fleet context only as context and coverage by reason', () => {
    const fleet = aggregateFleetContext({
      trips: [aggTrip()],
      pieces: [piece()],
      incompleteSegmentCount: 1,
    });
    expect(fleet.fleetContext.contextOnly).toBe(true);
    expect(fleet.fleetContext.consumptionL100km).toBe('7.5000');
    expect(fleet.fleetContext.note).toContain('no es la vara');
    const coverage = buildCoverage({
      inPeriodTrips: [
        { comparable: true, reasonCode: null },
        { comparable: false, reasonCode: 'cancelado' },
        { comparable: false, reasonCode: 'cancelado' },
      ],
      outOfPeriodCount: 1,
    });
    expect(coverage.totalTrips).toBe(3);
    expect(coverage.comparableTrips).toBe(1);
    expect(coverage.nonComparableTrips).toBe(2);
    expect(coverage.byReason.cancelado).toBe(2);
    expect(coverage.byReason.fuera_de_periodo).toBe(1);
    expect(coverage.outOfPeriodCount).toBe(1);
  });

  it('builds trip metrics and incomplete segments from materialized content', () => {
    const tripMetrics = buildTripMetrics(basePayload());
    expect(tripMetrics.corridor.sustainedExits).toBe(1);
    expect(tripMetrics.expectedTime.totalDiffMinutes).toBe(15);
    expect(tripMetrics.arrival.measuredStops).toBe(1);
    expect(tripMetrics.arrival.arrivalDiffMinutesTotal).toBe(5);
    const segments = buildIncompleteSegments(
      [
        piece({
          segmentId: 'seg-incomplete',
          completeness: 'incompleto',
          incompleteReasons: [
            { code: 'hueco_sin_estimar', tripId: null, detail: null },
          ],
        }),
      ],
      UNIT_CODES,
    );
    expect(segments[0]!.reasonCodes).toContain('tramo_incompleto');
  });
});

describe('E06 period comparisons', () => {
  const currentSummary = unitAggregate({
    trips: [aggTrip({ tripId: 'trip-1' }), aggTrip({ tripId: 'trip-2' })],
    pieces: [
      piece({ tripId: 'trip-1', segmentId: 'seg-1', litersAttributed: '30.00', distanceM: 400_000 }),
      piece({ tripId: 'trip-2', segmentId: 'seg-2', litersAttributed: '25.00', distanceM: 250_000 }),
    ],
    minTrips: 2,
  });

  function snapshotFrom(agg: ReturnType<typeof unitAggregate>) {
    return {
      comparabilityState: agg.comparabilityState,
      consumption: agg.consumption,
      deviation: agg.deviation,
      expectedTime: agg.expectedTime,
      arrival: agg.arrival,
    };
  }

  it('compares against a comparable previous month with signed deltas and labels missing periods', () => {
    const base = unitAggregate({
      trips: [aggTrip({ tripId: 'trip-base' })],
      pieces: [
        piece({
          tripId: 'trip-base',
          segmentId: 'seg-base',
          litersAttributed: '32.00',
          distanceM: 400_000,
          referenceL100km: '8.00',
        }),
      ],
    });
    const comparisons = buildUnitComparisons({
      currentState: currentSummary.comparabilityState,
      current: {
        consumption: currentSummary.consumption,
        deviation: currentSummary.deviation,
        expectedTime: currentSummary.expectedTime,
        arrival: currentSummary.arrival,
      },
      previousMonth: '2026-10',
      sameMonthLastYear: '2025-11',
      retentionStartMonth: '2023-12',
      previousReportExists: true,
      sameMonthLastYearReportExists: false,
      previousBase: snapshotFrom(base),
      sameMonthLastYearBase: null,
    });
    expect(comparisons.consumption.previousMonth.status).toBe('comparable');
    expect(comparisons.consumption.previousMonth.direction).toBe('consume_mas');
    expect(comparisons.consumption.previousMonth.deltaPct).toMatch(/^\+/);
    expect(comparisons.consumption.sameMonthLastYear.status).toBe('sin_comparacion');
    expect(comparisons.consumption.sameMonthLastYear.reason).toBe('sin_informe');
    expect(comparisons.arrival.previousMonth.status).toBe('comparable');
  });

  it('marks a non comparable base month and out-of-retention interannual comparison', () => {
    const insufficientBase = unitAggregate({
      trips: [aggTrip({ tripId: 'trip-base' })],
      pieces: [piece({ tripId: 'trip-base', distanceM: 10_000, litersAttributed: '1.00' })],
      minTrips: 3,
      minKm: 100,
    });
    const comparisons = buildUnitComparisons({
      currentState: currentSummary.comparabilityState,
      current: {
        consumption: currentSummary.consumption,
        deviation: currentSummary.deviation,
        expectedTime: currentSummary.expectedTime,
        arrival: currentSummary.arrival,
      },
      previousMonth: '2026-10',
      sameMonthLastYear: '2025-11',
      retentionStartMonth: '2025-12',
      previousReportExists: true,
      sameMonthLastYearReportExists: true,
      previousBase: snapshotFrom(insufficientBase),
      sameMonthLastYearBase: snapshotFrom(insufficientBase),
    });
    expect(comparisons.consumption.previousMonth.status).toBe('no_comparable');
    expect(comparisons.consumption.previousMonth.reason).toBe('muestra_insuficiente');
    expect(comparisons.consumption.previousMonth.deltaPct).toBeNull();
    expect(comparisons.consumption.sameMonthLastYear.status).toBe('sin_comparacion');
    expect(comparisons.consumption.sameMonthLastYear.reason).toBe('fuera_de_retencion');
  });
});

describe('E06-S2 desvío, diferencia esperada y arribo', () => {
  it('aggregates deviation sums and averages with A-E06-2 rounding and valid zero', () => {
    const result = unitAggregate({
      trips: [
        aggTrip({
          tripId: 'trip-1',
          metrics: metrics({
            corridor: {
              sustainedExits: 2,
              distanceOutsideM: 3000,
              timeOutsideSeconds: 85,
              timeOutsideMinutes: 1,
              complete: true,
            },
          }),
        }),
        aggTrip({
          tripId: 'trip-2',
          metrics: metrics({
            corridor: {
              sustainedExits: 0,
              distanceOutsideM: 1000,
              timeOutsideSeconds: 85,
              timeOutsideMinutes: 1,
              complete: true,
            },
          }),
        }),
      ],
      pieces: [
        piece({ tripId: 'trip-1', segmentId: 'seg-1' }),
        piece({ tripId: 'trip-2', segmentId: 'seg-2' }),
      ],
    });
    expect(result.deviation).toMatchObject({
      sustainedExitsTotal: 2,
      distanceOutsideMTotal: 4000,
      timeOutsideSecondsTotal: 170,
      timeOutsideMinutesTotal: 3,
      averageSustainedExits: 1,
      averageDistanceOutsideM: 2000,
      averageTimeOutsideMinutes: 2,
      measuredTrips: 2,
      complete: true,
      comparable: true,
    });

    const zero = unitAggregate({
      trips: [
        aggTrip({
          tripId: 'trip-zero',
          metrics: metrics({
            corridor: {
              sustainedExits: 0,
              distanceOutsideM: 0,
              timeOutsideSeconds: 0,
              timeOutsideMinutes: 0,
              complete: true,
            },
            expectedTime: { totalDiffSeconds: 0, totalDiffMinutes: 0, complete: true },
            arrival: {
              measuredStops: 1,
              totalStops: 1,
              measuredOrders: 2,
              totalOrders: 2,
              arrivalDiffSecondsTotal: 0,
              arrivalDiffMinutesTotal: 0,
              complete: true,
            },
          }),
        }),
      ],
      pieces: [piece({ tripId: 'trip-zero', segmentId: 'seg-zero' })],
    });
    expect(zero.deviation).toMatchObject({
      sustainedExitsTotal: 0,
      distanceOutsideMTotal: 0,
      timeOutsideSecondsTotal: 0,
      timeOutsideMinutesTotal: 0,
      complete: true,
      comparable: true,
    });
    expect(zero.expectedTime).toMatchObject({
      totalDiffSeconds: 0,
      totalDiffMinutes: 0,
      averageDiffMinutes: 0,
      complete: true,
      comparable: true,
    });
    expect(zero.arrival).toMatchObject({
      measuredStops: 1,
      measuredOrders: 2,
      averageArrivalDiffMinutes: 0,
      complete: true,
      comparable: true,
    });
  });

  it('rounds signed expected time and averages half away from zero', () => {
    const result = unitAggregate({
      trips: [
        aggTrip({
          tripId: 'trip-1',
          metrics: metrics({
            expectedTime: { totalDiffSeconds: 270, totalDiffMinutes: 5, complete: true },
          }),
        }),
        aggTrip({
          tripId: 'trip-2',
          metrics: metrics({
            expectedTime: { totalDiffSeconds: -150, totalDiffMinutes: -3, complete: true },
          }),
        }),
      ],
      pieces: [
        piece({ tripId: 'trip-1', segmentId: 'seg-1' }),
        piece({ tripId: 'trip-2', segmentId: 'seg-2' }),
      ],
    });
    expect(result.expectedTime.totalDiffSeconds).toBe(120);
    expect(result.expectedTime.totalDiffMinutes).toBe(2);
    expect(result.expectedTime.averageDiffMinutes).toBe(1);

    const negativeHalf = unitAggregate({
      trips: [
        aggTrip({
          tripId: 'trip-neg',
          metrics: metrics({
            expectedTime: { totalDiffSeconds: -150, totalDiffMinutes: -3, complete: true },
          }),
        }),
      ],
      pieces: [piece({ tripId: 'trip-neg', segmentId: 'seg-neg' })],
    });
    expect(negativeHalf.expectedTime.totalDiffMinutes).toBe(-3);
    expect(negativeHalf.expectedTime.averageDiffMinutes).toBe(-3);
  });

  it('excludes incomplete comparable metrics from totals, averages and comparisons', () => {
    const result = unitAggregate({
      trips: [
        aggTrip({ tripId: 'trip-1' }),
        aggTrip({
          tripId: 'trip-2',
          metrics: metrics({
            corridor: {
              sustainedExits: null,
              distanceOutsideM: null,
              timeOutsideSeconds: null,
              timeOutsideMinutes: null,
              complete: false,
            },
            expectedTime: { totalDiffSeconds: null, totalDiffMinutes: null, complete: false },
          }),
        }),
      ],
      pieces: [
        piece({ tripId: 'trip-1', segmentId: 'seg-1' }),
        piece({ tripId: 'trip-2', segmentId: 'seg-2' }),
      ],
    });
    expect(result.deviation).toMatchObject({
      sustainedExitsTotal: 1,
      distanceOutsideMTotal: 1200,
      timeOutsideSecondsTotal: 240,
      measuredTrips: 1,
      complete: false,
      comparable: false,
    });
    expect(result.deviation.reasons.some((reason) => reason.code === 'desvio_incompleto')).toBe(
      true,
    );
    expect(result.expectedTime).toMatchObject({
      totalDiffSeconds: 900,
      totalDiffMinutes: 15,
      averageDiffMinutes: 15,
      measuredTrips: 1,
      complete: false,
      comparable: false,
    });
    expect(result.expectedTime.reasons.some((reason) => reason.code === 'tiempo_incompleto')).toBe(
      true,
    );
  });

  it('keeps load-only trips in consumption/deviation/time and out of arrival orders', () => {
    const loadTrip = aggTrip({
      tripId: 'trip-load',
      isLoadOnly: true,
      metrics: metrics({
        corridor: {
          sustainedExits: 0,
          distanceOutsideM: 0,
          timeOutsideSeconds: 0,
          timeOutsideMinutes: 0,
          complete: true,
        },
        expectedTime: { totalDiffSeconds: -120, totalDiffMinutes: -2, complete: true },
        arrival: {
          measuredStops: 0,
          totalStops: 0,
          measuredOrders: 0,
          totalOrders: 0,
          arrivalDiffSecondsTotal: null,
          arrivalDiffMinutesTotal: null,
          complete: true,
        },
      }),
    });
    const allLoad = unitAggregate({
      trips: [loadTrip],
      pieces: [piece({ tripId: 'trip-load', segmentId: 'seg-load' })],
    });
    expect(allLoad.deviation).toMatchObject({
      measuredTrips: 1,
      complete: true,
      comparable: true,
    });
    expect(allLoad.expectedTime).toMatchObject({
      totalDiffSeconds: -120,
      totalDiffMinutes: -2,
      averageDiffMinutes: -2,
      complete: true,
      comparable: true,
    });
    expect(allLoad.arrival).toMatchObject({
      measuredStops: 0,
      measuredOrders: 0,
      totalStops: 0,
      loadOnlyTrips: 1,
      complete: false,
      comparable: false,
    });
    expect(allLoad.arrival.averageArrivalDiffMinutes).toBeNull();
    expect(
      allLoad.arrival.reasons.some((reason) => reason.code === 'sin_paradas_de_entrega'),
    ).toBe(true);

    const mixed = unitAggregate({
      trips: [
        loadTrip,
        aggTrip({
          tripId: 'trip-delivery',
          metrics: metrics({
            arrival: {
              measuredStops: 1,
              totalStops: 1,
              measuredOrders: 3,
              totalOrders: 3,
              arrivalDiffSecondsTotal: 60,
              arrivalDiffMinutesTotal: 1,
              complete: true,
            },
          }),
        }),
      ],
      pieces: [
        piece({ tripId: 'trip-load', segmentId: 'seg-load' }),
        piece({ tripId: 'trip-delivery', segmentId: 'seg-delivery' }),
      ],
    });
    expect(mixed.arrival).toMatchObject({
      measuredStops: 1,
      measuredOrders: 3,
      totalStops: 1,
      excludedStops: 0,
      averageArrivalDiffMinutes: 1,
      loadOnlyTrips: 1,
      complete: true,
      comparable: true,
    });
    expect(mixed.expectedTime.totalDiffSeconds).toBe(780);
    expect(mixed.expectedTime.averageDiffMinutes).toBe(7);
  });

  it('labels expected time separately from deviation in the method note', () => {
    expect(ANALYSIS_MONTHLY_METHOD_NOTE).toContain('diferencia esperada');
    expect(ANALYSIS_MONTHLY_METHOD_NOTE).toContain('arribo promedio por parada medida');
    expect(ANALYSIS_MONTHLY_METHOD_NOTE.toLowerCase()).not.toContain('desvío de tiempo');
  });

  it('compares deviation, expected time and arrival with signed deltas and incomplete states', () => {
    const current = unitAggregate({
      trips: [
        aggTrip({
          tripId: 'trip-current',
          metrics: metrics({
            corridor: {
              sustainedExits: 1,
              distanceOutsideM: 1200,
              timeOutsideSeconds: 240,
              timeOutsideMinutes: 4,
              complete: true,
            },
            expectedTime: { totalDiffSeconds: 900, totalDiffMinutes: 15, complete: true },
            arrival: {
              measuredStops: 2,
              totalStops: 2,
              measuredOrders: 3,
              totalOrders: 3,
              arrivalDiffSecondsTotal: 600,
              arrivalDiffMinutesTotal: 10,
              complete: true,
            },
          }),
        }),
      ],
      pieces: [piece({ tripId: 'trip-current', segmentId: 'seg-current' })],
    });
    const base = unitAggregate({
      trips: [
        aggTrip({
          tripId: 'trip-base',
          metrics: metrics({
            corridor: {
              sustainedExits: 0,
              distanceOutsideM: 0,
              timeOutsideSeconds: 0,
              timeOutsideMinutes: 0,
              complete: true,
            },
            expectedTime: { totalDiffSeconds: 300, totalDiffMinutes: 5, complete: true },
            arrival: {
              measuredStops: 1,
              totalStops: 1,
              measuredOrders: 2,
              totalOrders: 2,
              arrivalDiffSecondsTotal: 120,
              arrivalDiffMinutesTotal: 2,
              complete: true,
            },
          }),
        }),
      ],
      pieces: [piece({ tripId: 'trip-base', segmentId: 'seg-base' })],
    });
    const snapshot = (agg: ReturnType<typeof unitAggregate>) => ({
      comparabilityState: agg.comparabilityState,
      consumption: agg.consumption,
      deviation: agg.deviation,
      expectedTime: agg.expectedTime,
      arrival: agg.arrival,
    });
    const comparisons = buildUnitComparisons({
      currentState: current.comparabilityState,
      current: {
        consumption: current.consumption,
        deviation: current.deviation,
        expectedTime: current.expectedTime,
        arrival: current.arrival,
      },
      previousMonth: '2026-10',
      sameMonthLastYear: '2025-11',
      retentionStartMonth: '2023-12',
      previousReportExists: true,
      sameMonthLastYearReportExists: false,
      previousBase: snapshot(base),
      sameMonthLastYearBase: null,
    });
    expect(comparisons.deviation.previousMonth).toMatchObject({
      status: 'comparable',
      current: { sustainedExits: 1, distanceOutsideM: 1200, timeOutsideMinutes: 4 },
      basis: { sustainedExits: 0, distanceOutsideM: 0, timeOutsideMinutes: 0 },
      delta: { sustainedExits: 1, distanceOutsideM: 1200, timeOutsideMinutes: 4 },
    });
    expect(comparisons.expectedTime.previousMonth).toMatchObject({
      status: 'comparable',
      currentAverageDiffMinutes: 15,
      basisAverageDiffMinutes: 5,
      deltaAverageDiffMinutes: 10,
      currentTotalDiffMinutes: 15,
      basisTotalDiffMinutes: 5,
      deltaTotalDiffMinutes: 10,
    });
    expect(comparisons.arrival.previousMonth).toMatchObject({
      status: 'comparable',
      currentAverageArrivalDiffMinutes: 5,
      basisAverageArrivalDiffMinutes: 2,
      deltaAverageArrivalDiffMinutes: 3,
      currentMeasuredStops: 2,
      basisMeasuredStops: 1,
    });
    expect(comparisons.deviation.sameMonthLastYear).toMatchObject({
      status: 'sin_comparacion',
      reason: 'sin_informe',
    });

    const incompleteBase = unitAggregate({
      trips: [
        aggTrip({
          tripId: 'trip-incomplete-base',
          metrics: metrics({
            arrival: {
              measuredStops: 1,
              totalStops: 2,
              measuredOrders: 2,
              totalOrders: 3,
              arrivalDiffSecondsTotal: 120,
              arrivalDiffMinutesTotal: 2,
              complete: false,
            },
          }),
        }),
      ],
      pieces: [piece({ tripId: 'trip-incomplete-base', segmentId: 'seg-ib' })],
    });
    const incompleteCurrent = unitAggregate({
      trips: [
        aggTrip({
          tripId: 'trip-incomplete-current',
          metrics: metrics({
            expectedTime: { totalDiffSeconds: null, totalDiffMinutes: null, complete: false },
            arrival: {
              measuredStops: 1,
              totalStops: 2,
              measuredOrders: 2,
              totalOrders: 3,
              arrivalDiffSecondsTotal: 120,
              arrivalDiffMinutesTotal: 2,
              complete: false,
            },
          }),
        }),
      ],
      pieces: [piece({ tripId: 'trip-incomplete-current', segmentId: 'seg-ic' })],
    });
    const incompleteComparisons = buildUnitComparisons({
      currentState: incompleteCurrent.comparabilityState,
      current: {
        consumption: incompleteCurrent.consumption,
        deviation: incompleteCurrent.deviation,
        expectedTime: incompleteCurrent.expectedTime,
        arrival: incompleteCurrent.arrival,
      },
      previousMonth: '2026-10',
      sameMonthLastYear: '2025-11',
      retentionStartMonth: '2023-12',
      previousReportExists: true,
      sameMonthLastYearReportExists: true,
      previousBase: snapshot(incompleteBase),
      sameMonthLastYearBase: snapshot(base),
    });
    expect(incompleteComparisons.expectedTime.previousMonth.status).toBe('no_comparable');
    expect(incompleteComparisons.expectedTime.previousMonth.reason).toBe('metrica_incompleta');
    expect(incompleteComparisons.expectedTime.previousMonth.deltaAverageDiffMinutes).toBeNull();
    expect(incompleteComparisons.arrival.previousMonth.status).toBe('no_comparable');
    expect(incompleteComparisons.arrival.previousMonth.reason).toBe('metrica_incompleta');
    expect(incompleteComparisons.arrival.previousMonth.deltaAverageArrivalDiffMinutes).toBeNull();
  });

  it('uses sin_paradas_de_entrega for a load-only base or current period arrival comparison', () => {
    const loadOnly = unitAggregate({
      trips: [
        aggTrip({
          tripId: 'trip-load',
          isLoadOnly: true,
          metrics: metrics({
            arrival: {
              measuredStops: 0,
              totalStops: 0,
              measuredOrders: 0,
              totalOrders: 0,
              arrivalDiffSecondsTotal: null,
              arrivalDiffMinutesTotal: null,
              complete: true,
            },
          }),
        }),
      ],
      pieces: [piece({ tripId: 'trip-load', segmentId: 'seg-load' })],
    });
    const delivery = unitAggregate({
      trips: [aggTrip({ tripId: 'trip-delivery' })],
      pieces: [piece({ tripId: 'trip-delivery', segmentId: 'seg-delivery' })],
    });
    const snapshot = (agg: ReturnType<typeof unitAggregate>) => ({
      comparabilityState: agg.comparabilityState,
      consumption: agg.consumption,
      deviation: agg.deviation,
      expectedTime: agg.expectedTime,
      arrival: agg.arrival,
    });
    const comparisons = buildUnitComparisons({
      currentState: loadOnly.comparabilityState,
      current: {
        consumption: loadOnly.consumption,
        deviation: loadOnly.deviation,
        expectedTime: loadOnly.expectedTime,
        arrival: loadOnly.arrival,
      },
      previousMonth: '2026-10',
      sameMonthLastYear: '2025-11',
      retentionStartMonth: '2023-12',
      previousReportExists: true,
      sameMonthLastYearReportExists: true,
      previousBase: snapshot(delivery),
      sameMonthLastYearBase: snapshot(loadOnly),
    });
    expect(comparisons.arrival.previousMonth.status).toBe('no_comparable');
    expect(comparisons.arrival.previousMonth.reason).toBe('sin_paradas_de_entrega');
    expect(comparisons.arrival.sameMonthLastYear.status).toBe('no_comparable');
    expect(comparisons.arrival.sameMonthLastYear.reason).toBe('sin_paradas_de_entrega');
  });

  it('excludes incomplete comparable metrics from fleet context figures', () => {
    const fleet = aggregateFleetContext({
      trips: [
        aggTrip({ tripId: 'trip-1' }),
        aggTrip({
          tripId: 'trip-2',
          metrics: metrics({
            corridor: {
              sustainedExits: null,
              distanceOutsideM: null,
              timeOutsideSeconds: null,
              timeOutsideMinutes: null,
              complete: false,
            },
            expectedTime: { totalDiffSeconds: null, totalDiffMinutes: null, complete: false },
          }),
        }),
      ],
      pieces: [
        piece({ tripId: 'trip-1', segmentId: 'seg-1' }),
        piece({ tripId: 'trip-2', segmentId: 'seg-2' }),
      ],
      incompleteSegmentCount: 0,
    });
    expect(fleet.fleetContext.deviation.measuredTrips).toBe(1);
    expect(fleet.fleetContext.deviation.distanceOutsideMTotal).toBe(1200);
    expect(fleet.fleetContext.expectedTime.measuredTrips).toBe(1);
    expect(fleet.fleetContext.expectedTime.totalDiffSeconds).toBe(900);
    expect(fleet.fleetContext.expectedTime.totalDiffMinutes).toBe(15);
    expect(fleet.fleetContext.expectedTime.averageDiffMinutes).toBe(15);
  });

  it('keeps deviation, expected time and arrival comparable when only the fuel reference is missing', () => {
    const aggregate = unitAggregate({
      unit: { fuelReferenceL100km: null },
      pieces: [piece({ referenceL100km: null, comparisonEvaluatedAt: null })],
    });
    expect(aggregate.comparabilityState).toBe('sin_referencia');
    expect(aggregate.comparable).toBe(false);
    expect(aggregate.deviation).toMatchObject({ complete: true, comparable: true });
    expect(aggregate.expectedTime).toMatchObject({ complete: true, comparable: true });
    expect(aggregate.arrival).toMatchObject({ complete: true, comparable: true });
    expect(aggregate.deviation.reasons.some((reason) => reason.code === 'sin_referencia')).toBe(
      false,
    );
    expect(aggregate.expectedTime.reasons.some((reason) => reason.code === 'sin_referencia')).toBe(
      false,
    );
    expect(aggregate.arrival.reasons.some((reason) => reason.code === 'sin_referencia')).toBe(
      false,
    );

    const base = unitAggregate({
      trips: [aggTrip({ tripId: 'trip-base' })],
      pieces: [piece({ tripId: 'trip-base', segmentId: 'seg-base' })],
    });
    const snapshot = (agg: ReturnType<typeof unitAggregate>) => ({
      comparabilityState: agg.comparabilityState,
      consumption: agg.consumption,
      deviation: agg.deviation,
      expectedTime: agg.expectedTime,
      arrival: agg.arrival,
    });
    const currentComparisons = buildUnitComparisons({
      currentState: aggregate.comparabilityState,
      current: {
        consumption: aggregate.consumption,
        deviation: aggregate.deviation,
        expectedTime: aggregate.expectedTime,
        arrival: aggregate.arrival,
      },
      previousMonth: '2026-10',
      sameMonthLastYear: '2025-11',
      retentionStartMonth: '2023-12',
      previousReportExists: true,
      sameMonthLastYearReportExists: true,
      previousBase: snapshot(base),
      sameMonthLastYearBase: snapshot(base),
    });
    expect(currentComparisons.deviation.previousMonth.status).toBe('comparable');
    expect(currentComparisons.expectedTime.previousMonth.status).toBe('comparable');
    expect(currentComparisons.arrival.previousMonth.status).toBe('comparable');

    const baseComparisons = buildUnitComparisons({
      currentState: base.comparabilityState,
      current: {
        consumption: base.consumption,
        deviation: base.deviation,
        expectedTime: base.expectedTime,
        arrival: base.arrival,
      },
      previousMonth: '2026-10',
      sameMonthLastYear: '2025-11',
      retentionStartMonth: '2023-12',
      previousReportExists: true,
      sameMonthLastYearReportExists: true,
      previousBase: snapshot(aggregate),
      sameMonthLastYearBase: snapshot(aggregate),
    });
    expect(baseComparisons.deviation.previousMonth.status).toBe('comparable');
    expect(baseComparisons.expectedTime.previousMonth.status).toBe('comparable');
    expect(baseComparisons.arrival.previousMonth.status).toBe('comparable');
  });

  it('reports incomplete arrival instead of sin_paradas when every stop was excluded', () => {
    const aggregate = unitAggregate({
      trips: [
        aggTrip({
          tripId: 'trip-excluded-stops',
          metrics: metrics({
            arrival: {
              measuredStops: 0,
              totalStops: 2,
              measuredOrders: 0,
              totalOrders: 2,
              arrivalDiffSecondsTotal: null,
              arrivalDiffMinutesTotal: null,
              complete: false,
            },
          }),
        }),
      ],
      pieces: [piece({ tripId: 'trip-excluded-stops', segmentId: 'seg-excluded' })],
    });
    expect(aggregate.arrival.complete).toBe(false);
    expect(aggregate.arrival.comparable).toBe(false);
    expect(aggregate.arrival.reasons.some((reason) => reason.code === 'arribo_incompleto')).toBe(
      true,
    );
    const base = unitAggregate({
      trips: [aggTrip({ tripId: 'trip-base' })],
      pieces: [piece({ tripId: 'trip-base', segmentId: 'seg-base' })],
    });
    const comparisons = buildUnitComparisons({
      currentState: aggregate.comparabilityState,
      current: {
        consumption: aggregate.consumption,
        deviation: aggregate.deviation,
        expectedTime: aggregate.expectedTime,
        arrival: aggregate.arrival,
      },
      previousMonth: '2026-10',
      sameMonthLastYear: '2025-11',
      retentionStartMonth: '2023-12',
      previousReportExists: true,
      sameMonthLastYearReportExists: true,
      previousBase: {
        comparabilityState: base.comparabilityState,
        consumption: base.consumption,
        deviation: base.deviation,
        expectedTime: base.expectedTime,
        arrival: base.arrival,
      },
      sameMonthLastYearBase: null,
    });
    expect(comparisons.arrival.previousMonth.status).toBe('no_comparable');
    expect(comparisons.arrival.previousMonth.reason).toBe('metrica_incompleta');
    expect(comparisons.arrival.previousMonth.deltaAverageArrivalDiffMinutes).toBeNull();
  });
});

describe('E06 tracker coverage (A-E06-1)', () => {
  it('counts a link overlapping the month when its device is active at close', () => {
    const start = new Date('2026-11-01T06:00:00.000Z');
    const end = new Date('2026-12-01T06:00:00.000Z');
    expect(
      trackerCoversMonth(
        {
          unitId: 'u1',
          deviceId: 'd1',
          linkedAt: '2026-10-15T00:00:00.000Z',
          unlinkedAt: '2026-11-15T00:00:00.000Z',
          deviceIsActive: true,
        },
        start,
        end,
      ),
    ).toBe(true);
    expect(
      trackerCoversMonth(
        {
          unitId: 'u2',
          deviceId: 'd2',
          linkedAt: '2026-10-15T00:00:00.000Z',
          unlinkedAt: '2026-11-15T00:00:00.000Z',
          deviceIsActive: false,
        },
        start,
        end,
      ),
    ).toBe(false);
    expect(
      trackerCoversMonth(
        {
          unitId: 'u3',
          deviceId: 'd3',
          linkedAt: '2026-12-01T06:00:00.000Z',
          unlinkedAt: null,
          deviceIsActive: true,
        },
        start,
        end,
      ),
    ).toBe(false);
    const tracked = resolveTrackedUnitIds(
      [
        {
          unitId: 'u1',
          deviceId: 'd1',
          linkedAt: '2026-10-15T00:00:00.000Z',
          unlinkedAt: null,
          deviceIsActive: true,
        },
      ],
      start,
      end,
    );
    expect([...tracked]).toEqual(['u1']);
    const coverage = buildUnitTrackerCoverage([
      { unitId: 'u1', comparabilityState: 'comparable', hasTracker: true },
      { unitId: 'u2', comparabilityState: 'sin_referencia', hasTracker: true },
      { unitId: 'u3', comparabilityState: 'sin_datos_suficientes', hasTracker: false },
    ]);
    expect(coverage.unitsIncluded).toBe(3);
    expect(coverage.unitsWithData).toBe(2);
    expect(coverage.unitsWithTracker).toBe(2);
    expect(coverage.unitsWithTrackerWithData).toBe(2);
    expect(coverage.unitsWithTrackerComparable).toBe(1);
  });
});
