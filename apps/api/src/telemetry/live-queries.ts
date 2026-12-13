import {
  DEVICE_REPORTING_WINDOW_MINUTES,
  type AlertList,
  type AlertStatus,
  type DeviceStatus,
  type LivePosition,
  type ReportingStatus,
  type StreamSnapshot,
  type TelemetryAlert,
  type TripLiveStatus,
  type UnitLive,
  type UnitList,
} from '@geokontrol/core';

/**
 * Lecturas del mapa vivo (`AD-4`, `AD-32`, `AD-33`).
 *
 * El mapa nunca lee la tabla histórica: la posición sale de `unit_live_position`
 * y el estado de reporte de `unit_reporting`, que se escribe con todo punto
 * aceptado, de cualquier fuente. El flujo es un lector con cursor sobre las tres
 * proyecciones, no un bus en memoria.
 */

/** Superficie mínima de base: vale un `Pool`, un cliente o un doble. */
export interface LiveQueryable {
  query<T = Record<string, unknown>>(
    text: string,
    values?: unknown[],
  ): Promise<{ rows: T[]; rowCount: number | null }>;
}

/** Estados de reporte `reportando` / `mudo` / `sin_telemetria`. */
export function deriveDeviceStatus(
  lastSeenAt: Date | string | null | undefined,
  now: Date = new Date(),
): DeviceStatus {
  if (lastSeenAt === null || lastSeenAt === undefined) return 'sin_telemetria';
  const seen = new Date(lastSeenAt);
  if (Number.isNaN(seen.getTime())) return 'sin_telemetria';
  const ageMs = now.getTime() - seen.getTime();
  return ageMs <= DEVICE_REPORTING_WINDOW_MINUTES * 60_000 ? 'reportando' : 'mudo';
}

function iso(value: Date | string | null): string | null {
  return value === null ? null : new Date(value).toISOString();
}

function toNumber(value: string | number | null): number | null {
  return value === null ? null : Number(value);
}

interface UnitLiveRow {
  unit_id: string;
  code: string;
  plate: string | null;
  lat: string | null;
  lng: string | null;
  origin_time: Date | null;
  source: string | null;
  speed_kmh: string | null;
  heading_deg: number | null;
  ignition: boolean | null;
  seq: string | number | null;
  last_seen_at: Date | null;
  last_valid_point_at: Date | null;
  last_source: string | null;
}

function toReporting(row: UnitLiveRow, now: Date): ReportingStatus {
  return {
    lastSeenAt: iso(row.last_seen_at),
    lastValidPointAt: iso(row.last_valid_point_at),
    lastSource: row.last_source as ReportingStatus['lastSource'],
    status: deriveDeviceStatus(row.last_seen_at, now),
  };
}

/**
 * La posición viva solo existe si la unidad tiene fila en la proyección. Una
 * unidad sin puntos aparece con `position: null` y `sin_telemetria`
 * (`E05-REQ-18`).
 */
function toPosition(row: UnitLiveRow, now: Date): LivePosition | null {
  if (row.origin_time === null || row.lat === null || row.lng === null || row.seq === null) {
    return null;
  }
  const originTime = new Date(row.origin_time);
  const ageSeconds = Math.max(0, Math.floor((now.getTime() - originTime.getTime()) / 1000));
  return {
    lat: Number(row.lat),
    lng: Number(row.lng),
    originTime: originTime.toISOString(),
    // La fila guarda su fuente para que la pantalla la declare (INV-1).
    source: row.source as LivePosition['source'],
    speedKmh: toNumber(row.speed_kmh),
    headingDeg: row.heading_deg,
    ignition: row.ignition,
    ageSeconds,
    seq: Number(row.seq),
  };
}

const UNIT_LIVE_SELECT = `SELECT u.id AS unit_id,
        u.code,
        u.plate,
        p.lat,
        p.lng,
        p.origin_time,
        p.source,
        p.speed_kmh,
        p.heading_deg,
        p.ignition,
        p.seq,
        r.last_seen_at,
        r.last_valid_point_at,
        r.last_source
   FROM units u
   LEFT JOIN unit_live_position p ON p.unit_id = u.id
   LEFT JOIN unit_reporting r ON r.unit_id = u.id
  WHERE u.is_active`;

