import { describe, expect, it } from 'vitest';
import {
  AppError,
  CreateDecisionRequestSchema,
  DecisionDetailSchema,
  DecisionSummarySchema,
  ERROR_CODES,
  PublishDecisionRequestSchema,
  QuarterlyQuerySchema,
  UpdateDecisionRequestSchema,
} from '@geokontrol/core';
import type { DbClient } from '../src/db.js';
import {
  assertDecisionCitationValid,
  assertDecisionWriteRole,
  auditSummary,
  decisionBeforePendingError,
  decisionCitationInvalidError,
  decisionImmutableError,
  decisionNotFoundError,
  decisionWriteForbiddenError,
  mapAuditEvent,
  mapDecisionSummary,
  validateDecisionFields,
  type DecisionAuditRow,
  type DecisionRow,
} from '../src/analysis/monthly/decision-shared.js';

const DECISION_ID = '01950000-0000-7000-8000-000000010001';
const UNIT_ID = '01950000-0000-7000-8000-000000000101';
const USER_ID = '01950000-0000-7000-8000-000000000001';
const REPORT_ID = '01950000-0000-7000-8000-000000009001';

function row(overrides: Partial<DecisionRow> = {}): DecisionRow {
  const before = {
    period: '2026-10',
    status: 'comparable',
    metric: 'consumo',
    canonicalValue: '8.0000',
    canonicalUnit: 'L/100km',
    displayValue: '12.5000',
    displayUnit: 'km/L',
    reason: null,
    reasonDetail: null,
    context: null,
    reportId: REPORT_ID,
    recordedAt: '2026-11-01T06:05:00.000Z',
  };
  const after = {
    period: '2026-11',
    status: 'comparable',
    metric: 'consumo',
    canonicalValue: '7.8500',
    canonicalUnit: 'L/100km',
    displayValue: '12.7389',
    displayUnit: 'km/L',
    reason: null,
    reasonDetail: null,
    context: null,
    reportId: REPORT_ID,
    recordedAt: '2026-12-01T06:05:00.000Z',
  };
  const effect = {
    state: 'medido',
    delta: '-0.1500',
    deltaUnit: 'L/100km',
    deltaPct: '-1.88',
    direction: 'mejora',
    reason: null,
    reasonDetail: null,
    measuredAt: '2026-12-01T06:05:00.000Z',
  };
  const next = {
    ...after,
    period: '2026-12',
    canonicalValue: '7.9500',
    displayValue: '12.5786',
    evaluation: {
      result: 'sostiene',
      delta: '-0.0500',
      deltaUnit: 'L/100km',
      reason: null,
      reasonDetail: null,
    },
  };
  return {
    id: DECISION_ID,
    title: 'Ajustar presión de llantas en U-01',
    metric: 'consumo',
    scope: 'unidad',
    unit_id: UNIT_ID,
    effect_period: '2026-11',
    before_period: '2026-10',
    before_state: 'comparable',
    before_value: before,
    after_period: '2026-11',
    after_state: 'comparable',
    after_value: after,
    after_filled_at: '2026-12-01T06:05:00.000Z',
    next_period: '2026-12',
    next_state: 'comparable',
    next_value: next,
    next_result: 'sostiene',
    next_evaluated_at: '2027-01-01T06:05:00.000Z',
    status: 'medido',
    effect_state: 'medido',
    effect_value: effect,
    effect_measured_at: '2026-12-01T06:05:00.000Z',
    cites_decision_id: null,
    created_by: USER_ID,
    created_at: '2026-10-27T16:40:00.000Z',
    updated_by: USER_ID,
    updated_at: '2026-12-01T06:05:00.000Z',
    published_by: USER_ID,
    published_at: '2026-10-27T16:42:00.000Z',
    created_by_name: 'Dueño General',
    updated_by_name: 'Dueño General',
    published_by_name: 'Dueño General',
    unit_code: 'U-01',
    unit_plate: 'JHM-2481-A',
    unit_is_active: true,
    ...overrides,
  };
}

