import { Link } from 'react-router-dom';
import type {
  IncompleteSegmentSummary,
  MonthlyArrivalBlock,
  MonthlyArrivalComparison,
  MonthlyConsumptionBlock,
  MonthlyConsumptionComparison,
  MonthlyCoverage,
  MonthlyDeviationBlock,
  MonthlyDeviationComparison,
  MonthlyExpectedTimeBlock,
  MonthlyFleetContext,
  MonthlyFleetReport,
  MonthlyTimeComparison,
  MonthlyTripRow,
  MonthlyUnitComparabilityState,
  MonthlyUnitReport,
  MonthlyUnitSummary,
  MonthlyUnitTrackerCoverage,
  MonthlyPeriodMeta,
  NonComparableTripRow,
} from '@geokontrol/core';
import { formatDateOnly, formatDateTime, tripFolio } from '../format.js';
import {
  blockReasonText,
  comparisonDisplay,
  directionPhrase,
  formatKmPerL,
  formatSignedMinutes,
  formatSignedPct,
  groupedReasonEntries,
  incompleteSegmentReasonLabel,
  monthLabel,
  monthShortLabel,
  nonComparableDetail,
  nonComparableMetricsText,
  reasonLabel,
  sortedReasonEntries,
  tripDeepLink,
  TRIP_LABEL_DISPLAY,
} from './helpers.js';

type PillVariant = 'ok' | 'warn' | 'danger' | 'neutral';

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

