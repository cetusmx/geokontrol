import { describe, expect, it } from 'vitest';
import {
  assembleSummary,
  buildVerdictBlock,
  compareStopArrivals,
  compareTripTime,
  evaluateCorridorDeviation,
  shapeFuelAttribution,
} from '../src/index.js';

const d = (value: string) => new Date(value);

describe('@geokontrol/analysis — tiempo', () => {
  it('compara plan vigente contra started_at/closed_at y conserva segundos', () => {
    const time = compareTripTime({
      plannedDepartureAt: d('2026-12-16T14:00:00.000Z'),
      plannedReturnAt: d('2026-12-16T23:30:00.000Z'),
      startedAt: d('2026-12-16T14:12:00.000Z'),
      closedAt: d('2026-12-17T00:05:00.000Z'),
      hasCurrentRoute: true,
      verdictComparable: true,
    });
    expect(time.complete).toBe(true);
    expect(time.comparable).toBe(true);
    expect(time.plannedDurationSeconds).toBe(9 * 3600 + 30 * 60);
    expect(time.actualDurationSeconds).toBe(9 * 3600 + 53 * 60);
    expect(time.departureDiffMinutes).toBe(12);
    expect(time.returnDiffMinutes).toBe(35);
    expect(time.totalDiffMinutes).toBe(23);
    expect(time.totalDiffSeconds).toBe(23 * 60);
    expect(time.reasons).toEqual([]);
  });

  it('redondea medio lejos de cero y marca motivos de tiempo incompleto', () => {
    const time = compareTripTime({
      plannedDepartureAt: d('2026-12-16T14:00:00.000Z'),
      plannedReturnAt: null,
      startedAt: d('2026-12-16T14:00:30.000Z'),
      closedAt: d('2026-12-16T13:59:00.000Z'),
      hasCurrentRoute: false,
      verdictComparable: true,
    });
    expect(time.complete).toBe(false);
    expect(time.comparable).toBe(false);
    expect(time.departureDiffMinutes).toBe(1);
    expect(time.actualDurationSeconds).toBeNull();
    expect(time.totalDiffMinutes).toBeNull();
    expect(time.reasons.map((reason) => reason.code)).toEqual(
      expect.arrayContaining([
        'sin_ruta_planeada',
        'sin_regreso_planeado',
        'closed_at_antes_de_started_at',
      ]),
    );
  });
});

describe('@geokontrol/analysis — paradas y pedidos', () => {
  it('usa la primera entrada de E05, tolera E03 ausente y marca faltantes', () => {
    const result = compareStopArrivals({
      stops: [
        {
          tripStopId: '01960000-0000-7000-8000-000000000001',
          sequence: 1,
          label: 'Parada 1',
          lat: 21.1,
          lng: -101.6,
          etaAt: d('2026-12-16T15:00:00.000Z'),
          arrivedAt: d('2026-12-16T15:14:00.000Z'),
          orders: [
            {
              orderId: '01960000-0000-7000-8000-000000000011',
              erpFolio: 'F-1',
              status: 'asignado',
              deliveryEvent: null,
            },
          ],
        },
        {
          tripStopId: '01960000-0000-7000-8000-000000000002',
          sequence: 2,
          label: 'Parada 2',
          lat: 21.11,
          lng: -101.61,
          etaAt: null,
          arrivedAt: null,
          orders: [
            {
              orderId: '01960000-0000-7000-8000-000000000012',
              erpFolio: 'F-2',
              status: 'capturado',
            },
          ],
        },
      ],
      specialStops: [
        {
          tripStopId: '01960000-0000-7000-8000-000000000003',
          sequence: 3,
          stopType: 'comida',
          label: 'Comida',
          lat: null,
          lng: null,
          arrivedAt: null,
        },
      ],
      verdictComparable: true,
    });
    expect(result.stops[0]!.comparable).toBe(true);
    expect(result.stops[0]!.arrivalDiffMinutes).toBe(14);
    expect(result.stops[0]!.orders[0]!.deliveryEvent).toBeNull();
    expect(result.stops[1]!.complete).toBe(false);
    expect(result.stops[1]!.comparable).toBe(false);
    expect(result.stops[1]!.reasons.map((reason) => reason.code)).toEqual(
      expect.arrayContaining(['sin_arribo', 'sin_eta_planeado']),
    );
    expect(
      result.stops[1]!.reasons.some(
        (reason) => reason.code === 'pedido_incompleto' && reason.scope === 'pedido',
      ),
    ).toBe(true);
    expect(result.specialStops[0]).toMatchObject({
      stopType: 'comida',
      arrivalEvaluated: false,
      arrivedAt: null,
    });
  });
});

