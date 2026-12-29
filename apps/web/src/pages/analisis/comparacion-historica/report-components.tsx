import { Link } from 'react-router-dom';
import type {
  MonthlyArrivalBlock,
  MonthlyConsumptionBlock,
  MonthlyDeviationBlock,
  MonthlyExpectedTimeBlock,
  MonthlyTripRow,
  MonthlyUnitComparabilityState,
  MonthlyUnitReport,
  MonthlyUnitSummary,
} from '@geokontrol/core';
import { formatDateOnly, tripFolio } from '../format.js';
import {
  blockReasonText,
  comparisonDisplay,
  directionPhrase,
  formatKmPerL,
  formatSignedMinutes,
  formatSignedPct,
  monthLabel,
  monthShortLabel,
  tripDeepLink,
  TRIP_LABEL_DISPLAY,
} from './helpers.js';
import {
  ArrivalComparisonView,
  ConsumptionComparisonView,
  DeviationComparisonView,
  Pill,
  stateLabel,
  TimeComparisonView,
  UnitStatePills,
} from './ui-primitives.js';

function loadOnlyArrivalText(count: number): string {
  return `${count} ${count === 1 ? 'viaje' : 'viajes'} de solo carga sin arribo`;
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