describe('E06-S4 API unitarias: validaciones, roles, mapeo y auditoría', () => {
  it('valida campos obligatorios de decisión con error de validación y fields', () => {
    expect(() =>
      validateDecisionFields({
        title: '   ',
        metric: 'inventada',
        scope: 'otra',
        unitId: null,
        effectPeriod: '2026-13',
      }),
    ).toThrowError(AppError);
    try {
      validateDecisionFields({
        title: '',
        metric: 'inventada',
        scope: 'unidad',
        unitId: null,
        effectPeriod: '2026-13',
      });
    } catch (error) {
      const appError = error as AppError;
      expect(appError.statusCode).toBe(400);
      expect(appError.code).toBe(ERROR_CODES.VALIDATION_ERROR);
      expect(appError.fields).toMatchObject({
        title: expect.any(Array),
        metric: expect.any(Array),
        unitId: expect.any(Array),
        effectPeriod: expect.any(Array),
      });
    }

    try {
      validateDecisionFields({
        title: 'Decisión válida',
        metric: 'consumo',
        scope: 'flota',
        unitId: UNIT_ID,
        effectPeriod: '2026-11',
      });
      throw new Error('expected throw');
    } catch (error) {
      const appError = error as AppError;
      expect(appError.fields?.unitId?.[0]).toMatch(/flota/i);
    }

    expect(() =>
      validateDecisionFields({
        title: 'Decisión válida',
        metric: 'consumo',
        scope: 'unidad',
        unitId: UNIT_ID,
        effectPeriod: '2026-11',
      }),
    ).not.toThrow();
  });

  it('aplica los esquemas estrictos de creación, edición, publicación y trimestral', () => {
    expect(
      CreateDecisionRequestSchema.safeParse({
        title: '  Decisión  ',
        metric: 'consumo',
        scope: 'flota',
        unitId: null,
        effectPeriod: '2026-11',
        extra: true,
      }).success,
    ).toBe(false);

    const parsed = CreateDecisionRequestSchema.safeParse({
      title: '  Decisión  ',
      metric: 'consumo',
      scope: 'flota',
      unitId: null,
      effectPeriod: '2026-11',
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.title).toBe('Decisión');

    expect(
      CreateDecisionRequestSchema.safeParse({
        title: 'Decisión',
        metric: 'metrica_fuera',
        scope: 'flota',
        unitId: null,
        effectPeriod: '2026-11',
      }).success,
    ).toBe(false);

    expect(
      CreateDecisionRequestSchema.safeParse({
        title: 'Decisión',
        metric: 'consumo',
        scope: 'flota',
        unitId: null,
        effectPeriod: '9999-12',
      }).success,
    ).toBe(false);
    expect(
      CreateDecisionRequestSchema.safeParse({
        title: 'Decisión',
        metric: 'consumo',
        scope: 'flota',
        unitId: null,
        effectPeriod: '0000-01',
      }).success,
    ).toBe(false);

    expect(UpdateDecisionRequestSchema.safeParse({}).success).toBe(true);
    expect(
      UpdateDecisionRequestSchema.safeParse({ citesDecisionId: DECISION_ID }).success,
    ).toBe(false);
    expect(UpdateDecisionRequestSchema.safeParse({ title: 'Nuevo título' }).success).toBe(true);
    expect(PublishDecisionRequestSchema.parse(undefined)).toEqual({});
    expect(PublishDecisionRequestSchema.safeParse({ extra: 1 }).success).toBe(false);
    expect(QuarterlyQuerySchema.safeParse({ year: '2026', quarter: '4' }).success).toBe(true);
    expect(QuarterlyQuerySchema.safeParse({ year: '1999', quarter: '5' }).success).toBe(false);
  });

  it('rechaza escritura de supervisor con DECISION_WRITE_FORBIDDEN y permite dueño', () => {
    expect(() => assertDecisionWriteRole('dueno')).not.toThrow();
    try {
      assertDecisionWriteRole('supervisor');
      throw new Error('expected throw');
    } catch (error) {
      const appError = error as AppError;
      expect(appError.statusCode).toBe(403);
      expect(appError.code).toBe(ERROR_CODES.DECISION_WRITE_FORBIDDEN);
    }
    expect(decisionImmutableError().statusCode).toBe(409);
    expect(decisionImmutableError().code).toBe(ERROR_CODES.DECISION_IMMUTABLE);
    expect(decisionBeforePendingError().code).toBe(ERROR_CODES.DECISION_BEFORE_PENDING);
    expect(decisionCitationInvalidError().code).toBe(ERROR_CODES.DECISION_CITATION_INVALID);
    expect(decisionNotFoundError().statusCode).toBe(404);
    expect(decisionWriteForbiddenError().code).toBe(ERROR_CODES.DECISION_WRITE_FORBIDDEN);
  });

  it('mapea resumen y detalle válidos con antes conservado, después, efecto, siguiente y cita', () => {
    const summary = mapDecisionSummary(row(), [
      { id: '01950000-0000-7000-8000-000000010002', title: 'Corrección' },
    ]);
    expect(DecisionSummarySchema.parse(summary)).toMatchObject({
      id: DECISION_ID,
      title: 'Ajustar presión de llantas en U-01',
      metric: { key: 'consumo', label: 'Consumo de combustible' },
      scope: 'unidad',
      unit: { id: UNIT_ID, code: 'U-01', plate: 'JHM-2481-A', isActive: true },
      effectPeriod: '2026-11',
      state: 'medido',
      before: { conserved: true, status: 'comparable', canonicalValue: '8.0000' },
      after: { status: 'comparable', canonicalValue: '7.8500', filledAt: '2026-12-01T06:05:00.000Z' },
      effect: { state: 'medido', delta: '-0.1500', deltaPct: '-1.88', direction: 'mejora' },
      nextPeriod: {
        period: '2026-12',
        result: 'sostiene',
        delta: '-0.0500',
        deltaUnit: 'L/100km',
      },
      citedBy: [{ id: '01950000-0000-7000-8000-000000010002', title: 'Corrección' }],
      publishedBy: { id: USER_ID, name: 'Dueño General' },
    });
    expect(
      DecisionDetailSchema.safeParse({
        ...summary,
        citedDecision: null,
        audit: [],
      }).success,
    ).toBe(true);

    const draft = mapDecisionSummary(
      row({
        status: 'borrador',
        published_by: null,
        published_at: null,
        after_state: 'pendiente_cierre',
        after_value: null,
        after_filled_at: null,
        effect_state: 'pendiente',
        effect_value: null,
        effect_measured_at: null,
        next_state: 'pendiente_cierre',
        next_value: null,
        next_result: 'pendiente',
        next_evaluated_at: null,
      }),
    );
    expect(draft).toMatchObject({
      state: 'borrador',
      publishedBy: null,
      publishedAt: null,
      after: { status: 'pendiente_cierre', canonicalValue: null, filledAt: null },
      effect: { state: 'pendiente', delta: null },
      nextPeriod: { status: 'pendiente_cierre', result: 'pendiente', value: { status: 'pendiente_cierre' } },
    });
  });

  it('valida la cita solo a una decisión publicada existente y distinta', async () => {
    const dbWith = (rows: Array<{ id: string; status: string }>): DbClient =>
      ({
        query: async () => ({ rows }),
      }) as unknown as DbClient;

    await expect(
      assertDecisionCitationValid(dbWith([{ id: DECISION_ID, status: 'medido' }]), DECISION_ID),
    ).resolves.toBeUndefined();

    for (const db of [
      dbWith([]),
      dbWith([{ id: DECISION_ID, status: 'borrador' }]),
    ]) {
      await expect(assertDecisionCitationValid(db, DECISION_ID)).rejects.toMatchObject({
        statusCode: 409,
        code: ERROR_CODES.DECISION_CITATION_INVALID,
      });
    }
    await expect(
      assertDecisionCitationValid(
        dbWith([{ id: DECISION_ID, status: 'medido' }]),
        DECISION_ID,
        DECISION_ID,
      ),
    ).rejects.toMatchObject({ code: ERROR_CODES.DECISION_CITATION_INVALID });
  });

  it('resume eventos de auditoría append-only con detalle legible', () => {
    const base: DecisionAuditRow = {
      id: '01950000-0000-7000-8000-000000011001',
      decision_id: DECISION_ID,
      action: 'creada',
      actor_id: USER_ID,
      actor_name: 'Dueño General',
      occurred_at: '2026-10-27T16:40:00.000Z',
      scope_snapshot: { effectPeriod: '2026-11' },
      detail: { title: 'Decisión' },
    };
    expect(mapAuditEvent(base)).toMatchObject({
      action: 'creada',
      actorName: 'Dueño General',
      summary: 'Creada como borrador',
      occurredAt: '2026-10-27T16:40:00.000Z',
    });
    expect(auditSummary('estado_cambiado', { to: 'medido' })).toBe('Estado cambiado a medido');
    expect(auditSummary('despues_calculado', {})).toBe('Valor después completado');
    expect(auditSummary('antes_capturado', { period: '2026-09' })).toBe(
      'Valor antes conservado del periodo sep 2026',
    );
    expect(auditSummary('despues_calculado', { period: '2026-10' })).toBe(
      'Valor después completado al cerrar oct 2026',
    );
    expect(auditSummary('periodo_siguiente_evaluado', {})).toBe(
      'Resultado del periodo siguiente registrado',
    );
  });
});