/** Cursor vigente del flujo. Sin fila el despliegue no puede numerar: 0. */
export async function loadCurrentSeq(db: LiveQueryable): Promise<number> {
  const res = await db.query<{ last_seq: string | number }>(
    `SELECT last_seq FROM telemetry_stream_seq WHERE id = 1`,
  );
  const row = res.rows[0];
  return row ? Number(row.last_seq) : 0;
}

/** Flota activa con posición viva y pulso de reporte (`E05-REQ-18`). */
export async function loadUnits(
  db: LiveQueryable,
  now: Date = new Date(),
  seq?: number,
): Promise<UnitList> {
  // El cursor se lee antes de la proyección: el contador solo puede ir por
  // detrás de lo confirmado, nunca por delante.
  const currentSeq = seq ?? (await loadCurrentSeq(db));
  const unitsRes = await db.query<UnitLiveRow>(`${UNIT_LIVE_SELECT} ORDER BY u.code ASC`);

  const units: UnitLive[] = unitsRes.rows.map((row) => ({
    unitId: row.unit_id,
    code: row.code,
    plate: row.plate,
    position: toPosition(row, now),
    reporting: toReporting(row, now),
  }));

  return { units, serverTime: now.toISOString(), seq: currentSeq };
}

interface AlertRow {
  id: string;
  type: string;
  status: string;
  unit_id: string;
  unit_code: string;
  trip_id: string | null;
  trip_stop_id: string | null;
  opened_at: Date;
  origin_time: Date;
  detail: unknown;
  seq: string | number;
  resolved_at: Date | null;
  resolved_by: string | null;
  resolution_note: string | null;
}

const ALERT_SELECT = `SELECT a.id,
        a.type,
        a.status,
        a.unit_id,
        u.code AS unit_code,
        a.trip_id,
        a.trip_stop_id,
        a.opened_at,
        a.origin_time,
        a.detail,
        a.seq,
        a.resolved_at,
        a.resolved_by,
        a.resolution_note
   FROM alerts a
   JOIN units u ON u.id = a.unit_id`;

function toAlert(row: AlertRow): TelemetryAlert {
  return {
    id: row.id,
    type: row.type as TelemetryAlert['type'],
    status: row.status as TelemetryAlert['status'],
    unitId: row.unit_id,
    unitCode: row.unit_code,
    tripId: row.trip_id,
    tripStopId: row.trip_stop_id,
    openedAt: new Date(row.opened_at).toISOString(),
    originTime: new Date(row.origin_time).toISOString(),
    detail:
      row.detail !== null && typeof row.detail === 'object'
        ? (row.detail as Record<string, unknown>)
        : {},
    seq: Number(row.seq),
    resolvedAt: iso(row.resolved_at),
    resolvedBy: row.resolved_by,
    resolutionNote: row.resolution_note,
  };
}

/**
 * Alertas activas del `snapshot`, ordenadas por hora de origen (AD-36).
 * Con `since` devuelve las cambiadas —incluida su resolución— para el flujo.
 */
export async function loadAlerts(
  db: LiveQueryable,
  options: { sinceSeq?: number } = {},
): Promise<TelemetryAlert[]> {
  if (options.sinceSeq === undefined) {
    const res = await db.query<AlertRow>(
      `${ALERT_SELECT}
        WHERE a.status = 'activa'
        ORDER BY a.origin_time ASC, a.id ASC`,
    );
    return res.rows.map(toAlert);
  }

  const res = await db.query<AlertRow>(
    `${ALERT_SELECT}
      WHERE a.seq > $1
      ORDER BY a.seq ASC, a.id ASC`,
    [options.sinceSeq],
  );
  return res.rows.map(toAlert);
}

export interface AlertListOptions {
  /** Estado por defecto `activa`: el tablero muestra lo que hay que atender. */
  status?: AlertStatus;
  /** Cursor del flujo: solo lo confirmado después de ese `seq`. */
  sinceSeq?: number;
  limit?: number;
}

