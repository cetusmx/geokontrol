import { describe, expect, it } from 'vitest';
import {
  NonComparableTripRowSchema,
  type NonComparableTripRow,
} from '@geokontrol/core';
import type { DbClient } from '../src/db.js';
import {
  loadMonthlySettings,
  mapCoverage,
  mapIncompleteSegment,
  mapNonComparableTripRow,
  mapOutOfPeriod,
  mapTripRow,
  type MonthlyReportSegmentRow,
  type MonthlyReportTripRow,
} from '../src/analysis/monthly/shared.js';

function tripRow(overrides: Partial<MonthlyReportTripRow> = {}): MonthlyReportTripRow {
  return {
    id: '01950000-0000-7000-8000-000000009101',
    report_id: '01950000-0000-7000-8000-000000009001',
    period_month: '2026-11-01',
    unit_id: '01950000-0000-7000-8000-000000000101',
    trip_id: '01950000-0000-7000-8000-000000000201',
    trip_number: 46,
    operational_date: '2026-11-16',
    trip_status: 'cerrado',
    comparable: false,
    label: 'excluido',
    reason_code: 'excluido',
    reason_detail: 'La unidad salió con carga ajena al viaje',
    is_load_only: false,
    delivery_stop_count: 2,
    verdict: 'excluido',
    verdict_frozen_at: '2026-11-16T22:00:00.000Z',
    excluded_by: '01950000-0000-7000-8000-000000000011',
    excluded_by_name: 'Supervisora E06 S3',
    excluded_at: '2026-11-16T21:00:00.000Z',
    exclusion_reason: 'La unidad salió con carga ajena al viaje',
    cancelled_at: null,
    cancel_reason: null,
    summary_status: 'listo',
    summary_calculated_at: '2026-11-17T00:00:00.000Z',
    content_frozen_at: '2026-11-17T00:00:00.000Z',
    fuel_frozen_at: '2026-11-17T00:00:00.000Z',
    metrics: {
      corridor: {
        sustainedExits: null,
        distanceOutsideM: null,
        timeOutsideSeconds: null,
        timeOutsideMinutes: null,
        complete: null,
      },
      expectedTime: { totalDiffSeconds: null, totalDiffMinutes: null, complete: null },
      arrival: {
        measuredStops: 0,
        totalStops: 0,
        measuredOrders: 0,
        totalOrders: 0,
        arrivalDiffSecondsTotal: null,
        arrivalDiffMinutesTotal: null,
        complete: null,
      },
    },
    fuel: {
      status: 'sin_atribucion',
      attributionKind: 'reparto_del_tramo',
      complete: false,
      comparable: false,
      items: [],
      totals: null,
      openSegment: null,
      frozenAt: null,
      isFrozen: false,
      reasons: [],
    },
    unit_code: 'U-01',
    unit_plate: 'JHM-2481-A',
    ...overrides,
  };
}

