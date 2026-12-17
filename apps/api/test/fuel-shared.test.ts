import { describe, expect, it } from 'vitest';
import { FUEL_OVERVIEW_DEFAULT_DAYS, FUEL_OVERVIEW_MAX_DAYS } from '@geokontrol/core';
import {
  assertValidFuelDateRange,
  formatFixed,
  iso,
  isoOrNull,
  parseJsonArray,
  resolveFuelOverviewDateRange,
} from '../src/fuel/shared.js';

describe('helpers compartidos de combustible en la API', () => {
  it('formatea decimales con escala fija sin pasar por coma flotante', () => {
    expect(formatFixed('8.5', 2)).toBe('8.50');
    expect(formatFixed('8.4567', 2)).toBe('8.45');
    expect(formatFixed('-1.2', 3)).toBe('-1.200');
    expect(formatFixed(42, 0)).toBe('42');
    expect(formatFixed('no-num', 2)).toBe('no-num');
  });

  it('normaliza fechas a ISO y conserva nulos', () => {
    expect(iso('2026-12-15T18:05:00.000Z')).toBe('2026-12-15T18:05:00.000Z');
    expect(iso(new Date('2026-12-15T18:05:00.000Z'))).toBe('2026-12-15T18:05:00.000Z');
    expect(isoOrNull(null)).toBeNull();
    expect(isoOrNull('2026-12-15T18:05:00.000Z')).toBe('2026-12-15T18:05:00.000Z');
  });

  it('lee arreglos JSON y devuelve vacío ante entradas inválidas', () => {
    expect(parseJsonArray([1, 2])).toEqual([1, 2]);
    expect(parseJsonArray('["a","b"]')).toEqual(['a', 'b']);
    expect(parseJsonArray('{"a":1}')).toEqual([]);
    expect(parseJsonArray('no-json')).toEqual([]);
    expect(parseJsonArray(null)).toEqual([]);
  });

  it('rechaza un rango de fechas invertido con el mismo error de validación', () => {
    expect(() => assertValidFuelDateRange('2026-12-20', '2026-12-10')).toThrow(
      /La fecha Desde no puede ser posterior a Hasta\./,
    );
    expect(() => assertValidFuelDateRange('2026-12-10', '2026-12-20')).not.toThrow();
    expect(() => assertValidFuelDateRange(undefined, '2026-12-20')).not.toThrow();
  });

  it('expone las constantes de contrato de la ventana de overview', () => {
    expect(FUEL_OVERVIEW_DEFAULT_DAYS).toBe(30);
    expect(FUEL_OVERVIEW_MAX_DAYS).toBe(366);
  });

  it('resuelve el default de overview con la fecha local de APP_TIMEZONE y reloj inyectado', () => {
    expect(
      resolveFuelOverviewDateRange({
        appTimezone: 'America/Mexico_City',
        now: new Date('2026-12-16T03:00:00.000Z'),
      }),
    ).toEqual({ from: '2026-11-16', to: '2026-12-15' });
    expect(
      resolveFuelOverviewDateRange({
        appTimezone: 'America/Mexico_City',
        now: new Date('2026-12-16T12:00:00.000Z'),
      }),
    ).toEqual({ from: '2026-11-17', to: '2026-12-16' });
  });

  it('acepta 366 días inclusivos y rechaza rangos incompletos, invertidos, largos o inválidos', () => {
    const base = { appTimezone: 'America/Mexico_City' };
    expect(
      resolveFuelOverviewDateRange({ ...base, from: '2025-12-16', to: '2026-12-16' }),
    ).toEqual({ from: '2025-12-16', to: '2026-12-16' });
    for (const input of [
      { from: '2026-12-16' },
      { to: '2026-12-16' },
      { from: '2026-12-20', to: '2026-12-10' },
      { from: '2025-12-15', to: '2026-12-16' },
      { from: '2026-02-30', to: '2026-03-01' },
    ]) {
      expect(() => resolveFuelOverviewDateRange({ ...base, ...input })).toThrow(
        expect.objectContaining({ statusCode: 400, code: 'VALIDATION_ERROR' }),
      );
      try {
        resolveFuelOverviewDateRange({ ...base, ...input });
      } catch (error) {
        expect((error as { fields?: Record<string, string[]> }).fields).toMatchObject({
          from: [expect.any(String)],
          to: [expect.any(String)],
        });
      }
    }
  });
});
