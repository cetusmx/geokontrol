import type {
  MonthlyArrivalBlock,
  MonthlyConsumptionBlock,
  MonthlyDeviationBlock,
  MonthlyExpectedTimeBlock,
  MonthlyUnitComparabilityState,
  MonthlyUnitReport,
  MonthlyUnitSummary,
} from '@geokontrol/core';
import {
  blockReasonText,
  directionPhrase,
  formatKmPerL,
  formatSignedMinutes,
  formatSignedPct,
  monthLabel,
  monthShortLabel,
} from './helpers.js';
import {
  ArrivalComparisonView,
  ConsumptionComparisonView,
  DeviationComparisonView,
  loadOnlyArrivalText,
  Pill,
  TimeComparisonView,
} from './ui-primitives.js';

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
