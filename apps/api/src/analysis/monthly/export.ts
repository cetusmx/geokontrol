import type { Pool } from 'pg';
import {
  AppError,
  ERROR_CODES,
  type ExportAuditEvent,
  type MonthlyUnitSummary,
} from '@geokontrol/core';
import { periodMonthDate } from '@geokontrol/analysis';
import { withTransaction } from '../../db.js';
import {
  iso,
  loadReportRow,
  monthFromDate,
  periodNotClosedError,
  validateExplicitMonth,
  type MonthlyReportRow,
} from './shared.js';
import {
  loadFleetReportFromDb,
  loadReportTripRows,
} from './reads.js';

export interface MonthlyExportOptions {
  appTimezone: string;
  env?: Record<string, string | undefined>;
  now?: Date;
}

export interface MonthlyAuditActor {
  id: string;
  fullName: string;
}

export interface CsvExportResult {
  filename: string;
  content: string;
  auditId: string;
  auditAt: string;
  rowCount: number;
}

const FLEET_COLUMNS = [
  'mes',
  'generado_en',
  'alcance',
  'unidad_codigo',
  'unidad_placa',
  'unidad_activa',
  'con_rastreador',
  'estado_comparabilidad',
  'viajes_comparables',
  'viajes_totales',
  'cobertura_porcentaje',
  'km_periodo',
  'muestra_suficiente',
  'consumo_l_100km',
  'consumo_km_l',
  'referencia_l_100km',
  'referencia_km_l',
  'desviacion_pct',
  'desviacion_direccion',
  'desvio_salidas',
  'desvio_distancia_m',
  'desvio_tiempo_min',
  'tiempo_total_diff_min',
  'tiempo_promedio_diff_min',
  'arribo_paradas_medidas',
  'arribo_promedio_diff_min',
  'consumo_vs_mes_anterior_estado',
  'consumo_vs_mes_anterior_delta_pct',
  'consumo_vs_anio_anterior_estado',
  'consumo_vs_anio_anterior_delta_pct',
  'motivo_no_comparable',
] as const;

const UNIT_TRIP_COLUMNS = [
  'viaje_id',
  'viaje_numero',
  'fecha_operativa',
  'estado',
  'comparable',
  'motivo',
  'litros_reparto',
  'costo_reparto',
  'atribucion_kind',
] as const;

