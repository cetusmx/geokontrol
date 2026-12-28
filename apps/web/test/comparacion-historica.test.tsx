import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import type {
  MonthlyFleetReport,
  MonthlyPeriodMeta,
  MonthlyReportView,
  MonthlyUnitReport,
  MonthlyUnitSummary,
  MonthlyUnitView,
  NonComparableListResponse,
  NonComparableTripRow,
  Role,
} from '@geokontrol/core';
import { AuthProvider } from '../src/auth/AuthContext.js';
import { AppRoutes } from '../src/App.js';
import {
  groupedReasonEntries,
  incompleteSegmentReasonLabel,
  nonComparableMetricsText,
  sortedReasonEntries,
} from '../src/pages/analisis/comparacion-historica/helpers.js';

const USER_ID = '01950000-0000-7000-8000-000000000001';
const UNIT_ID = '01950000-0000-7000-8000-000000000101';
const UNIT_ID_2 = '01950000-0000-7000-8000-000000000102';
const TRIP_ID = '01950000-0000-7000-8000-000000000201';
const MONTH = '2026-11';

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

function roleUser(role: Role) {
  return {
    id: USER_ID,
    username: `u.${role}`,
    fullName: role === 'supervisor' ? 'Supervisora López' : 'Dueño General',
    role,
    mustChangePassword: false,
  };
}

function periodMeta(status: MonthlyPeriodMeta['status'] = 'cerrado'): MonthlyPeriodMeta {
  return {
    month: MONTH,
    periodStartDate: '2026-11-01',
    periodEndDate: '2026-11-30',
    timezone: 'America/Mexico_City',
    status,
    generatedAt: status === 'cerrado' ? '2026-12-01T06:05:00.000Z' : null,
    closedAt: status === 'cerrado' ? '2026-12-01T06:05:00.000Z' : null,
    closeReason: status === 'cerrado' ? 'viajes_congelados' : null,
    closeDeadlineAt: '2026-12-03T06:00:00.000Z',
    deadlinePassed: true,
    reconciliationHours: 72,
    thresholds: { minComparableTrips: 3, minComparableKm: '100.0' },
    retention: { months: 36, startDate: '2023-12-01', timezone: 'America/Mexico_City' },
    retentionStartMonth: '2023-12',
    lastClosedMonth: status === 'cerrado' ? MONTH : null,
    reportId: status === 'cerrado' ? '01950000-0000-7000-8000-000000009001' : null,
    calculatorVersion: status === 'cerrado' ? 1 : null,
    methodNote: 'Nota de método del informe: Σ litros / Σ km × 100.',
    trackerDefinition: {
      code: 'vinculo_vigente_en_mes',
      status: 'aprobada',
      text: 'Vínculo vigente en el mes con localizador activo al cierre.',
    },
  };
}

function summary(overrides: Partial<MonthlyUnitSummary> = {}): MonthlyUnitSummary {
  const baseComparison = {
    status: 'comparable' as const,
    basisPeriod: '2026-10',
    reason: null,
    reasonDetail: null,
  };
  return {
    unitId: UNIT_ID,
    code: 'U-01',
    plate: 'JHM-2481-A',
    isActive: true,
    hasTracker: true,
    comparabilityState: 'comparable',
    comparable: true,
    sample: {
      minComparableTrips: 3,
      minComparableKm: '100.0',
      comparableTrips: 12,
      totalTrips: 14,
      periodDistanceKm: '920.50',
      meetsThreshold: true,
      status: 'suficiente',
    },
    coverage: {
      totalTrips: 14,
      comparableTrips: 12,
      nonComparableTrips: 2,
      coverageRatio: 0.8571,
      byReason: { cancelado: 2 },
      outOfPeriodCount: 0,
    },
    hasReference: true,
    referenceL100km: '8.10',
    referenceKmPerL: '12.3457',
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
          ...baseComparison,
          currentConsumptionL100km: '7.8500',
          currentConsumptionKmPerL: '12.7389',
          basisConsumptionL100km: '7.6000',
          basisConsumptionKmPerL: '13.1579',
          deltaL100km: '+0.2500',
          deltaPct: '+3.29',
          direction: 'consume_mas',
        },
        sameMonthLastYear: {
          ...baseComparison,
          basisPeriod: '2025-11',
          status: 'sin_comparacion',
          reason: 'sin_informe',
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
          ...baseComparison,
          current: { sustainedExits: 1, distanceOutsideM: 4800, timeOutsideMinutes: 12 },
          basis: { sustainedExits: 0, distanceOutsideM: 0, timeOutsideMinutes: 0 },
          delta: { sustainedExits: 1, distanceOutsideM: 4800, timeOutsideMinutes: 12 },
        },
        sameMonthLastYear: {
          ...baseComparison,
          basisPeriod: '2025-11',
          status: 'sin_comparacion',
          reason: 'sin_informe',
          current: { sustainedExits: 1, distanceOutsideM: 4800, timeOutsideMinutes: 12 },
          basis: { sustainedExits: 0, distanceOutsideM: 0, timeOutsideMinutes: 0 },
          delta: { sustainedExits: 0, distanceOutsideM: 0, timeOutsideMinutes: 0 },
        },
      },
    },
    expectedTime: {
      totalDiffSeconds: 12840,
      totalDiffMinutes: 214,
      averageDiffMinutes: 18,
      measuredTrips: 12,
      complete: true,
      comparable: true,
      reasons: [],
      comparisons: {
        previousMonth: {
          ...baseComparison,
          currentAverageDiffMinutes: 18,
          basisAverageDiffMinutes: 12,
          deltaAverageDiffMinutes: 6,
          currentTotalDiffMinutes: 214,
          basisTotalDiffMinutes: 132,
          deltaTotalDiffMinutes: 82,
        },
        sameMonthLastYear: {
          ...baseComparison,
          basisPeriod: '2025-11',
          status: 'sin_comparacion',
          reason: 'sin_informe',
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
      loadOnlyTrips: 0,
      complete: false,
      comparable: false,
      reasons: [{ code: 'arribo_incompleto', detail: null }],
      comparisons: {
        previousMonth: {
          ...baseComparison,
          currentAverageArrivalDiffMinutes: 7,
          basisAverageArrivalDiffMinutes: 5,
          deltaAverageArrivalDiffMinutes: 2,
          currentMeasuredStops: 48,
          basisMeasuredStops: 40,
        },
        sameMonthLastYear: {
          ...baseComparison,
          basisPeriod: '2025-11',
          status: 'sin_comparacion',
          reason: 'sin_informe',
          currentAverageArrivalDiffMinutes: 7,
          basisAverageArrivalDiffMinutes: null,
          deltaAverageArrivalDiffMinutes: null,
          currentMeasuredStops: 48,
          basisMeasuredStops: 0,
        },
      },
    },
    ...overrides,
  };
}

