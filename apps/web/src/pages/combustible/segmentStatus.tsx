import type {
  FuelSegmentCompleteness,
  FuelSegmentComparison,
  FuelSegmentReason,
  FuelSegmentSummary,
} from '@geokontrol/core';
import { SEGMENT_REASON_LABELS } from './format.js';

export function comparisonNoReference(comparison: FuelSegmentComparison): boolean {
  return (
    comparison.referenceKmPerL === null ||
    comparison.incompleteReasons.some((reason) => reason.code === 'sin_referencia')
  );
}

export function noComparableDetail(
  comparison: FuelSegmentComparison | null | undefined,
  completeness?: FuelSegmentCompleteness,
): string {
  if (!comparison) return 'incompleto';
  const codes = new Set(comparison.incompleteReasons.map((reason) => reason.code));
  const noReference = comparison.referenceKmPerL === null || codes.has('sin_referencia');
  const incomplete =
    completeness === 'incompleto' ||
    [...codes].some((code) => code !== 'sin_referencia');
  return (
    [noReference ? 'sin referencia' : null, incomplete ? 'incompleto' : null]
      .filter(Boolean)
      .join(' · ') || 'incompleto'
  );
}

export function dedupeReasons(reasons: readonly FuelSegmentReason[]): FuelSegmentReason[] {
  const seen = new Set<string>();
  return reasons.filter((reason) => {
    const key = `${reason.code}|${reason.tripId ?? ''}|${reason.detail ?? ''}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function reasonText(reason: FuelSegmentReason): string {
  return reason.detail ?? SEGMENT_REASON_LABELS[reason.code] ?? reason.code;
}

export function reasonsText(reasons: readonly FuelSegmentReason[]): string {
  return dedupeReasons(reasons).map(reasonText).join(' · ');
}

export function segmentReasonsText(segment: FuelSegmentSummary): string {
  return reasonsText([
    ...segment.incompleteReasons,
    ...(segment.comparison?.incompleteReasons ?? []),
  ]);
}

export function SegmentStatusPills({ segment }: { segment: FuelSegmentSummary }) {
  const pills: Array<{ label: string; className: string }> = [
    {
      label: segment.status,
      className: 'bg-[var(--muted)] text-[var(--ink)]',
    },
  ];
  if (segment.status === 'cerrado') {
    pills.push({
      label: segment.completeness === 'sin_calcular' ? 'sin calcular' : segment.completeness,
      className:
        segment.completeness === 'completo'
          ? 'bg-[var(--ok-bg)] text-[var(--ok-fg)]'
          : segment.completeness === 'incompleto'
            ? 'bg-[var(--warn-bg)] text-[var(--warn-fg)]'
            : 'bg-[var(--muted)] text-[var(--ink)]',
    });
    if (segment.comparison && comparisonNoReference(segment.comparison)) {
      pills.push({ label: 'sin referencia', className: 'bg-[var(--warn-bg)] text-[var(--warn-fg)]' });
    }
    if (segment.isFrozen) {
      pills.push({ label: 'firme', className: 'bg-[var(--muted)] text-[var(--ink)]' });
    } else {
      pills.push({ label: 'en conciliación', className: 'bg-[var(--muted)] text-[var(--ink)]' });
    }
  }
  return (
    <span className="flex flex-wrap gap-1.5">
      {pills.map((pill) => (
        <span
          key={pill.label}
          className={`inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11.5px] font-bold ${pill.className}`}
        >
          {pill.label}
        </span>
      ))}
    </span>
  );
}