function csvEscape(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return '';
  let text = String(value);
  // Evita inyección de fórmulas sin alterar decimales firmados (+3.18 / -7.41).
  if (
    /^[=@\t\r]/.test(text) ||
    (/^[+-]/.test(text) && !/^[+-]\d/.test(text))
  ) {
    text = `'${text}`;
  }
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

function csvLine(values: readonly (string | number | boolean | null | undefined)[]): string {
  return values.map(csvEscape).join(',');
}

function fleetRowValues(
  month: string,
  generatedAt: string,
  scope: 'flota' | 'unidad',
  summary: MonthlyUnitSummary,
): string[] {
  const coveragePct =
    summary.coverage.coverageRatio === null
      ? ''
      : (summary.coverage.coverageRatio * 100).toFixed(2);
  const deviationHasData =
    summary.deviation.complete && summary.deviation.measuredTrips > 0;
  const deviationValues = deviationHasData
    ? [
        String(summary.deviation.sustainedExitsTotal),
        String(summary.deviation.distanceOutsideMTotal),
        String(summary.deviation.timeOutsideMinutesTotal),
      ]
    : ['', '', ''];
  const expectedTimeHasData =
    summary.expectedTime.complete && summary.expectedTime.measuredTrips > 0;
  const expectedTimeValues = expectedTimeHasData
    ? [
        String(summary.expectedTime.totalDiffMinutes),
        String(summary.expectedTime.averageDiffMinutes),
      ]
    : ['', ''];
  const arrivalValues =
    summary.arrival.measuredStops > 0
      ? [
          String(summary.arrival.measuredStops),
          summary.arrival.averageArrivalDiffMinutes === null
            ? ''
            : String(summary.arrival.averageArrivalDiffMinutes),
        ]
      : ['', ''];
  return [
    month,
    generatedAt,
    scope,
    summary.code,
    summary.plate ?? '',
    summary.isActive ? 'true' : 'false',
    summary.hasTracker ? 'true' : 'false',
    summary.comparabilityState,
    String(summary.sample.comparableTrips),
    String(summary.sample.totalTrips),
    coveragePct,
    summary.sample.periodDistanceKm,
    summary.sample.meetsThreshold ? 'true' : 'false',
    summary.consumption.consumptionL100km ?? '',
    summary.consumption.consumptionKmPerL ?? '',
    summary.referenceL100km ?? '',
    summary.referenceKmPerL ?? '',
    summary.consumption.deviationPct ?? '',
    summary.consumption.deviationDirection ?? '',
    deviationValues[0]!,
    deviationValues[1]!,
    deviationValues[2]!,
    expectedTimeValues[0]!,
    expectedTimeValues[1]!,
    arrivalValues[0]!,
    arrivalValues[1]!,
    summary.consumption.comparisons.previousMonth.status,
    summary.consumption.comparisons.previousMonth.deltaPct ?? '',
    summary.consumption.comparisons.sameMonthLastYear.status,
    summary.consumption.comparisons.sameMonthLastYear.deltaPct ?? '',
    summary.comparable ? '' : summary.comparabilityState,
  ];
}

function filenameUnitCode(code: string): string {
  const safe = code.trim().replace(/[^A-Za-z0-9._-]+/g, '_');
  return safe.length > 0 ? safe : 'unidad';
}

async function insertExportAudit(
  client: Parameters<Parameters<typeof withTransaction>[1]>[0],
  input: {
    report: MonthlyReportRow;
    format: 'csv' | 'impresion';
    scope: 'flota' | 'unidad';
    unitId: string | null;
    unitCode: string | null;
    filters: Record<string, unknown>;
    rowCount: number | null;
    actor: MonthlyAuditActor;
  },
): Promise<{ id: string; exportedAt: string }> {
  const res = await client.query<{ id: string; exported_at: Date | string }>(
    `INSERT INTO analysis_export_audit_events (
       report_id, period_month, format, scope, unit_id, unit_code,
       filters, row_count, actor_id, actor_name
     )
     VALUES ($1::uuid, $2::date, $3, $4, $5::uuid, $6, $7::jsonb, $8, $9::uuid, $10)
     RETURNING id, exported_at`,
    [
      input.report.id,
      periodMonthDate(monthFromDate(input.report.period_month)),
      input.format,
      input.scope,
      input.unitId,
      input.unitCode,
      JSON.stringify(input.filters),
      input.rowCount,
      input.actor.id,
      input.actor.fullName,
    ],
  );
  const row = res.rows[0]!;
  return { id: row.id, exportedAt: iso(row.exported_at) };
}

export async function exportMonthlyCsv(
  pool: Pool,
  query: { month?: string; unitId?: string },
  actor: MonthlyAuditActor,
  options: MonthlyExportOptions,
): Promise<CsvExportResult> {
  const now = options.now ?? new Date();
  const timezone = options.appTimezone;
  const month = validateExplicitMonth(query.month, {
    now,
    timezone,
    env: options.env,
  });
  const unitId = query.unitId ?? null;
  return withTransaction(pool, async (client) => {
    const report = await loadReportRow(client, month);
    if (report === null) {
      throw periodNotClosedError();
    }
    const fleet = await loadFleetReportFromDb(client, report, unitId);
    let scope: 'flota' | 'unidad' = 'flota';
    let unitCode: string | null = null;
    const lines: string[] = [];
    let rowCount = 0;
    if (unitId === null) {
      lines.push(csvLine(FLEET_COLUMNS));
      for (const summary of fleet.units) {
        lines.push(
          csvLine(fleetRowValues(month, fleet.generatedAt, 'flota', summary)),
        );
        rowCount += 1;
      }
    } else {
      const summary = fleet.units[0];
      if (!summary) {
        throw new AppError(
          404,
          ERROR_CODES.ANALYSIS_UNIT_NOT_FOUND,
          'Unidad no encontrada en el informe.',
        );
      }
      scope = 'unidad';
      unitCode = summary.code;
      lines.push(csvLine([...FLEET_COLUMNS, ...UNIT_TRIP_COLUMNS]));
      const tripRows = await loadReportTripRows(client, report.id, { unitId });
      const periodTrips = tripRows.filter(
        (row) => row.reason_code !== 'fuera_de_periodo',
      );
      const summaryValues = fleetRowValues(month, fleet.generatedAt, 'unidad', summary);
      if (periodTrips.length === 0) {
        lines.push(
          csvLine([
            ...summaryValues,
            '',
            '',
            '',
            '',
            '',
            '',
            '',
            '',
            'reparto_del_tramo',
          ]),
        );
        rowCount += 1;
      } else {
        for (const row of periodTrips) {
          const fuel = (row.fuel ?? {}) as Record<string, unknown>;
          const totals = (fuel.totals ?? null) as Record<string, unknown> | null;
          const literals = totals ? String(totals.liters ?? '') : '';
          const cost = totals ? String(totals.costMxn ?? '') : '';
          lines.push(
            csvLine([
              ...summaryValues,
              row.trip_id,
              String(row.trip_number),
              row.operational_date,
              row.trip_status,
              row.comparable ? 'true' : 'false',
              row.reason_code ?? 'comparable',
              literals,
              cost,
              'reparto_del_tramo',
            ]),
          );
          rowCount += 1;
        }
      }
    }
    const content = `${lines.join('\r\n')}\r\n`;
    const audit = await insertExportAudit(client, {
      report,
      format: 'csv',
      scope,
      unitId,
      unitCode,
      filters: { month, unitId },
      rowCount,
      actor,
    });
    const filename =
      scope === 'unidad'
        ? `informe-mensual-${month}-unidad-${filenameUnitCode(unitCode ?? '')}.csv`
        : `informe-mensual-${month}-flota.csv`;
    return {
      filename,
      content,
      auditId: audit.id,
      auditAt: audit.exportedAt,
      rowCount,
    };
  });
}

export async function createMonthlyPrintAudit(
  pool: Pool,
  body: { month?: string; unitId?: string | null },
  actor: MonthlyAuditActor,
  options: MonthlyExportOptions,
): Promise<ExportAuditEvent> {
  const now = options.now ?? new Date();
  const timezone = options.appTimezone;
  const month = validateExplicitMonth(body.month, {
    now,
    timezone,
    env: options.env,
  });
  const unitId = body.unitId ?? null;
  return withTransaction(pool, async (client) => {
    const report = await loadReportRow(client, month);
    if (report === null) {
      throw periodNotClosedError();
    }
    let unitCode: string | null = null;
    if (unitId !== null) {
      const unitRes = await client.query<{ code: string }>(
        `SELECT code FROM units WHERE id = $1::uuid`,
        [unitId],
      );
      const unit = unitRes.rows[0];
      if (!unit) {
        throw new AppError(404, ERROR_CODES.ANALYSIS_UNIT_NOT_FOUND, 'Unidad no encontrada.');
      }
      const belongs = await client.query<{ unit_id: string }>(
        `SELECT unit_id FROM analysis_monthly_unit_reports
          WHERE report_id = $1::uuid AND unit_id = $2::uuid`,
        [report.id, unitId],
      );
      if (!belongs.rows[0]) {
        throw new AppError(
          404,
          ERROR_CODES.ANALYSIS_UNIT_NOT_FOUND,
          'Unidad no encontrada en el informe.',
        );
      }
      unitCode = unit.code;
    }
    const audit = await insertExportAudit(client, {
      report,
      format: 'impresion',
      scope: unitId === null ? 'flota' : 'unidad',
      unitId,
      unitCode,
      filters: { month, unitId },
      rowCount: null,
      actor,
    });
    return {
      id: audit.id,
      reportId: report.id,
      periodMonth: monthFromDate(report.period_month),
      format: 'impresion',
      scope: unitId === null ? 'flota' : 'unidad',
      unitId,
      unitCode,
      filters: { month, unitId },
      rowCount: null,
      actorId: actor.id,
      actorName: actor.fullName,
      exportedAt: audit.exportedAt,
    };
  });
}

