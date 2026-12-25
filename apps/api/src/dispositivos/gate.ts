import type { Pool } from 'pg';
import {
  DEVICE_GATE_DEFECTS_THRESHOLD_LABEL,
  DEVICE_GATE_DEFECTS_THRESHOLD_RATIO,
  DEVICE_GATE_PHASE1_COHORT_SIZE,
  DEVICE_GATE_PHASE1_TARGET_UNITS,
  DEVICE_GATE_PHASE2_PENDING_DETAIL,
  DEVICE_GATE_PHASE2_THRESHOLD_RATIO,
  getTodayInTimezone,
  type DeviceFixtureExport,
  type DeviceGateCapture,
  type DeviceGateContinuitySignal,
  type DeviceGateDefectsSignal,
  type DeviceGatePhase,
  type DeviceGateReportingSignal,
  type DeviceGateResponse,
  type DeviceSettings,
} from '@geokontrol/core';
import { withRepeatableReadReadOnly } from '../db.js';
import { loadDeviceSettingsWithDb } from './settings.js';
import { actorRef, iso, isoRequired, type Queryable } from './shared.js';

export function gatePhaseLabel(phase: DeviceGatePhase): string {
  return phase === 'fase_2_plus' ? 'Fase 2+' : 'Fase 1';
}

export function evaluateReportingSignal(input: {
  phase: DeviceGatePhase;
  reportingUnits: number;
  cohortUnits: number;
}): DeviceGateReportingSignal {
  const reportingUnits = Math.max(0, Math.trunc(input.reportingUnits));
  const cohortUnits = Math.max(0, Math.trunc(input.cohortUnits));
  if (input.phase === 'fase_2_plus') {
    return {
      status: 'rojo',
      reportingUnits,
      cohortUnits,
      targetUnits: 0,
      denominator: 0,
      ratio: null,
      thresholdLabel: `Fase 2+: ≥ ${DEVICE_GATE_PHASE2_THRESHOLD_RATIO * 100} % de la tanda`,
      source: 'unit_reporting',
      detail: DEVICE_GATE_PHASE2_PENDING_DETAIL,
    };
  }
  const targetUnits = DEVICE_GATE_PHASE1_TARGET_UNITS;
  const denominator = DEVICE_GATE_PHASE1_TARGET_UNITS;
  const ratio = denominator > 0 ? reportingUnits / denominator : null;
  return {
    status: reportingUnits >= targetUnits ? 'verde' : 'rojo',
    reportingUnits,
    cohortUnits,
    targetUnits,
    denominator,
    ratio,
    thresholdLabel: `Fase 1: ${DEVICE_GATE_PHASE1_TARGET_UNITS} de ${DEVICE_GATE_PHASE1_TARGET_UNITS}`,
    source: 'unit_reporting',
    detail: `${reportingUnits} de ${denominator} unidades de la cohorte con reporte en las últimas 24 h.`,
  };
}

export function evaluateContinuitySignal(input: {
  totalTrips: number;
  excludedTrips: number;
  completeTrips: number;
  incompleteTrips: number;
  missingVerdictTrips: number;
}): DeviceGateContinuitySignal {
  const totalTrips = Math.max(0, Math.trunc(input.totalTrips));
  const excludedTrips = Math.max(0, Math.trunc(input.excludedTrips));
  const completeTrips = Math.max(0, Math.trunc(input.completeTrips));
  const incompleteTrips = Math.max(0, Math.trunc(input.incompleteTrips));
  const missingVerdictTrips = Math.max(0, Math.trunc(input.missingVerdictTrips));
  const nonExcludedTrips = Math.max(0, totalTrips - excludedTrips);
  const ratio = nonExcludedTrips > 0 ? completeTrips / nonExcludedTrips : null;
  const status =
    nonExcludedTrips > 0 && completeTrips === nonExcludedTrips ? 'verde' : 'rojo';
  return {
    status,
    totalTrips,
    excludedTrips,
    nonExcludedTrips,
    completeTrips,
    incompleteTrips,
    missingVerdictTrips,
    ratio,
    thresholdLabel: 'El vigente de E05 (OQ-14); aquí solo se cuenta.',
    source: 'trip_verdicts',
    detail:
      nonExcludedTrips > 0
        ? `${completeTrips} de ${nonExcludedTrips} viajes no excluidos con veredicto completo; ${excludedTrips} excluidos no cuentan, ${incompleteTrips} incompletos y ${missingVerdictTrips} sin veredicto.`
        : `Sin viajes no excluidos de la tanda; ${excludedTrips} excluidos no cuentan.`,
  };
}

