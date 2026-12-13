import { describe, expect, it } from 'vitest';
import { AppError } from '@geokontrol/core';
import {
  MANUAL_ALERT_STATUS,
  openAlert,
  resolveAlertAutomatically,
  resolveAlertManually,
} from '../src/alerts.js';

/**
 * Ciclo de vida de la alerta (`AD-36`): la fila, su llave de deduplicación y la
 * resolución con autor y hora. El doble imita las dos reglas de la base —el
 * índice parcial de activas y el contador de `seq`— y la suite de PostgreSQL
 * verifica la sentencia real.
 */

const UNIT = '01960000-0000-7000-8000-000000000001';
const TRIP = '01960000-0000-7000-8000-000000000002';

interface Row {
  id: string;
  type: string;
  status: 'activa' | 'resuelta' | 'descartada';
  unit_id: string;
  trip_id: string | null;
  trip_stop_id: string | null;
  origin_time: Date;
  dedupe_key: string;
  detail: Record<string, unknown>;
  seq: number;
  resolved_at: Date | null;
  resolved_by: string | null;
  resolution_note: string | null;
}

function createFake(rows: Row[] = []) {
  const state = { seq: 0, alerts: [...rows] };
  const query = async <T = Record<string, unknown>>(
    sql: string,
    params: unknown[] = [],
  ): Promise<{ rows: T[]; rowCount: number | null }> => {
    const flat = sql.replace(/\s+/g, ' ').trim();
    const done = (result: unknown[]) => ({ rows: result as T[], rowCount: result.length });

    if (flat.startsWith('UPDATE telemetry_stream_seq')) {
      state.seq += 1;
      return done([{ last_seq: state.seq }]);
    }
    if (flat.startsWith('INSERT INTO alerts')) {
      const dedupeKey = String(params[5]);
      if (state.alerts.some((row) => row.status === 'activa' && row.dedupe_key === dedupeKey)) {
        return done([]);
      }
      const row: Row = {
        id: `alert-${state.alerts.length + 1}`,
        type: String(params[0]),
        status: 'activa',
        unit_id: String(params[1]),
        trip_id: params[2] === null ? null : String(params[2]),
        trip_stop_id: params[3] === null ? null : String(params[3]),
        origin_time: new Date(String(params[4])),
        dedupe_key: dedupeKey,
        detail: JSON.parse(String(params[6])) as Record<string, unknown>,
        seq: Number(params[7]),
        resolved_at: null,
        resolved_by: null,
        resolution_note: null,
      };
      state.alerts.push(row);
      return done([{ id: row.id }]);
    }
    if (flat.startsWith('SELECT status FROM alerts WHERE id = $1')) {
      const row = state.alerts.find((candidate) => candidate.id === String(params[0]));
      return done(row ? [{ status: row.status }] : []);
    }
    if (flat.startsWith('SELECT id FROM alerts WHERE status = \'activa\'')) {
      const exact = flat.includes('dedupe_key = $1') ? String(params[0]) : null;
      const prefixParam = flat.includes('dedupe_key LIKE $2')
        ? String(params[1])
        : flat.includes('dedupe_key LIKE $1')
          ? String(params[0])
          : null;
      const prefix = prefixParam === null ? null : prefixParam.replace(/%$/, '');
      return done(
        state.alerts
          .filter(
            (row) =>
              row.status === 'activa' &&
              ((exact !== null && row.dedupe_key === exact) ||
                (prefix !== null && row.dedupe_key.startsWith(prefix))),
          )
          .map((row) => ({ id: row.id })),
      );
    }
    if (flat.startsWith('UPDATE alerts SET status = \'resuelta\'')) {
      const ids = new Set((params[0] as string[]).map((id) => String(id)));
      const updated: Array<{ id: string }> = [];
      for (const row of state.alerts) {
        if (row.status !== 'activa' || !ids.has(row.id)) continue;
        row.status = 'resuelta';
        row.resolved_at = new Date('2026-12-11T22:00:00.000Z');
        row.resolved_by = null;
        row.resolution_note = String(params[1]);
        row.seq = Number(params[2]);
        updated.push({ id: row.id });
      }
      return done(updated);
    }
    if (flat.startsWith('UPDATE alerts SET status = $2')) {
      const row = state.alerts.find((candidate) => candidate.id === String(params[0]));
      // La decisión es el `UPDATE … WHERE status = 'activa'`: la fila cerrada no
      // se toca y la lectura posterior distingue 404 de 409.
      if (!row || row.status !== 'activa') return done([]);
      row.status = params[1] as Row['status'];
      row.resolved_at = new Date('2026-12-11T22:00:00.000Z');
      row.resolved_by = String(params[2]);
      row.resolution_note = params[3] === null ? null : String(params[3]);
      row.seq = Number(params[4]);
      return done([{ id: row.id }]);
    }

    throw new Error(`Unhandled alert query: ${flat}`);
  };

  return Object.assign(state, { query });
}

