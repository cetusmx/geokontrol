import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  DELIVERY_ALERT_MINUTES,
  DEVICE_REPORTING_WINDOW_MINUTES,
  ROLE_LABELS,
  formatTripFolio,
  getTodayInTimezone,
  type AlertType,
  type DeviceStatus,
  type JourneyEntry,
  type JourneyEntryKind,
  type TelemetryAlert,
  type TripDetail,
  type TripLiveStatus,
  type UnitJourney,
  type UnitLive,
} from '@geokontrol/core';
import { useAuth } from '../auth/AuthContext.js';
import { ThemeToggle } from '../components/ThemeToggle.js';
import { api, formatApiError } from '../lib/api.js';
import {
  reconcileAlerts,
  reconcileUnits,
  useTelemetryStream,
} from '../lib/telemetry-stream.js';
import { formatClock, APP_TIMEZONE } from '../lib/datetime.js';
import { resolveCssColor } from '../lib/colors.js';
import { getDefaultMapCenter } from '../lib/map.js';
import { PlanMap } from './dispatch/PlanMap.js';

/**
 * Cadencia de la reconciliación de flota (`E05-REQ-19`). El flujo SSE sigue
 * siendo la vía principal; esta lectura lenta cubre lo que el flujo no expresa:
 * altas, bajas, el paso a `mudo` y la edad del dato. `E05-REQ-25` prohíbe el
 * sondeo de 30 s del despacho, no una reconciliación de un minuto del mapa.
 */
export const FLEET_RECONCILE_MS = 60_000;

/**
 * Cadencia de la tarjeta del viaje en vivo (`E05-REQ-45`). El backend acota el
 * recálculo del ETA a sesenta segundos; releer más seguido solo repetiría la
 * misma foto.
 */
export const LIVE_REFRESH_MS = 60_000;

/**
 * Tope del retardo duplicado tras una lectura fallida del vivo. Un backend caído
 * no puede convertir la tarjeta en un sondeo agresivo; al volver, la primera
 * respuesta buena restaura la cadencia base y limpia el error (`E05-REQ-45`).
 */
export const LIVE_MAX_REFRESH_MS = 5 * 60_000;

/** Etiqueta operativa del estado de reporte (`E05-REQ-19`). */
const REPORTING_LABELS: Record<DeviceStatus, string> = {
  reportando: 'reportando',
  mudo: 'mudo',
  sin_telemetria: 'sin telemetría',
};

/**
 * Píldora de estado (`status-pill` de `DESIGN.md`): el tono no es la única
 * señal, la etiqueta en texto viaja siempre.
 */
function reportingClass(status: DeviceStatus): string {
  if (status === 'reportando') {
    return 'bg-[var(--ok-bg)] text-[var(--ok-fg)]';
  }
  if (status === 'mudo') {
    return 'bg-[var(--warn-bg)] text-[var(--warn-fg)]';
  }
  return 'bg-[var(--muted)] text-[var(--ink)]';
}

