import { Link } from 'react-router-dom';
import type {
  IncompleteSegmentSummary,
  MonthlyCoverage,
  MonthlyFleetContext,
  MonthlyPeriodMeta,
  MonthlyUnitTrackerCoverage,
} from '@geokontrol/core';
import { formatDateTime } from '../format.js';
import {
  formatKmPerL,
  incompleteSegmentReasonLabel,
  reasonLabel,
  sortedReasonEntries,
} from './helpers.js';
import { Pill } from './ui-primitives.js';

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