function fleetReport(overrides: Partial<MonthlyFleetReport> = {}): MonthlyFleetReport {
  const u01 = summary();
  const u04 = summary({
    unitId: UNIT_ID_2,
    code: 'U-04',
    plate: 'JHM-1120-F',
    hasTracker: false,
    comparabilityState: 'sin_referencia',
    comparable: false,
    hasReference: false,
    referenceL100km: null,
    referenceKmPerL: null,
    consumption: {
      ...u01.consumption,
      deviationPct: null,
      deviationDirection: null,
      comparable: false,
      reasons: [{ code: 'sin_referencia', detail: null }],
    },
  });
  const u06 = summary({
    unitId: '01950000-0000-7000-8000-000000000106',
    code: 'U-06',
    plate: 'GTO-4480-E',
    hasTracker: false,
    comparabilityState: 'muestra_insuficiente',
    comparable: false,
    sample: {
      minComparableTrips: 3,
      minComparableKm: '100.0',
      comparableTrips: 2,
      totalTrips: 4,
      periodDistanceKm: '64.00',
      meetsThreshold: false,
      status: 'insuficiente',
    },
    consumption: {
      ...u01.consumption,
      consumptionL100km: '8.6000',
      consumptionKmPerL: '11.6279',
      deviationPct: null,
      deviationDirection: null,
      comparable: false,
      reasons: [{ code: 'muestra_insuficiente', detail: null }],
    },
  });
  const u07 = summary({
    unitId: '01950000-0000-7000-8000-000000000107',
    code: 'U-07',
    plate: 'JHM-6631-G',
    hasTracker: false,
    comparabilityState: 'sin_datos_suficientes',
    comparable: false,
    sample: {
      minComparableTrips: 3,
      minComparableKm: '100.0',
      comparableTrips: 0,
      totalTrips: 3,
      periodDistanceKm: '0.00',
      meetsThreshold: false,
      status: 'sin_datos',
    },
    consumption: {
      ...u01.consumption,
      consumptionL100km: null,
      consumptionKmPerL: null,
      deviationPct: null,
      deviationDirection: null,
      comparable: false,
      reasons: [{ code: 'sin_datos_suficientes', detail: null }],
    },
  });
  return {
    reportId: '01950000-0000-7000-8000-000000009001',
    month: MONTH,
    generatedAt: '2026-12-01T06:05:00.000Z',
    closedAt: '2026-12-01T06:05:00.000Z',
    closeReason: 'viajes_congelados',
    timezone: 'America/Mexico_City',
    reconciliationHours: 72,
    thresholds: { minComparableTrips: 3, minComparableKm: '100.0' },
    methodNote: 'Nota de método del informe: Σ litros / Σ km × 100.',
    empty: false,
    coverage: {
      totalTrips: 61,
      comparableTrips: 48,
      nonComparableTrips: 13,
      coverageRatio: 0.7869,
      byReason: { cancelado: 2, excluido: 2, fuera_de_periodo: 1 },
      outOfPeriodCount: 1,
    },
    fleetContext: {
      contextOnly: true,
      note: 'Es contexto del periodo: no es la vara de comparación.',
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
    },
    unitCoverage: {
      definitionCode: 'vinculo_vigente_en_mes',
      definitionStatus: 'aprobada',
      definitionText: 'Vínculo vigente en el mes con localizador activo al cierre.',
      unitsIncluded: 4,
      unitsWithData: 3,
      unitsByState: {
        comparable: 1,
        sin_referencia: 1,
        muestra_insuficiente: 1,
        sin_datos_suficientes: 1,
      },
      unitsWithTracker: 1,
      unitsWithTrackerWithData: 1,
      unitsWithTrackerComparable: 1,
    },
    units: [u01, u04, u06, u07],
    incompleteSegments: [
      {
        reportId: '01950000-0000-7000-8000-000000009001',
        periodMonth: MONTH,
        unitId: UNIT_ID,
        unitCode: 'U-01',
        segmentId: '01950000-0000-7000-8000-000000008001',
        segmentStatus: 'cerrado',
        openedAt: '2026-11-14T12:10:00.000Z',
        closedAt: '2026-11-15T18:40:00.000Z',
        liters: '62.40',
        costMxn: '1248.00',
        attributionKind: 'reparto_del_tramo',
        completeness: 'incompleto',
        incompleteReasons: [],
        reasonCodes: ['tramo_incompleto'],
        frozenAt: null,
        calculatedAt: null,
      },
    ],
    outOfPeriod: {
      count: 1,
      trips: [nonComparableTrip({ reasonCode: 'fuera_de_periodo', label: 'fuera_de_periodo' })],
    },
    sourceSnapshot: {},
    ...overrides,
  };
}

function nonComparableTrip(
  overrides: Partial<NonComparableTripRow> = {},
): NonComparableTripRow {
  return {
    tripId: TRIP_ID,
    tripNumber: 57,
    operationalDate: '2026-12-01',
    status: 'cerrado',
    isLoadOnly: false,
    comparable: false,
    label: 'fuera_de_periodo',
    reasonCode: 'fuera_de_periodo',
    reasonDetail: 'Fecha operativa fuera de noviembre 2026.',
    verdict: 'completo',
    verdictFrozenAt: null,
    excludedByName: null,
    excludedAt: null,
    exclusionReason: null,
    cancelledAt: null,
    cancelReason: null,
    summaryStatus: 'listo',
    summaryCalculatedAt: null,
    contentFrozenAt: null,
    fuelFrozenAt: null,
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
    unitId: UNIT_ID_2,
    unitCode: 'U-04',
    unitPlate: 'JHM-1120-F',
    periodMonth: MONTH,
    operationalDateOriginal: '2026-12-01',
    ...overrides,
  };
}

function unitReport(overrides: Partial<MonthlyUnitReport> = {}): MonthlyUnitReport {
  const base = summary();
  return {
    ...base,
    reportId: '01950000-0000-7000-8000-000000009001',
    month: MONTH,
    generatedAt: '2026-12-01T06:05:00.000Z',
    reference: {
      referenceL100km: '8.10',
      referenceKmPerL: '12.3457',
      hasReference: true,
      source: 'fuel_segment_comparisons',
      segmentId: '01950000-0000-7000-8000-000000008001',
      evaluatedAt: '2026-11-15T18:40:00.000Z',
      preserved: true,
    },
    rawData: { comparableTrips: 12 },
    trips: [
      {
        tripId: TRIP_ID,
        tripNumber: 42,
        operationalDate: '2026-11-16',
        status: 'cerrado',
        isLoadOnly: false,
        comparable: true,
        label: 'comparable',
        reasonCode: null,
        reasonDetail: null,
        verdict: 'completo',
        verdictFrozenAt: '2026-11-17T00:00:00.000Z',
        excludedByName: null,
        excludedAt: null,
        exclusionReason: null,
        cancelledAt: null,
        cancelReason: null,
        summaryStatus: 'listo',
        summaryCalculatedAt: '2026-11-17T00:00:00.000Z',
        contentFrozenAt: '2026-11-17T00:00:00.000Z',
        fuelFrozenAt: '2026-11-17T00:00:00.000Z',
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
          items: [],
          totals: { liters: '18.40', costMxn: '460.00' },
          openSegment: null,
          frozenAt: '2026-11-17T00:00:00.000Z',
          isFrozen: true,
          reasons: [],
        },
      },
    ],
    nonComparableTrips: [],
    incompleteSegments: fleetReport().incompleteSegments,
    ...overrides,
  };
}

function nonComparableList(
  overrides: Partial<NonComparableListResponse> = {},
): NonComparableListResponse {
  return {
    items: [
      nonComparableTrip(),
      nonComparableTrip({
        tripId: '01950000-0000-7000-8000-000000000202',
        tripNumber: 46,
        label: 'cancelado',
        reasonCode: 'cancelado',
        reasonDetail: null,
        cancelledAt: '2026-11-15T13:45:00.000Z',
        cancelReason: 'El pedido se canceló antes de salir',
        operationalDate: '2026-11-15',
        operationalDateOriginal: '2026-11-15',
      }),
    ],
    nextCursor: null,
    counts: { total: 2, byReason: { fuera_de_periodo: 1, cancelado: 1 } },
    filters: { month: MONTH, unitId: null, reason: null },
    period: periodMeta('cerrado'),
    ...overrides,
  };
}

interface MockOptions {
  role?: Role;
  monthly?: (url: URL) => Response;
  unit?: (url: URL) => Response;
  list?: (url: URL) => Response;
  exportCsv?: () => Response;
  print?: () => Response;
}

function mockApi(options: MockOptions = {}) {
  const calls: Array<{ url: string; method: string }> = [];
  const role = options.role ?? 'supervisor';
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const urlString = String(input);
    const url = new URL(urlString, 'http://localhost');
    const method = (init?.method ?? 'GET').toUpperCase();
    calls.push({ url: urlString, method });
    if (url.pathname.endsWith('/auth/me')) {
      return jsonResponse({
        user: roleUser(role),
        companyConfigured: true,
        distributionCenter: { lat: 21.1, lng: -101.6 },
      });
    }
    if (url.pathname.endsWith('/fuel/units')) {
      return jsonResponse({
        items: [
          { id: UNIT_ID, code: 'U-01', plate: 'JHM-2481-A', isActive: true },
          { id: UNIT_ID_2, code: 'U-04', plate: 'JHM-1120-F', isActive: false },
        ],
      });
    }
    if (url.pathname.endsWith('/analysis/monthly/export')) {
      if (options.exportCsv) return options.exportCsv();
      return new Response(
        'mes,generado_en,alcance\r\n2026-11,2026-12-01T06:05:00.000Z,flota\r\n',
        {
          status: 200,
          headers: {
            'Content-Type': 'text/csv; charset=utf-8',
            'Content-Disposition': 'attachment; filename="informe-mensual-2026-11-flota.csv"',
            'X-Export-Audit-Id': '01950000-0000-7000-8000-000000007777',
            'X-Export-Audit-At': '2026-12-27T10:42:00.000Z',
          },
        },
      );
    }
    if (url.pathname.endsWith('/analysis/monthly/print-audit')) {
      if (options.print) return options.print();
      return jsonResponse(
        {
          id: '01950000-0000-7000-8000-000000007778',
          reportId: '01950000-0000-7000-8000-000000009001',
          periodMonth: MONTH,
          format: 'impresion',
          scope: 'flota',
          unitId: null,
          unitCode: null,
          filters: { month: MONTH, unitId: null },
          rowCount: null,
          actorId: USER_ID,
          actorName: 'Supervisora López',
          exportedAt: '2026-12-27T10:45:00.000Z',
        },
        201,
      );
    }
    if (url.pathname.includes('/analysis/monthly/units/')) {
      if (options.unit) return options.unit(url);
      const view: MonthlyUnitView = {
        filters: { month: MONTH, unitId: UNIT_ID },
        period: periodMeta('cerrado'),
        unit: { id: UNIT_ID, code: 'U-01', plate: 'JHM-2481-A', isActive: true },
        unitReport: unitReport(),
        history: [
          {
            month: MONTH,
            status: 'cerrado',
            comparabilityState: 'comparable',
            comparable: true,
            consumptionKmPerL: '12.7389',
            referenceKmPerL: '12.3457',
            deviationPct: '-3.09',
            hasTracker: true,
            reportId: '01950000-0000-7000-8000-000000009001',
          },
        ],
      };
      return jsonResponse(view);
    }
    if (url.pathname.endsWith('/analysis/monthly/non-comparables')) {
      if (options.list) return options.list(url);
      return jsonResponse(nonComparableList());
    }
    if (url.pathname.endsWith('/analysis/monthly')) {
      if (options.monthly) return options.monthly(url);
      const view: MonthlyReportView = {
        filters: { month: MONTH, unitId: null },
        period: periodMeta('cerrado'),
        report: fleetReport(),
      };
      return jsonResponse(view);
    }
    if (url.pathname.endsWith('/auth/logout')) return jsonResponse({});
    return jsonResponse({}, 404);
  });
  return calls;
}