function ageLabel(ageSeconds: number): string {
  if (ageSeconds < 60) return `hace ${ageSeconds} s`;
  const minutes = Math.floor(ageSeconds / 60);
  if (minutes < 60) return `hace ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  return `hace ${hours} h`;
}

/**
 * Texto operativo de cada tipo de alerta (`EXPERIENCE.md`: español directo,
 * sin exclamaciones). No se inventan tipos nuevos: son los siete del contrato.
 */
const ALERT_LABELS: Record<AlertType, string> = {
  arranque_sin_telemetria: 'Arranque sin telemetría',
  demora: 'Demora',
  salida_de_corredor: 'Salida de corredor',
  corralon_fuera_de_hora: 'Corralón fuera de hora',
  envios_abiertos: 'Envíos abiertos',
  cierre_sugerido: 'Cierre sugerido',
  viaje_sin_cerrar: 'Viaje sin cerrar',
};

/** Semánticos de `DESIGN.md`: desvío en `danger`, demora y avisos en `warn`. */
function alertTone(type: AlertType): string {
  if (type === 'salida_de_corredor') {
    return 'bg-[var(--danger-bg)] text-[var(--danger-fg)]';
  }
  if (
    type === 'demora' ||
    type === 'arranque_sin_telemetria' ||
    type === 'corralon_fuera_de_hora'
  ) {
    return 'bg-[var(--warn-bg)] text-[var(--warn-fg)]';
  }
  return 'bg-[var(--muted)] text-[var(--ink)]';
}

function detailNumber(detail: Record<string, unknown>, key: string): number | null {
  const value = detail[key];
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) {
    return Number(value);
  }
  return null;
}

function detailText(detail: Record<string, unknown>, key: string): string | null {
  const value = detail[key];
  if (typeof value === 'string' && value.trim() !== '') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'boolean') return value ? 'sí' : 'no';
  return null;
}

/** La hora esperada llega de una columna `TIME` como `HH:MM:SS`; se pinta `HH:MM`. */
function expectedArrivalClock(value: string): string {
  // La columna es `TIME` y llega como `HH:MM:SS`; la fila dice la hora del aviso.
  const match = /^(\d{2}:\d{2})/.exec(value);
  return match ? match[1]! : value;
}

/**
 * Detalle que sustenta la decisión del supervisor (`E05-REQ-36`). Sale de
 * `alerts.detail`, que el backend escribe con la hora del hecho: la pantalla no
 * recalcula distancias ni demoras (`INV-13`). Un tipo sin una forma propia no
 * inventa texto.
 */
export function alertDetail(alert: TelemetryAlert): string | null {
  const detail = alert.detail ?? {};
  if (alert.type === 'salida_de_corredor') {
    const distance = detailNumber(detail, 'distanceM');
    const width = detailNumber(detail, 'corridorWidthM');
    if (distance === null || width === null) return null;
    // La versión de la ruta es vocabulario interno: el supervisor decide con la
    // distancia y el ancho, no con el número de versión.
    return `a ${Math.round(distance)} m del corredor de ${Math.round(width)} m`;
  }

  if (alert.type === 'demora') {
    const etaAt = detailText(detail, 'etaAt');
    const minutes = detailNumber(detail, 'delayMinutes');
    const parts: string[] = [];
    if (etaAt !== null) parts.push(`ETA ${formatClock(etaAt, APP_TIMEZONE)}`);
    if (minutes !== null) parts.push(`${Math.round(minutes)} min de retraso`);
    return parts.length > 0 ? parts.join(' · ') : null;
  }

  if (alert.type === 'corralon_fuera_de_hora') {
    const expected = detailText(detail, 'expectedArrival');
    const tolerance = detailNumber(detail, 'toleranceMinutes');
    // El plazo lo calcula el backend con la zona de la instalación y llega en
    // `detail`: la pantalla no lo re-deriva (`INV-13`).
    const deadline = detailText(detail, 'deadlineAt');
    if (expected === null) return null;
    const parts = [`sin entrada al corralón desde las ${expectedArrivalClock(expected)}`];
    if (tolerance !== null) parts.push(`${Math.round(tolerance)} min de tolerancia`);
    if (deadline !== null) parts.push(`plazo ${formatClock(deadline, APP_TIMEZONE)}`);
    return parts.join(' · ');
  }

  if (alert.type === 'arranque_sin_telemetria') {
    const startedAt = detailText(detail, 'startedAt');
    const windowMinutes = detailNumber(detail, 'windowMinutes');
    if (startedAt === null) return null;
    const window = windowMinutes === null ? '' : ` en los ${Math.round(windowMinutes)} min previos`;
    return `arrancó ${formatClock(startedAt, APP_TIMEZONE)} sin punto válido${window}`;
  }

  return null;
}

function UnitRow({
  unit,
  selected,
  onSelect,
}: {
  unit: UnitLive;
  selected: boolean;
  onSelect: () => void;
}) {
  const position = unit.position;
  return (
    <tr
      data-testid={`unit-row-${unit.code}`}
      aria-selected={selected}
      tabIndex={0}
      onClick={onSelect}
      onKeyDown={(event) => {
        // La fila se abre con clic o con Enter/Espacio (`EXPERIENCE.md`).
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onSelect();
        }
      }}
      className={`gk-focus cursor-pointer border-b border-[var(--border)] last:border-b-0 ${
        selected ? 'bg-[var(--muted)] outline outline-1 outline-[var(--primary)]' : ''
      }`}
    >
      <td className="px-3 py-2 font-mono text-[13px] font-semibold text-[var(--ink)]">
        {unit.code}
      </td>
      <td className="px-3 py-2 text-[12.5px] text-[var(--ink-muted)]">{unit.plate ?? '—'}</td>
      <td className="px-3 py-2 font-mono text-[12px] text-[var(--ink)]">
        {position?.source ?? '—'}
      </td>
      <td className="px-3 py-2 tabular-nums text-[12.5px] text-[var(--ink)]">
        {position ? (
          <span>
            {position.lat.toFixed(5)}, {position.lng.toFixed(5)}
            <span className="ml-2 text-[var(--ink-muted)]">
              {formatClock(position.originTime, APP_TIMEZONE)} · {ageLabel(position.ageSeconds)}
            </span>
          </span>
        ) : (
          <span className="text-[var(--ink-muted)]">Sin posición</span>
        )}
      </td>
      <td className="px-3 py-2">
        <span
          className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold ${reportingClass(
            unit.reporting.status,
          )}`}
        >
          {REPORTING_LABELS[unit.reporting.status]}
        </span>
      </td>
    </tr>
  );
}

/** Etiquetas de la línea de tiempo de la jornada (`JourneyEntry.kind`). */
const JOURNEY_KIND_LABELS: Record<JourneyEntryKind, string> = {
  punto: 'Punto',
  geocerca: 'Geocerca',
  alerta: 'Alerta',
  viaje: 'Viaje',
  entrega: 'Entrega',
  bitacora: 'Bitácora',
};

/** Rótulo de la bitácora de despacho; un tipo nuevo se pinta crudo, no se omite. */
const DISPATCH_EVENT_LABELS: Record<string, string> = {
  trip_created: 'viaje creado',
  stops_updated: 'paradas corregidas',
  reordered: 'reordenado',
  shipment_added: 'envío agregado',
  shipment_removed: 'envío retirado',
  special_stop_added: 'parada especial',
  crew_corrected: 'tripulación corregida',
  trip_started: 'salida',
  trip_closed: 'cierre',
  trip_cancelled: 'anulación',
  cancellation_concluded: 'cancelación concluida',
  shipment_merged: 'envíos unidos',
};

function payloadText(payload: Record<string, unknown>, key: string): string | null {
  const value = payload[key];
  if (typeof value === 'string' && value.trim() !== '') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return null;
}

/**
 * Segunda línea de una entrada de la jornada. Se compone con lo que el backend
 * ya decidió: la fuente y la preferencia del punto (`INV-1`, `AD-31`), el tipo
 * de cruce, el estado de la alerta o el evento de bitácora. `entrega` no tiene
 * forma propia porque E05 no produce entregas.
 *
 * Presencia es `preferred && valid`: un punto sin fix no define dónde está la
 * unidad aunque ninguna otra fuente lo cubra, y la línea lo declara como
 * corroboración (`INV-1`, `INV-9`).
 */
