import { Fragment, type ReactNode } from 'react';
import type {
  AnalysisFuelItem,
  AnalysisFuelTotals,
  AnalysisReason,
  AnalysisSummaryPayload,
  AnalysisTripDetail,
  AnalysisTripListItem,
} from '@geokontrol/core';
import {
  formatClock,
  formatDateOnly,
  formatDateTime,
  formatDurationLong,
  formatKm,
  formatPercent,
  orderStatusLabel,
  portionLabel,
  signedMinutes,
  signedSeconds,
  stopTypeLabel,
  tripFolio,
} from './format.js';

export interface TripDetailDrawerProps {
  trip: AnalysisTripListItem | null;
  detail: AnalysisTripDetail | null;
  loading: boolean;
  error: string | null;
  notFound: 'not_found' | 'not_past' | null;
  onReload: () => void;
  onBackToList: () => void;
}

function Pill({
  tone,
  children,
}: {
  tone: 'ok' | 'warn' | 'danger' | 'neutral';
  children: ReactNode;
}) {
  const classes = {
    ok: 'bg-[var(--ok-bg)] text-[var(--ok-fg)]',
    warn: 'bg-[var(--warn-bg)] text-[var(--warn-fg)]',
    danger: 'bg-[var(--danger-bg)] text-[var(--danger-fg)]',
    neutral: 'border border-dashed border-[var(--border)] bg-[var(--muted)] text-[var(--ink)]',
  }[tone];
  return (
    <span className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-bold ${classes}`}>
      {children}
    </span>
  );
}

function SectionTitle({
  children,
  nonComparable,
  incomplete,
}: {
  children: ReactNode;
  nonComparable?: boolean;
  incomplete?: boolean;
}) {
  return (
    <h5 className="mt-3.5 mb-2 flex flex-wrap items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.04em] text-[var(--ink-muted)]">
      {children}
      {incomplete ? <Pill tone="warn">incompleto</Pill> : null}
      {nonComparable ? <Pill tone="warn">no comparable</Pill> : null}
    </h5>
  );
}

function ReasonList({ reasons }: { reasons: AnalysisReason[] }) {
  if (reasons.length === 0) return null;
  const unique = reasons.filter(
    (reason, index, list) =>
      list.findIndex(
        (candidate) =>
          candidate.code === reason.code &&
          candidate.scope === reason.scope &&
          candidate.tripStopId === reason.tripStopId &&
          candidate.orderId === reason.orderId &&
          candidate.detail === reason.detail,
      ) === index,
  );
  return (
    <ul className="mt-1.5 mb-0 pl-4 text-[12px]">
      {unique.map((reason, index) => (
        <li key={`${reason.code}-${index}`} className="mt-0.5">
          {reason.detail ?? reason.code}
        </li>
      ))}
    </ul>
  );
}

function summaryStatusPill(detail: AnalysisTripDetail) {
  if (detail.summaryStatus === 'en_calculo') return <Pill tone="warn">resumen en cálculo</Pill>;
  if (detail.summaryStatus === 'pendiente') return <Pill tone="neutral">pendiente</Pill>;
  return <Pill tone="neutral">listo</Pill>;
}

function statePills(item: AnalysisTripListItem) {
  const pills: ReactNode[] = [];
  if (item.status === 'cancelado') {
    pills.push(
      <Pill key="cancelado" tone="neutral">
        cancelado
      </Pill>,
    );
    pills.push(
      <Pill key="nc" tone="warn">
        no comparable
      </Pill>,
    );
    return pills;
  }
  if (item.verdict === 'completo') {
    pills.push(
      <Pill key="verdict" tone="ok">
        completo
      </Pill>,
    );
  } else if (item.verdict === 'incompleto') {
    pills.push(
      <Pill key="verdict" tone="warn">
        incompleto
      </Pill>,
      <Pill key="nc" tone="warn">
        no comparable
      </Pill>,
    );
  } else if (item.verdict === 'excluido') {
    pills.push(
      <Pill key="verdict" tone="warn">
        excluido
      </Pill>,
      <Pill key="nc" tone="warn">
        no comparable
      </Pill>,
    );
  } else {
    pills.push(
      <Pill key="verdict" tone="warn">
        sin veredicto
      </Pill>,
      <Pill key="nc" tone="warn">
        no comparable
      </Pill>,
    );
  }
  if (item.isLoadOnly) {
    pills.push(
      <Pill key="load" tone="neutral">
        solo carga
      </Pill>,
    );
  }
  return pills;
}

function TimeSection({ summary }: { summary: AnalysisSummaryPayload }) {
  const time = summary.time;
  const direction =
    time.totalDiffSeconds === null
      ? null
      : time.totalDiffSeconds > 0
        ? 'real posterior al plan'
        : time.totalDiffSeconds < 0
          ? 'real anterior al plan'
          : 'igual que el plan';

  return (
    <section data-testid="time-comparison-block">
      <SectionTitle
        incomplete={!time.complete}
        nonComparable={!time.comparable}
      >
        Tiempo del viaje
      </SectionTitle>
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-[10px] border border-[var(--border)] bg-[var(--card)] p-2.5">
          <div className="text-[10.5px] font-bold uppercase text-[var(--ink-muted)]">Salida planeada</div>
          <div className="tnum text-[14px] font-bold">{formatClock(time.plannedDepartureAt)}</div>
          <div className="mt-1 text-[11.5px] text-[var(--ink-muted)]">
            Salida real <strong className="tnum text-[var(--ink)]">{formatClock(time.startedAt)}</strong>
          </div>
          <div className="tnum text-[11.5px] text-[var(--ink-muted)]">
            {signedMinutes(time.departureDiffMinutes)}
          </div>
        </div>
        <div className="rounded-[10px] border border-[var(--border)] bg-[var(--card)] p-2.5">
          <div className="text-[10.5px] font-bold uppercase text-[var(--ink-muted)]">Regreso planeado</div>
          <div className="tnum text-[14px] font-bold">{formatClock(time.plannedReturnAt)}</div>
          <div className="mt-1 text-[11.5px] text-[var(--ink-muted)]">
            Regreso real <strong className="tnum text-[var(--ink)]">{formatClock(time.closedAt)}</strong>
          </div>
          <div className="tnum text-[11.5px] text-[var(--ink-muted)]">
            {signedMinutes(time.returnDiffMinutes)}
          </div>
        </div>
        <div className="rounded-[10px] border border-[var(--border)] bg-[var(--card)] p-2.5">
          <div className="text-[10.5px] font-bold uppercase text-[var(--ink-muted)]">Duración planeada</div>
          <div className="tnum text-[14px] font-bold">{formatDurationLong(time.plannedDurationSeconds)}</div>
        </div>
        <div className="rounded-[10px] border border-[var(--border)] bg-[var(--card)] p-2.5">
          <div className="text-[10.5px] font-bold uppercase text-[var(--ink-muted)]">Duración real</div>
          <div className="tnum text-[14px] font-bold">{formatDurationLong(time.actualDurationSeconds)}</div>
        </div>
      </div>
      <div className="mt-2 rounded-[10px] border border-[var(--primary)] bg-[var(--card)] p-2.5 shadow-[inset_3px_0_0_var(--primary)]">
        <div className="text-[10.5px] font-bold uppercase text-[var(--ink-muted)]">Diferencia esperada</div>
        <div className="tnum text-[18px] font-bold">
          {time.complete ? signedMinutes(time.totalDiffMinutes) : 'No comparable'}
        </div>
        {time.complete ? (
          <div className="tnum text-[11.5px] text-[var(--ink-muted)]">
            {signedSeconds(time.totalDiffSeconds)} · {direction}
          </div>
        ) : (
          <>
            <ReasonList reasons={time.reasons} />
          </>
        )}
      </div>
      <p className="mt-1.5 mb-0 text-[11.5px] text-[var(--ink-muted)]">
        Diferencia esperada de tiempo: compara lo real contra el plan; el sistema no mide tráfico y no es un desvío.
      </p>
    </section>
  );
}

function StopsSection({ summary }: { summary: AnalysisSummaryPayload }) {
  const hasIncomplete = summary.stops.some((stop) => !stop.comparable || !stop.complete);
  return (
    <section data-testid="stops-orders-block">
      <SectionTitle
        incomplete={summary.stops.some((stop) => !stop.complete)}
        nonComparable={hasIncomplete || !summary.verdict.comparable}
      >
        Pedidos y paradas
      </SectionTitle>
      {summary.stops.length === 0 ? (
        <div className="rounded-[10px] border border-[var(--border)] bg-[var(--card)] p-2.5 text-[12.5px]">
          <div className="font-bold">Sin paradas de entrega: este viaje es de solo carga.</div>
          <div className="mt-1 text-[var(--ink-muted)]">
            El tiempo, la trayectoria y el combustible sí se comparan.
          </div>
        </div>
      ) : (
        <div className="grid gap-2">
          {summary.stops.map((stop) => {
            const showEvidence = stop.orders.some((order) => order.deliveryEvent !== null);
            return (
              <div
                key={stop.tripStopId}
                data-testid={`stop-card-${stop.sequence}`}
                className="rounded-[10px] border border-[var(--border)] bg-[var(--card)] p-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-[13px] font-bold">
                    Parada {stop.sequence} · {stop.label ?? 'Entrega'}
                  </div>
                  {!stop.complete ? <Pill tone="warn">incompleto</Pill> : null}
                  {!stop.comparable ? <Pill tone="warn">no comparable</Pill> : null}
                </div>
                <div className="tnum mt-1.5 flex flex-wrap gap-3 text-[12px]">
                  <span>
                    ETA planeado:{' '}
                    <strong>{stop.hasEta ? formatClock(stop.etaAt) : 'Sin ETA planeado'}</strong>
                  </span>
                  <span>
                    Arribo real:{' '}
                    <strong>{stop.hasArrival ? formatClock(stop.arrivedAt) : 'Sin arribo'}</strong>
                  </span>
                  <span>
                    Diferencia:{' '}
                    <strong>
                      {stop.hasEta && stop.hasArrival
                        ? signedMinutes(stop.arrivalDiffMinutes)
                        : 'No comparable'}
                    </strong>
                  </span>
                </div>
                {stop.reasons.length > 0 ? <ReasonList reasons={stop.reasons} /> : null}
                <div className="mt-2 overflow-hidden rounded-[8px] border border-[var(--border)]">
                  <table className="w-full border-collapse text-[12px]">
                    <thead>
                      <tr className="bg-[var(--surface)] text-left text-[10px] uppercase text-[var(--ink-muted)]">
                        <th className="px-2 py-1">Folio ERP</th>
                        <th className="px-2 py-1">Estado actual</th>
                        {showEvidence ? <th className="px-2 py-1">Evidencia E03 (opcional)</th> : null}
                      </tr>
                    </thead>
                    <tbody>
                      {stop.orders.map((order) => (
                        <tr key={order.orderId} className="border-t border-[var(--border)]">
                          <td className="px-2 py-1 font-mono font-semibold">{order.erpFolio}</td>
                          <td className="px-2 py-1">{orderStatusLabel(order.status)}</td>
                          {showEvidence ? (
                            <td className="px-2 py-1">
                              {order.deliveryEvent
                                ? `${formatDateTime(order.deliveryEvent.occurredAt)} · ${order.deliveryEvent.channel}`
                                : '—'}
                            </td>
                          ) : null}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {showEvidence ? (
                  <p className="mt-1.5 mb-0 text-[11.5px] text-[var(--ink-muted)]">
                    La evidencia E03 es opcional; sin ella el arribo de E05 basta.
                  </p>
                ) : null}
              </div>
            );
          })}
        </div>
      )}

      {summary.specialStops.length > 0 ? (
        <div className="mt-2">
          <div className="text-[11.5px] font-bold text-[var(--ink-muted)]">
            Paradas especiales del viaje (no generan pedidos)
          </div>
          <ul className="mt-1.5 grid list-none gap-1.5 p-0">
            {summary.specialStops.map((stop) => (
              <li
                key={stop.tripStopId}
                className="flex flex-wrap justify-between gap-2 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2 py-1.5 text-[12px]"
              >
                <span>
                  Parada {stop.sequence} · {stopTypeLabel(stop.stopType)} · {stop.label ?? '—'}
                </span>
                <span>
                  {stop.stopType === 'comida'
                    ? 'Sin evaluación por geocerca'
                    : stop.arrivedAt
                      ? `Arribo ${formatClock(stop.arrivedAt)}`
                      : 'Sin arribo'}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

function CorridorSection({ summary }: { summary: AnalysisSummaryPayload }) {
  const deviation = summary.corridor.deviation;
  const noRoute = deviation.reasons.some((reason) => reason.code === 'sin_ruta_planeada');
  const noPoints = deviation.reasons.some(
    (reason) => reason.code === 'sin_puntos_validos' || reason.code === 'puntos_insuficientes',
  );
  const hasDeviation = deviation.complete && (deviation.sustainedExits ?? 0) > 0;
  const width = summary.corridor.corridorWidthM ?? '—';

  return (
    <section data-testid="corridor-deviation-block">
      <SectionTitle
        incomplete={!deviation.complete}
        nonComparable={!deviation.comparable}
      >
        Trayectoria y corredor
      </SectionTitle>
      {noRoute ? (
        <div className="rounded-[10px] border border-[var(--warn-fg)] bg-[var(--warn-bg)] p-2.5 text-[12px] text-[var(--warn-fg)]">
          Sin ruta planeada vigente: se muestra la trayectoria real sin corredor.
          <div className="mt-1">Desvío del corredor: No comparable</div>
        </div>
      ) : null}
      {noPoints ? (
        <div className="rounded-[10px] border border-[var(--warn-fg)] bg-[var(--warn-bg)] p-2.5 text-[12px] text-[var(--warn-fg)]">
          <ReasonList reasons={deviation.reasons} />
        </div>
      ) : null}
      {deviation.complete ? (
        <>
          <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
            {hasDeviation ? (
              <Pill tone="danger">Desvío sostenido</Pill>
            ) : (
              <Pill tone="ok">Sin desvío sostenido</Pill>
            )}
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-[10px] border border-[var(--border)] bg-[var(--card)] p-2.5">
              <div className="text-[10.5px] font-bold uppercase text-[var(--ink-muted)]">Salidas sostenidas</div>
              <div className="tnum text-[16px] font-bold">{deviation.sustainedExits ?? 0}</div>
            </div>
            <div className="rounded-[10px] border border-[var(--border)] bg-[var(--card)] p-2.5">
              <div className="text-[10.5px] font-bold uppercase text-[var(--ink-muted)]">
                Distancia fuera del corredor
              </div>
              <div className="tnum text-[16px] font-bold">{formatKm(deviation.distanceOutsideM)}</div>
            </div>
            <div className="rounded-[10px] border border-[var(--border)] bg-[var(--card)] p-2.5">
              <div className="text-[10.5px] font-bold uppercase text-[var(--ink-muted)]">
                Tiempo fuera del corredor
              </div>
              <div className="tnum text-[16px] font-bold">{deviation.timeOutsideMinutes ?? 0} min</div>
            </div>
          </div>
        </>
      ) : (
        !noRoute && !noPoints ? (
          <div className="rounded-[10px] border border-[var(--warn-fg)] bg-[var(--warn-bg)] p-2.5 text-[12px] text-[var(--warn-fg)]">
            Desvío del corredor: No comparable
            <ReasonList reasons={deviation.reasons} />
          </div>
        ) : null
      )}
      <p className="mt-1.5 mb-0 text-[11.5px] text-[var(--ink-muted)]">
        Regla de E05: salida sostenida con dos puntos consecutivos o 5 min fuera del corredor; ancho del corredor{' '}
        {width} m según la configuración vigente (AD-10).
      </p>
      <p className="mt-1.5 mb-0 text-[11.5px] text-[var(--ink-muted)]">
        La diferencia esperada de tiempo se muestra aparte en Tiempo del viaje; no es un desvío ni se atribuye a tráfico.
      </p>
    </section>
  );
}

function FuelItemsTable({ items }: { items: AnalysisFuelItem[] }) {
  return (
    <div className="overflow-x-auto rounded-[8px] border border-[var(--border)]">
      <table className="w-full border-collapse text-[12px]">
        <thead>
          <tr className="bg-[var(--surface)] text-left text-[10px] uppercase text-[var(--ink-muted)]">
            <th className="px-2 py-1">Tramo</th>
            <th className="px-2 py-1">Porción</th>
            <th className="px-2 py-1">Participación</th>
            <th className="px-2 py-1">Litros atribuidos</th>
            <th className="px-2 py-1">Costo atribuido</th>
            <th className="px-2 py-1">Estado</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <Fragment key={item.segmentId}>
              <tr className="border-t border-[var(--border)]">
                <td className="tnum px-2 py-1">
                  {formatDateTime(item.openedAt)} – {formatDateTime(item.closedAt)}
                </td>
                <td className="px-2 py-1">{portionLabel(item.portion)}</td>
                <td className="tnum px-2 py-1">{formatPercent(item.shareRatio)}</td>
                <td className="tnum px-2 py-1">{item.litersAttributed} L (reparto del tramo)</td>
                <td className="tnum px-2 py-1">${item.costMxnAttributed} (reparto del tramo)</td>
                <td className="px-2 py-1">
                  <span className="flex flex-wrap gap-1">
                    <Pill tone={item.isFrozen ? 'ok' : 'warn'}>
                      {item.isFrozen ? 'firme' : 'en conciliación'}
                    </Pill>
                    {!item.isComplete ? <Pill tone="warn">incompleto</Pill> : null}
                  </span>
                </td>
              </tr>
              {item.segmentIncompleteReasons.length > 0 ? (
                <tr className="bg-[var(--surface)]">
                  <td
                    colSpan={6}
                    className="px-2 py-1 text-[11.5px] text-[var(--ink-muted)]"
                  >
                    Motivos E04 del tramo ({item.segmentCompleteness}):{' '}
                    {item.segmentIncompleteReasons
                      .map((reason) => (reason.detail ? `${reason.code}: ${reason.detail}` : reason.code))
                      .join('; ')}
                  </td>
                </tr>
              ) : null}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function FuelTotalsLine({
  totals,
  incomplete,
  nonComparable,
  partial,
  label = 'Total atribuido del viaje',
}: {
  totals: AnalysisFuelTotals;
  incomplete?: boolean;
  nonComparable?: boolean;
  partial?: boolean;
  label?: string;
}) {
  const marker = incomplete
    ? ' · incompleto · no comparable'
    : nonComparable
      ? ' · no comparable'
      : partial
        ? ' · parcial'
        : '';
  return (
    <p data-testid="fuel-totals" className="tnum m-0 text-[12px]">
      {label}: {totals.liters} L (reparto del tramo) · ${totals.costMxn} (reparto del
      tramo)
      {marker}
    </p>
  );
}

function FuelSection({
  summary,
  onReload,
}: {
  summary: AnalysisSummaryPayload;
  onReload: () => void;
}) {
  const fuel = summary.fuel;
  // Solo la atribución guardada puede marcarse incompleta/no comparable en el
  // encabezado; «sin atribución», tramo abierto y «en cálculo» son estados
  // propios, no una métrica incompleta (`AD-63`, `E08-REQ-62`).
  const hasAttribution = fuel.status === 'con_atribucion';
  return (
    <section data-testid="fuel-attribution-block">
      <SectionTitle
        incomplete={hasAttribution && !fuel.complete}
        nonComparable={hasAttribution && !fuel.comparable}
      >
        Combustible atribuido
      </SectionTitle>
      <div className="mb-1 text-[11.5px] font-semibold text-[var(--ink-muted)]">Reparto del tramo</div>
      <p className="mt-0 mb-1.5 text-[11.5px] text-[var(--ink-muted)]">
        Leído de E04; esta vista no recalcula la atribución (INV-7).
      </p>
      {fuel.status === 'con_atribucion' ? (
        <div className="grid gap-2">
          <FuelItemsTable items={fuel.items} />
          {fuel.totals ? (
            <FuelTotalsLine
              totals={fuel.totals}
              incomplete={!fuel.complete}
              nonComparable={!fuel.comparable}
            />
          ) : null}
          {fuel.reasons.length > 0 ? <ReasonList reasons={fuel.reasons} /> : null}
        </div>
      ) : fuel.status === 'atribucion_en_calculo' ? (
        <div className="grid gap-2">
          <div className="rounded-[10px] border border-[var(--warn-fg)] bg-[var(--warn-bg)] p-2.5 text-[12px] text-[var(--warn-fg)]">
            <div className="flex flex-wrap items-center gap-1.5">
              <Pill tone="warn">atribución en cálculo</Pill>
            </div>
            <p className="mt-1.5 mb-0">
              E04 está calculando el reparto del tramo de este viaje; cuando termine aparecerá aquí. No se muestra como sin atribución ni como cero.
            </p>
            {fuel.reasons.length > 0 ? <ReasonList reasons={fuel.reasons} /> : null}
          </div>
          {fuel.items.length > 0 ? (
            <div className="grid gap-2">
              <div className="text-[11.5px] font-semibold text-[var(--ink-muted)]">
                Datos disponibles del reparto
              </div>
              <FuelItemsTable items={fuel.items} />
              {fuel.totals ? (
                <FuelTotalsLine totals={fuel.totals} label="Datos disponibles" partial />
              ) : null}
            </div>
          ) : null}
          <p className="m-0 text-[11.5px] text-[var(--ink-muted)]">
            La vista no dispara el cálculo; se relee con «Actualizar» o al reabrir la ficha.
          </p>
          <button
            type="button"
            onClick={onReload}
            className="gk-focus w-fit rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[12px] font-semibold"
          >
            Actualizar
          </button>
        </div>
      ) : fuel.status === 'tramo_abierto' ? (
        <div className="grid gap-2">
          <div className="rounded-[10px] border border-[var(--border)] bg-[var(--card)] p-2.5 text-[12px]">
            <div className="font-bold">Tramo abierto</div>
            {fuel.openSegment ? (
              <div className="tnum mt-1 text-[12px]">
                Abierto desde <strong>{formatDateTime(fuel.openSegment.openedAt)}</strong>
              </div>
            ) : null}
            <p className="mt-1 mb-0">
              El tramo de combustible de la unidad sigue abierto; todavía no hay reparto del tramo guardado. No se muestra como 0 L ni $0.00.
            </p>
            {fuel.reasons.length > 0 ? <ReasonList reasons={fuel.reasons} /> : null}
          </div>
          <p className="m-0 text-[11.5px] text-[var(--ink-muted)]">
            Leído de E04 sin recalcular (INV-7). Un tramo abierto no es «sin atribución».
          </p>
        </div>
      ) : (
        <div className="rounded-[10px] border border-[var(--border)] bg-[var(--card)] p-2.5 text-[12px]">
          <div className="font-bold">Sin atribución</div>
          <p className="mt-1 mb-0">
            Este viaje no tiene reparto de combustible guardado en E04. No se muestra como 0 L ni $0.00.
          </p>
        </div>
      )}
    </section>
  );
}

function ComparabilityBanner({ detail }: { detail: AnalysisTripDetail }) {
  if (detail.verdict === 'incompleto' || detail.nonComparableCode === 'incompleto') {
    const reasons = detail.reasons.filter((reason) => reason.scope !== 'resumen');
    return (
      <div
        role="status"
        className="mt-3 rounded-[10px] border border-[var(--warn-fg)] bg-[var(--warn-bg)] p-2.5 text-[12px] text-[var(--warn-fg)]"
      >
        <div className="font-bold">Incompleto: no comparable a un viaje completo (INV-9).</div>
        {reasons.length > 0 ? (
          <ReasonList reasons={reasons} />
        ) : detail.nonComparableReason ? (
          <div className="mt-1">{detail.nonComparableReason}</div>
        ) : null}
      </div>
    );
  }
  if (detail.verdict === 'excluido' || detail.nonComparableCode === 'excluido') {
    return (
      <div
        role="status"
        className="mt-3 rounded-[10px] border border-[var(--warn-fg)] bg-[var(--warn-bg)] p-2.5 text-[12px] text-[var(--warn-fg)]"
      >
        <div className="font-bold">No comparable: viaje excluido de la comparación.</div>
        <div className="mt-1">
          Excluido por {detail.excludedByName ?? '—'} el {formatDateTime(detail.excludedAt)}.
          Motivo: «{detail.exclusionReason ?? detail.nonComparableReason ?? 'Sin motivo registrado'}».
        </div>
      </div>
    );
  }
  if (detail.verdict === null) {
    return (
      <div
        role="status"
        className="mt-3 rounded-[10px] border border-[var(--warn-fg)] bg-[var(--warn-bg)] p-2.5 text-[12px] text-[var(--warn-fg)]"
      >
        <div className="font-bold">Sin veredicto (pendiente de evaluación).</div>
        <div className="mt-1">No comparable hasta que E05 guarde el veredicto del viaje.</div>
      </div>
    );
  }
  return null;
}

function SummaryFooter({ detail, summary }: { detail: AnalysisTripDetail; summary: AnalysisSummaryPayload }) {
  const freeze = summary.freeze;
  return (
    <footer
      data-testid="summary-state-footer"
      className="mt-3 grid gap-1 border-t border-[var(--border)] pt-2.5 text-[12px] text-[var(--ink-muted)]"
    >
      <div>
        <strong className="text-[var(--ink)]">Tiempo, pedidos y desvío:</strong>{' '}
        {freeze.time.state === 'firme' ? (
          <>
            firme desde {formatDateTime(freeze.time.frozenAt)}{' '}
            <Pill tone="ok">firme</Pill>
          </>
        ) : (
          <>
            en conciliación{' '}
            <Pill tone="warn">en conciliación</Pill>
            <div>Se actualiza si llegan puntos atrasados o cambia el veredicto (E05).</div>
          </>
        )}
      </div>
      <div>
        <strong className="text-[var(--ink)]">Combustible:</strong>{' '}
        {freeze.fuel.state === 'firme' ? (
          <>
            firme desde {formatDateTime(freeze.fuel.frozenAt)}{' '}
            <Pill tone="ok">firme</Pill>
          </>
        ) : freeze.fuel.state === 'sin_atribucion' ? (
          'sin atribución'
        ) : summary.fuel.status === 'tramo_abierto' ? (
          'tramo abierto'
        ) : summary.fuel.status === 'atribucion_en_calculo' ? (
          'atribución en cálculo'
        ) : (
          'en conciliación'
        )}
      </div>
      <div>
        Resumen generado {formatDateTime(detail.calculatedAt ?? summary.computedAt)} · leído sin recalcular (AD-6).
      </div>
    </footer>
  );
}

export function TripDetailDrawer(props: TripDetailDrawerProps) {
  const { trip, detail, loading, error, notFound, onReload, onBackToList } = props;
  if (!trip && !detail && !notFound && !error && !loading) return null;

  if (!trip && !detail) {
    return (
      <section
        data-testid="trip-detail-drawer"
        className="border-t border-[var(--border)] border-l-4 border-l-[var(--primary)] bg-[var(--surface)] px-4 py-3.5"
      >
        {notFound === 'not_found' ? (
          <>
            <h4 className="m-0 text-[15px] font-bold">Viaje no encontrado</h4>
            <p className="mt-1 mb-0 text-[12.5px] text-[var(--ink-muted)]">
              El viaje ya no existe o el enlace no es válido.
            </p>
            <button
              type="button"
              onClick={onBackToList}
              className="gk-focus mt-2 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[12px] font-semibold"
            >
              Volver a la lista
            </button>
          </>
        ) : notFound === 'not_past' ? (
          <>
            <h4 className="m-0 text-[15px] font-bold">Este viaje no es un viaje pasado</h4>
            <p className="mt-1 mb-0 text-[12.5px] text-[var(--ink-muted)]">
              Solo se pueden consultar viajes cerrados o cancelados. Este viaje sigue abierto.
            </p>
            <button
              type="button"
              onClick={onBackToList}
              className="gk-focus mt-2 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[12px] font-semibold"
            >
              Volver a la lista
            </button>
          </>
        ) : error ? (
          <>
            <div role="alert" className="text-[12.5px] text-[var(--danger-fg)]">
              No se pudo cargar el resumen del viaje.
            </div>
            <button
              type="button"
              onClick={onReload}
              className="gk-focus mt-2 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[12px] font-semibold"
            >
              Reintentar
            </button>
          </>
        ) : (
          <div className="text-[12.5px] text-[var(--ink-muted)]">Cargando resumen del viaje...</div>
        )}
      </section>
    );
  }

  const item = detail ?? trip!;

  if (notFound === 'not_found') {
    return (
      <section
        data-testid="trip-detail-drawer"
        className="border-t border-[var(--border)] border-l-4 border-l-[var(--primary)] bg-[var(--surface)] px-4 py-3.5"
      >
        <h4 className="m-0 text-[15px] font-bold">Viaje no encontrado</h4>
        <p className="mt-1 mb-0 text-[12.5px] text-[var(--ink-muted)]">
          El viaje ya no existe o el enlace no es válido.
        </p>
        <button
          type="button"
          onClick={onBackToList}
          className="gk-focus mt-2 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[12px] font-semibold"
        >
          Volver a la lista
        </button>
      </section>
    );
  }

  if (notFound === 'not_past') {
    return (
      <section
        data-testid="trip-detail-drawer"
        className="border-t border-[var(--border)] border-l-4 border-l-[var(--primary)] bg-[var(--surface)] px-4 py-3.5"
      >
        <h4 className="m-0 text-[15px] font-bold">Este viaje no es un viaje pasado</h4>
        <p className="mt-1 mb-0 text-[12.5px] text-[var(--ink-muted)]">
          Solo se pueden consultar viajes cerrados o cancelados. Este viaje sigue abierto.
        </p>
        <button
          type="button"
          onClick={onBackToList}
          className="gk-focus mt-2 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[12px] font-semibold"
        >
          Volver a la lista
        </button>
      </section>
    );
  }

  return (
    <section
      data-testid="trip-detail-drawer"
      className="border-t border-[var(--border)] border-l-4 border-l-[var(--primary)] bg-[var(--surface)] px-4 py-3.5"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h4 className="m-0 text-[16px] font-bold">
            Viaje {tripFolio(item.tripNumber)}{' '}
            <span className="font-mono text-[15px]">{item.unit.code}</span>
            {item.unit.plate ? (
              <span className="text-[12px] font-normal text-[var(--ink-muted)]"> · {item.unit.plate}</span>
            ) : null}
          </h4>
          <div className="tnum mt-0.5 text-[12px] text-[var(--ink-muted)]">
            {formatDateOnly(item.operationalDate)}
          </div>
          <div className="mt-1 flex flex-wrap gap-1">{statePills(item)}</div>
        </div>
        {detail ? summaryStatusPill(detail) : null}
      </div>

      {loading && !detail ? (
        <div className="mt-3 grid gap-2">
          <div className="text-[12px] text-[var(--ink-muted)]">Cargando resumen del viaje...</div>
          <div className="h-3 rounded bg-[var(--muted)]" />
          <div className="h-12 rounded border border-[var(--border)] bg-[var(--card)]" />
          <div className="h-12 rounded border border-[var(--border)] bg-[var(--card)]" />
        </div>
      ) : null}

      {error ? (
        <div
          role="alert"
          className="mt-3 rounded-[8px] border border-[var(--danger-fg)] bg-[var(--danger-bg)] px-3 py-2 text-[12.5px] text-[var(--danger-fg)]"
        >
          <div>No se pudo cargar el resumen del viaje.</div>
          <button
            type="button"
            onClick={onReload}
            className="gk-focus mt-1.5 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[12px] font-semibold text-[var(--ink)]"
          >
            Reintentar
          </button>
        </div>
      ) : null}

      {detail && item.status !== 'cancelado' ? <ComparabilityBanner detail={detail} /> : null}

      {detail && detail.summaryStatus === 'pendiente' && item.status !== 'cancelado' ? (
        <div
          data-testid="summary-pending"
          className="mt-3 rounded-[10px] border border-[var(--border)] bg-[var(--card)] p-3"
        >
          <div className="text-[14px] font-bold">Resumen pendiente</div>
          <p className="mt-1 mb-0 text-[12.5px] text-[var(--ink-muted)]">
            Este viaje todavía no tiene resumen materializado. No se calcula al abrir la vista; se genera al cerrar el viaje o en la carga inicial del módulo.
          </p>
          <button
            type="button"
            onClick={onReload}
            className="gk-focus mt-2 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[12px] font-semibold"
          >
            Actualizar
          </button>
        </div>
      ) : null}

      {detail && detail.summaryStatus === 'en_calculo' && item.status !== 'cancelado' ? (
        <div data-testid="summary-calculating" className="mt-3 grid gap-2">
          <div className="rounded-[10px] border border-[var(--warn-fg)] bg-[var(--warn-bg)] p-2.5 text-[12.5px] text-[var(--warn-fg)]">
            Resumen en cálculo: se está actualizando; vuelve a consultar en unos segundos.
          </div>
          <div className="h-12 rounded border border-[var(--border)] bg-[var(--card)]" />
          <div className="h-12 rounded border border-[var(--border)] bg-[var(--card)]" />
          <div className="text-[12px] text-[var(--ink-muted)]">Resumen en cálculo…</div>
          <button
            type="button"
            onClick={onReload}
            className="gk-focus w-fit rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[12px] font-semibold"
          >
            Actualizar
          </button>
        </div>
      ) : null}

      {detail && item.status === 'cancelado' ? (
        <div data-testid="cancelled-summary" className="mt-3 rounded-[10px] border border-[var(--border)] bg-[var(--card)] p-3">
          <div className="text-[14px] font-bold">Viaje cancelado</div>
          <div className="mt-1 text-[12.5px]">Estado: cancelado</div>
          <div className="text-[12.5px]">
            Hora de cancelación: {formatDateTime(detail.cancelledAt)}
          </div>
          <div className="text-[12.5px]">
            Motivo: «{detail.cancelReason ?? 'Sin motivo registrado'}».
          </div>
          <p className="mt-1.5 mb-0 text-[12px] text-[var(--ink-muted)]">
            El viaje nunca salió: no hay métricas de tiempo, pedidos, corredor ni combustible que comparar.
          </p>
          <div className="mt-2 text-[11.5px] text-[var(--ink-muted)]">
            {detail.summaryStatus === 'listo'
              ? `Resumen generado ${formatDateTime(detail.calculatedAt)} · leído sin recalcular (AD-6).`
              : detail.summaryStatus === 'en_calculo'
                ? 'Resumen en cálculo · leído sin recalcular (AD-6).'
                : 'Resumen pendiente de materializar · leído sin recalcular (AD-6).'}
          </div>
        </div>
      ) : null}

      {detail &&
      detail.summaryStatus === 'listo' &&
      item.status !== 'cancelado' &&
      detail.summary &&
      !('cancelled' in detail.summary) ? (
        <div className="mt-3">
          <TimeSection summary={detail.summary} />
          <ClosureOrigin detail={detail} />
          <StopsSection summary={detail.summary} />
          <CorridorSection summary={detail.summary} />
          <FuelSection summary={detail.summary} onReload={onReload} />
          <SummaryFooter detail={detail} summary={detail.summary} />
        </div>
      ) : null}
    </section>
  );
}

function ClosureOrigin({ detail }: { detail: AnalysisTripDetail }) {
  if (detail.closeSource === 'automatico') {
    return (
      <p className="mt-1 mb-0 text-[12px]">
        Cierre: automático por geocerca de regreso al corredor · {formatDateTime(detail.closedAt)}
      </p>
    );
  }
  if (detail.closeSource === 'manual') {
    return (
      <p className="mt-1 mb-0 text-[12px]">
        Cierre: manual · {detail.closedByName ?? '—'} · {formatDateTime(detail.closedAt)} · motivo: «
        {detail.closeReason ?? 'Sin motivo registrado'}»
      </p>
    );
  }
  return null;
}