function loadOnlyArrivalText(count: number): string {
  return `${count} ${count === 1 ? 'viaje' : 'viajes'} de solo carga sin arribo`;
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

export function FleetContextCard({
  context,
}: {
  context: MonthlyFleetContext;
}) {
  return (
    <section className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-3.5">
      <div className="mb-1 flex items-center justify-between gap-2">
        <h3 className="m-0 text-[14px] font-bold">Promedio de flota (contexto)</h3>
        <Pill variant="neutral">no es la vara</Pill>
      </div>
      <div className="tnum text-[22px] font-bold">
        {formatKmPerL(context.consumptionKmPerL)}
      </div>
      <p className="mt-1 text-[12px] text-[var(--ink-muted)]">
        Consumo ponderado por km de los tramos cerrados completos del periodo.
      </p>
      <div className="mt-2 flex flex-wrap gap-3 text-[12px] text-[var(--ink-muted)]">
        <span>
          Litros atribuidos (reparto del tramo):{' '}
          <strong className="tnum text-[var(--ink)]">{context.totalLiters} L</strong>
        </span>
        <span>
          Km: <strong className="tnum text-[var(--ink)]">{(context.totalDistanceM / 1000).toFixed(2)}</strong>
        </span>
        <span>
          Tramos cerrados completos:{' '}
          <strong className="tnum text-[var(--ink)]">{context.segmentCount}</strong>
        </span>
        <span>
          Tramos incompletos fuera:{' '}
          <strong className="tnum text-[var(--ink)]">{context.incompleteSegmentCount}</strong>
        </span>
      </div>
      <p className="mt-2 mb-0 text-[11.5px] text-[var(--ink-muted)]">{context.note}</p>
    </section>
  );
}

export function CoverageCard({
  coverage,
  incompleteCount,
  month,
  unitId,
}: {
  coverage: MonthlyCoverage;
  incompleteCount: number;
  month: string;
  unitId?: string | null;
}) {
  const params = new URLSearchParams();
  params.set('mes', month);
  if (unitId) params.set('unidad', unitId);
  const coveragePct =
    coverage.coverageRatio === null
      ? '—'
      : `${(coverage.coverageRatio * 100).toFixed(0)} %`;
  const reasons = sortedReasonEntries(coverage.byReason);
  return (
    <section
      data-testid="coverage-card"
      className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-3.5"
    >
      <div className="mb-1 flex items-center justify-between gap-2">
        <h3 className="m-0 text-[14px] font-bold">Cobertura de la muestra</h3>
        <Pill variant="ok">INV-9</Pill>
      </div>
      <div className="tnum text-[15px] font-bold">
        {coverage.comparableTrips} viajes comparables de {coverage.totalTrips} viajes del periodo
      </div>
      <div className="tnum text-[12.5px] text-[var(--ink-muted)]">
        Cobertura: {coveragePct}
      </div>
      <p className="mt-1 text-[12px] text-[var(--ink-muted)]">
        Ningún viaje no comparable suma en totales, promedios ni comparaciones (INV-9).
      </p>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {reasons.map(([reason, count]) => (
          <Link
            key={reason}
            to={`/analisis/comparacion-historica/no-comparables?${params.toString()}&motivo=${encodeURIComponent(reason)}`}
            className="gk-focus rounded-full border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-[11.5px] font-semibold"
          >
            {reasonLabel(reason)} ({count})
          </Link>
        ))}
      </div>
      <div className="mt-2 text-[12px]" data-testid="out-of-period-summary">
        Viajes fuera de periodo (operational_date fuera del mes):{' '}
        <strong className="tnum">{coverage.outOfPeriodCount}</strong>
        {coverage.outOfPeriodCount > 0 ? (
          <>
            {' · '}
            <Link
              to={`/analisis/comparacion-historica/no-comparables?${params.toString()}&motivo=fuera_de_periodo`}
              className="gk-focus font-semibold text-[var(--primary)]"
            >
              Ver fuera de periodo
            </Link>
          </>
        ) : null}
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[12px]">
        <span>
          Tramos fuera del consumo comparable:{' '}
          <strong className="tnum">{incompleteCount}</strong>
        </span>
        <Link
          to={`/analisis/comparacion-historica/no-comparables?${params.toString()}`}
          className="gk-focus font-semibold text-[var(--primary)]"
        >
          Ver viajes no comparables ({coverage.nonComparableTrips + coverage.outOfPeriodCount})
        </Link>
      </div>
    </section>
  );
}

export function UnitCoverageCard({
  unitCoverage,
  meta,
}: {
  unitCoverage: MonthlyUnitTrackerCoverage;
  meta: MonthlyPeriodMeta;
}) {
  return (
    <section className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-3.5">
      <div className="mb-1 flex items-center justify-between gap-2">
        <h3 className="m-0 text-[14px] font-bold">Cobertura de unidades</h3>
        <span className="text-[11.5px] text-[var(--ink-muted)]">KR-2.1</span>
      </div>
      <div className="text-[13px] font-semibold">
        {unitCoverage.unitsIncluded} unidades en el informe · {unitCoverage.unitsWithData}{' '}
        con datos · {unitCoverage.unitsByState.comparable} comparables ·{' '}
        {unitCoverage.unitsByState.sin_referencia} sin referencia ·{' '}
        {unitCoverage.unitsByState.muestra_insuficiente} muestra insuficiente ·{' '}
        {unitCoverage.unitsByState.sin_datos_suficientes} sin datos suficientes
      </div>
      <div className="mt-1 text-[12px] text-[var(--ink-muted)]">
        {meta.trackerDefinition.status === 'aprobada'
          ? unitCoverage.definitionText
          : `Cobertura de unidades con rastreador: pendiente de definición (E06-OQ-09). ${unitCoverage.definitionText}`}
      </div>
      <div className="mt-1 text-[12px] text-[var(--ink-muted)]">
        Con rastreador en el mes: {unitCoverage.unitsWithTracker} · con datos:{' '}
        {unitCoverage.unitsWithTrackerWithData} · comparables:{' '}
        {unitCoverage.unitsWithTrackerComparable}
      </div>
    </section>
  );
}

export function MethodNote({ note }: { note: string }) {
  return (
    <details className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-3">
      <summary className="cursor-pointer text-[13px] font-bold">Nota de método</summary>
      <p className="mt-2 mb-0 text-[12px] text-[var(--ink-muted)]">{note}</p>
    </details>
  );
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

function ConsumptionComparisonView({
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

function DeviationComparisonView({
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

function TimeComparisonView({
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

function ArrivalComparisonView({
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

export function UnitStateBanner({
  summary,
  month,
}: {
  summary: MonthlyUnitSummary;
  month: string;
}) {
  if (summary.comparabilityState === 'sin_referencia') {
    return (
      <div role="status" className="rounded-[8px] border border-[var(--warn-fg)] bg-[var(--warn-bg)] p-2.5 text-[12.5px] text-[var(--warn-fg)]">
        <strong>Sin referencia: la comparación contra referencia queda incompleta (INV-9).</strong>
        <div>El consumo del periodo se muestra, pero no se calcula desviación contra referencia.</div>
      </div>
    );
  }
  if (summary.comparabilityState === 'muestra_insuficiente') {
    return (
      <div role="status" className="rounded-[8px] border border-[var(--warn-fg)] bg-[var(--warn-bg)] p-2.5 text-[12.5px] text-[var(--warn-fg)]">
        <strong>
          Muestra insuficiente: {summary.sample.comparableTrips} viajes comparables y{' '}
          {Number(summary.sample.periodDistanceKm).toFixed(0)} km en el periodo; umbral
          configurado: {summary.sample.minComparableTrips} viajes comparables o{' '}
          {Number(summary.sample.minComparableKm)} km.
        </strong>
        <div>
          Los datos crudos se muestran solo como referencia: no se calcula desviación contra
          referencia ni promedio comparable y la unidad queda fuera de totales y promedios
          comparables (E06-REQ-50, E06-REQ-51).
        </div>
      </div>
    );
  }
  if (summary.comparabilityState === 'sin_datos_suficientes') {
    return (
      <div role="status" className="rounded-[8px] border border-[var(--warn-fg)] bg-[var(--warn-bg)] p-2.5 text-[12.5px] text-[var(--warn-fg)]">
        <strong>
          Sin datos suficientes: la unidad no tiene viajes comparables en {monthLabel(month)}.
        </strong>
        <div>
          Queda fuera de totales y promedios comparables (E06-REQ-52).
          {summary.sample.totalTrips > 0
            ? ` Sus ${summary.sample.totalTrips} viajes del periodo se listan en Viajes no comparables con su motivo.`
            : ''}
        </div>
      </div>
    );
  }
  return null;
}

export function ConsumptionBlockView({
  block,
  state,
  month,
  referenceKmPerL,
}: {
  block: MonthlyConsumptionBlock;
  state: MonthlyUnitComparabilityState;
  month: string;
  referenceKmPerL: string | null;
}) {
  const raw = state === 'muestra_insuficiente';
  return (
    <section className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-3.5">
      <h3 className="m-0 text-[15px] font-bold">Consumo de combustible</h3>
      <div className="text-[12px] text-[var(--ink-muted)]">Reparto del tramo</div>
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <span className="tnum text-[22px] font-bold">
          {state === 'sin_datos_suficientes' ? '—' : formatKmPerL(block.consumptionKmPerL)}
        </span>
        {raw && block.consumptionKmPerL !== null ? (
          <Pill variant="warn">dato crudo · no comparable</Pill>
        ) : null}
      </div>
      <p className="mt-1 text-[11.5px] text-[var(--ink-muted)]">
        Consumo mensual en km/L con una sola conversión; Σ litros atribuidos / Σ km × 100 de
        los tramos cerrados completos se conserva en L/100 km en el informe. La vista no
        recalcula.
      </p>
      <div className="mt-3 grid gap-2 md:grid-cols-3">
        <div className="rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-2.5">
          <div className="text-[11px] font-bold uppercase text-[var(--ink-muted)]">
            Referencia conservada
          </div>
          {block.comparable && block.deviationPct !== null ? (
            <>
              <div className="tnum text-[14px] font-bold">
                {formatKmPerL(referenceKmPerL)}
              </div>
              <div className="tnum text-[12px]">
                {formatSignedPct(block.deviationPct)} ·{' '}
                {directionPhrase(block.deviationDirection)}
              </div>
            </>
          ) : (
            <>
              <div className="text-[12px] font-semibold">No comparable</div>
              <div className="text-[11.5px] text-[var(--ink-muted)]">
                {state === 'sin_referencia'
                  ? 'sin referencia'
                  : state === 'muestra_insuficiente'
                    ? 'muestra insuficiente'
                    : state === 'sin_datos_suficientes'
                      ? 'sin datos suficientes'
                      : 'métrica incompleta'}
              </div>
            </>
          )}
        </div>
        <ConsumptionComparisonView
          label={`Mes anterior (${monthShortLabel(block.comparisons.previousMonth.basisPeriod)})`}
          comparison={block.comparisons.previousMonth}
          kind="previous"
        />
        <ConsumptionComparisonView
          label={`Mismo mes del año anterior (${monthShortLabel(block.comparisons.sameMonthLastYear.basisPeriod)})`}
          comparison={block.comparisons.sameMonthLastYear}
          kind="interannual"
        />
      </div>
      {state === 'muestra_insuficiente' && !block.comparable ? (
        <p className="mt-2 mb-0 text-[11.5px] text-[var(--warn-fg)]">
          Muestra insuficiente en {monthLabel(month)}: datos crudos no comparables.
        </p>
      ) : null}
    </section>
  );
}

export function DeviationBlockView({
  block,
}: {
  block: MonthlyDeviationBlock;
}) {
  const hasData = block.complete && block.measuredTrips > 0;
  const raw = block.reasons.some((reason) => reason.code === 'muestra_insuficiente');
  const noDataReason = block.reasons.some((reason) => reason.code === 'sin_datos_suficientes');
  const reasonText = blockReasonText(block.reasons, 'desvío incompleto');
  return (
    <section className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-3.5">
      <h3 className="m-0 text-[15px] font-bold">Desvío geométrico sostenido</h3>
      <div className="mt-1 flex flex-wrap items-center gap-2">
        {hasData ? (
          block.comparable ? (
            block.sustainedExitsTotal > 0 ? (
              <Pill variant="danger">Desvío sostenido</Pill>
            ) : (
              <Pill variant="ok">Sin desvío sostenido</Pill>
            )
          ) : raw ? (
            <Pill variant="warn">dato crudo · no comparable</Pill>
          ) : (
            <Pill variant="warn">no comparable</Pill>
          )
        ) : (
          <Pill variant="warn">{noDataReason ? 'sin datos suficientes' : 'incompleto'}</Pill>
        )}
        <span className="tnum text-[12.5px]">
          {hasData
            ? `${block.sustainedExitsTotal} salidas · ${(block.distanceOutsideMTotal / 1000).toFixed(1)} km · ${block.timeOutsideMinutesTotal} min`
            : '—'}
        </span>
      </div>
      {!block.comparable ? (
        <div className="mt-1 text-[11.5px] text-[var(--warn-fg)]">
          {hasData ? 'Bloque marcado no comparable · ' : 'No comparable · '}
          {reasonText}
        </div>
      ) : null}
      {hasData ? (
        <div className="tnum mt-1 text-[11.5px] text-[var(--ink-muted)]">
          Promedio por viaje: {block.averageSustainedExits} salidas ·{' '}
          {(block.averageDistanceOutsideM / 1000).toFixed(1)} km ·{' '}
          {block.averageTimeOutsideMinutes} min
        </div>
      ) : null}
      <p className="mt-1 text-[11.5px] text-[var(--ink-muted)]">
        Solo salida geométrica sostenida del corredor evaluada por E08 con la regla y el ancho
        de E05 (AD-10). Se agrega del resumen materializado sin recalcular. La diferencia
        esperada de tiempo se muestra en su propio bloque y no es un desvío.
      </p>
      <div className="mt-2 grid gap-2 md:grid-cols-2">
        <DeviationComparisonView
          label={`Mes anterior (${monthShortLabel(block.comparisons.previousMonth.basisPeriod)})`}
          comparison={block.comparisons.previousMonth}
          kind="previous"
        />
        <DeviationComparisonView
          label={`Mismo mes del año anterior (${monthShortLabel(block.comparisons.sameMonthLastYear.basisPeriod)})`}
          comparison={block.comparisons.sameMonthLastYear}
          kind="interannual"
        />
      </div>
    </section>
  );
}

export function ExpectedTimeBlockView({
  block,
}: {
  block: MonthlyExpectedTimeBlock;
}) {
  const hasData = block.complete && block.measuredTrips > 0;
  const raw = block.reasons.some((reason) => reason.code === 'muestra_insuficiente');
  const noDataReason = block.reasons.some((reason) => reason.code === 'sin_datos_suficientes');
  const reasonText = blockReasonText(block.reasons, 'tiempo incompleto');
  return (
    <section className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-3.5">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="m-0 text-[15px] font-bold">Diferencia esperada de tiempo</h3>
        {!hasData ? (
          <Pill variant="warn">{noDataReason ? 'sin datos suficientes' : 'incompleto'}</Pill>
        ) : !block.comparable ? (
          <Pill variant="warn">{raw ? 'dato crudo · no comparable' : 'no comparable'}</Pill>
        ) : null}
      </div>
      <div className="mt-1 tnum text-[16px] font-bold">
        {hasData ? `Promedio por viaje ${formatSignedMinutes(block.averageDiffMinutes)}` : '—'}
      </div>
      <div className="tnum text-[12.5px] text-[var(--ink-muted)]">
        {hasData
          ? `Total del periodo ${formatSignedMinutes(block.totalDiffMinutes)} sobre ${block.measuredTrips} viajes comparables`
          : block.measuredTrips > 0
            ? 'Se excluyeron viajes comparables con tiempo incompleto; el bloque no es comparable.'
            : 'Sin viajes comparables con tiempo completo.'}
      </div>
      {!block.comparable ? (
        <div className="mt-1 text-[11.5px] text-[var(--warn-fg)]">
          {hasData ? 'Bloque marcado no comparable · ' : 'No comparable · '}
          {reasonText}
        </div>
      ) : null}
      <p className="mt-1 text-[11.5px] text-[var(--ink-muted)]">
        Diferencia esperada de tiempo: compara lo real contra el plan; el sistema no mide
        tráfico y no es un desvío. Se lee del resumen de E08 sin recalcular.
      </p>
      <div className="mt-2 grid gap-2 md:grid-cols-2">
        <TimeComparisonView
          label={`Mes anterior (${monthShortLabel(block.comparisons.previousMonth.basisPeriod)})`}
          comparison={block.comparisons.previousMonth}
          kind="previous"
        />
        <TimeComparisonView
          label={`Mismo mes del año anterior (${monthShortLabel(block.comparisons.sameMonthLastYear.basisPeriod)})`}
          comparison={block.comparisons.sameMonthLastYear}
          kind="interannual"
        />
      </div>
    </section>
  );
}

export function ArrivalBlockView({
  block,
}: {
  block: MonthlyArrivalBlock;
}) {
  const hasStops = block.measuredStops > 0;
  const raw = block.reasons.some((reason) => reason.code === 'muestra_insuficiente');
  const sinParadas = block.reasons.some((reason) => reason.code === 'sin_paradas_de_entrega');
  const noDataReason = block.reasons.some((reason) => reason.code === 'sin_datos_suficientes');
  const incomplete = !block.complete && !sinParadas && !noDataReason;
  const reasonText = blockReasonText(block.reasons, 'arribo incompleto');
  const detalleParadas = hasStops
    ? `${block.measuredStops} paradas medidas de ${block.totalStops} · ${block.measuredOrders} pedidos medidos${
        block.loadOnlyTrips > 0 ? ` · ${loadOnlyArrivalText(block.loadOnlyTrips)}` : ''
      }`
    : sinParadas
      ? `Sin paradas de entrega${
          block.loadOnlyTrips > 0 ? ` · ${loadOnlyArrivalText(block.loadOnlyTrips)}` : ''
        }`
      : 'Sin paradas medidas en el periodo.';
  const showReasonLine =
    incomplete || (hasStops && !block.comparable) || (!hasStops && noDataReason);
  return (
    <section className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-3.5">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="m-0 text-[15px] font-bold">Arribo por parada o pedido</h3>
        {!hasStops && noDataReason ? (
          <Pill variant="warn">sin datos suficientes</Pill>
        ) : incomplete ? (
          <Pill variant="warn">incompleto</Pill>
        ) : sinParadas && !hasStops ? (
          <Pill variant="neutral">sin paradas de entrega</Pill>
        ) : hasStops && !block.comparable ? (
          <Pill variant="warn">{raw ? 'dato crudo · no comparable' : 'no comparable'}</Pill>
        ) : null}
      </div>
      <div className="mt-1 tnum text-[16px] font-bold">
        Promedio{' '}
        {!hasStops || block.averageArrivalDiffMinutes === null
          ? '—'
          : formatSignedMinutes(block.averageArrivalDiffMinutes)}
      </div>
      <div className="tnum text-[12.5px] text-[var(--ink-muted)]">{detalleParadas}</div>
      {showReasonLine ? (
        <div className="mt-1 text-[11.5px] text-[var(--warn-fg)]">
          {incomplete || noDataReason ? 'No comparable · ' : 'Bloque marcado no comparable · '}
          {reasonText}
        </div>
      ) : null}
      <p className="mt-1 text-[11.5px] text-[var(--ink-muted)]">
        Diferencia firmada de arribo (ETA contra arribo de geocerca de E05); positiva = arribo
        posterior al ETA. Viajes de solo carga no aportan arribo. Paradas sin arribo o sin ETA
        quedan fuera del agregado y marcadas no comparables.
      </p>
      <div className="mt-2 grid gap-2 md:grid-cols-2">
        <ArrivalComparisonView
          label={`Mes anterior (${monthShortLabel(block.comparisons.previousMonth.basisPeriod)})`}
          comparison={block.comparisons.previousMonth}
          kind="previous"
        />
        <ArrivalComparisonView
          label={`Mismo mes del año anterior (${monthShortLabel(block.comparisons.sameMonthLastYear.basisPeriod)})`}
          comparison={block.comparisons.sameMonthLastYear}
          kind="interannual"
        />
      </div>
    </section>
  );
}

export function IncompleteSegmentsList({
  segments,
}: {
  segments: IncompleteSegmentSummary[];
}) {
  return (
    <section className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-3.5">
      <h3 className="m-0 text-[14px] font-bold">
        Tramos fuera del consumo comparable ({segments.length})
      </h3>
      <p className="mt-1 text-[11.5px] text-[var(--ink-muted)]">
        Se listan aparte y quedan fuera del consumo comparable y del promedio de flota (INV-9).
      </p>
      {segments.length === 0 ? (
        <p className="mt-2 mb-0 text-[12px] text-[var(--ink-muted)]">
          Sin tramos fuera del consumo comparable.
        </p>
      ) : (
        <div className="mt-2 overflow-x-auto">
          <table className="w-full border-collapse text-[12px]">
            <thead>
              <tr className="bg-[var(--surface)] text-left text-[11px] uppercase text-[var(--ink-muted)]">
                <th scope="col" className="px-2 py-1.5">Tramo</th>
                <th scope="col" className="px-2 py-1.5">Unidad</th>
                <th scope="col" className="px-2 py-1.5">Litros (reparto del tramo)</th>
                <th scope="col" className="px-2 py-1.5">Motivo</th>
              </tr>
            </thead>
            <tbody>
              {segments.map((segment) => (
                <tr key={segment.segmentId} className="border-t border-[var(--border)]">
                  <td className="px-2 py-1.5 tnum">
                    {formatDateTime(segment.openedAt)} –{' '}
                    {segment.closedAt ? formatDateTime(segment.closedAt) : 'abierto'}
                  </td>
                  <td className="px-2 py-1.5 font-mono">{segment.unitCode}</td>
                  <td className="px-2 py-1.5 tnum">
                    {segment.liters !== null
                      ? `${segment.liters} L (reparto del tramo)`
                      : '—'}
                  </td>
                  <td className="px-2 py-1.5">{incompleteSegmentReasonLabel(segment)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export function FleetTable({
  units,
  month,
  onSelect,
}: {
  units: MonthlyUnitSummary[];
  month: string;
  onSelect?: (unitId: string) => void;
}) {
  return (
    <section className="rounded-[12px] border border-[var(--border)] bg-[var(--card)]">
      <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] px-3 py-2.5">
        <h3 className="m-0 text-[14px] font-bold">Unidades del periodo</h3>
        <span className="text-[12px] text-[var(--ink-muted)]">{units.length} unidades</span>
      </div>
      <p className="border-b border-[var(--border)] px-3 py-2 text-[12px] text-[var(--ink-muted)]">
        Cada unidad se compara contra su propia referencia conservada; las comparaciones
        incompletas se muestran marcadas y no se presentan como comparables.
      </p>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-[12px]" data-testid="fleet-report-table">
          <thead>
            <tr className="bg-[var(--surface)] text-left text-[11px] uppercase text-[var(--ink-muted)]">
              <th scope="col" className="px-2 py-2">Unidad</th>
              <th scope="col" className="px-2 py-2">Estado de comparabilidad</th>
              <th scope="col" className="px-2 py-2">Viajes</th>
              <th scope="col" className="px-2 py-2">Consumo (km/L)</th>
              <th scope="col" className="px-2 py-2">Referencia usada</th>
              <th scope="col" className="px-2 py-2">Vs. referencia</th>
              <th scope="col" className="px-2 py-2">Consumo vs. mes anterior</th>
              <th scope="col" className="px-2 py-2">Consumo vs. mismo mes del año anterior</th>
              <th scope="col" className="px-2 py-2">Desvío sostenido</th>
              <th scope="col" className="px-2 py-2">Diferencia esperada (tiempo)</th>
              <th scope="col" className="px-2 py-2">Arribo por parada o pedido</th>
              <th scope="col" className="px-2 py-2">Detalle</th>
            </tr>
          </thead>
          <tbody>
            {units.map((unit) => {
              const raw = unit.comparabilityState === 'muestra_insuficiente';
              const prevDisplay = comparisonDisplay(
                unit.consumption.comparisons.previousMonth.status,
                unit.consumption.comparisons.previousMonth.reason,
                unit.consumption.comparisons.previousMonth.reasonDetail,
                'previous',
              );
              const yearDisplay = comparisonDisplay(
                unit.consumption.comparisons.sameMonthLastYear.status,
                unit.consumption.comparisons.sameMonthLastYear.reason,
                unit.consumption.comparisons.sameMonthLastYear.reasonDetail,
                'interannual',
              );
              const detailParams = new URLSearchParams();
              detailParams.set('mes', month);
              detailParams.set('unidad', unit.unitId);
              const deviationHasData =
                unit.deviation.complete && unit.deviation.measuredTrips > 0;
              const expectedTimeHasData =
                unit.expectedTime.complete && unit.expectedTime.measuredTrips > 0;
              const rawSample = unit.comparabilityState === 'muestra_insuficiente';
              const arrivalSinParadas = unit.arrival.reasons.some(
                (reason) => reason.code === 'sin_paradas_de_entrega',
              );
              const arrivalIncomplete =
                unit.arrival.measuredStops > 0 &&
                (!unit.arrival.complete ||
                  unit.arrival.reasons.some((reason) => reason.code === 'arribo_incompleto'));
              return (
                <tr key={unit.unitId} className="border-t border-[var(--border)] align-top">
                  <td className="px-2 py-2">
                    <span className="font-mono font-semibold">{unit.code}</span>
                    {unit.plate ? (
                      <span className="block text-[11px] text-[var(--ink-muted)]">{unit.plate}</span>
                    ) : null}
                    {!unit.isActive ? <Pill variant="neutral">inactiva</Pill> : null}
                  </td>
                  <td className="px-2 py-2">
                    <UnitStatePills state={unit.comparabilityState} />
                  </td>
                  <td className="px-2 py-2 tnum">
                    {unit.sample.comparableTrips} comparables · {unit.sample.totalTrips} totales
                    <span className="block text-[11px] text-[var(--ink-muted)]">
                      cobertura{' '}
                      {unit.coverage.coverageRatio === null
                        ? '—'
                        : `${(unit.coverage.coverageRatio * 100).toFixed(0)} %`}
                    </span>
                  </td>
                  <td className="px-2 py-2 tnum">
                    {unit.comparabilityState === 'sin_datos_suficientes'
                      ? '—'
                      : formatKmPerL(unit.consumption.consumptionKmPerL)}
                    {raw && unit.consumption.consumptionKmPerL !== null ? (
                      <span className="block text-[11px] text-[var(--warn-fg)]">
                        dato crudo · no comparable
                      </span>
                    ) : null}
                  </td>
                  <td className="px-2 py-2 tnum">
                    {unit.hasReference ? (
                      <>
                        {formatKmPerL(unit.referenceKmPerL)}
                        <span className="block text-[11px] text-[var(--ink-muted)]">
                          conservada en la comparación
                        </span>
                      </>
                    ) : (
                      <Pill variant="warn">sin referencia</Pill>
                    )}
                  </td>
                  <td className="px-2 py-2">
                    {unit.comparabilityState === 'comparable' &&
                    unit.consumption.deviationPct !== null ? (
                      <>
                        <span className="tnum font-semibold">
                          {formatSignedPct(unit.consumption.deviationPct)}
                        </span>
                        <span className="block text-[11px] text-[var(--ink-muted)]">
                          {directionPhrase(unit.consumption.deviationDirection)}
                        </span>
                      </>
                    ) : (
                      <>
                        <span className="font-semibold">No comparable</span>
                        <span className="block text-[11px] text-[var(--ink-muted)]">
                          {unit.comparabilityState === 'comparable'
                            ? 'métrica incompleta'
                            : stateLabel(unit.comparabilityState)}
                        </span>
                      </>
                    )}
                  </td>
                  <td className="px-2 py-2">
                    {unit.consumption.comparisons.previousMonth.status === 'comparable' ? (
                      <>
                        <span className="tnum font-semibold">
                          {formatSignedPct(unit.consumption.comparisons.previousMonth.deltaPct)}
                        </span>
                        <span className="block text-[11px] text-[var(--ink-muted)]">
                          {directionPhrase(
                            unit.consumption.comparisons.previousMonth.direction,
                            monthShortLabel(
                              unit.consumption.comparisons.previousMonth.basisPeriod,
                            ),
                          )}
                        </span>
                        <span className="block text-[11px] text-[var(--ink-muted)]">
                          {monthShortLabel(
                            unit.consumption.comparisons.previousMonth.basisPeriod,
                          )}
                          :{' '}
                          {formatKmPerL(
                            unit.consumption.comparisons.previousMonth
                              .basisConsumptionKmPerL,
                          )}
                        </span>
                      </>
                    ) : (
                      <>
                        <span className="font-semibold">{prevDisplay.primary}</span>
                        <span className="block text-[11px] text-[var(--ink-muted)]">
                          {prevDisplay.secondary}
                        </span>
                      </>
                    )}
                  </td>
                  <td className="px-2 py-2">
                    {unit.consumption.comparisons.sameMonthLastYear.status === 'comparable' ? (
                      <>
                        <span className="tnum font-semibold">
                          {formatSignedPct(
                            unit.consumption.comparisons.sameMonthLastYear.deltaPct,
                          )}
                        </span>
                        <span className="block text-[11px] text-[var(--ink-muted)]">
                          {directionPhrase(
                            unit.consumption.comparisons.sameMonthLastYear.direction,
                            monthShortLabel(
                              unit.consumption.comparisons.sameMonthLastYear.basisPeriod,
                            ),
                          )}
                        </span>
                        <span className="block text-[11px] text-[var(--ink-muted)]">
                          {monthShortLabel(
                            unit.consumption.comparisons.sameMonthLastYear.basisPeriod,
                          )}
                          :{' '}
                          {formatKmPerL(
                            unit.consumption.comparisons.sameMonthLastYear
                              .basisConsumptionKmPerL,
                          )}
                        </span>
                      </>
                    ) : (
                      <>
                        <span className="font-semibold">{yearDisplay.primary}</span>
                        <span className="block text-[11px] text-[var(--ink-muted)]">
                          {yearDisplay.secondary}
                        </span>
                      </>
                    )}
                  </td>
                  <td className="px-2 py-2">
                    {!deviationHasData ? (
                      unit.comparabilityState === 'sin_datos_suficientes' ? (
                        '—'
                      ) : (
                        <>
                          <Pill variant="warn">incompleto</Pill>
                          <span className="block text-[11px] text-[var(--warn-fg)]">
                            no comparable ·{' '}
                            {blockReasonText(unit.deviation.reasons, 'desvío incompleto')}
                          </span>
                        </>
                      )
                    ) : !unit.deviation.comparable ? (
                      <>
                        <Pill variant="warn">
                          {rawSample ? 'dato crudo · no comparable' : 'no comparable'}
                        </Pill>
                        <span className="block tnum text-[11.5px]">
                          {unit.deviation.sustainedExitsTotal} salidas ·{' '}
                          {(unit.deviation.distanceOutsideMTotal / 1000).toFixed(1)} km ·{' '}
                          {unit.deviation.timeOutsideMinutesTotal} min
                        </span>
                        <span className="block text-[11px] text-[var(--warn-fg)]">
                          {blockReasonText(unit.deviation.reasons, 'no comparable')}
                        </span>
                      </>
                    ) : unit.deviation.sustainedExitsTotal > 0 ? (
                      <>
                        <Pill variant="danger">Desvío sostenido</Pill>
                        <span className="block tnum text-[11.5px]">
                          {unit.deviation.sustainedExitsTotal} salida ·{' '}
                          {(unit.deviation.distanceOutsideMTotal / 1000).toFixed(1)} km ·{' '}
                          {unit.deviation.timeOutsideMinutesTotal} min
                        </span>
                      </>
                    ) : (
                      <>
                        <Pill variant="ok">Sin desvío sostenido</Pill>
                        <span className="block tnum text-[11.5px] text-[var(--ink-muted)]">
                          0 salidas · 0.0 km · 0 min
                        </span>
                      </>
                    )}
                  </td>
                  <td className="px-2 py-2 tnum">
                    {expectedTimeHasData ? (
                      <>
                        {!unit.expectedTime.comparable ? (
                          <Pill variant="warn">
                            {rawSample ? 'dato crudo · no comparable' : 'no comparable'}
                          </Pill>
                        ) : null}
                        <span className="block font-semibold">
                          {formatSignedMinutes(unit.expectedTime.averageDiffMinutes)} por viaje
                        </span>
                        <span className="block text-[11px] text-[var(--ink-muted)]">
                          total {formatSignedMinutes(unit.expectedTime.totalDiffMinutes)}
                        </span>
                        {!unit.expectedTime.comparable ? (
                          <span className="block text-[11px] text-[var(--warn-fg)]">
                            {blockReasonText(unit.expectedTime.reasons, 'no comparable')}
                          </span>
                        ) : null}
                      </>
                    ) : unit.comparabilityState === 'sin_datos_suficientes' ? (
                      '—'
                    ) : (
                      <>
                        <Pill variant="warn">incompleto</Pill>
                        <span className="block text-[11px] text-[var(--warn-fg)]">
                          no comparable ·{' '}
                          {blockReasonText(unit.expectedTime.reasons, 'tiempo incompleto')}
                        </span>
                      </>
                    )}
                  </td>
                  <td className="px-2 py-2 tnum">
                    {unit.arrival.measuredStops > 0 ? (
                      <>
                        {arrivalIncomplete ? (
                          <Pill variant="warn">incompleto</Pill>
                        ) : !unit.arrival.comparable ? (
                          <Pill variant="warn">
                            {rawSample ? 'dato crudo · no comparable' : 'no comparable'}
                          </Pill>
                        ) : null}
                        <span className="block font-semibold">
                          {formatSignedMinutes(unit.arrival.averageArrivalDiffMinutes)}
                        </span>
                        <span className="block text-[11px] text-[var(--ink-muted)]">
                          {unit.arrival.measuredStops} paradas medidas de{' '}
                          {unit.arrival.totalStops} · {unit.arrival.measuredOrders} pedidos
                        </span>
                        {arrivalIncomplete ? (
                          <span className="block text-[11px] text-[var(--warn-fg)]">
                            no comparable ·{' '}
                            {blockReasonText(unit.arrival.reasons, 'arribo incompleto')}
                          </span>
                        ) : !unit.arrival.comparable ? (
                          <span className="block text-[11px] text-[var(--warn-fg)]">
                            {blockReasonText(unit.arrival.reasons, 'no comparable')}
                          </span>
                        ) : null}
                      </>
                    ) : arrivalSinParadas ? (
                      <>
                        <span className="font-semibold">Sin paradas de entrega</span>
                        {unit.arrival.loadOnlyTrips > 0 ? (
                          <span className="block text-[11px] text-[var(--ink-muted)]">
                            {loadOnlyArrivalText(unit.arrival.loadOnlyTrips)}
                          </span>
                        ) : null}
                      </>
                    ) : unit.comparabilityState === 'sin_datos_suficientes' ? (
                      '—'
                    ) : (
                      <>
                        <Pill variant="warn">incompleto</Pill>
                        <span className="block text-[11px] text-[var(--warn-fg)]">
                          no comparable ·{' '}
                          {blockReasonText(unit.arrival.reasons, 'arribo incompleto')}
                        </span>
                      </>
                    )}
                  </td>
                  <td className="px-2 py-2">
                    <Link
                      to={`/analisis/comparacion-historica/informe?${detailParams.toString()}`}
                      onClick={() => onSelect?.(unit.unitId)}
                      className="gk-focus font-semibold text-[var(--primary)]"
                    >
                      Abrir detalle de la unidad
                    </Link>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function UnitReferenceStrip({
  unitReport,
}: {
  unitReport: MonthlyUnitReport;
}) {
  return (
    <div className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-3">
      <div className="flex flex-wrap gap-4 text-[13px]">
        <span>
          Consumo del periodo:{' '}
          <strong className="tnum">
            {formatKmPerL(unitReport.consumption.consumptionKmPerL)}
          </strong>
        </span>
        <span>
          Referencia usada:{' '}
          <strong className="tnum">{formatKmPerL(unitReport.referenceKmPerL)}</strong>
        </span>
        <span>
          Desviación:{' '}
          <strong className="tnum">
            {unitReport.consumption.deviationPct
              ? `${formatSignedPct(unitReport.consumption.deviationPct)} · ${directionPhrase(unitReport.consumption.deviationDirection)}`
              : 'No comparable'}
          </strong>
        </span>
      </div>
      <p className="mt-1 mb-0 text-[11.5px] text-[var(--ink-muted)]">
        Referencia conservada en esta comparación: un cambio posterior de la referencia
        vigente no la reescribe.
      </p>
    </div>
  );
}

export function UnitDetailBlocks({
  unitReport,
  month,
}: {
  unitReport: MonthlyUnitReport;
  month: string;
}) {
  return (
    <div className="flex flex-col gap-3">
      <UnitStateBanner summary={unitReport} month={month} />
      <UnitReferenceStrip unitReport={unitReport} />
      <ConsumptionBlockView
        block={unitReport.consumption}
        state={unitReport.comparabilityState}
        month={month}
        referenceKmPerL={unitReport.referenceKmPerL}
      />
      <DeviationBlockView block={unitReport.deviation} />
      <ExpectedTimeBlockView block={unitReport.expectedTime} />
      <ArrivalBlockView block={unitReport.arrival} />
    </div>
  );
}

function FuelReparto({ fuel }: { fuel: MonthlyTripRow['fuel'] }) {
  if (fuel.status === 'atribucion_en_calculo') {
    return <span>Atribución en cálculo</span>;
  }
  if (fuel.status === 'tramo_abierto') {
    return <span>Tramo abierto · no comparable</span>;
  }
  if (
    fuel.status !== 'con_atribucion' ||
    fuel.totals === null ||
    fuel.reasons.some((r) => r.code === 'sin_atribucion')
  ) {
    return <span>Sin atribución</span>;
  }
  return (
    <>
      <span className="tnum font-semibold">
        {fuel.totals.liters} L (reparto del tramo)
      </span>
      <span className="block text-[11px] text-[var(--ink-muted)]">
        ${fuel.totals.costMxn} (reparto del tramo)
      </span>
      {!fuel.complete ? (
        <span className="block text-[11px] text-[var(--warn-fg)]">
          Incompleto · no comparable
        </span>
      ) : null}
    </>
  );
}

export function TripsAttributionTable({
  trips,
  unitId,
  comparableCount,
  nonComparableCount,
}: {
  trips: MonthlyTripRow[];
  unitId: string;
  comparableCount: number;
  nonComparableCount: number;
}) {
  return (
    <section className="rounded-[12px] border border-[var(--border)] bg-[var(--card)]">
      <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] px-3 py-2.5">
        <h3 className="m-0 text-[14px] font-bold">Viajes del periodo y reparto del tramo</h3>
        <span className="text-[12px] text-[var(--ink-muted)]">
          {comparableCount} comparables · {nonComparableCount} no comparables
        </span>
      </div>
      <p className="border-b border-[var(--border)] px-3 py-2 text-[12px] text-[var(--ink-muted)]">
        El combustible se muestra como reparto del tramo por viaje (INV-7); el consumo mensual
        es la cifra comparable. Ningún viaje no comparable suma en totales ni promedios.
      </p>
      {trips.length === 0 ? (
        <p className="px-3 py-4 text-[12.5px] text-[var(--ink-muted)]">
          Sin viajes comparables en el periodo.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-[12px]">
            <thead>
              <tr className="bg-[var(--surface)] text-left text-[11px] uppercase text-[var(--ink-muted)]">
                <th scope="col" className="px-2 py-2">Viaje</th>
                <th scope="col" className="px-2 py-2">Estado</th>
                <th scope="col" className="px-2 py-2">Reparto del tramo</th>
                <th scope="col" className="px-2 py-2">Desvío sostenido</th>
                <th scope="col" className="px-2 py-2">Diferencia esperada</th>
                <th scope="col" className="px-2 py-2">Arribo por parada o pedido</th>
                <th scope="col" className="px-2 py-2">Acción</th>
              </tr>
            </thead>
            <tbody>
              {trips.map((trip) => (
                <tr key={trip.tripId} className="border-t border-[var(--border)] align-top">
                  <td className="px-2 py-2">
                    <span className="font-mono font-semibold">{tripFolio(trip.tripNumber)}</span>
                    <span className="block text-[11px] text-[var(--ink-muted)]">
                      {formatDateOnly(trip.operationalDate)}
                    </span>
                    {trip.isLoadOnly ? <Pill variant="neutral">solo carga</Pill> : null}
                  </td>
                  <td className="px-2 py-2">
                    <Pill variant={trip.comparable ? 'ok' : 'warn'}>
                      {TRIP_LABEL_DISPLAY[trip.label] ?? trip.label}
                    </Pill>
                  </td>
                  <td className="px-2 py-2">
                    <FuelReparto fuel={trip.fuel} />
                  </td>
                  <td className="px-2 py-2 tnum">
                    {trip.metrics.corridor.complete !== true ? (
                      <>
                        <Pill variant="warn">incompleto</Pill>
                        <span className="block text-[11px] text-[var(--warn-fg)]">
                          no comparable
                        </span>
                      </>
                    ) : (trip.metrics.corridor.sustainedExits ?? 0) > 0 ? (
                      <>
                        {trip.metrics.corridor.sustainedExits} salida ·{' '}
                        {((trip.metrics.corridor.distanceOutsideM ?? 0) / 1000).toFixed(1)} km ·{' '}
                        {trip.metrics.corridor.timeOutsideMinutes ?? 0} min
                      </>
                    ) : (
                      'Sin desvío sostenido'
                    )}
                  </td>
                  <td className="px-2 py-2 tnum">
                    {trip.metrics.expectedTime.complete !== true ? (
                      <>
                        <Pill variant="warn">incompleto</Pill>
                        <span className="block text-[11px] text-[var(--warn-fg)]">
                          no comparable
                        </span>
                      </>
                    ) : (
                      formatSignedMinutes(trip.metrics.expectedTime.totalDiffMinutes)
                    )}
                  </td>
                  <td className="px-2 py-2 tnum">
                    {trip.isLoadOnly ? (
                      'Sin paradas de entrega'
                    ) : trip.metrics.arrival.complete !== true ? (
                      <>
                        <Pill variant="warn">incompleto</Pill>
                        <span className="block text-[11px] text-[var(--warn-fg)]">
                          {trip.metrics.arrival.measuredStops > 0
                            ? `${formatSignedMinutes(
                                trip.metrics.arrival.arrivalDiffMinutesTotal,
                              )} · ${trip.metrics.arrival.measuredStops} paradas · no comparable`
                            : 'no comparable'}
                        </span>
                      </>
                    ) : trip.metrics.arrival.measuredStops > 0 ? (
                      <>
                        {formatSignedMinutes(trip.metrics.arrival.arrivalDiffMinutesTotal)} ·{' '}
                        {trip.metrics.arrival.measuredStops} paradas
                        {trip.metrics.arrival.measuredOrders > 0
                          ? ` · ${trip.metrics.arrival.measuredOrders} pedidos`
                          : ''}
                      </>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="px-2 py-2">
                    <Link
                      to={tripDeepLink(trip, unitId)}
                      className="gk-focus font-semibold text-[var(--primary)]"
                    >
                      Abrir viaje
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export function NonComparablesTable({
  items,
  month,
}: {
  items: NonComparableTripRow[];
  month: string;
}) {
  if (items.length === 0) {
    return (
      <p className="px-3 py-5 text-center text-[12.5px] text-[var(--ink-muted)]">
        Sin viajes no comparables con estos filtros.
      </p>
    );
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-[12px]" data-testid="non-comparables-table">
        <thead>
          <tr className="bg-[var(--surface)] text-left text-[11px] uppercase text-[var(--ink-muted)]">
            <th scope="col" className="px-2 py-2">Viaje</th>
            <th scope="col" className="px-2 py-2">Unidad</th>
            <th scope="col" className="px-2 py-2">Etiqueta</th>
            <th scope="col" className="px-2 py-2">Motivo y detalle</th>
            <th scope="col" className="px-2 py-2">Métricas</th>
            <th scope="col" className="px-2 py-2">Acción</th>
          </tr>
        </thead>
        <tbody>
          {items.map((trip) => (
            <tr key={trip.tripId} className="border-t border-[var(--border)] align-top">
              <td className="px-2 py-2">
                <span className="font-mono font-semibold">{tripFolio(trip.tripNumber)}</span>
                <span className="block text-[11px] text-[var(--ink-muted)]">
                  {formatDateOnly(trip.operationalDateOriginal)}
                </span>
              </td>
              <td className="px-2 py-2">
                <span className="font-mono font-semibold">{trip.unitCode}</span>
                {trip.unitPlate ? (
                  <span className="block text-[11px] text-[var(--ink-muted)]">
                    {trip.unitPlate}
                  </span>
                ) : null}
              </td>
              <td className="px-2 py-2">
                <span className="flex flex-wrap gap-1">
                  <Pill variant={trip.reasonCode === 'cancelado' ? 'neutral' : 'warn'}>
                    {TRIP_LABEL_DISPLAY[trip.label] ?? trip.label}
                  </Pill>
                  <Pill variant="warn">no comparable</Pill>
                </span>
              </td>
              <td className="px-2 py-2">{nonComparableDetail(trip, month)}</td>
              <td className="px-2 py-2 text-[11.5px] text-[var(--ink-muted)]">
                {nonComparableMetricsText(trip.reasonCode)}
              </td>
              <td className="px-2 py-2">
                <Link
                  to={tripDeepLink(trip, trip.unitId)}
                  className="gk-focus font-semibold text-[var(--primary)]"
                >
                  Abrir viaje
                </Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function printDeviationText(block: MonthlyDeviationBlock): string {
  if (block.reasons.some((reason) => reason.code === 'sin_datos_suficientes')) {
    return `sin datos suficientes · no comparable · ${blockReasonText(block.reasons, 'sin datos suficientes')}`;
  }
  if (!block.complete || block.measuredTrips === 0) {
    return `incompleto · no comparable · ${blockReasonText(block.reasons, 'desvío incompleto')}`;
  }
  const values =
    block.sustainedExitsTotal > 0
      ? `${block.sustainedExitsTotal} salidas · ${(block.distanceOutsideMTotal / 1000).toFixed(1)} km · ${block.timeOutsideMinutesTotal} min`
      : 'Sin desvío sostenido (0 salidas · 0.0 km · 0 min)';
  return block.comparable
    ? values
    : `${values} · no comparable · ${blockReasonText(block.reasons, 'no comparable')}`;
}

function printExpectedTimeText(block: MonthlyExpectedTimeBlock): string {
  if (block.reasons.some((reason) => reason.code === 'sin_datos_suficientes')) {
    return `sin datos suficientes · no comparable · ${blockReasonText(block.reasons, 'sin datos suficientes')}`;
  }
  if (!block.complete || block.measuredTrips === 0) {
    return `incompleto · no comparable · ${blockReasonText(block.reasons, 'tiempo incompleto')}`;
  }
  const values = `${formatSignedMinutes(block.averageDiffMinutes)} por viaje · total ${formatSignedMinutes(block.totalDiffMinutes)} sobre ${block.measuredTrips} viajes`;
  return block.comparable
    ? values
    : `${values} · no comparable · ${blockReasonText(block.reasons, 'no comparable')}`;
}

function printArrivalText(block: MonthlyArrivalBlock): string {
  const sinParadas = block.reasons.some((reason) => reason.code === 'sin_paradas_de_entrega');
  if (block.reasons.some((reason) => reason.code === 'sin_datos_suficientes')) {
    return `sin datos suficientes · no comparable · ${blockReasonText(block.reasons, 'sin datos suficientes')}`;
  }
  if (block.measuredStops > 0) {
    const values = `${formatSignedMinutes(block.averageArrivalDiffMinutes)} · ${block.measuredStops} paradas medidas de ${block.totalStops} · ${block.measuredOrders} pedidos`;
    if (!block.complete) {
      return `${values} · incompleto · no comparable · ${blockReasonText(block.reasons, 'arribo incompleto')}`;
    }
    return block.comparable
      ? values
      : `${values} · no comparable · ${blockReasonText(block.reasons, 'no comparable')}`;
  }
  if (sinParadas) {
    const loadOnly =
      block.loadOnlyTrips > 0
        ? ` (${block.loadOnlyTrips} ${block.loadOnlyTrips === 1 ? 'viaje' : 'viajes'} de solo carga)`
        : '';
    return `Sin paradas de entrega${loadOnly}`;
  }
  return `incompleto · no comparable · ${blockReasonText(block.reasons, 'arribo incompleto')}`;
}

export function PrintDocument({
  meta,
  fleetReport,
  unitReport,
  nonComparables,
  nonComparablesError,
  audit,
}: {
  meta: MonthlyPeriodMeta;
  fleetReport: MonthlyFleetReport | null;
  unitReport: MonthlyUnitReport | null;
  nonComparables: NonComparableTripRow[];
  nonComparablesError?: boolean;
  audit: { actorName: string; exportedAt: string; scope: string; unitCode: string | null } | null;
}) {
  if (!fleetReport) return null;
  const selectedUnit = unitReport;
  const annexNumber = selectedUnit ? 5 : 4;
  const coverage = selectedUnit ? selectedUnit.coverage : fleetReport.coverage;
  const outOfPeriodCount = coverage.outOfPeriodCount;
  return (
    <article className="mx-auto max-w-[1100px] rounded-[12px] border border-[var(--border)] bg-white p-5 text-[12px] text-black">
      <header className="border-b border-[var(--border)] pb-3">
        <div className="text-[11px] uppercase tracking-[0.05em] text-gray-600">
          Vista imprimible · Informe mensual
        </div>
        <h1 className="m-0 mt-1 text-[20px] font-bold">
          {monthLabel(meta.month)} ·{' '}
          {selectedUnit ? `${selectedUnit.code}${selectedUnit.plate ? ` · ${selectedUnit.plate}` : ''}` : 'Flota completa'}
        </h1>
        <div className="mt-1">
          <Pill variant="ok">cerrado</Pill>{' '}
          <span className="tnum">
            Generado automáticamente el {formatDateTime(meta.generatedAt)}
          </span>
        </div>
        <div className="mt-1 text-gray-600">
          Mes calendario en {meta.timezone} · pertenencia por operational_date ·{' '}
          {meta.methodNote}
        </div>
      </header>

      <section className="mt-3">
        <h2 className="text-[14px] font-bold">
          1. Cobertura de la muestra y{' '}
          {selectedUnit ? 'cobertura de la unidad' : 'cobertura de unidades'}
        </h2>
        <p>
          <strong>
            {coverage.comparableTrips} viajes comparables de{' '}
            {coverage.totalTrips} viajes del periodo · Cobertura:{' '}
            {coverage.coverageRatio === null
              ? '—'
              : `${(coverage.coverageRatio * 100).toFixed(0)} %`}.
          </strong>{' '}
          Ningún viaje no comparable suma en totales, promedios ni comparaciones (INV-9).
        </p>
        <p data-testid="print-coverage-reasons">
          Conteo por motivo:{' '}
          {groupedReasonEntries(coverage.byReason).length === 0
            ? 'sin viajes no comparables.'
            : groupedReasonEntries(coverage.byReason)
                .map(([label, count]) => `${label}: ${count}`)
                .join(' · ')}
          {' · '}Fuera de periodo contados aparte: {coverage.outOfPeriodCount}.
        </p>
        {selectedUnit ? null : (
          <p>
            {fleetReport.unitCoverage.unitsIncluded} unidades en el informe ·{' '}
            {fleetReport.unitCoverage.unitsWithData} con datos ·{' '}
            {fleetReport.unitCoverage.unitsWithTracker} con rastreador en el mes.{' '}
            {fleetReport.unitCoverage.definitionText}
          </p>
        )}
      </section>

      <section className="mt-3">
        <h2 className="text-[14px] font-bold">2. Promedio de flota (contexto)</h2>
        <p>
          <strong>
            Promedio de flota (contexto): {formatKmPerL(fleetReport.fleetContext.consumptionKmPerL)}.
          </strong>{' '}
          {fleetReport.fleetContext.note}
        </p>
        <p>
          Litros atribuidos (reparto del tramo): {fleetReport.fleetContext.totalLiters} L · Km:{' '}
          {(fleetReport.fleetContext.totalDistanceM / 1000).toFixed(2)} · Tramos cerrados
          completos: {fleetReport.fleetContext.segmentCount} · Tramos incompletos fuera:{' '}
          {fleetReport.fleetContext.incompleteSegmentCount}
        </p>
      </section>

      {selectedUnit ? (
        <>
          <section className="mt-3">
            <h2 className="text-[14px] font-bold">3. Unidad del periodo</h2>
            <p>
              Consumo del periodo: <strong>{formatKmPerL(selectedUnit.consumption.consumptionKmPerL)}</strong> ·
              Referencia usada: <strong>{formatKmPerL(selectedUnit.referenceKmPerL)}</strong>{' '}
              (conservada) · Desviación:{' '}
              {selectedUnit.consumption.deviationPct
                ? `${formatSignedPct(selectedUnit.consumption.deviationPct)} · ${directionPhrase(selectedUnit.consumption.deviationDirection)}`
                : 'No comparable'}
            </p>
            <p>
              Estado de comparabilidad: {stateLabel(selectedUnit.comparabilityState)} · Viajes:{' '}
              {selectedUnit.coverage.comparableTrips} comparables de{' '}
              {selectedUnit.coverage.totalTrips} del periodo · Cobertura:{' '}
              {selectedUnit.coverage.coverageRatio === null
                ? '—'
                : `${(selectedUnit.coverage.coverageRatio * 100).toFixed(0)} %`} · Fuera de
              periodo: {selectedUnit.coverage.outOfPeriodCount}
            </p>
            <UnitDetailBlocks unitReport={selectedUnit} month={meta.month} />
          </section>
          <section className="mt-3">
            <h2 className="text-[14px] font-bold">4. Viajes del periodo y reparto del tramo</h2>
            <table className="w-full border-collapse text-[11px]">
              <thead>
                <tr>
                  <th className="text-left">Viaje</th>
                  <th className="text-left">Fecha operativa</th>
                  <th className="text-left">Estado</th>
                  <th className="text-left">Reparto del tramo</th>
                  <th className="text-left">Desvío sostenido</th>
                  <th className="text-left">Diferencia esperada</th>
                  <th className="text-left">Arribo por parada o pedido</th>
                </tr>
              </thead>
              <tbody>
                {selectedUnit.trips.map((trip) => (
                  <tr key={trip.tripId}>
                    <td>
                      {tripFolio(trip.tripNumber)}
                      {trip.isLoadOnly ? ' · solo carga' : ''}
                    </td>
                    <td>{formatDateOnly(trip.operationalDate)}</td>
                    <td>{TRIP_LABEL_DISPLAY[trip.label] ?? trip.label}</td>
                    <td>
                      {trip.fuel.totals
                        ? `${trip.fuel.totals.liters} L (reparto del tramo) · $${trip.fuel.totals.costMxn} (reparto del tramo)`
                        : 'Sin atribución'}
                    </td>
                    <td>
                      {trip.metrics.corridor.complete !== true
                        ? 'incompleto · no comparable'
                        : (trip.metrics.corridor.sustainedExits ?? 0) > 0
                          ? `${trip.metrics.corridor.sustainedExits} salida(s) · ${((trip.metrics.corridor.distanceOutsideM ?? 0) / 1000).toFixed(1)} km · ${trip.metrics.corridor.timeOutsideMinutes ?? 0} min`
                          : 'Sin desvío sostenido'}
                    </td>
                    <td>
                      {trip.metrics.expectedTime.complete !== true
                        ? 'incompleto · no comparable'
                        : formatSignedMinutes(trip.metrics.expectedTime.totalDiffMinutes)}
                    </td>
                    <td>
                      {trip.isLoadOnly
                        ? 'Sin paradas de entrega'
                        : trip.metrics.arrival.complete !== true
                          ? 'incompleto · no comparable'
                          : trip.metrics.arrival.measuredStops > 0
                            ? `${formatSignedMinutes(trip.metrics.arrival.arrivalDiffMinutesTotal)} · ${trip.metrics.arrival.measuredStops} paradas · ${trip.metrics.arrival.measuredOrders} pedidos`
                            : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
          <IncompleteSegmentsList segments={selectedUnit.incompleteSegments} />
        </>
      ) : (
        <section className="mt-3">
          <h2 className="text-[14px] font-bold">3. Unidades del periodo</h2>
          <table className="w-full border-collapse text-[11px]">
            <thead>
              <tr>
                <th className="text-left">Unidad</th>
                <th className="text-left">Estado</th>
                <th className="text-left">Viajes</th>
                <th className="text-left">Consumo (km/L)</th>
                <th className="text-left">Referencia usada</th>
                <th className="text-left">Vs. referencia</th>
                <th className="text-left">Desvío sostenido</th>
                <th className="text-left">Diferencia esperada (tiempo)</th>
                <th className="text-left">Arribo por parada o pedido</th>
              </tr>
            </thead>
            <tbody>
              {fleetReport.units.map((row) => (
                <tr key={row.unitId}>
                  <td>
                    {row.code}
                    {row.isActive ? '' : ' · inactiva'}
                  </td>
                  <td>{stateLabel(row.comparabilityState)}</td>
                  <td>
                    {row.sample.comparableTrips} / {row.sample.totalTrips}
                  </td>
                  <td>{formatKmPerL(row.consumption.consumptionKmPerL)}</td>
                  <td>{formatKmPerL(row.referenceKmPerL)}</td>
                  <td>
                    {row.comparabilityState === 'comparable' && row.consumption.deviationPct
                      ? `${formatSignedPct(row.consumption.deviationPct)} · ${directionPhrase(row.consumption.deviationDirection)}`
                      : 'No comparable'}
                  </td>
                  <td>{printDeviationText(row.deviation)}</td>
                  <td>{printExpectedTimeText(row.expectedTime)}</td>
                  <td>{printArrivalText(row.arrival)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <section className="mt-3">
        <h2 className="text-[14px] font-bold">
          {annexNumber}. Anexo — Viajes no comparables{' '}
          {nonComparablesError === true
            ? '(no disponible)'
            : `(${nonComparables.length}${
                outOfPeriodCount > 0 ? `, incluye ${outOfPeriodCount} fuera de periodo` : ''
              })`}
        </h2>
        {nonComparablesError === true ? (
          <p role="alert">
            No se pudo cargar el anexo de viajes no comparables; el documento no afirma que no
            existan.
          </p>
        ) : nonComparables.length === 0 ? (
          <p>Sin viajes no comparables.</p>
        ) : (
          <div className="overflow-x-auto" data-testid="print-non-comparables-annex">
            <table className="w-full border-collapse text-[11px]">
              <thead>
                <tr>
                  <th className="text-left">Viaje</th>
                  <th className="text-left">Unidad</th>
                  <th className="text-left">Etiqueta</th>
                  <th className="text-left">Motivo y detalle</th>
                  <th className="text-left">Métricas</th>
                </tr>
              </thead>
              <tbody>
                {nonComparables.map((trip) => (
                  <tr key={trip.tripId}>
                    <td>
                      {tripFolio(trip.tripNumber)}
                      <span className="block text-[10px] text-gray-600">
                        {formatDateOnly(trip.operationalDateOriginal)}
                      </span>
                    </td>
                    <td className="font-mono">{trip.unitCode}</td>
                    <td>
                      {TRIP_LABEL_DISPLAY[trip.label] ?? trip.label} · no comparable
                    </td>
                    <td>{nonComparableDetail(trip, meta.month)}</td>
                    <td>{nonComparableMetricsText(trip.reasonCode)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {selectedUnit ? null : (
          <IncompleteSegmentsList segments={fleetReport.incompleteSegments} />
        )}
      </section>

      <footer className="mt-4 border-t border-[var(--border)] pt-2 text-[10.5px] text-gray-600">
        <p>
          Documento de solo lectura. Viajes no comparables y tramos fuera se listan aparte con
          su motivo (INV-9). El combustible atribuido es (reparto del tramo) (INV-7). El
          promedio de flota es contexto ponderado por km y no es la vara de comparación de la
          unidad (E06-REQ-31).
        </p>
        <p data-testid="print-audit-footer">
          Pie de auditoría: mes={meta.month}
          {selectedUnit ? `, unidad=${selectedUnit.code}` : ''} ·{' '}
          {audit
            ? `Impresión registrada por ${audit.actorName} · ${formatDateTime(audit.exportedAt)} · alcance ${audit.scope} · format=impresion`
            : 'La impresión se registra al confirmar Imprimir (format=impresion).'}
        </p>
      </footer>
    </article>
  );
}