function seedRow(overrides: Partial<Row> = {}): Row {
  return {
    id: '01960000-0000-7000-8000-000000000010',
    type: 'salida_de_corredor',
    status: 'activa',
    unit_id: UNIT,
    trip_id: TRIP,
    trip_stop_id: null,
    origin_time: new Date('2026-12-11T20:00:00.000Z'),
    dedupe_key: `corredor:${TRIP}:1:1765483200`,
    detail: {},
    seq: 3,
    resolved_at: null,
    resolved_by: null,
    resolution_note: null,
    ...overrides,
  };
}

describe('openAlert — una sola alerta activa por condición (AD-36, E05-REQ-34)', () => {
  it('takes a seq without unit and writes the dedupe key with its detail', async () => {
    const fake = createFake();

    const id = await openAlert(fake, {
      type: 'demora',
      unitId: UNIT,
      tripId: TRIP,
      tripStopId: '01960000-0000-7000-8000-000000000004',
      originTime: new Date('2026-12-11T21:00:00.000Z'),
      dedupeKey: `demora:${TRIP}:stop`,
      detail: { etaAt: '2026-12-11T20:40:00.000Z', delayMinutes: 20 },
    });

    expect(id).toBe('alert-1');
    expect(fake.seq).toBe(1);
    expect(fake.alerts[0]!.origin_time.toISOString()).toBe('2026-12-11T21:00:00.000Z');
    expect(fake.alerts[0]!.detail).toEqual({
      etaAt: '2026-12-11T20:40:00.000Z',
      delayMinutes: 20,
    });
  });

  it('does not open a second active alert with the same key and does not consume seq', async () => {
    const dedupe = `demora:${TRIP}:stop`;
    const fake = createFake([seedRow({ dedupe_key: dedupe })]);

    const id = await openAlert(fake, {
      type: 'demora',
      unitId: UNIT,
      tripId: TRIP,
      originTime: new Date('2026-12-11T21:05:00.000Z'),
      dedupeKey: dedupe,
    });

    expect(id).toBeNull();
    expect(fake.alerts).toHaveLength(1);
    // La condición ya estaba activa: no hubo proyección nueva que numerar
    // (AD-32). Es el camino caliente del ingestor.
    expect(fake.seq).toBe(0);
    expect(fake.alerts[0]!.seq).toBe(3);
  });

  it('opens a new alert once the previous one is no longer active', async () => {
    const dedupe = 'arranque:x';
    const fake = createFake([seedRow({ dedupe_key: dedupe, status: 'resuelta' })]);

    const id = await openAlert(fake, {
      type: 'arranque_sin_telemetria',
      unitId: UNIT,
      originTime: new Date('2026-12-11T21:05:00.000Z'),
      dedupeKey: dedupe,
    });

    expect(id).toBe('alert-2');
    expect(fake.alerts.filter((row) => row.status === 'activa')).toHaveLength(1);
  });
});