export function evaluateDefectsSignal(input: {
  correctedUnits: number;
  reviewedUnits: number;
}): DeviceGateDefectsSignal {
  const correctedUnits = Math.max(0, Math.trunc(input.correctedUnits));
  const reviewedUnits = Math.max(0, Math.trunc(input.reviewedUnits));
  const ratio = reviewedUnits > 0 ? correctedUnits / reviewedUnits : null;
  const status =
    reviewedUnits > 0 && ratio !== null && ratio <= DEVICE_GATE_DEFECTS_THRESHOLD_RATIO
      ? 'verde'
      : 'rojo';
  return {
    status,
    correctedUnits,
    reviewedUnits,
    ratio,
    thresholdRatio: DEVICE_GATE_DEFECTS_THRESHOLD_RATIO,
    thresholdLabel: DEVICE_GATE_DEFECTS_THRESHOLD_LABEL,
    source: 'device_reviews',
    detail:
      reviewedUnits > 0
        ? `${correctedUnits} de ${reviewedUnits} unidades de la cohorte corregidas en la revisión del mismo día.`
        : `Sin revisiones del mismo día firmadas en la cohorte; ${correctedUnits} unidades corregidas.`,
  };
}

export function gateOpenFromSignals(signals: {
  reportingUnits: DeviceGateReportingSignal;
  continuity: DeviceGateContinuitySignal;
  installationDefects: DeviceGateDefectsSignal;
}): boolean {
  return (
    signals.reportingUnits.status === 'verde' &&
    signals.continuity.status === 'verde' &&
    signals.installationDefects.status === 'verde'
  );
}

interface CohortRow {
  unit_id: string;
  first_linked_at: Date;
}

interface ReportingRow {
  reporting_units: number;
}

interface ContinuityRow {
  total_trips: number;
  excluded_trips: number;
  complete_trips: number;
  incomplete_trips: number;
  missing_verdict_trips: number;
}

interface DefectsRow {
  reviewed_units: number;
  corrected_units: number;
}

interface ExportCountRow {
  export_count: number;
}

interface LastExportRow {
  id: string;
  trip_id: string;
  unit_id: string;
  route_version_id: string | null;
  schema_name: string;
  schema_version: number;
  filename: string;
  sha256: Buffer;
  byte_size: number;
  exported_by: string;
  exported_by_name: string;
  exported_at: Date;
  gate_open_at_export: boolean;
}

function toInt(value: number | string | null | undefined): number {
  const parsed = value === null || value === undefined ? 0 : Number(value);
  return Number.isFinite(parsed) ? Math.trunc(parsed) : 0;
}

function mapExportRow(row: LastExportRow): DeviceFixtureExport {
  return {
    id: row.id,
    tripId: row.trip_id,
    unitId: row.unit_id,
    routeVersionId: row.route_version_id,
    schemaName: 'geokontrol.trace-fixture',
    schemaVersion: 1,
    filename: row.filename,
    sha256Hex: Buffer.from(row.sha256).toString('hex'),
    byteSize: Number(row.byte_size),
    exportedBy: actorRef(row.exported_by, row.exported_by_name) ?? {
      id: row.exported_by,
      fullName: '',
    },
    exportedAt: isoRequired(row.exported_at),
    gateOpenAtExport: row.gate_open_at_export,
  };
}

async function loadCaptureWithDb(db: Queryable): Promise<DeviceGateCapture> {
  const countRes = await db.query<ExportCountRow>(
    `SELECT count(*)::int AS export_count FROM device_fixture_exports`,
  );
  const exportCount = toInt(countRes.rows[0]?.export_count);
  if (exportCount === 0) {
    return { status: 'pendiente', exportCount: 0, lastExport: null };
  }
  const lastRes = await db.query<LastExportRow>(
    `SELECT e.id,
            e.trip_id,
            e.unit_id,
            e.route_version_id,
            e.schema_name,
            e.schema_version,
            e.filename,
            e.sha256,
            e.byte_size,
            e.exported_by,
            u.full_name AS exported_by_name,
            e.exported_at,
            e.gate_open_at_export
       FROM device_fixture_exports e
       JOIN users u ON u.id = e.exported_by
      ORDER BY e.exported_at DESC, e.id DESC
      LIMIT 1`,
  );
  const last = lastRes.rows[0];
  return {
    status: 'exportada',
    exportCount,
    lastExport: last ? mapExportRow(last) : null,
  };
}

/**
 * Lectura pura del semáforo de la puerta (AD-78): recalcula en cada llamada
 * sobre las fuentes de E05/E07 sin escribir umbrales, configuración ni datos.
 */
