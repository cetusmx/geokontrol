import {
  AppError,
  COVERAGE_CELL_MINUTES,
  ERROR_CODES,
  TRIP_VERDICTS,
  VERDICT_MIN_COVERAGE_DEFAULT,
  VERDICT_RECONCILIATION_HOURS_DEFAULT,
  VERDICT_RULE_VERSION,
  type TripVerdict,
} from '@geokontrol/core';
import { classifyPreferred } from './preference.js';
import { PHONE_MATCH_SECONDS } from './geo.js';
import type { TelemetryQueryable } from './normalize.js';

/**
 * Veredicto de continuidad del viaje (`AD-38`, `AD-6`).
 *
 * Un juicio guardado, no una métrica de pantalla: se escribe al cerrar y se
 * recalcula mientras la ventana de reconciliación siga abierta. Guarda el
 * umbral y la versión con que se calculó para que un cambio de parámetro no
 * reescriba la historia (`INV-9`). No hay veredicto `pendiente`: un viaje sin
 * fila todavía no está juzgado.
 *
 * La regla vive aquí y en un solo lugar: la cobertura son celdas de diez
 * minutos sobre `[started_at, closed_at]`, una celda cuenta una vez si contiene
 * un punto preferido y con fix, y sin ruta vigente un viaje nunca es `completo`.
 */

export interface CoveragePoint {
  source: 'localizador' | 'telefono';
  originTime: Date;
  lat: number;
  lng: number;
  /** Un punto sin fix no cubre: es evidencia de bloqueo, no de presencia. */
  valid: boolean;
}

export interface CoverageResult {
  /** Celdas del intervalo; cero cuando falta la salida o el cierre. */
  cells: number;
  coveredCells: number;
  /**
   * Celdas cubiertas / celdas totales, redondeado a cuatro decimales —lo que
   * guarda `NUMERIC(5,4)`—. `null` sin evidencia posible: es la métrica
   * incompleta de `INV-9`, distinta de un cero que se leería como «no hubo
   * telemetría» cuando el problema es que no hay intervalo que juzgar.
   */
  ratio: number | null;
  from: Date | null;
  to: Date | null;
  /** Puntos del intervalo, antes y después de la preferencia de fuente. */
  pointCount: number;
  preferredCount: number;
}

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

/**
 * Cobertura del viaje (`E05-REQ-56`).
 *
 * El intervalo `[started_at, closed_at]` se divide en celdas de diez minutos; el
 * punto en el borde de una celda pertenece a la siguiente, así que un punto
 * exactamente a los diez minutos no vacía la vecina. Solo los puntos preferidos
 * (`AD-31`) y con fix cubren: el del teléfono cubierto por el localizador
 * corrobora, no aporta presencia.
 *
 * `points` puede traer más que el intervalo —el llamador añade los vecinos de la
 * ventana de deduplicación—: se clasifican todos y solo se cuentan los de
 * dentro.
 */
export function computeCoverage(
  points: readonly CoveragePoint[],
  from: Date | null,
  to: Date | null,
): CoverageResult {
  const cellMs = COVERAGE_CELL_MINUTES * 60_000;
  if (from === null || to === null) {
    return { cells: 0, coveredCells: 0, ratio: null, from, to, pointCount: 0, preferredCount: 0 };
  }

  const fromMs = from.getTime();
  const toMs = to.getTime();
  const span = toMs - fromMs;
  if (!Number.isFinite(span) || span <= 0) {
    return { cells: 0, coveredCells: 0, ratio: null, from, to, pointCount: 0, preferredCount: 0 };
  }
  // La última celda puede quedar corta: una duración de 25 min son tres celdas
  // de las que la última dura cinco.
  const cells = Math.ceil(span / cellMs);

  // La preferencia se clasifica sobre **todo** el lote que recibe la función,
  // no solo sobre lo que cae dentro: el llamador trae los puntos del intervalo
  // más `PHONE_MATCH_SECONDS` a cada lado para que un teléfono del borde se
  // compare con el localizador que lo cubre aunque ese localizador sea de antes
  // del viaje. Celdas y conteos, en cambio, solo cuentan lo que cae dentro.
  const batch = points.filter((point) => Number.isFinite(point.originTime.getTime()));
  const preferred = classifyPreferred(batch);

  const covered = new Set<number>();
  let pointCount = 0;
  let preferredCount = 0;
  for (const [index, point] of batch.entries()) {
    const at = point.originTime.getTime();
    if (at < fromMs || at > toMs) continue;
    if (!point.valid) continue;
    pointCount += 1;
    if (!preferred[index]) continue;
    preferredCount += 1;
    const cell = Math.floor((at - fromMs) / cellMs);
    if (cell >= 0 && cell < cells) covered.add(cell);
  }

  return {
    cells,
    coveredCells: covered.size,
    ratio: round4(covered.size / cells),
    from,
    to,
    pointCount,
    preferredCount,
  };
}