function renderAt(path: string, role: Role = 'supervisor', options: MockOptions = {}) {
  const calls = mockApi({ role, ...options });
  const router = createMemoryRouter([{ path: '*', element: <AppRoutes /> }], {
    initialEntries: [path],
  });
  render(
    <AuthProvider>
      <RouterProvider router={router} />
    </AuthProvider>,
  );
  return { calls, router };
}

beforeEach(() => {
  vi.restoreAllMocks();
});

describe('E06-S1 comparación histórica web', () => {
  it('rechaza vendedor y administrador redirigiendo por rol en las tres rutas', async () => {
    const vendor = renderAt('/analisis/comparacion-historica/informe', 'vendedor');
    await waitFor(() => {
      expect(vendor.router.state.location.pathname).toBe('/mostrador');
    });
    expect(screen.queryByText('Informe mensual')).not.toBeInTheDocument();
    cleanup();

    const admin = renderAt('/analisis/comparacion-historica/no-comparables?mes=2026-11', 'administrador');
    await waitFor(() => {
      expect(admin.router.state.location.pathname).toBe('/admin/cuentas');
    });
    expect(screen.queryByText('Viajes no comparables')).not.toBeInTheDocument();
    cleanup();

    const vendorPrint = renderAt('/analisis/comparacion-historica/imprimir?mes=2026-11', 'vendedor');
    await waitFor(() => {
      expect(vendorPrint.router.state.location.pathname).toBe('/mostrador');
    });
    expect(screen.queryByText(/Vista imprimible/)).not.toBeInTheDocument();
  });

  it('muestra flota cerrada con estados, referencia conservada, contexto y auditoría de exportación', async () => {
    const { calls, router } = renderAt('/analisis/comparacion-historica/informe?mes=2026-11', 'dueno');
    expect((await screen.findAllByText('Informe mensual')).length).toBeGreaterThan(0);
    expect(screen.getByRole('tab', { name: 'Decisiones de gerencia' })).toHaveAttribute(
      'href',
      '/analisis/comparacion-historica/decisiones',
    );
    expect(screen.getByRole('tab', { name: 'Vista trimestral' })).toHaveAttribute(
      'href',
      '/analisis/comparacion-historica/trimestral',
    );
    expect(await screen.findByText(/Generado automáticamente el/)).toBeInTheDocument();
    expect(screen.getByText(/Promedio de flota \(contexto\)/)).toBeInTheDocument();
    expect(screen.getByText('Nota de método del informe: Σ litros / Σ km × 100.')).toBeInTheDocument();
    expect(screen.getAllByText('U-01').length).toBeGreaterThan(0);
    expect(screen.getAllByText('sin referencia').length).toBeGreaterThan(0);
    expect(screen.getAllByText('muestra insuficiente').length).toBeGreaterThan(0);
    expect(screen.getAllByText('sin datos suficientes').length).toBeGreaterThan(0);
    expect(screen.getAllByText(/conservada en la comparación/).length).toBeGreaterThan(0);
    expect(screen.getByText(/Tramos fuera del consumo comparable \(1\)/)).toBeInTheDocument();
    expect(screen.getAllByText(/\(reparto del tramo\)/).length).toBeGreaterThan(0);

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Exportar CSV' }));
    expect(await screen.findByText(/Exportación registrada:/)).toBeInTheDocument();
    expect(calls.some((call) => call.url.includes('/analysis/monthly/export'))).toBe(true);

    await user.click(screen.getByRole('link', { name: 'Imprimir' }));
    expect(router.state.location.pathname).toBe('/analisis/comparacion-historica/imprimir');
    expect((await screen.findAllByText(/Vista imprimible/)).length).toBeGreaterThan(0);
    await user.click(screen.getByRole('button', { name: 'Imprimir' }));
    await waitFor(() => {
      expect(calls.some((call) => call.url.includes('/analysis/monthly/print-audit'))).toBe(true);
    });
    expect(await screen.findByTestId('print-audit-footer')).toHaveTextContent(
      /Impresión registrada por Supervisora López/,
    );
  });

  it('muestra en conciliación sin cifras ni exportación', async () => {
    const { calls } = renderAt('/analisis/comparacion-historica/informe?mes=2026-12', 'supervisor', {
      monthly: () =>
        jsonResponse({
          filters: { month: '2026-12', unitId: null },
          period: { ...periodMeta('en_conciliacion'), month: '2026-12' },
          report: null,
        } satisfies MonthlyReportView),
    });
    expect(await screen.findByText('Periodo en conciliación')).toBeInTheDocument();
    expect(screen.getByText(/ventana de reconciliación \(72 h por defecto\)/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Exportar CSV' })).not.toBeInTheDocument();
    expect(screen.queryByTestId('fleet-report-table')).not.toBeInTheDocument();
    expect(calls.some((call) => call.url.includes('/analysis/monthly/export'))).toBe(false);
  });

  it('muestra el mes vacío con el mes solicitado', async () => {
    renderAt('/analisis/comparacion-historica/informe?mes=2024-05', 'supervisor', {
      monthly: () =>
        jsonResponse({
          filters: { month: '2024-05', unitId: null },
          period: {
            ...periodMeta('cerrado'),
            month: '2024-05',
            lastClosedMonth: '2024-05',
          },
          report: fleetReport({ month: '2024-05', empty: true, units: [] }),
        } satisfies MonthlyReportView),
    });
    expect(await screen.findByText('Sin viajes en Mayo 2024.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Exportar CSV' })).not.toBeInTheDocument();
  });

  it('muestra detalle de unidad con consumo, referencia conservada, viajes y reparto del tramo', async () => {
    renderAt(
      `/analisis/comparacion-historica/informe?mes=2026-11&unidad=${UNIT_ID}`,
      'supervisor',
    );
    expect((await screen.findAllByText(/U-01 · JHM-2481-A/)).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Consumo de combustible/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Referencia usada:/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/12.3457 km\/L/).length).toBeGreaterThan(0);
    expect(screen.getByText('18.40 L (reparto del tramo)')).toBeInTheDocument();
    expect(screen.getByText('$460.00 (reparto del tramo)')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Abrir viaje' })).toHaveAttribute(
      'href',
      expect.stringContaining('/analisis/planeado-contra-real?modo=lista'),
    );
    expect(screen.getByText('Historial de la unidad')).toBeInTheDocument();
  });

  it('muestra estados sin referencia y muestra insuficiente en detalle de unidad', async () => {
    const baseView = {
      filters: { month: MONTH, unitId: UNIT_ID },
      period: periodMeta('cerrado'),
      unit: { id: UNIT_ID, code: 'U-04', plate: 'JHM-1120-F', isActive: true },
      history: [],
    };
    renderAt(
      `/analisis/comparacion-historica/informe?mes=2026-11&unidad=${UNIT_ID}`,
      'supervisor',
      {
        unit: () =>
          jsonResponse({
            ...baseView,
            unitReport: unitReport({
              unitId: UNIT_ID,
              code: 'U-04',
              comparabilityState: 'sin_referencia',
              comparable: false,
              hasReference: false,
              referenceL100km: null,
              referenceKmPerL: null,
              reference: {
                referenceL100km: null,
                referenceKmPerL: null,
                hasReference: false,
                source: 'ninguna',
                segmentId: null,
                evaluatedAt: null,
                preserved: true,
              },
            }),
          } satisfies MonthlyUnitView),
      },
    );
    expect(await screen.findByText(/Sin referencia: la comparación contra referencia queda incompleta/)).toBeInTheDocument();
  });

  it('lista viajes no comparables con chips, detalle y enlace al viaje de origen', async () => {
    renderAt('/analisis/comparacion-historica/no-comparables?mes=2026-11', 'dueno');
    expect(await screen.findByText('Viajes no comparables')).toBeInTheDocument();
    expect(await screen.findByText('Cancelados sin métricas (1)')).toBeInTheDocument();
    expect(await screen.findByText('Fuera de periodo (1)')).toBeInTheDocument();
    expect(screen.getByText(/Fecha operativa .*dic 2026 fuera de Noviembre 2026/)).toBeInTheDocument();
    expect(screen.getByText(/Cancelado: «El pedido se canceló antes de salir»/)).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Abrir viaje' }).length).toBe(2);
  });
});

