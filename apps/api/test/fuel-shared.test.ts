import { describe, expect, it } from 'vitest';
import {
  assertValidFuelDateRange,
  formatFixed,
  iso,
  isoOrNull,
  parseJsonArray,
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
});
