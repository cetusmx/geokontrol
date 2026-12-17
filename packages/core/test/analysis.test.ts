import { describe, expect, it } from 'vitest';
import {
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
});
