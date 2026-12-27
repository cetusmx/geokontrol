import { describe, expect, it } from 'vitest';
import {
  assembleSummary,
  buildVerdictBlock,
  compareStopArrivals,
  compareTripTime,
  computeFreeze,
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
    expect(result.stops[0]!.orders[0]!.evidenceReference).toBeNull();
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

  it('propaga evidencia de campo, mostrador y ausencia sin alterar complete, comparable ni motivos', () => {
    const baseStop = {
      tripStopId: '01960000-0000-7000-8000-000000000101',
      sequence: 1,
      label: 'Parada 1',
      lat: 21.1,
      lng: -101.6,
      etaAt: d('2026-12-16T15:00:00.000Z'),
      arrivedAt: d('2026-12-16T15:14:00.000Z'),
    };
    const fieldEvent = {
      occurredAt: '2026-12-16T15:10:00.000Z',
      channel: 'campo' as const,
      evidence: 'firma',
    };
    const counterEvent = {
      occurredAt: '2026-12-16T15:12:00.000Z',
      channel: 'mostrador' as const,
      evidence: 'foto_documento',
    };
    const result = compareStopArrivals({
      stops: [
        {
          ...baseStop,
          orders: [
            {
              orderId: '01960000-0000-7000-8000-000000000111',
              erpFolio: 'F-1',
              status: 'asignado',
              deliveryEvent: fieldEvent,
              evidenceReference: 'firma:01960000-0000-7000-8000-000000000201',
            },
            {
              orderId: '01960000-0000-7000-8000-000000000112',
              erpFolio: 'F-2',
              status: 'asignado',
              deliveryEvent: counterEvent,
              evidenceReference: 'foto:01960000-0000-7000-8000-000000000202',
            },
            {
              orderId: '01960000-0000-7000-8000-000000000113',
              erpFolio: 'F-3',
              status: 'asignado',
              deliveryEvent: null,
              evidenceReference: null,
            },
            {
              orderId: '01960000-0000-7000-8000-000000000114',
              erpFolio: 'F-4',
              status: 'asignado',
            },
          ],
        },
      ],
      specialStops: [],
      verdictComparable: true,
    });

    const stop = result.stops[0]!;
    expect(stop.complete).toBe(true);
    expect(stop.comparable).toBe(true);
    expect(stop.reasons).toEqual([]);
    expect(result.reasons).toEqual([]);
    expect(stop.orders).toEqual([
      expect.objectContaining({
        orderId: '01960000-0000-7000-8000-000000000111',
        deliveryEvent: fieldEvent,
        evidenceReference: 'firma:01960000-0000-7000-8000-000000000201',
      }),
      expect.objectContaining({
        orderId: '01960000-0000-7000-8000-000000000112',
        deliveryEvent: counterEvent,
        evidenceReference: 'foto:01960000-0000-7000-8000-000000000202',
      }),
      expect.objectContaining({
        orderId: '01960000-0000-7000-8000-000000000113',
        deliveryEvent: null,
        evidenceReference: null,
      }),
      expect.objectContaining({
        orderId: '01960000-0000-7000-8000-000000000114',
        deliveryEvent: null,
        evidenceReference: null,
      }),
    ]);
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
  const now = d('2026-12-17T12:00:00.000Z');
  const trip = {
    startedAt: d('2026-12-16T14:00:00.000Z'),
    closedAt: d('2026-12-16T23:00:00.000Z'),
    plannedDepartureAt: d('2026-12-16T14:00:00.000Z'),
    cancelled: false,
    now,
  };
  const basePiece = {
    segmentId: '01960000-0000-7000-8000-000000000001',
    segmentStatus: 'cerrado' as const,
    openedAt: d('2026-12-16T10:00:00.000Z'),
    closedAt: d('2026-12-16T23:30:00.000Z'),
    segmentFrozenAt: d('2026-12-17T08:00:00.000Z'),
    portion: 'completa' as const,
    attributionKind: 'reparto_del_tramo' as const,
    distanceObservedM: 1000,
    distanceEstimatedM: 100,
    distanceM: 1100,
    verdict: 'completo' as const,
    shareRatio: '0.5',
    litersAttributed: '10.5',
    costMxnAttributed: '250.5',
    calculatedAt: d('2026-12-16T23:30:00.000Z'),
    segmentCompleteness: 'completo' as const,
    segmentIncompleteReasons: [],
  };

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

    const attributed = shapeFuelAttribution({
      pieces: [{ ...basePiece, distanceEstimatedM: 0, distanceM: 1000, litersAttributed: '10.00', costMxnAttributed: '250.00' }],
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
      pieces: [{ ...basePiece, segmentCompleteness: 'incompleto', segmentIncompleteReasons: [{ code: 'sin_km', tripId: null, detail: null }] }],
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

  it('suma varias piezas cerradas con decimales de dos y participación de ocho', () => {
    const secondPiece = {
      ...basePiece,
      segmentId: '01960000-0000-7000-8000-000000000002',
      openedAt: d('2026-12-16T18:00:00.000Z'),
      closedAt: d('2026-12-16T23:00:00.000Z'),
      segmentFrozenAt: d('2026-12-17T09:30:00.000Z'),
      portion: 'entre_cortes' as const,
      distanceObservedM: 500,
      distanceEstimatedM: 0,
      distanceM: 500,
      shareRatio: '0.25',
      litersAttributed: '5.25',
      costMxnAttributed: '131.25',
    };
    const block = shapeFuelAttribution({
      pieces: [basePiece, secondPiece],
      recalcPendingSegmentIds: [],
      // Un tramo abierto no gana a una atribución guardada.
      openSegment: {
        id: '01960000-0000-7000-8000-000000000098',
        openedAt: d('2026-12-16T12:00:00.000Z'),
      },
      trip,
      verdictComparable: true,
    });
    expect(block.status).toBe('con_atribucion');
    expect(block.attributionKind).toBe('reparto_del_tramo');
    expect(block.complete).toBe(true);
    expect(block.comparable).toBe(true);
    expect(block.isFrozen).toBe(true);
    expect(block.frozenAt).toBe('2026-12-17T09:30:00.000Z');
    expect(block.openSegment).toBeNull();
    expect(block.totals).toEqual({ liters: '15.75', costMxn: '381.75' });
    expect(block.reasons).toEqual([]);
    expect(block.items).toHaveLength(2);
    expect(block.items[0]).toMatchObject({
      segmentId: basePiece.segmentId,
      portion: 'completa',
      attributionKind: 'reparto_del_tramo',
      shareRatio: '0.50000000',
      litersAttributed: '10.50',
      costMxnAttributed: '250.50',
      segmentCompleteness: 'completo',
      segmentFrozenAt: '2026-12-17T08:00:00.000Z',
      isComplete: true,
      isFrozen: true,
    });
    expect(block.items[1]).toMatchObject({
      segmentId: secondPiece.segmentId,
      portion: 'entre_cortes',
      attributionKind: 'reparto_del_tramo',
      shareRatio: '0.25000000',
      litersAttributed: '5.25',
      costMxnAttributed: '131.25',
      isComplete: true,
      isFrozen: true,
    });

    const excludedVerdict = shapeFuelAttribution({
      pieces: [basePiece],
      recalcPendingSegmentIds: [],
      openSegment: null,
      trip,
      verdictComparable: false,
    });
    expect(excludedVerdict.complete).toBe(true);
    expect(excludedVerdict.comparable).toBe(false);

    const unfrozen = shapeFuelAttribution({
      pieces: [{ ...basePiece, segmentFrozenAt: null }],
      recalcPendingSegmentIds: [],
      openSegment: null,
      trip,
      verdictComparable: true,
    });
    expect(unfrozen.status).toBe('con_atribucion');
    expect(unfrozen.isFrozen).toBe(false);
    expect(unfrozen.frozenAt).toBeNull();
    expect(unfrozen.items[0]!.isFrozen).toBe(false);
    expect(unfrozen.items[0]!.segmentFrozenAt).toBeNull();
  });

  it('copia incompleto, motivos y congelamiento de E04 y deja el total no comparable', () => {
    const reasons = [
      { code: 'viaje_incompleto' as const, tripId: '01960000-0000-7000-8000-000000000011', detail: 'Veredicto incompleto en E04' },
      { code: 'hueco_sin_estimar' as const, tripId: null, detail: null },
    ];
    const block = shapeFuelAttribution({
      pieces: [
        basePiece,
        {
          ...basePiece,
          segmentId: '01960000-0000-7000-8000-000000000003',
          segmentFrozenAt: d('2026-12-17T09:00:00.000Z'),
          portion: 'antes_del_cierre',
          shareRatio: '0.5',
          litersAttributed: '5.00',
          costMxnAttributed: '125.00',
          segmentCompleteness: 'incompleto',
          segmentIncompleteReasons: reasons,
        },
      ],
      recalcPendingSegmentIds: [],
      openSegment: null,
      trip,
      verdictComparable: true,
    });
    expect(block.status).toBe('con_atribucion');
    expect(block.complete).toBe(false);
    expect(block.comparable).toBe(false);
    expect(block.totals).toEqual({ liters: '15.50', costMxn: '375.50' });
    expect(block.isFrozen).toBe(true);
    expect(block.frozenAt).toBe('2026-12-17T09:00:00.000Z');
    expect(block.items[1]).toMatchObject({
      segmentCompleteness: 'incompleto',
      segmentIncompleteReasons: reasons,
      isComplete: false,
      isFrozen: true,
      attributionKind: 'reparto_del_tramo',
    });
    expect(block.items[1]!.segmentIncompleteReasons).not.toBe(reasons);
    expect(block.reasons).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'viaje_incompleto',
          scope: 'combustible',
          detail: 'Veredicto incompleto en E04',
        }),
        expect.objectContaining({
          code: 'hueco_sin_estimar',
          scope: 'combustible',
          detail: 'Hueco de telemetría sin estimar',
        }),
      ]),
    );
  });

  it('marca atribución en cálculo si hay piezas y además un tramo aplicable pendiente', () => {
    const block = shapeFuelAttribution({
      pieces: [basePiece],
      recalcPendingSegmentIds: ['01960000-0000-7000-8000-000000000099'],
      openSegment: null,
      trip,
      verdictComparable: true,
    });
    expect(block.status).toBe('atribucion_en_calculo');
    expect(block.complete).toBe(false);
    expect(block.comparable).toBe(false);
    expect(block.isFrozen).toBe(false);
    expect(block.frozenAt).toBeNull();
    expect(block.attributionKind).toBe('reparto_del_tramo');
    expect(block.items).toHaveLength(1);
    expect(block.items[0]!.attributionKind).toBe('reparto_del_tramo');
    expect(block.totals).toEqual({ liters: '10.50', costMxn: '250.50' });
    expect(block.reasons.map((reason) => reason.code)).toContain('atribucion_en_calculo');
    expect(block.reasons[0]).toMatchObject({
      code: 'atribucion_en_calculo',
      scope: 'combustible',
    });
  });

  it('marca atribución en cálculo con pieza sin_calcular o solicitud pendiente sin pieza', () => {
    const withUncalculatedPiece = shapeFuelAttribution({
      pieces: [{ ...basePiece, segmentCompleteness: 'sin_calcular', segmentFrozenAt: null }],
      recalcPendingSegmentIds: [],
      openSegment: null,
      trip,
      verdictComparable: true,
    });
    expect(withUncalculatedPiece.status).toBe('atribucion_en_calculo');
    expect(withUncalculatedPiece.items[0]).toMatchObject({
      segmentCompleteness: 'sin_calcular',
      isComplete: false,
      isFrozen: false,
    });
    expect(withUncalculatedPiece.totals).toEqual({ liters: '10.50', costMxn: '250.50' });
    expect(withUncalculatedPiece.reasons[0]!.code).toBe('atribucion_en_calculo');

    const pendingWithoutPiece = shapeFuelAttribution({
      pieces: [],
      recalcPendingSegmentIds: ['01960000-0000-7000-8000-000000000099'],
      openSegment: null,
      trip,
      verdictComparable: true,
    });
    expect(pendingWithoutPiece.status).toBe('atribucion_en_calculo');
    expect(pendingWithoutPiece.items).toEqual([]);
    expect(pendingWithoutPiece.totals).toBeNull();
    expect(pendingWithoutPiece.reasons.map((reason) => reason.code)).toEqual([
      'atribucion_en_calculo',
    ]);
    expect(pendingWithoutPiece.reasons.map((reason) => reason.code)).not.toContain(
      'sin_atribucion',
    );
  });

  it('distingue tramo abierto aplicable de sin atribución y de un tramo abierto ajeno', () => {
    const open = shapeFuelAttribution({
      pieces: [],
      recalcPendingSegmentIds: [],
      openSegment: {
        id: '01960000-0000-7000-8000-000000000098',
        openedAt: d('2026-12-16T15:00:00.000Z'),
      },
      trip,
      verdictComparable: true,
    });
    expect(open.status).toBe('tramo_abierto');
    expect(open.attributionKind).toBe('reparto_del_tramo');
    expect(open.complete).toBe(false);
    expect(open.comparable).toBe(false);
    expect(open.items).toEqual([]);
    expect(open.totals).toBeNull();
    expect(open.openSegment).toEqual({
      id: '01960000-0000-7000-8000-000000000098',
      openedAt: '2026-12-16T15:00:00.000Z',
    });
    expect(open.reasons.map((reason) => reason.code)).toEqual(['tramo_abierto']);

    const unrelatedOpen = shapeFuelAttribution({
      pieces: [],
      recalcPendingSegmentIds: [],
      openSegment: {
        id: '01960000-0000-7000-8000-000000000097',
        openedAt: d('2026-12-17T10:00:00.000Z'),
      },
      trip: { ...trip, closedAt: d('2026-12-16T20:00:00.000Z') },
      verdictComparable: true,
    });
    expect(unrelatedOpen.status).toBe('sin_atribucion');
    expect(unrelatedOpen.openSegment).toBeNull();
    expect(unrelatedOpen.totals).toBeNull();
    expect(unrelatedOpen.reasons.map((reason) => reason.code)).toEqual(['sin_atribucion']);
  });

  it('no considera aplicable un tramo abierto que apenas toca el fin del viaje', () => {
    const boundaryOpen = shapeFuelAttribution({
      pieces: [],
      recalcPendingSegmentIds: [],
      openSegment: {
        id: '01960000-0000-7000-8000-000000000096',
        openedAt: trip.closedAt,
      },
      trip,
      verdictComparable: true,
    });
    expect(boundaryOpen.status).toBe('sin_atribucion');
    expect(boundaryOpen.openSegment).toBeNull();
    expect(boundaryOpen.reasons.map((reason) => reason.code)).toEqual(['sin_atribucion']);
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

  it('congela por componentes: contenido con el veredicto y combustible con sus tramos', () => {
    const frozenVerdict = buildVerdictBlock({
      verdict: 'completo',
      coverageRatio: 1,
      threshold: 0.8,
      ruleVersion: 1,
      evaluatedAt: d('2026-12-17T09:00:00.000Z'),
      frozenAt: d('2026-12-19T09:00:00.000Z'),
      excludedBy: null,
      excludedByName: null,
      exclusionReason: null,
    });
    const sinAtribucion = shapeFuelAttribution({
      pieces: [],
      recalcPendingSegmentIds: [],
      openSegment: null,
      trip: {
        startedAt: d('2026-12-16T14:00:00.000Z'),
        closedAt: d('2026-12-16T23:00:00.000Z'),
        plannedDepartureAt: d('2026-12-16T14:00:00.000Z'),
        cancelled: false,
        now: d('2026-12-19T10:00:00.000Z'),
      },
      verdictComparable: true,
    });
    const freezeSinAtribucion = computeFreeze(frozenVerdict, sinAtribucion);
    expect(freezeSinAtribucion.time).toEqual({
      state: 'firme',
      frozenAt: '2026-12-19T09:00:00.000Z',
    });
    expect(freezeSinAtribucion.corridor).toEqual(freezeSinAtribucion.time);
    expect(freezeSinAtribucion.verdict).toEqual(freezeSinAtribucion.time);
    expect(freezeSinAtribucion.fuel).toEqual({ state: 'sin_atribucion', frozenAt: null });

    const attributed = shapeFuelAttribution({
      pieces: [
        {
          segmentId: '01960000-0000-7000-8000-000000000010',
          segmentStatus: 'cerrado',
          openedAt: d('2026-12-15T14:00:00.000Z'),
          closedAt: d('2026-12-16T23:05:00.000Z'),
          segmentFrozenAt: d('2026-12-18T09:00:00.000Z'),
          portion: 'completa',
          attributionKind: 'reparto_del_tramo',
          distanceObservedM: 12000,
          distanceEstimatedM: 0,
          distanceM: 12000,
          verdict: 'completo',
          shareRatio: '1.00000000',
          litersAttributed: '10.00',
          costMxnAttributed: '250.00',
          calculatedAt: d('2026-12-17T09:00:00.000Z'),
          segmentCompleteness: 'completo',
          segmentIncompleteReasons: [],
        },
      ],
      recalcPendingSegmentIds: [],
      openSegment: null,
      trip: {
        startedAt: d('2026-12-16T14:00:00.000Z'),
        closedAt: d('2026-12-16T23:00:00.000Z'),
        plannedDepartureAt: d('2026-12-16T14:00:00.000Z'),
        cancelled: false,
        now: d('2026-12-19T10:00:00.000Z'),
      },
      verdictComparable: true,
    });
    expect(computeFreeze(frozenVerdict, attributed).fuel).toEqual({
      state: 'firme',
      frozenAt: '2026-12-18T09:00:00.000Z',
    });

    const unfrozenVerdict = buildVerdictBlock({
      verdict: 'incompleto',
      coverageRatio: 0.5,
      threshold: 0.8,
      ruleVersion: 1,
      evaluatedAt: d('2026-12-17T09:00:00.000Z'),
      frozenAt: null,
      excludedBy: null,
      excludedByName: null,
      exclusionReason: null,
    });
    const unfrozenFuel = shapeFuelAttribution({
      pieces: [
        {
          segmentId: '01960000-0000-7000-8000-000000000010',
          segmentStatus: 'cerrado',
          openedAt: d('2026-12-15T14:00:00.000Z'),
          closedAt: d('2026-12-16T23:05:00.000Z'),
          segmentFrozenAt: null,
          portion: 'completa',
          attributionKind: 'reparto_del_tramo',
          distanceObservedM: 12000,
          distanceEstimatedM: 0,
          distanceM: 12000,
          verdict: 'incompleto',
          shareRatio: '1.00000000',
          litersAttributed: '10.00',
          costMxnAttributed: '250.00',
          calculatedAt: d('2026-12-17T09:00:00.000Z'),
          segmentCompleteness: 'incompleto',
          segmentIncompleteReasons: [{ code: 'viaje_incompleto', tripId: null, detail: null }],
        },
      ],
      recalcPendingSegmentIds: [],
      openSegment: null,
      trip: {
        startedAt: d('2026-12-16T14:00:00.000Z'),
        closedAt: d('2026-12-16T23:00:00.000Z'),
        plannedDepartureAt: d('2026-12-16T14:00:00.000Z'),
        cancelled: false,
        now: d('2026-12-19T10:00:00.000Z'),
      },
      verdictComparable: false,
    });
    const pending = computeFreeze(unfrozenVerdict, unfrozenFuel);
    expect(pending.time).toEqual({ state: 'en_conciliacion', frozenAt: null });
    expect(pending.fuel).toEqual({ state: 'en_conciliacion', frozenAt: null });
  });
});