interface TripRow {
  id: string;
  unit_id: string;
  status: string;
  started_at: Date | null;
  closed_at: Date | null;
}

interface VerdictSettingsRow {
  verdict_min_coverage: string | number | null;
  verdict_reconciliation_hours: number | string | null;
}

interface VerdictRow {
  verdict: string;
  coverage_ratio: string | number | null;
  threshold: string | number;
  rule_version: number | string;
  frozen_at: Date | null;
}

interface PointRow {
  source: string;
  origin_time: Date;
  lat: string | number;
  lng: string | number;
  valid: boolean;
}

export interface VerdictSettings {
  minCoverage: number;
  reconciliationHours: number;
}

/**
 * Los dos parámetros del veredicto (`AD-39`), con los valores del contrato.
 *
 * Un valor que no sea mayor que cero no describe la regla —un umbral de 0
 * declararía `completo` un viaje sin un solo punto, y una ventana de 0 congelaría
 * al instante— y cae al valor del contrato.
 */
export async function loadVerdictSettings(client: TelemetryQueryable): Promise<VerdictSettings> {
  const res = await client.query<VerdictSettingsRow>(
    `SELECT verdict_min_coverage, verdict_reconciliation_hours
       FROM company_settings
      WHERE id = 1`,
  );
  const row = res.rows[0];
  const minCoverage = Number(row?.verdict_min_coverage ?? VERDICT_MIN_COVERAGE_DEFAULT);
  const hours = Number(row?.verdict_reconciliation_hours ?? VERDICT_RECONCILIATION_HOURS_DEFAULT);
  return {
    minCoverage:
      Number.isFinite(minCoverage) && minCoverage > 0
        ? minCoverage
        : VERDICT_MIN_COVERAGE_DEFAULT,
    reconciliationHours:
      Number.isFinite(hours) && hours > 0 ? hours : VERDICT_RECONCILIATION_HOURS_DEFAULT,
  };
}

export interface TripVerdictState {
  verdict: TripVerdict;
  coverageRatio: number | null;
  threshold: number;
  ruleVersion: number;
  frozenAt: Date | null;
  /** `false` cuando una fila congelada o excluida impidió reescribir. */
  written: boolean;
}

export interface EvaluateVerdictOptions {
  tripId: string;
  /** Hora del juicio para `evaluated_at`; inyectable en las pruebas. */
  now?: Date;
}

function toState(row: VerdictRow, written: boolean): TripVerdictState {
  return {
    verdict: row.verdict as TripVerdict,
    coverageRatio: row.coverage_ratio === null ? null : Number(row.coverage_ratio),
    threshold: Number(row.threshold),
    ruleVersion: Number(row.rule_version),
    frozenAt: row.frozen_at === null ? null : new Date(row.frozen_at),
    written,
  };
}

const VERDICT_SELECT = `SELECT verdict, coverage_ratio, threshold, rule_version, frozen_at
   FROM trip_verdicts
  WHERE trip_id = $1`;

