import type {
  MonthlyArrivalBlock,
  MonthlyDeviationBlock,
  MonthlyExpectedTimeBlock,
  MonthlyFleetReport,
  MonthlyPeriodMeta,
  MonthlyUnitReport,
  NonComparableTripRow,
} from '@geokontrol/core';
import { formatDateOnly, formatDateTime, tripFolio } from '../format.js';
import {
  blockReasonText,
  directionPhrase,
  formatKmPerL,
  formatSignedMinutes,
  formatSignedPct,
  groupedReasonEntries,
  monthLabel,
  nonComparableDetail,
  nonComparableMetricsText,
  TRIP_LABEL_DISPLAY,
} from './helpers.js';
import { IncompleteSegmentsList } from './coverage-components.js';
import { UnitDetailBlocks } from './report-components.js';
import { Pill, stateLabel } from './ui-primitives.js';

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
