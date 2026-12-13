import React, { useEffect, useRef } from 'react';
import {
  APIProvider,
  AdvancedMarker,
  Map as GoogleMap,
  Polyline,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { MapErrorBoundary } from './MapErrorBoundary.js';

export interface LatLng {
  lat: number;
  lng: number;
}

export interface PlanMapStop {
  clientId: string;
  sequence: number;
  lat: number;
  lng: number;
  /** Color resuelto del envío; la parada toma el color de su primer envío. */
  color: string;
  title: string;
  stale?: boolean;
}

export interface PlanMapLeg {
  color: string;
  path: LatLng[];
}

/**
 * Pierna de trayectoria real (`E05-REQ-40`). Se dibuja encima del plan y **no**
 * entra en la clave de encuadre: un punto nuevo no devuelve el mapa a su
 * posición inicial.
 */
export interface PlanMapTrack {
  color: string;
  path: LatLng[];
}

/**
 * Unidad con posición viva (`E05-REQ-18`). El marcador declara el código y su
 * color; el mapa no infiere la posición ni la antigüedad del dato.
 */
export interface LiveMapUnit {
  unitId: string;
  code: string;
  lat: number;
  lng: number;
  /** Hex resuelto: Google Maps no acepta `var()`. */
  color: string;
  /** Texto del globo; por defecto, el código de la unidad. */
  label?: string;
}

export interface PlanMapProps {
  center: LatLng;
  stops: PlanMapStop[];
  legs: PlanMapLeg[];
  candidates: Array<{ id: string; lat: number; lng: number; color: string; label: string }>;
  selectedClientId: string | null;
  onSelectStop: (clientId: string) => void;
  useGoogleMaps: boolean;
  googleMapsApiKey: string;
  onMapsError: () => void;
  zoom?: number;
  /** Flota viva: se dibuja sobre la ruta planeada sin reemplazarla. */
  liveUnits?: LiveMapUnit[];
  /**
   * Trayectoria real (jornada de la unidad): se dibuja sobre el plan y queda
   * fuera de `buildPlanFitKey`, así que un punto nuevo no reencuadra el mapa
   * (`E05-REQ-40`).
   */
  tracks?: PlanMapTrack[];
  /**
   * Petición explícita de encuadre: el mapa solo se reajusta al montar, cuando
   * cambia el plan o cuando este número cambia (`Centrar flota`). Un delta de
   * posición no lo mueve (`E05-REQ-18`).
   */
  fitToken?: number;
  /**
   * Qué mueve el encuadre (`E05-REQ-40`). Por defecto manda la geometría —el
   * comportamiento del despacho: guardar un viaje reencuadra—. Con `intent` el
   * encuadre es solo el centro más `fitToken`: la jornada lo pide cuando ya
   * tiene los datos y una relectura que trae otra ruta no lo mueve.
   */
  fitMode?: PlanMapFitMode;
}

/**
 * `geometry`: el encuadre sigue al plan (despacho). `intent`: solo lo mueve la
 * petición explícita del consumidor (mapa en vivo).
 */
export type PlanMapFitMode = 'geometry' | 'intent';

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function samePoint(a: LatLng, b: LatLng): boolean {
  return Math.abs(a.lat - b.lat) < 1e-9 && Math.abs(a.lng - b.lng) < 1e-9;
}

/**
 * Clave de encuadre, pura y comprobable: con `geometry` solo cambia cuando
 * cambia el plan o cuando el usuario pide reencuadrar (`fitToken`); con `intent`
 * manda la petición —centro y `fitToken`— y la geometría no la mueve, porque el
 * consumidor ya decidió cuándo pedir el encuadre. Las coordenadas de la flota
 * viva **no** entran en ningún modo; si entraran, cada delta de posición
 * devolvería el mapa a su encuadre y el supervisor perdería el desplazamiento
 * (`E05-REQ-18`).
 */
export function buildPlanFitKey(params: {
  center: LatLng;
  stops: Array<{ clientId: string; sequence: number }>;
  legCount: number;
  candidateCount: number;
  fitToken?: number;
  fitMode?: PlanMapFitMode;
}): string {
  if (params.fitMode === 'intent') {
    return ['intent', params.center.lat, params.center.lng, params.fitToken ?? 0].join('~');
  }
  return [
    params.stops.map((stop) => `${stop.clientId}:${stop.sequence}`).join('|'),
    params.legCount,
    params.candidateCount,
    params.center.lat,
    params.center.lng,
    params.fitToken ?? 0,
  ].join('~');
}

/** Reparte la geometría del corredor entre los tramos, sin decidir geometría. */
function splitGeometry(geometry: LatLng[], legDurations: number[]): LatLng[][] {
  if (legDurations.length === 0) return [];
  if (geometry.length === 0) return legDurations.map(() => []);
  const total = legDurations.reduce((sum, seconds) => sum + Math.max(1, seconds), 0);
  const slices: LatLng[][] = [];
  let cursor = 0;
  for (let index = 0; index < legDurations.length; index += 1) {
    const isLast = index === legDurations.length - 1;
    const share = Math.max(1, legDurations[index] ?? 1) / total;
    const take = isLast
      ? geometry.length - cursor
      : Math.max(1, Math.round(share * geometry.length));
    const end = Math.min(geometry.length, cursor + take);
    slices.push(geometry.slice(cursor, end));
    cursor = end;
  }
  return slices;
}

/**
 * Un trazo por tramo, con el color hex resuelto del envío de destino y los
 * centros de salida y regreso en el color primario (E02-REQ-07, E02-REQ-12).
 */
export function buildPlanMapLegs(params: {
  center: LatLng;
  stops: Array<{ clientId: string; lat: number; lng: number; color: string }>;
  legs: Array<{ durationSeconds: number }>;
  geometry: LatLng[];
  centerColor: string;
}): PlanMapLeg[] {
  const { center, stops, legs, geometry, centerColor } = params;
  if (legs.length === 0) return [];

  const nodes: LatLng[] = [
    center,
    ...stops.map((stop) => ({ lat: stop.lat, lng: stop.lng })),
    center,
  ];
  const slices = splitGeometry(geometry, legs.map((leg) => leg.durationSeconds));
  const lastIndex = legs.length - 1;

  return legs.map((_, index) => {
    const from = nodes[index] ?? center;
    const to = nodes[index + 1] ?? center;
    const path: LatLng[] = [];
    for (const point of [from, ...(slices[index] ?? []), to]) {
      if (path.length === 0 || !samePoint(path[path.length - 1]!, point)) {
        path.push(point);
      }
    }
    const color =
      index === 0 || index === lastIndex
        ? centerColor
        : (stops[index]?.color ?? centerColor);
    return { color, path };
  });
}

function PlanMapFitter({
  center,
  points,
  zoom,
  fitKey,
}: {
  center: LatLng;
  points: LatLng[];
  zoom: number;
  fitKey: string;
}) {
  const map = useMap();
  const coreLib = useMapsLibrary('core');
  const lastKeyRef = useRef('');

  useEffect(() => {
    if (!map || !coreLib) return;
    if (lastKeyRef.current === fitKey) return;
    lastKeyRef.current = fitKey;

    if (points.length < 2) {
      map.setCenter(center);
      // El zoom es del mapa, no una constante escondida: quien pide el encuadre
      // decide con qué nivel se queda cuando no hay nada que encuadrar.
      map.setZoom(zoom);
      return;
    }
    const bounds = new coreLib.LatLngBounds();
    for (const point of points) {
      bounds.extend(point);
    }
    map.fitBounds(bounds, { top: 90, right: 48, bottom: 90, left: 48 });
  }, [map, coreLib, center, points, zoom, fitKey]);

  return null;
}

/**
 * Mapa del viaje en armado. Dibuja exactamente la ruta y el orden que devolvió
 * el backend (INV-11, INV-13): sin trayectoria real y sin estimar a mano.
 */
export function PlanMap(props: PlanMapProps) {
  // La comida no es punto de ruteo: aunque llegue en la lista, no se dibuja
  // como marcador ni entra al encuadre (E02-REQ-34).
  const stops = props.stops.filter(
    (stop) => Number.isFinite(stop.lat) && Number.isFinite(stop.lng),
  );
  const liveUnits = (props.liveUnits ?? []).filter(
    (unit) => Number.isFinite(unit.lat) && Number.isFinite(unit.lng),
  );
  const tracks = (props.tracks ?? []).filter((track) => track.path.length > 0);
  const allPoints: LatLng[] = [
    props.center,
    ...stops.map((stop) => ({ lat: stop.lat, lng: stop.lng })),
    ...props.legs.flatMap((leg) => leg.path),
    ...tracks.flatMap((track) => track.path),
    ...props.candidates.map((candidate) => ({ lat: candidate.lat, lng: candidate.lng })),
    ...liveUnits.map((unit) => ({ lat: unit.lat, lng: unit.lng })),
  ];
  // La trayectoria real no entra en la clave: el encuadre cambia cuando el
  // consumidor lo pide, no cada vez que llega un punto (`E05-REQ-40`).
  const fitKey = buildPlanFitKey({
    center: props.center,
    stops,
    legCount: props.legs.length,
    candidateCount: props.candidates.length,
    fitToken: props.fitToken,
    fitMode: props.fitMode,
  });

  if (props.useGoogleMaps) {
    return (
      <MapErrorBoundary onError={props.onMapsError}>
        <APIProvider
          apiKey={props.googleMapsApiKey}
          libraries={['marker']}
          onError={props.onMapsError}
        >
          <GoogleMap
            key={`${props.center.lat},${props.center.lng}`}
            defaultCenter={props.center}
            defaultZoom={props.zoom ?? 11}
            mapId="geokontrol-despacho-armado"
            gestureHandling="greedy"
            className="h-full min-h-[420px] w-full flex-1 lg:min-h-0"
          >
            <AdvancedMarker position={props.center} title="Centro de distribución" />
            {props.candidates.map((candidate) => (
              <AdvancedMarker
                key={candidate.id}
                position={{ lat: candidate.lat, lng: candidate.lng }}
                title={candidate.label}
                zIndex={1}
              >
                <span
                  style={{
                    display: 'block',
                    width: 16,
                    height: 16,
                    borderRadius: 9999,
                    backgroundColor: 'var(--card)',
                    border: `2px dashed ${candidate.color}`,
                  }}
                />
              </AdvancedMarker>
            ))}
            {props.legs.map((leg, index) => (
              <Polyline
                key={`leg-${index}`}
                path={leg.path}
                strokeColor={leg.color}
                strokeOpacity={0.92}
                strokeWeight={4}
              />
            ))}
            {tracks.map((track, index) => (
              <Polyline
                key={`track-${index}`}
                path={track.path}
                strokeColor={track.color}
                strokeOpacity={0.9}
                strokeWeight={3}
              />
            ))}
            {stops.map((stop) => (
              <AdvancedMarker
                key={stop.clientId}
                position={{ lat: stop.lat, lng: stop.lng }}
                title={`${stop.sequence} · ${stop.title}`}
                zIndex={10}
                onClick={() => props.onSelectStop(stop.clientId)}
              >
                <span
                  style={{
                    display: 'grid',
                    placeItems: 'center',
                    width: 24,
                    height: 24,
                    borderRadius: 9999,
                    backgroundColor: stop.stale ? 'var(--muted)' : stop.color,
                    color: stop.stale ? 'var(--ink-muted)' : 'var(--card)',
                    border: '2px solid var(--card)',
                    fontSize: 11,
                    fontWeight: 700,
                  }}
                >
                  {stop.sequence}
                </span>
              </AdvancedMarker>
            ))}
            {liveUnits.map((unit) => (
              <AdvancedMarker
                key={unit.unitId}
                position={{ lat: unit.lat, lng: unit.lng }}
                title={unit.label ?? `Unidad ${unit.code}`}
                zIndex={20}
              >
                <span
                  style={{
                    display: 'block',
                    padding: '2px 6px',
                    borderRadius: 8,
                    backgroundColor: unit.color,
                    color: 'var(--card)',
                    border: '2px solid var(--card)',
                    fontSize: 11,
                    fontWeight: 700,
                    whiteSpace: 'nowrap',
                  }}
                >
                  {unit.code}
                </span>
              </AdvancedMarker>
            ))}
            <PlanMapFitter
              center={props.center}
              points={allPoints}
              zoom={props.zoom ?? 11}
              fitKey={fitKey}
            />
          </GoogleMap>
        </APIProvider>
      </MapErrorBoundary>
    );
  }

  let minLat = allPoints[0]!.lat;
  let maxLat = allPoints[0]!.lat;
  let minLng = allPoints[0]!.lng;
  let maxLng = allPoints[0]!.lng;
  for (const point of allPoints) {
    minLat = Math.min(minLat, point.lat);
    maxLat = Math.max(maxLat, point.lat);
    minLng = Math.min(minLng, point.lng);
    maxLng = Math.max(maxLng, point.lng);
  }
  const spanLat = Math.max(maxLat - minLat, 0.002);
  const spanLng = Math.max(maxLng - minLng, 0.002);
  const padLat = spanLat * 0.12;
  const padLng = spanLng * 0.12;
  minLat -= padLat;
  maxLat += padLat;
  minLng -= padLng;
  maxLng += padLng;

  const scale = Math.min(760 / (maxLng - minLng), 580 / (maxLat - minLat));
  const offsetX = (800 - (maxLng - minLng) * scale) / 2;
  const offsetY = (620 - (maxLat - minLat) * scale) / 2;
  const project = (point: LatLng) => ({
    x: clamp(offsetX + (point.lng - minLng) * scale, 8, 792),
    y: clamp(offsetY + (maxLat - point.lat) * scale, 8, 612),
  });

  const centerPos = project(props.center);

  return (
    <svg
      data-testid="plan-fallback-map"
      viewBox="0 0 800 620"
      preserveAspectRatio="xMidYMid slice"
      className="h-full min-h-[360px] w-full flex-1"
      role="img"
      aria-label="Mapa del viaje en armado"
    >
      <rect width="800" height="620" fill="var(--map-bg)" />
      <g stroke="var(--map-grid)" strokeWidth="1">
        <path d="M0 110 H800 M0 220 H800 M0 330 H800 M0 440 H800 M0 550 H800" />
        <path d="M110 0 V620 M220 0 V620 M330 0 V620 M440 0 V620 M550 0 V620 M660 0 V620" />
      </g>
      <g stroke="var(--map-road)" strokeLinecap="round" fill="none">
        <path d="M-20 470 Q 220 420 420 310 T 820 170" strokeWidth="16" />
        <path d="M160 0 L 260 620" strokeWidth="10" />
        <path d="M40 240 L 760 440" strokeWidth="9" />
      </g>

      {props.legs.map((leg, index) => {
        if (leg.path.length < 2) return null;
        const points = leg.path
          .map((point) => {
            const xy = project(point);
            return `${xy.x.toFixed(1)},${xy.y.toFixed(1)}`;
          })
          .join(' ');
        return (
          <polyline
            key={`leg-${index}`}
            data-testid="trip-plan-polyline"
            points={points}
            fill="none"
            stroke={leg.color}
            strokeWidth="4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        );
      })}

      {tracks.map((track, index) => {
        if (track.path.length < 2) return null;
        const points = track.path
          .map((point) => {
            const xy = project(point);
            return `${xy.x.toFixed(1)},${xy.y.toFixed(1)}`;
          })
          .join(' ');
        return (
          <polyline
            key={`track-${index}`}
            data-testid="journey-track"
            points={points}
            fill="none"
            stroke={track.color}
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        );
      })}

      <g transform={`translate(${centerPos.x},${centerPos.y})`}>
        <circle r="18" fill="var(--primary)" opacity="0.18" />
        <rect
          x="-12"
          y="-12"
          width="24"
          height="24"
          rx="6"
          fill="var(--primary)"
          stroke="var(--card)"
          strokeWidth="2.5"
        />
        <text
          x="0"
          y="4"
          textAnchor="middle"
          fill="var(--primary-fg)"
          fontSize="11"
          fontWeight="700"
        >
          CD
        </text>
      </g>

      {props.candidates.map((candidate) => {
        const xy = project({ lat: candidate.lat, lng: candidate.lng });
        return (
          <circle
            key={candidate.id}
            cx={xy.x}
            cy={xy.y}
            r="7"
            fill="var(--card)"
            stroke={candidate.color}
            strokeWidth="2"
            strokeDasharray="2 2"
          />
        );
      })}

      {stops.map((stop) => {
        const xy = project({ lat: stop.lat, lng: stop.lng });
        const selected = stop.clientId === props.selectedClientId;
        return (
          <g
            key={stop.clientId}
            transform={`translate(${xy.x},${xy.y})`}
            data-testid={`plan-stop-${stop.sequence}`}
            onClick={() => props.onSelectStop(stop.clientId)}
            style={{ cursor: 'pointer' }}
          >
            <circle
              r={selected ? 15 : 12}
              fill={stop.stale ? 'var(--card)' : stop.color}
              stroke={selected ? 'var(--primary)' : 'var(--card)'}
              strokeWidth={selected ? 3 : 2}
              strokeDasharray={stop.stale ? '3 2' : undefined}
            />
            <text
              x="0"
              y="4"
              textAnchor="middle"
              fill={stop.stale ? 'var(--ink-muted)' : 'var(--card)'}
              fontSize="11"
              fontWeight="700"
            >
              {stop.sequence}
            </text>
          </g>
        );
      })}

      {liveUnits.map((unit) => {
        const xy = project({ lat: unit.lat, lng: unit.lng });
        const width = 16 + unit.code.length * 7;
        return (
          <g
            key={unit.unitId}
            transform={`translate(${xy.x},${xy.y})`}
            data-testid={`live-unit-${unit.code}`}
            aria-label={unit.label ?? `Unidad ${unit.code}`}
          >
            <circle r="18" fill={unit.color} opacity="0.18" />
            <rect
              x={-width / 2}
              y="-11"
              width={width}
              height={22}
              rx="8"
              fill={unit.color}
              stroke="var(--card)"
              strokeWidth="2"
            />
            <text
              x="0"
              y="4"
              textAnchor="middle"
              fill="var(--card)"
              fontSize="11"
              fontWeight="700"
            >
              {unit.code}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
