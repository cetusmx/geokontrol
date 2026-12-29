import React, { useEffect, useRef } from 'react';
import {
  AdvancedMarker,
  Map as GoogleMap,
  Polyline,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import type {
  DispatchShipment,
  DispatchShipmentRouteResponse,
  TripDetail,
  TripPlan,
} from '@geokontrol/core';
import { formatDuration } from '../../lib/datetime.js';
import {
  DISPATCH_FALLBACK_GRID,
  FallbackCenterMarker,
  FallbackMapSurface,
  GoogleMapProvider,
} from '../../components/SharedMap.js';
import { PlanMap, type PlanMapLeg, type PlanMapStop } from './PlanMap.js';
import { formatDistanceKm, formatEtaMinutes } from './format.js';

interface LatLng {
  lat: number;
  lng: number;
}

export interface DispatchMapPanelProps {
  activeTab: 'envios' | 'viajes';
  inArmado: boolean;
  visibleTrip: TripDetail | null;
  mapCenter: LatLng;
  planStops: PlanMapStop[];
  planLegs: PlanMapLeg[];
  candidatePins: Array<{ id: string; lat: number; lng: number; color: string; label: string }>;
  selectedStopClientId: string | null;
  onSelectStop: (clientId: string) => void;
  useGoogleMaps: boolean;
  googleMapsApiKey: string;
  onMapsError: () => void;
  allShipments: DispatchShipment[];
  selectedId: string | null;
  selected: DispatchShipment | null;
  route: DispatchShipmentRouteResponse | null;
  colorFor: (shipmentId: string) => string;
  routeStrokeColor: string;
  plan: TripPlan | null;
  planStatus: 'idle' | 'loading' | 'ready' | 'error';
  planError: string | null;
  companyConfigured: boolean;
  routeLoading: boolean;
  routeError: string | null;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Encaja la cámara en el centro, el pin seleccionado y la geometría de la ruta
 * cada vez que cambia la selección o llega una vista previa nueva.
 */
function DispatchMapFitter({
  center,
  selected,
  route,
}: {
  center: LatLng;
  selected: DispatchShipment | null;
  route: DispatchShipmentRouteResponse | null;
}) {
  const map = useMap();
  const coreLib = useMapsLibrary('core');
  const lastFitKeyRef = useRef<string>('');

  const fitKey = `${selected?.id ?? 'none'}|${route?.geometry?.length ?? 0}|${route?.durationSeconds ?? 0}|${center.lat},${center.lng}`;

  useEffect(() => {
    if (!map || !coreLib) return;
    if (lastFitKeyRef.current === fitKey) return;

    const points: LatLng[] = [center];
    if (selected) {
      points.push({ lat: selected.lat, lng: selected.lng });
    }
    for (const point of route?.geometry ?? []) {
      points.push(point);
    }

    lastFitKeyRef.current = fitKey;

    if (points.length < 2) {
      map.setCenter(center);
      map.setZoom(11);
      return;
    }

    const bounds = new coreLib.LatLngBounds();
    for (const point of points) {
      bounds.extend(point);
    }
    map.fitBounds(bounds, { top: 90, right: 48, bottom: 90, left: 48 });
  }, [map, coreLib, center, selected, route, fitKey]);

  return null;
}

interface FallbackMapProps {
  center: LatLng;
  shipments: DispatchShipment[];
  selectedId: string | null;
  route: DispatchShipmentRouteResponse | null;
  colorFor: (shipmentId: string) => string;
}

/**
 * Mapa de respaldo: dibuja N pines y la ruta ya calculada por el backend, sin
 * decidir nada por su cuenta (INV-11, INV-13).
 */
function DispatchFallbackMap({
  center,
  shipments,
  selectedId,
  route,
  colorFor,
}: FallbackMapProps) {
  const points: LatLng[] = [
    center,
    ...shipments.map((shipment) => ({ lat: shipment.lat, lng: shipment.lng })),
    ...(route?.geometry ?? []),
  ];
  let minLat = points[0]!.lat;
  let maxLat = points[0]!.lat;
  let minLng = points[0]!.lng;
  let maxLng = points[0]!.lng;
  for (const point of points) {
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

  const cdPos = project(center);
  const geometry = route?.geometry ?? [];
  const routePoints =
    geometry.length >= 2
      ? geometry
          .map((point) => {
            const xy = project(point);
            return `${xy.x.toFixed(1)},${xy.y.toFixed(1)}`;
          })
          .join(' ')
      : null;

  return (
    <FallbackMapSurface
      {...DISPATCH_FALLBACK_GRID}
      testId="dispatch-fallback-map"
      role="img"
      ariaLabel="Mapa de respaldo del despacho"
      className="h-full min-h-[360px] w-full flex-1"
    >
      {routePoints && (
        <polyline
          data-testid="shipment-route-polyline"
          points={routePoints}
          fill="none"
          stroke="var(--primary)"
          strokeWidth="4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}

      <FallbackCenterMarker x={cdPos.x} y={cdPos.y} variant="compact" />

      {shipments.map((shipment) => {
        const xy = project({ lat: shipment.lat, lng: shipment.lng });
        const isSelected = shipment.id === selectedId;
        const color = colorFor(shipment.id);
        return (
          <g
            key={shipment.id}
            transform={`translate(${xy.x},${xy.y})`}
            data-testid={`shipment-pin-${shipment.id}`}
          >
            <circle
              r={isSelected ? 13 : 9}
              fill={isSelected ? color : 'var(--card)'}
              stroke={color}
              strokeWidth={isSelected ? 3 : 2.5}
              strokeDasharray={isSelected ? undefined : '3 2'}
            />
            <text
              x={isSelected ? 0 : 16}
              y={isSelected ? 4 : 5}
              textAnchor={isSelected ? 'middle' : 'start'}
              fill={isSelected ? 'var(--card)' : 'var(--ink-muted)'}
              fontSize="11"
              fontWeight="700"
            >
              {shipment.orderCount}
            </text>
          </g>
        );
      })}
    </FallbackMapSurface>
  );
}

/** Mapa derecho del despacho: viaje seleccionado, armado del plan o envío. */
export function DispatchMapPanel(props: DispatchMapPanelProps) {
  return (
    <section className="relative flex min-h-[420px] min-w-0 flex-col bg-[var(--map-bg)] lg:min-h-0">
      <span className="pointer-events-none absolute left-3 top-3 z-10 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2 py-1 text-[10.5px] font-bold uppercase tracking-[0.06em] text-[var(--ink-muted)]">
        {props.activeTab === 'viajes'
          ? 'Mapa · viaje seleccionado'
          : props.inArmado
            ? 'Mapa · ruta planeada del viaje'
            : 'Mapa · ruta del envío seleccionado'}
      </span>

      {props.activeTab === 'viajes' && !props.inArmado ? (
        props.visibleTrip ? (
          <PlanMap
            center={props.visibleTrip.departureCenter}
            stops={props.visibleTrip.stops
              .filter(
                (stop): stop is typeof stop & { lat: number; lng: number } =>
                  stop.lat !== null && stop.lng !== null,
              )
              .map((stop) => ({
                clientId: `stop-${stop.sequence}`,
                sequence: stop.sequence,
                lat: stop.lat,
                lng: stop.lng,
                color: 'var(--primary)',
                title: stop.label ?? stop.stopType,
              }))}
            legs={
              props.visibleTrip.plannedRoute.geometry.length >= 2
                ? [{ color: 'var(--primary)', path: props.visibleTrip.plannedRoute.geometry }]
                : []
            }
            candidates={[]}
            selectedClientId={null}
            onSelectStop={() => undefined}
            useGoogleMaps={props.useGoogleMaps}
            googleMapsApiKey={props.googleMapsApiKey}
            onMapsError={props.onMapsError}
          />
        ) : (
          <div className="flex flex-1 items-center justify-center p-6 text-center text-[12.5px] text-[var(--ink-muted)]">
            Elige un viaje para ver su ruta planeada. La posición viva de la unidad llega con
            E05.
          </div>
        )
      ) : props.inArmado ? (
        <PlanMap
          center={props.mapCenter}
          stops={props.planStops}
          legs={props.planLegs}
          candidates={props.candidatePins}
          selectedClientId={props.selectedStopClientId}
          onSelectStop={props.onSelectStop}
          useGoogleMaps={props.useGoogleMaps}
          googleMapsApiKey={props.googleMapsApiKey}
          onMapsError={props.onMapsError}
        />
      ) : props.useGoogleMaps ? (
        <GoogleMapProvider apiKey={props.googleMapsApiKey} onError={props.onMapsError}>
          <GoogleMap
            key={`${props.mapCenter.lat},${props.mapCenter.lng}`}
            defaultCenter={props.mapCenter}
            defaultZoom={11}
            mapId="geokontrol-despacho"
            gestureHandling="greedy"
            className="h-full min-h-[420px] w-full flex-1 lg:min-h-0"
          >
            <AdvancedMarker position={props.mapCenter} title="Centro de distribución" />
            {props.allShipments.map((shipment) => {
              const isSelected = shipment.id === props.selectedId;
              const color = props.colorFor(shipment.id);
              return (
                <AdvancedMarker
                  key={shipment.id}
                  position={{ lat: shipment.lat, lng: shipment.lng }}
                  title={shipment.orders[0]?.customerNameSnapshot ?? 'Envío'}
                  zIndex={isSelected ? 10 : 1}
                >
                  <span
                    style={{
                      display: 'grid',
                      placeItems: 'center',
                      width: isSelected ? 26 : 20,
                      height: isSelected ? 26 : 20,
                      borderRadius: 9999,
                      backgroundColor: color,
                      color: 'var(--card)',
                      border: isSelected
                        ? '3px solid var(--card)'
                        : '2px solid var(--card)',
                      boxShadow: isSelected ? `0 0 0 2px ${color}` : undefined,
                      fontSize: 11,
                      fontWeight: 700,
                    }}
                  >
                    {shipment.orderCount}
                  </span>
                </AdvancedMarker>
              );
            })}
            {props.route?.geometry && props.route.geometry.length >= 2 && (
              <Polyline
                path={props.route.geometry}
                strokeColor={props.routeStrokeColor}
                strokeOpacity={0.9}
                strokeWeight={4}
              />
            )}
            <DispatchMapFitter
              center={props.mapCenter}
              selected={props.selected}
              route={props.route}
            />
          </GoogleMap>
        </GoogleMapProvider>
      ) : (
        <DispatchFallbackMap
          center={props.mapCenter}
          shipments={props.allShipments}
          selectedId={props.selectedId}
          route={props.route}
          colorFor={props.colorFor}
        />
      )}

      <div className="pointer-events-none absolute bottom-3 left-3 z-10 max-w-[62%] rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-2 text-[11.5px] text-[var(--ink-muted)]">
        {props.inArmado ? (
          props.planError ? (
            <span role="alert">{props.planError}</span>
          ) : props.planStatus === 'loading' ? (
            <span>Calculando ruta…</span>
          ) : props.plan ? (
            <span>
              <b className="text-[var(--ink)]">
                <span className="tnum">{formatDuration(props.plan.totals.durationSeconds)}</span> ·{' '}
                <span className="tnum">
                  {formatDistanceKm(props.plan.totals.distanceMeters)}
                </span>
              </b>{' '}
              · el mapa solo dibuja la ruta planeada
            </span>
          ) : (
            <span>Agrega paradas para ver la ruta planeada.</span>
          )
        ) : !props.companyConfigured ? (
          <span>Fija el centro de distribución para ver la ruta del envío.</span>
        ) : props.routeLoading ? (
          <span>Calculando ruta…</span>
        ) : props.routeError ? (
          <span role="alert">{props.routeError}</span>
        ) : props.route && props.route.outcome === 'ruta_disponible' ? (
          <span>
            <b className="text-[var(--ink)]">
              <span className="tnum">{formatEtaMinutes(props.route.durationSeconds)}</span> ·{' '}
              <span className="tnum">{formatDistanceKm(props.route.distanceMeters)}</span>
            </b>{' '}
            desde el centro de distribución
          </span>
        ) : props.route && props.route.outcome === 'fuera_de_cobertura' ? (
          <span>El pin queda fuera de cobertura: sin ruta.</span>
        ) : props.route && props.route.outcome === 'ruteo_no_disponible' ? (
          <span>Ruteo no disponible: el servicio interno no respondió.</span>
        ) : props.selected ? (
          <span>El mapa no decide nada: solo dibuja la ruta que calculó el backend.</span>
        ) : (
          <span>Selecciona un envío para dibujar su ruta.</span>
        )}
      </div>

      {props.selected && !props.inArmado && (
        <div
          data-testid="selected-shipment-summary"
          className="pointer-events-none absolute right-3 top-3 z-10 max-w-[240px] rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-2 text-[11.5px]"
        >
          <b className="block text-[12.5px]">
            {props.selected.orders[0]?.customerNameSnapshot ?? 'Envío'}
          </b>
          <span className="text-[var(--ink-muted)]">
            {props.selected.orderCount} {props.selected.orderCount === 1 ? 'pedido' : 'pedidos'} ·{' '}
            {props.selected.customerCount}{' '}
            {props.selected.customerCount === 1 ? 'cliente' : 'clientes'}
          </span>
        </div>
      )}
    </section>
  );
}