describe('resolveAlertAutomatically — decisión sin autor (E05-REQ-29)', () => {
  it('closes by exact key with a null author and the reason in the note', async () => {
    const fake = createFake([seedRow({ dedupe_key: 'corralon:u:2026-12-11' })]);

    const resolved = await resolveAlertAutomatically(fake, {
      dedupeKey: 'corralon:u:2026-12-11',
      note: 'Entrada al corralón registrada.',
    });

    expect(resolved).toHaveLength(1);
    const row = fake.alerts[0]!;
    expect(row.status).toBe('resuelta');
    expect(row.resolved_by).toBeNull();
    expect(row.resolution_note).toBe('Entrada al corralón registrada.');
    expect(row.seq).toBe(1);
  });

  it('closes the active alert of the corridor version by prefix', async () => {
    const fake = createFake([
      seedRow({ dedupe_key: `corredor:${TRIP}:1:100` }),
      seedRow({ id: 'old', dedupe_key: `corredor:${TRIP}:1:50`, status: 'resuelta' }),
      seedRow({ id: 'other', dedupe_key: `corredor:${TRIP}:2:100` }),
    ]);

    const resolved = await resolveAlertAutomatically(fake, {
      dedupePrefix: `corredor:${TRIP}:1:`,
      note: 'Volvió al corredor.',
    });

    expect(resolved).toEqual([fake.alerts[0]!.id]);
    expect(fake.alerts.find((row) => row.id === 'other')!.status).toBe('activa');
  });

  it('does not touch the counter when there is nothing active', async () => {
    const fake = createFake([]);

    const resolved = await resolveAlertAutomatically(fake, {
      dedupeKey: 'nada',
      note: 'sin alerta',
    });

    expect(resolved).toEqual([]);
    expect(fake.seq).toBe(0);
  });
});

describe('resolveAlertManually — decisión con autor y hora (E05-REQ-36, E05-REQ-37)', () => {
  it('maps atendido to resuelta and falso_positivo to descartada', async () => {
    expect(MANUAL_ALERT_STATUS.atendido).toBe('resuelta');
    expect(MANUAL_ALERT_STATUS.falso_positivo).toBe('descartada');

    const fake = createFake([seedRow()]);
    const status = await resolveAlertManually(fake, {
      alertId: fake.alerts[0]!.id,
      userId: '01960000-0000-7000-8000-000000000099',
      resolution: 'falso_positivo',
      note: 'El camión pasó por la lateral.',
    });

    expect(status).toBe('descartada');
    const row = fake.alerts[0]!;
    expect(row.resolved_by).toBe('01960000-0000-7000-8000-000000000099');
    expect(row.resolution_note).toBe('El camión pasó por la lateral.');
    expect(row.seq).toBe(1);
  });

  it('answers 404 when the alert does not exist and 409 when it was already resolved', async () => {
    const missing = createFake([]);
    await expect(
      resolveAlertManually(missing, {
        alertId: '01960000-0000-7000-8000-0000000000ff',
        userId: 'u',
        resolution: 'atendido',
        note: null,
      }),
    ).rejects.toMatchObject({ statusCode: 404, code: 'ALERT_NOT_FOUND' });

    const closed = createFake([
      seedRow({ status: 'resuelta', resolved_by: 'otro', resolution_note: 'primera decisión' }),
    ]);
    const error = await resolveAlertManually(closed, {
      alertId: closed.alerts[0]!.id,
      userId: 'u',
      resolution: 'atendido',
      note: 'segunda',
    }).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).statusCode).toBe(409);
    expect((error as AppError).code).toBe('ALERT_ALREADY_RESOLVED');
    // La primera decisión queda intacta.
    expect(closed.alerts[0]!.resolved_by).toBe('otro');
    expect(closed.alerts[0]!.resolution_note).toBe('primera decisión');
    // Un rechazo no mueve el cursor del flujo: la fila se lee antes de numerar
    // y el `seq` solo se consume cuando la resolución cambia algo (AD-32).
    expect(closed.seq).toBe(0);
    expect(closed.alerts[0]!.seq).toBe(3);
  });
});
