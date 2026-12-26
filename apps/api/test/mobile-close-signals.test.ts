import { describe, expect, it } from 'vitest';
import { ERROR_CODES } from '@geokontrol/core';
import {
  correctedCloseSignalTimes,
  evaluateCloseSignal,
  parseCloseSignalSlots,
  type CloseSignalTelemetryPoint,
  type EvaluateCloseSignalInput,
} from '../src/mobile/close-signals.js';
import {
  buildCrewCorrectionPayload,
  crewCorrectionHasChange,
  crewCorrectionStateError,
  crewCorrectionUnitError,
} from '../src/dispatch/trips.js';

const UUID7 = '01950000-0000-7000-8000-000000000001';
const UUID7_B = '01950000-0000-7000-8000-000000000002';
const UUID4 = '550e8400-e29b-41d4-a716-446655440000';
const TRIP_ID = '01950000-0000-7000-8000-000000000010';
const UNIT_ID = '01950000-0000-7000-8000-000000000020';
const POINT_ID = '01950000-0000-7000-8000-000000000030';
const EXIT_ID = '01950000-0000-7000-8000-000000000040';

const CENTER = { lat: 21.1219, lng: -101.6824 };
const CORRALON = { lat: CENTER.lat, lng: CENTER.lng, radiusM: 100 };

function point(overrides: Partial<CloseSignalTelemetryPoint> = {}): CloseSignalTelemetryPoint {
  return {
    id: POINT_ID,
    source: 'localizador',
    originTime: new Date('2026-12-25T11:59:00.000Z'),
    lat: CENTER.lat,
    lng: CENTER.lng,
    valid: true,
    ...overrides,
  };
}

function evaluationInput(
  overrides: Partial<EvaluateCloseSignalInput> = {},
): EvaluateCloseSignalInput {
  return {
    tripStatus: 'en_curso',
    isPublishedTrip: true,
    capturedAt: new Date('2026-12-25T12:00:00.000Z'),
    serverNow: new Date('2026-12-25T12:05:00.000Z'),
    startedAt: '2026-12-25T10:00:00.000Z',
    exitEvidence: { id: EXIT_ID, originTime: new Date('2026-12-25T10:05:00.000Z') },
    corralon: CORRALON,
    telemetryPoints: [point()],
    plannedDepartureAt: '2026-12-25T10:00:00.000Z',
    plannedReturnAt: '2026-12-25T13:00:00.000Z',
    ...overrides,
  };
}

