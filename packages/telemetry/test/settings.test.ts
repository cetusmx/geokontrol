import { describe, expect, it } from 'vitest';
import { loadTrackingSettings } from '../src/settings.js';
import { loadTrackingSettings as loadFromIndex } from '../src/index.js';
import type { TelemetryQueryable } from '../src/normalize.js';

/**
 * Política de respaldo por campo del lector único (`REQ-01`, `REQ-02`).
 *
 * Los defaults son los del contrato: 500 m, 150 m, 20:00, 90 min, 0.8 y 72 h.
 * El corredor, el radio, la cobertura y la reconciliación rechazan ≤ 0; la
 * tolerancia admite 0; la hora exige `HH:MM` válido.
 */

const DEFAULTS = {
  corridorWidthM: 500,
  stopRadiusM: 150,
  corralonExpectedArrival: '20:00',
  corralonToleranceMinutes: 90,
  verdictMinCoverage: 0.8,
  verdictReconciliationHours: 72,
};

function clientWith(rows: unknown[]): TelemetryQueryable {
  return {
    async query<T>() {
      return { rows: rows as T[], rowCount: rows.length };
    },
  };
}

describe('loadTrackingSettings — lector único de parámetros (REQ-01, REQ-02)', () => {
  it('returns the contract defaults when the row is missing', async () => {
    await expect(loadTrackingSettings(clientWith([]))).resolves.toEqual(DEFAULTS);
  });

  it('preserves valid boundary values as the API accepts them', async () => {
    const settings = await loadTrackingSettings(
      clientWith([
        {
          telemetry_corridor_width_m: 100,
          telemetry_stop_radius_m: 20,
          corralon_expected_arrival: '23:59',
          corralon_tolerance_minutes: 720,
          verdict_min_coverage: '0.0001',
          verdict_reconciliation_hours: 720,
        },
      ]),
    );

    expect(settings).toEqual({
      corridorWidthM: 100,
      stopRadiusM: 20,
      corralonExpectedArrival: '23:59',
      corralonToleranceMinutes: 720,
      verdictMinCoverage: 0.0001,
      verdictReconciliationHours: 720,
    });
  });

  it('accepts the upper bounds of the six fields', async () => {
    const settings = await loadTrackingSettings(
      clientWith([
        {
          telemetry_corridor_width_m: 5000,
          telemetry_stop_radius_m: 1000,
          corralon_expected_arrival: '00:00',
          corralon_tolerance_minutes: 0,
          verdict_min_coverage: 1,
          verdict_reconciliation_hours: 1,
        },
      ]),
    );

    expect(settings).toEqual({
      corridorWidthM: 5000,
      stopRadiusM: 1000,
      corralonExpectedArrival: '00:00',
      corralonToleranceMinutes: 0,
      verdictMinCoverage: 1,
      verdictReconciliationHours: 1,
    });
  });

  it('falls back for zero in the four strict fields', async () => {
    await expect(
      loadTrackingSettings(
        clientWith([
          {
            telemetry_corridor_width_m: 0,
            telemetry_stop_radius_m: 0,
            corralon_expected_arrival: '20:00',
            corralon_tolerance_minutes: 90,
            verdict_min_coverage: 0,
            verdict_reconciliation_hours: 0,
          },
        ]),
      ),
    ).resolves.toEqual(DEFAULTS);
  });

  it('falls back for negative values in every numeric field', async () => {
    await expect(
      loadTrackingSettings(
        clientWith([
          {
            telemetry_corridor_width_m: -1,
            telemetry_stop_radius_m: -1,
            corralon_expected_arrival: '20:00',
            corralon_tolerance_minutes: -1,
            verdict_min_coverage: -0.1,
            verdict_reconciliation_hours: -72,
          },
        ]),
      ),
    ).resolves.toEqual(DEFAULTS);
  });

  it('respects a zero corralon tolerance meaning no tolerance', async () => {
    const settings = await loadTrackingSettings(
      clientWith([{ corralon_tolerance_minutes: 0 }]),
    );

    expect(settings.corralonToleranceMinutes).toBe(0);
  });

  it('respects midnight as a valid expected arrival', async () => {
    const settings = await loadTrackingSettings(
      clientWith([{ corralon_expected_arrival: '00:00' }]),
    );

    expect(settings.corralonExpectedArrival).toBe('00:00');
  });

  it('accepts the TIME text when seconds are zero and returns HH:MM', async () => {
    const settings = await loadTrackingSettings(
      clientWith([{ corralon_expected_arrival: '00:00:00' }]),
    );

    expect(settings.corralonExpectedArrival).toBe('00:00');
  });

  it('falls back instead of truncating a TIME with non-zero seconds', async () => {
    const settings = await loadTrackingSettings(
      clientWith([{ corralon_expected_arrival: '19:30:30' }]),
    );

    expect(settings.corralonExpectedArrival).toBe('20:00');
  });

  it.each([
    '24:00',
    '23:60',
    '9:00',
    '24:00:00',
    '20:00:01',
    '19:30:30',
    '20:0',
    '',
    '  20:00  ',
    null,
    undefined,
  ])('falls back when the expected arrival is malformed (%s)', async (value) => {
    const settings = await loadTrackingSettings(
      clientWith([{ corralon_expected_arrival: value }]),
    );

    expect(settings.corralonExpectedArrival).toBe('20:00');
  });

  it.each(['abc', 'NaN', 'Infinity', '', '   ', null, undefined])(
    'falls back when a numeric value is not interpretable (%s)',
    async (value) => {
      const settings = await loadTrackingSettings(
        clientWith([
          {
            telemetry_corridor_width_m: value,
            telemetry_stop_radius_m: value,
            corralon_tolerance_minutes: value,
            verdict_min_coverage: value,
            verdict_reconciliation_hours: value,
          },
        ]),
      );

      expect(settings).toEqual(DEFAULTS);
    },
  );

  it('is exported from the package entry point (REQ-01)', async () => {
    expect(loadFromIndex).toBe(loadTrackingSettings);
    await expect(loadFromIndex(clientWith([]))).resolves.toEqual(DEFAULTS);
  });

  it('keeps each field independent when only one value is invalid', async () => {
    const settings = await loadTrackingSettings(
      clientWith([
        {
          telemetry_corridor_width_m: '800',
          telemetry_stop_radius_m: 0,
          corralon_expected_arrival: '19:15',
          corralon_tolerance_minutes: '0',
          verdict_min_coverage: 0.95,
          verdict_reconciliation_hours: null,
        },
      ]),
    );

    expect(settings).toEqual({
      corridorWidthM: 800,
      stopRadiusM: 150,
      corralonExpectedArrival: '19:15',
      corralonToleranceMinutes: 0,
      verdictMinCoverage: 0.95,
      verdictReconciliationHours: 72,
    });
  });
});
