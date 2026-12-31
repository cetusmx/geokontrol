import { describe, expect, it } from 'vitest';
import {
  runOpenShipmentsCheck,
  runPendingCloseCheck,
  runUnclosedTripCheck,
  runVerdictFreezeCheck,
} from '../src/daily.js';

/**
 * Trabajos del cierre (`E05-REQ-51`, `E05-REQ-54`, `E05-REQ-55`, `E05-REQ-59`).
 *
 * El doble de base emula las respuestas y los índices que sostienen cada regla:
 * el cierre automático de un viaje `en_curso`, la alerta única por llave y la
 * ventana de reconciliación. La sentencia real se verifica en la suite de
 * PostgreSQL.
 */

const UNIT = '0193a5d0-0000-7000-8000-000000000001';
const TRIP = '0193a5d0-0000-7000-8000-000000000002';
const USER = '0193a5d0-0000-7000-8000-000000000003';
const CORRALON = '0193a5d0-0000-7000-8000-000000000004';
const OTHER_UNIT = '0193a5d0-0000-7000-8000-000000000005';
const OTHER_TRIP = '0193a5d0-0000-7000-8000-000000000006';
const NOW = new Date('2026-12-14T12:00:00.000Z');

interface AlertRecord {
  id: string;
  type: string;
  status: 'activa' | 'resuelta' | 'descartada';
  unit_id: string;
  trip_id: string | null;
  origin_time: Date;
  dedupe_key: string;
  detail: Record<string, unknown>;
  seq: number;
}

interface TripState {
  id: string;
  trip_number: number;
  unit_id: string;
  status: string;
  started_at: Date | null;
  closed_at: Date | null;
  close_source?: string | null;
  closed_by?: string | null;
}

interface PendingCloseRowInput {
  startedAt: Date;
  originTime: Date;
  /** Viaje y unidad de la fila; por defecto, los del caso simple. */
  tripId?: string;
  unitId?: string;
  /** Estado que vio la consulta de candidatos; la relectura bloqueada manda. */
  status?: string;
}

interface FakeOptions {
  locked?: boolean;
  /**
   * Entrada al corralón dentro de la compuerta: cierre pendiente. El arranque
   * viaja en la fila porque el predicado del regreso se ancla en él. Acepta una
   * fila o varias: el trabajo debe saltar la que no tiene salida y seguir.
   */
  pendingClose?: PendingCloseRowInput | PendingCloseRowInput[] | null;
  /** Salidas del corralón registradas: la prueba de que la unidad se fue. */
  exits?: Array<{ at: Date; unitId: string }>;
  /**
   * Entradas al corralón registradas: la que cae entre una salida y el arranque
   * invalida esa salida como prueba de la ausencia (`REQ-02`).
   */
  entries?: Array<{ at: Date; unitId: string }>;
  trips?: TripState[];
  unclosed?: Array<{
    trip_id: string;
    unit_id: string;
    planned_return_at: Date;
    late_minutes: number;
    reporting: boolean;
  }>;
  openShipmentAlerts?: AlertRecord[];
  /** Paradas de entrega sin evidencia: la alerta no se resuelve. */
  openStops?: number;
  /** Pedidos no cancelados sin evento de entrega. */
  openOrders?: number;
  verdicts?: Array<{ trip_id: string; verdict: string; closed_at: Date }>;
  alerts?: AlertRecord[];
}