/**
 * Lista de alertas del tablero (`E05-REQ-35`).
 *
 * Es una lectura **separada** de `loadAlerts` del flujo a propósito: si el
 * cursor del flujo avanzara con una fila que la lista filtró, el tablero
 * perdería una resolución. El flujo lee todo lo cambiado por `seq`; la lista
 * filtra por estado y acota la página. El conteo se calcula sobre todas las
 * activas, no sobre la página.
 */
export async function loadAlertList(
  db: LiveQueryable,
  options: AlertListOptions = {},
): Promise<AlertList> {
  const status = options.status ?? 'activa';
  const limit = options.limit ?? 100;

  const values: unknown[] = [status];
  let where = 'a.status = $1';
  if (options.sinceSeq !== undefined) {
    values.push(options.sinceSeq);
    where += ` AND a.seq > $${values.length}`;
  }
  values.push(limit);

  // Con cursor, el orden tiene que ser el del cursor (`seq`): ordenar por hora
  // de origen una página truncada por `limit` perdería filas. Sin cursor, el
  // tablero las quiere por hora de origen.
  const order =
    options.sinceSeq !== undefined
      ? 'a.seq ASC, a.id ASC'
      : 'a.origin_time ASC, a.id ASC';

  const [itemsRes, countsRes] = await Promise.all([
    db.query<AlertRow>(
      `${ALERT_SELECT}
        WHERE ${where}
        ORDER BY ${order}
        LIMIT $${values.length}`,
      values,
    ),
    db.query<{ activa: string | number }>(
      `SELECT count(*)::text AS activa FROM alerts WHERE status = 'activa'`,
    ),
  ]);

  return {
    items: itemsRes.rows.map(toAlert),
    counts: { activa: Number(countsRes.rows[0]?.activa ?? 0) },
  };
}

/** Relee una alerta por su `id` dentro de la transacción de la resolución. */
export async function loadAlertById(
  db: LiveQueryable,
  alertId: string,
): Promise<TelemetryAlert | null> {
  const res = await db.query<AlertRow>(`${ALERT_SELECT} WHERE a.id = $1`, [alertId]);
  const row = res.rows[0];
  return row ? toAlert(row) : null;
}

interface TripLiveRow {
  trip_id: string;
  trip_number: number | string;
  status: string;
  next_stop_id: string | null;
  eta_at: Date | null;
  delay_minutes: number | null;
  distance_remaining_m: number | null;
  computed_at: Date | null;
  seq: string | number | null;
  verdict: string | null;
  verdict_coverage_ratio: string | number | null;
}

const TRIP_LIVE_SELECT = `SELECT t.id AS trip_id,
        t.trip_number,
        t.status,
        l.next_stop_id,
        l.eta_at,
        l.delay_minutes,
        l.distance_remaining_m,
        l.computed_at,
        l.seq,
        v.verdict,
        v.coverage_ratio AS verdict_coverage_ratio
   FROM trips t
   LEFT JOIN trip_live l ON l.trip_id = t.id
   LEFT JOIN trip_verdicts v ON v.trip_id = t.id`;

function toTripLive(row: TripLiveRow): TripLiveStatus {
  // Una foto sin métricas vivas no fecha un cálculo: mismo criterio que
  // `/live`, para que el flujo y la tarjeta no discrepen sobre una foto limpia.
  const hasMetrics =
    row.eta_at !== null || row.delay_minutes !== null || row.distance_remaining_m !== null;
  return {
    tripId: row.trip_id,
    tripNumber: Number(row.trip_number),
    status: row.status as TripLiveStatus['status'],
    nextStopId: row.next_stop_id,
    etaAt: iso(row.eta_at),
    delayMinutes: row.delay_minutes,
    distanceRemainingM: row.distance_remaining_m,
    // La cobertura es solo la del juicio guardado: `trip_live.coverage_ratio`
    // no se lee porque nadie la escribe y publicaría una métrica que un
    // veredicto `excluido` no respalda (AD-38).
    coverageRatio: toNumber(row.verdict_coverage_ratio ?? null),
    // Sin fila en `trip_verdicts` el viaje no está juzgado: `null`, no un
    // estado `pendiente` que no existe (`AD-6`).
    verdict: (row.verdict as TripLiveStatus['verdict']) ?? null,
    computedAt: hasMetrics ? iso(row.computed_at) : null,
    seq: row.seq === null ? 0 : Number(row.seq),
  };
}