describe('E03-S5 API unit - close signal evaluation and crew correction helpers', () => {
  it('parses close signal slots, lowercases ids and rejects malformed payloads with 400 fields', () => {
    const parsed = parseCloseSignalSlots([
      { id: UUID7.toUpperCase(), tripId: TRIP_ID.toUpperCase(), capturedAt: '2026-12-25T11:50:00.000Z' },
    ]);
    expect(parsed[0]).toMatchObject({ id: UUID7, tripId: TRIP_ID });
    for (const bad of [
      { id: UUID4, tripId: TRIP_ID, capturedAt: '2026-12-25T11:50:00.000Z' },
      { id: UUID7, tripId: 'no-uuid', capturedAt: '2026-12-25T11:50:00.000Z' },
      { id: UUID7, tripId: TRIP_ID },
      null,
    ]) {
      let caught: unknown;
      try {
        parseCloseSignalSlots([bad]);
      } catch (error) {
        caught = error;
      }
      expect(caught).toMatchObject({ statusCode: 400, code: ERROR_CODES.VALIDATION_ERROR });
      expect(
        Object.keys((caught as { fields: Record<string, string[]> }).fields).some((key) =>
          /^closeSignals\.0/.test(key),
        ),
      ).toBe(true);
    }
  });

  it('corrects capturedAt with the batch clock offset and validates range', () => {
    const corrected = correctedCloseSignalTimes('2026-12-25T05:50:00.000-06:00', 300_000);
    expect(corrected.deviceCapturedAt.toISOString()).toBe('2026-12-25T11:50:00.000Z');
    expect(corrected.capturedAt.toISOString()).toBe('2026-12-25T11:55:00.000Z');
    expect(() => correctedCloseSignalTimes('sin-fecha', 0)).toThrow();
    expect(() => correctedCloseSignalTimes('9999-12-31T23:59:59.000Z', 2_000_000_000)).toThrow();
  });

  it('accepts proof inside the corralon before the gate and selects the closest evidence point', () => {
    const result = evaluateCloseSignal(
      evaluationInput({
        telemetryPoints: [
          point({ id: 'older', originTime: new Date('2026-12-25T11:56:00.000Z') }),
          point({ id: 'closest', originTime: new Date('2026-12-25T12:01:30.000Z') }),
        ],
      }),
    );
    expect(result).toMatchObject({
      outcome: 'aceptada',
      reasonCode: 'corralon_probado_antes_de_compuerta',
      evidencePointId: 'closest',
      exitEvidenceId: EXIT_ID,
    });
    if (result.outcome === 'aceptada') {
      expect(result.gateAt?.toISOString()).toBe('2026-12-25T12:30:00.000Z');
      expect(result.startedAt.toISOString()).toBe('2026-12-25T10:00:00.000Z');
      expect(result.exitEvidenceAt.toISOString()).toBe('2026-12-25T10:05:00.000Z');
    }
  });

  it('requires started_at, exit evidence and proof anchored to the trip strictly before the gate', () => {
    // REQ-01: sin started_at no hay anclaje de salida ni prueba.
    expect(
      evaluateCloseSignal(evaluationInput({ startedAt: null, exitEvidence: null })),
    ).toMatchObject({ outcome: 'no_procede', reasonCode: 'sin_prueba_corralon' });

    // REQ-02: sin salida del corralón no hay regreso que juzgar.
    expect(evaluateCloseSignal(evaluationInput({ exitEvidence: null }))).toMatchObject({
      outcome: 'no_procede',
      reasonCode: 'sin_prueba_corralon',
    });

    // Evidencia o arranque posteriores a la captura no son prueba válida.
    expect(
      evaluateCloseSignal(
        evaluationInput({
          exitEvidence: { id: EXIT_ID, originTime: new Date('2026-12-25T12:00:00.001Z') },
        }),
      ),
    ).toMatchObject({ outcome: 'no_procede', reasonCode: 'sin_prueba_corralon' });
    expect(
      evaluateCloseSignal(
        evaluationInput({
          startedAt: new Date('2026-12-25T12:00:00.001Z'),
          exitEvidence: { id: EXIT_ID, originTime: new Date('2026-12-25T11:59:00.000Z') },
        }),
      ),
    ).toMatchObject({ outcome: 'no_procede', reasonCode: 'sin_prueba_corralon' });

    // REQ-03: prueba dentro de la ventana de captura pero anterior a started_at - 1 s.
    expect(
      evaluateCloseSignal(
        evaluationInput({
          startedAt: new Date('2026-12-25T11:55:30.000Z'),
          exitEvidence: { id: EXIT_ID, originTime: new Date('2026-12-25T11:55:00.000Z') },
          telemetryPoints: [point({ originTime: new Date('2026-12-25T11:55:00.000Z') })],
        }),
      ),
    ).toMatchObject({ outcome: 'no_procede', reasonCode: 'sin_prueba_corralon' });

    // Borde inferior inclusivo: started_at - 1 s sí es prueba anclada.
    expect(
      evaluateCloseSignal(
        evaluationInput({
          startedAt: new Date('2026-12-25T11:55:30.000Z'),
          exitEvidence: { id: EXIT_ID, originTime: new Date('2026-12-25T11:55:00.000Z') },
          telemetryPoints: [point({ originTime: new Date('2026-12-25T11:55:29.000Z') })],
        }),
      ),
    ).toMatchObject({ outcome: 'aceptada' });

    // REQ-03: fuera de la ventana [+2 min] de captura.
    expect(
      evaluateCloseSignal(
        evaluationInput({
          telemetryPoints: [point({ originTime: new Date('2026-12-25T12:02:00.001Z') })],
        }),
      ),
    ).toMatchObject({ outcome: 'no_procede', reasonCode: 'sin_prueba_corralon' });

    // REQ-03: prueba justo en la compuerta no cuenta (estrictamente antes).
    const gateInput = {
      plannedReturnAt: '2026-12-25T12:26:00.000Z', // compuerta 11:56
    };
    expect(
      evaluateCloseSignal(
        evaluationInput({
          ...gateInput,
          capturedAt: new Date('2026-12-25T11:55:00.000Z'),
          telemetryPoints: [point({ originTime: new Date('2026-12-25T11:56:00.000Z') })],
        }),
      ),
    ).toMatchObject({ outcome: 'no_procede', reasonCode: 'sin_prueba_corralon' });

    // REQ-03: captura en o después de la compuerta con prueba previa válida.
    expect(
      evaluateCloseSignal(
        evaluationInput({
          ...gateInput,
          capturedAt: new Date('2026-12-25T11:56:00.000Z'),
          telemetryPoints: [point({ originTime: new Date('2026-12-25T11:55:30.000Z') })],
        }),
      ),
    ).toMatchObject({ outcome: 'no_procede', reasonCode: 'en_o_despues_de_compuerta' });
  });

  it('uses classifyPreferred over preference neighbors and then filters the proof window', () => {
    const capturedAt = new Date('2026-12-25T12:00:00.000Z');
    // El teléfono cae justo en el borde inicial de la ventana (11:55:00). Un
    // localizador con fix a ±90 s (11:53:50) lo cubre y lo vuelve no preferido;
    // el localizador queda fuera de la ventana de prueba -> sin prueba.
    const result = evaluateCloseSignal(
      evaluationInput({
        capturedAt,
        telemetryPoints: [
          point({
            id: 'phone',
            source: 'telefono',
            originTime: new Date('2026-12-25T11:55:00.000Z'),
          }),
          point({
            id: 'localizer-neighbor',
            source: 'localizador',
            originTime: new Date('2026-12-25T11:53:50.000Z'),
          }),
        ],
      }),
    );
    expect(result).toMatchObject({ outcome: 'no_procede', reasonCode: 'sin_prueba_corralon' });

    const noNeighbor = evaluateCloseSignal(
      evaluationInput({
        capturedAt,
        telemetryPoints: [
          point({
            id: 'phone-only',
            source: 'telefono',
            originTime: new Date('2026-12-25T11:55:00.000Z'),
          }),
        ],
      }),
    );
    expect(noNeighbor).toMatchObject({
      outcome: 'aceptada',
      evidencePointId: 'phone-only',
    });
  });

  it('maps every no_procede reason, gate boundary and future tolerance', () => {
    expect(evaluateCloseSignal(evaluationInput({ tripStatus: 'cerrado' }))).toMatchObject({
      outcome: 'no_procede',
      reasonCode: 'trip_no_en_curso',
    });
    expect(evaluateCloseSignal(evaluationInput({ tripStatus: 'cancelado' }))).toMatchObject({
      outcome: 'no_procede',
      reasonCode: 'trip_no_en_curso',
    });
    expect(evaluateCloseSignal(evaluationInput({ tripStatus: 'asignado' }))).toMatchObject({
      outcome: 'no_procede',
      reasonCode: 'trip_no_en_curso',
    });
    expect(evaluateCloseSignal(evaluationInput({ isPublishedTrip: false }))).toMatchObject({
      outcome: 'no_procede',
      reasonCode: 'trip_no_publicado',
    });
    expect(evaluateCloseSignal(evaluationInput({ corralon: null }))).toMatchObject({
      outcome: 'no_procede',
      reasonCode: 'sin_prueba_corralon',
    });
    expect(
      evaluateCloseSignal(evaluationInput({ telemetryPoints: [] })),
    ).toMatchObject({ outcome: 'no_procede', reasonCode: 'sin_prueba_corralon' });
    expect(
      evaluateCloseSignal(
        evaluationInput({ telemetryPoints: [point({ lat: CENTER.lat + 0.01 })] }),
      ),
    ).toMatchObject({ outcome: 'no_procede', reasonCode: 'sin_prueba_corralon' });
    expect(
      evaluateCloseSignal(evaluationInput({ telemetryPoints: [point({ valid: false })] })),
    ).toMatchObject({ outcome: 'no_procede', reasonCode: 'sin_prueba_corralon' });
    expect(
      evaluateCloseSignal(
        evaluationInput({
          capturedAt: new Date('2026-12-25T12:30:00.000Z'),
          serverNow: new Date('2026-12-25T12:35:00.000Z'),
          telemetryPoints: [point({ originTime: new Date('2026-12-25T12:29:00.000Z') })],
        }),
      ),
    ).toMatchObject({ outcome: 'no_procede', reasonCode: 'en_o_despues_de_compuerta' });
    expect(
      evaluateCloseSignal(evaluationInput({ plannedReturnAt: null })),
    ).toMatchObject({ outcome: 'aceptada' });
    expect(
      evaluateCloseSignal(
        evaluationInput({
          capturedAt: new Date('2026-12-25T12:10:00.001Z'),
          serverNow: new Date('2026-12-25T12:05:00.000Z'),
        }),
      ),
    ).toMatchObject({
      outcome: 'error',
      code: 'CLOSE_SIGNAL_TIME_IN_FUTURE',
    });
    expect(
      evaluateCloseSignal(
        evaluationInput({
          capturedAt: new Date('2026-12-25T12:10:00.000Z'),
          serverNow: new Date('2026-12-25T12:05:00.000Z'),
          telemetryPoints: [point({ originTime: new Date('2026-12-25T12:09:00.000Z') })],
        }),
      ),
    ).toMatchObject({ outcome: 'aceptada' });
  });

  it('checks crew correction state and unit immutability, and builds the audit payload', () => {
    expect(crewCorrectionStateError('asignado', false)).toBeNull();
    expect(crewCorrectionStateError('en_curso', false)).toBeNull();
    expect(crewCorrectionStateError('cerrado', false)).toBeNull();
    expect(crewCorrectionStateError('cerrado', true)).toMatchObject({
      statusCode: 409,
      code: 'TRIP_VERDICT_FROZEN',
    });
    expect(crewCorrectionStateError('cancelado', false)).toMatchObject({
      statusCode: 409,
      code: 'TRIP_NOT_EDITABLE_IN_STATUS',
    });
    expect(crewCorrectionUnitError(UNIT_ID, UNIT_ID.toUpperCase())).toBeNull();
    expect(crewCorrectionUnitError(UNIT_ID, undefined)).toBeNull();
    expect(crewCorrectionUnitError(UNIT_ID, UUID7)).toMatchObject({
      statusCode: 409,
      code: 'TRIP_UNIT_IMMUTABLE',
    });
    expect(crewCorrectionUnitError(UNIT_ID, UUID7)).toBeInstanceOf(Error);

    const payload = buildCrewCorrectionPayload({
      tripNumber: 42,
      unitCode: 'U-01',
      previousOperator: { id: UUID7, fullName: 'Luis Ramírez' },
      previousAssistants: [{ id: UUID7_B, fullName: 'Juan Pérez' }],
      nextOperator: { id: UUID7_B, fullName: 'Carlos Díaz' },
      nextAssistants: [],
      reason: 'Error de captura',
    });
    expect(payload).toEqual({
      tripNumber: 42,
      unitCode: 'U-01',
      previous: {
        operatorId: UUID7,
        operatorFullName: 'Luis Ramírez',
        assistantIds: [UUID7_B],
        assistantNames: ['Juan Pérez'],
      },
      next: {
        operatorId: UUID7_B,
        operatorFullName: 'Carlos Díaz',
        assistantIds: [],
        assistantNames: [],
      },
      reason: 'Error de captura',
    });
  });

  it('normalizes crew ids as lowercase operator and assistant set for real-change detection', () => {
    const current = { operatorId: UUID7, assistantIds: [UUID7_B] };
    expect(
      crewCorrectionHasChange(current, {
        operatorId: UUID7.toUpperCase(),
        assistantIds: [UUID7_B.toUpperCase()],
      }),
    ).toBe(false);
    expect(
      crewCorrectionHasChange(
        { operatorId: UUID7, assistantIds: [UUID7_B, UUID7] },
        { operatorId: UUID7, assistantIds: [UUID7.toUpperCase(), UUID7_B] },
      ),
    ).toBe(false);
    expect(
      crewCorrectionHasChange(current, {
        operatorId: UUID7_B,
        assistantIds: [UUID7_B],
      }),
    ).toBe(true);
    expect(
      crewCorrectionHasChange(current, {
        operatorId: UUID7,
        assistantIds: [],
      }),
    ).toBe(true);
    expect(
      crewCorrectionHasChange(current, {
        operatorId: UUID7,
        assistantIds: [UUID7_B, UUID7],
      }),
    ).toBe(true);
  });
});
