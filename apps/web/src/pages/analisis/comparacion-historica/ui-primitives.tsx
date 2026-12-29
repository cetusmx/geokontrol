import type {
  MonthlyArrivalComparison,
  MonthlyConsumptionComparison,
  MonthlyDeviationComparison,
  MonthlyTimeComparison,
  MonthlyUnitComparabilityState,
} from '@geokontrol/core';
import {
  comparisonDisplay,
  directionPhrase,
  formatKmPerL,
  formatSignedMinutes,
  formatSignedPct,
  monthLabel,
  monthShortLabel,
} from './helpers.js';

export type PillVariant = 'ok' | 'warn' | 'danger' | 'neutral';

export function Pill({
  variant = 'neutral',
  children,
}: {
  variant?: PillVariant;
  children: React.ReactNode;
}) {
  const styles: Record<PillVariant, string> = {
    ok: 'bg-[var(--ok-bg)] text-[var(--ok-fg)]',
    warn: 'bg-[var(--warn-bg)] text-[var(--warn-fg)]',
    danger: 'bg-[var(--danger-bg)] text-[var(--danger-fg)]',
    neutral: 'bg-[var(--muted)] text-[var(--ink)]',
  };
  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-bold ${styles[variant]}`}
    >
      {children}
    </span>
  );
}
export function stateLabel(state: MonthlyUnitComparabilityState): string {
  switch (state) {
    case 'comparable':
      return 'comparable';
    case 'sin_referencia':
      return 'sin referencia';
    case 'muestra_insuficiente':
      return 'muestra insuficiente';
    case 'sin_datos_suficientes':
      return 'sin datos suficientes';
  }
}

export function stateVariant(state: MonthlyUnitComparabilityState): PillVariant {
  return state === 'comparable' ? 'ok' : 'warn';
}

export function UnitStatePills({ state }: { state: MonthlyUnitComparabilityState }) {
  return <Pill variant={stateVariant(state)}>{stateLabel(state)}</Pill>;
}
export function loadOnlyArrivalText(count: number): string {
  return `${count} ${count === 1 ? 'viaje' : 'viajes'} de solo carga sin arribo`;
}
function ComparisonValue({
  status,
  reason,
  reasonDetail,
  kind,
  children,
}: {
  status: 'comparable' | 'no_comparable' | 'sin_comparacion';
  reason: Parameters<typeof comparisonDisplay>[1];
  reasonDetail: string | null | undefined;
  kind: 'previous' | 'interannual';
  children?: React.ReactNode;
}) {
  if (status !== 'comparable') {
    const display = comparisonDisplay(status, reason, reasonDetail, kind);
    return (
      <div>
        <div className="text-[12px] font-semibold">{display.primary}</div>
        <div className="text-[11.5px] text-[var(--ink-muted)]">{display.secondary}</div>
      </div>
    );
  }
  return <>{children}</>;
}

export function ConsumptionComparisonView({
  label,
  comparison,
  kind,
}: {
  label: string;
  comparison: MonthlyConsumptionComparison;
  kind: 'previous' | 'interannual';
}) {
  return (
    <div className="rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-2.5">
      <div className="text-[11px] font-bold uppercase text-[var(--ink-muted)]">{label}</div>
      <ComparisonValue
        status={comparison.status}
        reason={comparison.reason}
        reasonDetail={comparison.reasonDetail}
        kind={kind}
      >
        <div className="tnum text-[14px] font-bold">
          {formatKmPerL(comparison.basisConsumptionKmPerL)}
        </div>
        <div className="tnum text-[12px]">
          {formatSignedPct(comparison.deltaPct)} ·{' '}
          {directionPhrase(comparison.direction, monthShortLabel(comparison.basisPeriod))}
        </div>
        <div className="text-[11.5px] text-[var(--ink-muted)]">
          {monthLabel(comparison.basisPeriod)}: {formatKmPerL(comparison.basisConsumptionKmPerL)}
        </div>
      </ComparisonValue>
    </div>
  );
}

export function DeviationComparisonView({
  label,
  comparison,
  kind,
}: {
  label: string;
  comparison: MonthlyDeviationComparison;
  kind: 'previous' | 'interannual';
}) {
  return (
    <div className="rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-2.5">
      <div className="text-[11px] font-bold uppercase text-[var(--ink-muted)]">{label}</div>
      <ComparisonValue
        status={comparison.status}
        reason={comparison.reason}
        reasonDetail={comparison.reasonDetail}
        kind={kind}
      >
        <div className="tnum text-[12.5px]">
          {comparison.basis.sustainedExits} salidas ·{' '}
          {(comparison.basis.distanceOutsideM / 1000).toFixed(1)} km ·{' '}
          {comparison.basis.timeOutsideMinutes} min
        </div>
        <div className="tnum text-[12px]">
          Δ {comparison.delta.sustainedExits >= 0 ? '+' : ''}
          {comparison.delta.sustainedExits} salidas ·{' '}
          {comparison.delta.distanceOutsideM >= 0 ? '+' : ''}
          {(comparison.delta.distanceOutsideM / 1000).toFixed(1)} km ·{' '}
          {comparison.delta.timeOutsideMinutes >= 0 ? '+' : ''}
          {comparison.delta.timeOutsideMinutes} min
        </div>
      </ComparisonValue>
    </div>
  );
}

export function TimeComparisonView({
  label,
  comparison,
  kind,
}: {
  label: string;
  comparison: MonthlyTimeComparison;
  kind: 'previous' | 'interannual';
}) {
  return (
    <div className="rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-2.5">
      <div className="text-[11px] font-bold uppercase text-[var(--ink-muted)]">{label}</div>
      <ComparisonValue
        status={comparison.status}
        reason={comparison.reason}
        reasonDetail={comparison.reasonDetail}
        kind={kind}
      >
        <div className="tnum text-[14px] font-bold">
          {formatSignedMinutes(comparison.basisAverageDiffMinutes)}
        </div>
        <div className="tnum text-[12px]">
          Δ promedio: {formatSignedMinutes(comparison.deltaAverageDiffMinutes)}
        </div>
      </ComparisonValue>
    </div>
  );
}

export function ArrivalComparisonView({
  label,
  comparison,
  kind,
}: {
  label: string;
  comparison: MonthlyArrivalComparison;
  kind: 'previous' | 'interannual';
}) {
  return (
    <div className="rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-2.5">
      <div className="text-[11px] font-bold uppercase text-[var(--ink-muted)]">{label}</div>
      <ComparisonValue
        status={comparison.status}
        reason={comparison.reason}
        reasonDetail={comparison.reasonDetail}
        kind={kind}
      >
        <div className="tnum text-[14px] font-bold">
          {formatSignedMinutes(comparison.basisAverageArrivalDiffMinutes)}
        </div>
        <div className="tnum text-[12px]">
          {comparison.basisMeasuredStops} paradas medidas · Δ{' '}
          {formatSignedMinutes(comparison.deltaAverageArrivalDiffMinutes)}
        </div>
      </ComparisonValue>
    </div>
  );
}