function createFake(options: FakeOptions = {}) {
  const state = {
    locked: options.locked ?? true,
    pending:
      options.pendingClose === undefined || options.pendingClose === null
        ? []
        : (Array.isArray(options.pendingClose) ? options.pendingClose : [options.pendingClose]).map(
            (row) => ({ tripId: TRIP, unitId: UNIT, ...row }),
          ),
    trips: [
      ...(options.trips ?? [
        {
          id: TRIP,
          trip_number: 7,
          unit_id: UNIT,
          status: 'en_curso',
          // Relativo al reloj real: el cierre compara la hora del hecho con el
          // reloj del proceso, no con el `now` del trabajo.
          started_at: new Date(Date.now() - 2 * 3_600_000),
          closed_at: null,
        } as TripState,
      ]),
    ],
    unclosed: [...(options.unclosed ?? [])],
    alerts: [...(options.alerts ?? []), ...(options.openShipmentAlerts ?? [])],
    openStops: options.openStops ?? 0,
    openOrders: options.openOrders ?? 0,
    verdicts: [...(options.verdicts ?? [])],
    exits: [...(options.exits ?? [])],
    entries: [...(options.entries ?? [])],
    /** Parámetros con los que el trabajo consultó el predicado del regreso. */
    exitChecks: [] as Array<{ unitId: string; from: Date; to: Date }>,
    /** Borde superior de la ausencia vigente: `started_at + 1 s`. */
    exitStartBounds: [] as Date[],
    /** Borde superior de la entrada intermedia: `started_at + histéresis`. */
    exitEntryBounds: [] as Date[],
    seq: 0,
    writes: [] as string[],
    events: [] as unknown[][],
    transactions: 0,
  };

  const active = (key: string) =>
    state.alerts.some((row) => row.status === 'activa' && row.dedupe_key === key);

  const query = async <T = Record<string, unknown>>(
    sql: string,
    params: unknown[] = [],
  ): Promise<{ rows: T[]; rowCount: number | null }> => {
    const flat = sql.replace(/\s+/g, ' ').trim();
    const done = (rows: unknown[], rowCount = rows.length) => ({
      rows: rows as T[],
      rowCount,
    });

    if (flat === 'BEGIN' || flat === 'COMMIT' || flat === 'ROLLBACK') {
      if (flat === 'BEGIN') state.transactions += 1;
      return done([]);
    }
    if (flat.startsWith('SELECT pg_try_advisory_lock')) return done([{ locked: state.locked }]);
    if (flat.startsWith('SELECT pg_advisory_unlock')) {
      state.writes.push('unlock');
      return done([{ pg_advisory_unlock: true }]);
    }

    /* ---------------- cierre pendiente ---------------- */
    if (
      flat.startsWith('SELECT t.id AS trip_id, t.unit_id, t.status, t.started_at, e.origin_time')
    ) {
      return done(
        state.pending.map((row) => ({
          trip_id: row.tripId,
          unit_id: row.unitId,
          status:
            row.status ?? state.trips.find((trip) => trip.id === row.tripId)?.status ?? 'en_curso',
          started_at: row.startedAt,
          origin_time: row.originTime,
        })),
      );
    }
    if (flat.startsWith('SELECT status, started_at FROM trips WHERE id = $1 FOR UPDATE')) {
      // Relectura bloqueada de la transacción del cierre: el estado que decide.
      const trip = state.trips.find((row) => row.id === String(params[0]));
      return done(trip ? [{ status: trip.status, started_at: trip.started_at }] : []);
    }
    if (flat.startsWith('WITH exit_candidate AS')) {
      // Predicado del regreso con sus dos candidatas: la ventana de hoy
      // `[arranque − 1 s, hecho juzgado]` y la ausencia vigente —la última
      // `salida` antes de `arranque + 1 s` sin una `entrada` al corralón en
      // medio—. La más nueva de las que pasan gana.
      // Los parámetros llegan como `Date`: no se reparsean para no perder ms.
      const asDate = (value: unknown): Date =>
        value instanceof Date ? value : new Date(String(value));
      const unitId = String(params[0]);
      const from = asDate(params[1]);
      const to = asDate(params[2]);
      const startBound = asDate(params[3]);
      // La `entrada` intermedia se fecha al completar la permanencia: su ventana
      // llega hasta la histéresis después del arranque (`REQ-01`).
      const entryBound = asDate(params[4]);
      state.exitChecks.push({ unitId, from, to });
      state.exitStartBounds.push(startBound);
      state.exitEntryBounds.push(entryBound);
      const hasEntryBetween = (at: Date) =>
        state.entries.some(
          (entry) =>
            entry.unitId === unitId &&
            entry.at.getTime() > at.getTime() &&
            entry.at.getTime() <= entryBound.getTime(),
        );
      const chosen = state.exits
        .filter((exit) => {
          if (exit.unitId !== unitId) return false;
          const time = exit.at.getTime();
          if (time >= from.getTime() && time <= to.getTime()) return true;
          return time <= startBound.getTime() && time <= to.getTime() && !hasEntryBetween(exit.at);
        })
        .sort((left, right) => right.at.getTime() - left.at.getTime())[0];
      return done(
        chosen === undefined ? [] : [{ id: 'exit', origin_time: chosen.at }],
      );
    }

    /* ---------------- viaje sin cerrar ---------------- */
    if (flat.startsWith('SELECT t.id AS trip_id, t.unit_id, t.planned_return_at')) {
      return done(state.unclosed);
    }

    /* ---------------- envíos abiertos ---------------- */
    if (flat.startsWith('SELECT id, trip_id, unit_id, dedupe_key FROM alerts')) {
      return done(
        state.alerts
          .filter((row) => row.type === 'envios_abiertos' && row.status === 'activa' && row.trip_id !== null)
          .map((row) => ({
            id: row.id,
            trip_id: row.trip_id,
            unit_id: row.unit_id,
            dedupe_key: row.dedupe_key,
          })),
      );
    }
    if (flat.startsWith('SELECT s.id, s.sequence, s.label, o.id AS order_id')) {
      return done(
        Array.from({ length: state.openStops }, (_, index) => ({
          id: `stop-${index + 1}`,
          sequence: index + 1,
          label: `Parada ${index + 1}`,
          order_id: null,
          erp_folio: null,
          status: null,
        })),
      );
    }
    if (flat.startsWith('SELECT o.id AS order_id, o.erp_folio, o.status FROM trip_stop_orders tso')) {
      return done(
        Array.from({ length: state.openOrders }, (_, index) => ({
          order_id: `order-${index + 1}`,
          erp_folio: `A-${index + 1}`,
          status: 'asignado',
        })),
      );
    }

    /* ---------------- congelamiento ---------------- */
    if (flat.startsWith('UPDATE trip_verdicts v SET frozen_at = $2 FROM trips t')) {
      const [hours, now] = params as [number, Date];
      const due = state.verdicts.filter(
        (row) =>
          new Date(row.closed_at).getTime() + Number(hours) * 3_600_000 <=
          new Date(now).getTime(),
      );
      state.writes.push(`freeze:${hours}`);
      return done(due.map((row) => ({ trip_id: row.trip_id })));
    }
    if (
      flat.startsWith(
        'SELECT telemetry_corridor_width_m, telemetry_stop_radius_m, to_char(corralon_expected_arrival',
      )
    ) {
      return done([
        {
          telemetry_corridor_width_m: 500,
          telemetry_stop_radius_m: 150,
          corralon_expected_arrival: '20:00',
          corralon_tolerance_minutes: 90,
          verdict_min_coverage: 0.8,
          verdict_reconciliation_hours: 72,
        },
      ]);
    }

    /* ---------------- el cierre compartido (closeTrip) ---------------- */
    if (flat.startsWith('SELECT o.id FROM orders o JOIN trip_stop_orders tso')) {
      return done([]);
    }
    if (flat.startsWith('SELECT o.erp_folio FROM trip_stop_orders tso')) {
      return done([]);
    }
    if (flat.startsWith('SELECT id, trip_number, unit_id, status, started_at, closed_at FROM trips')) {
      const trip = state.trips.find((row) => row.id === String(params[0]));
      return done(trip ? [{ ...trip }] : []);
    }
    if (flat.startsWith('SELECT id, unit_id, status, started_at, closed_at FROM trips')) {
      const trip = state.trips.find((row) => row.id === String(params[0]));
      return done(
        trip
          ? [
              {
                id: trip.id,
                unit_id: trip.unit_id,
                status: trip.status,
                started_at: trip.started_at,
                closed_at: trip.closed_at,
              },
            ]
          : [],
      );
    }
    if (flat.startsWith("UPDATE trips SET status = 'cerrado'")) {
      const trip = state.trips.find((row) => row.id === String(params[0]));
      if (!trip) return done([], 0);
      trip.status = 'cerrado';
      trip.closed_at =
        params[1] instanceof Date ? params[1] : new Date(String(params[1]));
      trip.closed_by = null;
      trip.close_source = String(params[3]);
      state.writes.push('close');
      return done([], 1);
    }
    if (flat.startsWith('INSERT INTO dispatch_events')) {
      state.events.push(params);
      return done([]);
    }
    if (flat.startsWith('SELECT verdict, coverage_ratio, threshold, rule_version, frozen_at')) {
      return done([]);
    }
    if (flat.startsWith('SELECT EXISTS (SELECT 1 FROM trip_planned_routes')) {
      return done([{ has_route: true }]);
    }
    if (flat.startsWith('SELECT source, origin_time, lat, lng, valid FROM telemetry_points')) {
      return done([]);
    }
    if (flat.startsWith('INSERT INTO trip_verdicts')) {
      state.writes.push('verdict');
      return done([
        {
          verdict: String(params[1]),
          coverage_ratio: params[2],
          threshold: Number(params[3]),
          rule_version: Number(params[4]),
          frozen_at: null,
        },
      ]);
    }

    /* ---------------- alertas ---------------- */
    if (flat.startsWith("SELECT id FROM alerts WHERE status = 'activa'")) {
      const exact = flat.includes('dedupe_key = $1') ? String(params[0]) : null;
      const prefix = flat.includes('dedupe_key LIKE $1')
        ? String(params[0]).replace(/%$/, '')
        : null;
      return done(
        state.alerts
          .filter((row) => {
            if (row.status !== 'activa') return false;
            if (exact !== null && row.dedupe_key === exact) return true;
            return prefix !== null && row.dedupe_key.startsWith(prefix);
          })
          .map((row) => ({ id: row.id })),
      );
    }
    if (flat.startsWith("UPDATE alerts SET status = 'resuelta'")) {
      const ids = new Set((params[0] as string[]).map((id) => String(id)));
      const resolved: Array<{ id: string }> = [];
      for (const row of state.alerts) {
        if (row.status !== 'activa' || !ids.has(row.id)) continue;
        row.status = 'resuelta';
        resolved.push({ id: row.id });
      }
      state.writes.push('resolve-alert');
      return done(resolved);
    }
    if (flat.startsWith('INSERT INTO alerts')) {
      const record: AlertRecord = {
        id: `alert-${state.alerts.length + 1}`,
        type: String(params[0]),
        status: 'activa',
        unit_id: String(params[1]),
        trip_id: params[2] === null ? null : String(params[2]),
        origin_time: new Date(String(params[4])),
        dedupe_key: String(params[5]),
        detail: JSON.parse(String(params[6])) as Record<string, unknown>,
        seq: Number(params[7] ?? 0),
      };
      if (active(record.dedupe_key)) return done([], 0);
      state.alerts.push(record);
      state.writes.push('open-alert');
      return done([{ id: record.id }]);
    }
    if (flat.startsWith('UPDATE telemetry_stream_seq')) {
      state.seq += 1;
      return done([{ last_seq: state.seq }]);
    }
    if (flat.startsWith('SELECT last_seq FROM telemetry_stream_seq')) {
      return done([{ last_seq: state.seq }]);
    }

    throw new Error(`Unhandled closing job query: ${flat}`);
  };

  return Object.assign(state, {
    query,
    release() {
      // sin recursos que liberar
    },
  });
}

