import React from 'react';
import {
  DELIVERY_ALERT_MINUTES,
  formatTripFolio,
  type TripDetail,
  type TripLiveStatus,
} from '@geokontrol/core';
import { formatClock, APP_TIMEZONE } from '../../lib/datetime.js';
import {
  TRIP_STATUS_LABELS,
  kilometers,
  tripStatusClass,
  verdictClass,
  verdictLabel,
} from './jornada-etiquetas.js';

/**
 * Tarjeta del viaje en vivo (`E05-REQ-44`..`46`).
 *
 * Pinta lo que el backend calculó y guardó: próxima parada, ETA vivo, demora y
 * distancia restante. El estado se lee de la respuesta viva —no del viaje que
 * trajo la jornada— y las métricas solo se muestran mientras el viaje está `en
 * curso`: después del cierre, el ETA guardado ya no es una proyección vigente.
 * La hora de cálculo viaja con la tarjeta para que un ETA conservado tras un
 * fallo de ruteo se lea como lo que es (`INV-9`), la cobertura nula se marca
 * incompleta y la demora se pinta contra el umbral de E02, señalando solo el
 * exceso (`E05-REQ-46`).
 */
export function TripLiveCard({
  trip,
  status,
  detail,
  error,
}: {
  trip: { tripId: string; tripNumber: number; status: string };
  status: TripLiveStatus | null;
  detail: TripDetail | null;
  error: string | null;
}) {
  const effectiveStatus = status?.status ?? trip.status;
  const live = effectiveStatus === 'en_curso';
  const nextStop =
    status?.nextStopId != null
      ? (detail?.stops.find((stop) => stop.id === status.nextStopId) ?? null)
      : null;
  const coverage =
    status?.coverageRatio === null || status?.coverageRatio === undefined
      ? null
      : Math.round(status.coverageRatio * 100);
  const delayExcess =
    status?.delayMinutes !== null &&
    status?.delayMinutes !== undefined &&
    status.delayMinutes > DELIVERY_ALERT_MINUTES
      ? status.delayMinutes - DELIVERY_ALERT_MINUTES
      : 0;

  return (
    <section
      data-testid="monitoreo-trip-live"
      aria-label={`Viaje ${formatTripFolio(trip.tripNumber)} en vivo`}
      className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="m-0 text-[14px] font-bold tracking-[-0.01em]">
          Viaje {formatTripFolio(trip.tripNumber)} en vivo
        </h3>
        <div className="flex flex-wrap items-center gap-1.5">
          <span
            data-testid="trip-live-verdict"
            className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold ${verdictClass(
              status?.verdict,
            )}`}
          >
            {verdictLabel(status?.verdict)}
          </span>
          <span
            data-testid="trip-live-status"
            className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold ${tripStatusClass(
              effectiveStatus,
            )}`}
          >
            {TRIP_STATUS_LABELS[effectiveStatus] ?? effectiveStatus}
          </span>
        </div>
      </div>

      {error !== null && (
        <p role="alert" className="m-0 mt-2 text-[12.5px] text-[var(--danger-fg)]">
          {error}
        </p>
      )}

      {status !== null && !live ? (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-[12.5px] text-[var(--ink-muted)]">
          <span data-testid="trip-live-closed">El viaje no está en curso: el ETA vivo no se calcula.</span>
          {coverage !== null && (
            // La cobertura sí existe después del cierre: es la del juicio
            // guardado, no una métrica viva.
            <span data-testid="trip-live-closed-coverage" className="tabular-nums text-[var(--ink)]">
              Cobertura {coverage} %
            </span>
          )}
        </div>
      ) : status === null ? (
        <p data-testid="trip-live-loading" className="m-0 mt-2 text-[12.5px] text-[var(--ink-muted)]">
          Calculando el ETA vivo…
        </p>
      ) : (
        <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1.5 text-[12.5px]">
          <div>
            <dt className="text-[11px] font-bold uppercase tracking-[0.04em] text-[var(--ink-muted)]">
              Próxima parada
            </dt>
            <dd data-testid="trip-live-stop" className="m-0 tabular-nums text-[var(--ink)]">
              {nextStop
                ? `Parada ${nextStop.sequence}${nextStop.label ? ` · ${nextStop.label}` : ''}`
                : status.nextStopId === null
                  ? 'Sin parada pendiente'
                  : `Parada ${status.nextStopId.slice(0, 8)}`}
            </dd>
          </div>
          <div>
            <dt className="text-[11px] font-bold uppercase tracking-[0.04em] text-[var(--ink-muted)]">
              ETA vivo
            </dt>
            <dd data-testid="trip-live-eta" className="m-0 tabular-nums text-[var(--ink)]">
              {status.etaAt === null ? 'Sin cálculo' : formatClock(status.etaAt, APP_TIMEZONE)}
              {nextStop?.etaAt ? (
                <span className="ml-1 text-[var(--ink-muted)]">
                  · plan {formatClock(nextStop.etaAt, APP_TIMEZONE)}
                </span>
              ) : null}
            </dd>
          </div>
          <div>
            <dt className="text-[11px] font-bold uppercase tracking-[0.04em] text-[var(--ink-muted)]">
              Demora
            </dt>
            <dd data-testid="trip-live-delay" className="m-0 tabular-nums text-[var(--ink)]">
              {status.delayMinutes === null ? (
                '—'
              ) : (
                <>
                  <span>{status.delayMinutes} min</span>
                  <span className="ml-1 text-[var(--ink-muted)]">
                    · umbral {DELIVERY_ALERT_MINUTES} min
                  </span>
                  {delayExcess > 0 && (
                    // Solo el exceso se destaca: el atraso dentro del umbral no
                    // es una alerta (`E05-REQ-46`).
                    <span
                      data-testid="trip-live-delay-excess"
                      className="ml-1 font-semibold text-[var(--warn-fg)]"
                    >
                      · {delayExcess} min sobre el umbral
                    </span>
                  )}
                </>
              )}
            </dd>
          </div>
          <div>
            <dt className="text-[11px] font-bold uppercase tracking-[0.04em] text-[var(--ink-muted)]">
              Distancia restante
            </dt>
            <dd data-testid="trip-live-distance" className="m-0 tabular-nums text-[var(--ink)]">
              {status.distanceRemainingM === null ? '—' : kilometers(status.distanceRemainingM)}
            </dd>
          </div>
          <div>
            <dt className="text-[11px] font-bold uppercase tracking-[0.04em] text-[var(--ink-muted)]">
              Cobertura
            </dt>
            <dd className="m-0">
              {coverage === null ? (
                // Una métrica sin evidencia se marca incompleta, nunca completa.
                <span
                  data-testid="trip-live-coverage"
                  className="inline-flex items-center rounded-full bg-[var(--warn-bg)] px-2 py-0.5 text-[11px] font-bold text-[var(--warn-fg)]"
                >
                  incompleta
                </span>
              ) : (
                <span data-testid="trip-live-coverage" className="tabular-nums text-[var(--ink)]">
                  {coverage} %
                </span>
              )}
            </dd>
          </div>
          <div>
            <dt className="text-[11px] font-bold uppercase tracking-[0.04em] text-[var(--ink-muted)]">
              Calculado
            </dt>
            <dd data-testid="trip-live-computed" className="m-0 tabular-nums text-[var(--ink)]">
              {status.computedAt === null ? '—' : formatClock(status.computedAt, APP_TIMEZONE)}
            </dd>
          </div>
        </dl>
      )}
    </section>
  );
}
