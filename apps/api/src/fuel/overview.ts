import type { Pool } from 'pg';
import {
  dayRangeInTimezone,
  type FleetContext,
  type FleetFuelSummary,
  type FleetUnitFuelSummary,
  type FuelSegmentComparison,
  type FuelSegmentSummary,
  type FuelUnitListResponse,
} from '@geokontrol/core';
import {
  computeAccumulatedConsumption,
  computeFleetContext,
  l100kmToKmPerL,
} from '@geokontrol/fuel';
import { withRepeatableReadReadOnly } from '../db.js';
import {
  mapComparison,
  mapSegmentSummary,
  type ComparisonDbRow,
  type SegmentDbRow,
} from './segments.js';
import { formatFixed, iso, resolveFuelOverviewDateRange } from './shared.js';

export interface ListFuelOverviewOptions {
  unitId?: string;
  from?: string;
  to?: string;
  appTimezone: string;
}

interface UnitOverviewRow {
  id: string;
  code: string;
  plate: string | null;
  is_active: boolean;
  fuel_reference_l100km: string | null;
}

/**
 * Origen mínimo de unidades para los filtros históricos de `Tramos`, `Cargas`
 * y `Vista global` (`AD-55`): todas, activas primero y luego por código. La
 * captura de cargas sigue usando solo las activas de `dispatch/catalogs`.
 */
export async function listFuelUnits(pool: Pool): Promise<FuelUnitListResponse> {
  const res = await pool.query<{
    id: string;
    code: string;
    plate: string | null;
    is_active: boolean;
  }>(
    `SELECT id, code, plate, is_active
       FROM units
      ORDER BY is_active DESC, code ASC`,
  );
  return {
    items: res.rows.map((row) => ({
      id: row.id,
      code: row.code,
      plate: row.plate,
      isActive: row.is_active,
    })),
  };
}

/**
 * Vista global (`E04-REQ-69`..`E04-REQ-72`, `AD-53`): el promedio de flota es
 * contexto ponderado por km de los tramos cerrados completos con distancia > 0
 * y comparación vigente; los incompletos quedan fuera y se listan aparte. El
 * promedio nunca se usa como referencia de la fila de una unidad.
 */