type Pool = { connect(): Promise<ReturnType<typeof createFake>> };

function poolOf(fake: ReturnType<typeof createFake>): Pool {
  return { connect: async () => fake };
}

function unclosedAlert(): AlertRecord {
  return {
    id: 'alert-viaje',
    type: 'viaje_sin_cerrar',
    status: 'activa',
    unit_id: UNIT,
    trip_id: TRIP,
    origin_time: NOW,
    dedupe_key: `viaje_sin_cerrar:${TRIP}`,
    detail: { lateMinutes: 130, reporting: false },
    seq: 1,
  };
}

describe('runPendingCloseCheck — cierre automático perdido (E05-REQ-51)', () => {
  /** Viaje de cuatro horas: arranca en el pasado y la entrada ya ocurrió. */
  const startedAt = new Date(Date.now() - 4 * 3_600_000);
  const entered = new Date(Date.now() - 20 * 60_000);

  function enCursoTrip(): TripState {
    return {
      id: TRIP,
      trip_number: 7,
      unit_id: UNIT,
      status: 'en_curso',
      started_at: startedAt,
      closed_at: null,
    };
  }

  it('cierra el viaje con la hora de la entrada y sin bitácora', async () => {
    const exit = new Date(startedAt.getTime() + 60_000);
    const fake = createFake({
      trips: [enCursoTrip()],
      pendingClose: { originTime: entered, startedAt },
      exits: [{ at: exit, unitId: UNIT }],
    });
    const logs: Array<Record<string, unknown>> = [];

    const result = await runPendingCloseCheck({
      pool: poolOf(fake),
      now: NOW,
      log: (event) => logs.push(event),
    });

    expect(result).toMatchObject({
      candidates: 1,
      closed: 1,
      skippedNoExit: 0,
      failed: 0,
      skipped: false,
    });
    // Los tres parámetros del predicado: la unidad y la ventana inclusiva
    // [started_at − 1 s, entrada]. `to` es la entrada del candidato, nunca `now`.
    expect(fake.exitChecks).toHaveLength(1);
    expect(fake.exitChecks[0]).toEqual({
      unitId: UNIT,
      from: new Date(startedAt.getTime() - 1_000),
      to: entered,
    });
    // INV-5: el cierre enlaza la salida que lo justificó.
    expect(logs).toContainEqual({
      event: 'telemetry_pending_close_closed',
      tripId: TRIP,
      unitId: UNIT,
      closedAt: entered.toISOString(),
      exitId: 'exit',
      exitOriginTime: exit.toISOString(),
    });
    expect(fake.trips[0]).toMatchObject({
      status: 'cerrado',
      closed_at: entered,
      closed_by: null,
      close_source: 'automatico',
    });
    expect(fake.events).toHaveLength(0);
    expect(fake.writes).toContain('verdict');
    expect(fake.writes).toContain('unlock');
  });

  it('A1: no cierra con un pedido sin entrega y mantiene cierre_sugerido', async () => {
    const exit = new Date(startedAt.getTime() + 60_000);
    const fake = createFake({
      trips: [enCursoTrip()],
      pendingClose: { originTime: entered, startedAt },
      exits: [{ at: exit, unitId: UNIT }],
      openOrders: 1,
    });
    const logs: Array<Record<string, unknown>> = [];

    const result = await runPendingCloseCheck({
      pool: poolOf(fake),
      now: NOW,
      log: (event) => logs.push(event),
    });

    expect(result).toMatchObject({
      candidates: 1,
      closed: 0,
      skippedTrips: 1,
      failed: 0,
    });
    expect(fake.trips[0]).toMatchObject({ status: 'en_curso', closed_at: null });
    expect(fake.writes).not.toContain('close');
    expect(fake.writes).not.toContain('verdict');
    expect(fake.alerts.filter((row) => row.type === 'cierre_sugerido')).toHaveLength(1);
    expect(logs).toContainEqual(
      expect.objectContaining({
        event: 'telemetry_pending_close_skipped',
        tripId: TRIP,
        reason: 'incomplete_delivery',
      }),
    );
  });

  it('no cierra ni juzga cuando la unidad nunca salió del corralón (REQ-01, REQ-02)', async () => {
    // El viaje arrancó a mano con el camión todavía en el patio: la entrada está
    // en la compuerta pero no hay salida que probar.
    const fake = createFake({
      trips: [enCursoTrip()],
      pendingClose: { originTime: entered, startedAt },
    });
    const logs: Array<Record<string, unknown>> = [];

    const result = await runPendingCloseCheck({
      pool: poolOf(fake),
      now: NOW,
      log: (event) => logs.push(event),
    });

    expect(result).toMatchObject({
      candidates: 1,
      closed: 0,
      skippedNoExit: 1,
      skippedTrips: 0,
      failed: 0,
    });
    expect(fake.trips[0]).toMatchObject({ status: 'en_curso', closed_at: null });
    expect(fake.writes).not.toContain('close');
    expect(fake.writes).not.toContain('verdict');
    expect(fake.events).toHaveLength(0);
    // El salto se registra y el trabajo sigue con el siguiente viaje.
    expect(logs).toContainEqual({
      event: 'telemetry_pending_close_skipped',
      tripId: TRIP,
      unitId: UNIT,
      reason: 'no_exit',
    });
  });

  it('cierra con la salida anterior al arranque si no hay entrada intermedia (REQ-01)', async () => {
    // Arranque manual tardío: la unidad ya estaba fuera del patio cuando el
    // viaje arrancó. La ausencia vigente —esa salida sin una `entrada` después—
    // sí prueba el regreso, así que el viaje cierra con la hora de la entrada.
    const exit = new Date(startedAt.getTime() - 15 * 60_000);
    const fake = createFake({
      trips: [enCursoTrip()],
      pendingClose: { originTime: entered, startedAt },
      exits: [{ at: exit, unitId: UNIT }],
    });
    const logs: Array<Record<string, unknown>> = [];

    const result = await runPendingCloseCheck({
      pool: poolOf(fake),
      now: NOW,
      log: (event) => logs.push(event),
    });

    expect(result).toMatchObject({
      candidates: 1,
      closed: 1,
      skippedNoExit: 0,
      skippedTrips: 0,
    });
    expect(fake.exitChecks[0]).toEqual({
      unitId: UNIT,
      from: new Date(startedAt.getTime() - 1_000),
      to: entered,
    });
    // El borde superior de la ausencia viaja como cuarto parámetro: el arranque
    // más la tolerancia de reloj, no el reloj del trabajo.
    expect(fake.exitStartBounds).toEqual([new Date(startedAt.getTime() + 1_000)]);
    // INV-5: la evidencia enlazada es la salida que abrió la ausencia.
    expect(logs).toContainEqual({
      event: 'telemetry_pending_close_closed',
      tripId: TRIP,
      unitId: UNIT,
      closedAt: entered.toISOString(),
      exitId: 'exit',
      exitOriginTime: exit.toISOString(),
    });
    expect(fake.trips[0]).toMatchObject({
      status: 'cerrado',
      closed_at: entered,
      close_source: 'automatico',
    });
    expect(fake.writes).toContain('verdict');
  });

  it('no cierra con la salida del viaje anterior y su entrada intermedia (REQ-02)', async () => {
    // La unidad volvió al patio antes del arranque: la `entrada` intermedia
    // prueba que estaba dentro, así que esa salida no explica su ausencia y el
    // viaje no se cierra ni se juzga.
    const fake = createFake({
      trips: [enCursoTrip()],
      pendingClose: { originTime: entered, startedAt },
      exits: [{ at: new Date(startedAt.getTime() - 15 * 60_000), unitId: UNIT }],
      entries: [{ at: new Date(startedAt.getTime() - 10 * 60_000), unitId: UNIT }],
    });
    const logs: Array<Record<string, unknown>> = [];

    const result = await runPendingCloseCheck({
      pool: poolOf(fake),
      now: NOW,
      log: (event) => logs.push(event),
    });

    expect(result).toMatchObject({
      candidates: 1,
      closed: 0,
      skippedNoExit: 1,
      skippedTrips: 0,
    });
    expect(fake.trips[0]).toMatchObject({ status: 'en_curso', closed_at: null });
    expect(fake.writes).not.toContain('close');
    expect(fake.writes).not.toContain('verdict');
    expect(logs).toContainEqual({
      event: 'telemetry_pending_close_skipped',
      tripId: TRIP,
      unitId: UNIT,
      reason: 'no_exit',
    });
  });

  it('bloquea la ausencia si la entrada se completó dentro de la histéresis (REQ-01, REQ-03)', async () => {
    // La unidad volvió dos minutos antes del arranque y la fila `entrada` se
    // completó tres minutos después: sin la ventana de histéresis quedaría fuera
    // y la salida vieja pasaría como evidencia.
    const fake = createFake({
      trips: [enCursoTrip()],
      pendingClose: { originTime: entered, startedAt },
      exits: [{ at: new Date(startedAt.getTime() - 10 * 60_000), unitId: UNIT }],
      entries: [{ at: new Date(startedAt.getTime() + 3 * 60_000), unitId: UNIT }],
    });
    const logs: Array<Record<string, unknown>> = [];

    const result = await runPendingCloseCheck({
      pool: poolOf(fake),
      now: NOW,
      log: (event) => logs.push(event),
    });

    expect(result).toMatchObject({
      candidates: 1,
      closed: 0,
      skippedNoExit: 1,
      skippedTrips: 0,
    });
    // La ventana de la entrada intermedia viaja como quinto parámetro: la
    // histéresis después del arranque, no el segundo de la tolerancia.
    expect(fake.exitEntryBounds).toEqual([new Date(startedAt.getTime() + 5 * 60_000)]);
    expect(fake.trips[0]).toMatchObject({ status: 'en_curso', closed_at: null });
    expect(fake.writes).not.toContain('close');
    expect(fake.writes).not.toContain('verdict');
    expect(logs).toContainEqual({
      event: 'telemetry_pending_close_skipped',
      tripId: TRIP,
      unitId: UNIT,
      reason: 'no_exit',
    });
  });

  it('usa la salida nueva y no la del viaje anterior (REQ-01, REQ-02)', async () => {
    const oldExit = new Date(startedAt.getTime() - 15 * 60_000);
    const newExit = new Date(startedAt.getTime() - 3 * 60_000);
    const fake = createFake({
      trips: [enCursoTrip()],
      pendingClose: { originTime: entered, startedAt },
      exits: [
        { at: oldExit, unitId: UNIT },
        { at: newExit, unitId: UNIT },
      ],
      entries: [{ at: new Date(startedAt.getTime() - 10 * 60_000), unitId: UNIT }],
    });
    const logs: Array<Record<string, unknown>> = [];

    const result = await runPendingCloseCheck({
      pool: poolOf(fake),
      now: NOW,
      log: (event) => logs.push(event),
    });

    expect(result).toMatchObject({ candidates: 1, closed: 1, skippedNoExit: 0 });
    expect(logs).toContainEqual({
      event: 'telemetry_pending_close_closed',
      tripId: TRIP,
      unitId: UNIT,
      closedAt: entered.toISOString(),
      exitId: 'exit',
      exitOriginTime: newExit.toISOString(),
    });
  });

  it('no cierra con una salida posterior a la entrada juzgada (REQ-01)', async () => {
    const entry = new Date(startedAt.getTime() + 3_600_000);
    const fake = createFake({
      trips: [enCursoTrip()],
      pendingClose: { originTime: entry, startedAt },
      // La unidad volvió a salir después de la entrada: esa salida no explica
      // el regreso que se está juzgando, así que la ventana no la acepta.
      exits: [{ at: new Date(entry.getTime() + 30 * 60_000), unitId: UNIT }],
    });

    const result = await runPendingCloseCheck({ pool: poolOf(fake), now: NOW });

    expect(result).toMatchObject({
      candidates: 1,
      closed: 0,
      skippedNoExit: 1,
      skippedTrips: 0,
    });
    expect(fake.exitChecks[0]).toEqual({
      unitId: UNIT,
      from: new Date(startedAt.getTime() - 1_000),
      to: entry,
    });
    expect(fake.trips[0]).toMatchObject({ status: 'en_curso', closed_at: null });
    expect(fake.writes).not.toContain('close');
  });

  it('salta el viaje sin salida y sigue con el siguiente (REQ-02)', async () => {
    const exit = new Date(startedAt.getTime() + 60_000);
    const otherEntry = new Date(entered.getTime() + 60_000);
    const fake = createFake({
      trips: [
        enCursoTrip(),
        {
          id: OTHER_TRIP,
          trip_number: 8,
          unit_id: OTHER_UNIT,
          status: 'en_curso',
          started_at: startedAt,
          closed_at: null,
        },
      ],
      // El viaje sin salida va primero: su salto no puede detener la corrida.
      pendingClose: [
        { tripId: TRIP, unitId: UNIT, originTime: entered, startedAt },
        { tripId: OTHER_TRIP, unitId: OTHER_UNIT, originTime: otherEntry, startedAt },
      ],
      exits: [{ at: exit, unitId: OTHER_UNIT }],
    });
    const logs: Array<Record<string, unknown>> = [];

    const result = await runPendingCloseCheck({
      pool: poolOf(fake),
      now: NOW,
      log: (event) => logs.push(event),
    });

    expect(result).toMatchObject({
      candidates: 2,
      closed: 1,
      skippedNoExit: 1,
      skippedTrips: 0,
      failed: 0,
    });
    expect(fake.trips[0]).toMatchObject({ status: 'en_curso', closed_at: null });
    expect(fake.trips[1]).toMatchObject({ status: 'cerrado', closed_at: otherEntry });
    expect(logs).toContainEqual({
      event: 'telemetry_pending_close_skipped',
      tripId: TRIP,
      unitId: UNIT,
      reason: 'no_exit',
    });
  });

  it('reporta el estado real del viaje que no está en curso', async () => {
    const fake = createFake({
      trips: [{ ...enCursoTrip(), status: 'asignado' }],
      pendingClose: { originTime: entered, startedAt },
    });
    const logs: Array<Record<string, unknown>> = [];

    const result = await runPendingCloseCheck({
      pool: poolOf(fake),
      now: NOW,
      log: (event) => logs.push(event),
    });

    expect(result).toMatchObject({
      candidates: 1,
      closed: 0,
      skippedNoExit: 0,
      skippedTrips: 1,
    });
    // No se consulta el predicado: `closeTrip` es quien reporta el estado.
    expect(fake.exitChecks).toHaveLength(0);
    expect(logs).toContainEqual({
      event: 'telemetry_pending_close_skipped',
      tripId: TRIP,
      unitId: UNIT,
      reason: 'not_in_progress',
    });
    expect(fake.writes).not.toContain('close');
  });

  it('no cierra si el viaje arranca entre la consulta y el cierre (REQ-02)', async () => {
    // La consulta de candidatos lo vio `asignado`; la relectura bloqueada ya lo
    // ve `en_curso` sin salida registrada. Decide la relectura, no el snapshot.
    const fake = createFake({
      trips: [enCursoTrip()],
      pendingClose: { originTime: entered, startedAt, status: 'asignado' },
    });
    const logs: Array<Record<string, unknown>> = [];

    const result = await runPendingCloseCheck({
      pool: poolOf(fake),
      now: NOW,
      log: (event) => logs.push(event),
    });

    expect(result).toMatchObject({
      candidates: 1,
      closed: 0,
      skippedNoExit: 1,
      skippedTrips: 0,
    });
    expect(fake.exitChecks[0]).toEqual({
      unitId: UNIT,
      from: new Date(startedAt.getTime() - 1_000),
      to: entered,
    });
    expect(fake.trips[0]).toMatchObject({ status: 'en_curso', closed_at: null });
    expect(fake.writes).not.toContain('close');
    expect(fake.writes).not.toContain('verdict');
    expect(logs).toContainEqual({
      event: 'telemetry_pending_close_skipped',
      tripId: TRIP,
      unitId: UNIT,
      reason: 'no_exit',
    });
  });

  it('acepta una salida 500 ms antes del arranque por la tolerancia', async () => {
    const exit = new Date(startedAt.getTime() - 500);
    const fake = createFake({
      trips: [enCursoTrip()],
      pendingClose: { originTime: entered, startedAt },
      exits: [{ at: exit, unitId: UNIT }],
    });

    const result = await runPendingCloseCheck({ pool: poolOf(fake), now: NOW });

    expect(result).toMatchObject({ candidates: 1, closed: 1, skippedNoExit: 0 });
    expect(fake.trips[0]).toMatchObject({ status: 'cerrado', closed_at: entered });
  });

  it('no hace nada sin candidatos', async () => {
    const fake = createFake();

    const result = await runPendingCloseCheck({ pool: poolOf(fake), now: NOW });

    expect(result).toMatchObject({ candidates: 0, closed: 0 });
    expect(fake.writes).not.toContain('close');
  });

  it('se retira cuando otro proceso tiene el advisory lock', async () => {
    const fake = createFake({
      locked: false,
      pendingClose: { originTime: entered, startedAt },
      exits: [{ at: new Date(startedAt.getTime() + 60_000), unitId: UNIT }],
    });

    const result = await runPendingCloseCheck({ pool: poolOf(fake), now: NOW });

    expect(result.skipped).toBe(true);
    expect(fake.writes).toHaveLength(0);
  });
});