export function journeyEntryDetail(entry: JourneyEntry): string | null {
  const payload = entry.payload;
  if (entry.kind === 'punto') {
    const source = payloadText(payload, 'source') ?? '—';
    // El punto del teléfono cubierto no se oculta: declara que solo corrobora.
    const role =
      payload.preferred === true && payload.valid !== false ? 'presencia' : 'corroboración';
    const parts = [source, role];
    if (payload.valid === false) parts.push('sin fix');
    return parts.join(' · ');
  }

  if (entry.kind === 'geocerca') {
    const kind = payloadText(payload, 'geofenceKind');
    const event = payloadText(payload, 'event');
    return kind === null || event === null ? null : `${kind} · ${event}`;
  }

  if (entry.kind === 'alerta') {
    const type = payloadText(payload, 'type');
    const status = payloadText(payload, 'status');
    if (type === null) return null;
    const label = type in ALERT_LABELS ? ALERT_LABELS[type as AlertType] : type;
    return status === null ? label : `${label} · ${status}`;
  }

  if (entry.kind === 'viaje') {
    const tripNumber = payload.tripNumber;
    if (typeof tripNumber !== 'number') return null;
    const event = payload.event === 'arranque' ? 'arranque' : 'cierre';
    return `${formatTripFolio(tripNumber)} · ${event}`;
  }

  if (entry.kind === 'bitacora') {
    const eventType = payloadText(payload, 'eventType');
    if (eventType === null) return null;
    return DISPATCH_EVENT_LABELS[eventType] ?? eventType;
  }

  return null;
}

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

