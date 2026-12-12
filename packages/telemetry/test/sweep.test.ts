import { describe, expect, it } from 'vitest';
import { computeSweepWindow } from '../src/sweep.js';

const NOW = new Date('2026-12-11T18:00:00.000Z');

describe('computeSweepWindow (E05-REQ-11)', () => {
  it('asks from ten minutes before the cursor', () => {
    const window = computeSweepWindow(new Date('2026-12-11T17:30:00.000Z'), NOW);
    expect(window.from.toISOString()).toBe('2026-12-11T17:20:00.000Z');
    expect(window.to.toISOString()).toBe(NOW.toISOString());
  });

  it('asks from twenty-four hours back when the device has no cursor', () => {
    const window = computeSweepWindow(null, NOW);
    expect(window.from.toISOString()).toBe('2026-12-10T18:00:00.000Z');
    expect(window.to.toISOString()).toBe(NOW.toISOString());
  });

  it('accepts the timestamp string a double returns', () => {
    const window = computeSweepWindow('2026-12-11T17:30:00.000Z', NOW);
    expect(window.from.toISOString()).toBe('2026-12-11T17:20:00.000Z');
  });

  it('falls back to the first-run lookback when the cursor is unreadable', () => {
    const window = computeSweepWindow('no es fecha', NOW);
    expect(window.from.toISOString()).toBe('2026-12-10T18:00:00.000Z');
  });
});
