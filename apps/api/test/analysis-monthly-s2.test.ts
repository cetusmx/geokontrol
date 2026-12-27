import { describe, expect, it } from 'vitest';
import {
  MonthlyFleetContextSchema,
  MonthlyTripRowSchema,
  MonthlyUnitSummarySchema,
} from '@geokontrol/core';
import {
  mapFleetContext,
  mapTripRow,
  mapUnitReportRow,
  type MonthlyReportTripRow,
  type MonthlyUnitReportRow,
} from '../src/analysis/monthly/shared.js';

function unitRow(overrides: Partial<MonthlyUnitReportRow> = {}): MonthlyUnitReportRow {
  const comparisons = {
    previousMonth: {
      status: 'comparable',
      basisPeriod: '2026-10',
      reason: null,
      reasonDetail: null,
    },
    sameMonthLastYear: {
      status: 'sin_comparacion',
      basisPeriod: '2025-11',
      reason: 'sin_informe',
      reasonDetail: 'No hay informe cerrado para 2025-11.',
    },
  };
  return {
    id: '01950000-0000-7000-8000-000000009101',
    report_id: '01950000-0000-7000-8000-000000009001',
    period_month: '2026-11-01',
    unit_id: '01950000-0000-7000-8000-000000000101',
    unit_code: 'U-01',
    unit_plate: 'JHM-2481-A',
    unit_is_active: true,
    has_tracker: true,
    comparability_state: 'comparable',
    comparable: true,
    sample_status: 'suficiente',
    comparable_trips: 12,
    total_trips: 14,
    period_distance_km: '920.50',
    has_reference: true,
    reference_l100km: '8.10',
    reference_source: 'fuel_segment_comparisons',
    consumption: {
      consumptionL100km: '7.8500',
      consumptionKmPerL: '12.7389',
      deviationPct: '-3.09',
      deviationDirection: 'consume_menos',
      complete: true,
      comparable: true,
      reasons: [],
      comparisons: {
        previousMonth: {
          ...comparisons.previousMonth,
          currentConsumptionL100km: '7.8500',
          currentConsumptionKmPerL: '12.7389',
          basisConsumptionL100km: '7.6000',
          basisConsumptionKmPerL: '13.1579',
          deltaL100km: '+0.2500',
          deltaPct: '+3.29',
          direction: 'consume_mas',
        },
        sameMonthLastYear: {
          ...comparisons.sameMonthLastYear,
          currentConsumptionL100km: '7.8500',
          currentConsumptionKmPerL: '12.7389',
          basisConsumptionL100km: null,
          basisConsumptionKmPerL: null,
          deltaL100km: null,
          deltaPct: null,
          direction: null,
        },
      },
    },
    deviation: {
      sustainedExitsTotal: 1,
      distanceOutsideMTotal: 4800,
      timeOutsideSecondsTotal: 720,
      timeOutsideMinutesTotal: 12,
      averageSustainedExits: 0.08,
      averageDistanceOutsideM: 400,
      averageTimeOutsideMinutes: 1,
      measuredTrips: 12,
      complete: true,
      comparable: true,
      reasons: [],
      comparisons: {
        previousMonth: {
          ...comparisons.previousMonth,
          current: { sustainedExits: 1, distanceOutsideM: 4800, timeOutsideMinutes: 12 },
          basis: { sustainedExits: 0, distanceOutsideM: 0, timeOutsideMinutes: 0 },
          delta: { sustainedExits: 1, distanceOutsideM: 4800, timeOutsideMinutes: 12 },
        },
        sameMonthLastYear: {
          ...comparisons.sameMonthLastYear,
          current: { sustainedExits: 1, distanceOutsideM: 4800, timeOutsideMinutes: 12 },
          basis: { sustainedExits: 0, distanceOutsideM: 0, timeOutsideMinutes: 0 },
          delta: { sustainedExits: 0, distanceOutsideM: 0, timeOutsideMinutes: 0 },
        },
      },
    },
    expected_time: {
      totalDiffSeconds: 12840,
      totalDiffMinutes: 214,
      averageDiffMinutes: 18,
      measuredTrips: 12,
      complete: true,
      comparable: true,
      reasons: [],
      comparisons: {
        previousMonth: {
          ...comparisons.previousMonth,
          currentAverageDiffMinutes: 18,
          basisAverageDiffMinutes: 12,
          deltaAverageDiffMinutes: 6,
          currentTotalDiffMinutes: 214,
          basisTotalDiffMinutes: 132,
          deltaTotalDiffMinutes: 82,
        },
        sameMonthLastYear: {
          ...comparisons.sameMonthLastYear,
          currentAverageDiffMinutes: 18,
          basisAverageDiffMinutes: null,
          deltaAverageDiffMinutes: null,
          currentTotalDiffMinutes: 214,
          basisTotalDiffMinutes: null,
          deltaTotalDiffMinutes: null,
        },
      },
    },
    arrival: {
      measuredStops: 48,
      measuredOrders: 60,
      totalStops: 52,
      excludedStops: 4,
      arrivalDiffSecondsTotal: 20160,
      arrivalDiffMinutesTotal: 336,
      averageArrivalDiffMinutes: 7,
      loadOnlyTrips: 1,
      complete: false,
      comparable: false,
      reasons: [{ code: 'arribo_incompleto', detail: null }],
      comparisons: {
        previousMonth: {
          ...comparisons.previousMonth,
          status: 'no_comparable',
          reason: 'metrica_incompleta',
          reasonDetail: 'Arribo incompleto en el periodo.',
          currentAverageArrivalDiffMinutes: 7,
          basisAverageArrivalDiffMinutes: 5,
          deltaAverageArrivalDiffMinutes: null,
          currentMeasuredStops: 48,
          basisMeasuredStops: 40,
        },
        sameMonthLastYear: {
          ...comparisons.sameMonthLastYear,
          currentAverageArrivalDiffMinutes: 7,
          basisAverageArrivalDiffMinutes: null,
          deltaAverageArrivalDiffMinutes: null,
          currentMeasuredStops: 48,
          basisMeasuredStops: 0,
        },
      },
    },
    comparisons: {},
    coverage: {
      totalTrips: 14,
      comparableTrips: 12,
      nonComparableTrips: 2,
      coverageRatio: 0.8571,
      byReason: { cancelado: 2 },
      outOfPeriodCount: 0,
    },
    raw_data: {},
    ...overrides,
  };
}

