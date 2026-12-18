import { describe, expect, it } from 'vitest';
import {
  ANALYSIS_SUMMARIES_LIMIT_DEFAULT,
  ANALYSIS_SUMMARIES_LIMIT_MAX,
  AnalysisSummariesQuerySchema,
  addCalendarDays,
  computeAnalysisRetention,
  roundSignedMinutes,
} from '../src/analysis.js';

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
