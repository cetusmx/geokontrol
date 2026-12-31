import { describe, expect, it } from 'vitest';
import { closeTrip, loadOpenDeliveryStops } from '../src/closing.js';

/**
 * `closeTrip`: el único escritor del cierre (`AD-37`, historia 5.5).
 *
 * El doble emula las respuestas y los índices que sostienen la regla: el viaje
 * bloqueado, la evidencia de las paradas y la alerta activa única por
 * `dedupe_key`. La sentencia real —`trips_close_coherent`, el `CHECK` de
 * exclusión y las llaves foráneas— se verifica en la suite de PostgreSQL.
 */

const TRIP = '01960000-0000-7000-8000-000000000001';
const UNIT = '01960000-0000-7000-8000-000000000002';
const USER = '01960000-0000-7000-8000-000000000003';
const STOP_1 = '01960000-0000-7000-8000-000000000004';
const STOP_2 = '01960000-0000-7000-8000-000000000005';
const ORDER_1 = '01960000-0000-7000-8000-000000000006';
const ORDER_2 = '01960000-0000-7000-8000-000000000007';

const START = new Date('2026-12-11T20:00:00.000Z');
const at = (minutes: number, from: Date = START): Date =>
  new Date(from.getTime() + minutes * 60_000);

interface TripRecord {
  id: string;
  trip_number: number;
  unit_id: string;
  status: string;
  started_at: Date | null;
  closed_at: Date | null;
}

interface StopRecord {
  id: string;
  sequence: number;
  label: string | null;
  stop_type: string;
  orders: Array<{ id: string; erp_folio: string; status: string }>;
}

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

interface VerdictRecord {
  verdict: string;
  coverage_ratio: number | null;
  threshold: number;
  rule_version: number;
  frozen_at: Date | null;
  evidence: Record<string, unknown>;
}

interface FakeOptions {
  trip?: Partial<TripRecord>;
  stops?: StopRecord[];
  visitedStops?: string[];
  /** Pedidos con evento de entrega; por defecto todos, para cierres completos. */
  deliveryEvents?: string[];
  alerts?: AlertRecord[];
  points?: Array<{ source: string; origin_time: Date; lat: number; lng: number; valid: boolean }>;
  hasRoute?: boolean;
  corralonEntries?: Date[];
}