describe('E06-S3 DTOs de viajes no comparables, cobertura y configuración', () => {
  it('mapea cancelado, excluido, incompleto y fuera de periodo con sus datos de detalle', () => {
    const cancelled = mapNonComparableTripRow(
      tripRow({
        trip_id: '01950000-0000-7000-8000-000000000202',
        trip_number: 47,
        trip_status: 'cancelado',
        label: 'cancelado',
        reason_code: 'cancelado',
        reason_detail: 'El pedido se canceló antes de salir',
        verdict: 'excluido',
        excluded_by_name: null,
        excluded_at: null,
        exclusion_reason: 'cancelado',
        cancelled_at: '2026-11-15T13:45:00.000Z',
        cancel_reason: 'El pedido se canceló antes de salir',
        operational_date: '2026-11-15',
      }),
    );
    expect(NonComparableTripRowSchema.safeParse(cancelled).success).toBe(true);
    expect(cancelled).toMatchObject({
      label: 'cancelado',
      reasonCode: 'cancelado',
      cancelledAt: '2026-11-15T13:45:00.000Z',
      cancelReason: 'El pedido se canceló antes de salir',
      comparable: false,
      unitId: '01950000-0000-7000-8000-000000000101',
      unitCode: 'U-01',
      unitPlate: 'JHM-2481-A',
      periodMonth: '2026-11',
      operationalDateOriginal: '2026-11-15',
    });
    expect(cancelled.metrics.corridor.complete).toBeNull();
    expect(cancelled.fuel.status).toBe('sin_atribucion');
    expect(cancelled.fuel.attributionKind).toBe('reparto_del_tramo');

    const excluded = mapNonComparableTripRow(tripRow());
    expect(excluded).toMatchObject({
      label: 'excluido',
      reasonCode: 'excluido',
      excludedByName: 'Supervisora E06 S3',
      excludedAt: '2026-11-16T21:00:00.000Z',
      exclusionReason: 'La unidad salió con carga ajena al viaje',
      verdict: 'excluido',
    });

    const incomplete = mapNonComparableTripRow(
      tripRow({
        trip_id: '01950000-0000-7000-8000-000000000203',
        label: 'incompleto',
        reason_code: 'incompleto',
        reason_detail: 'Cobertura de telemetría insuficiente: 62 % (mínimo 80 %).',
        verdict: 'incompleto',
        excluded_by_name: null,
        excluded_at: null,
        exclusion_reason: null,
      }),
    );
    expect(incomplete).toMatchObject({
      label: 'incompleto',
      reasonCode: 'incompleto',
      reasonDetail: 'Cobertura de telemetría insuficiente: 62 % (mínimo 80 %).',
      verdict: 'incompleto',
    });

    const outOfPeriod = mapNonComparableTripRow(
      tripRow({
        trip_id: '01950000-0000-7000-8000-000000000204',
        label: 'fuera_de_periodo',
        reason_code: 'fuera_de_periodo',
        reason_detail: 'Fecha operativa 2026-12-01 fuera de 2026-11.',
        operational_date: '2026-12-01',
        verdict: 'completo',
        excluded_by_name: null,
        excluded_at: null,
        exclusion_reason: null,
      }),
    );
    expect(outOfPeriod).toMatchObject({
      label: 'fuera_de_periodo',
      reasonCode: 'fuera_de_periodo',
      periodMonth: '2026-11',
      operationalDateOriginal: '2026-12-01',
    });
    expect(mapTripRow(tripRow()).comparable).toBe(false);
  });

  it('mapea cobertura con porcentaje, conteo por motivo y fuera de periodo', () => {
    const coverage = mapCoverage({
      totalTrips: 61,
      comparableTrips: 48,
      nonComparableTrips: 13,
      coverageRatio: 0.7869,
      byReason: { cancelado: 2, excluido: 2, fuera_de_periodo: 1, cero: 0 },
      outOfPeriodCount: 1,
    });
    expect(coverage).toEqual({
      totalTrips: 61,
      comparableTrips: 48,
      nonComparableTrips: 13,
      coverageRatio: 0.7869,
      byReason: { cancelado: 2, excluido: 2, fuera_de_periodo: 1 },
      outOfPeriodCount: 1,
    });
    expect(
      mapCoverage({
        totalTrips: 0,
        comparableTrips: 0,
        nonComparableTrips: 0,
        coverageRatio: null,
        byReason: {},
        outOfPeriodCount: 0,
      }),
    ).toMatchObject({ coverageRatio: null, totalTrips: 0 });
  });

  it('mapea tramos fuera del consumo comparable con motivo y reparto del tramo', () => {
    const row: MonthlyReportSegmentRow = {
      id: '01950000-0000-7000-8000-000000009301',
      report_id: '01950000-0000-7000-8000-000000009001',
      period_month: '2026-11-01',
      unit_id: '01950000-0000-7000-8000-000000000101',
      segment_id: '01950000-0000-7000-8000-000000008001',
      segment_status: 'abierto',
      opened_at: '2026-11-21T07:30:00.000Z',
      closed_at: null,
      liters: '38.20',
      cost_mxn: '764.00',
      completeness: 'sin_calcular',
      incomplete_reasons: [],
      reason_codes: ['tramo_abierto', 'atribucion_en_calculo'],
      frozen_at: null,
      calculated_at: null,
      attribution_kind: 'reparto_del_tramo',
      unit_code: 'U-06',
    };
    const segment = mapIncompleteSegment(row, row.report_id, row.unit_code);
    expect(segment).toMatchObject({
      reportId: row.report_id,
      periodMonth: '2026-11',
      unitCode: 'U-06',
      segmentStatus: 'abierto',
      closedAt: null,
      liters: '38.20',
      costMxn: '764.00',
      attributionKind: 'reparto_del_tramo',
      reasonCodes: ['tramo_abierto', 'atribucion_en_calculo'],
    });
  });

  it('lee umbrales configurables de company_settings y usa defaults si faltan o son inválidos', async () => {
    const configuredDb = {
      query: async () => ({
        rows: [
          {
            verdict_reconciliation_hours: 48,
            monthly_min_comparable_trips: 7,
            monthly_min_comparable_km: '250.5',
          },
        ],
      }),
    } as unknown as DbClient;
    await expect(loadMonthlySettings(configuredDb)).resolves.toEqual({
      verdictReconciliationHours: 48,
      minComparableTrips: 7,
      minComparableKm: 250.5,
    });

    const defaultDb = {
      query: async () => ({
        rows: [
          {
            verdict_reconciliation_hours: null,
            monthly_min_comparable_trips: null,
            monthly_min_comparable_km: null,
          },
        ],
      }),
    } as unknown as DbClient;
    await expect(loadMonthlySettings(defaultDb)).resolves.toEqual({
      verdictReconciliationHours: 72,
      minComparableTrips: 3,
      minComparableKm: 100,
    });

    const invalidDb = {
      query: async () => ({ rows: [] }),
    } as unknown as DbClient;
    await expect(loadMonthlySettings(invalidDb)).resolves.toEqual({
      verdictReconciliationHours: 72,
      minComparableTrips: 3,
      minComparableKm: 100,
    });
  });

  it('extrae fuera de periodo y sus viajes del snapshot del informe', () => {
    const out = mapOutOfPeriod({
      count: 1,
      trips: [
        {
          tripId: '01950000-0000-7000-8000-000000000204',
          reasonCode: 'fuera_de_periodo',
        },
      ],
    });
    expect(out.count).toBe(1);
    expect(out.trips).toHaveLength(1);
    expect(mapOutOfPeriod(null)).toEqual({ count: 0, trips: [] });
    const typed: NonComparableTripRow[] = out.trips;
    expect(typed[0]!.tripId).toBe('01950000-0000-7000-8000-000000000204');
  });
});
