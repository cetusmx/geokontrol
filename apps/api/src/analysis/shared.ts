import {
  AppError,
  ERROR_CODES,
  type AnalysisComparabilityCode,
  type AnalysisTripListItem,
  type CloseSource,
  type TripStatus,
  type TripVerdict,
} from '@geokontrol/core';

export function iso(value: Date | string): string {
  return new Date(value).toISOString();
}

export function isoOrNull(value: Date | string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function parseJsonObject(value: unknown): Record<string, unknown> | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value) as unknown;
      return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : null;
    } catch {
      return null;
    }
  }
  return typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export function parseJsonArray<T>(value: unknown): T[] {
  if (Array.isArray(value)) return value as T[];
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value) as unknown;
      return Array.isArray(parsed) ? (parsed as T[]) : [];
    } catch {
      return [];
    }
  }
  return [];
}

export function validationError(
  fields: Record<string, string[]>,
  message = 'Datos de entrada inválidos.',
): AppError {
  return new AppError(400, ERROR_CODES.VALIDATION_ERROR, message, fields);
}

export interface AnalysisTripRow {
  id: string;
  trip_number: number | string;
  operational_date: string;
  status: TripStatus;
  unit_id: string;
  unit_code: string;
  unit_plate: string | null;
  planned_departure_at: Date | string;
  planned_return_at: Date | string | null;
  started_at: Date | string | null;
  closed_at: Date | string | null;
  close_source: CloseSource | null;
  closed_by_name: string | null;
  close_reason: string | null;
  cancelled_at: Date | string | null;
  cancel_reason: string | null;
  delivery_stop_count: number | string;
  verdict: TripVerdict | null;
  evaluated_at: Date | string | null;
  frozen_at: Date | string | null;
  excluded_by_name: string | null;
  exclusion_reason: string | null;
  summary_status: 'pendiente' | 'en_calculo' | 'listo' | null;
  calculated_at: Date | string | null;
}

const ANALYSIS_TRIP_SELECT_COLUMNS = `SELECT t.id,
       t.trip_number,
       t.operational_date::text AS operational_date,
       t.status,
       t.unit_id,
       u.code AS unit_code,
       u.plate AS unit_plate,
       t.planned_departure_at,
       t.planned_return_at,
       t.started_at,
       t.closed_at,
       t.close_source,
       uc.full_name AS closed_by_name,
       CASE
         WHEN t.close_source = 'manual' THEN (
           SELECT de.payload->>'reason'
             FROM dispatch_events de
            WHERE de.entity_type = 'trip'
              AND de.entity_id = t.id
              AND de.event_type = 'trip_closed'
            ORDER BY de.created_at DESC, de.id DESC
            LIMIT 1
         )
         ELSE NULL
       END AS close_reason,
       t.cancelled_at,
       t.cancel_reason,
       (SELECT count(*)
          FROM trip_stops ts
         WHERE ts.trip_id = t.id
           AND ts.stop_type = 'entrega') AS delivery_stop_count,
       v.verdict,
       v.evaluated_at,
       v.frozen_at,
       ue.full_name AS excluded_by_name,
       v.exclusion_reason,
       s.status AS summary_status,
       s.calculated_at`;

const ANALYSIS_TRIP_FROM = `  FROM trips t
  JOIN units u ON u.id = t.unit_id
  LEFT JOIN users uc ON uc.id = t.closed_by
  LEFT JOIN trip_verdicts v ON v.trip_id = t.id
  LEFT JOIN users ue ON ue.id = v.excluded_by
  LEFT JOIN analysis_trip_summaries s ON s.trip_id = t.id`;

export const ANALYSIS_TRIP_SELECT = `${ANALYSIS_TRIP_SELECT_COLUMNS}
${ANALYSIS_TRIP_FROM}`;

export const ANALYSIS_SUMMARIES_SELECT = `${ANALYSIS_TRIP_SELECT_COLUMNS},
       s.content,
       s.fuel
${ANALYSIS_TRIP_FROM}`;

export function mapAnalysisTripListItem(row: AnalysisTripRow): AnalysisTripListItem {
  const status = row.status;
  const verdict = row.verdict ?? null;
  const cancelled = status === 'cancelado';
  const nonComparable = cancelled || verdict === null || verdict !== 'completo';

  let nonComparableCode: AnalysisComparabilityCode | null = null;
  let nonComparableReason: string | null = null;
  if (cancelled) {
    nonComparableCode = 'cancelado';
    nonComparableReason =
      row.cancel_reason ?? 'Viaje cancelado antes de salir; sin métricas de comparación';
  } else if (verdict === 'excluido') {
    nonComparableCode = 'excluido';
    nonComparableReason = row.exclusion_reason ?? 'Viaje excluido de la comparación';
  } else if (verdict === 'incompleto') {
    nonComparableCode = 'incompleto';
    nonComparableReason = 'Veredicto incompleto de continuidad';
  } else if (verdict === null) {
    nonComparableCode = 'sin_veredicto';
    nonComparableReason = 'Sin veredicto (pendiente de evaluación)';
  }

  const deliveryStopCount = Number(row.delivery_stop_count ?? 0);
  const excludedAt =
    verdict === 'excluido'
      ? (isoOrNull(row.evaluated_at) ?? isoOrNull(row.frozen_at))
      : null;

  return {
    id: row.id,
    tripNumber: Number(row.trip_number),
    operationalDate: row.operational_date,
    status,
    unit: {
      id: row.unit_id,
      code: row.unit_code,
      plate: row.unit_plate,
    },
    plannedDepartureAt: iso(row.planned_departure_at),
    plannedReturnAt: isoOrNull(row.planned_return_at),
    startedAt: isoOrNull(row.started_at),
    closedAt: isoOrNull(row.closed_at),
    closeSource: row.close_source,
    closedByName: row.closed_by_name,
    closeReason: row.close_source === 'manual' ? row.close_reason : null,
    cancelledAt: isoOrNull(row.cancelled_at),
    cancelReason: row.cancel_reason,
    deliveryStopCount,
    isLoadOnly: deliveryStopCount === 0,
    verdict,
    evaluatedAt: isoOrNull(row.evaluated_at),
    verdictFrozenAt: isoOrNull(row.frozen_at),
    excludedByName: row.excluded_by_name,
    excludedAt,
    exclusionReason: row.exclusion_reason,
    nonComparable,
    nonComparableCode,
    nonComparableReason,
    summaryStatus: row.summary_status ?? 'pendiente',
    calculatedAt: isoOrNull(row.calculated_at),
  };
}
