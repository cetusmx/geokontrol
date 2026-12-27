import { describe, expect, it } from 'vitest';
import {
  ANALYSIS_SUMMARIES_LIMIT_DEFAULT,
  ANALYSIS_SUMMARIES_LIMIT_MAX,
  AnalysisDeliveryEventSchema,
  AnalysisOrderRefSchema,
  AnalysisSummariesQuerySchema,
  AnalysisSummaryPayloadSchema,
  addCalendarDays,
  computeAnalysisRetention,
  evidenceReferenceForEvent,
  roundSignedMinutes,
  toAnalysisDeliveryEvent,
} from '../src/index.js';

describe('@geokontrol/core — análisis', () => {
  it('redondea minutos firmados medio lejos de cero', () => {
    expect(roundSignedMinutes(30)).toBe(1);
    expect(roundSignedMinutes(-30)).toBe(-1);
    expect(roundSignedMinutes(29)).toBe(0);
    expect(roundSignedMinutes(-29)).toBe(0);
    expect(roundSignedMinutes(90)).toBe(2);
    expect(roundSignedMinutes(null)).toBeNull();
  });

  it('calcula la retención efectiva desde el primer día del mes menos los meses configurados', () => {
    const now = new Date('2026-12-17T12:00:00.000Z');
    expect(computeAnalysisRetention(now, 'America/Mexico_City', {})).toEqual({
      months: 36,
      startDate: '2023-12-01',
      timezone: 'America/Mexico_City',
    });
    expect(
      computeAnalysisRetention(now, 'America/Mexico_City', {
        TELEMETRY_RETENTION_MONTHS: '48',
      }),
    ).toEqual({
      months: 48,
      startDate: '2022-12-01',
      timezone: 'America/Mexico_City',
    });
    expect(
      computeAnalysisRetention(now, 'America/Mexico_City', {
        TELEMETRY_RETENTION_MONTHS: '12',
      }).months,
    ).toBe(36);
  });

  it('suma días calendario sin arrastrar zona horaria', () => {
    expect(addCalendarDays('2026-12-17', -6)).toBe('2026-12-11');
    expect(addCalendarDays('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('valida la consulta de resúmenes por rango, filtros y paginación', () => {
    expect(ANALYSIS_SUMMARIES_LIMIT_DEFAULT).toBe(50);
    expect(ANALYSIS_SUMMARIES_LIMIT_MAX).toBe(200);
    expect(
      AnalysisSummariesQuerySchema.parse({
        from: '2026-12-10',
        to: '2026-12-17',
        verdict: 'excluido',
        summaryStatus: 'listo',
        limit: '25',
      }),
    ).toEqual({
      from: '2026-12-10',
      to: '2026-12-17',
      verdict: 'excluido',
      summaryStatus: 'listo',
      limit: 25,
    });
    expect(AnalysisSummariesQuerySchema.parse({}).limit).toBe(50);
    expect(() =>
      AnalysisSummariesQuerySchema.parse({ from: '2026-13-01', to: '2026-12-17' }),
    ).toThrow();
    expect(() => AnalysisSummariesQuerySchema.parse({ verdict: 'otro' })).toThrow();
    expect(() => AnalysisSummariesQuerySchema.parse({ summaryStatus: 'otro' })).toThrow();
    expect(() => AnalysisSummariesQuerySchema.parse({ limit: '201' })).toThrow();
  });
});

describe('@geokontrol/core — evidencia E03 en análisis', () => {
  const orderId = '01960000-0000-7000-8000-000000000101';
  const tripId = '01960000-0000-7000-8000-000000000102';
  const unitId = '01960000-0000-7000-8000-000000000103';
  const stopId = '01960000-0000-7000-8000-000000000104';
  const signatureId = '01960000-0000-7000-8000-000000000105';
  const photoId = '01960000-0000-7000-8000-000000000106';
  const occurredAt = '2026-12-26T16:00:00.000Z';

  it('conserva AnalysisDeliveryEvent exacto y expone evidenceReference hermano', () => {
    const order = AnalysisOrderRefSchema.parse({
      orderId,
      erpFolio: 'F-1',
      status: 'asignado',
      deliveryEvent: {
        occurredAt,
        channel: 'campo',
        evidence: 'firma',
      },
      evidenceReference: `firma:${signatureId}`,
    });
    expect(order.deliveryEvent).toEqual({
      occurredAt,
      channel: 'campo',
      evidence: 'firma',
    });
    expect(Object.keys(order.deliveryEvent!).sort()).toEqual([
      'channel',
      'evidence',
      'occurredAt',
    ]);
    expect(order.evidenceReference).toBe(`firma:${signatureId}`);

    const parsedEvent = AnalysisDeliveryEventSchema.parse({
      occurredAt,
      channel: 'mostrador',
      evidence: 'foto_documento',
    });
    expect(Object.keys(parsedEvent).sort()).toEqual(['channel', 'evidence', 'occurredAt']);
    expect(() =>
      AnalysisDeliveryEventSchema.parse({
        occurredAt,
        channel: 'campo',
        evidence: 'firma',
        evidenceReference: `firma:${signatureId}`,
      }),
    ).toThrow();
    expect(() =>
      AnalysisOrderRefSchema.parse({
        orderId,
        erpFolio: 'F-1',
        status: 'asignado',
        deliveryEvent: null,
        evidenceReference: `firma:${signatureId}`,
      }),
    ).toThrow();
    expect(() =>
      AnalysisOrderRefSchema.parse({
        orderId,
        erpFolio: 'F-1',
        status: 'asignado',
        deliveryEvent: { occurredAt, channel: 'campo', evidence: 'firma' },
        evidenceReference: `foto:${photoId}`,
      }),
    ).toThrow();

    const mapped = toAnalysisDeliveryEvent({
      orderId,
      eventId: '01960000-0000-7000-8000-000000000107',
      occurredAt,
      channel: 'mostrador',
      evidenceType: 'foto_documento',
      evidenceReference: `foto:${photoId}`,
      receivedAt: occurredAt,
    });
    expect(mapped).toEqual({
      occurredAt,
      channel: 'mostrador',
      evidence: 'foto_documento',
    });
    expect(Object.keys(mapped!).sort()).toEqual(['channel', 'evidence', 'occurredAt']);
    expect(toAnalysisDeliveryEvent(null)).toBeNull();
    expect(
      evidenceReferenceForEvent({ evidenceType: 'firma', signatureId }),
    ).toBe(`firma:${signatureId}`);
    expect(
      evidenceReferenceForEvent({ evidenceType: 'foto_documento', photoId }),
    ).toBe(`foto:${photoId}`);
  });

  it('lee resúmenes guardados antiguos sin evidenceReference como null', () => {
    const legacyOrder = AnalysisOrderRefSchema.parse({
      orderId,
      erpFolio: 'F-1',
      status: 'asignado',
      deliveryEvent: null,
    });
    expect(legacyOrder.evidenceReference).toBeNull();

    const legacySummary = {
      tripId,
      unitId,
      operationalDate: '2026-12-26',
      routeVersion: null,
      routeVersionId: null,
      computedAt: '2026-12-26T18:00:00.000Z',
      calculatorVersion: 1,
      verdict: {
        verdict: null,
        comparable: false,
        coverageRatio: null,
        threshold: null,
        ruleVersion: null,
        evaluatedAt: null,
        frozenAt: null,
        excludedBy: null,
        excludedByName: null,
        excludedAt: null,
        exclusionReason: null,
        reasons: [],
      },
      time: {
        plannedDepartureAt: null,
        plannedReturnAt: null,
        startedAt: null,
        closedAt: null,
        plannedDurationSeconds: null,
        actualDurationSeconds: null,
        departureDiffSeconds: null,
        departureDiffMinutes: null,
        returnDiffSeconds: null,
        returnDiffMinutes: null,
        totalDiffSeconds: null,
        totalDiffMinutes: null,
        complete: false,
        comparable: false,
        reasons: [],
      },
      stops: [
        {
          tripStopId: stopId,
          sequence: 1,
          stopType: 'entrega',
          label: null,
          lat: 21.1,
          lng: -101.6,
          etaAt: null,
          arrivedAt: null,
          arrivalDiffSeconds: null,
          arrivalDiffMinutes: null,
          hasEta: false,
          hasArrival: false,
          complete: false,
          comparable: false,
          reasons: [],
          orders: [
            {
              orderId,
              erpFolio: 'F-1',
              status: 'asignado',
              deliveryEvent: null,
            },
          ],
        },
      ],
      specialStops: [],
      corridor: {
        routeVersion: null,
        routeVersionId: null,
        corridorWidthM: null,
        hysteresis: { points: 2, minutes: 5, minPreferredValidPoints: 2 },
        pointCounts: { total: 0, preferredValid: 0, invalid: 0, phone: 0, localizador: 0 },
        deviation: {
          complete: false,
          comparable: false,
          sustainedExits: null,
          distanceOutsideM: null,
          timeOutsideSeconds: null,
          timeOutsideMinutes: null,
          maxDistanceOutsideM: null,
          segments: [],
          reasons: [],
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
      freeze: {
        time: { state: 'en_conciliacion', frozenAt: null },
        corridor: { state: 'en_conciliacion', frozenAt: null },
        verdict: { state: 'en_conciliacion', frozenAt: null },
        fuel: { state: 'sin_atribucion', frozenAt: null },
      },
      reasons: [],
      inputs: {
        routeVersionId: null,
        tripStopIds: [stopId],
        orderIds: [orderId],
        fuelSegmentIds: [],
      },
    };
    const parsed = AnalysisSummaryPayloadSchema.parse(legacySummary);
    expect(parsed.stops[0]!.orders[0]!.deliveryEvent).toBeNull();
    expect(parsed.stops[0]!.orders[0]!.evidenceReference).toBeNull();
  });
});