describe('runUnclosedTripCheck — el viaje que no vuelve (E05-REQ-54)', () => {
  it('abre viaje_sin_cerrar con los minutos de retraso y si sigue reportando', async () => {
    const plannedReturnAt = new Date('2026-12-14T09:00:00.000Z');
    const fake = createFake({
      unclosed: [
        {
          trip_id: TRIP,
          unit_id: UNIT,
          planned_return_at: plannedReturnAt,
          late_minutes: 60,
          reporting: false,
        },
      ],
    });

    const result = await runUnclosedTripCheck({ pool: poolOf(fake), now: NOW });

    expect(result).toMatchObject({ candidates: 1, opened: 1 });
    const alert = fake.alerts.find((row) => row.type === 'viaje_sin_cerrar')!;
    expect(alert).toMatchObject({
      status: 'activa',
      trip_id: TRIP,
      dedupe_key: `viaje_sin_cerrar:${TRIP}`,
      // La hora del hecho es el vencimiento del plazo, no el reloj del chequeo.
      origin_time: new Date(plannedReturnAt.getTime() + 2 * 3_600_000),
    });
    expect(alert.detail).toMatchObject({ lateMinutes: 60, reporting: false });
  });

  it('no duplica el aviso si ya existe para el viaje', async () => {
    const fake = createFake({
      unclosed: [
        {
          trip_id: TRIP,
          unit_id: UNIT,
          planned_return_at: new Date('2026-12-14T09:00:00.000Z'),
          late_minutes: 60,
          reporting: true,
        },
      ],
      alerts: [unclosedAlert()],
    });

    const result = await runUnclosedTripCheck({ pool: poolOf(fake), now: NOW });

    expect(result.opened).toBe(0);
    expect(fake.alerts.filter((row) => row.type === 'viaje_sin_cerrar')).toHaveLength(1);
  });
});