export async function loadGateWithDb(
  db: Queryable,
  now: Date,
  appTimezone: string,
  settings?: DeviceSettings,
): Promise<DeviceGateResponse> {
  const currentSettings =
    settings ?? (await loadDeviceSettingsWithDb(db, appTimezone));
  const cohortRes = await db.query<CohortRow>(
    `SELECT c.unit_id, c.first_linked_at
       FROM (
         SELECT DISTINCT ON (l.unit_id)
                l.unit_id,
                l.linked_at AS first_linked_at,
                l.id,
                l.device_id
           FROM device_links l
          ORDER BY l.unit_id, l.linked_at ASC, l.id ASC
       ) c
       JOIN devices d ON d.id = c.device_id
      WHERE d.model = 'FMC130'
      ORDER BY c.first_linked_at ASC, c.id ASC
      LIMIT $1`,
    [DEVICE_GATE_PHASE1_COHORT_SIZE],
  );
  const cohort = cohortRes.rows;
  const cohortUnitIds = cohort.map((row) => row.unit_id);

  let reportingUnits = 0;
  let continuityCounts: ContinuityRow = {
    total_trips: 0,
    excluded_trips: 0,
    complete_trips: 0,
    incomplete_trips: 0,
    missing_verdict_trips: 0,
  };
  let defectsCounts: DefectsRow = { reviewed_units: 0, corrected_units: 0 };

  if (cohortUnitIds.length > 0) {
    const reportingRes = await db.query<ReportingRow>(
      `SELECT count(DISTINCT l.unit_id)::int AS reporting_units
         FROM device_links l
         JOIN devices d ON d.id = l.device_id AND d.is_active = true
         JOIN unit_reporting r ON r.unit_id = l.unit_id
        WHERE l.unlinked_at IS NULL
          AND d.model = 'FMC130'
          AND l.unit_id = ANY($1::uuid[])
          AND r.last_seen_at >= $2::timestamptz`,
      [cohortUnitIds, new Date(now.getTime() - 24 * 60 * 60 * 1000)],
    );
    reportingUnits = toInt(reportingRes.rows[0]?.reporting_units);

    const cohortStartDate = getTodayInTimezone(
      currentSettings.timezone,
      new Date(cohort[0]!.first_linked_at),
    );
    const continuityRes = await db.query<ContinuityRow>(
      `SELECT count(*)::int AS total_trips,
              count(*) FILTER (WHERE v.verdict = 'excluido')::int AS excluded_trips,
              count(*) FILTER (WHERE v.verdict = 'completo')::int AS complete_trips,
              count(*) FILTER (WHERE v.verdict = 'incompleto')::int AS incomplete_trips,
              count(*) FILTER (WHERE v.trip_id IS NULL)::int AS missing_verdict_trips
         FROM trips t
         LEFT JOIN trip_verdicts v ON v.trip_id = t.id
        WHERE t.unit_id = ANY($1::uuid[])
          AND t.status IN ('cerrado', 'cancelado')
          AND t.operational_date >= $2::date`,
      [cohortUnitIds, cohortStartDate],
    );
    continuityCounts = continuityRes.rows[0] ?? continuityCounts;

    const defectsRes = await db.query<DefectsRow>(
      `SELECT count(DISTINCT i.unit_id)::int AS reviewed_units,
              count(DISTINCT i.unit_id) FILTER (
                WHERE EXISTS (
                  SELECT 1
                    FROM device_review_defects d
                   WHERE d.review_id = r.id
                     AND d.phase = 'revision_dia'
                     AND d.status = 'corregido'
                )
              )::int AS corrected_units
         FROM device_reviews r
         JOIN device_installations i ON i.id = r.installation_id
         JOIN devices d ON d.id = i.device_id
        WHERE i.unit_id = ANY($1::uuid[])
          AND d.model = 'FMC130'`,
      [cohortUnitIds],
    );
    defectsCounts = defectsRes.rows[0] ?? defectsCounts;
  }

  const signals = {
    reportingUnits: evaluateReportingSignal({
      phase: currentSettings.gatePhase,
      reportingUnits,
      cohortUnits: cohortUnitIds.length,
    }),
    continuity: evaluateContinuitySignal({
      totalTrips: toInt(continuityCounts.total_trips),
      excludedTrips: toInt(continuityCounts.excluded_trips),
      completeTrips: toInt(continuityCounts.complete_trips),
      incompleteTrips: toInt(continuityCounts.incomplete_trips),
      missingVerdictTrips: toInt(continuityCounts.missing_verdict_trips),
    }),
    installationDefects: evaluateDefectsSignal({
      correctedUnits: toInt(defectsCounts.corrected_units),
      reviewedUnits: toInt(defectsCounts.reviewed_units),
    }),
  };
  const capture = await loadCaptureWithDb(db);

  return {
    phase: currentSettings.gatePhase,
    phaseLabel: gatePhaseLabel(currentSettings.gatePhase),
    gateOpen: gateOpenFromSignals(signals),
    readAt: iso(now) ?? now.toISOString(),
    signals,
    capture,
    settings: currentSettings,
  };
}

export async function loadDeviceGate(
  pool: Pool,
  now: Date = new Date(),
  appTimezone: string,
): Promise<DeviceGateResponse> {
  return withRepeatableReadReadOnly(pool, (client) =>
    loadGateWithDb(client, now, appTimezone),
  );
}