function completeUnitReport(overrides: Partial<MonthlyUnitReport> = {}): MonthlyUnitReport {
  const base = unitReport();
  const comparableBase = {
    status: 'comparable' as const,
    basisPeriod: '2026-10',
    reason: null,
    reasonDetail: null,
  };
  return {
    ...base,
    deviation: {
      ...base.deviation,
      complete: true,
      comparable: true,
      reasons: [],
      comparisons: {
        previousMonth: {
          ...comparableBase,
          current: { sustainedExits: 1, distanceOutsideM: 4800, timeOutsideMinutes: 12 },
          basis: { sustainedExits: 0, distanceOutsideM: 0, timeOutsideMinutes: 0 },
          delta: { sustainedExits: 1, distanceOutsideM: 4800, timeOutsideMinutes: 12 },
        },
        sameMonthLastYear: {
          ...base.deviation.comparisons.sameMonthLastYear,
          status: 'sin_comparacion',
          reason: 'fuera_de_retencion',
          reasonDetail: 'El mismo mes del año anterior está fuera de la retención de 3 años.',
        },
      },
    },
    expectedTime: {
      ...base.expectedTime,
      complete: true,
      comparable: true,
      reasons: [],
      comparisons: {
        previousMonth: {
          ...comparableBase,
          currentAverageDiffMinutes: 18,
          basisAverageDiffMinutes: 12,
          deltaAverageDiffMinutes: 6,
          currentTotalDiffMinutes: 214,
          basisTotalDiffMinutes: 132,
          deltaTotalDiffMinutes: 82,
        },
        sameMonthLastYear: {
          ...base.expectedTime.comparisons.sameMonthLastYear,
          status: 'sin_comparacion',
          reason: 'sin_informe',
          reasonDetail: 'No hay informe cerrado para 2025-11.',
        },
      },
    },
    arrival: {
      ...base.arrival,
      measuredStops: 48,
      measuredOrders: 60,
      totalStops: 52,
      excludedStops: 0,
      arrivalDiffSecondsTotal: 20160,
      arrivalDiffMinutesTotal: 336,
      averageArrivalDiffMinutes: 7,
      loadOnlyTrips: 1,
      complete: true,
      comparable: true,
      reasons: [],
      comparisons: {
        previousMonth: {
          ...comparableBase,
          currentAverageArrivalDiffMinutes: 7,
          basisAverageArrivalDiffMinutes: 5,
          deltaAverageArrivalDiffMinutes: 2,
          currentMeasuredStops: 48,
          basisMeasuredStops: 40,
        },
        sameMonthLastYear: {
          ...base.arrival.comparisons.sameMonthLastYear,
          status: 'sin_comparacion',
          reason: 'sin_informe',
          reasonDetail: 'No hay informe cerrado para 2025-11.',
        },
      },
    },
    ...overrides,
  };
}

