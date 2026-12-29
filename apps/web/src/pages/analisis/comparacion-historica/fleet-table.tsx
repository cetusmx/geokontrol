import { Link } from 'react-router-dom';
import type { MonthlyUnitSummary } from '@geokontrol/core';
import {
  blockReasonText,
  comparisonDisplay,
  directionPhrase,
  formatKmPerL,
  formatSignedMinutes,
  formatSignedPct,
  monthShortLabel,
} from './helpers.js';
import { loadOnlyArrivalText, Pill, stateLabel, UnitStatePills } from './ui-primitives.js';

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