describe('E06-S2 DTOs de desvío, diferencia esperada y arribo', () => {
  it('maps deviation, expected time and arrival blocks with completeness and comparisons', () => {
    const summary = mapUnitReportRow(
      unitRow(),
      { minComparableTrips: 3, minComparableKm: '100.0' },
    );
    const parsed = MonthlyUnitSummarySchema.parse(summary);
    expect(parsed.deviation).toMatchObject({
      sustainedExitsTotal: 1,
      distanceOutsideMTotal: 4800,
      timeOutsideSecondsTotal: 720,
      timeOutsideMinutesTotal: 12,
      averageSustainedExits: 0.08,
      averageDistanceOutsideM: 400,
      averageTimeOutsideMinutes: 1,
      measuredTrips: 12,
      complete: true,
      comparable: true,
    });
    expect(parsed.deviation.comparisons.previousMonth).toMatchObject({
      status: 'comparable',
      delta: { sustainedExits: 1, distanceOutsideM: 4800, timeOutsideMinutes: 12 },
    });
    expect(parsed.expectedTime).toMatchObject({
      totalDiffSeconds: 12840,
      totalDiffMinutes: 214,
      averageDiffMinutes: 18,
      measuredTrips: 12,
      complete: true,
      comparable: true,
    });
    expect(parsed.expectedTime.comparisons.previousMonth).toMatchObject({
      status: 'comparable',
      deltaAverageDiffMinutes: 6,
      deltaTotalDiffMinutes: 82,
    });
    expect(parsed.arrival).toMatchObject({
      measuredStops: 48,
      measuredOrders: 60,
      totalStops: 52,
      excludedStops: 4,
      averageArrivalDiffMinutes: 7,
      loadOnlyTrips: 1,
      complete: false,
      comparable: false,
    });
    expect(parsed.arrival.reasons[0]).toEqual({ code: 'arribo_incompleto', detail: null });
    expect(parsed.arrival.comparisons.previousMonth).toMatchObject({
      status: 'no_comparable',
      reason: 'metrica_incompleta',
      deltaAverageArrivalDiffMinutes: null,
    });
    expect(parsed.arrival.comparisons.sameMonthLastYear).toMatchObject({
      status: 'sin_comparacion',
      reason: 'sin_informe',
      currentMeasuredStops: 48,
      basisMeasuredStops: 0,
    });
  });

  it('provides safe default comparisons when a stored block lacks them', () => {
    const summary = mapUnitReportRow(
      unitRow({
        deviation: {
          sustainedExitsTotal: 0,
          distanceOutsideMTotal: 0,
          timeOutsideSecondsTotal: 0,
          timeOutsideMinutesTotal: 0,
          averageSustainedExits: 0,
          averageDistanceOutsideM: 0,
          averageTimeOutsideMinutes: 0,
          measuredTrips: 0,
          complete: false,
          comparable: false,
          reasons: [{ code: 'sin_datos_suficientes', detail: null }],
        },
        expected_time: {
          totalDiffSeconds: 0,
          totalDiffMinutes: 0,
          averageDiffMinutes: 0,
          measuredTrips: 0,
          complete: false,
          comparable: false,
          reasons: [{ code: 'sin_datos_suficientes', detail: null }],
        },
        arrival: {
          measuredStops: 0,
          measuredOrders: 0,
          totalStops: 0,
          excludedStops: 0,
          arrivalDiffSecondsTotal: 0,
          arrivalDiffMinutesTotal: 0,
          averageArrivalDiffMinutes: null,
          loadOnlyTrips: 0,
          complete: false,
          comparable: false,
          reasons: [{ code: 'sin_datos_suficientes', detail: null }],
        },
      }),
      { minComparableTrips: 3, minComparableKm: '100.0' },
    );
    expect(summary.deviation.comparisons.previousMonth.status).toBe('sin_comparacion');
    expect(summary.deviation.comparisons.previousMonth.basisPeriod).toBe('2026-10');
    expect(summary.expectedTime.comparisons.sameMonthLastYear.basisPeriod).toBe('2025-11');
    expect(summary.arrival.comparisons.previousMonth.basisPeriod).toBe('2026-10');
    expect(summary.arrival.averageArrivalDiffMinutes).toBeNull();
  });

  it('uses top-level comparisons column when embedded block comparisons are absent', () => {
    const row = unitRow();
    const deviationObj = { ...(row.deviation as Record<string, unknown>) };
    delete deviationObj.comparisons;
    const topComparison = {
      status: 'comparable',
      basisPeriod: '2026-10',
      reason: null,
      reasonDetail: null,
      current: { sustainedExits: 1, distanceOutsideM: 4800, timeOutsideMinutes: 12 },
      basis: { sustainedExits: 0, distanceOutsideM: 0, timeOutsideMinutes: 0 },
      delta: { sustainedExits: 1, distanceOutsideM: 4800, timeOutsideMinutes: 12 },
    };
    const summary = mapUnitReportRow(
      unitRow({
        deviation: deviationObj,
        comparisons: {
          deviation: {
            previousMonth: topComparison,
            sameMonthLastYear: {
              ...topComparison,
              status: 'sin_comparacion',
              reason: 'sin_informe',
              basisPeriod: '2025-11',
              delta: { sustainedExits: 0, distanceOutsideM: 0, timeOutsideMinutes: 0 },
            },
          },
        },
      }),
      { minComparableTrips: 3, minComparableKm: '100.0' },
    );
    expect(summary.deviation.comparisons.previousMonth).toEqual(topComparison);
    expect(summary.deviation.comparisons.sameMonthLastYear.status).toBe('sin_comparacion');
  });

  it('maps fleet context figures for deviation, expected time and arrival as context only', () => {
    const context = mapFleetContext({
      contextOnly: true,
      note: 'Es contexto del periodo.',
      consumptionL100km: '7.1200',
      consumptionKmPerL: '14.0449',
      totalDistanceM: 900_000,
      totalLiters: '64.08',
      segmentCount: 10,
      incompleteSegmentCount: 1,
      deviation: {
        sustainedExitsTotal: 1,
        distanceOutsideMTotal: 4800,
        timeOutsideSecondsTotal: 720,
        timeOutsideMinutesTotal: 12,
        measuredTrips: 12,
      },
      expectedTime: {
        averageDiffMinutes: 18,
        totalDiffMinutes: 214,
        totalDiffSeconds: 12840,
        measuredTrips: 12,
      },
      arrival: {
        averageArrivalDiffMinutes: 7,
        measuredStops: 48,
        totalStops: 52,
      },
    });
    const parsed = MonthlyFleetContextSchema.parse(context);
    expect(parsed.contextOnly).toBe(true);
    expect(parsed.deviation).toMatchObject({ sustainedExitsTotal: 1, measuredTrips: 12 });
    expect(parsed.expectedTime).toMatchObject({
      averageDiffMinutes: 18,
      totalDiffMinutes: 214,
      totalDiffSeconds: 12840,
      measuredTrips: 12,
    });
    expect(parsed.arrival).toEqual({
      averageArrivalDiffMinutes: 7,
      measuredStops: 48,
      totalStops: 52,
    });
  });

  it('maps trip rows with metrics and trip fuel attribution as reparto del tramo', () => {
    const row: MonthlyReportTripRow = {
      id: '01950000-0000-7000-8000-000000009201',
      report_id: '01950000-0000-7000-8000-000000009001',
      period_month: '2026-11-01',
      unit_id: '01950000-0000-7000-8000-000000000101',
      trip_id: '01950000-0000-7000-8000-000000000201',
      trip_number: 42,
      operational_date: '2026-11-16',
      trip_status: 'cerrado',
      comparable: true,
      label: 'comparable',
      reason_code: null,
      reason_detail: null,
      is_load_only: false,
      delivery_stop_count: 3,
      verdict: 'completo',
      verdict_frozen_at: '2026-11-17T00:00:00.000Z',
      excluded_by: null,
      excluded_by_name: null,
      excluded_at: null,
      exclusion_reason: null,
      cancelled_at: null,
      cancel_reason: null,
      summary_status: 'listo',
      summary_calculated_at: '2026-11-17T00:00:00.000Z',
      content_frozen_at: '2026-11-17T00:00:00.000Z',
      fuel_frozen_at: '2026-11-17T00:00:00.000Z',
      metrics: {
        corridor: {
          sustainedExits: 1,
          distanceOutsideM: 4800,
          timeOutsideSeconds: 720,
          timeOutsideMinutes: 12,
          complete: true,
        },
        expectedTime: { totalDiffSeconds: 1380, totalDiffMinutes: 23, complete: true },
        arrival: {
          measuredStops: 3,
          totalStops: 3,
          measuredOrders: 4,
          totalOrders: 4,
          arrivalDiffSecondsTotal: 540,
          arrivalDiffMinutesTotal: 9,
          complete: true,
        },
      },
      fuel: {
        status: 'con_atribucion',
        attributionKind: 'reparto_del_tramo',
        complete: true,
        comparable: true,
        items: [
          {
            segmentId: '01950000-0000-7000-8000-000000008001',
            segmentStatus: 'cerrado',
            openedAt: '2026-11-14T12:10:00.000Z',
            closedAt: '2026-11-15T18:40:00.000Z',
            segmentFrozenAt: null,
            portion: 'completa',
            attributionKind: 'reparto_del_tramo',
            distanceM: 400_000,
            shareRatio: '1.00000000',
            litersAttributed: '18.40',
            costMxnAttributed: '460.00',
            segmentCompleteness: 'completo',
            segmentIncompleteReasons: [],
            referenceL100km: '8.10',
          },
        ],
        totals: { liters: '18.40', costMxn: '460.00' },
        openSegment: null,
        frozenAt: '2026-11-17T00:00:00.000Z',
        isFrozen: true,
        reasons: [],
      },
      unit_code: 'U-01',
      unit_plate: 'JHM-2481-A',
    };
    const trip = mapTripRow(row);
    const parsed = MonthlyTripRowSchema.parse(trip);
    expect(parsed.metrics.corridor).toMatchObject({
      sustainedExits: 1,
      distanceOutsideM: 4800,
      timeOutsideSeconds: 720,
      timeOutsideMinutes: 12,
      complete: true,
    });
    expect(parsed.metrics.expectedTime).toEqual({
      totalDiffSeconds: 1380,
      totalDiffMinutes: 23,
      complete: true,
    });
    expect(parsed.metrics.arrival).toMatchObject({
      measuredStops: 3,
      totalStops: 3,
      measuredOrders: 4,
      totalOrders: 4,
      arrivalDiffSecondsTotal: 540,
      arrivalDiffMinutesTotal: 9,
      complete: true,
    });
    expect(parsed.fuel.attributionKind).toBe('reparto_del_tramo');
    expect(parsed.fuel.items[0]!.attributionKind).toBe('reparto_del_tramo');
    expect(parsed.fuel.totals).toEqual({ liters: '18.40', costMxn: '460.00' });
  });
});