/**
 * Predicado único de viaje activo: el `snapshot` y los deltas leen el mismo
 * conjunto, así que un viaje que se cierra deja de llegar por el flujo igual
 * que deja de venir en la foto (`E05-REQ-21`).
 */
const ACTIVE_TRIP_PREDICATE = `t.status IN ('asignado', 'en_curso')`;

/**
 * Viajes `asignado` y `en_curso` con su `trip_live`. La historia 4 escribe esa
 * proyección; aquí solo se lee y su `seq` viaja `0` cuando no hay fila, para no
 * romper el serializador.
 */
export async function loadTrips(
  db: LiveQueryable,
  options: { sinceSeq?: number } = {},
): Promise<TripLiveStatus[]> {
  if (options.sinceSeq === undefined) {
    const res = await db.query<TripLiveRow>(
      `${TRIP_LIVE_SELECT}
        WHERE ${ACTIVE_TRIP_PREDICATE}
        ORDER BY t.trip_number ASC`,
    );
    return res.rows.map(toTripLive);
  }

  const res = await db.query<TripLiveRow>(
    `${TRIP_LIVE_SELECT}
      WHERE ${ACTIVE_TRIP_PREDICATE}
        AND l.seq > $1
      ORDER BY l.seq ASC, t.trip_number ASC`,
    [options.sinceSeq],
  );
  return res.rows.map(toTripLive);
}

/** Foto completa que abre el flujo, también al reanudar (`E05-REQ-21`). */
export async function loadSnapshot(
  db: LiveQueryable,
  now: Date = new Date(),
): Promise<StreamSnapshot> {
  // Primero el cursor y después las tres proyecciones: una fila confirmada
  // después de esta lectura queda fuera del `snapshot` pero tiene un `seq`
  // mayor y llega como delta. Al revés se perdería un evento.
  const seq = await loadCurrentSeq(db);
  const [units, alerts, trips] = await Promise.all([
    loadUnits(db, now, seq),
    loadAlerts(db),
    loadTrips(db),
  ]);

  return {
    units: units.units,
    alerts,
    trips,
    serverTime: now.toISOString(),
    seq,
  };
}

export interface StreamDeltas {
  positions: UnitLive[];
  alerts: TelemetryAlert[];
  trips: TripLiveStatus[];
  /** Mayor `seq` leído; el lector avanza a este número. */
  seq: number;
}

/**
 * Deltas por `seq > cursor`. El cursor que devuelve es el contador leído
 * **antes** de las tres consultas, no un máximo de lo leído: una fila
 * confirmada entre la lectura y las consultas tiene un `seq` mayor y se vuelve
 * a emitir en el siguiente ciclo, que es inofensivo; un máximo calculado sobre
 * tres lecturas separadas sí podría saltarse un evento.
 */
export async function loadDeltas(
  db: LiveQueryable,
  since: number,
  now: Date = new Date(),
): Promise<StreamDeltas> {
  const seq = await loadCurrentSeq(db);
  const [positionsRes, alerts, trips] = await Promise.all([
    db.query<UnitLiveRow>(
      `${UNIT_LIVE_SELECT} AND p.seq > $1 ORDER BY p.seq ASC`,
      [since],
    ),
    loadAlerts(db, { sinceSeq: since }),
    loadTrips(db, { sinceSeq: since }),
  ]);

  const positions: UnitLive[] = positionsRes.rows.map((row) => ({
    unitId: row.unit_id,
    code: row.code,
    plate: row.plate,
    position: toPosition(row, now),
    reporting: toReporting(row, now),
  }));

  return { positions, alerts, trips, seq };
}
