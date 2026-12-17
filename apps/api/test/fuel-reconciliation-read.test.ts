import { describe, expect, it } from 'vitest';
import type { Pool } from 'pg';
import { readSegmentPieces } from '../src/fuel/reconciliation-read.js';

function at(minute: number): Date {
  return new Date(Date.UTC(2026, 11, 16, 10, minute));
}

describe('lectura de telemetría del recálculo de tramo (AD-58)', () => {
  it('lee todos los viajes candidatos en una sola consulta agrupada y conserva ventanas, cola y cortes', async () => {
    const closedAt = at(60);
    const trips = [
      {
        id: 'trip-1',
        trip_number: 1,
        status: 'cerrado',
        started_at: at(0),
        closed_at: at(30),
        verdict: 'completo',
      },
      {
        id: 'trip-2',
        trip_number: 2,
        status: 'en_curso',
        started_at: at(20),
        closed_at: null,
        verdict: 'completo',
      },
    ];
    const telemetryRows = [
      {
        trip_id: 'trip-1',
        id: 'p1',
        source: 'localizador',
        origin_time: at(0),
        lat: '21.10',
        lng: '-101.62',
        valid: true,
      },
      {
        trip_id: 'trip-1',
        id: 'p2',
        source: 'localizador',
        origin_time: at(30),
        lat: '21.11',
        lng: '-101.62',
        valid: true,
      },
      {
        trip_id: 'trip-2',
        id: 'p3',
        source: 'localizador',
        origin_time: at(20),
        lat: '21.10',
        lng: '-101.62',
        valid: true,
      },
      {
        trip_id: 'trip-2',
        id: 'p4',
        source: 'localizador',
        origin_time: at(60),
        lat: '21.12',
        lng: '-101.62',
        valid: true,
      },
    ];
    const calls: Array<{ text: string; params: unknown[] }> = [];
    const pool = {
      query: async (text: string, params: unknown[] = []) => {
        calls.push({ text, params });
        if (text.includes('FROM trips t')) return { rows: trips };
        if (text.includes('WITH trip_windows')) return { rows: telemetryRows };
        return { rows: [] };
      },
    } as unknown as Pool;

    const result = await readSegmentPieces(pool, {
      unitId: 'unit-1',
      openedAt: at(-10),
      closedAt,
      osrm: {
        route: async () => ({ outcome: 'ruta_disponible' as const, distanceMeters: 1_000 }),
      },
      breaker: { unavailable: false },
      osrmTimeoutMs: 1_000,
    });

    const telemetryCalls = calls.filter((call) => call.text.includes('WITH trip_windows'));
    expect(telemetryCalls).toHaveLength(1);
    expect(calls).toHaveLength(2);
    const telemetrySql = telemetryCalls[0]!.text;
    expect(telemetrySql).toContain('unnest($1::uuid[], $2::timestamptz[]');
    expect(telemetrySql).toContain('LIMIT 20');
    expect(telemetrySql).toContain('tp.origin_time >= w.range_from');
    expect(telemetrySql).toContain('tp.origin_time <= w.window_end');
    const params = telemetryCalls[0]!.params;
    expect(params[0]).toEqual(['trip-1', 'trip-2']);
    expect(params[1]).toEqual([
      new Date(at(0).getTime() - 90_000),
      new Date(at(20).getTime() - 90_000),
    ]);
    expect(params[2]).toEqual([
      new Date(at(30).getTime() + 90_000),
      new Date(at(60).getTime() + 90_000),
    ]);
    expect(params[3]).toEqual([false, true]);
    expect(params[4]).toBe('unit-1');

    expect(result.pieces).toHaveLength(2);
    expect(result.pieces.map((piece) => piece.tripId)).toEqual(['trip-1', 'trip-2']);
    expect(result.pieces.map((piece) => piece.portion)).toEqual([
      'completa',
      'antes_del_cierre',
    ]);
    expect(result.pieces.every((piece) => piece.distanceM > 0)).toBe(true);
    expect(result.pieces.every((piece) => piece.distanceEstimatedM === 0)).toBe(true);
    expect(result.cacheWrites.size).toBe(0);
    expect(result.routeUnavailable).toBe(false);
  });
});