describe('@geokontrol/analysis — corredor y desvío', () => {
  const route = {
    id: '01960000-0000-7000-8000-000000000001',
    version: 1,
    geometry: [
      { lat: 21.0, lng: -101.7 },
      { lat: 21.0, lng: -101.5 },
    ],
  };
  const point = (at: string, lat: number, lng = -101.6) => ({
    lat,
    lng,
    at: d(at),
    source: 'localizador' as const,
    valid: true,
  });

  it('confirma salida sostenida con dos puntos fuera y separa distancia/tiempo', () => {
    const block = evaluateCorridorDeviation({
      route,
      corridorWidthM: 500,
      points: [
        point('2026-12-16T15:00:00.000Z', 21.0),
        point('2026-12-16T15:01:00.000Z', 21.01),
        point('2026-12-16T15:02:00.000Z', 21.01, -101.59),
        point('2026-12-16T15:06:00.000Z', 21.0),
      ],
      startedAt: d('2026-12-16T14:59:00.000Z'),
      closedAt: d('2026-12-16T15:10:00.000Z'),
      verdictComparable: true,
    });
    expect(block.deviation.complete).toBe(true);
    expect(block.deviation.comparable).toBe(true);
    expect(block.deviation.sustainedExits).toBe(1);
    expect(block.deviation.timeOutsideSeconds).toBe(300);
    expect(block.deviation.timeOutsideMinutes).toBe(5);
    expect(block.deviation.distanceOutsideM).toBeGreaterThan(0);
    expect(block.deviation.segments[0]!.geometry).toHaveLength(2);
  });

  it('no declara desvío con un punto aislado fuera', () => {
    const block = evaluateCorridorDeviation({
      route,
      corridorWidthM: 500,
      points: [
        point('2026-12-16T15:00:00.000Z', 21.0),
        point('2026-12-16T15:01:00.000Z', 21.01),
        point('2026-12-16T15:02:00.000Z', 21.0),
      ],
      startedAt: d('2026-12-16T14:59:00.000Z'),
      closedAt: d('2026-12-16T15:10:00.000Z'),
      verdictComparable: true,
    });
    expect(block.deviation.complete).toBe(true);
    expect(block.deviation.sustainedExits).toBe(0);
    expect(block.deviation.distanceOutsideM).toBe(0);
    expect(block.deviation.reasons).toEqual([]);
  });

  it('confirma salida sostenida por cinco minutos con un solo punto fuera', () => {
    const block = evaluateCorridorDeviation({
      route,
      corridorWidthM: 500,
      points: [
        point('2026-12-16T15:00:00.000Z', 21.0),
        point('2026-12-16T15:01:00.000Z', 21.01),
        point('2026-12-16T15:06:00.000Z', 21.01, -101.59),
        point('2026-12-16T15:10:00.000Z', 21.0),
      ],
      startedAt: d('2026-12-16T14:59:00.000Z'),
      closedAt: d('2026-12-16T15:15:00.000Z'),
      verdictComparable: true,
    });
    expect(block.deviation.complete).toBe(true);
    expect(block.deviation.sustainedExits).toBe(1);
    expect(block.deviation.timeOutsideSeconds).toBe(540);
  });

  it('marca incompleto si falta el ancho del corredor', () => {
    const block = evaluateCorridorDeviation({
      route,
      corridorWidthM: null,
      points: [
        point('2026-12-16T15:00:00.000Z', 21.0),
        point('2026-12-16T15:01:00.000Z', 21.0),
      ],
      startedAt: d('2026-12-16T14:59:00.000Z'),
      closedAt: d('2026-12-16T15:15:00.000Z'),
      verdictComparable: true,
    });
    expect(block.deviation.complete).toBe(false);
    expect(block.deviation.comparable).toBe(false);
    expect(block.deviation.sustainedExits).toBeNull();
    expect(block.deviation.reasons[0]!.detail).toContain('ancho de corredor');
  });

  it('marca incompleto sin ruta, sin puntos o con un solo punto', () => {
    const noRoute = evaluateCorridorDeviation({
      route: null,
      corridorWidthM: 500,
      points: [],
      startedAt: null,
      closedAt: null,
      verdictComparable: true,
    });
    expect(noRoute.deviation.reasons[0]!.code).toBe('sin_ruta_planeada');
    expect(noRoute.deviation.complete).toBe(false);

    const noPoints = evaluateCorridorDeviation({
      route,
      corridorWidthM: 500,
      points: [],
      startedAt: d('2026-12-16T14:59:00.000Z'),
      closedAt: d('2026-12-16T15:10:00.000Z'),
      verdictComparable: true,
    });
    expect(noPoints.deviation.reasons[0]!.code).toBe('sin_puntos_validos');

    const onePoint = evaluateCorridorDeviation({
      route,
      corridorWidthM: 500,
      points: [point('2026-12-16T15:00:00.000Z', 21.0)],
      startedAt: d('2026-12-16T14:59:00.000Z'),
      closedAt: d('2026-12-16T15:10:00.000Z'),
      verdictComparable: true,
    });
    expect(onePoint.deviation.reasons[0]!.code).toBe('puntos_insuficientes');
  });
});

