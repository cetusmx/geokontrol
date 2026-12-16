import { Fragment, useState } from 'react';
import type { FuelSegmentDetail, FuelSegmentSummary } from '@geokontrol/core';
import { formatDateTime } from '../../lib/datetime.js';
import {
  GAP_REASON_LABELS,
  SEGMENT_PORTION_LABELS,
  SEGMENT_PORTION_NOTES,
  SEGMENT_REASON_LABELS,
  deviationDirection,
  formatKm,
  formatMoney,
  formatPercentRatio,
} from './format.js';

export interface SegmentDetailDrawerProps {
  detail: FuelSegmentDetail;
}

function StatusPills({ segment }: { segment: FuelSegmentSummary }) {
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
    if (
      segment.comparison &&
      (segment.comparison.referenceKmPerL === null ||
        segment.comparison.incompleteReasons.some((reason) => reason.code === 'sin_referencia'))
    ) {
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

function verdictPill(verdict: string | null) {
  if (verdict === 'completo') {
    return <span className="inline-block rounded-full bg-[var(--ok-bg)] px-2.5 py-0.5 text-[11.5px] font-bold text-[var(--ok-fg)]">completo</span>;
  }
  if (verdict === 'incompleto') {
    return <span className="inline-block rounded-full bg-[var(--warn-bg)] px-2.5 py-0.5 text-[11.5px] font-bold text-[var(--warn-fg)]">incompleto</span>;
  }
  if (verdict === 'excluido') {
    return <span className="inline-block rounded-full bg-[var(--warn-bg)] px-2.5 py-0.5 text-[11.5px] font-bold text-[var(--warn-fg)]">excluido</span>;
  }
  return <span className="inline-block rounded-full bg-[var(--warn-bg)] px-2.5 py-0.5 text-[11.5px] font-bold text-[var(--warn-fg)]">sin veredicto</span>;
}

export function SegmentDetailDrawer({ detail }: SegmentDetailDrawerProps) {
  const { segment, loads, trips } = detail;
  const isOpen = segment.status === 'abierto';
  const comparison = segment.comparison;
  const comparisonReasons = comparison?.incompleteReasons ?? [];
  const comparisonReasonCodes = new Set(comparisonReasons.map((reason) => reason.code));
  const comparisonNoReference =
    comparison !== null &&
    (comparison.referenceKmPerL === null || comparisonReasonCodes.has('sin_referencia'));
  const comparisonIncomplete =
    comparison !== null &&
    (segment.completeness === 'incompleto' ||
      [...comparisonReasonCodes].some((code) => code !== 'sin_referencia'));
  const reasonSeen = new Set<string>();
  const mergedReasons = [...segment.incompleteReasons, ...comparisonReasons].filter((reason) => {
    const key = `${reason.code}|${reason.tripId ?? ''}|${reason.detail ?? ''}`;
    if (reasonSeen.has(key)) return false;
    reasonSeen.add(key);
    return true;
  });
  const [expandedTrips, setExpandedTrips] = useState<Set<string>>(() => new Set());
  const toggleTripGaps = (tripId: string) => {
    setExpandedTrips((previous) => {
      const next = new Set(previous);
      if (next.has(tripId)) next.delete(tripId);
      else next.add(tripId);
      return next;
    });
  };
  const noTripsReason = segment.incompleteReasons.find(
    (reason) => reason.code === 'sin_viajes' || reason.code === 'sin_km',
  );
  const noTripsMessage =
    segment.completeness === 'sin_calcular'
      ? 'Tramo pendiente de cálculo.'
      : noTripsReason?.code === 'sin_km'
        ? 'Sin kilómetros de telemetría en los viajes'
        : noTripsReason?.code === 'sin_viajes'
          ? 'Sin viajes con salida en el intervalo'
          : segment.distanceM === 0
            ? 'Sin kilómetros de telemetría en los viajes'
            : 'Sin viajes con salida en el intervalo';

  return (
    <section
      aria-label="Detalle del tramo"
      className="border-l-4 border-[var(--primary)] bg-[var(--surface)] px-4 py-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="m-0 text-[14px] font-bold">
              {segment.unitCode} · {isOpen ? `desde ${formatDateTime(segment.openedAt)}` : `${formatDateTime(segment.openedAt)} → ${formatDateTime(segment.closedAt)}`}
            </h4>
            <StatusPills segment={segment} />
          </div>
          {segment.calculatedAt && (
            <p className="mt-1 mb-0 text-[11.5px] text-[var(--ink-muted)]">
              Recalculado <span className="tnum">{formatDateTime(segment.calculatedAt)}</span>
            </p>
          )}
          {comparison && (
            <p className="mt-0.5 mb-0 text-[11.5px] text-[var(--ink-muted)]">
              comparación v{comparison.version} · evaluada{' '}
              <span className="tnum">{formatDateTime(comparison.evaluatedAt)}</span>
            </p>
          )}
        </div>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2.5 md:grid-cols-4">
        <div className="rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3 py-2">
          <div className="text-[11px] font-bold uppercase tracking-[0.04em] text-[var(--ink-muted)]">
            Litros
          </div>
          <div className="tnum text-[16px] font-bold">{segment.liters} L</div>
          {!isOpen && (
            <div className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
              parciales + llena de cierre; no incluye la llena de apertura
            </div>
          )}
        </div>
        <div className="rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3 py-2">
          <div className="text-[11px] font-bold uppercase tracking-[0.04em] text-[var(--ink-muted)]">
            Costo
          </div>
          <div className="tnum text-[16px] font-bold">{formatMoney(segment.costMxn)}</div>
        </div>
        <div className="rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3 py-2">
          <div className="text-[11px] font-bold uppercase tracking-[0.04em] text-[var(--ink-muted)]">
            Kilómetros
          </div>
          <div className="tnum text-[16px] font-bold">
            {isOpen ? '—' : formatKm(segment.distanceM)}
          </div>
          {!isOpen && segment.distanceM > 0 && (
            <div className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
              {formatKm(segment.observedDistanceM)} observados
              {segment.estimatedDistanceM > 0
                ? ` + ${formatKm(segment.estimatedDistanceM)} estimados`
                : ''}
            </div>
          )}
        </div>
        <div className="rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3 py-2">
          <div className="text-[11px] font-bold uppercase tracking-[0.04em] text-[var(--ink-muted)]">
            Consumo
          </div>
          <div className="tnum text-[16px] font-bold">
            {comparison?.consumptionKmPerL ? `${comparison.consumptionKmPerL} km/L` : '—'}
          </div>
        </div>
      </div>

      {(segment.incompleteReasons.length > 0 ||
        (comparison !== null && !comparison.isComplete && comparisonIncomplete)) && (
        <div className="mt-3 rounded-[8px] border border-[var(--warn-fg)] bg-[var(--warn-bg)] px-3 py-2 text-[12.5px] text-[var(--warn-fg)]">
          <div className="font-bold">Tramo incompleto</div>
          <div>No comparable a un tramo completo · fuera del promedio de flota</div>
          <ul className="mt-1 mb-0 list-disc pl-5">
            {mergedReasons.map((reason, index) => (
              <li key={`${reason.code}-${reason.tripId ?? 'none'}-${index}`}>
                {reason.detail ?? SEGMENT_REASON_LABELS[reason.code] ?? reason.code}
                {reason.tripId && trips.length > 0
                  ? ` · Viaje V-${trips.find((trip) => trip.tripId === reason.tripId)?.tripNumber ?? ''}`
                  : ''}
              </li>
            ))}
          </ul>
        </div>
      )}

      {!isOpen && comparison && (
        <div className="mt-3 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3 py-2 text-[12.5px]">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span>
              <span className="text-[var(--ink-muted)]">Referencia usada: </span>
              <span className="tnum font-semibold">
                {comparison.referenceKmPerL
                  ? `${comparison.referenceKmPerL} km/L`
                  : 'sin referencia'}
              </span>
              <span className="block text-[11px] text-[var(--ink-muted)]">
                conservada al evaluar este tramo
              </span>
            </span>
            {comparison.isComplete && comparison.deviationPct !== null ? (
              <span className="tnum">
                Desviación {comparison.deviationPct} % ·{' '}
                {deviationDirection(comparison.deviationPct)}
              </span>
            ) : (
              <span className="text-[var(--warn-fg)]">
                <span>No comparable</span>
                <span>
                  {' · '}
                  {comparisonNoReference ? 'sin referencia' : 'incompleto'}
                </span>
              </span>
            )}
          </div>
          {!comparison.isComplete && comparisonReasons.length > 0 && !comparisonIncomplete && (
            <ul className="mt-1.5 mb-0 list-disc pl-5 text-[12px] text-[var(--warn-fg)]">
              {comparisonReasons.map((reason, index) => (
                <li key={`${reason.code}-${reason.tripId ?? 'none'}-${index}`}>
                  {reason.detail ?? SEGMENT_REASON_LABELS[reason.code] ?? reason.code}
                </li>
              ))}
            </ul>
          )}
          {comparisonNoReference && comparisonIncomplete && (
            <p className="mt-1.5 mb-0 text-[12px] text-[var(--warn-fg)]">
              No comparable · sin referencia
            </p>
          )}
          {comparisonNoReference && !comparisonIncomplete && (
            <p className="mt-1.5 mb-0 text-[12px] text-[var(--warn-fg)]">
              Comparación incompleta: la unidad no tiene rendimiento de referencia.
            </p>
          )}
        </div>
      )}

      <div className="mt-4">
        <h5 className="m-0 text-[13px] font-bold">Cargas del tramo</h5>
        {loads.length === 0 ? (
          <p className="mt-1 mb-0 text-[12.5px] text-[var(--ink-muted)]">
            Sin cargas registradas para este tramo.
          </p>
        ) : (
          <div className="mt-1.5 overflow-x-auto rounded-[8px] border border-[var(--border)] bg-[var(--card)]">
            <table className="w-full border-collapse">
              <caption className="sr-only">Cargas del tramo</caption>
              <thead>
                <tr>
                  {['Rol', 'Hora de la carga', 'Litros', 'Costo', 'Captura', 'Comprobante'].map(
                    (header) => (
                      <th
                        key={header}
                        scope="col"
                        className="whitespace-nowrap border-b border-[var(--border)] bg-[var(--card)] px-3 py-1.5 text-left text-[10.5px] font-bold uppercase tracking-[0.04em] text-[var(--ink-muted)]"
                      >
                        {header}
                      </th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody>
                {loads.map((load) => (
                  <tr key={load.id} className="border-b border-[var(--border)] last:border-b-0">
                    <td className="px-3 py-1.5 text-[12.5px]">
                      <span
                        className={`inline-block rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                          load.role === 'apertura'
                            ? 'bg-[var(--muted)] text-[var(--ink)]'
                            : load.role === 'cierre'
                              ? 'bg-[var(--ok-bg)] text-[var(--ok-fg)]'
                              : 'bg-[var(--muted)] text-[var(--ink)]'
                        }`}
                      >
                        {load.role}
                      </span>
                      {load.role === 'apertura' && (
                        <div className="mt-0.5 text-[10.5px] text-[var(--ink-muted)]">
                          No suma litros ni costo del tramo
                        </div>
                      )}
                    </td>
                    <td className="tnum px-3 py-1.5 text-[12.5px]">
                      {formatDateTime(load.occurredAt)}
                    </td>
                    <td className="tnum px-3 py-1.5 text-[12.5px]">{load.liters} L</td>
                    <td className="tnum px-3 py-1.5 text-[12.5px]">{formatMoney(load.costMxn)}</td>
                    <td className="px-3 py-1.5 text-[12.5px]">
                      {load.capturedByName} ·{' '}
                      <span className="tnum">{formatDateTime(load.capturedAt)}</span>
                      {load.correctedAt && (
                        <span className="block text-[11px] text-[var(--ink-muted)]">
                          Corregida <span className="tnum">{formatDateTime(load.correctedAt)}</span>
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-1.5 text-[12px] text-[var(--ink-muted)]">
                      {load.hasPhoto ? 'con foto' : 'sin foto'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {isOpen ? (
        <div className="mt-4 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3 py-2.5 text-[12.5px] text-[var(--ink-muted)]">
          El reparto y la comparación se calculan al cerrar el tramo con la siguiente carga llena.
        </div>
      ) : (
        <div className="mt-4">
          <h5 className="m-0 text-[13px] font-bold">Reparto del tramo</h5>
          <p className="mt-1 mb-2 text-[12px] text-[var(--ink-muted)]">
            Los litros y el costo se reparten entre los viajes en proporción a sus kilómetros de
            telemetría. Es un reparto, no una medición directa de consumo (INV-7).
          </p>
          {trips.length === 0 ? (
            <div className="rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3 py-2.5 text-[12.5px] text-[var(--ink-muted)]">
              {noTripsMessage}
            </div>
          ) : (
            <div className="overflow-x-auto rounded-[8px] border border-[var(--border)] bg-[var(--card)]">
              <table className="w-full border-collapse">
                <caption className="sr-only">Reparto del tramo por viaje</caption>
                <thead>
                  <tr>
                    {[
                      'Viaje',
                      'Porción',
                      'Distancia',
                      'Participación',
                      'Reparto del tramo · litros',
                      'Reparto del tramo · costo',
                      'Veredicto',
                    ].map((header) => (
                      <th
                        key={header}
                        scope="col"
                        className="whitespace-nowrap border-b border-[var(--border)] bg-[var(--card)] px-3 py-1.5 text-left text-[10.5px] font-bold uppercase tracking-[0.04em] text-[var(--ink-muted)]"
                      >
                        {header}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {trips.map((trip) => {
                    const hasGaps =
                      trip.estimatedGaps.length > 0 || trip.unestimatedGaps.length > 0;
                    const expanded = expandedTrips.has(trip.id);
                    return (
                      <Fragment key={trip.id}>
                        <tr className="border-b border-[var(--border)] last:border-b-0">
                          <td className="px-3 py-1.5 font-mono text-[12.5px] font-semibold">
                            Viaje V-{trip.tripNumber}
                          </td>
                          <td className="px-3 py-1.5 text-[12.5px]">
                            {SEGMENT_PORTION_LABELS[trip.portion] ?? trip.portion}
                            {SEGMENT_PORTION_NOTES[trip.portion] && (
                              <div className="mt-0.5 max-w-[42ch] text-[10.5px] text-[var(--ink-muted)]">
                                {SEGMENT_PORTION_NOTES[trip.portion]}
                              </div>
                            )}
                          </td>
                          <td className="tnum px-3 py-1.5 text-[12.5px]">
                            {formatKm(trip.distanceM)}
                            {trip.distanceEstimatedM > 0 && (
                              <span className="block text-[10.5px] text-[var(--warn-fg)]">
                                + {formatKm(trip.distanceEstimatedM)} estimados
                              </span>
                            )}
                            {hasGaps && (
                              <button
                                type="button"
                                onClick={() => toggleTripGaps(trip.id)}
                                aria-expanded={expanded}
                                className="gk-focus mt-1 cursor-pointer text-[11px] font-semibold text-[var(--primary)] underline decoration-dotted"
                              >
                                Ver huecos
                              </button>
                            )}
                          </td>
                          <td className="tnum px-3 py-1.5 text-[12.5px]">
                            {formatPercentRatio(trip.shareRatio)}
                          </td>
                          <td className="tnum px-3 py-1.5 text-[12.5px]">
                            {trip.litersAttributed} L{' '}
                            <span className="text-[var(--ink-muted)]">(reparto del tramo)</span>
                          </td>
                          <td className="tnum px-3 py-1.5 text-[12.5px]">
                            {formatMoney(trip.costMxnAttributed)}{' '}
                            <span className="text-[var(--ink-muted)]">(reparto del tramo)</span>
                          </td>
                          <td className="px-3 py-1.5 text-[12.5px]">{verdictPill(trip.verdict)}</td>
                        </tr>
                        {expanded && hasGaps && (
                          <tr className="border-b border-[var(--border)] last:border-b-0">
                            <td colSpan={7} className="bg-[var(--surface)] px-3 py-2">
                              <div className="text-[11px] font-bold uppercase tracking-[0.04em] text-[var(--ink-muted)]">
                                Huecos de telemetría
                              </div>
                              <ul className="mt-1 mb-0 list-disc pl-5 text-[12px]">
                                {trip.estimatedGaps.map((gap, index) => (
                                  <li key={`est-${gap.fromPointId}-${gap.toPointId}-${index}`}>
                                    <span className="tnum">
                                      {formatDateTime(gap.fromAt)} → {formatDateTime(gap.toAt)}
                                    </span>{' '}
                                    · + {formatKm(gap.distanceM)}{' '}
                                    <span className="text-[var(--warn-fg)]">estimado</span>
                                  </li>
                                ))}
                                {trip.unestimatedGaps.map((gap, index) => (
                                  <li key={`unest-${gap.fromAt}-${gap.toAt}-${gap.reason}-${index}`}>
                                    <span className="tnum">
                                      {formatDateTime(gap.fromAt)} → {formatDateTime(gap.toAt)}
                                    </span>{' '}
                                    · {GAP_REASON_LABELS[gap.reason] ?? gap.reason} ·{' '}
                                    <span className="font-semibold text-[var(--warn-fg)]">
                                      sin estimar
                                    </span>
                                  </li>
                                ))}
                              </ul>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      <div className="mt-3 border-t border-[var(--border)] pt-2 text-[11.5px] text-[var(--ink-muted)]">
        {isOpen
          ? 'Se calculará al cerrar el tramo.'
          : segment.isFrozen
            ? `Firme desde ${formatDateTime(segment.frozenAt)}`
            : `En conciliación: puede recalcularse si llegan puntos atrasados; queda firme al congelarse.${
                segment.calculatedAt
                  ? ` Recalculado ${formatDateTime(segment.calculatedAt)}.`
                  : ''
              }`}
      </div>
    </section>
  );
}
