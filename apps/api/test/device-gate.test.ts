import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { DeviceFixtureV1 } from '@geokontrol/core';
import {
  evaluateContinuitySignal,
  evaluateDefectsSignal,
  evaluateReportingSignal,
  gateOpenFromSignals,
  gatePhaseLabel,
} from '../src/dispositivos/gate.js';
import { serializeDeviceFixture } from '../src/dispositivos/fixture.js';

const ID = '01950000-0000-7000-8000-000000000001';
const UNIT = '01950000-0000-7000-8000-000000000101';

function sampleFixture(): DeviceFixtureV1 {
  return {
    schema: 'geokontrol.trace-fixture',
    schemaVersion: 1,
    exportedAt: '2026-12-18T16:00:00.000Z',
    trip: {
      id: ID,
      tripNumber: 42,
      operationalDate: '2026-12-17',
      status: 'cerrado',
      unit: { id: UNIT, code: 'U-01', plate: 'JHM-2481-A' },
      plannedDepartureAt: '2026-12-17T14:00:00.000Z',
      plannedReturnAt: '2026-12-17T23:00:00.000Z',
      startedAt: '2026-12-17T14:05:00.000Z',
      closedAt: '2026-12-17T23:10:00.000Z',
      closeSource: 'manual',
      verdict: {
        verdict: 'completo',
        coverageRatio: 1,
        threshold: 0.8,
        ruleVersion: 1,
        evaluatedAt: '2026-12-17T23:15:00.000Z',
        frozenAt: null,
      },
      stops: [
        {
          id: ID,
          sequence: 1,
          stopType: 'entrega',
          label: 'Parada 1',
          lat: 21.1219,
          lng: -101.6824,
          etaAt: '2026-12-17T15:00:00.000Z',
          orders: [{ orderId: UNIT, erpFolio: 'ERP-1', status: 'asignado' }],
        },
      ],
    },
    plannedRoute: {
      id: ID,
      version: 1,
      isCurrent: true,
      orderMode: 'propuesto',
      osrmService: 'trip',
      geometry: [
        { lat: 21.1219, lng: -101.6824 },
        { lat: 21.13, lng: -101.69 },
      ],
      legs: [{ fromSequence: null, toSequence: 1, durationSeconds: 600, distanceMeters: 5000 }],
      totalDurationSeconds: 3600,
      totalDistanceMeters: 40000,
      serviceSeconds: 600,
      computedAt: '2026-12-17T13:30:00.000Z',
    },
    points: [
      {
        originTime: '2026-12-17T14:10:00.000Z',
        lat: 21.1219,
        lng: -101.6824,
        speedKmh: 12.5,
        headingDeg: 90,
        ignition: true,
        valid: true,
        source: 'localizador',
      },
    ],
    geofenceEvents: [
      {
        geofenceKind: 'parada',
        geofenceKey: `parada:${ID}`,
        event: 'entrada',
        originTime: '2026-12-17T15:00:00.000Z',
      },
    ],
  };
}