describe('@geokontrol/analysis — veredicto y combustible', () => {
  it('copia el veredicto guardado y agrega motivos de incompleto', () => {
    const block = buildVerdictBlock({
      verdict: 'incompleto',
      coverageRatio: 0.5,
      threshold: 0.8,
      ruleVersion: 1,
      evaluatedAt: d('2026-12-16T23:00:00.000Z'),
      frozenAt: null,
      excludedBy: null,
      excludedByName: null,
      exclusionReason: null,
    });
    expect(block.comparable).toBe(false);
    expect(block.reasons.map((reason) => reason.code)).toEqual(
      expect.arrayContaining(['veredicto_incompleto', 'cobertura_insuficiente']),
    );
  });

  it('distingue sin atribución, con atribución e incompleto', () => {
    const now = d('2026-12-17T12:00:00.000Z');
    const trip = {
      startedAt: d('2026-12-16T14:00:00.000Z'),
      closedAt: d('2026-12-16T23:00:00.000Z'),
      plannedDepartureAt: d('2026-12-16T14:00:00.000Z'),
      cancelled: false,
      now,
    };
    const none = shapeFuelAttribution({
      pieces: [],
      recalcPendingSegmentIds: [],
      openSegment: null,
      trip,
      verdictComparable: true,
    });
    expect(none.status).toBe('sin_atribucion');
    expect(none.totals).toBeNull();
    expect(none.reasons[0]!.code).toBe('sin_atribucion');

    const piece = {
      segmentId: '01960000-0000-7000-8000-000000000001',
      segmentStatus: 'cerrado' as const,
      openedAt: d('2026-12-16T10:00:00.000Z'),
      closedAt: d('2026-12-16T23:30:00.000Z'),
      segmentFrozenAt: d('2026-12-17T08:00:00.000Z'),
      portion: 'completa' as const,
      attributionKind: 'reparto_del_tramo' as const,
      distanceObservedM: 1000,
      distanceEstimatedM: 0,
      distanceM: 1000,
      verdict: 'completo' as const,
      shareRatio: '0.5',
      litersAttributed: '10.00',
      costMxnAttributed: '250.00',
      calculatedAt: d('2026-12-16T23:30:00.000Z'),
      segmentCompleteness: 'completo' as const,
      segmentIncompleteReasons: [],
    };
    const attributed = shapeFuelAttribution({
      pieces: [piece],
      recalcPendingSegmentIds: [],
      openSegment: null,
      trip,
      verdictComparable: true,
    });
    expect(attributed.status).toBe('con_atribucion');
    expect(attributed.totals).toEqual({ liters: '10.00', costMxn: '250.00' });
    expect(attributed.items[0]!.shareRatio).toBe('0.50000000');
    expect(attributed.isFrozen).toBe(true);
    expect(attributed.frozenAt).toBe('2026-12-17T08:00:00.000Z');

    const incomplete = shapeFuelAttribution({
      pieces: [{ ...piece, segmentCompleteness: 'incompleto', segmentIncompleteReasons: [{ code: 'sin_km', tripId: null, detail: null }] }],
      recalcPendingSegmentIds: [],
      openSegment: null,
      trip,
      verdictComparable: true,
    });
    expect(incomplete.complete).toBe(false);
    expect(incomplete.comparable).toBe(false);
    expect(incomplete.reasons.some((reason) => reason.code === 'sin_km')).toBe(true);

    const calculating = shapeFuelAttribution({
      pieces: [],
      recalcPendingSegmentIds: ['01960000-0000-7000-8000-000000000099'],
      openSegment: null,
      trip,
      verdictComparable: true,
    });
    expect(calculating.status).toBe('atribucion_en_calculo');
    expect(calculating.totals).toBeNull();
    expect(calculating.reasons.some((reason) => reason.code === 'atribucion_en_calculo')).toBe(true);

    const open = shapeFuelAttribution({
      pieces: [],
      recalcPendingSegmentIds: [],
      openSegment: {
        id: '01960000-0000-7000-8000-000000000098',
        openedAt: d('2026-12-16T10:00:00.000Z'),
      },
      trip,
      verdictComparable: true,
    });
    expect(open.status).toBe('tramo_abierto');
    expect(open.openSegment?.id).toBe('01960000-0000-7000-8000-000000000098');
    expect(open.totals).toBeNull();
    expect(open.reasons[0]!.code).toBe('tramo_abierto');
  });

  it('reutiliza el ensamblado y recolecta motivos sin duplicados', () => {
    const verdict = buildVerdictBlock(null);
    const time = compareTripTime({
      plannedDepartureAt: null,
      plannedReturnAt: null,
      startedAt: null,
      closedAt: null,
      hasCurrentRoute: false,
      verdictComparable: false,
    });
    const stops = compareStopArrivals({ stops: [], specialStops: [], verdictComparable: false });
    const corridor = evaluateCorridorDeviation({
      route: null,
      corridorWidthM: null,
      points: [],
      startedAt: null,
      closedAt: null,
      verdictComparable: false,
    });
    const fuel = shapeFuelAttribution({
      pieces: [],
      recalcPendingSegmentIds: [],
      openSegment: null,
      trip: {
        startedAt: null,
        closedAt: null,
        plannedDepartureAt: null,
        cancelled: false,
        now: d('2026-12-17T12:00:00.000Z'),
      },
      verdictComparable: false,
    });
    const summary = assembleSummary({
      tripId: '01960000-0000-7000-8000-000000000001',
      unitId: '01960000-0000-7000-8000-000000000002',
      operationalDate: '2026-12-16',
      routeVersion: null,
      routeVersionId: null,
      computedAt: d('2026-12-17T12:00:00.000Z'),
      calculatorVersion: 1,
      verdict,
      time,
      stops: stops.stops,
      specialStops: stops.specialStops,
      corridor,
      fuel,
      inputs: { routeVersionId: null, tripStopIds: [], orderIds: [], fuelSegmentIds: [] },
    });
    expect(summary.verdict.comparable).toBe(false);
    expect(summary.time.comparable).toBe(false);
    expect(summary.corridor.deviation.comparable).toBe(false);
    expect(summary.freeze.fuel.state).toBe('sin_atribucion');
    expect(summary.reasons.length).toBeGreaterThan(0);
  });
});
