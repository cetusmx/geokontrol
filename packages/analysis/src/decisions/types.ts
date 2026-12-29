import type {
  DecisionNextResult,
  MonthlySampleStatus,
  MonthlyUnitComparabilityState,
} from '@geokontrol/core';

export interface DecisionUnitSnapshot {
  periodMonth: string;
  reportId: string;
  comparabilityState: MonthlyUnitComparabilityState;
  sampleStatus: MonthlySampleStatus;
  comparableTrips: number;
  consumption: unknown;
  deviation: unknown;
  expectedTime: unknown;
  arrival: unknown;
  recordedAt?: string | null;
}

export interface DecisionFleetSnapshot {
  periodMonth: string;
  reportId: string;
  comparableTrips: number;
  consumption: unknown;
  deviation: unknown;
  expectedTime: unknown;
  arrival: unknown;
  recordedAt?: string | null;
}

export type DecisionPeriodSnapshot =
  | { kind: 'missing'; period: string }
  | { kind: 'unit'; data: DecisionUnitSnapshot }
  | { kind: 'fleet'; data: DecisionFleetSnapshot };

export interface DecisionNextEvaluation {
  result: DecisionNextResult;
  delta: string | number | null;
  deltaUnit: string | null;
  reason: string | null;
  reasonDetail: string | null;
  evaluatedAt: string | null;
}