/** Metros del backend a kilómetros de pantalla: no es un cálculo de distancia. */
function kilometers(meters: number): string {
  return `${(meters / 1000).toFixed(1)} km`;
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

/** Etiqueta y tono del estado del viaje; el estado sale de `/live` (AD-34). */
const TRIP_STATUS_LABELS: Record<string, string> = {
  asignado: 'asignado',
  en_curso: 'en curso',
  cerrado: 'cerrado',
  cancelado: 'cancelado',
};

function tripStatusClass(status: string): string {
  return status === 'en_curso'
    ? 'bg-[var(--ok-bg)] text-[var(--ok-fg)]'
    : 'bg-[var(--muted)] text-[var(--ink)]';
}

/**
 * Veredicto de continuidad (`AD-38`, `AD-6`). Un viaje sin fila no está juzgado
 * y lo dice: no existe el estado `pendiente` (`E05-REQ-60`).
 */
const VERDICT_LABELS: Record<string, string> = {
  completo: 'completo',
  incompleto: 'incompleto',
  excluido: 'excluido',
};

function verdictLabel(verdict: string | null | undefined): string {
  if (verdict === null || verdict === undefined) return 'sin juzgar';
  return VERDICT_LABELS[verdict] ?? verdict;
}

function verdictClass(verdict: string | null | undefined): string {
  if (verdict === 'completo') return 'bg-[var(--ok-bg)] text-[var(--ok-fg)]';
  if (verdict === 'incompleto') return 'bg-[var(--warn-bg)] text-[var(--warn-fg)]';
  return 'bg-[var(--muted)] text-[var(--ink-muted)]';
}

/** Cómo se cerró el viaje: el disparador es parte del juicio (`AD-37`). */
const CLOSE_SOURCE_LABELS: Record<string, string> = {
  manual: 'cierre manual',
  automatico: 'cierre automático',
};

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
function TripLiveCard({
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


/**
 * Mapa en vivo (`E05-REQ-18`..`E05-REQ-25`).
 *
 * La pantalla no sondea: consume el flujo SSE del backend, conserva la última
 * proyección visible mientras reconecta y declara la fuente de cada posición
 * (`INV-1`). El mapa reutiliza `PlanMap` y la clave de Google Maps de E01; la
 * tabla y el mapa guardan la proporción 40 % / 60 % de `DESIGN.md`.
 *
 * Sobre el flujo va una reconciliación lenta con `GET /telemetry/units`: es la
 * única forma de ver un alta, una baja o el paso a `mudo`, que el contrato del
 * flujo no tiene (`E05-REQ-19`).
 */
export function MonitoreoPage() {
  const { user, distributionCenter, logout } = useAuth();
  const navigate = useNavigate();
  const stream = useTelemetryStream();

  /** Foto de la flota; `null` hasta la primera lectura correcta. */
  const [serverUnits, setServerUnits] = useState<UnitLive[] | null>(null);
  /** Petición explícita de encuadre: el mapa no se mueve solo (`E05-REQ-18`). */
  const [fitToken, setFitToken] = useState(0);
  const fleetSeqRef = useRef(0);

  const googleMapsApiKey =
    (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) || '';
  const [mapsFailed, setMapsFailed] = useState(false);
  const [themeVersion, setThemeVersion] = useState(0);

  useEffect(() => {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') {
      return undefined;
    }
    const observer = new MutationObserver(() => setThemeVersion((value) => value + 1));
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class'],
    });
    return () => observer.disconnect();
  }, []);

  const useGoogleMaps = Boolean(googleMapsApiKey && !mapsFailed);
  const mapCenter = distributionCenter ?? getDefaultMapCenter();

  const syncFleet = useCallback(async (signal?: AbortSignal) => {
    // Una lectura lenta no puede pisar a la siguiente: gana la última pedida.
    const seq = fleetSeqRef.current + 1;
    fleetSeqRef.current = seq;
    try {
      const fleet = await api.listTelemetryUnits({ signal });
      if (signal?.aborted || fleetSeqRef.current !== seq) return;
      setServerUnits(fleet.units);
    } catch {
      // El flujo sigue siendo la vía principal: una reconciliación fallida no
      // vacía la tabla ni interrumpe el mapa.
    }
  }, []);

  // Al montar, cada minuto y al recuperar el foco: el estado de reporte y las
  // altas o bajas dejan de congelarse (E05-REQ-19).
  useEffect(() => {
    const controller = new AbortController();
    void syncFleet(controller.signal);
    const timer = setInterval(() => {
      void syncFleet(controller.signal);
    }, FLEET_RECONCILE_MS);
    const onFocus = () => {
      void syncFleet(controller.signal);
    };
    window.addEventListener('focus', onFocus);
    return () => {
      controller.abort();
      clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [syncFleet]);

  const units = useMemo(
    () => reconcileUnits(stream.units, serverUnits),
    [stream.units, serverUnits],
  );

  /**
   * La flota no existe al montar: el primer encuadre ocurre una sola vez,
   * cuando llega la primera flota con posición. Después, solo `Centrar flota`
   * mueve el mapa; un delta de posición no lo reencuadra (`E05-REQ-18`).
   */
  const framedFleetRef = useRef(false);
  const fleetWithPosition = units.some((unit) => unit.position !== null);
  useEffect(() => {
    if (framedFleetRef.current || !fleetWithPosition) return;
    framedFleetRef.current = true;
    setFitToken((value) => value + 1);
  }, [fleetWithPosition]);

  const liveUnitColor = useMemo(
    () => resolveCssColor('--accent', '#0B6E6D'),
    // El color se re-resuelve al cambiar de tema: Google Maps no acepta `var()`.
    [themeVersion],
  );

  /**
   * Jornada de la unidad (`E05-REQ-40`..`43`). Seleccionar una fila abre su
   * día, con hoy como fecha inicial en la zona de la empresa. El backend la
   * devuelve compuesta y ordenada: la pantalla no une puntos, geocercas ni
   * alertas.
   */
  const [selectedUnit, setSelectedUnit] = useState<{ unitId: string; code: string } | null>(null);
  /**
   * El día consultado arranca en hoy, en la zona de la empresa. El mismo valor
   * acota el selector: una fecha futura no tiene jornada que leer. Se recalcula
   * al volver a la pestaña y al elegir fecha, para que una pantalla abierta toda
   * la noche pueda seleccionar el día que empieza.
   */
  const [todayDate, setTodayDate] = useState(() => getTodayInTimezone(APP_TIMEZONE));
  const refreshToday = useCallback(() => {
    const today = getTodayInTimezone(APP_TIMEZONE);
    setTodayDate((previous) => (previous === today ? previous : today));
  }, []);
  const [journeyDate, setJourneyDate] = useState(() => todayDate);
  const [journey, setJourney] = useState<UnitJourney | null>(null);
  const [journeyLoading, setJourneyLoading] = useState(false);
  const [journeyError, setJourneyError] = useState<string | null>(null);
  /**
   * Se incrementa cuando el flujo cambia el estado de un viaje de la unidad
   * seleccionada: el estado no viaja en la jornada y, sin releerla, el panel
   * seguiría diciendo «en curso» después del cierre.
   */
  const [journeyVersion, setJourneyVersion] = useState(0);
  /** Último estado que el flujo publicó para cada viaje ya visto. */
  const observedTripStatus = useRef(new Map<string, string>());

  const selectUnit = useCallback((unit: { unitId: string; code: string }) => {
    setSelectedUnit({ unitId: unit.unitId, code: unit.code });
    // El encuadre solo cambia al elegir unidad o fecha, nunca con un punto.
    setFitToken((value) => value + 1);
  }, []);

  // Tras la medianoche la fecha de hoy cambia: al volver a la pestaña se
  // recalcula, así el selector puede ofrecer el día en curso.
  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    const onVisibility = () => {
      if (!document.hidden) refreshToday();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [refreshToday]);

  useEffect(() => {
    if (!selectedUnit) {
      setJourney(null);
      setJourneyError(null);
      setJourneyLoading(false);
      return undefined;
    }
    const controller = new AbortController();
    // La jornada anterior es de otra fecha u otra unidad: se deja de mostrar
    // mientras llega la nueva, en vez de rotularla con el día equivocado.
    setJourney(null);
    setJourneyLoading(true);
    setJourneyError(null);
    api
      .getUnitJourney(selectedUnit.unitId, { date: journeyDate }, { signal: controller.signal })
      .then((result) => {
        if (controller.signal.aborted) return;
        setJourney(result);
        setJourneyLoading(false);
        // El encuadre se pide cuando la trayectoria ya existe: pedirlo al
        // seleccionar, sin datos, dejaba fuera del marco a una unidad que no
        // tiene ruta planeada y solo aporta trazo.
        if (result.points.length > 1) setFitToken((value) => value + 1);
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setJourney(null);
        setJourneyError(formatApiError(error, 'No se pudo abrir la jornada de la unidad.'));
        setJourneyLoading(false);
      });
    return () => controller.abort();
  }, [selectedUnit, journeyDate, journeyVersion]);

  // El flujo trae el estado de los viajes: cuando cambia el de un viaje de la
  // jornada (arranque, anulación) se relee, una sola vez por cambio. El cierre
  // no viaja por aquí —el flujo solo publica viajes activos—, así que la
  // transición real la da `/live` y se atiende en su efecto.
  useEffect(() => {
    if (!journey) return;
    let changed = false;
    for (const trip of journey.trips) {
      const live = stream.trips.find((candidate) => candidate.tripId === trip.tripId);
      if (!live) continue;
      const previous = observedTripStatus.current.get(trip.tripId);
      if (previous !== undefined && previous !== live.status) changed = true;
      observedTripStatus.current.set(trip.tripId, live.status);
    }
    if (changed) setJourneyVersion((value) => value + 1);
  }, [journey, stream.trips]);

  const liveTrip = journey?.trips.find((trip) => trip.status === 'en_curso') ?? null;

  /**
   * La parada viva la mueve el ingestor. La tarjeta se relee cuando esa parada
   * cambia o cada minuto; el `seq` de su propia respuesta no la dispara, porque
   * lo mueve cada cálculo y la relectura entraría en bucle.
   */
  const liveStopKey =
    liveTrip === null
      ? null
      : (stream.trips.find((candidate) => candidate.tripId === liveTrip.tripId)?.nextStopId ??
        null);

  /**
   * Relectura del viaje vivo (`E05-REQ-45`).
   *
   * Arranca al abrir la tarjeta y cuando cambia la parada viva; el `seq` de su
   * propia respuesta no la dispara, porque lo mueve cada cálculo y la relectura
   * entraría en bucle. El sondeo se detiene cuando `/live` deja de decir
   * `en_curso` —el backend ya lo cerró o lo canceló y su ETA no es una
   * proyección vigente—, se pausa con la pestaña oculta y duplica el retardo tras
   * un fallo, con tope. El error se limpia en cuanto una lectura buena vuelve: el
   * panel no sigue diciendo que falla cuando ya leyó.
   */
  const [liveStatus, setLiveStatus] = useState<TripLiveStatus | null>(null);
  const [liveError, setLiveError] = useState<string | null>(null);
  const [liveDetail, setLiveDetail] = useState<TripDetail | null>(null);
  /** Viajes cuyo fin ya obligó a releer la jornada: una relectura por viaje. */
  const endedTrips = useRef(new Set<string>());

  useEffect(() => {
    setLiveStatus(null);
    setLiveError(null);
    if (!liveTrip) return undefined;
    const tripId = liveTrip.tripId;
    const controller = new AbortController();
    let disposed = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    // El estado de `/live` manda: un viaje fuera de curso no se sigue sondeando.
    let polling = true;
    // Una sola cadena de sondeo: la vuelta a la vista no puede abrir otra.
    let inFlight = false;
    let delay = LIVE_REFRESH_MS;

    function schedule(): void {
      if (disposed || !polling) return;
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        void load();
      }, delay);
    }

    async function load(): Promise<void> {
      if (disposed || !polling || inFlight) return;
      // Con la pestaña oculta no se sondea; la vuelta a la vista lee en el acto.
      if (typeof document !== 'undefined' && document.hidden) return;
      inFlight = true;
      try {
        const result = await api.getTripLive(tripId, { signal: controller.signal });
        if (disposed) return;
        setLiveStatus(result);
        setLiveError(null);
        delay = LIVE_REFRESH_MS;
        if (result.status !== 'en_curso') {
          polling = false;
          // El flujo solo publica viajes activos, así que el cierre no llega por
          // ahí: la foto viva es la que avisa y la jornada se relee una vez para
          // dejar de mostrar «en curso».
          if (!endedTrips.current.has(tripId)) {
            endedTrips.current.add(tripId);
            setJourneyVersion((value) => value + 1);
          }
        }
      } catch (error) {
        if (disposed) return;
        setLiveError(formatApiError(error, 'No se pudo leer el viaje en vivo.'));
        delay = Math.min(delay * 2, LIVE_MAX_REFRESH_MS);
      } finally {
        inFlight = false;
      }
      schedule();
    }

    function onVisibilityChange(): void {
      if (typeof document === 'undefined' || document.hidden || disposed) return;
      if (!polling) return;
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      void load();
    }

    void load();
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibilityChange);
    }
    return () => {
      disposed = true;
      controller.abort();
      if (timer !== null) clearTimeout(timer);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibilityChange);
      }
    };
    // `liveTrip?.tripId` y la parada viva bastan: el resto de la foto no mueve
    // la relectura.
  }, [liveTrip?.tripId, liveStopKey]);

  // La parada viva es un uuid: su nombre y su ETA planeado salen del detalle de
  // E02, que se lee una vez por viaje y no en cada recálculo.
  useEffect(() => {
    setLiveDetail(null);
    if (!liveTrip) return undefined;
    const tripId = liveTrip.tripId;
    const controller = new AbortController();
    api
      .getTrip(tripId, { signal: controller.signal })
      .then((detail) => {
        if (!controller.signal.aborted) setLiveDetail(detail);
      })
      .catch(() => {
        // Sin detalle la tarjeta sigue mostrando ETA y demora.
      });
    return () => controller.abort();
  }, [liveTrip?.tripId]);

  const plannedColor = useMemo(
    () => resolveCssColor('--primary', '#0B4F8A'),
    [themeVersion],
  );

  /** Ruta planeada del día: una pierna por viaje con plan vigente. */
  const journeyLegs = useMemo(
    () =>
      (journey?.trips ?? []).flatMap((trip) =>
        trip.plannedRoute && trip.plannedRoute.geometry.length > 1
          ? [{ color: plannedColor, path: trip.plannedRoute.geometry }]
          : [],
      ),
    [journey, plannedColor],
  );

  /**
   * Trayectoria preferida: los puntos efectivos que compuso el backend, cortada
   * donde la distancia de la jornada también corta —un salto de más de quince
   * minutos no es recorrido—. Unir esos puntos dibujaría una línea recta que la
   * unidad no hizo (`INV-9`).
   */
  const journeyTracks = useMemo(() => {
    const points = journey?.points ?? [];
    const gapLimitMs = DEVICE_REPORTING_WINDOW_MINUTES * 60_000;
    const segments: Array<{ color: string; path: Array<{ lat: number; lng: number }> }> = [];
    let current: Array<{ lat: number; lng: number }> = [];
    for (let index = 0; index < points.length; index += 1) {
      const point = points[index]!;
      const previous = index > 0 ? points[index - 1]! : null;
      if (previous !== null && Date.parse(point.at) - Date.parse(previous.at) > gapLimitMs) {
        if (current.length > 1) segments.push({ color: liveUnitColor, path: current });
        current = [];
      }
      current.push({ lat: point.lat, lng: point.lng });
    }
    if (current.length > 1) segments.push({ color: liveUnitColor, path: current });
    return segments;
  }, [journey, liveUnitColor]);

  const liveUnits = useMemo(
    () =>
      units.flatMap((unit) =>
        unit.position
          ? [
              {
                unitId: unit.unitId,
                code: unit.code,
                lat: unit.position.lat,
                lng: unit.position.lng,
                color: liveUnitColor,
                label: `Unidad ${unit.code} · ${unit.position.source}`,
              },
            ]
          : [],
      ),
    [units, liveUnitColor],
  );

  const reportingCount = units.filter((unit) => unit.reporting.status === 'reportando').length;

  /**
   * Lista de alertas activas (`E05-REQ-35`, `E05-REQ-36`). El flujo trae las
   * activas en el `snapshot` y cada delta trae una apertura o una resolución; la
   * decisión tomada en esta pantalla se guarda como override para que la alerta
   * desaparezca en el acto. La lista se reconcilia con `GET /telemetry/alerts`
   * al montar y al reconectar, y el conteo sale de la lista reconciliada.
   */
  const [resolvedAlerts, setResolvedAlerts] = useState<Record<string, TelemetryAlert>>({});
  const [alertNotes, setAlertNotes] = useState<Record<string, string>>({});
  const [resolvingAlertId, setResolvingAlertId] = useState<string | null>(null);
  const [alertError, setAlertError] = useState<string | null>(null);
  /** Foto de `GET /telemetry/alerts`; `null` hasta la primera lectura correcta. */
  const [serverAlerts, setServerAlerts] = useState<TelemetryAlert[] | null>(null);
  /**
   * Conteo que publica el backend (`counts.activa`), no el tamaño de la página.
   * Se descuenta con la resolución que esta pantalla toma y cualquier lectura
   * nueva lo reemplaza.
   */
  const [alertCount, setAlertCount] = useState<number | null>(null);
  const alertsSeqRef = useRef(0);

  const syncAlerts = useCallback(async (signal?: AbortSignal) => {
    // Igual que la flota: una lectura lenta no pisa a la siguiente.
    const seq = alertsSeqRef.current + 1;
    alertsSeqRef.current = seq;
    try {
      const list = await api.listTelemetryAlerts({ status: 'activa', limit: 500 }, { signal });
      if (signal?.aborted || alertsSeqRef.current !== seq) return;
      setServerAlerts(list.items);
      setAlertCount(list.counts.activa);
    } catch {
      // Una relectura fallida conserva la foto y el conteo anteriores: la lista
      // no se vacía y el badge no publica `0` sin foto por un error de red
      // (`E05-REQ-35`).
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void syncAlerts(controller.signal);
    return () => controller.abort();
  }, [syncAlerts]);

  /**
   * Al reconectar, los deltas que el flujo perdió se recuperan con la lectura
   * del backend: un delta perdido no deja una alerta abierta fuera de la lista
   * ni un conteo que no coincide (`E05-REQ-35`). Se relee cuando el flujo se
   * cae y cuando vuelve, que es justo la ventana en la que se pierde un evento.
   */
  const previousStreamStatus = useRef(stream.status);
  useEffect(() => {
    const previous = previousStreamStatus.current;
    previousStreamStatus.current = stream.status;
    const dropped =
      stream.status === 'reconectando' || stream.status === 'no_disponible';
    const recovered =
      stream.status === 'en_vivo' &&
      (previous === 'reconectando' || previous === 'no_disponible');
    if (dropped || recovered) {
      void syncAlerts();
    }
  }, [stream.status, syncAlerts]);

  /**
   * Un delta de **resolución** —otro supervisor atendió la alerta— obliga a
   * releer el conteo del backend: la foto que tiene esta pantalla es vieja y el
   * badge bajaría solo al reconectar. `seq` es creciente, así que la misma
   * resolución no dispara dos lecturas.
   */
  const lastResolutionSeq = useRef(0);
  useEffect(() => {
    const resolutions = stream.alerts.filter(
      (alert) => alert.status !== 'activa' && alert.seq > lastResolutionSeq.current,
    );
    if (resolutions.length === 0) return;
    lastResolutionSeq.current = Math.max(...resolutions.map((alert) => alert.seq));
    void syncAlerts();
  }, [stream.alerts, syncAlerts]);

  /**
   * El override de una resolución vale mientras alguna de las dos lecturas
   * siga mostrando la alerta activa: si no está en el flujo, la foto del
   * backend todavía puede traerla, y el override es lo que la esconde. Se
   * purga cuando el flujo la trae resuelta o la foto deja de devolverla
   * (`E05-REQ-36`).
   */
  useEffect(() => {
    if (Object.keys(resolvedAlerts).length === 0) return;
    const photoIds = serverAlerts === null ? null : new Set(serverAlerts.map((alert) => alert.id));
    const live = new Map(stream.alerts.map((alert) => [alert.id, alert]));
    setResolvedAlerts((previous) => {
      let changed = false;
      const next: Record<string, TelemetryAlert> = {};
      for (const [id, alert] of Object.entries(previous)) {
        const liveAlert = live.get(id);
        const activeInStream = liveAlert !== undefined && liveAlert.status === 'activa';
        const activeInPhoto = photoIds !== null && photoIds.has(id);
        if (activeInStream || activeInPhoto) {
          next[id] = alert;
        } else {
          changed = true;
        }
      }
      return changed ? next : previous;
    });
  }, [stream.alerts, resolvedAlerts, serverAlerts]);

  const alerts = useMemo(() => {
    const overlay = (alert: TelemetryAlert) => resolvedAlerts[alert.id] ?? alert;
    return reconcileAlerts(
      (serverAlerts ?? []).map(overlay),
      stream.alerts.map(overlay),
    );
  }, [stream.alerts, resolvedAlerts, serverAlerts]);

  const resolveAlert = useCallback(
    async (alert: TelemetryAlert, resolution: 'atendido' | 'falso_positivo') => {
      setResolvingAlertId(alert.id);
      setAlertError(null);
      try {
        const note = alertNotes[alert.id]?.trim() ?? '';
        const updated = await api.resolveTelemetryAlert(alert.id, {
          resolution,
          note: note.length > 0 ? note : null,
        });
        setResolvedAlerts((previous) => ({ ...previous, [alert.id]: updated }));
        // La foto local deja de devolver la alerta y el conteo del backend baja
        // con la decisión tomada aquí; la próxima lectura confirma ambos.
        setServerAlerts((previous) =>
          previous === null ? previous : previous.filter((row) => row.id !== alert.id),
        );
        setAlertCount((previous) =>
          previous === null ? previous : Math.max(0, previous - 1),
        );
        setAlertNotes((previous) => {
          const next = { ...previous };
          delete next[alert.id];
          return next;
        });
      } catch (error) {
        setAlertError(formatApiError(error, 'No se pudo resolver la alerta.'));
      } finally {
        setResolvingAlertId(null);
      }
    },
    [alertNotes],
  );

  const activeAlerts = alerts.length;
  /**
   * El badge es el conteo del backend (`counts.activa`, que cuenta todas las
   * activas y no una página de 500) sin quedar por debajo de lo que el tablero
   * ya muestra: un delta recién llegado todavía no está en la última lectura.
   * Solo una lectura correcta lo reemplaza: si una relectura falla, el número
   * anterior sigue publicado y nunca baja a `0` sin foto (`E05-REQ-35`).
   */
  const badgeAlertCount = Math.max(alertCount ?? 0, activeAlerts);

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  return (
    <div className="flex min-h-screen flex-col bg-[var(--surface)] text-[var(--ink)] lg:h-[100dvh] lg:min-h-0 lg:overflow-hidden">
      <header className="flex h-[52px] shrink-0 items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--card)] px-4">
        <div className="flex items-center gap-2.5">
          <div className="grid h-[26px] w-[26px] place-items-center rounded-[8px] bg-[var(--primary)] text-[13px] font-extrabold text-[var(--primary-fg)]">
            G
          </div>
          <span className="text-[15px] font-bold tracking-[-0.01em]">Geokontrol</span>
          <span className="rounded-full bg-[var(--muted)] px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-[0.04em] text-[var(--ink)]">
            {user ? `${ROLE_LABELS[user.role]} · Mapa en vivo` : 'Mapa en vivo'}
          </span>
        </div>

        <div className="flex items-center gap-3 text-[12.5px] text-[var(--ink-muted)]">
          <Link
            to="/despacho"
            className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 font-semibold text-[var(--ink)]"
          >
            Ir al despacho
          </Link>
          <ThemeToggle />
          <span>
            usuario: <strong className="font-mono text-[var(--ink)]">{user?.username}</strong>
          </span>
          <button
            type="button"
            onClick={handleLogout}
            className="gk-focus h-8 cursor-pointer rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 text-[12.5px] font-semibold text-[var(--ink)]"
          >
            Cerrar sesión
          </button>
        </div>
      </header>

      {stream.message && (
        <div
          role="status"
          data-testid="monitoreo-stream-status"
          className={`flex items-center gap-3 border-b border-[var(--border)] px-4 py-2 text-[12.5px] ${
            stream.status === 'no_disponible' || stream.status === 'finalizado'
              ? 'bg-[var(--danger-bg)] text-[var(--danger-fg)]'
              : 'bg-[var(--warn-bg)] text-[var(--warn-fg)]'
          }`}
        >
          <span>{stream.message}</span>
          {stream.status === 'no_disponible' && (
            <button
              type="button"
              onClick={stream.retry}
              className="gk-focus cursor-pointer rounded-[8px] border border-current bg-[var(--card)] px-2 py-0.5 text-[11.5px] font-semibold"
            >
              Reintentar flujo
            </button>
          )}
        </div>
      )}

      <main className="grid flex-1 grid-cols-1 lg:min-h-0 lg:grid-cols-[40fr_60fr] lg:overflow-hidden">
        <section className="flex min-w-0 flex-col gap-3 border-b border-[var(--border)] bg-[var(--surface)] p-4 lg:min-h-0 lg:overflow-y-auto lg:border-b-0 lg:border-r">
          <div className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h1 className="m-0 text-[16px] font-bold tracking-[-0.01em]">Flota en vivo</h1>
                <p className="mt-1 text-[12.5px] text-[var(--ink-muted)]">
                  <span data-testid="monitoreo-unit-count">{units.length}</span> unidades
                  activas · <span data-testid="monitoreo-reporting-count">{reportingCount}</span>{' '}
                  reportando · <span data-testid="monitoreo-alert-count">{activeAlerts}</span>{' '}
                  alertas activas
                </p>
              </div>
              <button
                type="button"
                data-testid="monitoreo-fit-fleet"
                onClick={() => setFitToken((value) => value + 1)}
                className="gk-focus shrink-0 cursor-pointer rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[12px] font-semibold text-[var(--ink)]"
              >
                Centrar flota
              </button>
            </div>
          </div>

          <div className="overflow-x-auto rounded-[12px] border border-[var(--border)] bg-[var(--card)]">
            <table
              data-testid="monitoreo-units-table"
              className="w-full border-collapse text-left"
            >
              <thead>
                <tr className="border-b border-[var(--border)] text-[11px] font-bold uppercase tracking-[0.04em] text-[var(--ink-muted)]">
                  <th className="px-3 py-2">Unidad</th>
                  <th className="px-3 py-2">Placa</th>
                  <th className="px-3 py-2">Fuente</th>
                  <th className="px-3 py-2">Posición</th>
                  <th className="px-3 py-2">Estado</th>
                </tr>
              </thead>
              <tbody>
                {units.length === 0 ? (
                  <tr>
                    <td
                      colSpan={5}
                      className="px-3 py-6 text-center text-[12.5px] text-[var(--ink-muted)]"
                    >
                      Sin unidades activas todavía.
                    </td>
                  </tr>
                ) : (
                  units.map((unit) => (
                    <UnitRow
                      key={unit.unitId}
                      unit={unit}
                      selected={selectedUnit?.unitId === unit.unitId}
                      onSelect={() => selectUnit(unit)}
                    />
                  ))
                )}
              </tbody>
            </table>
          </div>

          <p className="m-0 text-[12px] text-[var(--ink-muted)]">
            Selecciona una unidad para abrir su jornada.
          </p>

          {selectedUnit && (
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
                    onChange={(event) => {
                      const nextDate = event.target.value;
                      // El día de hoy puede haber cambiado con la pantalla
                      // abierta: la comparación usa el reloj del momento.
                      const today = getTodayInTimezone(APP_TIMEZONE);
                      refreshToday();
                      // Un campo vacío o una fecha futura no son un día
                      // consultable: se conserva la última fecha válida en vez
                      // de pedir una jornada que no existe.
                      if (nextDate === '' || nextDate > today) return;
                      setJourneyDate(nextDate);
                      setFitToken((value) => value + 1);
                    }}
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
          )}

          <section
            data-testid="monitoreo-alerts"
            className="rounded-[12px] border border-[var(--border)] bg-[var(--card)]"
          >
            <div className="flex items-center justify-between gap-3 border-b border-[var(--border)] px-4 py-3">
              <h2 className="m-0 text-[16px] font-bold tracking-[-0.01em]">Alertas activas</h2>
              <span
                data-testid="monitoreo-alerts-count"
                className="rounded-full bg-[var(--muted)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--ink)]"
              >
                {badgeAlertCount}
              </span>
            </div>

            {alertError && (
              <p
                role="alert"
                className="m-0 border-b border-[var(--border)] bg-[var(--danger-bg)] px-4 py-2 text-[12.5px] text-[var(--danger-fg)]"
              >
                {alertError}
              </p>
            )}

            {alerts.length === 0 ? (
              <p className="m-0 px-4 py-4 text-[12.5px] text-[var(--ink-muted)]">
                Sin alertas activas.
              </p>
            ) : (
              <ul data-testid="monitoreo-alerts-list" className="m-0 list-none p-0">
                {alerts.map((alert) => {
                  const detail = alertDetail(alert);
                  return (
                    <li
                      key={alert.id}
                      data-testid={`alert-row-${alert.id}`}
                      className="flex flex-col gap-2 border-b border-[var(--border)] px-4 py-3 last:border-b-0"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold ${alertTone(
                            alert.type,
                          )}`}
                        >
                          {ALERT_LABELS[alert.type]}
                        </span>
                        <span className="font-mono text-[12px] font-semibold text-[var(--ink)]">
                          {alert.unitCode}
                        </span>
                        <span className="tabular-nums text-[12px] text-[var(--ink-muted)]">
                          {formatClock(alert.originTime, APP_TIMEZONE)}
                        </span>
                      </div>
                      {detail !== null && (
                        <p
                          data-testid={`alert-detail-${alert.id}`}
                          className="m-0 text-[12.5px] text-[var(--ink-muted)]"
                        >
                          {detail}
                        </p>
                      )}
                      {user?.role === 'supervisor' ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="text"
                            aria-label={`Nota para ${ALERT_LABELS[alert.type]} de ${alert.unitCode}`}
                            data-testid={`alert-note-${alert.id}`}
                            value={alertNotes[alert.id] ?? ''}
                            onChange={(event) =>
                              setAlertNotes((previous) => ({
                                ...previous,
                                [alert.id]: event.target.value,
                              }))
                            }
                            placeholder="Nota (opcional)"
                            maxLength={500}
                            className="gk-focus h-8 min-w-[160px] flex-1 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2 text-[12.5px] text-[var(--ink)]"
                          />
                          <button
                            type="button"
                            data-testid={`alert-atendido-${alert.id}`}
                            onClick={() => void resolveAlert(alert, 'atendido')}
                            disabled={resolvingAlertId === alert.id}
                            className="gk-focus h-8 cursor-pointer rounded-[8px] bg-[var(--primary)] px-2.5 text-[12.5px] font-semibold text-[var(--primary-fg)] disabled:cursor-default disabled:opacity-60"
                          >
                            Atender
                          </button>
                          <button
                            type="button"
                            data-testid={`alert-falso-${alert.id}`}
                            onClick={() => void resolveAlert(alert, 'falso_positivo')}
                            disabled={resolvingAlertId === alert.id}
                            className="gk-focus h-8 cursor-pointer rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 text-[12.5px] font-semibold text-[var(--ink)] disabled:cursor-default disabled:opacity-60"
                          >
                            Falso positivo
                          </button>
                        </div>
                      ) : (
                        // El dueño lee el tablero; resolver es del supervisor.
                        <p className="m-0 text-[12px] text-[var(--ink-muted)]">
                          Solo el supervisor resuelve las alertas.
                        </p>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </section>

        <section className="min-w-0 bg-[var(--card)] lg:min-h-0">
          <PlanMap
            center={mapCenter}
            stops={[]}
            legs={journeyLegs}
            tracks={journeyTracks}
            candidates={[]}
            selectedClientId={null}
            onSelectStop={() => undefined}
            useGoogleMaps={useGoogleMaps}
            googleMapsApiKey={googleMapsApiKey}
            onMapsError={() => setMapsFailed(true)}
            liveUnits={liveUnits}
            zoom={11}
            fitToken={fitToken}
            fitMode="intent"
          />
        </section>
      </main>
    </div>
  );
}
