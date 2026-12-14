import React from 'react';
import {
  formatTripFolio,
  type TripDetail,
  type TripLiveStatus,
  type UnitJourney,
} from '@geokontrol/core';
import { formatClock, APP_TIMEZONE } from '../../lib/datetime.js';
import {
  JOURNEY_KIND_LABELS,
  journeyEntryDetail,
} from './jornada-detalle.js';
import {
  CLOSE_SOURCE_LABELS,
  TRIP_STATUS_LABELS,
  kilometers,
  verdictClass,
  verdictLabel,
} from './jornada-etiquetas.js';
import { TripLiveCard } from './ViajeVivoCard.js';

/** Una jornada sin hechos no es un error: es un día sin actividad. */
function JourneyTimeline({ journey }: { journey: UnitJourney }) {
  return (
    <ol
      data-testid="journey-timeline"
      className="m-0 flex list-none flex-col gap-1.5 p-0 text-[12.5px]"
    >
      {journey.entries.map((entry, index) => {
        const detail = journeyEntryDetail(entry);
        return (
          <li
            key={`${entry.kind}-${entry.originTime}-${index}`}
            data-testid={`journey-entry-${index}`}
            className="flex flex-wrap items-baseline gap-2 border-b border-[var(--border)] pb-1.5 last:border-b-0"
          >
            <span className="tabular-nums font-mono text-[12px] text-[var(--ink-muted)]">
              {formatClock(entry.originTime, APP_TIMEZONE)}
            </span>
            <span className="text-[11px] font-bold uppercase tracking-[0.04em] text-[var(--ink-muted)]">
              {JOURNEY_KIND_LABELS[entry.kind]}
            </span>
            {detail !== null && <span className="text-[var(--ink)]">{detail}</span>}
          </li>
        );
      })}
    </ol>
  );
}

/**
 * Viajes del día con su veredicto (`E05-REQ-56`, `E05-REQ-60`).
 *
 * La jornada trae el juicio guardado de cada viaje; la pantalla lo pinta junto
 * al estado y al disparador del cierre. Un viaje sin fila en `trip_verdicts` se
 * muestra **sin juzgar**, que es distinto de un `incompleto`.
 */
function JourneyTripList({ journey }: { journey: UnitJourney }) {
  if (journey.trips.length === 0) return null;
  return (
    <ul
      data-testid="journey-trips"
      className="m-0 flex list-none flex-col gap-1 p-0 text-[12px]"
    >
      {journey.trips.map((trip) => (
        <li
          key={trip.tripId}
          data-testid={`journey-trip-${trip.tripNumber}`}
          className="flex flex-wrap items-center gap-2 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2 py-1"
        >
          <span className="font-mono text-[12px] font-bold text-[var(--ink)]">
            {formatTripFolio(trip.tripNumber)}
          </span>
          <span className="rounded-full bg-[var(--muted)] px-2 py-0.5 text-[10.5px] font-semibold text-[var(--ink)]">
            {TRIP_STATUS_LABELS[trip.status] ?? trip.status}
          </span>
          <span
            data-testid={`journey-trip-verdict-${trip.tripNumber}`}
            className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${verdictClass(
              trip.verdict,
            )}`}
          >
            {verdictLabel(trip.verdict)}
            {trip.coverageRatio !== null
              ? ` · ${Math.round(trip.coverageRatio * 100)} %`
              : null}
          </span>
          {trip.closeSource !== null && (
            <span
              data-testid={`journey-trip-close-source-${trip.tripNumber}`}
              className="text-[10.5px] text-[var(--ink-muted)]"
            >
              {CLOSE_SOURCE_LABELS[trip.closeSource] ?? trip.closeSource}
            </span>
          )}
          <span className="tnum ml-auto text-[10.5px] text-[var(--ink-muted)]">
            {trip.startedAt === null
              ? 'sin salida'
              : `salida ${formatClock(trip.startedAt, APP_TIMEZONE)}`}
            {trip.closedAt === null
              ? ''
              : ` · cierre ${formatClock(trip.closedAt, APP_TIMEZONE)}`}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function JornadaPanel({
  selectedUnit,
  journey,
  journeyLoading,
  journeyError,
  journeyDate,
  todayDate,
  onDateChange,
  liveTrip,
  liveStatus,
  liveDetail,
  liveError,
}: {
  selectedUnit: { unitId: string; code: string };
  journey: UnitJourney | null;
  journeyLoading: boolean;
  journeyError: string | null;
  journeyDate: string;
  todayDate: string;
  onDateChange: (value: string) => void;
  liveTrip: UnitJourney['trips'][number] | null;
  liveStatus: TripLiveStatus | null;
  liveDetail: TripDetail | null;
  liveError: string | null;
}) {
  return (
    <section
      data-testid="monitoreo-journey"
      aria-label={`Jornada de ${selectedUnit.code}`}
      className="rounded-[12px] border border-[var(--border)] border-l-4 border-l-[var(--primary)] bg-[var(--surface)] p-4"
    >
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="m-0 text-[16px] font-bold tracking-[-0.01em]">
            Jornada de {selectedUnit.code}
          </h2>
          <p className="mt-1 text-[12.5px] text-[var(--ink-muted)]">
            {journey === null
              ? 'Sin lectura todavía.'
              : `${journey.trips.length} viajes · ${journey.summary.pointCount} puntos · ${kilometers(
                  journey.summary.distanceMeters,
                )} en línea recta`}
          </p>
          {journey?.unit.isActive === false && (
            <p
              data-testid="journey-inactive-unit"
              className="mt-1 text-[12px] font-semibold text-[var(--warn-fg)]"
            >
              Unidad dada de baja: la jornada se conserva como historia.
            </p>
          )}
        </div>
        <label className="flex items-center gap-2 text-[12px] font-semibold text-[var(--ink-muted)]">
          Fecha
          <input
            type="date"
            data-testid="journey-date"
            value={journeyDate}
            max={todayDate}
            onChange={(event) => onDateChange(event.target.value)}
            className="gk-focus h-8 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2 text-[12.5px] text-[var(--ink)]"
          />
        </label>
      </div>

      {journeyLoading && (
        <p
          data-testid="journey-loading"
          className="m-0 mt-3 text-[12.5px] text-[var(--ink-muted)]"
        >
          Cargando la jornada…
        </p>
      )}

      {journeyError !== null && (
        <p
          role="alert"
          data-testid="journey-error"
          className="m-0 mt-3 rounded-[8px] bg-[var(--danger-bg)] px-3 py-2 text-[12.5px] text-[var(--danger-fg)]"
        >
          {journeyError}
        </p>
      )}

      {!journeyLoading && journeyError === null && journey !== null && (
        <div className="mt-3 flex flex-col gap-3">
          {liveTrip === null ? (
            <p
              data-testid="trip-live-none"
              className="m-0 text-[12.5px] text-[var(--ink-muted)]"
            >
              Sin viaje en curso en la jornada.
            </p>
          ) : (
            <TripLiveCard
              trip={liveTrip}
              status={liveStatus}
              detail={liveDetail}
              error={liveError}
            />
          )}

          <JourneyTripList journey={journey} />

          {journey.entries.length === 0 ? (
            <p
              data-testid="journey-empty"
              className="m-0 text-[12.5px] text-[var(--ink-muted)]"
            >
              Sin actividad registrada ese día.
            </p>
          ) : (
            <JourneyTimeline journey={journey} />
          )}
        </div>
      )}
    </section>
  );
}
