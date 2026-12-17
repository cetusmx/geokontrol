import type { ReactNode } from 'react';
import {
  type AnalysisSpecialStop,
  type AnalysisStop,
  type AnalysisSummaryPayload,
  type AnalysisTripDetail,
  type AnalysisTripListItem,
  type TripTrack,
} from '@geokontrol/core';
import { formatDateOnly, tripFolio } from './format.js';

export interface TripTrackMapProps {
  selectedTrip: AnalysisTripListItem | null;
  detail: AnalysisTripDetail | null;
  detailLoading: boolean;
  detailError: string | null;
  detailNotFound: 'not_found' | 'not_past' | null;
  track: TripTrack | null;
  trackLoading: boolean;
  trackError: string | null;
  onRetryTrack: () => void;
}

interface LatLng {
  lat: number;
  lng: number;
}

const VIEW_W = 600;
const VIEW_H = 420;

function collectBounds(
  points: LatLng[],
  plannedRoute: Array<{ lat: number; lng: number }>,
  deviationSegments: Array<{ geometry: Array<{ lat: number; lng: number }> }>,
  extraPoints: LatLng[] = [],
): { minLat: number; maxLat: number; minLng: number; maxLng: number } {
  const all = [
    ...points,
    ...plannedRoute,
    ...deviationSegments.flatMap((segment) => segment.geometry),
    ...extraPoints,
  ];
  if (all.length === 0) {
    return { minLat: 21.0, maxLat: 21.2, minLng: -101.8, maxLng: -101.5 };
  }
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;
  for (const point of all) {
    minLat = Math.min(minLat, point.lat);
    maxLat = Math.max(maxLat, point.lat);
    minLng = Math.min(minLng, point.lng);
    maxLng = Math.max(maxLng, point.lng);
  }
  const spanLat = Math.max(0.01, maxLat - minLat);
  const spanLng = Math.max(0.01, maxLng - minLng);
  const padLat = spanLat * 0.12;
  const padLng = spanLng * 0.12;
  return {
    minLat: minLat - padLat,
    maxLat: maxLat + padLat,
    minLng: minLng - padLng,
    maxLng: maxLng + padLng,
  };
}

function project(
  point: LatLng,
  bounds: { minLat: number; maxLat: number; minLng: number; maxLng: number },
): { x: number; y: number } {
  const x = ((point.lng - bounds.minLng) / (bounds.maxLng - bounds.minLng)) * VIEW_W;
  const y = ((bounds.maxLat - point.lat) / (bounds.maxLat - bounds.minLat)) * VIEW_H;
  return { x, y };
}

function toPolyline(
  points: LatLng[],
  bounds: { minLat: number; maxLat: number; minLng: number; maxLng: number },
): string {
  return points
    .map((point) => {
      const projected = project(point, bounds);
      return `${projected.x.toFixed(1)},${projected.y.toFixed(1)}`;
    })
    .join(' ');
}

function Placeholder({ big, small }: { big: string; small?: string }) {
  return (
    <div className="grid flex-1 place-items-center p-6 text-center">
      <div className="max-w-[52ch]">
        <p className="m-0 text-[14px] font-bold">{big}</p>
        {small ? <p className="mt-1 mb-0 text-[12.5px] text-[var(--ink-muted)]">{small}</p> : null}
      </div>
    </div>
  );
}

