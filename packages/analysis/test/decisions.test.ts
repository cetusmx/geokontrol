import { describe, expect, it } from 'vitest';
import type {
  DecisionMeasurement,
  DecisionMetric,
} from '@geokontrol/core';
import {
  buildDecisionMeasurement,
  computeDecisionEffect,
  evaluateDecisionNextPeriod,
  quarterBounds,
  quarterOfMonth,
  type DecisionFleetSnapshot,
  type DecisionUnitSnapshot,
} from '../src/decisions/measure.js';

const REPORT_ID = '01950000-0000-7000-8000-000000009001';

function unitSnapshot(overrides: Partial<DecisionUnitSnapshot> = {}): DecisionUnitSnapshot {
  return {
    periodMonth: '2026-10',
    reportId: REPORT_ID,
    comparabilityState: 'comparable',
    sampleStatus: 'suficiente',
    comparableTrips: 4,
    consumption: {
      consumptionL100km: '8.0000',
      consumptionKmPerL: '12.5000',
      deviationPct: '0.00',
      deviationDirection: 'igual',
      complete: true,
      comparable: true,
      reasons: [],
    },
    deviation: {
      sustainedExitsTotal: 1,
      distanceOutsideMTotal: 5000,
      timeOutsideSecondsTotal: 600,
      timeOutsideMinutesTotal: 10,
      measuredTrips: 4,
      complete: true,
      comparable: true,
      reasons: [],
    },
    expectedTime: {
      totalDiffSeconds: 4800,
      totalDiffMinutes: 80,
      averageDiffMinutes: 20,
      measuredTrips: 4,
      complete: true,
      comparable: true,
      reasons: [],
    },
    arrival: {
      measuredStops: 10,
      measuredOrders: 12,
      totalStops: 10,
      excludedStops: 0,
      averageArrivalDiffMinutes: 8,
      complete: true,
      comparable: true,
      reasons: [],
    },
    recordedAt: '2026-11-01T06:05:00.000Z',
    ...overrides,
  };
}

function fleetSnapshot(overrides: Partial<DecisionFleetSnapshot> = {}): DecisionFleetSnapshot {
  return {
    periodMonth: '2026-10',
    reportId: REPORT_ID,
    comparableTrips: 4,
    consumption: {
      consumptionL100km: '7.0000',
      consumptionKmPerL: '14.2857',
      totalDistanceM: 500000,
      totalLiters: '35.00',
    },
    deviation: {
      sustainedExitsTotal: 2,
      distanceOutsideMTotal: 9400,
      timeOutsideSecondsTotal: 900,
      timeOutsideMinutesTotal: 15,
      measuredTrips: 4,
    },
    expectedTime: {
      averageDiffMinutes: 14,
      totalDiffMinutes: 56,
      totalDiffSeconds: 3360,
      measuredTrips: 4,
    },
    arrival: { averageArrivalDiffMinutes: 6, measuredStops: 20, totalStops: 20 },
    recordedAt: '2026-11-01T06:05:00.000Z',
    ...overrides,
  };
}

function measureUnit(metric: DecisionMetric, snapshot = unitSnapshot()): DecisionMeasurement {
  return buildDecisionMeasurement({
    metric,
    period: snapshot.periodMonth,
    scope: 'unidad',
    snapshot: { kind: 'unit', data: snapshot },
  });
}

function measureFleet(metric: DecisionMetric, snapshot = fleetSnapshot()): DecisionMeasurement {
  return buildDecisionMeasurement({
    metric,
    period: snapshot.periodMonth,
    scope: 'flota',
    snapshot: { kind: 'fleet', data: snapshot },
  });
}

