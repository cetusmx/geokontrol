import type { Pool } from 'pg';
import {
  ANALYSIS_SUMMARY_CALCULATOR_VERSION,
  AnalysisCancelledSummaryPayloadSchema,
  AnalysisSummaryPayloadSchema,
  AppError,
  ERROR_CODES,
  type AnalysisMapBlock,
  type AnalysisMapPlannedRoute,
  type AnalysisReason,
  type AnalysisSummaryPayload,
  type AnalysisTripDetail,
} from '@geokontrol/core';
import { analysisReason, collectSummaryReasons, computeFreeze } from '@geokontrol/analysis';
import { withRepeatableReadReadOnly, type DbClient } from '../db.js';
import {
  ANALYSIS_TRIP_SELECT,
  isoOrNull,
  mapAnalysisTripListItem,
  parseJsonObject,
  type AnalysisTripRow,
} from './shared.js';

interface SummaryRow {
  status: 'pendiente' | 'en_calculo' | 'listo';
  calculated_at: Date | string | null;
  calculator_version: number | string;
  content: unknown;
  fuel: unknown;
}

function parseGeometry(raw: unknown): Array<{ lat: number; lng: number }> {
  if (!Array.isArray(raw)) return [];
  const points: Array<{ lat: number; lng: number }> = [];
  for (const entry of raw) {
    if (entry === null || typeof entry !== 'object') continue;
    const lat = Number((entry as { lat?: unknown }).lat);
    const lng = Number((entry as { lng?: unknown }).lng);
    if (Number.isFinite(lat) && Number.isFinite(lng)) points.push({ lat, lng });
  }
  return points;
}

async function loadPlannedRoute(
  client: DbClient,
  routeVersionId: string | null,
  tripId: string,
): Promise<AnalysisMapPlannedRoute | null> {
  if (routeVersionId === null) return null;
  const res = await client.query<{
    version: number | string;
    geometry: unknown;
    total_duration_seconds: number | string;
    total_distance_meters: number | string;
    computed_at: Date | string;
  }>(
    `SELECT version, geometry, total_duration_seconds, total_distance_meters, computed_at
       FROM trip_planned_routes
      WHERE id = $1 AND trip_id = $2`,
    [routeVersionId, tripId],
  );
  const row = res.rows[0];
  if (!row) return null;
  const geometry = parseGeometry(row.geometry);
  if (geometry.length === 0) return null;
  return {
    version: Number(row.version),
    geometry,
    totalDurationSeconds: Number(row.total_duration_seconds),
    totalDistanceMeters: Number(row.total_distance_meters),
    computedAt: new Date(row.computed_at).toISOString(),
  };
}

export function normalizeSummary(
  content: Record<string, unknown>,
  fuel: Record<string, unknown>,
):
  | AnalysisSummaryPayload
  | ReturnType<typeof AnalysisCancelledSummaryPayloadSchema.parse>
  | null {
  if (content.cancelled === true) {
    const parsed = AnalysisCancelledSummaryPayloadSchema.safeParse(content);
    return parsed.success ? parsed.data : null;
  }
  const parsed = AnalysisSummaryPayloadSchema.safeParse({
    ...content,
    calculatorVersion: content.calculatorVersion ?? ANALYSIS_SUMMARY_CALCULATOR_VERSION,
    fuel,
  });
  if (!parsed.success) return null;
  const summary = parsed.data;
  const reasons = collectSummaryReasons({
    verdict: summary.verdict,
    time: summary.time,
    stops: summary.stops,
    corridor: summary.corridor,
    fuel: summary.fuel,
  });
  return {
    ...summary,
    reasons,
    inputs: {
      ...summary.inputs,
      fuelSegmentIds: [...new Set(summary.fuel.items.map((item) => item.segmentId))],
    },
    freeze: computeFreeze(summary.verdict, summary.fuel),
  };
}

export async function loadAnalysisTripDetail(
  pool: Pool,
  tripId: string,
): Promise<AnalysisTripDetail> {
  return withRepeatableReadReadOnly(pool, async (client) => {
    const tripRes = await client.query<AnalysisTripRow>(
      `${ANALYSIS_TRIP_SELECT}
        WHERE t.id = $1`,
      [tripId],
    );
    const tripRow = tripRes.rows[0];
    if (!tripRow) {
      throw new AppError(404, ERROR_CODES.TRIP_NOT_FOUND, 'Viaje no encontrado.');
    }
    if (tripRow.status === 'asignado' || tripRow.status === 'en_curso') {
      throw new AppError(
        409,
        ERROR_CODES.TRIP_NOT_PAST,
        'Este viaje no es un viaje pasado: solo se pueden consultar viajes cerrados o cancelados.',
      );
    }

    const base = mapAnalysisTripListItem(tripRow);
    const summaryRes = await client.query<SummaryRow>(
      `SELECT status, calculated_at, calculator_version, content, fuel
         FROM analysis_trip_summaries
        WHERE trip_id = $1`,
      [tripId],
    );
    const summaryRow = summaryRes.rows[0];
    const summaryStatus = summaryRow?.status ?? 'pendiente';

    if (!summaryRow || summaryStatus !== 'listo') {
      const code = summaryStatus === 'en_calculo' ? 'resumen_en_calculo' : 'resumen_pendiente';
      const reasons: AnalysisReason[] = [analysisReason(code, 'resumen')];
      return {
        ...base,
        summaryStatus,
        calculatedAt: isoOrNull(summaryRow?.calculated_at),
        summary: null,
        map: null,
        reasons,
      };
    }

    const content = parseJsonObject(summaryRow.content);
    const fuel = parseJsonObject(summaryRow.fuel);
    if (content === null || fuel === null) {
      const reasons: AnalysisReason[] = [analysisReason('resumen_pendiente', 'resumen')];
      return {
        ...base,
        summaryStatus: 'pendiente',
        summary: null,
        map: null,
        reasons,
      };
    }

    const summary = normalizeSummary(content, fuel);
    if (summary === null) {
      const reasons: AnalysisReason[] = [analysisReason('resumen_pendiente', 'resumen')];
      return {
        ...base,
        summaryStatus: 'pendiente',
        summary: null,
        map: null,
        reasons,
      };
    }
    let map: AnalysisMapBlock | null = null;
    if (!('cancelled' in summary)) {
      const routeVersionId = summary.inputs.routeVersionId;
      const plannedRoute = await loadPlannedRoute(client, routeVersionId, tripId);
      map = {
        tripId,
        plannedRoute,
        corridorWidthM: summary.corridor.corridorWidthM,
        deviationSegments: summary.corridor.deviation.segments,
      };
    }

    return {
      ...base,
      summaryStatus: 'listo',
      calculatedAt: isoOrNull(summaryRow.calculated_at),
      summary,
      map,
      reasons: summary.reasons,
    };
  });
}
