import { describe, expect, it } from 'vitest';
import { divRound, formatScaled } from '../src/decimal.js';

describe('helper decimal interno de @geokontrol/fuel', () => {
  it('redondea mitades hacia arriba en magnitud y protege denominador cero', () => {
    expect(divRound(5n, 2n)).toBe(3n);
    expect(divRound(-5n, 2n)).toBe(-3n);
    expect(divRound(1n, 2n)).toBe(1n);
    expect(divRound(-1n, 2n)).toBe(-1n);
    expect(divRound(7n, 0n)).toBe(0n);
  });

  it('formatea un entero escalado con signo y ceros a la izquierda', () => {
    expect(formatScaled(84500n, 4)).toBe('8.4500');
    expect(formatScaled(-123n, 2)).toBe('-1.23');
    expect(formatScaled(0n, 2)).toBe('0.00');
    expect(formatScaled(100_000_000n, 8)).toBe('1.00000000');
  });
});