export function TripTrackMap(props: TripTrackMapProps) {
  const { selectedTrip, detail, detailLoading, detailError, detailNotFound } = props;

  const summary =
    detail?.summary && !('cancelled' in detail.summary)
      ? (detail.summary as AnalysisSummaryPayload)
      : null;
  const cancelled =
    selectedTrip?.status === 'cancelado' ||
    detail?.status === 'cancelado' ||
    (detail?.summary !== null && detail?.summary !== undefined && 'cancelled' in detail.summary);

  const header = selectedTrip ? (
    <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[var(--border)] px-3 py-2.5">
      <div>
        <h3 className="m-0 text-[14px] font-bold">Trayectoria real contra corredor planeado</h3>
        <p className="mt-0.5 mb-0 text-[12px] text-[var(--ink-muted)]">
          Viaje {tripFolio(selectedTrip.tripNumber)} · {selectedTrip.unit.code} ·{' '}
          {formatDateOnly(selectedTrip.operationalDate)}
        </p>
      </div>
      {detail && detail.nonComparable ? (
        <span className="rounded-full border border-[var(--warn-fg)] bg-[var(--warn-bg)] px-2 py-0.5 text-[11px] font-bold text-[var(--warn-fg)]">
          no comparable
        </span>
      ) : null}
    </div>
  ) : null;

  const legend = (
    <div
      data-testid="map-legend"
      className="absolute bottom-3 left-3 grid max-w-[260px] gap-1 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-2 text-[11px]"
    >
      <span className="flex items-center gap-1.5">
        <span className="inline-block h-0 w-[22px] border-t-[3px] border-[var(--primary)]" />
        Ruta planeada
      </span>
      <span className="flex items-center gap-1.5">
        <span className="inline-block h-0 w-[22px] border-t-[3px] border-[var(--accent)]" />
        Trayectoria real
      </span>
      <span className="flex items-center gap-1.5">
        <span className="inline-block h-0 w-[22px] border-t-[3px] border-[var(--route-deviation)]" />
        Desvío del corredor
      </span>
      <span className="flex items-center gap-1.5">
        <span className="inline-block h-[10px] w-[10px] rounded-full border-2 border-[var(--primary)] bg-[var(--card)]" />
        Parada de entrega
      </span>
      <span className="flex items-center gap-1.5">
        <span className="inline-block h-[10px] w-[10px] rotate-45 border-2 border-[var(--accent)] bg-[var(--card)]" />
        Parada especial
      </span>
      <span className="flex items-center gap-1.5">
        <span className="inline-block h-[10px] w-[10px] rounded-full border-2 border-dashed border-[var(--accent)] bg-[var(--card)]" />
        Punto de corroboración (teléfono)
      </span>
      <span className="flex items-center gap-1.5">
        <span className="inline-block h-[10px] w-[10px] rounded-full border-2 border-dashed border-[var(--ink-muted)] bg-[var(--card)]" />
        Punto no válido (excluido del corredor)
      </span>
    </div>
  );

  if (!selectedTrip) {
    return (
      <section
        data-testid="trip-track-map"
        className="flex min-h-[320px] flex-col overflow-hidden rounded-[12px] border border-[var(--border)] bg-[var(--card)] lg:sticky lg:top-2.5"
      >
        <div className="border-b border-[var(--border)] px-3 py-2.5">
          <h3 className="m-0 text-[14px] font-bold">Trayectoria real contra corredor planeado</h3>
        </div>
        <div className="relative flex flex-1 flex-col bg-[var(--map-bg)]">
          <Placeholder
            big="Selecciona un viaje de la lista para ver su trayectoria contra el corredor planeado."
          />
        </div>
      </section>
    );
  }

  let body: ReactNode;

  if (detailNotFound === 'not_found') {
    body = <Placeholder big="Viaje no encontrado" />;
  } else if (detailNotFound === 'not_past') {
    body = <Placeholder big="Este viaje no es un viaje pasado" />;
  } else if (detailLoading && !detail) {
    body = <Placeholder big="Cargando trayectoria…" small="Esqueletos mientras llega la ficha." />;
  } else if (detailError) {
    body = (
      <Placeholder
        big="No se pudo cargar la trayectoria del viaje."
        small="Revisa la conexión y vuelve a intentar."
      />
    );
  } else if (detail && detail.summaryStatus === 'pendiente') {
    body = <Placeholder big="Sin trayectoria mientras falta el resumen." />;
  } else if (detail && detail.summaryStatus === 'en_calculo') {
    body = <Placeholder big="Cargando trayectoria del resumen…" />;
  } else if (cancelled) {
    body = (
      <Placeholder big="El viaje se canceló antes de salir; no hay trayectoria que comparar." />
    );
  } else if (props.trackLoading) {
    body = <Placeholder big="Cargando trayectoria…" />;
  } else if (props.trackError) {
    body = (
      <div className="grid flex-1 place-items-center p-6 text-center">
        <div>
          <p className="m-0 text-[14px] font-bold">No se pudo cargar la trayectoria del viaje.</p>
          <button
            type="button"
            onClick={props.onRetryTrack}
            className="gk-focus mt-2 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[12px] font-semibold"
          >
            Reintentar
          </button>
        </div>
      </div>
    );
  } else if (detail && summary) {
    const plannedRoute = detail.map?.plannedRoute ?? null;
    const activeTrack =
      props.track && props.track.tripId === detail.id ? props.track : null;
    const trackPoints = activeTrack?.points ?? [];
    const deviationSegments = detail.map?.deviationSegments ?? [];
    const routeGeometry = plannedRoute?.geometry ?? [];
    const validTrackPoints = trackPoints.filter((point) => point.valid);
    const bounds = collectBounds(
      validTrackPoints.length > 0
        ? validTrackPoints.map((point) => ({ lat: point.lat, lng: point.lng }))
        : trackPoints.map((point) => ({ lat: point.lat, lng: point.lng })),
      routeGeometry,
      deviationSegments,
      [
        ...summary.stops.map((stop) => ({ lat: stop.lat, lng: stop.lng })),
        ...summary.specialStops
          .filter(
            (stop): stop is AnalysisSpecialStop & { lat: number; lng: number } =>
              stop.lat !== null && stop.lng !== null,
          )
          .map((stop) => ({ lat: stop.lat, lng: stop.lng })),
      ],
    );
    const hasPoints = trackPoints.length > 0;
    const noRoute = plannedRoute === null;

    body = (
      <div className="relative flex flex-1 flex-col bg-[var(--map-bg)]">
        <div className="relative min-h-[320px] flex-1">
          <svg
            viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
            preserveAspectRatio="xMidYMid slice"
            role="img"
            aria-label="Mapa de trayectoria contra corredor planeado"
            className="block h-full min-h-[320px] w-full"
          >
            <rect width={VIEW_W} height={VIEW_H} fill="var(--map-bg)" />
            <g stroke="var(--map-grid)" strokeWidth="1">
              <path d={`M0 ${VIEW_H / 4} H${VIEW_W} M0 ${VIEW_H / 2} H${VIEW_W} M0 ${(VIEW_H * 3) / 4} H${VIEW_W}`} />
              <path d={`M${VIEW_W / 4} 0 V${VIEW_H} M${VIEW_W / 2} 0 V${VIEW_H} M${(VIEW_W * 3) / 4} 0 V${VIEW_H}`} />
            </g>
            {plannedRoute && routeGeometry.length > 0 ? (
              <polyline
                data-testid="map-planned-route"
                points={toPolyline(routeGeometry, bounds)}
                fill="none"
                stroke="var(--primary)"
                strokeWidth="4"
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            ) : null}
            {hasPoints ? (
              <polyline
                data-testid="map-real-track"
                points={toPolyline(
                  trackPoints.map((point) => ({ lat: point.lat, lng: point.lng })),
                  bounds,
                )}
                fill="none"
                stroke="var(--accent)"
                strokeWidth="3"
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            ) : null}
            {deviationSegments.map((segment, index) => (
              <polyline
                key={`deviation-${index}`}
                data-testid="map-deviation-segment"
                points={toPolyline(segment.geometry, bounds)}
                fill="none"
                stroke="var(--route-deviation)"
                strokeWidth="5"
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            ))}
            {trackPoints.map((point, index) => {
              if (point.valid && point.source === 'localizador') return null;
              const projected = project(point, bounds);
              const phone = point.source === 'telefono';
              return (
                <circle
                  key={`point-${index}`}
                  cx={projected.x}
                  cy={projected.y}
                  r="4"
                  fill="var(--card)"
                  stroke={phone ? 'var(--accent)' : 'var(--ink-muted)'}
                  strokeWidth="2"
                  strokeDasharray={phone ? '3 2' : '2 2'}
                />
              );
            })}
            {summary.stops.map((stop: AnalysisStop) => {
              const projected = project(stop, bounds);
              return (
                <g key={stop.tripStopId} data-testid={`map-stop-${stop.sequence}`}>
                  <circle
                    cx={projected.x}
                    cy={projected.y}
                    r="11"
                    fill="var(--card)"
                    stroke="var(--primary)"
                    strokeWidth="2.5"
                  />
                  <text
                    x={projected.x}
                    y={projected.y + 4}
                    textAnchor="middle"
                    fontSize="10"
                    fontWeight="700"
                    fill="var(--ink)"
                  >
                    {stop.sequence}
                  </text>
                </g>
              );
            })}
            {summary.specialStops.map((stop: AnalysisSpecialStop) => {
              if (stop.lat === null || stop.lng === null) return null;
              const projected = project({ lat: stop.lat, lng: stop.lng }, bounds);
              return (
                <rect
                  key={stop.tripStopId}
                  data-testid={`map-special-${stop.sequence}`}
                  x={projected.x - 7}
                  y={projected.y - 7}
                  width="14"
                  height="14"
                  transform={`rotate(45 ${projected.x} ${projected.y})`}
                  fill="var(--card)"
                  stroke="var(--accent)"
                  strokeWidth="2.5"
                />
              );
            })}
          </svg>
          {legend}
        </div>
        <div className="flex flex-wrap justify-between gap-2 border-t border-[var(--border)] bg-[var(--card)] px-3 py-1.5 text-[11.5px] text-[var(--ink-muted)]">
          <span>
            {noRoute
              ? 'Se muestra la trayectoria real sin corredor planeado.'
              : !hasPoints
                ? 'Sin puntos válidos suficientes para dibujar la trayectoria.'
                : `Trayectoria real: ${summary.corridor.pointCounts.total} puntos (${summary.corridor.pointCounts.localizador} localizador · ${summary.corridor.pointCounts.phone} teléfono) · ${summary.corridor.pointCounts.invalid} no válidos excluidos del corredor`}
          </span>
          {detail.verdict === 'excluido' ? (
            <span>Semántica de trayectoria conservada y sello no comparable en la barra de título del mapa.</span>
          ) : null}
        </div>
      </div>
    );
  } else {
    body = <Placeholder big="Cargando trayectoria…" />;
  }

  return (
    <section
      data-testid="trip-track-map"
      className="flex min-h-[320px] flex-col overflow-hidden rounded-[12px] border border-[var(--border)] bg-[var(--card)] lg:sticky lg:top-2.5"
    >
      {header}
      {body}
    </section>
  );
}