describe('decisiones E06-S4: medición antes/después y efecto', () => {
  it('mapea métricas canónicas de unidad y flota desde el informe cerrado', () => {
    const consumption = measureUnit('consumo');
    expect(consumption).toMatchObject({
      period: '2026-10',
      status: 'comparable',
      metric: 'consumo',
      canonicalValue: '8.0000',
      canonicalUnit: 'L/100km',
      displayValue: '12.5000',
      displayUnit: 'km/L',
      reportId: REPORT_ID,
    });

    const deviation = measureUnit('desvio_sostenido');
    expect(deviation).toMatchObject({
      status: 'comparable',
      canonicalValue: 5000,
      canonicalUnit: 'm',
      displayValue: '5.0',
      displayUnit: 'km',
    });
    expect(deviation.context).toMatchObject({ sustainedExitsTotal: 1, measuredTrips: 4 });

    const time = measureUnit('diferencia_esperada_tiempo');
    expect(time).toMatchObject({
      status: 'comparable',
      canonicalValue: 20,
      displayValue: 20,
      canonicalUnit: 'min',
    });
    const arrival = measureUnit('arribo_por_parada');
    expect(arrival).toMatchObject({
      status: 'comparable',
      canonicalValue: 8,
      displayValue: 8,
      canonicalUnit: 'min',
    });
    expect(arrival.context).toMatchObject({ measuredStops: 10, measuredOrders: 12 });

    const fleetConsumption = measureFleet('consumo');
    expect(fleetConsumption).toMatchObject({
      status: 'comparable',
      canonicalValue: '7.0000',
      displayValue: '14.2857',
      displayUnit: 'km/L',
    });
    expect(measureFleet('desvio_sostenido')).toMatchObject({
      canonicalValue: 9400,
      displayValue: '9.4',
    });
    expect(measureFleet('diferencia_esperada_tiempo')).toMatchObject({
      canonicalValue: 14,
      displayValue: 14,
    });
    expect(measureFleet('arribo_por_parada')).toMatchObject({
      canonicalValue: 6,
      displayValue: 6,
    });
  });

  it('devuelve pendiente_cierre cuando el informe no existe y no inventa ceros', () => {
    const pending = buildDecisionMeasurement({
      metric: 'consumo',
      period: '2026-11',
      scope: 'unidad',
      snapshot: { kind: 'missing', period: '2026-11' },
      pendingDetail: 'El periodo previo aún no tiene informe cerrado.',
    });
    expect(pending).toMatchObject({
      status: 'pendiente_cierre',
      canonicalValue: null,
      displayValue: null,
      reportId: null,
      reasonDetail: 'El periodo previo aún no tiene informe cerrado.',
    });
  });

  it('marca no_comparable con motivo legible sin rellenar valores', () => {
    const noReference = measureUnit(
      'consumo',
      unitSnapshot({
        comparabilityState: 'sin_referencia',
        consumption: {
          consumptionL100km: '8.0000',
          consumptionKmPerL: '12.5000',
          complete: true,
          comparable: false,
          deviationPct: null,
          reasons: [{ code: 'sin_referencia', detail: null }],
        },
      }),
    );
    expect(noReference).toMatchObject({
      status: 'no_comparable',
      canonicalValue: null,
      displayValue: null,
      reason: 'sin_referencia',
      reasonDetail: 'Sin referencia en 2026-10.',
    });

    const insufficient = measureUnit(
      'desvio_sostenido',
      unitSnapshot({
        comparabilityState: 'muestra_insuficiente',
        sampleStatus: 'insuficiente',
        deviation: {
          ...(unitSnapshot().deviation as Record<string, unknown>),
          comparable: false,
          reasons: [{ code: 'muestra_insuficiente', detail: null }],
        },
      }),
    );
    expect(insufficient).toMatchObject({
      status: 'no_comparable',
      canonicalValue: null,
      reason: 'muestra_insuficiente',
    });

    const noData = measureUnit(
      'arribo_por_parada',
      unitSnapshot({
        comparabilityState: 'sin_datos_suficientes',
        sampleStatus: 'sin_datos',
        comparableTrips: 0,
        arrival: {
          measuredStops: 0,
          measuredOrders: 0,
          totalStops: 0,
          excludedStops: 0,
          averageArrivalDiffMinutes: null,
          complete: false,
          comparable: false,
          reasons: [{ code: 'sin_datos_suficientes', detail: null }],
        },
      }),
    );
    expect(noData).toMatchObject({
      status: 'no_comparable',
      reason: 'sin_datos_suficientes',
      reasonDetail: 'Sin datos suficientes en 2026-10.',
    });

    const loadOnly = measureUnit(
      'arribo_por_parada',
      unitSnapshot({
        arrival: {
          measuredStops: 0,
          measuredOrders: 0,
          totalStops: 0,
          excludedStops: 0,
          averageArrivalDiffMinutes: null,
          complete: false,
          comparable: false,
          reasons: [{ code: 'sin_paradas_de_entrega', detail: null }],
        },
      }),
    );
    expect(loadOnly).toMatchObject({
      status: 'no_comparable',
      reason: 'sin_paradas_de_entrega',
      reasonDetail: 'Sin paradas de entrega en 2026-10.',
    });

    const fleetNoData = measureFleet('consumo', fleetSnapshot({ comparableTrips: 0 }));
    expect(fleetNoData).toMatchObject({
      status: 'no_comparable',
      reason: 'sin_datos_suficientes',
    });
    expect(fleetNoData.canonicalValue).toBeNull();
  });

  it('calcula efecto medido para consumo con delta firmado, deltaPct y dirección', () => {
    const before = measureUnit('consumo');
    const improved = measureUnit(
      'consumo',
      unitSnapshot({
        periodMonth: '2026-11',
        consumption: {
          consumptionL100km: '7.8500',
          consumptionKmPerL: '12.7389',
          complete: true,
          comparable: true,
          reasons: [],
        },
      }),
    );
    const effect = computeDecisionEffect({
      metric: 'consumo',
      before,
      after: improved,
      measuredAt: '2026-12-01T06:05:00.000Z',
    });
    expect(effect).toMatchObject({
      state: 'medido',
      delta: '-0.1500',
      deltaUnit: 'L/100km',
      deltaPct: '-1.88',
      direction: 'mejora',
      reason: null,
      measuredAt: '2026-11-01T06:05:00.000Z',
    });

    const worse = measureUnit(
      'consumo',
      unitSnapshot({
        periodMonth: '2026-11',
        consumption: {
          consumptionL100km: '8.1500',
          consumptionKmPerL: '12.2699',
          complete: true,
          comparable: true,
          reasons: [],
        },
      }),
    );
    expect(
      computeDecisionEffect({ metric: 'consumo', before, after: worse, measuredAt: 'x' }),
    ).toMatchObject({ delta: '+0.1500', deltaPct: '+1.88', direction: 'empeora' });

    const same = measureUnit(
      'consumo',
      unitSnapshot({
        periodMonth: '2026-11',
        consumption: {
          consumptionL100km: '8.0000',
          consumptionKmPerL: '12.5000',
          complete: true,
          comparable: true,
          reasons: [],
        },
      }),
    );
    expect(
      computeDecisionEffect({ metric: 'consumo', before, after: same, measuredAt: 'x' }),
    ).toMatchObject({ delta: '0.0000', deltaPct: '0.00', direction: 'sin_cambio' });
  });

  it('calcula efecto entero en unidad nativa para desvío, tiempo y arribo', () => {
    const beforeTime = measureUnit('diferencia_esperada_tiempo');
    const afterTime = measureUnit(
      'diferencia_esperada_tiempo',
      unitSnapshot({
        expectedTime: {
          averageDiffMinutes: 12,
          totalDiffMinutes: 48,
          totalDiffSeconds: 2880,
          measuredTrips: 4,
          complete: true,
          comparable: true,
          reasons: [],
        },
      }),
    );
    expect(
      computeDecisionEffect({
        metric: 'diferencia_esperada_tiempo',
        before: beforeTime,
        after: afterTime,
        measuredAt: 'x',
      }),
    ).toMatchObject({
      state: 'medido',
      delta: -8,
      deltaUnit: 'min',
      deltaPct: null,
      direction: 'mejora',
    });

    const beforeDeviation = measureUnit('desvio_sostenido');
    const afterDeviation = measureUnit(
      'desvio_sostenido',
      unitSnapshot({
        deviation: {
          sustainedExitsTotal: 1,
          distanceOutsideMTotal: 3000,
          timeOutsideSecondsTotal: 300,
          timeOutsideMinutesTotal: 5,
          measuredTrips: 4,
          complete: true,
          comparable: true,
          reasons: [],
        },
      }),
    );
    expect(
      computeDecisionEffect({
        metric: 'desvio_sostenido',
        before: beforeDeviation,
        after: afterDeviation,
        measuredAt: 'x',
      }),
    ).toMatchObject({ state: 'medido', delta: -2000, deltaUnit: 'm', direction: 'mejora' });

    const beforeArrival = measureUnit('arribo_por_parada');
    const afterArrival = measureUnit(
      'arribo_por_parada',
      unitSnapshot({
        arrival: {
          measuredStops: 10,
          measuredOrders: 12,
          totalStops: 10,
          excludedStops: 0,
          averageArrivalDiffMinutes: 9,
          complete: true,
          comparable: true,
          reasons: [],
        },
      }),
    );
    expect(
      computeDecisionEffect({
        metric: 'arribo_por_parada',
        before: beforeArrival,
        after: afterArrival,
        measuredAt: 'x',
      }),
    ).toMatchObject({ state: 'medido', delta: 1, deltaUnit: 'min', direction: 'empeora' });
  });

  it('marca no_medible con motivo si antes o después no son comparables', () => {
    const beforeNoRef = measureUnit(
      'consumo',
      unitSnapshot({
        comparabilityState: 'sin_referencia',
        consumption: {
          consumptionL100km: '8.0000',
          consumptionKmPerL: '12.5000',
          complete: true,
          comparable: false,
          reasons: [{ code: 'sin_referencia', detail: null }],
        },
      }),
    );
    const afterComparable = measureUnit(
      'consumo',
      unitSnapshot({
        periodMonth: '2026-11',
        consumption: {
          consumptionL100km: '7.5000',
          consumptionKmPerL: '13.3333',
          complete: true,
          comparable: true,
          reasons: [],
        },
      }),
    );
    const effect = computeDecisionEffect({
      metric: 'consumo',
      before: beforeNoRef,
      after: afterComparable,
      measuredAt: '2026-12-01T06:05:00.000Z',
    });
    expect(effect).toMatchObject({
      state: 'no_medible',
      delta: null,
      direction: null,
      reason: 'sin_referencia',
    });
    expect(effect.reasonDetail).toContain('El valor antes no es comparable');

    const beforeOk = measureUnit('diferencia_esperada_tiempo');
    const afterIncomplete = measureUnit(
      'diferencia_esperada_tiempo',
      unitSnapshot({
        expectedTime: {
          averageDiffMinutes: 12,
          totalDiffMinutes: 48,
          totalDiffSeconds: 2880,
          measuredTrips: 4,
          complete: false,
          comparable: false,
          reasons: [{ code: 'tiempo_incompleto', detail: 'Faltan viajes con tiempo completo.' }],
        },
      }),
    );
    const effectAfter = computeDecisionEffect({
      metric: 'diferencia_esperada_tiempo',
      before: beforeOk,
      after: afterIncomplete,
      measuredAt: 'x',
    });
    expect(effectAfter).toMatchObject({
      state: 'no_medible',
      reason: 'tiempo_incompleto',
    });
    expect(effectAfter.reasonDetail).toContain('El valor después no es comparable');
  });

  it('evalúa el periodo siguiente sostiene, no_sostiene, no_medible y pendiente', () => {
    const before = measureUnit('diferencia_esperada_tiempo');
    const after = measureUnit(
      'diferencia_esperada_tiempo',
      unitSnapshot({
        periodMonth: '2026-11',
        expectedTime: {
          averageDiffMinutes: 12,
          totalDiffMinutes: 48,
          totalDiffSeconds: 2880,
          measuredTrips: 4,
          complete: true,
          comparable: true,
          reasons: [],
        },
      }),
    );
    const effect = computeDecisionEffect({
      metric: 'diferencia_esperada_tiempo',
      before,
      after,
      measuredAt: '2026-12-01T06:05:00.000Z',
    });
    const nextImproves = measureUnit(
      'diferencia_esperada_tiempo',
      unitSnapshot({
        periodMonth: '2026-12',
        expectedTime: {
          averageDiffMinutes: 10,
          totalDiffMinutes: 40,
          totalDiffSeconds: 2400,
          measuredTrips: 4,
          complete: true,
          comparable: true,
          reasons: [],
        },
      }),
    );
    expect(
      evaluateDecisionNextPeriod({
        metric: 'diferencia_esperada_tiempo',
        before,
        effect,
        next: nextImproves,
        evaluatedAt: '2027-01-01T06:05:00.000Z',
      }),
    ).toMatchObject({ result: 'sostiene', delta: -10, deltaUnit: 'min' });

    const nextRelapse = measureUnit(
      'diferencia_esperada_tiempo',
      unitSnapshot({
        periodMonth: '2026-12',
        expectedTime: {
          averageDiffMinutes: 22,
          totalDiffMinutes: 88,
          totalDiffSeconds: 5280,
          measuredTrips: 4,
          complete: true,
          comparable: true,
          reasons: [],
        },
      }),
    );
    expect(
      evaluateDecisionNextPeriod({
        metric: 'diferencia_esperada_tiempo',
        before,
        effect,
        next: nextRelapse,
        evaluatedAt: 'x',
      }),
    ).toMatchObject({ result: 'no_sostiene', delta: 2, deltaUnit: 'min' });

    const nextIncomplete = measureUnit(
      'diferencia_esperada_tiempo',
      unitSnapshot({
        periodMonth: '2026-12',
        sampleStatus: 'insuficiente',
        comparabilityState: 'muestra_insuficiente',
        expectedTime: {
          averageDiffMinutes: 10,
          totalDiffMinutes: 40,
          totalDiffSeconds: 2400,
          measuredTrips: 4,
          complete: true,
          comparable: false,
          reasons: [{ code: 'muestra_insuficiente', detail: null }],
        },
      }),
    );
    expect(
      evaluateDecisionNextPeriod({
        metric: 'diferencia_esperada_tiempo',
        before,
        effect,
        next: nextIncomplete,
        evaluatedAt: 'x',
      }),
    ).toMatchObject({ result: 'no_medible', delta: null, reason: 'muestra_insuficiente' });

    const pending = buildDecisionMeasurement({
      metric: 'diferencia_esperada_tiempo',
      period: '2026-12',
      scope: 'unidad',
      snapshot: { kind: 'missing', period: '2026-12' },
    });
    expect(
      evaluateDecisionNextPeriod({
        metric: 'diferencia_esperada_tiempo',
        before,
        effect,
        next: pending,
        evaluatedAt: 'x',
      }),
    ).toMatchObject({ result: 'pendiente', delta: null, evaluatedAt: null });

    const noEffect = computeDecisionEffect({
      metric: 'diferencia_esperada_tiempo',
      before: measureUnit('diferencia_esperada_tiempo', unitSnapshot({ sampleStatus: 'insuficiente', comparabilityState: 'muestra_insuficiente' })),
      after,
      measuredAt: 'x',
    });
    expect(
      evaluateDecisionNextPeriod({
        metric: 'diferencia_esperada_tiempo',
        before,
        effect: noEffect,
        next: nextImproves,
        evaluatedAt: '2027-01-01T06:05:00.000Z',
      }),
    ).toMatchObject({ result: 'no_medible', reason: 'sin_efecto_medido' });
  });

  it('no declara sostenido un efecto que no fue mejora y usa el motivo del bloque en métricas no-consumo', () => {
    const before = measureUnit('diferencia_esperada_tiempo');
    const afterWorse = measureUnit(
      'diferencia_esperada_tiempo',
      unitSnapshot({
        periodMonth: '2026-11',
        expectedTime: {
          averageDiffMinutes: 22,
          totalDiffMinutes: 88,
          totalDiffSeconds: 5280,
          measuredTrips: 4,
          complete: true,
          comparable: true,
          reasons: [],
        },
      }),
    );
    const effectWorse = computeDecisionEffect({
      metric: 'diferencia_esperada_tiempo',
      before,
      after: afterWorse,
      measuredAt: '2026-12-01T06:05:00.000Z',
    });
    expect(effectWorse).toMatchObject({ state: 'medido', delta: 2, direction: 'empeora' });
    const nextBetter = measureUnit(
      'diferencia_esperada_tiempo',
      unitSnapshot({
        periodMonth: '2026-12',
        expectedTime: {
          averageDiffMinutes: 10,
          totalDiffMinutes: 40,
          totalDiffSeconds: 2400,
          measuredTrips: 4,
          complete: true,
          comparable: true,
          reasons: [],
        },
      }),
    );
    expect(
      evaluateDecisionNextPeriod({
        metric: 'diferencia_esperada_tiempo',
        before,
        effect: effectWorse,
        next: nextBetter,
        evaluatedAt: '2027-01-01T06:05:00.000Z',
      }),
    ).toMatchObject({ result: 'no_sostiene', delta: -10 });

    const deviationNoRefIncomplete = measureUnit(
      'desvio_sostenido',
      unitSnapshot({
        comparabilityState: 'sin_referencia',
        deviation: {
          sustainedExitsTotal: 0,
          distanceOutsideMTotal: 0,
          timeOutsideSecondsTotal: 0,
          timeOutsideMinutesTotal: 0,
          measuredTrips: 4,
          complete: false,
          comparable: false,
          reasons: [{ code: 'desvio_incompleto', detail: null }],
        },
      }),
    );
    expect(deviationNoRefIncomplete).toMatchObject({
      status: 'no_comparable',
      reason: 'desvio_incompleto',
      reasonDetail: 'Desvío incompleto en 2026-10.',
    });
  });

  it('marca no_comparable bloques incompletos de flota sin inventar valores', () => {
    expect(
      measureFleet(
        'desvio_sostenido',
        fleetSnapshot({
          deviation: { ...(fleetSnapshot().deviation as Record<string, unknown>), measuredTrips: 3 },
        }),
      ),
    ).toMatchObject({ status: 'no_comparable', canonicalValue: null, reason: 'desvio_incompleto' });
    expect(
      measureFleet(
        'diferencia_esperada_tiempo',
        fleetSnapshot({
          expectedTime: {
            ...(fleetSnapshot().expectedTime as Record<string, unknown>),
            averageDiffMinutes: null,
          },
        }),
      ),
    ).toMatchObject({ status: 'no_comparable', canonicalValue: null, reason: 'tiempo_incompleto' });
    expect(
      measureFleet(
        'arribo_por_parada',
        fleetSnapshot({ arrival: { averageArrivalDiffMinutes: 6, measuredStops: 18, totalStops: 20 } }),
      ),
    ).toMatchObject({ status: 'no_comparable', canonicalValue: null, reason: 'arribo_incompleto' });
  });

  it('calcula límites de trimestre por periodo de efecto', () => {
    expect(quarterOfMonth('2026-01')).toEqual({ year: 2026, quarter: 1 });
    expect(quarterOfMonth('2026-10')).toEqual({ year: 2026, quarter: 4 });
    expect(quarterBounds(2026, 4)).toEqual({
      startMonth: '2026-10',
      endMonthExclusive: '2027-01',
      period: '2026-Q4',
    });
    expect(quarterBounds(2026, 1)).toMatchObject({
      startMonth: '2026-01',
      endMonthExclusive: '2026-04',
      period: '2026-Q1',
    });
  });
});
