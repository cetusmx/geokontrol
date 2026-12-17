import type {
  AnalysisReason,
  AnalysisVerdictBlock,
  TripVerdict,
} from '@geokontrol/core';
import { analysisReason, isoOrNull } from './reasons.js';

export interface VerdictRowInput {
  verdict: TripVerdict;
  coverageRatio: number | null;
  threshold: number | null;
  ruleVersion: number | null;
  evaluatedAt: Date | string | null;
  frozenAt: Date | string | null;
  excludedBy: string | null;
  excludedByName: string | null;
  exclusionReason: string | null;
}

export function buildVerdictBlock(
  row: VerdictRowInput | null,
): AnalysisVerdictBlock {
  if (row === null) {
    return {
      verdict: null,
      comparable: false,
      coverageRatio: null,
      threshold: null,
      ruleVersion: null,
      evaluatedAt: null,
      frozenAt: null,
      excludedBy: null,
      excludedByName: null,
      excludedAt: null,
      exclusionReason: null,
      reasons: [analysisReason('veredicto_pendiente', 'veredicto')],
    };
  }

  const reasons: AnalysisReason[] = [];
  const comparable = row.verdict === 'completo';
  if (row.verdict === 'incompleto') {
    reasons.push(analysisReason('veredicto_incompleto', 'veredicto'));
  } else if (row.verdict === 'excluido') {
    reasons.push(
      analysisReason('veredicto_excluido', 'veredicto', {
        detail: row.exclusionReason ?? undefined,
      }),
    );
  }
  if (
    row.coverageRatio !== null &&
    row.threshold !== null &&
    row.coverageRatio < row.threshold
  ) {
    reasons.push(
      analysisReason('cobertura_insuficiente', 'veredicto', {
        detail: `Cobertura de telemetría insuficiente (${row.coverageRatio} < ${row.threshold})`,
      }),
    );
  }

  const excluded = row.verdict === 'excluido';
  return {
    verdict: row.verdict,
    comparable,
    coverageRatio: row.coverageRatio,
    threshold: row.threshold,
    ruleVersion: row.ruleVersion,
    evaluatedAt: isoOrNull(row.evaluatedAt),
    frozenAt: isoOrNull(row.frozenAt),
    excludedBy: row.excludedBy,
    excludedByName: row.excludedByName,
    excludedAt: excluded
      ? (isoOrNull(row.evaluatedAt) ?? isoOrNull(row.frozenAt))
      : null,
    exclusionReason: row.exclusionReason,
    reasons,
  };
}