describe('runOpenShipmentsCheck — la evidencia tardía (E05-REQ-55)', () => {
  it('resuelve el aviso cuando todas las paradas de entrega tienen evidencia', async () => {
    const fake = createFake({
      openShipmentAlerts: [
        {
          ...unclosedAlert(),
          id: 'alert-envios',
          type: 'envios_abiertos',
          dedupe_key: `envios:${TRIP}`,
        },
      ],
    });

    const result = await runOpenShipmentsCheck({ pool: poolOf(fake), now: NOW });

    expect(result).toMatchObject({ candidates: 1, resolved: 1, failed: 0 });
    expect(fake.alerts[0]!.status).toBe('resuelta');
  });

  it('conserva el aviso mientras quede una parada sin evidencia', async () => {
    const fake = createFake({
      openStops: 2,
      openShipmentAlerts: [
        {
          ...unclosedAlert(),
          id: 'alert-envios',
          type: 'envios_abiertos',
          dedupe_key: `envios:${TRIP}`,
        },
      ],
    });

    const result = await runOpenShipmentsCheck({ pool: poolOf(fake), now: NOW });

    expect(result.resolved).toBe(0);
    expect(fake.alerts[0]!.status).toBe('activa');
  });

  it('conserva el aviso mientras quede un pedido no cancelado sin evento', async () => {
    const fake = createFake({
      openOrders: 1,
      openShipmentAlerts: [
        {
          ...unclosedAlert(),
          id: 'alert-envios',
          type: 'envios_abiertos',
          dedupe_key: `envios:${TRIP}`,
        },
      ],
    });

    const result = await runOpenShipmentsCheck({ pool: poolOf(fake), now: NOW });

    expect(result).toMatchObject({ candidates: 1, resolved: 0, failed: 0 });
    expect(fake.alerts[0]!.status).toBe('activa');
  });
});

describe('runVerdictFreezeCheck — la ventana de reconciliación (E05-REQ-59)', () => {
  it('congela solo los veredictos cuya ventana venció', async () => {
    const fake = createFake({
      verdicts: [
        { trip_id: TRIP, verdict: 'completo', closed_at: new Date('2026-12-10T12:00:00.000Z') },
        {
          trip_id: UNIT,
          verdict: 'incompleto',
          closed_at: new Date('2026-12-13T12:00:00.000Z'),
        },
      ],
    });

    const result = await runVerdictFreezeCheck({ pool: poolOf(fake), now: NOW });

    expect(result.frozen).toBe(1);
    expect(fake.writes).toContain('freeze:72');
  });
});
