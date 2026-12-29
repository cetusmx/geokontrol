import type {
  FuelSegmentCompleteness,
  FuelSegmentReason,
  FuelSegmentStatus,
  FuelTripPortionValue,
  MonthlyArrivalBlock,
  MonthlyConsumptionBlock,
  MonthlyDeviationBlock,
  MonthlyExpectedTimeBlock,
  MonthlyReasonCode,
  MonthlyTripMetrics,
  MonthlyUnitComparabilityState,
} from '@geokontrol/core';

export interface FuelPieceForMonthly {
  tripId: string;
  segmentId: string;
  unitId: string;
  portion: FuelTripPortionValue;
  distanceM: number;
  shareRatio: string;
  litersAttributed: string;
  costMxnAttributed: string;
  attributionKind: 'reparto_del_tramo';
  calculatedAt: Date | string;
  segmentStatus: FuelSegmentStatus;
  openedAt: Date | string;
  closedAt: Date | string | null;
  segmentFrozenAt: Date | string | null;
  completeness: FuelSegmentCompleteness;
  incompleteReasons: FuelSegmentReason[];
  segmentLiters: string;
  segmentCostMxn: string;
  segmentCalculatedAt: Date | string | null;
  referenceL100km: string | null;
  comparisonEvaluatedAt: Date | string | null;
}

export interface AggregateTripInput {
  tripId: string;
  unitId: string;
  isLoadOnly: boolean;
  comparable: boolean;
  metrics: MonthlyTripMetrics;
}

export interface UnitAggregateIdentity {
  id: string;
  code: string;
  plate: string | null;
  isActive: boolean;
  fuelReferenceL100km: string | null;
}

export interface UnitReferenceSnapshot {
  referenceL100km: string | null;
  referenceKmPerL: string | null;
  hasReference: boolean;
  source: 'fuel_segment_comparisons' | 'units_snapshot' | 'ninguna';
  segmentId: string | null;
  evaluatedAt: string | null;
}

export interface UnitSampleSnapshot {
  minComparableTrips: number;
  minComparableKm: string;
  comparableTrips: number;
  totalTrips: number;
  periodDistanceKm: string;
  meetsThreshold: boolean;
  status: 'suficiente' | 'insuficiente' | 'sin_datos';
}

export type ConsumptionBlockBare = Omit<MonthlyConsumptionBlock, 'comparisons'>;
export type DeviationBlockBare = Omit<MonthlyDeviationBlock, 'comparisons'>;
export type ExpectedTimeBlockBare = Omit<MonthlyExpectedTimeBlock, 'comparisons'>;
export type ArrivalBlockBare = Omit<MonthlyArrivalBlock, 'comparisons'>;

export interface IncompleteSegmentInput {
  unitId: string;
  unitCode: string;
  piece: FuelPieceForMonthly;
}

export interface IncompleteSegmentRow {
  unitId: string;
  unitCode: string;
  segmentId: string;
  segmentStatus: FuelSegmentStatus;
  openedAt: string;
  closedAt: string | null;
  liters: string | null;
  costMxn: string | null;
  attributionKind: 'reparto_del_tramo';
  completeness: FuelSegmentCompleteness;
  incompleteReasons: FuelSegmentReason[];
  reasonCodes: MonthlyReasonCode[];
  frozenAt: string | null;
  calculatedAt: string | null;
}

export interface UnitAggregateResult {
  unit: UnitAggregateIdentity;
  sample: UnitSampleSnapshot;
  comparabilityState: MonthlyUnitComparabilityState;
  comparable: boolean;
  reference: UnitReferenceSnapshot;
  consumption: ConsumptionBlockBare;
  deviation: DeviationBlockBare;
  expectedTime: ExpectedTimeBlockBare;
  arrival: ArrivalBlockBare;
  rawData: Record<string, unknown>;
  incompleteSegments: IncompleteSegmentRow[];
}