describe('E06-S2 desvío, diferencia esperada y arribo web', () => {
  it('muestra bloques separados, measuredOrders, solo carga y enlace exacto al viaje de origen', async () => {
    const loadTrip = {
      ...unitReport().trips[0]!,
      tripId: '01950000-0000-7000-8000-000000000202',
      tripNumber: 43,
      isLoadOnly: true,
      metrics: {
        corridor: {
          sustainedExits: 0,
          distanceOutsideM: 0,
          timeOutsideSeconds: 0,
          timeOutsideMinutes: 0,
          complete: true,
        },
        expectedTime: { totalDiffSeconds: -180, totalDiffMinutes: -3, complete: true },
        arrival: {
          measuredStops: 0,
          totalStops: 0,
          measuredOrders: 0,
          totalOrders: 0,
          arrivalDiffSecondsTotal: null,
          arrivalDiffMinutesTotal: null,
          complete: true,
        },
      },
    };
    const report = completeUnitReport({
      unitId: UNIT_ID,
      trips: [unitReport().trips[0]!, loadTrip],
    });
    const { calls } = renderAt(
      `/analisis/comparacion-historica/informe?mes=2026-11&unidad=${UNIT_ID}`,
      'supervisor',
      {
        unit: () =>
          jsonResponse({
            filters: { month: MONTH, unitId: UNIT_ID },
            period: periodMeta('cerrado'),
            unit: { id: UNIT_ID, code: 'U-01', plate: 'JHM-2481-A', isActive: true },
            unitReport: report,
            history: [],
          } satisfies MonthlyUnitView),
      },
    );
    expect((await screen.findAllByText('Desvío geométrico sostenido')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('Desvío sostenido').length).toBeGreaterThan(0);
    expect(screen.getByText('Diferencia esperada de tiempo')).toBeInTheDocument();
    expect(screen.getByText('Promedio por viaje +18 min')).toBeInTheDocument();
    expect(screen.getAllByText(/no es un desvío/).length).toBeGreaterThan(0);
    expect(screen.getAllByText('Arribo por parada o pedido').length).toBeGreaterThan(0);
    expect(screen.getByText('Promedio +7 min')).toBeInTheDocument();
    expect(
      screen.getByText('48 paradas medidas de 52 · 60 pedidos medidos · 1 viaje de solo carga sin arribo'),
    ).toBeInTheDocument();
    expect(screen.getAllByText('solo carga').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Sin paradas de entrega').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Sin comparación interanual').length).toBeGreaterThan(0);
    const links = screen.getAllByRole('link', { name: 'Abrir viaje' });
    const hrefs = links.map((link) => link.getAttribute('href'));
    expect(hrefs).toContain(
      `/analisis/planeado-contra-real?modo=lista&unitId=${UNIT_ID}&from=2026-11-16&to=2026-11-16&trip=${TRIP_ID}`,
    );
    expect(calls.some((call) => call.url.includes('/analysis/trips'))).toBe(false);
  });

  it('marca desvío, diferencia esperada y arribo incompletos como no comparables con motivo', async () => {
    const base = unitReport();
    const report = completeUnitReport({
      deviation: {
        ...base.deviation,
        measuredTrips: 0,
        sustainedExitsTotal: 0,
        distanceOutsideMTotal: 0,
        timeOutsideMinutesTotal: 0,
        complete: false,
        comparable: false,
        reasons: [{ code: 'desvio_incompleto', detail: null }],
        comparisons: {
          previousMonth: {
            ...base.deviation.comparisons.previousMonth,
            status: 'no_comparable',
            reason: 'metrica_incompleta',
            reasonDetail: 'Desvío incompleto en el periodo.',
            delta: { sustainedExits: 0, distanceOutsideM: 0, timeOutsideMinutes: 0 },
          },
          sameMonthLastYear: base.deviation.comparisons.sameMonthLastYear,
        },
      },
      expectedTime: {
        ...base.expectedTime,
        measuredTrips: 0,
        totalDiffSeconds: 0,
        totalDiffMinutes: 0,
        averageDiffMinutes: 0,
        complete: false,
        comparable: false,
        reasons: [{ code: 'tiempo_incompleto', detail: null }],
        comparisons: {
          previousMonth: {
            ...base.expectedTime.comparisons.previousMonth,
            status: 'no_comparable',
            reason: 'metrica_incompleta',
            reasonDetail: 'Tiempo incompleto en el periodo.',
            deltaAverageDiffMinutes: null,
            deltaTotalDiffMinutes: null,
          },
          sameMonthLastYear: base.expectedTime.comparisons.sameMonthLastYear,
        },
      },
      arrival: {
        ...base.arrival,
        measuredStops: 48,
        measuredOrders: 60,
        totalStops: 52,
        excludedStops: 4,
        averageArrivalDiffMinutes: 7,
        complete: false,
        comparable: false,
        reasons: [{ code: 'arribo_incompleto', detail: null }],
        comparisons: {
          previousMonth: {
            ...base.arrival.comparisons.previousMonth,
            status: 'no_comparable',
            reason: 'metrica_incompleta',
            reasonDetail: 'Arribo incompleto en el periodo.',
            deltaAverageArrivalDiffMinutes: null,
          },
          sameMonthLastYear: base.arrival.comparisons.sameMonthLastYear,
        },
      },
    });
    renderAt(
      `/analisis/comparacion-historica/informe?mes=2026-11&unidad=${UNIT_ID}`,
      'supervisor',
      {
        unit: () =>
          jsonResponse({
            filters: { month: MONTH, unitId: UNIT_ID },
            period: periodMeta('cerrado'),
            unit: { id: UNIT_ID, code: 'U-01', plate: 'JHM-2481-A', isActive: true },
            unitReport: report,
            history: [],
          } satisfies MonthlyUnitView),
      },
    );
    expect((await screen.findAllByText('incompleto')).length).toBeGreaterThanOrEqual(3);
    expect(
      screen.getAllByText(/desvío incompleto: sin ruta vigente o puntos insuficientes/i).length,
    ).toBeGreaterThan(0);
    expect(
      screen.getAllByText(/tiempo incompleto: sin salida o regreso real/i).length,
    ).toBeGreaterThan(0);
    expect(
      screen.getAllByText(/arribo incompleto: paradas sin arribo o sin ETA/i).length,
    ).toBeGreaterThan(0);
    expect(screen.getAllByText('No comparable').length).toBeGreaterThanOrEqual(3);
    expect(screen.getByText('Desvío incompleto en el periodo.')).toBeInTheDocument();
    expect(screen.getByText('Tiempo incompleto en el periodo.')).toBeInTheDocument();
    expect(screen.getByText('Arribo incompleto en el periodo.')).toBeInTheDocument();
  });

  it('muestra sin paradas de entrega en unidad y flota sin marcarlo como cero inventado', async () => {
    const base = unitReport();
    const report = completeUnitReport({
      arrival: {
        ...base.arrival,
        measuredStops: 0,
        measuredOrders: 0,
        totalStops: 0,
        excludedStops: 0,
        arrivalDiffSecondsTotal: 0,
        arrivalDiffMinutesTotal: 0,
        averageArrivalDiffMinutes: null,
        loadOnlyTrips: 1,
        complete: false,
        comparable: false,
        reasons: [{ code: 'sin_paradas_de_entrega', detail: null }],
        comparisons: {
          previousMonth: {
            ...base.arrival.comparisons.previousMonth,
            status: 'no_comparable',
            reason: 'sin_paradas_de_entrega',
            reasonDetail: 'Sin paradas de entrega medidas en el periodo.',
            currentAverageArrivalDiffMinutes: null,
            deltaAverageArrivalDiffMinutes: null,
            currentMeasuredStops: 0,
          },
          sameMonthLastYear: base.arrival.comparisons.sameMonthLastYear,
        },
      },
    });
    renderAt(
      `/analisis/comparacion-historica/informe?mes=2026-11&unidad=${UNIT_ID}`,
      'supervisor',
      {
        unit: () =>
          jsonResponse({
            filters: { month: MONTH, unitId: UNIT_ID },
            period: periodMeta('cerrado'),
            unit: { id: UNIT_ID, code: 'U-01', plate: 'JHM-2481-A', isActive: true },
            unitReport: report,
            history: [],
          } satisfies MonthlyUnitView),
      },
    );
    expect(await screen.findByText(/Sin paradas de entrega · 1 viaje de solo carga sin arribo/)).toBeInTheDocument();
  });

  it('muestra sin datos suficientes en arribo en lugar de incompleto cuando la unidad no tiene viajes comparables', async () => {
    const base = unitReport();
    const report = completeUnitReport({
      comparabilityState: 'sin_datos_suficientes',
      comparable: false,
      arrival: {
        ...base.arrival,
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
    });
    renderAt(
      `/analisis/comparacion-historica/informe?mes=2026-11&unidad=${UNIT_ID}`,
      'supervisor',
      {
        unit: () =>
          jsonResponse({
            filters: { month: MONTH, unitId: UNIT_ID },
            period: periodMeta('cerrado'),
            unit: { id: UNIT_ID, code: 'U-07', plate: 'JHM-6631-G', isActive: true },
            unitReport: report,
            history: [],
          } satisfies MonthlyUnitView),
      },
    );
    expect((await screen.findAllByText('sin datos suficientes')).length).toBeGreaterThan(0);
    expect(screen.getByText('No comparable · sin datos suficientes')).toBeInTheDocument();
  });

  it('marca como no comparables bloques completos de una unidad sin referencia sin ocultar el cero válido', async () => {
    const base = unitReport();
    const report = completeUnitReport({
      comparabilityState: 'sin_referencia',
      comparable: false,
      deviation: {
        ...base.deviation,
        sustainedExitsTotal: 0,
        distanceOutsideMTotal: 0,
        timeOutsideMinutesTotal: 0,
        complete: true,
        comparable: false,
        reasons: [{ code: 'sin_referencia', detail: null }],
      },
      expectedTime: {
        ...base.expectedTime,
        totalDiffSeconds: 0,
        totalDiffMinutes: 0,
        averageDiffMinutes: 0,
        complete: true,
        comparable: false,
        reasons: [{ code: 'sin_referencia', detail: null }],
      },
    });
    renderAt(
      `/analisis/comparacion-historica/informe?mes=2026-11&unidad=${UNIT_ID}`,
      'supervisor',
      {
        unit: () =>
          jsonResponse({
            filters: { month: MONTH, unitId: UNIT_ID },
            period: periodMeta('cerrado'),
            unit: { id: UNIT_ID, code: 'U-04', plate: 'JHM-1120-F', isActive: true },
            unitReport: report,
            history: [],
          } satisfies MonthlyUnitView),
      },
    );
    expect((await screen.findAllByText('no comparable')).length).toBeGreaterThanOrEqual(2);
    expect(
      screen.getAllByText(/Bloque marcado no comparable · sin referencia/).length,
    ).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('Promedio por viaje 0 min')).toBeInTheDocument();
  });

  it('distingue en flota desvío sostenido, cero válido, diferencia esperada y bloques incompletos', async () => {
    const u01 = completeUnitReport();
    const zero = summary({
      unitId: UNIT_ID_2,
      code: 'U-04',
      plate: 'JHM-1120-F',
      hasTracker: false,
      comparabilityState: 'comparable',
      comparable: true,
      deviation: {
        sustainedExitsTotal: 0,
        distanceOutsideMTotal: 0,
        timeOutsideSecondsTotal: 0,
        timeOutsideMinutesTotal: 0,
        averageSustainedExits: 0,
        averageDistanceOutsideM: 0,
        averageTimeOutsideMinutes: 0,
        measuredTrips: 12,
        complete: true,
        comparable: true,
        reasons: [],
        comparisons: {
          previousMonth: {
            status: 'comparable',
            basisPeriod: '2026-10',
            reason: null,
            reasonDetail: null,
            current: { sustainedExits: 0, distanceOutsideM: 0, timeOutsideMinutes: 0 },
            basis: { sustainedExits: 0, distanceOutsideM: 0, timeOutsideMinutes: 0 },
            delta: { sustainedExits: 0, distanceOutsideM: 0, timeOutsideMinutes: 0 },
          },
          sameMonthLastYear: {
            status: 'sin_comparacion',
            basisPeriod: '2025-11',
            reason: 'sin_informe',
            reasonDetail: null,
            current: { sustainedExits: 0, distanceOutsideM: 0, timeOutsideMinutes: 0 },
            basis: { sustainedExits: 0, distanceOutsideM: 0, timeOutsideMinutes: 0 },
            delta: { sustainedExits: 0, distanceOutsideM: 0, timeOutsideMinutes: 0 },
          },
        },
      },
      arrival: {
        ...completeUnitReport().arrival,
        measuredStops: 0,
        measuredOrders: 0,
        totalStops: 0,
        excludedStops: 0,
        arrivalDiffSecondsTotal: 0,
        arrivalDiffMinutesTotal: 0,
        averageArrivalDiffMinutes: null,
        loadOnlyTrips: 1,
        complete: false,
        comparable: false,
        reasons: [{ code: 'sin_paradas_de_entrega', detail: null }],
      },
    });
    const incomplete = summary({
      unitId: '01950000-0000-7000-8000-000000000108',
      code: 'U-08',
      plate: 'JHM-9000-H',
      hasTracker: false,
      deviation: {
        ...summary().deviation,
        measuredTrips: 0,
        sustainedExitsTotal: 0,
        distanceOutsideMTotal: 0,
        timeOutsideMinutesTotal: 0,
        complete: false,
        comparable: false,
        reasons: [{ code: 'desvio_incompleto', detail: null }],
      },
      expectedTime: {
        ...summary().expectedTime,
        measuredTrips: 0,
        totalDiffMinutes: 0,
        averageDiffMinutes: 0,
        complete: false,
        comparable: false,
        reasons: [{ code: 'tiempo_incompleto', detail: null }],
      },
      arrival: {
        ...summary().arrival,
        measuredStops: 10,
        totalStops: 12,
        excludedStops: 2,
        complete: false,
        comparable: false,
        reasons: [{ code: 'arribo_incompleto', detail: null }],
      },
    });
    renderAt('/analisis/comparacion-historica/informe?mes=2026-11', 'supervisor', {
      monthly: () =>
        jsonResponse({
          filters: { month: MONTH, unitId: null },
          period: periodMeta('cerrado'),
          report: fleetReport({ units: [u01, zero, incomplete] }),
        } satisfies MonthlyReportView),
    });
    expect((await screen.findAllByText('Desvío sostenido')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('Sin desvío sostenido').length).toBeGreaterThan(0);
    expect(screen.getByText('Diferencia esperada (tiempo)')).toBeInTheDocument();
    expect(screen.queryByText(/Desvío de tiempo/i)).not.toBeInTheDocument();
    expect(screen.getAllByText('incompleto').length).toBeGreaterThanOrEqual(3);
    expect(screen.getAllByText(/no comparable ·/i).length).toBeGreaterThanOrEqual(3);
    expect(screen.getAllByText('Sin paradas de entrega').length).toBeGreaterThan(0);
  });
});

describe('E06-S3 no comparables, cobertura, muestra mínima e imprimible', () => {
  it('resuelve helpers de motivos, métricas afectadas, orden y tramos E04 legibles', () => {
    expect(nonComparableMetricsText('cancelado')).toBe('Sin métricas de comparación');
    expect(nonComparableMetricsText('excluido')).toBe(
      'Datos disponibles marcados no comparable',
    );
    expect(nonComparableMetricsText('incompleto')).toBe(
      'Métrica incompleta: tiempo, arribo y desvío',
    );
    expect(nonComparableMetricsText('sin_ruta_planeada')).toBe(
      'Métrica afectada incompleta: tiempo, desvío',
    );
    expect(nonComparableMetricsText('sin_puntos_validos')).toBe(
      'Métrica afectada incompleta: tiempo, desvío',
    );
    expect(nonComparableMetricsText('puntos_insuficientes')).toBe(
      'Métrica afectada incompleta: tiempo, desvío',
    );
    expect(nonComparableMetricsText('tiempo_incompleto')).toBe(
      'Métrica afectada incompleta: tiempo',
    );
    expect(nonComparableMetricsText('sin_veredicto')).toBe('Pendiente: no comparable');
    expect(nonComparableMetricsText('fuera_de_periodo')).toBe('Fuera de totales y promedios');

    expect(sortedReasonEntries({ fuera_de_periodo: 1, cancelado: 2, raro: 1, cero: 0 })).toEqual([
      ['cancelado', 2],
      ['fuera_de_periodo', 1],
      ['raro', 1],
    ]);
    expect(
      groupedReasonEntries({
        tiempo_incompleto: 1,
        sin_ruta_planeada: 2,
        cancelado: 1,
      }),
    ).toEqual([
      ['Cancelados sin métricas', 1],
      ['Sin ruta o evidencia insuficiente', 3],
    ]);

    expect(
      incompleteSegmentReasonLabel({
        segmentStatus: 'abierto',
        completeness: 'sin_calcular',
        reasonCodes: ['tramo_abierto'],
        incompleteReasons: [],
      }),
    ).toBe('abierto');
    expect(
      incompleteSegmentReasonLabel({
        segmentStatus: 'cerrado',
        completeness: 'incompleto',
        reasonCodes: ['tramo_incompleto'],
        incompleteReasons: [{ code: 'hueco_sin_estimar', detail: null }],
      }),
    ).toBe('incompleto: hueco sin estimar');
    expect(
      incompleteSegmentReasonLabel({
        segmentStatus: 'cerrado',
        completeness: 'incompleto',
        reasonCodes: ['tramo_incompleto'],
        incompleteReasons: [{ code: 'viaje_incompleto', detail: null }],
      }),
    ).toBe('incompleto: viaje incompleto');
  });

  it('muestra estados de carga, error con Reintentar y vacío en no comparables', async () => {
    let listResolve: ((response: Response) => void) | null = null;
    renderAt('/analisis/comparacion-historica/no-comparables?mes=2026-11', 'supervisor', {
      list: () =>
        new Promise<Response>((resolve) => {
          listResolve = resolve;
        }),
    });
    expect(await screen.findByText('Cargando viajes no comparables…')).toBeInTheDocument();
    listResolve!(jsonResponse(nonComparableList()));
    await waitFor(() => {
      expect(screen.getByText('Cancelados sin métricas (1)')).toBeInTheDocument();
    });
    cleanup();

    let attempts = 0;
    const retryCalls = renderAt(
      '/analisis/comparacion-historica/no-comparables?mes=2026-11',
      'supervisor',
      {
        list: () => {
          attempts += 1;
          if (attempts === 1) {
            return jsonResponse({ code: 'INTERNAL_ERROR', message: 'falló' }, 500);
          }
          return jsonResponse(nonComparableList());
        },
      },
    );
    expect(
      await screen.findByText('No se pudieron cargar los viajes no comparables.'),
    ).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByText('Cancelados sin métricas (1)')).toBeInTheDocument();
    expect(
      retryCalls.calls.filter((call) => call.url.includes('/analysis/monthly/non-comparables'))
        .length,
    ).toBeGreaterThanOrEqual(2);
    cleanup();

    renderAt('/analisis/comparacion-historica/no-comparables?mes=2026-11', 'dueno', {
      list: () =>
        jsonResponse(
          nonComparableList({
            items: [],
            nextCursor: null,
            counts: { total: 0, byReason: {} },
          }),
        ),
    });
    expect(
      await screen.findByText('Sin viajes no comparables en Noviembre 2026.'),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('non-comparables-table')).not.toBeInTheDocument();
    expect(
      within(screen.getByTestId('non-comparables-empty')).queryByRole('button', {
        name: 'Limpiar filtros',
      }),
    ).not.toBeInTheDocument();
    cleanup();

    const filteredEmpty = renderAt(
      '/analisis/comparacion-historica/no-comparables?mes=2026-11&motivo=cancelado',
      'supervisor',
      {
        list: () =>
          jsonResponse(
            nonComparableList({
              items: [],
              nextCursor: null,
              counts: { total: 0, byReason: {} },
              filters: { month: MONTH, unitId: null, reason: 'cancelado' },
            }),
          ),
      },
    );
    expect(
      await screen.findByText('Sin viajes no comparables con estos filtros.'),
    ).toBeInTheDocument();
    const user2 = userEvent.setup();
    await user2.click(
      within(screen.getByTestId('non-comparables-empty')).getByRole('button', {
        name: 'Limpiar filtros',
      }),
    );
    await waitFor(() => {
      expect(filteredEmpty.router.state.location.search).not.toContain('motivo=');
    });
  });

  it('avisa si falla la cobertura del panel de no comparables y reintenta sin doble contar fuera de periodo', async () => {
    let monthlyAttempts = 0;
    renderAt('/analisis/comparacion-historica/no-comparables?mes=2026-11', 'supervisor', {
      list: () => jsonResponse(nonComparableList()),
      monthly: () => {
        monthlyAttempts += 1;
        if (monthlyAttempts === 1) {
          return jsonResponse({ code: 'INTERNAL_ERROR', message: 'falló' }, 500);
        }
        return jsonResponse({
          filters: { month: MONTH, unitId: null },
          period: periodMeta('cerrado'),
          report: fleetReport(),
        } satisfies MonthlyReportView);
      },
    });
    expect(
      await screen.findByText('No se pudo cargar la cobertura y los tramos del informe.'),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('non-comparables-coverage')).not.toBeInTheDocument();
    expect(
      screen.getByText('1 no comparables del periodo · 1 fuera de periodo contados aparte'),
    ).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByTestId('non-comparables-coverage')).toHaveTextContent(
      '48 viajes comparables de 61 viajes del periodo · cobertura 79 %',
    );
    expect(
      screen.queryByText('No se pudo cargar la cobertura y los tramos del informe.'),
    ).not.toBeInTheDocument();
  });

  it('usa la cobertura de la unidad filtrada en no comparables cuando hay unidad', async () => {
    renderAt(
      `/analisis/comparacion-historica/no-comparables?mes=2026-11&unidad=${UNIT_ID}`,
      'supervisor',
      {
        list: () =>
          jsonResponse(
            nonComparableList({
              items: [nonComparableTrip({ unitId: UNIT_ID })],
              counts: { total: 1, byReason: { cancelado: 1 } },
              filters: { month: MONTH, unitId: UNIT_ID, reason: null },
            }),
          ),
        monthly: () =>
          jsonResponse({
            filters: { month: MONTH, unitId: UNIT_ID },
            period: periodMeta('cerrado'),
            report: fleetReport({
              units: [
                summary({
                  coverage: {
                    totalTrips: 4,
                    comparableTrips: 2,
                    nonComparableTrips: 2,
                    coverageRatio: 0.5,
                    byReason: { cancelado: 1, fuera_de_periodo: 1 },
                    outOfPeriodCount: 1,
                  },
                }),
              ],
            }),
          } satisfies MonthlyReportView),
      },
    );
    expect(await screen.findByTestId('non-comparables-coverage')).toHaveTextContent(
      '2 viajes comparables de 4 viajes del periodo · cobertura 50 % · 2 no comparables del periodo · 1 fuera de periodo contados aparte',
    );
  });

  it('muestra cobertura de la muestra, fuera de periodo y paginación en el panel de no comparables', async () => {
    const pageOne = nonComparableList({
      items: [nonComparableTrip({ tripNumber: 47 })],
      nextCursor: '01950000-0000-7000-8000-000000000999',
      counts: { total: 2, byReason: { fuera_de_periodo: 1, cancelado: 1 } },
    });
    const pageTwo = nonComparableList({
      items: [
        nonComparableTrip({
          tripId: '01950000-0000-7000-8000-000000000203',
          tripNumber: 48,
          label: 'cancelado',
          reasonCode: 'cancelado',
          reasonDetail: null,
          cancelledAt: '2026-11-15T13:45:00.000Z',
          cancelReason: 'Cliente canceló antes del despacho',
          operationalDate: '2026-11-15',
          operationalDateOriginal: '2026-11-15',
        }),
      ],
      nextCursor: null,
      counts: { total: 2, byReason: { fuera_de_periodo: 1, cancelado: 1 } },
    });
    renderAt('/analisis/comparacion-historica/no-comparables?mes=2026-11', 'dueno', {
      list: (url) =>
        jsonResponse(url.searchParams.get('cursor') ? pageTwo : pageOne),
    });
    expect(await screen.findByText('Viajes no comparables')).toBeInTheDocument();
    expect(await screen.findByTestId('non-comparables-coverage')).toHaveTextContent(
      '48 viajes comparables de 61 viajes del periodo · cobertura 79 % · 13 no comparables del periodo · 1 fuera de periodo contados aparte',
    );
    expect(screen.getByText('Fuera de periodo (1)')).toBeInTheDocument();
    const chips = within(
      screen.getByRole('group', { name: 'Filtrar no comparables por motivo' }),
    ).getAllByRole('button');
    expect(chips.map((button) => button.textContent)).toEqual([
      'Todos (2)',
      'Cancelados sin métricas (1)',
      'Fuera de periodo (1)',
    ]);
    expect(screen.getAllByRole('link', { name: 'Abrir viaje' })).toHaveLength(1);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Cargar más' }));
    await waitFor(() => {
      expect(screen.getByText(/Cliente canceló antes del despacho/)).toBeInTheDocument();
    });
    expect(screen.getAllByRole('link', { name: 'Abrir viaje' })).toHaveLength(2);
  });

  it('muestra fuera de periodo y cobertura en flota y unidad, y estados crudos de muestra', async () => {
    renderAt('/analisis/comparacion-historica/informe?mes=2026-11', 'supervisor');
    expect(await screen.findByTestId('coverage-card')).toBeInTheDocument();
    expect(screen.getByTestId('out-of-period-summary')).toHaveTextContent('1');
    expect(screen.getByRole('link', { name: 'Ver fuera de periodo' })).toHaveAttribute(
      'href',
      expect.stringContaining('motivo=fuera_de_periodo'),
    );
    expect(screen.getByText('Fuera de periodo (1)')).toBeInTheDocument();
    expect(screen.getByText(/Tramos fuera del consumo comparable \(1\)/)).toBeInTheDocument();
    expect(screen.getAllByText(/\(reparto del tramo\)/).length).toBeGreaterThan(0);
    cleanup();

    const rawUnit = unitReport({
      unitId: '01950000-0000-7000-8000-000000000106',
      code: 'U-06',
      plate: 'GTO-4480-E',
      comparabilityState: 'muestra_insuficiente',
      comparable: false,
      sample: {
        minComparableTrips: 3,
        minComparableKm: '100.0',
        comparableTrips: 2,
        totalTrips: 4,
        periodDistanceKm: '64.00',
        meetsThreshold: false,
        status: 'insuficiente',
      },
      consumption: {
        ...summary().consumption,
        consumptionL100km: '8.6000',
        consumptionKmPerL: '11.6279',
        deviationPct: null,
        deviationDirection: null,
        complete: true,
        comparable: false,
        reasons: [{ code: 'muestra_insuficiente', detail: null }],
      },
      deviation: {
        ...completeUnitReport().deviation,
        complete: true,
        comparable: false,
        reasons: [{ code: 'muestra_insuficiente', detail: null }],
      },
      expectedTime: {
        ...completeUnitReport().expectedTime,
        complete: true,
        comparable: false,
        reasons: [{ code: 'muestra_insuficiente', detail: null }],
      },
      arrival: {
        ...completeUnitReport().arrival,
        complete: true,
        comparable: false,
        reasons: [{ code: 'muestra_insuficiente', detail: null }],
      },
      nonComparableTrips: [nonComparableTrip({ unitId: '01950000-0000-7000-8000-000000000106' })],
      coverage: {
        totalTrips: 4,
        comparableTrips: 2,
        nonComparableTrips: 2,
        coverageRatio: 0.5,
        byReason: { cancelado: 1, fuera_de_periodo: 1 },
        outOfPeriodCount: 1,
      },
    });
    renderAt(
      `/analisis/comparacion-historica/informe?mes=2026-11&unidad=01950000-0000-7000-8000-000000000106`,
      'supervisor',
      {
        unit: () =>
          jsonResponse({
            filters: {
              month: MONTH,
              unitId: '01950000-0000-7000-8000-000000000106',
            },
            period: periodMeta('cerrado'),
            unit: {
              id: '01950000-0000-7000-8000-000000000106',
              code: 'U-06',
              plate: 'GTO-4480-E',
              isActive: true,
            },
            unitReport: rawUnit,
            history: [],
          } satisfies MonthlyUnitView),
      },
    );
    expect(
      await screen.findByText(
        /Muestra insuficiente: 2 viajes comparables y 64 km en el periodo; umbral configurado: 3 viajes comparables o 100 km/,
      ),
    ).toBeInTheDocument();
    expect(screen.getAllByText('dato crudo · no comparable')).toHaveLength(4);
    expect(screen.getByTestId('coverage-card')).toBeInTheDocument();
    expect(screen.getByTestId('out-of-period-summary')).toHaveTextContent('1');
    expect(screen.getByText('Fuera de periodo (1)')).toBeInTheDocument();
    expect(screen.getByText(/Ver 1 viajes no comparables de U-06/)).toBeInTheDocument();
    cleanup();

    const noDataUnit = unitReport({
      unitId: UNIT_ID_2,
      code: 'U-07',
      plate: 'JHM-6631-G',
      comparabilityState: 'sin_datos_suficientes',
      comparable: false,
      sample: {
        minComparableTrips: 3,
        minComparableKm: '100.0',
        comparableTrips: 0,
        totalTrips: 3,
        periodDistanceKm: '0.00',
        meetsThreshold: false,
        status: 'sin_datos',
      },
      consumption: {
        ...summary().consumption,
        consumptionL100km: null,
        consumptionKmPerL: null,
        deviationPct: null,
        deviationDirection: null,
        complete: false,
        comparable: false,
        reasons: [{ code: 'sin_datos_suficientes', detail: null }],
      },
      trips: [],
      nonComparableTrips: [nonComparableTrip({ unitId: UNIT_ID_2, unitCode: 'U-07' })],
      coverage: {
        totalTrips: 3,
        comparableTrips: 0,
        nonComparableTrips: 3,
        coverageRatio: 0,
        byReason: { cancelado: 3 },
        outOfPeriodCount: 0,
      },
    });
    renderAt(
      `/analisis/comparacion-historica/informe?mes=2026-11&unidad=${UNIT_ID_2}`,
      'supervisor',
      {
        unit: () =>
          jsonResponse({
            filters: { month: MONTH, unitId: UNIT_ID_2 },
            period: periodMeta('cerrado'),
            unit: { id: UNIT_ID_2, code: 'U-07', plate: 'JHM-6631-G', isActive: true },
            unitReport: noDataUnit,
            history: [],
          } satisfies MonthlyUnitView),
      },
    );
    expect(
      await screen.findByText(/Sin datos suficientes: la unidad no tiene viajes comparables/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Sus 3 viajes del periodo se listan en Viajes no comparables con su motivo/),
    ).toBeInTheDocument();
    expect(screen.getByTestId('out-of-period-summary')).toHaveTextContent('0');
  });

  it('pinta el anexo imprimible completo paginado y avisa si falla su carga', async () => {
    const pageOne = nonComparableList({
      items: [
        nonComparableTrip({ tripNumber: 47 }),
        nonComparableTrip({
          tripId: '01950000-0000-7000-8000-000000000203',
          tripNumber: 48,
          label: 'cancelado',
          reasonCode: 'cancelado',
          reasonDetail: null,
          cancelledAt: '2026-11-15T13:45:00.000Z',
          cancelReason: 'Cliente canceló antes del despacho',
          operationalDate: '2026-11-15',
          operationalDateOriginal: '2026-11-15',
        }),
      ],
      nextCursor: '01950000-0000-7000-8000-000000000999',
    });
    const pageTwo = nonComparableList({
      items: [
        nonComparableTrip({
          tripId: '01950000-0000-7000-8000-000000000204',
          tripNumber: 49,
          operationalDate: '2026-11-12',
          operationalDateOriginal: '2026-11-12',
          reasonDetail: 'Fecha operativa fuera de noviembre 2026.',
        }),
      ],
      nextCursor: null,
    });
    const printable = renderAt(
      '/analisis/comparacion-historica/imprimir?mes=2026-11',
      'supervisor',
      {
        list: (url) =>
          jsonResponse(url.searchParams.get('cursor') ? pageTwo : pageOne),
      },
    );
    expect(await screen.findByTestId('print-non-comparables-annex')).toBeInTheDocument();
    expect(screen.getByText(/V-47/)).toBeInTheDocument();
    expect(screen.getByText(/V-48/)).toBeInTheDocument();
    expect(screen.getByText(/V-49/)).toBeInTheDocument();
    expect(screen.getByTestId('print-coverage-reasons')).toHaveTextContent(
      /Cancelados sin métricas: 2/,
    );
    expect(screen.getByTestId('print-coverage-reasons')).toHaveTextContent(
      /Fuera de periodo: 1/,
    );
    expect(screen.getByText(/Tramos fuera del consumo comparable \(1\)/)).toBeInTheDocument();
    expect(
      printable.calls.filter((call) => call.url.includes('/analysis/monthly/non-comparables'))
        .length,
    ).toBe(2);
    cleanup();

    renderAt('/analisis/comparacion-historica/imprimir?mes=2026-11', 'dueno', {
      list: () => jsonResponse({ code: 'INTERNAL_ERROR', message: 'falló' }, 500),
    });
    expect(
      await screen.findByText(
        /No se pudo cargar el anexo de viajes no comparables; el documento no afirma que no existan/,
      ),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('print-non-comparables-annex')).not.toBeInTheDocument();
    expect(
      screen.getByRole('heading', {
        name: /Anexo — Viajes no comparables \(no disponible\)/,
      }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: /incluye .* fuera de periodo/ }),
    ).not.toBeInTheDocument();
  });

  it('usa la cobertura y motivos de la unidad en el imprimible y avisa si la unidad no está incluida', async () => {
    const customUnit = unitReport({
      coverage: {
        totalTrips: 4,
        comparableTrips: 2,
        nonComparableTrips: 2,
        coverageRatio: 0.5,
        byReason: { cancelado: 1 },
        outOfPeriodCount: 0,
      },
    });
    renderAt(
      `/analisis/comparacion-historica/imprimir?mes=2026-11&unidad=${UNIT_ID}`,
      'supervisor',
      {
        unit: () =>
          jsonResponse({
            filters: { month: MONTH, unitId: UNIT_ID },
            period: periodMeta('cerrado'),
            unit: { id: UNIT_ID, code: 'U-01', plate: 'JHM-2481-A', isActive: true },
            unitReport: customUnit,
            history: [],
          } satisfies MonthlyUnitView),
        monthly: () =>
          jsonResponse({
            filters: { month: MONTH, unitId: UNIT_ID },
            period: periodMeta('cerrado'),
            report: fleetReport(),
          } satisfies MonthlyReportView),
        list: () =>
          jsonResponse(
            nonComparableList({
              items: [],
              counts: { total: 0, byReason: {} },
              filters: { month: MONTH, unitId: UNIT_ID, reason: null },
            }),
          ),
      },
    );
    expect(await screen.findByTestId('print-coverage-reasons')).toHaveTextContent(
      'Cancelados sin métricas: 1',
    );
    expect(screen.getByTestId('print-coverage-reasons')).not.toHaveTextContent(
      'Excluidos: 2',
    );
    expect(screen.getByTestId('print-coverage-reasons')).toHaveTextContent(
      'Fuera de periodo contados aparte: 0',
    );
    expect(
      screen.getByText(/2 comparables de 4 del periodo · Cobertura: 50 % · Fuera de periodo: 0/),
    ).toBeInTheDocument();
    expect(screen.queryByText(/unidades en el informe/)).not.toBeInTheDocument();
    cleanup();

    renderAt(
      `/analisis/comparacion-historica/imprimir?mes=2026-11&unidad=${UNIT_ID}`,
      'supervisor',
      {
        unit: () =>
          jsonResponse({
            filters: { month: MONTH, unitId: UNIT_ID },
            period: periodMeta('cerrado'),
            unit: { id: UNIT_ID, code: 'U-01', plate: 'JHM-2481-A', isActive: true },
            unitReport: null,
            history: [],
          } satisfies MonthlyUnitView),
        monthly: () =>
          jsonResponse({
            filters: { month: MONTH, unitId: UNIT_ID },
            period: periodMeta('cerrado'),
            report: fleetReport(),
          } satisfies MonthlyReportView),
      },
    );
    expect(
      await screen.findByText('La unidad no está incluida en este informe.'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Vista imprimible/)).toBeInTheDocument();
    expect(screen.queryByText('Flota completa')).not.toBeInTheDocument();
  });

  it('marca dato crudo no comparable en las celdas de una unidad con muestra insuficiente en flota', async () => {
    const rawFleetUnit = summary({
      unitId: '01950000-0000-7000-8000-000000000106',
      code: 'U-06',
      plate: 'GTO-4480-E',
      comparabilityState: 'muestra_insuficiente',
      comparable: false,
      sample: {
        minComparableTrips: 3,
        minComparableKm: '100.0',
        comparableTrips: 2,
        totalTrips: 4,
        periodDistanceKm: '64.00',
        meetsThreshold: false,
        status: 'insuficiente',
      },
      consumption: {
        ...summary().consumption,
        consumptionL100km: '8.6000',
        consumptionKmPerL: '11.6279',
        deviationPct: null,
        deviationDirection: null,
        comparable: false,
        reasons: [{ code: 'muestra_insuficiente', detail: null }],
      },
      deviation: {
        ...summary().deviation,
        complete: true,
        comparable: false,
        reasons: [{ code: 'muestra_insuficiente', detail: null }],
      },
      expectedTime: {
        ...summary().expectedTime,
        complete: true,
        comparable: false,
        reasons: [{ code: 'muestra_insuficiente', detail: null }],
      },
      arrival: {
        ...summary().arrival,
        measuredStops: 48,
        complete: true,
        comparable: false,
        reasons: [{ code: 'muestra_insuficiente', detail: null }],
      },
    });
    renderAt('/analisis/comparacion-historica/informe?mes=2026-11', 'supervisor', {
      monthly: () =>
        jsonResponse({
          filters: { month: MONTH, unitId: null },
          period: periodMeta('cerrado'),
          report: fleetReport({ units: [rawFleetUnit] }),
        } satisfies MonthlyReportView),
    });
    const table = await screen.findByTestId('fleet-report-table');
    expect(within(table).getAllByText('dato crudo · no comparable')).toHaveLength(4);
  });

  it('permite leer no comparables a dueño y supervisor sin controles de escritura', async () => {
    for (const role of ['dueno', 'supervisor'] as const) {
      renderAt('/analisis/comparacion-historica/no-comparables?mes=2026-11', role);
      expect(await screen.findByText('Viajes no comparables')).toBeInTheDocument();
      expect(await screen.findByText('Cancelados sin métricas (1)')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Nueva decisión/i })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Publicar/i })).not.toBeInTheDocument();
      cleanup();
    }
  });
});