export async function loadFuelOverview(
  pool: Pool,
  options: ListFuelOverviewOptions,
): Promise<FleetFuelSummary> {
  const effectiveRange = resolveFuelOverviewDateRange({
    from: options.from,
    to: options.to,
    appTimezone: options.appTimezone,
  });

  const filters: string[] = [];
  const params: unknown[] = [];
  const push = (value: unknown): string => {
    params.push(value);
    return `$${params.length}`;
  };

  const unitId = options.unitId?.toLowerCase();
  if (unitId) filters.push(`s.unit_id = ${push(unitId)}`);
  const fromRange = dayRangeInTimezone(options.appTimezone, effectiveRange.from);
  filters.push(`s.closed_at >= ${push(fromRange.from)}::timestamptz`);
  const toRange = dayRangeInTimezone(options.appTimezone, effectiveRange.to);
  filters.push(`s.closed_at < ${push(toRange.to)}::timestamptz`);
  const filterSql = `WHERE s.status = 'cerrado' AND ${filters.join(' AND ')}`;

  const unitsParams: unknown[] = [];
  let unitsWhere = '';
  if (unitId) {
    unitsParams.push(unitId);
    unitsWhere = 'WHERE u.id = $1';
  }

  return withRepeatableReadReadOnly(pool, async (client) => {
    const unitsRes = await client.query<UnitOverviewRow>(
      `SELECT u.id, u.code, u.plate, u.is_active, u.fuel_reference_l100km
         FROM units u
         ${unitsWhere}
        ORDER BY u.is_active DESC, u.code ASC`,
      unitsParams,
    );
    const segmentsRes = await client.query<SegmentDbRow>(
      `SELECT s.id,
              s.unit_id,
              u.code AS unit_code,
              s.opened_by_load_id,
              s.closed_by_load_id,
              s.opened_at,
              s.closed_at,
              s.status,
              s.liters,
              s.cost_mxn,
              s.observed_distance_m,
              s.estimated_distance_m,
              s.distance_m,
              s.completeness,
              s.incomplete_reasons,
              s.frozen_at,
              s.calculated_at
         FROM fuel_segments s
         JOIN units u ON u.id = s.unit_id
         ${filterSql}
        ORDER BY s.closed_at DESC, s.id DESC`,
      params,
    );

    const segments = segmentsRes.rows;
    const comparisonBySegment = new Map<string, FuelSegmentComparison>();
    if (segments.length > 0) {
      const comparisonRes = await client.query<ComparisonDbRow>(
        `SELECT id,
                segment_id,
                version,
                evaluated_at,
                reference_l100km,
                consumption_l100km,
                deviation_pct,
                is_complete,
                incomplete_reasons,
                is_current
           FROM fuel_segment_comparisons
          WHERE segment_id = ANY($1::uuid[])
            AND is_current`,
        [segments.map((row) => row.id)],
      );
      for (const row of comparisonRes.rows) {
        comparisonBySegment.set(row.segment_id, mapComparison(row));
      }
    }

    const segmentsByUnit = new Map<string, SegmentDbRow[]>();
    const completeSegmentIds = new Set<string>();
    const completeForFleet: Array<{ liters: string; distanceM: number }> = [];
    const incompleteSegments: FuelSegmentSummary[] = [];

    for (const segment of segments) {
      const unitSegments = segmentsByUnit.get(segment.unit_id);
      if (unitSegments) unitSegments.push(segment);
      else segmentsByUnit.set(segment.unit_id, [segment]);

      const distanceM = Number(segment.distance_m);
      const comparison = comparisonBySegment.get(segment.id) ?? null;
      const countedComplete =
        segment.completeness === 'completo' && distanceM > 0 && comparison !== null;
      if (countedComplete) {
        completeSegmentIds.add(segment.id);
        completeForFleet.push({ liters: formatFixed(segment.liters, 2), distanceM });
      } else {
        incompleteSegments.push(mapSegmentSummary(segment, comparison));
      }
    }

    const fleetComputed = computeFleetContext(completeForFleet, incompleteSegments.length);
    const fleet: FleetContext = {
      averageL100km: fleetComputed.averageL100km,
      averageKmPerL: fleetComputed.averageKmPerL,
      totalDistanceM: fleetComputed.totalDistanceM,
      totalLiters: fleetComputed.totalLiters,
      segmentCount: fleetComputed.segmentCount,
      incompleteSegmentCount: fleetComputed.incompleteSegmentCount,
    };

    const units: FleetUnitFuelSummary[] = unitsRes.rows.map((unit) => {
      const unitSegments = segmentsByUnit.get(unit.id) ?? [];
      const completeSegments = unitSegments.filter((segment) =>
        completeSegmentIds.has(segment.id),
      );
      const completeForAccumulated = completeSegments.map((segment) => ({
        liters: formatFixed(segment.liters, 2),
        distanceM: Number(segment.distance_m),
      }));
      const accumulated = computeAccumulatedConsumption(completeForAccumulated);
      const referenceL100km =
        unit.fuel_reference_l100km === null
          ? null
          : formatFixed(unit.fuel_reference_l100km, 2);
      const latestRow = unitSegments.find((segment) => comparisonBySegment.has(segment.id));
      const latestComparison = latestRow
        ? (comparisonBySegment.get(latestRow.id) ?? null)
        : null;

      return {
        unitId: unit.id,
        code: unit.code,
        plate: unit.plate,
        isActive: unit.is_active,
        referenceL100km,
        referenceKmPerL: l100kmToKmPerL(referenceL100km),
        hasReference: referenceL100km !== null,
        closedSegmentCount: unitSegments.length,
        completeSegmentCount: completeSegments.length,
        incompleteSegmentCount: unitSegments.length - completeSegments.length,
        totalDistanceM: accumulated.totalDistanceM,
        totalLiters: accumulated.totalLiters,
        consumptionL100km: accumulated.consumptionL100km,
        consumptionKmPerL: accumulated.consumptionKmPerL,
        latestSegment:
          latestRow && latestComparison
            ? {
                segmentId: latestRow.id,
                closedAt: iso(latestRow.closed_at!),
                comparison: latestComparison,
              }
            : null,
      };
    });

    return {
      generatedAt: new Date().toISOString(),
      filters: {
        unitId: unitId ?? null,
        from: effectiveRange.from,
        to: effectiveRange.to,
      },
      fleet,
      units,
      incompleteSegments,
    };
  });
}