function createFake(options: FakeOptions = {}) {
  const defaultStops: StopRecord[] = [
    {
      id: STOP_1,
      sequence: 1,
      label: 'Parada 1',
      stop_type: 'entrega',
      orders: [{ id: ORDER_1, erp_folio: 'A-1', status: 'asignado' }],
    },
    {
      id: STOP_2,
      sequence: 2,
      label: 'Parada 2',
      stop_type: 'entrega',
      orders: [{ id: ORDER_2, erp_folio: 'A-2', status: 'asignado' }],
    },
  ];
  const allOrders = (options.stops ?? defaultStops).flatMap((stop) =>
    stop.orders.map((order) => order.id),
  );
  const state = {
    trip: {
      id: TRIP,
      trip_number: 7,
      unit_id: UNIT,
      status: 'en_curso',
      started_at: START,
      closed_at: null as Date | null,
      ...options.trip,
    } as TripRecord,
    stops: options.stops ?? defaultStops,
    visited: new Set(options.visitedStops ?? []),
    deliveryEvents: new Set(options.deliveryEvents ?? allOrders),
    corralonEntries: [...(options.corralonEntries ?? [])],
    alerts: [...(options.alerts ?? [])],
    points: options.points ?? [],
    hasRoute: options.hasRoute ?? true,
    events: [] as Array<Record<string, unknown>>,
    seq: 0,
    verdict: null as VerdictRecord | null,
  };

  const active = (key: string) =>
    state.alerts.some((row) => row.status === 'activa' && row.dedupe_key === key);

  const query = async <T = Record<string, unknown>>(
    sql: string,
    params: unknown[] = [],
  ): Promise<{ rows: T[]; rowCount: number | null }> => {
    const flat = sql.replace(/\s+/g, ' ').trim();
    const done = (rows: unknown[]) => ({ rows: rows as T[], rowCount: rows.length });

    if (flat.startsWith('SELECT id, trip_number, unit_id, status, started_at, closed_at')) {
      return done(state.trip.id === String(params[0]) ? [{ ...state.trip }] : []);
    }
    // Lectura del veredicto: el juicio vuelve a leer el viaje sin bloquearlo.
    if (flat.startsWith('SELECT id, unit_id, status, started_at, closed_at FROM trips')) {
      return done(
        state.trip.id === String(params[0])
          ? [
              {
                id: state.trip.id,
                unit_id: state.trip.unit_id,
                status: state.trip.status,
                started_at: state.trip.started_at,
                closed_at: state.trip.closed_at,
              },
            ]
          : [],
      );
    }
    if (flat.startsWith('UPDATE trips SET status = \'cerrado\'')) {
      state.trip.status = 'cerrado';
      state.trip.closed_at = new Date(String(params[1]));
      return done([]);
    }
    if (flat.startsWith('SELECT origin_time FROM geofence_events')) {
      const unitId = String(params[0]);
      const after = new Date(String(params[1]));
      const now = new Date(String(params[2]));
      const latest = state.corralonEntries
        .filter(
          (entry) =>
            unitId === state.trip.unit_id &&
            entry.getTime() > after.getTime() &&
            entry.getTime() <= now.getTime(),
        )
        .sort((left, right) => right.getTime() - left.getTime())[0];
      return done(latest ? [{ origin_time: latest }] : []);
    }
    if (flat.startsWith('SELECT s.id, s.sequence, s.label')) {
      const unitId = String(params[1]);
      const open = state.stops.filter(
        (stop) =>
          stop.stop_type === 'entrega' &&
          unitId === state.trip.unit_id &&
          !state.visited.has(stop.id),
      );
      const rows = open.flatMap((stop) =>
        stop.orders.length === 0
          ? [
              {
                id: stop.id,
                sequence: stop.sequence,
                label: stop.label,
                order_id: null,
                erp_folio: null,
                status: null,
              },
            ]
          : stop.orders.map((order) => ({
              id: stop.id,
              sequence: stop.sequence,
              label: stop.label,
              order_id: order.id,
              erp_folio: order.erp_folio,
              status: order.status,
            })),
      );
      return done(rows);
    }
    if (flat.startsWith('SELECT o.id FROM orders o JOIN trip_stop_orders tso')) {
      return done(state.stops.flatMap((stop) => stop.orders.map((order) => ({ id: order.id }))).sort());
    }
    if (flat.startsWith('SELECT o.erp_folio FROM trip_stop_orders tso')) {
      return done(
        state.stops
          .flatMap((stop) => stop.orders)
          .filter((order) => order.status === 'cancelacion_solicitada')
          .map((order) => ({ erp_folio: order.erp_folio }))
          .sort((left, right) => left.erp_folio.localeCompare(right.erp_folio)),
      );
    }
    if (flat.startsWith('SELECT o.id AS order_id, o.erp_folio, o.status FROM trip_stop_orders tso')) {
      return done(
        state.stops
          .flatMap((stop) => stop.orders)
          .filter(
            (order) => order.status !== 'cancelado' && !state.deliveryEvents.has(order.id),
          )
          .map((order) => ({
            order_id: order.id,
            erp_folio: order.erp_folio,
            status: order.status,
          }))
          .sort(
            (left, right) =>
              left.erp_folio.localeCompare(right.erp_folio) ||
              left.order_id.localeCompare(right.order_id),
          ),
      );
    }
    if (flat.startsWith('INSERT INTO dispatch_events')) {
      state.events.push({
        tripId: params[0],
        eventType: 'trip_closed',
        payload: JSON.parse(String(params[1])) as Record<string, unknown>,
        authorId: params[2],
      });
      return done([]);
    }
    if (flat.startsWith('SELECT id FROM alerts WHERE status = \'activa\'')) {
      const exactKey = flat.includes('dedupe_key = $1') ? String(params[0]) : null;
      const prefixParam = flat.includes('dedupe_key LIKE $1') ? String(params[0]) : null;
      const prefix = prefixParam === null ? null : prefixParam.replace(/%$/, '');
      return done(
        state.alerts
          .filter((row) => {
            if (row.status !== 'activa') return false;
            if (exactKey !== null && row.dedupe_key === exactKey) return true;
            return prefix !== null && row.dedupe_key.startsWith(prefix);
          })
          .map((row) => ({ id: row.id })),
      );
    }
    if (flat.startsWith('UPDATE alerts SET status = \'resuelta\'')) {
      const ids = new Set((params[0] as string[]).map((id) => String(id)));
      const resolved: Array<{ id: string }> = [];
      for (const row of state.alerts) {
        if (row.status !== 'activa' || !ids.has(row.id)) continue;
        row.status = 'resuelta';
        row.seq = Number(params[2]);
        resolved.push({ id: row.id });
      }
      return done(resolved);
    }
    if (flat.startsWith('INSERT INTO alerts')) {
      state.seq += 1;
      const record: AlertRecord = {
        id: `alert-${state.alerts.length + 1}`,
        type: String(params[0]),
        status: 'activa',
        unit_id: String(params[1]),
        trip_id: params[2] === null ? null : String(params[2]),
        origin_time: new Date(String(params[4])),
        dedupe_key: String(params[5]),
        detail: JSON.parse(String(params[6])) as Record<string, unknown>,
        seq: state.seq,
      };
      if (active(record.dedupe_key)) return done([]);
      state.alerts.push(record);
      return done([{ id: record.id }]);
    }
    if (flat.startsWith('UPDATE telemetry_stream_seq')) {
      state.seq += 1;
      return done([{ last_seq: state.seq }]);
    }
    /* Veredicto (evaluateTripVerdict) */
    if (flat.startsWith('SELECT verdict, coverage_ratio, threshold, rule_version, frozen_at')) {
      return done(state.verdict === null ? [] : [{ ...state.verdict }]);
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
    if (flat.startsWith('SELECT EXISTS (SELECT 1 FROM trip_planned_routes')) {
      return done([{ has_route: state.hasRoute }]);
    }
    if (flat.startsWith('SELECT source, origin_time, lat, lng, valid FROM telemetry_points')) {
      return done(state.points);
    }
    if (flat.startsWith('INSERT INTO trip_verdicts')) {
      const isExclusion = flat.includes('excluded_by, exclusion_reason');
      state.verdict = isExclusion
        ? {
            verdict: 'excluido',
            coverage_ratio: null,
            threshold: Number(params[1]),
            rule_version: Number(params[2]),
            frozen_at: new Date(String(params[4])),
            evidence: JSON.parse(String(params[3])) as Record<string, unknown>,
          }
        : {
            verdict: String(params[1]),
            coverage_ratio: params[2] === null ? null : Number(params[2]),
            threshold: Number(params[3]),
            rule_version: Number(params[4]),
            frozen_at: null,
            evidence: JSON.parse(String(params[5])) as Record<string, unknown>,
          };
      return done([{ ...state.verdict }]);
    }

    throw new Error(`Unhandled closing query: ${flat}`);
  };

  return Object.assign(state, { query });
}

type Fake = ReturnType<typeof createFake>;

function suggestion(overrides: Partial<AlertRecord> = {}): AlertRecord {
  return {
    id: 'alert-sugerido',
    type: 'cierre_sugerido',
    status: 'activa',
    unit_id: UNIT,
    trip_id: TRIP,
    origin_time: at(100),
    dedupe_key: `cierre_sugerido:${TRIP}`,
    detail: {},
    seq: 1,
    ...overrides,
  };
}

describe('closeTrip — cierre manual (E05-REQ-48)', () => {
  it('guarda autor, hora, fuente y la bitácora con el motivo', async () => {
    const fake = createFake({ visitedStops: [STOP_1, STOP_2] });

    const result = await closeTrip(fake, {
      tripId: TRIP,
      closeSource: 'manual',
      closedAt: at(120),
      closedBy: USER,
      reason: 'Regreso al patio',
      now: at(130),
    });

    expect(result).toMatchObject({
      closed: true,
      closeSource: 'manual',
      closedBy: USER,
      skippedReason: null,
    });
    expect(fake.trip).toMatchObject({ status: 'cerrado', closed_at: at(120) });
    expect(fake.events).toHaveLength(1);
    expect(fake.events[0]).toMatchObject({
      tripId: TRIP,
      eventType: 'trip_closed',
      authorId: USER,
    });
    expect((fake.events[0]!.payload as Record<string, unknown>).reason).toBe('Regreso al patio');
    // Sin entregas abiertas no hay aviso.
    expect(result.openStops).toEqual([]);
    expect(result.alertId).toBeNull();
  });

  it('sin hora explícita usa la última entrada al corralón posterior al arranque (REQ-01)', async () => {
    const fake = createFake({
      visitedStops: [STOP_1, STOP_2],
      corralonEntries: [at(-5), at(80), at(110), at(200)],
    });

    const result = await closeTrip(fake, {
      tripId: TRIP,
      closeSource: 'manual',
      closedBy: USER,
      now: at(130),
    });

    expect(result.closedAt).toEqual(at(110));
    expect(fake.trip.closed_at).toEqual(at(110));
  });

  it('sin entradas posteriores al arranque usa la hora del cierre (REQ-01)', async () => {
    const fake = createFake({ corralonEntries: [at(-5)] });

    const result = await closeTrip(fake, {
      tripId: TRIP,
      closeSource: 'manual',
      closedBy: USER,
      now: at(130),
    });

    expect(result.closedAt).toEqual(at(130));
    expect(fake.trip.closed_at).toEqual(at(130));
  });

  it('la hora explícita manda aunque haya una entrada al corralón (REQ-02)', async () => {
    const fake = createFake({ corralonEntries: [at(80)] });

    const result = await closeTrip(fake, {
      tripId: TRIP,
      closeSource: 'manual',
      closedAt: at(100),
      closedBy: USER,
      now: at(130),
    });

    expect(result.closedAt).toEqual(at(100));
    expect(fake.trip.closed_at).toEqual(at(100));
  });

  it('rechaza una hora anterior a la salida con el campo en el sobre (E05-REQ-50)', async () => {
    const fake = createFake();

    await expect(
      closeTrip(fake, {
        tripId: TRIP,
        closeSource: 'manual',
        closedAt: at(-10),
        closedBy: USER,
        now: at(130),
      }),
    ).rejects.toMatchObject({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      fields: { closedAt: expect.any(Array) },
    });
    expect(fake.trip.status).toBe('en_curso');
  });

  it('rechaza una hora futura con el campo en el sobre (E05-REQ-50)', async () => {
    const fake = createFake();

    await expect(
      closeTrip(fake, {
        tripId: TRIP,
        closeSource: 'manual',
        closedAt: at(200),
        closedBy: USER,
        now: at(130),
      }),
    ).rejects.toMatchObject({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      fields: { closedAt: expect.any(Array) },
    });
  });

  it('responde 409 TRIP_ALREADY_CLOSED y no toca el viaje', async () => {
    const fake = createFake({
      trip: { status: 'cerrado', closed_at: at(120) },
    });

    await expect(
      closeTrip(fake, { tripId: TRIP, closeSource: 'manual', closedBy: USER, now: at(130) }),
    ).rejects.toMatchObject({ statusCode: 409, code: 'TRIP_ALREADY_CLOSED' });
  });

  it('responde 409 TRIP_NOT_CLOSABLE con un viaje asignado', async () => {
    const fake = createFake({
      trip: { status: 'asignado', started_at: null },
    });

    await expect(
      closeTrip(fake, { tripId: TRIP, closeSource: 'manual', closedBy: USER, now: at(130) }),
    ).rejects.toMatchObject({ statusCode: 409, code: 'TRIP_NOT_CLOSABLE' });
    expect(fake.trip.status).toBe('asignado');
  });

  it('responde 404 TRIP_NOT_FOUND', async () => {
    const fake = createFake();

    await expect(
      closeTrip(fake, { tripId: UNIT, closeSource: 'manual', closedBy: USER }),
    ).rejects.toMatchObject({ statusCode: 404, code: 'TRIP_NOT_FOUND' });
  });

  it('exige autor en el cierre manual: sin él no hay bitácora posible (INV-5)', async () => {
    const fake = createFake();

    await expect(
      closeTrip(fake, { tripId: TRIP, closeSource: 'manual', now: at(130) }),
    ).rejects.toMatchObject({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      fields: { closedBy: expect.any(Array) },
    });
    expect(fake.trip.status).toBe('en_curso');
    expect(fake.events).toHaveLength(0);
  });
});

describe('closeTrip — cierre automático (E05-REQ-51, E05-REQ-52, INV-5)', () => {
  it('fecha con la hora del punto, deja autor nulo y no escribe bitácora', async () => {
    const fake = createFake({ visitedStops: [STOP_1, STOP_2] });

    const result = await closeTrip(fake, {
      tripId: TRIP,
      closeSource: 'automatico',
      closedAt: at(118),
      now: at(200),
    });

    expect(result).toMatchObject({
      closed: true,
      closeSource: 'automatico',
      closedBy: null,
      closedAt: at(118),
    });
    expect(fake.trip).toMatchObject({ status: 'cerrado', closed_at: at(118) });
    // `dispatch_events.author_id` es obligatorio: un acto del sistema no tiene
    // fila. Su rastro son las columnas del viaje y sus `geofence_events`.
    expect(fake.events).toHaveLength(0);
  });

  it('se retira en silencio si el viaje ya está cerrado', async () => {
    const fake = createFake({ trip: { status: 'cerrado', closed_at: at(100) } });

    const result = await closeTrip(fake, {
      tripId: TRIP,
      closeSource: 'automatico',
      closedAt: at(120),
    });

    expect(result).toMatchObject({ closed: false, skippedReason: 'already_closed' });
    expect(fake.trip.closed_at).toEqual(at(100));
  });

  it('no fecha con la hora de un punto futuro y espera a que pase (E05-REQ-52)', async () => {
    const fake = createFake();

    const result = await closeTrip(fake, {
      tripId: TRIP,
      closeSource: 'automatico',
      // El normalizador tolera un reloj adelantado: el cierre no inventa un
      // hecho que todavía no ocurrió.
      closedAt: at(200),
      now: at(130),
    });

    expect(result).toMatchObject({ closed: false, skippedReason: 'future_point' });
    expect(fake.trip.status).toBe('en_curso');
  });

  it('AUTO_INCOMPLETE: no cierra sin evento de entrega y abre cierre_sugerido una vez', async () => {
    const fake = createFake({
      visitedStops: [STOP_1, STOP_2],
      deliveryEvents: [ORDER_1],
    });

    const first = await closeTrip(fake, {
      tripId: TRIP,
      closeSource: 'automatico',
      closedAt: at(118),
      now: at(200),
    });

    expect(first).toMatchObject({
      closed: false,
      skippedReason: 'incomplete_delivery',
      closedAt: null,
      verdict: null,
    });
    expect(first.openOrders).toEqual([
      { orderId: ORDER_2, erpFolio: 'A-2', status: 'asignado' },
    ]);
    expect(fake.trip.status).toBe('en_curso');
    expect(fake.verdict).toBeNull();
    expect(fake.events).toHaveLength(0);
    const suggestions = fake.alerts.filter((row) => row.type === 'cierre_sugerido');
    expect(suggestions).toHaveLength(1);
    expect(suggestions[0]).toMatchObject({
      status: 'activa',
      dedupe_key: `cierre_sugerido:${TRIP}`,
      trip_id: TRIP,
    });
    expect(suggestions[0]!.detail).toMatchObject({
      reason: 'incomplete_delivery',
      openStopCount: 0,
      openOrderCount: 1,
      openOrders: [{ orderId: ORDER_2, erpFolio: 'A-2', status: 'asignado' }],
    });

    // Reintento idempotente: no duplica la sugerencia ni escribe nada.
    const retry = await closeTrip(fake, {
      tripId: TRIP,
      closeSource: 'automatico',
      closedAt: at(118),
      now: at(200),
    });
    expect(retry).toMatchObject({ closed: false, skippedReason: 'incomplete_delivery' });
    expect(retry.alertId).toBeNull();
    expect(fake.alerts.filter((row) => row.type === 'cierre_sugerido')).toHaveLength(1);
    expect(fake.trip.status).toBe('en_curso');
  });

  it('AUTO_INCOMPLETE: no cierra con cancelación solicitada pendiente aunque haya evento', async () => {
    const fake = createFake({
      stops: [
        {
          id: STOP_1,
          sequence: 1,
          label: 'Parada 1',
          stop_type: 'entrega',
          orders: [{ id: ORDER_1, erp_folio: 'A-1', status: 'cancelacion_solicitada' }],
        },
      ],
      visitedStops: [STOP_1],
      deliveryEvents: [ORDER_1],
    });

    const result = await closeTrip(fake, {
      tripId: TRIP,
      closeSource: 'automatico',
      closedAt: at(118),
      now: at(200),
    });

    expect(result).toMatchObject({
      closed: false,
      skippedReason: 'incomplete_delivery',
      verdict: null,
    });
    expect(fake.trip.status).toBe('en_curso');
    expect(fake.alerts.filter((row) => row.type === 'cierre_sugerido')).toHaveLength(1);
    expect(fake.alerts.find((row) => row.type === 'cierre_sugerido')!.detail).toMatchObject({
      reason: 'pending_cancellation',
      pendingCancellations: ['A-1'],
    });
  });

  it('AUTO_INCOMPLETE: tampoco cierra con una parada de entrega sin arribo', async () => {
    const fake = createFake({ visitedStops: [STOP_1], deliveryEvents: [ORDER_1, ORDER_2] });

    const result = await closeTrip(fake, {
      tripId: TRIP,
      closeSource: 'automatico',
      closedAt: at(118),
      now: at(200),
    });

    expect(result).toMatchObject({
      closed: false,
      skippedReason: 'incomplete_delivery',
      verdict: null,
    });
    expect(result.openStops).toHaveLength(1);
    expect(result.openStops[0]!.stopId).toBe(STOP_2);
    expect(fake.trip.status).toBe('en_curso');
    expect(fake.verdict).toBeNull();
    expect(fake.alerts.filter((row) => row.type === 'cierre_sugerido')).toHaveLength(1);
  });

  it('no cierra un viaje que no está en curso ni una entrada anterior al arranque', async () => {
    const assigned = createFake({ trip: { status: 'asignado', started_at: null } });
    expect(
      await closeTrip(assigned, { tripId: TRIP, closeSource: 'automatico', closedAt: at(10) }),
    ).toMatchObject({ closed: false, skippedReason: 'not_in_progress' });

    const early = createFake();
    expect(
      await closeTrip(early, { tripId: TRIP, closeSource: 'automatico', closedAt: at(-30) }),
    ).toMatchObject({ closed: false, skippedReason: 'before_start' });
    expect(early.trip.status).toBe('en_curso');
  });
});

describe('closeTrip — avisos del cierre (E05-REQ-55)', () => {
  it('abre envíos abiertos con paradas y pedidos sin impedir el cierre', async () => {
    const fake = createFake({ visitedStops: [STOP_1] });

    const result = await closeTrip(fake, {
      tripId: TRIP,
      closeSource: 'manual',
      closedAt: at(120),
      closedBy: USER,
      now: at(130),
    });

    expect(result.closed).toBe(true);
    expect(result.openStops).toEqual([
      {
        stopId: STOP_2,
        sequence: 2,
        label: 'Parada 2',
        orders: [{ orderId: ORDER_2, erpFolio: 'A-2', status: 'asignado' }],
      },
    ]);
    const alert = fake.alerts.find((row) => row.type === 'envios_abiertos')!;
    expect(alert).toMatchObject({
      status: 'activa',
      trip_id: TRIP,
      dedupe_key: `envios:${TRIP}`,
      origin_time: at(120),
    });
    expect(alert.detail).toMatchObject({
      stopCount: 1,
      orderCount: 1,
      stops: [{ stopId: STOP_2, sequence: 2, orderIds: [ORDER_2], folios: ['A-2'] }],
    });
  });

  it('resuelve la sugerencia de cierre y el aviso de viaje sin cerrar', async () => {
    const fake = createFake({
      visitedStops: [STOP_1, STOP_2],
      alerts: [
        suggestion(),
        {
          ...suggestion({ id: 'alert-sin-cerrar', type: 'viaje_sin_cerrar' }),
          dedupe_key: `viaje_sin_cerrar:${TRIP}`,
        },
      ],
    });

    await closeTrip(fake, {
      tripId: TRIP,
      closeSource: 'manual',
      closedAt: at(120),
      closedBy: USER,
      now: at(130),
    });

    expect(fake.alerts.map((row) => row.status)).toEqual(['resuelta', 'resuelta']);
  });

  it('MANUAL_OPEN: cierra con pedidos asignado sin evento y abre envíos abiertos', async () => {
    const fake = createFake({
      visitedStops: [STOP_1, STOP_2],
      deliveryEvents: [],
    });

    const result = await closeTrip(fake, {
      tripId: TRIP,
      closeSource: 'manual',
      closedAt: at(120),
      closedBy: USER,
      now: at(130),
    });

    expect(result.closed).toBe(true);
    expect(result.openStops).toEqual([]);
    expect(result.openOrders.map((order) => order.orderId)).toEqual([ORDER_1, ORDER_2]);
    const alert = fake.alerts.find((row) => row.type === 'envios_abiertos')!;
    expect(alert.detail).toMatchObject({
      stopCount: 0,
      orderCount: 2,
      openOrders: [
        { orderId: ORDER_1, erpFolio: 'A-1', status: 'asignado' },
        { orderId: ORDER_2, erpFolio: 'A-2', status: 'asignado' },
      ],
    });
    expect(fake.events[0]!.payload).toMatchObject({
      openOrders: [
        { orderId: ORDER_1, erpFolio: 'A-1', status: 'asignado' },
        { orderId: ORDER_2, erpFolio: 'A-2', status: 'asignado' },
      ],
      openStops: [],
    });
  });

  it('MANUAL_PENDING_CANCEL: valida closedAt/closedBy antes de responder 409 por cancelaciones pendientes', async () => {
    const fake = createFake({
      stops: [
        {
          id: STOP_1,
          sequence: 1,
          label: 'Parada 1',
          stop_type: 'entrega',
          orders: [{ id: ORDER_1, erp_folio: 'A-1', status: 'cancelacion_solicitada' }],
        },
      ],
      visitedStops: [STOP_1],
    });

    await expect(
      closeTrip(fake, {
        tripId: TRIP,
        closeSource: 'manual',
        closedAt: at(-10),
        closedBy: USER,
        now: at(130),
      }),
    ).rejects.toMatchObject({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      fields: { closedAt: expect.any(Array) },
    });
    await expect(
      closeTrip(fake, {
        tripId: TRIP,
        closeSource: 'manual',
        closedAt: at(120),
        now: at(130),
      }),
    ).rejects.toMatchObject({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      fields: { closedBy: expect.any(Array) },
    });
  });

  it('AUTO_INCOMPLETE: cancelacion pendiente conserva tambien huecos de parada y pedido en el detalle', async () => {
    const fake = createFake({
      stops: [
        {
          id: STOP_1,
          sequence: 1,
          label: 'Parada 1',
          stop_type: 'entrega',
          orders: [{ id: ORDER_1, erp_folio: 'A-1', status: 'cancelacion_solicitada' }],
        },
      ],
      visitedStops: [],
      deliveryEvents: [],
    });

    const result = await closeTrip(fake, {
      tripId: TRIP,
      closeSource: 'automatico',
      closedAt: at(118),
      now: at(200),
    });

    expect(result).toMatchObject({ closed: false, skippedReason: 'incomplete_delivery' });
    expect(result.openStops).toHaveLength(1);
    expect(result.openOrders.map((order) => order.orderId)).toEqual([ORDER_1]);
    const suggestion = fake.alerts.find((row) => row.type === 'cierre_sugerido')!;
    expect(suggestion.detail).toMatchObject({
      reason: 'pending_cancellation',
      pendingCancellations: ['A-1'],
      openStopCount: 1,
      openOrderCount: 1,
      openStops: [{ stopId: STOP_1 }],
      openOrders: [{ orderId: ORDER_1, erpFolio: 'A-1', status: 'cancelacion_solicitada' }],
    });
  });

  it('MANUAL_PENDING_CANCEL: rechaza 409 con folios y sin cambios', async () => {
    const fake = createFake({
      stops: [
        {
          id: STOP_1,
          sequence: 1,
          label: 'Parada 1',
          stop_type: 'entrega',
          orders: [
            { id: ORDER_1, erp_folio: 'A-1', status: 'cancelacion_solicitada' },
            { id: ORDER_2, erp_folio: 'A-2', status: 'asignado' },
          ],
        },
      ],
      visitedStops: [STOP_1],
    });

    await expect(
      closeTrip(fake, {
        tripId: TRIP,
        closeSource: 'manual',
        closedAt: at(120),
        closedBy: USER,
        now: at(130),
      }),
    ).rejects.toMatchObject({
      statusCode: 409,
      code: 'TRIP_HAS_PENDING_CANCELLATIONS',
      message: expect.stringMatching(/A-1.*concluir primero/i),
    });
    expect(fake.trip.status).toBe('en_curso');
    expect(fake.events).toHaveLength(0);
    expect(fake.alerts).toHaveLength(0);
  });

  it('no duplica la alerta de envíos abiertos con un cierre repetido', async () => {
    const fake = createFake({ visitedStops: [] });
    await closeTrip(fake, {
      tripId: TRIP,
      closeSource: 'manual',
      closedAt: at(120),
      closedBy: USER,
      now: at(130),
    });
    const first = fake.alerts.filter((row) => row.type === 'envios_abiertos').length;

    await expect(
      closeTrip(fake, {
        tripId: TRIP,
        closeSource: 'manual',
        closedAt: at(121),
        closedBy: USER,
        now: at(130),
      }),
    ).rejects.toMatchObject({ code: 'TRIP_ALREADY_CLOSED' });

    expect(fake.alerts.filter((row) => row.type === 'envios_abiertos')).toHaveLength(first);
  });
});

describe('closeTrip — veredicto en la misma transacción (E05-REQ-56)', () => {
  it('guarda el veredicto al cerrar', async () => {
    const points = Array.from({ length: 10 }, (_, index) => ({
      source: 'localizador',
      origin_time: at(index * 10 + 1),
      lat: 21.1219,
      lng: -101.6824,
      valid: true,
    }));
    const fake = createFake({ visitedStops: [STOP_1, STOP_2], points });

    const result = await closeTrip(fake, {
      tripId: TRIP,
      closeSource: 'manual',
      closedAt: at(100),
      closedBy: USER,
      now: at(130),
    });

    expect(result.verdict).toMatchObject({ verdict: 'completo', ruleVersion: 1 });
    expect(fake.verdict!.verdict).toBe('completo');
  });
});

describe('loadOpenDeliveryStops — evidencia de entrega (INV-4)', () => {
  it('declara solo las paradas de entrega sin entrada, con sus pedidos', async () => {
    const fake = createFake({ visitedStops: [STOP_1] });

    const open = await loadOpenDeliveryStops(fake as unknown as Fake, {
      tripId: TRIP,
      unitId: UNIT,
    });

    expect(open).toHaveLength(1);
    expect(open[0]).toMatchObject({ stopId: STOP_2, sequence: 2 });
  });
});