async function loadVerdictRow(
  client: TelemetryQueryable,
  tripId: string,
): Promise<VerdictRow | null> {
  const res = await client.query<VerdictRow>(VERDICT_SELECT, [tripId]);
  return res.rows[0] ?? null;
}

/**
 * Calcula y guarda el veredicto del viaje cerrado (`E05-REQ-56`).
 *
 * Solo juzga un viaje `cerrado` con hora real de salida y de cierre: uno abierto
 * no es un juicio pendiente, es un viaje que todavía no terminó. Un veredicto
 * congelado o `excluido` es terminal y no se toca (`E05-REQ-59`), así que la
 * función devuelve el estado guardado con `written: false`.
 */
export async function evaluateTripVerdict(
  client: TelemetryQueryable,
  options: EvaluateVerdictOptions,
): Promise<TripVerdictState | null> {
  const tripRes = await client.query<TripRow>(
    `SELECT id, unit_id, status, started_at, closed_at
       FROM trips
      WHERE id = $1`,
    [options.tripId],
  );
  const trip = tripRes.rows[0];
  if (!trip) return null;
  if (trip.status !== 'cerrado' || trip.closed_at === null) return null;

  const existing = await loadVerdictRow(client, options.tripId);
  if (existing !== null && (existing.frozen_at !== null || existing.verdict === 'excluido')) {
    return toState(existing, false);
  }

  const settings = await loadVerdictSettings(client);
  const routeRes = await client.query<{ has_route: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM trip_planned_routes
                     WHERE trip_id = $1 AND is_current) AS has_route`,
    [options.tripId],
  );
  const hasRoute = routeRes.rows[0]?.has_route === true;

  const startedAt = trip.started_at === null ? null : new Date(trip.started_at);
  const closedAt = new Date(trip.closed_at);

  let points: PointRow[] = [];
  if (startedAt !== null) {
    // La consulta trae la ventana de deduplicación a cada lado: un teléfono a
    // treinta segundos del arranque lo cubre un localizador que quedó antes del
    // viaje, y sin ese vecino la cobertura lo contaría como preferido.
    const matchMs = PHONE_MATCH_SECONDS * 1000;
    const pointsRes = await client.query<PointRow>(
      `SELECT source, origin_time, lat, lng, valid
         FROM telemetry_points
        WHERE unit_id = $1
          AND origin_time >= $2
          AND origin_time <= $3
        ORDER BY origin_time ASC, source ASC`,
      [
        trip.unit_id,
        new Date(startedAt.getTime() - matchMs),
        new Date(closedAt.getTime() + matchMs),
      ],
    );
    points = pointsRes.rows;
  }

  const coverage = computeCoverage(
    points.map((row) => ({
      source: row.source as CoveragePoint['source'],
      originTime: new Date(row.origin_time),
      lat: Number(row.lat),
      lng: Number(row.lng),
      valid: row.valid,
    })),
    startedAt,
    closedAt,
  );

  // `completo` exige cobertura suficiente **y** plan vigente: un viaje sin ruta
  // no tiene contra qué juzgarse y nunca se declara completo (`E05-REQ-56`).
  const verdict: TripVerdict =
    coverage.ratio !== null && coverage.ratio >= settings.minCoverage && hasRoute
      ? 'completo'
      : 'incompleto';
  const now = options.now ?? new Date();
  const evidence = {
    rule: 'coverage-cells',
    ruleVersion: VERDICT_RULE_VERSION,
    cellMinutes: COVERAGE_CELL_MINUTES,
    cells: coverage.cells,
    coveredCells: coverage.coveredCells,
    pointCount: coverage.pointCount,
    preferredCount: coverage.preferredCount,
    hasRoute,
    startedAt: startedAt === null ? null : startedAt.toISOString(),
    closedAt: closedAt.toISOString(),
    threshold: settings.minCoverage,
    evaluatedAt: now.toISOString(),
  };

  const written = await client.query<VerdictRow>(
    `INSERT INTO trip_verdicts (
       trip_id, verdict, coverage_ratio, threshold, rule_version, evidence, evaluated_at
     )
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)
     ON CONFLICT (trip_id) DO UPDATE
       SET verdict = EXCLUDED.verdict,
           coverage_ratio = EXCLUDED.coverage_ratio,
           threshold = EXCLUDED.threshold,
           rule_version = EXCLUDED.rule_version,
           evidence = EXCLUDED.evidence,
           evaluated_at = EXCLUDED.evaluated_at
       WHERE trip_verdicts.frozen_at IS NULL
         AND trip_verdicts.verdict <> 'excluido'
     RETURNING verdict, coverage_ratio, threshold, rule_version, frozen_at`,
    [
      options.tripId,
      verdict,
      coverage.ratio,
      settings.minCoverage,
      VERDICT_RULE_VERSION,
      JSON.stringify(evidence),
      now,
    ],
  );

  const row = written.rows[0];
  if (row) return toState(row, true);
  // Otra transacción la congeló o la excluyó entre la lectura y la escritura:
  // gana esa decisión y el juicio no se reescribe.
  const current = await loadVerdictRow(client, options.tripId);
  return current === null ? null : toState(current, false);
}

export interface ExcludeVerdictOptions {
  tripId: string;
  /** Motivo obligatorio; `cancelado` es el del viaje anulado por E02. */
  reason: string;
  /** Autor de la decisión; `null` cuando la exclusión es del sistema. */
  excludedBy?: string | null;
  now?: Date;
}

/**
 * Escribe `excluido` con su razón y su autor (`E05-REQ-57`).
 *
 * Es **terminal**: el veredicto excluido se guarda congelado porque un viaje
 * cancelado no tiene `closed_at` y nunca llegaría a congelarse por la ventana.
 * La cancelación de E02 excluye con razón `cancelado` y autor nulo; la decisión
 * del supervisor lleva autor y motivo.
 *
 * Un veredicto ya congelado no se reescribe: el juicio de un viaje cuya ventana
 * venció es historia (`INV-9`). La escritura lo exige en el `ON CONFLICT`, y el
 * llamador manual lo convierte en `409` con `loadStoredVerdict`.
 */
export async function excludeTripVerdict(
  client: TelemetryQueryable,
  options: ExcludeVerdictOptions,
): Promise<TripVerdictState> {
  const reason = options.reason.trim();
  if (reason.length === 0) {
    throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'La exclusión exige un motivo.', {
      reason: ['Escribe el motivo de la exclusión.'],
    });
  }

  const existing = await loadVerdictRow(client, options.tripId);
  if (existing !== null && existing.verdict === 'excluido') {
    return toState(existing, false);
  }

  const settings = await loadVerdictSettings(client);
  const now = options.now ?? new Date();
  const excludedBy = options.excludedBy ?? null;

  const written = await client.query<VerdictRow>(
    `INSERT INTO trip_verdicts (
       trip_id, verdict, coverage_ratio, threshold, rule_version, evidence,
       evaluated_at, frozen_at, excluded_by, exclusion_reason
     )
     VALUES ($1, 'excluido', NULL, $2, $3, $4::jsonb, $5, $5, $6, $7)
     ON CONFLICT (trip_id) DO UPDATE
       SET verdict = 'excluido',
           coverage_ratio = NULL,
           threshold = EXCLUDED.threshold,
           rule_version = EXCLUDED.rule_version,
           evidence = EXCLUDED.evidence,
           evaluated_at = EXCLUDED.evaluated_at,
           frozen_at = EXCLUDED.frozen_at,
           excluded_by = EXCLUDED.excluded_by,
           exclusion_reason = EXCLUDED.exclusion_reason
       WHERE trip_verdicts.verdict <> 'excluido'
         AND trip_verdicts.frozen_at IS NULL
     RETURNING verdict, coverage_ratio, threshold, rule_version, frozen_at`,
    [
      options.tripId,
      settings.minCoverage,
      VERDICT_RULE_VERSION,
      JSON.stringify({
        rule: 'exclusion',
        ruleVersion: VERDICT_RULE_VERSION,
        reason,
        excludedBy,
        source: excludedBy === null ? 'sistema' : 'manual',
        evaluatedAt: now.toISOString(),
      }),
      now,
      excludedBy,
      reason,
    ],
  );

  const row = written.rows[0];
  if (row) return toState(row, true);
  const current = await loadVerdictRow(client, options.tripId);
  if (current === null) {
    // La fila desapareció entre la lectura y la escritura: no hay nada que
    // excluir y un `TypeError` no describe el conflicto.
    throw new AppError(
      409,
      ERROR_CODES.TRIP_NOT_EXCLUDABLE,
      'El veredicto del viaje ya no existe: no se puede excluir.',
    );
  }
  return toState(current, false);
}

/**
 * Lee el juicio guardado sin escribirlo. La exclusión manual lo usa para
 * rechazar un veredicto congelado antes de tocar la fila (`E05-REQ-57`).
 */
export async function loadStoredVerdict(
  client: TelemetryQueryable,
  tripId: string,
): Promise<TripVerdictState | null> {
  const row = await loadVerdictRow(client, tripId);
  return row === null ? null : toState(row, false);
}

/**
 * Congela los veredictos cuya ventana de reconciliación venció (`E05-REQ-59`).
 *
 * Se une `trips.closed_at`, no el `evaluated_at`: la ventana cuenta desde el
 * hecho, así que un recálculo tardío no la reinicia. Los excluidos ya están
 * congelados al escribirse y no se tocan.
 */
export async function freezeDueVerdicts(
  client: TelemetryQueryable,
  options: { now?: Date; reconciliationHours?: number } = {},
): Promise<string[]> {
  const now = options.now ?? new Date();
  const hours =
    options.reconciliationHours ?? (await loadVerdictSettings(client)).reconciliationHours;

  const res = await client.query<{ trip_id: string }>(
    `UPDATE trip_verdicts v
        SET frozen_at = $2
       FROM trips t
      WHERE t.id = v.trip_id
        AND v.frozen_at IS NULL
        AND v.verdict <> 'excluido'
        AND t.closed_at IS NOT NULL
        -- La columna queda sola a la izquierda para que el planificador use
        -- el índice parcial de cierre; el plazo se resta del reloj.
        AND t.closed_at <= $2::timestamptz - ($1::int * interval '1 hour')
      RETURNING v.trip_id`,
    [hours, now],
  );
  return res.rows.map((row) => row.trip_id);
}

/**
 * Recalcula los veredictos de los viajes cerrados que contienen un punto
 * atrasado (`E05-REQ-58`, `INV-6`).
 *
 * Se llama **después** de confirmar el punto y en su propia transacción: el
 * punto ya es historia y el juicio se corrige sin reabrir el viaje. Solo mira
 * viajes cerrados de esa unidad cuyo intervalo contiene la hora del punto y
 * cuyo veredicto no esté congelado ni excluido.
 */
export async function recalculateVerdictsForPoint(
  client: TelemetryQueryable,
  options: { unitId: string; originTime: Date; now?: Date },
): Promise<string[]> {
  const res = await client.query<{ id: string }>(
    `SELECT t.id
       FROM trips t
       LEFT JOIN trip_verdicts v ON v.trip_id = t.id
      WHERE t.unit_id = $1
        AND t.status = 'cerrado'
        AND t.started_at IS NOT NULL
        AND t.closed_at IS NOT NULL
        AND t.started_at <= $2
        AND t.closed_at >= $2
        AND (v.trip_id IS NULL OR (v.frozen_at IS NULL AND v.verdict <> 'excluido'))`,
    [options.unitId, options.originTime],
  );

  const evaluated: string[] = [];
  for (const row of res.rows) {
    const state = await evaluateTripVerdict(client, { tripId: row.id, now: options.now });
    if (state !== null && state.written) evaluated.push(row.id);
  }
  return evaluated;
}

/** Los tres valores del enum, re-exportados para no duplicar el literal. */
export const VERDICT_VALUES = TRIP_VERDICTS;