describe('E07-S4 puerta Fase 1 — reglas puras del semáforo', () => {
  it('evalúa la señal de unidades reportando por fase y umbral', () => {
    expect(gatePhaseLabel('fase_1')).toBe('Fase 1');
    expect(gatePhaseLabel('fase_2_plus')).toBe('Fase 2+');

    const green = evaluateReportingSignal({
      phase: 'fase_1',
      reportingUnits: 10,
      cohortUnits: 10,
    });
    expect(green).toMatchObject({
      status: 'verde',
      reportingUnits: 10,
      cohortUnits: 10,
      targetUnits: 10,
      denominator: 10,
      ratio: 1,
      source: 'unit_reporting',
    });
    expect(green.thresholdLabel).toContain('10 de 10');

    const red = evaluateReportingSignal({
      phase: 'fase_1',
      reportingUnits: 9,
      cohortUnits: 10,
    });
    expect(red.status).toBe('rojo');
    expect(red.ratio).toBe(0.9);

    const pendingPhase = evaluateReportingSignal({
      phase: 'fase_2_plus',
      reportingUnits: 9,
      cohortUnits: 12,
    });
    expect(pendingPhase).toMatchObject({
      status: 'rojo',
      reportingUnits: 9,
      cohortUnits: 12,
      denominator: 0,
      ratio: null,
      detail: 'Definición de tanda Fase 2+ pendiente',
      source: 'unit_reporting',
    });
  });

  it('evalúa continuidad excluyendo excluidos y verde solo con todos completos', () => {
    const green = evaluateContinuitySignal({
      totalTrips: 3,
      excludedTrips: 1,
      completeTrips: 2,
      incompleteTrips: 0,
      missingVerdictTrips: 0,
    });
    expect(green).toMatchObject({
      status: 'verde',
      totalTrips: 3,
      excludedTrips: 1,
      nonExcludedTrips: 2,
      completeTrips: 2,
      ratio: 1,
      source: 'trip_verdicts',
    });

    const withIncomplete = evaluateContinuitySignal({
      totalTrips: 3,
      excludedTrips: 1,
      completeTrips: 1,
      incompleteTrips: 1,
      missingVerdictTrips: 0,
    });
    expect(withIncomplete.status).toBe('rojo');
    expect(withIncomplete.ratio).toBe(0.5);

    const empty = evaluateContinuitySignal({
      totalTrips: 1,
      excludedTrips: 1,
      completeTrips: 0,
      incompleteTrips: 0,
      missingVerdictTrips: 0,
    });
    expect(empty.status).toBe('rojo');
    expect(empty.nonExcludedTrips).toBe(0);
    expect(empty.ratio).toBeNull();
  });

  it('evalúa defectos con umbral 0.10 y revisadas mayores que cero', () => {
    const green = evaluateDefectsSignal({ correctedUnits: 1, reviewedUnits: 10 });
    expect(green).toMatchObject({
      status: 'verde',
      ratio: 0.1,
      thresholdRatio: 0.1,
      thresholdLabel: '<= 1 de 10',
      source: 'device_reviews',
    });
    expect(evaluateDefectsSignal({ correctedUnits: 2, reviewedUnits: 10 }).status).toBe('rojo');
    expect(evaluateDefectsSignal({ correctedUnits: 0, reviewedUnits: 0 })).toMatchObject({
      status: 'rojo',
      ratio: null,
    });
  });

  it('abre la puerta solo cuando las tres señales están verdes', () => {
    const greenSignals = {
      reportingUnits: evaluateReportingSignal({
        phase: 'fase_1',
        reportingUnits: 10,
        cohortUnits: 10,
      }),
      continuity: evaluateContinuitySignal({
        totalTrips: 1,
        excludedTrips: 0,
        completeTrips: 1,
        incompleteTrips: 0,
        missingVerdictTrips: 0,
      }),
      installationDefects: evaluateDefectsSignal({ correctedUnits: 0, reviewedUnits: 10 }),
    };
    expect(gateOpenFromSignals(greenSignals)).toBe(true);
    expect(
      gateOpenFromSignals({
        ...greenSignals,
        installationDefects: evaluateDefectsSignal({ correctedUnits: 2, reviewedUnits: 10 }),
      }),
    ).toBe(false);
    expect(
      gateOpenFromSignals({
        ...greenSignals,
        continuity: evaluateContinuitySignal({
          totalTrips: 1,
          excludedTrips: 0,
          completeTrips: 0,
          incompleteTrips: 1,
          missingVerdictTrips: 0,
        }),
      }),
    ).toBe(false);
  });
});

describe('E07-S4 fixture v1 — serialización determinista', () => {
  it('produce siempre los mismos bytes con orden fijo y huella coincidente', () => {
    const fixture = sampleFixture();
    const first = serializeDeviceFixture(fixture);
    const second = serializeDeviceFixture(
      sampleFixture(),
    );
    expect(first).toBe(second);
    expect(Object.keys(JSON.parse(first) as object)).toEqual([
      'schema',
      'schemaVersion',
      'exportedAt',
      'trip',
      'plannedRoute',
      'points',
      'geofenceEvents',
    ]);
    const hash = crypto.createHash('sha256').update(Buffer.from(first, 'utf8')).digest('hex');
    expect(hash).toHaveLength(64);
    expect(Buffer.byteLength(first, 'utf8')).toBeGreaterThan(0);

    const serializedText = first;
    for (const forbidden of [
      '"raw"',
      '"position"',
      '"device_id"',
      '"received_at"',
      '"point_id"',
      '"content_hash"',
    ]) {
      expect(serializedText).not.toContain(forbidden);
    }

    // El mismo fixture con las claves de legs en otro orden produce los mismos bytes.
    const reordered = sampleFixture();
    reordered.plannedRoute.legs = [
      {
        distanceMeters: 5000,
        durationSeconds: 600,
        toSequence: 1,
        fromSequence: null,
      },
    ];
    expect(serializeDeviceFixture(reordered)).toBe(first);
    expect(serializeDeviceFixture(JSON.parse(first) as DeviceFixtureV1)).toBe(first);
  });
});
