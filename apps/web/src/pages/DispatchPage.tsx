import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  APIProvider,
  AdvancedMarker,
  Map as GoogleMap,
  Polyline,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  ROLE_LABELS,
  formatTripFolio,
  getTodayInTimezone,
  type CrewAvailability,
  type DispatchBoard,
  type DispatchCatalogs,
  type DispatchShipment,
  type DispatchShipmentRouteResponse,
  type ListDispatchShipmentsResponse,
  type OrderMode,
  type PlanStopInput,
  type ShipmentOrderRef,
  type StopType,
  type SuggestedShipmentPair,
  type TripDetail,
  type TripListResponse,
  type TripPlan,
} from '@geokontrol/core';
import { ApiError, api, formatApiError } from '../lib/api.js';
import { useAuth } from '../auth/AuthContext.js';
import { ThemeToggle } from '../components/ThemeToggle.js';
import { PALETTE_SIZE, paletteColor, resolveCssColor, resolvePaletteColor } from '../lib/colors.js';
import { formatClock, formatDuration, wallClockToIso } from '../lib/datetime.js';
import { useTelemetryStream } from '../lib/telemetry-stream.js';
import { getDefaultMapCenter } from '../lib/map.js';
import { uuidv7 } from '../lib/draft-id.js';
import { ArmadoPanel } from './dispatch/ArmadoPanel.js';
import { BoardStrip } from './dispatch/BoardStrip.js';
import { MAX_TRIP_ASSISTANTS as MAX_ASSISTANTS } from './dispatch/CrewBlock.js';
import { MapErrorBoundary } from './dispatch/MapErrorBoundary.js';
import { PlanMap, buildPlanMapLegs, type PlanMapStop } from './dispatch/PlanMap.js';
import type { SequenceStopView } from './dispatch/SequenceList.js';
import { TripsPanel } from './dispatch/TripsPanel.js';

interface LatLng {
  lat: number;
  lng: number;
}

interface LocalStop {
  clientId: string;
  stopType: StopType;
  /** Solo la entrega lleva envío; la comida no trae referencia (E02-REQ-34). */
  shipmentId: string | null;
  /** La parada puede agrupar varios envíos: la edición los reenvía todos. */
  shipmentIds?: string[];
  fuelStationId?: string | null;
  warehouseId?: string | null;
  /** Rótulo de respaldo mientras el plan no trae el del backend. */
  label?: string | null;
  ownerNote?: string | null;
}

type DispatchMode = 'list' | 'armado' | 'add';

/** Lista abierta para elegir una gasolinera o un almacén del catálogo. */
type SpecialPicker = 'gasolinera' | 'almacen' | null;

const SPECIAL_STOP_TITLES: Record<Exclude<StopType, 'entrega'>, string> = {
  gasolinera: 'Gasolinera',
  comida: 'Comida',
  almacen: 'Almacén',
};

const APP_TIMEZONE =
  (import.meta.env.VITE_APP_TIMEZONE as string | undefined) || 'America/Mexico_City';

/** Un ciclo de deltas produce una sola recarga del tablero (E05-REQ-25). */
const STREAM_REFRESH_DEBOUNCE_MS = 750;

/**
 * Centro del armado: el pin del centro de distribución o el respaldo validado
 * de `lib/map.ts` —nunca `0,0` por una variable vacía (`E05-REQ-18`)—.
 */
function getDefaultCenter(): LatLng {
  return getDefaultMapCenter();
}

function formatDistanceKm(meters: number | null): string {
  if (meters === null) return 'sin distancia';
  return `${(meters / 1000).toFixed(1)} km`;
}

function formatEtaMinutes(seconds: number | null): string {
  if (seconds === null) return 'sin tiempo';
  return `${Math.max(1, Math.round(seconds / 60))} min`;
}

function formatDateLabel(dateStr: string): string {
  const [year, month, day] = dateStr.split('-').map(Number);
  if (!year || !month || !day) return dateStr;
  return new Intl.DateTimeFormat('es-MX', {
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(year, month - 1, day)));
}

function shortAddress(address: string): string {
  const first = address.split(',')[0]?.trim() ?? address;
  return first.length > 52 ? `${first.slice(0, 49)}…` : first;
}

function pairKey(pair: SuggestedShipmentPair): string {
  return [pair.aShipmentId, pair.bShipmentId].sort().join('|');
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Primer valor de un campo del sobre de error: los avisos de ocupación se
 * componen desde `fields` y no desde el mensaje (E02-REQ-38, E02-REQ-40).
 */
function firstField(err: ApiError, key: string): string | null {
  const value = err.fields?.[key]?.[0];
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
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
    <svg
      data-testid="dispatch-fallback-map"
      viewBox="0 0 800 620"
      preserveAspectRatio="xMidYMid slice"
      className="h-full min-h-[360px] w-full flex-1"
      role="img"
      aria-label="Mapa de respaldo del despacho"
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

      <g transform={`translate(${cdPos.x},${cdPos.y})`}>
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
        <text x="0" y="4" textAnchor="middle" fill="var(--primary-fg)" fontSize="11" fontWeight="700">
          CD
        </text>
      </g>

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
    </svg>
  );
}

function ShipmentRow({
  shipment,
  selected,
  color,
  isNearby,
  showDeliveryDate,
  onSelect,
}: {
  shipment: DispatchShipment;
  selected: boolean;
  color: string;
  isNearby: boolean;
  showDeliveryDate?: boolean;
  onSelect: () => void;
}) {
  const primaryOrder = shipment.orders[0];
  const folios = shipment.orders.map((order) => order.erpFolio).join(' · ');
  const customerLabel =
    shipment.customerCount > 1 && primaryOrder
      ? `${primaryOrder.customerNameSnapshot} +${shipment.customerCount - 1}`
      : (primaryOrder?.customerNameSnapshot ?? 'Envío');

  return (
    <button
      type="button"
      data-testid={`shipment-row-${shipment.id}`}
      aria-pressed={selected}
      onClick={onSelect}
      className={`grid w-full grid-cols-[14px_1fr_auto] items-start gap-2.5 rounded-[8px] border p-2 text-left ${
        selected
          ? 'border-[var(--primary)] bg-[var(--muted)] outline outline-2 outline-[var(--primary)] outline-offset-[-2px]'
          : 'border-[var(--border)] bg-[var(--card)] hover:border-[var(--primary)]'
      } gk-focus cursor-pointer`}
    >
      <span
        aria-hidden="true"
        data-testid={`shipment-color-${shipment.id}`}
        className="mt-1 h-[11px] w-[11px] rounded-full"
        style={{ backgroundColor: color }}
      />
      <span className="min-w-0">
        <span className="flex flex-wrap items-baseline gap-1.5">
          <span className="text-[13px] font-bold">{customerLabel}</span>
          <span className="font-mono text-[12px] font-semibold text-[var(--ink-muted)]">
            {folios}
          </span>
        </span>
        <span className="mt-0.5 block text-[11.5px] text-[var(--ink-muted)]">
          {primaryOrder ? shortAddress(primaryOrder.deliveryAddressSnapshot) : ''} ·{' '}
          <span className="tnum">{formatDistanceKm(shipment.distanceMeters)}</span>
          {showDeliveryDate && (
            <> · entrega del {formatDateLabel(shipment.earliestDeliveryDate)}</>
          )}
        </span>
      </span>
      <span className="flex max-w-[190px] flex-wrap justify-end gap-1">
        <span className="rounded-full border border-[var(--border)] bg-[var(--card)] px-2 py-[1px] text-[10.5px] font-semibold text-[var(--ink-muted)]">
          {shipment.orderCount} {shipment.orderCount === 1 ? 'pedido' : 'pedidos'}
        </span>
        {shipment.jointDelivery && (
          <span className="rounded-full bg-[var(--ok-bg)] px-2 py-[1px] text-[10.5px] font-semibold text-[var(--ok-fg)]">
            conjunta
          </span>
        )}
        {isNearby && (
          <span className="rounded-full bg-[var(--warn-bg)] px-2 py-[1px] text-[10.5px] font-semibold text-[var(--warn-fg)]">
            30 m
          </span>
        )}
        {shipment.reservation && (
          <span className="rounded-full border border-[var(--border)] px-2 py-[1px] text-[10.5px] font-semibold text-[var(--ink-muted)]">
            reservado
          </span>
        )}
        {shipment.activeTrip && (
          <span className="rounded-full bg-[var(--primary)] px-2 py-[1px] text-[10.5px] font-semibold text-[var(--primary-fg)]">
            en el viaje
          </span>
        )}
      </span>
    </button>
  );
}

function ShipmentCustomerDetail({ shipment }: { shipment: DispatchShipment }) {
  return (
    <div
      data-testid="shipment-customers"
      className="rounded-[8px] border border-[var(--border)] border-l-4 border-l-[var(--primary)] bg-[var(--card)] p-2.5 text-[11.5px]"
    >
      <p className="m-0 text-[10.5px] font-bold uppercase tracking-[0.04em] text-[var(--ink-muted)]">
        Clientes en esta parada
      </p>
      <ul className="m-0 mt-1 list-none space-y-1 p-0">
        {shipment.orders.map((order: ShipmentOrderRef, index: number) => (
          <li key={order.id} className="flex flex-wrap items-baseline gap-1.5">
            <span className="font-mono text-[11.5px] font-semibold">{order.erpFolio}</span>
            <span className="font-semibold">{order.customerNameSnapshot}</span>
            <span className="text-[var(--ink-muted)]">
              {index === 0 ? 'toma el color de la parada' : 'se lista aparte'}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function DispatchPage() {
  const { user, companyConfigured, distributionCenter, logout } = useAuth();
  const navigate = useNavigate();

  const isSupervisor = user?.role === 'supervisor';
  const googleMapsApiKey =
    (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) || '';
  const [mapsFailed, setMapsFailed] = useState(false);
  // Los colores de Google Maps se resuelven a hex: no acepta `var()`. El token
  // cambia con el tema (día/noche), así que se re-resuelve al cambiar la clase.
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

  const defaultCenter = useMemo(() => getDefaultCenter(), []);
  const mapCenter = distributionCenter ?? defaultCenter;
  // Se recalcula en cada carga para que una consola abierta tras la medianoche
  // no siga tratando los envíos de ayer como «hoy».
  const [referenceDate, setReferenceDate] = useState(() => getTodayInTimezone(APP_TIMEZONE));

  const [data, setData] = useState<ListDispatchShipmentsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [overdueOpen, setOverdueOpen] = useState(false);
  const [dismissedPairs, setDismissedPairs] = useState<string[]>([]);
  const [mergingPairKey, setMergingPairKey] = useState<string | null>(null);
  const [mergeError, setMergeError] = useState<string | null>(null);
  const [route, setRoute] = useState<DispatchShipmentRouteResponse | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [routeError, setRouteError] = useState<string | null>(null);

  const [mode, setMode] = useState<DispatchMode>('list');
  const [draftId, setDraftId] = useState<string | null>(null);
  const [pivotShipmentId, setPivotShipmentId] = useState<string | null>(null);
  const [orderMode, setOrderMode] = useState<OrderMode>('propuesto');
  const [localStops, setLocalStops] = useState<LocalStop[]>([]);
  const [plan, setPlan] = useState<TripPlan | null>(null);
  const [planStatus, setPlanStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [planError, setPlanError] = useState<string | null>(null);
  const [departureAt, setDepartureAt] = useState<string>(() => new Date().toISOString());
  const [expiresAt, setExpiresAt] = useState<string | null>(null);
  const [expired, setExpired] = useState(false);
  const [conflictNotice, setConflictNotice] = useState<string | null>(null);
  const [reorderNotice, setReorderNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [catalogs, setCatalogs] = useState<DispatchCatalogs | null>(null);
  const [unitId, setUnitId] = useState('');
  const [operatorId, setOperatorId] = useState('');
  const [assistantIds, setAssistantIds] = useState<string[]>([]);
  const [availability, setAvailability] = useState<CrewAvailability | null>(null);
  const [saveUnitBusy, setSaveUnitBusy] = useState<{
    unitCode: string;
    folio: string;
  } | null>(null);
  const [saveOperatorBusy, setSaveOperatorBusy] = useState<{
    operatorName: string;
    folio: string;
  } | null>(null);
  const [confirmingOperatorBusy, setConfirmingOperatorBusy] = useState(false);
  const [selectedStopClientId, setSelectedStopClientId] = useState<string | null>(null);
  const [specialPicker, setSpecialPicker] = useState<SpecialPicker>(null);

  // Pestaña del panel, tablero y viajes guardados (E02-S5).
  const [activeTab, setActiveTab] = useState<'envios' | 'viajes'>('envios');
  const [trips, setTrips] = useState<TripListResponse | null>(null);
  const [tripsLoading, setTripsLoading] = useState(false);
  const [tripsError, setTripsError] = useState<string | null>(null);
  const [selectedTripId, setSelectedTripId] = useState<string | null>(null);
  const [visibleTrip, setVisibleTrip] = useState<TripDetail | null>(null);
  const [board, setBoard] = useState<DispatchBoard | null>(null);
  const [boardRefreshKey, setBoardRefreshKey] = useState(0);
  const [boardError, setBoardError] = useState<string | null>(null);
  const [pollTick, setPollTick] = useState(0);
  const [editingTripId, setEditingTripId] = useState<string | null>(null);
  // La edición nunca reserva: el armado reserva y el PATCH no (AD-24).
  const editingTripIdRef = useRef<string | null>(null);

  const listSeqRef = useRef(0);
  const listAbortRef = useRef<AbortController | null>(null);
  const routeSeqRef = useRef(0);
  const routeAbortRef = useRef<AbortController | null>(null);
  const planSeqRef = useRef(0);
  const availabilitySeqRef = useRef(0);
  const tripsSeqRef = useRef(0);
  const saveButtonRef = useRef<HTMLButtonElement | null>(null);
  const colorIndexByIdRef = useRef<Map<string, number>>(new Map());
  const nextColorRef = useRef(0);

  const assignColors = useCallback((shipments: DispatchShipment[]) => {
    const map = colorIndexByIdRef.current;
    for (const shipment of shipments) {
      if (!map.has(shipment.id)) {
        map.set(shipment.id, nextColorRef.current % PALETTE_SIZE);
        nextColorRef.current += 1;
      }
    }
  }, []);

  const colorFor = useCallback((shipmentId: string) => {
    return paletteColor(colorIndexByIdRef.current.get(shipmentId) ?? 0);
  }, []);

  const loadShipments = useCallback(
    async (options: { silent?: boolean } = {}) => {
      const seq = listSeqRef.current + 1;
      listSeqRef.current = seq;
      listAbortRef.current?.abort();
      const controller = new AbortController();
      listAbortRef.current = controller;

      if (!options.silent) {
        setLoading(true);
      }
      setError(null);

      try {
        const res = await api.listDispatchShipments({}, { signal: controller.signal });
        if (listSeqRef.current !== seq) return;
        assignColors([...res.items, ...res.overdue]);
        setReferenceDate(getTodayInTimezone(APP_TIMEZONE));
        setData(res);
        setSelectedId((previous) => {
          if (previous && [...res.items, ...res.overdue].some((item) => item.id === previous)) {
            return previous;
          }
          return null;
        });
      } catch (err) {
        if (listSeqRef.current !== seq) return;
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(formatApiError(err, 'No se pudieron cargar los envíos.'));
      } finally {
        if (listSeqRef.current === seq) {
          setLoading(false);
        }
      }
    },
    [assignColors],
  );

  useEffect(() => {
    void loadShipments();
    return () => {
      listAbortRef.current?.abort();
      routeAbortRef.current?.abort();
    };
  }, [loadShipments]);

  // Vista previa efímera con secuencia y aborto: solo dibuja lo que el backend
  // ya calculó (INV-11) y nunca escribe nada (INV-10). En el armado no se pide
  // la vista previa del envío: manda la ruta del plan.
  useEffect(() => {
    if (mode !== 'list' || !selectedId || !companyConfigured) {
      routeSeqRef.current += 1;
      routeAbortRef.current?.abort();
      setRoute(null);
      setRouteLoading(false);
      setRouteError(null);
      return;
    }

    const seq = routeSeqRef.current + 1;
    routeSeqRef.current = seq;
    routeAbortRef.current?.abort();
    const controller = new AbortController();
    routeAbortRef.current = controller;

    setRouteLoading(true);
    setRouteError(null);
    setRoute(null);

    api
      .getShipmentRoute(selectedId, { signal: controller.signal })
      .then((res) => {
        if (routeSeqRef.current !== seq) return;
        setRoute(res);
      })
      .catch((err: unknown) => {
        if (routeSeqRef.current !== seq) return;
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setRoute(null);
        setRouteError(formatApiError(err, 'No se pudo previsualizar la ruta del envío.'));
      })
      .finally(() => {
        if (routeSeqRef.current === seq) {
          setRouteLoading(false);
        }
      });
  }, [mode, selectedId, companyConfigured]);

  const allShipments = useMemo(
    () => [...(data?.items ?? []), ...(data?.overdue ?? [])],
    [data],
  );

  const activePairs = useMemo(() => {
    const dismissed = new Set(dismissedPairs);
    return (data?.suggestedPairs ?? []).filter((pair) => !dismissed.has(pairKey(pair)));
  }, [data, dismissedPairs]);

  const nearbyShipmentIds = useMemo(() => {
    const ids = new Set<string>();
    for (const pair of activePairs) {
      ids.add(pair.aShipmentId);
      ids.add(pair.bShipmentId);
    }
    return ids;
  }, [activePairs]);

  const activePair = activePairs[0] ?? null;
  const selected = allShipments.find((shipment) => shipment.id === selectedId) ?? null;

  const todayShipments = (data?.items ?? []).filter(
    (shipment) => shipment.earliestDeliveryDate === referenceDate,
  );
  const upcomingShipments = (data?.items ?? []).filter(
    (shipment) => shipment.earliestDeliveryDate > referenceDate,
  );

  const shipmentById = useMemo(
    () => new Map(allShipments.map((shipment) => [shipment.id, shipment])),
    [allShipments],
  );

  const toPayload = useCallback(
    (stops: LocalStop[]): PlanStopInput[] =>
      // Un envío tomado por otro supervisor queda fuera del plan y del guardado.
      stops
        .filter((stop) => !stop.ownerNote)
        .map((stop): PlanStopInput => {
          if (stop.stopType === 'gasolinera') {
            return {
              clientId: stop.clientId,
              stopType: 'gasolinera',
              fuelStationId: stop.fuelStationId ?? undefined,
            };
          }
          if (stop.stopType === 'almacen') {
            return {
              clientId: stop.clientId,
              stopType: 'almacen',
              warehouseId: stop.warehouseId ?? undefined,
            };
          }
          if (stop.stopType === 'comida') {
            return { clientId: stop.clientId, stopType: 'comida' };
          }
          return {
            clientId: stop.clientId,
            stopType: 'entrega',
            shipmentIds: stop.shipmentIds ?? (stop.shipmentId ? [stop.shipmentId] : []),
          };
        }),
    [],
  );

  /** Solo las entregas se reservan: la comida y los catálogos no son envíos. */
  const reservedShipmentIdsOf = useCallback(
    (stops: LocalStop[]): string[] =>
      stops
        .filter((stop) => !stop.ownerNote && stop.stopType === 'entrega' && stop.shipmentId)
        .map((stop) => stop.shipmentId!),
    [],
  );

  /** Reserva (si hace falta) y pide el plan al backend; nunca calcula en cliente. */
  const applyPlan = useCallback(
    async (options: {
      draftId: string;
      stops: LocalStop[];
      orderMode: OrderMode;
      departureAtIso: string;
      pivotShipmentId: string | null;
      reserve: boolean;
    }) => {
      const seq = planSeqRef.current + 1;
      planSeqRef.current = seq;
      let stops = options.stops;
      let pivot = options.pivotShipmentId;

      if (options.reserve) {
        const reservedShipmentIds = reservedShipmentIdsOf(stops);
        let conflicts: Array<{ shipmentId: string; supervisorName: string }> = [];
        try {
          const res =
            reservedShipmentIds.length === 0
              ? { reservations: [], conflicts: [] }
              : await api.reserveDraftShipments(options.draftId, reservedShipmentIds);
          if (planSeqRef.current !== seq) return;
          setExpiresAt(res.reservations[0]?.expiresAt ?? null);
          setExpired(false);
          conflicts = res.conflicts;
          if (res.conflicts.length > 0) {
            const names = [...new Set(res.conflicts.map((conflict) => conflict.supervisorName))];
            setConflictNotice(
              `Reservado por ${names.join(', ')}: queda fuera del armado y marcado en la secuencia.`,
            );
          } else {
            setConflictNotice(null);
          }
        } catch (err) {
          if (planSeqRef.current !== seq) return;
          setPlan(null);
          setPlanStatus('error');
          setPlanError(formatApiError(err, 'No se pudo reservar el armado.'));
          return;
        }

        // Lo tomado se conserva en pantalla con su nota; lo liberado se reincorpora.
        const conflictByShipment = new Map(
          conflicts.map((conflict) => [conflict.shipmentId, conflict]),
        );
        stops = stops.map((stop) => {
          const conflict = stop.shipmentId
            ? conflictByShipment.get(stop.shipmentId)
            : undefined;
          if (conflict) {
            return { ...stop, ownerNote: `Tomado por ${conflict.supervisorName}` };
          }
          return stop.ownerNote ? { ...stop, ownerNote: null } : stop;
        });
        setLocalStops(stops);

        if (pivot) {
          const pivotStop = stops.find((stop) => stop.shipmentId === pivot);
          if (!pivotStop || pivotStop.ownerNote) {
            // El pivote salió del armado: deja de viajar en el cálculo y al guardar.
            pivot = null;
            setPivotShipmentId(null);
          }
        }
      }

      const activeStops = stops.filter((stop) => !stop.ownerNote);
      if (activeStops.length === 0) {
        setPlan(null);
        setPlanStatus('idle');
        return;
      }

      setPlanStatus('loading');
      setPlanError(null);
      try {
        const next = await api.planDraft(options.draftId, {
          departureAt: options.departureAtIso,
          orderMode: options.orderMode,
          pivotShipmentId: pivot ?? undefined,
          stops: toPayload(activeStops),
        });
        if (planSeqRef.current !== seq) return;
        setPlan(next);
        setPlanStatus('ready');
        if (options.orderMode === 'propuesto') {
          const sequenceByClientId = new Map(
            next.stops.map((planStop) => [planStop.clientId, planStop.sequence]),
          );
          const orderedFree = activeStops
            .filter((stop) => sequenceByClientId.has(stop.clientId))
            .sort(
              (left, right) =>
                sequenceByClientId.get(left.clientId)! -
                sequenceByClientId.get(right.clientId)!,
            );
          if (orderedFree.length === stops.length) {
            setLocalStops(orderedFree);
          } else {
            // Los tomados conservan su lugar; los libres se ordenan como OSRM dijo.
            let index = 0;
            setLocalStops(
              stops.map((stop) =>
                sequenceByClientId.has(stop.clientId) ? orderedFree[index++]! : stop,
              ),
            );
          }
        }
      } catch (err) {
        if (planSeqRef.current !== seq) return;
        // Sin plan vigente la secuencia se pinta desde lo armado, sin horas.
        setPlan(null);
        setPlanStatus('error');
        setPlanError(
          formatApiError(err, 'Ruteo no disponible: el servicio interno no respondió.'),
        );
      }
    },
    [toPayload],
  );

  const loadCatalogs = useCallback(async () => {
    try {
      const res = await api.getDispatchCatalogs();
      setCatalogs(res);
      return res;
    } catch {
      setCatalogs(null);
      return null;
    }
  }, []);

  /**
   * Ocupación de la unidad y del operador. Se pide al abrir el armado y cada
   * vez que cambia la tripulación; si la lectura falla el armado sigue y el
   * guardado decide (E02-REQ-38, E02-REQ-40).
   */
  const refreshCrewAvailability = useCallback(
    async (nextUnitId: string, nextOperatorId: string) => {
      const seq = availabilitySeqRef.current + 1;
      availabilitySeqRef.current = seq;
      if (!nextUnitId && !nextOperatorId) {
        setAvailability(null);
        setSaveUnitBusy(null);
        setSaveOperatorBusy(null);
        return;
      }
      try {
        const res = await api.getCrewAvailability({
          unitId: nextUnitId || undefined,
          operatorId: nextOperatorId || undefined,
        });
        if (availabilitySeqRef.current !== seq) return;
        setAvailability(res);
        // La lectura fresca manda: reemplaza los avisos de un rechazo anterior
        // que ya no aplica (el viaje se cerró o anuló).
        setSaveUnitBusy(null);
        setSaveOperatorBusy(null);
      } catch {
        if (availabilitySeqRef.current !== seq) return;
        // La lectura es una ayuda: sin ella el guardado sigue siendo la verdad.
        setAvailability(null);
      }
    },
    [],
  );

  const resetArmado = useCallback(() => {
    planSeqRef.current += 1;
    availabilitySeqRef.current += 1;
    setMode('list');
    setDraftId(null);
    setPivotShipmentId(null);
    setLocalStops([]);
    setPlan(null);
    setPlanStatus('idle');
    setPlanError(null);
    setSaveError(null);
    setConflictNotice(null);
    setExpiresAt(null);
    setExpired(false);
    setSelectedStopClientId(null);
    setSpecialPicker(null);
    setOrderMode('propuesto');
    setUnitId('');
    setOperatorId('');
    setAssistantIds([]);
    setAvailability(null);
    setSaveUnitBusy(null);
    setSaveOperatorBusy(null);
    setConfirmingOperatorBusy(false);
    setEditingTripId(null);
    editingTripIdRef.current = null;
  }, []);

  const handleStartArmado = () => {
    if (!isSupervisor || !companyConfigured || !selected) return;
    const draft = uuidv7();
    const now = new Date().toISOString();
    const stops: LocalStop[] = [
      { clientId: uuidv7(), stopType: 'entrega', shipmentId: selected.id },
    ];
    setSavedNotice(null);
    setMode('armado');
    setDraftId(draft);
    setPivotShipmentId(selected.id);
    setLocalStops(stops);
    setOrderMode('propuesto');
    setDepartureAt(now);
    setPlan(null);
    setPlanError(null);
    setSaveError(null);
    setConflictNotice(null);
    setExpired(false);
    setExpiresAt(null);
    setSelectedStopClientId(stops[0]!.clientId);
    setSpecialPicker(null);
    setAssistantIds([]);
    setAvailability(null);
    setSaveUnitBusy(null);
    setSaveOperatorBusy(null);
    setConfirmingOperatorBusy(false);
    void loadCatalogs();
    // Al abrir el armado la tripulación viene vacía; se consulta igual por si
    // el armado se retoma con unidad u operador ya elegidos.
    void refreshCrewAvailability(unitId, operatorId);
    void applyPlan({
      draftId: draft,
      stops,
      orderMode: 'propuesto',
      departureAtIso: now,
      pivotShipmentId: selected.id,
      reserve: editingTripIdRef.current === null,
    });
  };

  /**
   * `＋ Viaje solo de carga`: arma sin envío pivote ni reservas; el supervisor
   * agrega la gasolinera como única parada (E02-REQ-33).
   */
  const handleStartSpecialArmado = () => {
    if (!isSupervisor || !companyConfigured) return;
    const draft = uuidv7();
    const now = new Date().toISOString();
    setSavedNotice(null);
    setMode('armado');
    setDraftId(draft);
    setPivotShipmentId(null);
    setLocalStops([]);
    setOrderMode('propuesto');
    setDepartureAt(now);
    setPlan(null);
    setPlanStatus('idle');
    setPlanError(null);
    setSaveError(null);
    setConflictNotice(null);
    setExpired(false);
    setExpiresAt(null);
    setSelectedStopClientId(null);
    setSpecialPicker(null);
    setAssistantIds([]);
    setAvailability(null);
    setSaveUnitBusy(null);
    setSaveOperatorBusy(null);
    setConfirmingOperatorBusy(false);
    void loadCatalogs();
    void refreshCrewAvailability(unitId, operatorId);
  };

  const handleAddShipment = (shipment: DispatchShipment) => {
    if (!draftId || localStops.some((stop) => stop.shipmentId === shipment.id)) return;
    const next: LocalStop[] = [
      ...localStops,
      { clientId: uuidv7(), stopType: 'entrega', shipmentId: shipment.id },
    ];
    setLocalStops(next);
    setSelectedStopClientId(next[next.length - 1]!.clientId);
    setMode('armado');
    void applyPlan({
      draftId,
      stops: next,
      orderMode,
      departureAtIso: departureAt,
      pivotShipmentId,
      reserve: editingTripIdRef.current === null,
    });
  };

  /**
   * Alta de una parada especial. La gasolinera y el almacén entran justo
   * después de `Salida · CD` (E02-REQ-32, E02-REQ-49); la comida entra tras la
   * parada seleccionada y, sin selección, al final antes de `Regreso · CD`.
   * Cada alta vuelve a reservar: el plazo del armado se reinicia (AD-24).
   */
  const addSpecialStop = (stop: LocalStop) => {
    if (!draftId) return;
    const next = [...localStops];
    if (stop.stopType === 'comida') {
      const selectedIndex = next.findIndex(
        (candidate) => candidate.clientId === selectedStopClientId,
      );
      const at = selectedIndex >= 0 ? selectedIndex + 1 : next.length;
      next.splice(at, 0, stop);
    } else {
      next.splice(0, 0, stop);
    }
    setLocalStops(next);
    setSelectedStopClientId(stop.clientId);
    setSpecialPicker(null);
    void applyPlan({
      draftId,
      stops: next,
      orderMode,
      departureAtIso: departureAt,
      pivotShipmentId,
      reserve: editingTripIdRef.current === null,
    });
  };

  const handleAddMeal = () => {
    addSpecialStop({
      clientId: uuidv7(),
      stopType: 'comida',
      shipmentId: null,
      label: SPECIAL_STOP_TITLES.comida,
    });
  };

  const handleAddFuelStation = () => {
    const stations = catalogs?.fuelStations ?? [];
    if (stations.length === 0) return;
    // E02-REQ-31: el botón siempre ofrece las gasolineras activas con su
    // nombre y pin, aunque solo haya una. La alta directa es solo del almacén.
    setSpecialPicker('gasolinera');
  };

  const handleAddWarehouse = () => {
    const warehouses = catalogs?.warehouses ?? [];
    if (warehouses.length === 0) return;
    if (warehouses.length === 1) {
      const warehouse = warehouses[0]!;
      addSpecialStop({
        clientId: uuidv7(),
        stopType: 'almacen',
        shipmentId: null,
        warehouseId: warehouse.id,
        label: `Almacén · ${warehouse.name}`,
      });
      return;
    }
    setSpecialPicker('almacen');
  };

  const handlePickSpecial = (id: string) => {
    if (specialPicker === 'gasolinera') {
      const station = catalogs?.fuelStations.find((candidate) => candidate.id === id);
      if (!station) return;
      addSpecialStop({
        clientId: uuidv7(),
        stopType: 'gasolinera',
        shipmentId: null,
        fuelStationId: station.id,
        label: `Gasolinera · ${station.name}`,
      });
      return;
    }
    if (specialPicker === 'almacen') {
      const warehouse = catalogs?.warehouses.find((candidate) => candidate.id === id);
      if (!warehouse) return;
      addSpecialStop({
        clientId: uuidv7(),
        stopType: 'almacen',
        shipmentId: null,
        warehouseId: warehouse.id,
        label: `Almacén · ${warehouse.name}`,
      });
    }
  };

  const handleRemoveStop = (clientId: string) => {
    if (!draftId) return;
    const next = localStops.filter((stop) => stop.clientId !== clientId);
    setLocalStops(next);
    if (selectedStopClientId === clientId) setSelectedStopClientId(null);
    if (pivotShipmentId && !next.some((stop) => stop.shipmentId === pivotShipmentId)) {
      // Sin el pivote en la secuencia, el cálculo lo rechazaría (E02-REQ-09).
      setPivotShipmentId(null);
    }
    if (next.length === 0) {
      planSeqRef.current += 1;
      setPlan(null);
      setPlanStatus('idle');
      return;
    }
    // El envío quitado sigue reservado hasta guardar o descartar el armado.
    void applyPlan({
      draftId,
      stops: next,
      orderMode,
      departureAtIso: departureAt,
      pivotShipmentId:
        pivotShipmentId && next.some((stop) => stop.shipmentId === pivotShipmentId)
          ? pivotShipmentId
          : null,
      reserve: editingTripIdRef.current === null,
    });
  };

  const commitOrder = (next: LocalStop[]) => {
    if (!draftId) return;
    setLocalStops(next);
    setOrderMode('manual');
    void applyPlan({
      draftId,
      stops: next,
      orderMode: 'manual',
      departureAtIso: departureAt,
      pivotShipmentId,
      reserve: editingTripIdRef.current === null,
    });
  };

  const handleMoveStop = (clientId: string, direction: -1 | 1) => {
    const index = localStops.findIndex((stop) => stop.clientId === clientId);
    if (index < 0) return;
    const target = index + direction;
    if (target < 0 || target >= localStops.length) return;
    const next = [...localStops];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved!);
    setReorderNotice(`Parada ${target + 1} de ${next.length}`);
    commitOrder(next);
  };

  const handleReorderStop = (fromClientId: string, toIndex: number) => {
    const index = localStops.findIndex((stop) => stop.clientId === fromClientId);
    if (index < 0 || toIndex < 0 || toIndex >= localStops.length || index === toIndex) return;
    const next = [...localStops];
    const [moved] = next.splice(index, 1);
    next.splice(toIndex, 0, moved!);
    setReorderNotice(`Parada ${toIndex + 1} de ${next.length}`);
    commitOrder(next);
  };

  const handleDepartureChange = (value: string) => {
    const iso = wallClockToIso(value, APP_TIMEZONE, new Date(departureAt));
    if (!iso) return;
    setDepartureAt(iso);
    if (draftId && localStops.length > 0) {
      void applyPlan({
        draftId,
        stops: localStops,
        orderMode,
        departureAtIso: iso,
        pivotShipmentId,
        reserve: editingTripIdRef.current === null,
      });
    }
  };

  const handleExpire = useCallback(() => {
    setExpired(true);
  }, []);

  const handleRetake = () => {
    if (!draftId) return;
    setConflictNotice(null);
    void applyPlan({
      draftId,
      stops: localStops,
      orderMode,
      departureAtIso: departureAt,
      pivotShipmentId,
      reserve: editingTripIdRef.current === null,
    });
  };

  const handleDiscard = async () => {
    const currentDraft = draftId;
    resetArmado();
    if (currentDraft) {
      try {
        await api.releaseDraftReservations(currentDraft);
      } catch {
        // Salir del armado nunca se bloquea por la liberación de la reserva.
      }
    }
  };

  const handleUnitChange = (nextUnitId: string) => {
    setUnitId(nextUnitId);
    setSaveUnitBusy(null);
    setConfirmingOperatorBusy(false);
    void refreshCrewAvailability(nextUnitId, operatorId);
  };

  const handleOperatorChange = (nextOperatorId: string) => {
    setOperatorId(nextOperatorId);
    setSaveOperatorBusy(null);
    setConfirmingOperatorBusy(false);
    void refreshCrewAvailability(unitId, nextOperatorId);
  };

  const handleAssistantToggle = (assistantId: string) => {
    setAssistantIds((previous) => {
      if (previous.includes(assistantId)) {
        return previous.filter((id) => id !== assistantId);
      }
      // El tope de cinco lo decide el backend; aquí solo se evita enviarlo.
      if (previous.length >= MAX_ASSISTANTS) return previous;
      return [...previous, assistantId];
    });
  };

  /** Viajes del día y tablero: se leen al montar y tras cada acción (E02-REQ-23, 43). */
  const loadTrips = useCallback(async (options: { silent?: boolean } = {}) => {
    const seq = tripsSeqRef.current + 1;
    tripsSeqRef.current = seq;
    if (!options.silent) setTripsLoading(true);
    setTripsError(null);
    try {
      const res = await api.listTrips({ limit: 200 });
      if (tripsSeqRef.current !== seq) return;
      setTrips(res);
      // La selección no se limpia al recargar: un viaje puede venir de la franja
      // de avisos fuera de la página y su fila se sintetiza con el detalle.
    } catch (err) {
      if (tripsSeqRef.current !== seq) return;
      setTripsError(formatApiError(err, 'No se pudieron leer los viajes.'));
    } finally {
      if (tripsSeqRef.current === seq) setTripsLoading(false);
    }
  }, []);

  const loadBoard = useCallback(async () => {
    try {
      const res = await api.getDispatchBoard();
      setBoard(res);
      setBoardError(null);
    } catch {
      // La franja no bloquea el despacho, pero un fallo no puede parecer
      // «no hay avisos»: se muestra con reintento (E02-REQ-43).
      setBoardError('No se pudieron leer los avisos del despacho.');
    }
  }, []);

  useEffect(() => {
    void loadTrips({ silent: true });
  }, [loadTrips]);

  // Los catálogos alimentan la corrección de tripulación de la pestaña `Viajes`
  // aunque el supervisor nunca abra un armado (E02-REQ-26).
  useEffect(() => {
    void loadCatalogs();
  }, [loadCatalogs]);

  // El despacho consume el mismo flujo que el mapa vivo: sin sondeo de treinta
  // segundos (E05-REQ-25, AD-33). Un evento de telemetría puede haber arrancado
  // o cerrado un viaje, así que refresca el tablero y la lista de viajes.
  const stream = useTelemetryStream({ enabled: Boolean(user) });
  const streamSeqRef = useRef(0);
  const streamRefreshRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    void loadBoard();
  }, [loadBoard, boardRefreshKey]);

  useEffect(() => {
    if (stream.seq === 0 || stream.seq === streamSeqRef.current) return;
    streamSeqRef.current = stream.seq;
    // Diez deltas en un ciclo son una sola recarga: el temporizador se reinicia
    // y el tablero y la lista se releen una vez con el último estado
    // (E05-REQ-25).
    if (streamRefreshRef.current !== null) clearTimeout(streamRefreshRef.current);
    streamRefreshRef.current = setTimeout(() => {
      streamRefreshRef.current = null;
      void loadBoard();
      void loadTrips({ silent: true });
      setPollTick((value) => value + 1);
    }, STREAM_REFRESH_DEBOUNCE_MS);
  }, [stream.seq, loadBoard, loadTrips]);

  // Un temporizador pendiente al desmontar no puede llamar a un componente
  // desmontado.
  useEffect(
    () => () => {
      if (streamRefreshRef.current !== null) {
        clearTimeout(streamRefreshRef.current);
        streamRefreshRef.current = null;
      }
    },
    [],
  );

  // Al volver el foco se recarga aunque el flujo no haya emitido: el contrato
  // del flujo no tiene los avisos de E02, y una cancelación solicitada se ve al
  // recargar el tablero (notas de diseño).
  useEffect(() => {
    const refresh = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void loadBoard();
      void loadTrips({ silent: true });
      setPollTick((value) => value + 1);
    };
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [loadBoard, loadTrips]);

  useEffect(() => {
    if (activeTab === 'viajes') void loadTrips({ silent: true });
  }, [activeTab, loadTrips]);

  /**
   * Abre el viaje guardado en el armado: mismas paradas, orden y salida, sin
   * reservar nada. El guardado usa `PATCH` y no `POST` (E02-REQ-23).
   */
  const handleEditTripStops = useCallback(
    (detail: TripDetail) => {
      const stops: LocalStop[] = detail.stops.map((stop) => ({
        clientId: `stop-${stop.sequence}`,
        stopType: stop.stopType,
        shipmentId: stop.shipmentIds[0] ?? null,
        shipmentIds: stop.shipmentIds,
        fuelStationId: stop.fuelStationId,
        warehouseId: stop.warehouseId,
        label: stop.label,
      }));
      setEditingTripId(detail.trip.id);
      editingTripIdRef.current = detail.trip.id;
      // El cálculo del plan no persiste: el id del viaje sirve como armado.
      setDraftId(detail.trip.id);
      setPivotShipmentId(null);
      setUnitId(detail.crew.unit.id);
      setOperatorId(detail.crew.operator.id);
      setAssistantIds(detail.crew.assistants.map((assistant) => assistant.assistantId));
      setDepartureAt(detail.trip.plannedDepartureAt);
      setOrderMode(detail.plannedRoute.orderMode);
      setLocalStops(stops);
      setPlan(null);
      setPlanStatus('idle');
      setPlanError(null);
      setExpiresAt(null);
      setExpired(false);
      setConflictNotice(null);
      setReorderNotice(null);
      setSaveError(null);
      setSavedNotice(null);
      setSelectedStopClientId(null);
      setMode('armado');
      // La vista previa se calcula en el backend y no reserva nada (E02-REQ-23).
      void applyPlan({
        draftId: detail.trip.id,
        stops,
        orderMode: detail.plannedRoute.orderMode,
        departureAtIso: detail.trip.plannedDepartureAt,
        pivotShipmentId: null,
        reserve: false,
      });
    },
    [applyPlan],
  );

  const handleSave = async (
    options: { confirmOperatorBusy?: boolean } = {},
  ): Promise<void> => {
    if (!draftId) return;
    if (!unitId || !operatorId) {
      setSaveError('Falta la unidad o el operador para guardar el viaje.');
      return;
    }
    const activeStops = localStops.filter((stop) => !stop.ownerNote);
    if (activeStops.length === 0) {
      setSaveError('Agrega al menos una parada antes de guardar el viaje.');
      return;
    }

    // Con el operador en otro viaje abierto se pide confirmación explícita
    // antes de guardar, sin modal y sin perder el armado (E02-REQ-40, D-8).
    const operatorOccupied = Boolean(availability?.operator || saveOperatorBusy);
    const confirmOperatorBusy = options.confirmOperatorBusy === true;
    if (operatorOccupied && !confirmOperatorBusy) {
      setConfirmingOperatorBusy(true);
      setSaveError(null);
      return;
    }

    setSaving(true);
    setSaveError(null);
    try {
      // Edición de un viaje guardado: misma pantalla, sin reservas, `PATCH`.
      if (editingTripId) {
        const detail = await api.updateTripStops(editingTripId, {
          departureAt,
          orderMode,
          stops: toPayload(activeStops),
        });
        const number = detail.trip.tripNumber;
        resetArmado();
        setSavedNotice(
          `Viaje ${formatTripFolio(number)} actualizado · ${
            detail.trip.stopCount
          } ${detail.trip.stopCount === 1 ? 'parada' : 'paradas'} · salida ${formatClock(
            detail.trip.plannedDepartureAt,
            APP_TIMEZONE,
          )}`,
        );
        setBoardRefreshKey((value) => value + 1);
        await Promise.all([loadShipments({ silent: true }), loadTrips({ silent: true })]);
        return;
      }
      const detail = await api.saveTrip({
        draftId,
        departureAt,
        orderMode,
        pivotShipmentId: pivotShipmentId ?? undefined,
        unitId,
        operatorId,
        assistantIds,
        confirmOperatorBusy,
        stops: toPayload(activeStops),
      });
      resetArmado();
      setSavedNotice(
        `Viaje ${formatTripFolio(detail.trip.tripNumber)} guardado · ${
          detail.trip.stopCount
        } ${detail.trip.stopCount === 1 ? 'parada' : 'paradas'} · salida ${formatClock(
          detail.trip.plannedDepartureAt,
          APP_TIMEZONE,
        )}`,
      );
      setBoardRefreshKey((value) => value + 1);
      await Promise.all([loadShipments({ silent: true }), loadTrips({ silent: true })]);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'TRIP_UNIT_BUSY') {
        // La unidad y el folio salen de `fields`, no del mensaje: así el aviso
        // no repite el nombre de la unidad (E02-REQ-38).
        setSaveUnitBusy({
          unitCode: firstField(err, 'unitCode') ?? 'elegida',
          folio: firstField(err, 'conflictTripNumber') ?? '',
        });
        // Un rechazo por unidad cierra la confirmación del operador: reenviarla
        // volvería a chocar con el mismo índice.
        setSaveOperatorBusy(null);
        setConfirmingOperatorBusy(false);
        return;
      }
      if (err instanceof ApiError && err.code === 'TRIP_OPERATOR_BUSY') {
        // La lectura de disponibilidad no lo vio (o falló): el guardado decide
        // y aquí se pide la misma confirmación explícita (E02-REQ-40).
        setSaveOperatorBusy({
          operatorName: firstField(err, 'operatorName') ?? 'El operador',
          folio: firstField(err, 'conflictTripNumber') ?? '',
        });
        setConfirmingOperatorBusy(true);
        return;
      }
      setSaveError(formatApiError(err, 'No se pudo guardar el viaje.'));
      if (err instanceof ApiError && err.code === 'DRAFT_EXPIRED') setExpired(true);
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmOperatorBusy = () => {
    void handleSave({ confirmOperatorBusy: true });
  };

  const handleCancelOperatorBusy = () => {
    setConfirmingOperatorBusy(false);
    // Al desmontarse la banda, el foco no debe caer al `body`: vuelve al botón
    // que abrió la confirmación.
    saveButtonRef.current?.focus();
  };

  const handleSelect = (shipmentId: string) => {
    setSelectedId((previous) => (previous === shipmentId ? null : shipmentId));
  };

  const handleDismissPair = (pair: SuggestedShipmentPair) => {
    setMergeError(null);
    setDismissedPairs((previous) =>
      previous.includes(pairKey(pair)) ? previous : [...previous, pairKey(pair)],
    );
  };

  const handleMergePair = async (pair: SuggestedShipmentPair) => {
    if (!isSupervisor) return;
    setMergingPairKey(pairKey(pair));
    setMergeError(null);
    try {
      const res = await api.mergeShipments(pair.aShipmentId, pair.bShipmentId);
      colorIndexByIdRef.current.delete(pair.bShipmentId);
      setSelectedId(res.shipment.id);
      await loadShipments({ silent: true });
    } catch (err) {
      setMergeError(formatApiError(err, 'No se pudieron unir los envíos.'));
    } finally {
      setMergingPairKey(null);
    }
  };

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  // ------------------------- armado: vista derivada -------------------------
  /** Hex del trazo primario resuelto para el tema vigente. */
  const centerColor = resolveCssColor('--primary', '#0B4F8A');
  /**
   * Orden de la secuencia: los envíos del plan en el orden que devolvió el
   * backend y, en su lugar, los que quedaron fuera (tomados por otro supervisor
   * o sin plan vigente). Así nada desaparece de la pantalla.
   */
  const orderedLocalStops = useMemo(() => {
    if (!plan) return localStops;
    const sequenceByClientId = new Map(
      plan.stops.map((planStop) => [planStop.clientId, planStop.sequence]),
    );
    const free = localStops
      .filter((stop) => sequenceByClientId.has(stop.clientId))
      .sort(
        (left, right) =>
          sequenceByClientId.get(left.clientId)! - sequenceByClientId.get(right.clientId)!,
      );
    if (free.length === localStops.length) return free;
    let index = 0;
    return localStops.map((stop) =>
      sequenceByClientId.has(stop.clientId) ? free[index++]! : stop,
    );
  }, [plan, localStops]);

  const sequenceViews: SequenceStopView[] = useMemo(() => {
    return orderedLocalStops.map((stop, index) => {
      const planStop = plan?.stops.find((candidate) => candidate.clientId === stop.clientId) ?? null;
      const sequence = planStop?.sequence ?? index + 1;
      if (stop.stopType !== 'entrega') {
        // Rótulo y minutos vienen del backend; aquí solo se pintan
        // (E02-REQ-31, E02-REQ-34, E02-REQ-47, E02-REQ-51).
        const title =
          planStop?.label ?? stop.label ?? SPECIAL_STOP_TITLES[stop.stopType] ?? 'Parada';
        const serviceMinutes = planStop?.serviceMinutes ?? null;
        // La gasolinera suma 0 minutos (AD-27): no se anuncia un tiempo de carga.
        const subtitle =
          stop.stopType === 'gasolinera'
            ? 'Carga de combustible'
            : serviceMinutes === null
              ? 'Parada especial'
              : `${serviceMinutes} min de ${stop.stopType === 'comida' ? 'comida' : 'carga'}`;
        return {
          clientId: stop.clientId,
          sequence,
          stopType: stop.stopType,
          title,
          subtitle,
          etaAt: planStop?.etaAt ?? null,
          color: '',
          jointDelivery: false,
          stale: expired,
          ownerNote: null,
        };
      }
      const shipment = stop.shipmentId
        ? (shipmentById.get(stop.shipmentId) ?? null)
        : null;
      const orders = shipment?.orders ?? [];
      const folios = orders.map((order) => order.erpFolio).join(' · ');
      const primary = orders[0];
      const customerLabel =
        shipment && shipment.customerCount > 1 && primary
          ? `${primary.customerNameSnapshot} +${shipment.customerCount - 1}`
          : (primary?.customerNameSnapshot ?? 'Envío');
      const orderLabel = `${shipment?.orderCount ?? 0} ${
        (shipment?.orderCount ?? 0) === 1 ? 'pedido' : 'pedidos'
      }`;
      return {
        clientId: stop.clientId,
        sequence,
        stopType: stop.stopType,
        title: customerLabel,
        subtitle: `${orderLabel} · ${folios} · ${formatDistanceKm(
          shipment?.distanceMeters ?? null,
        )}`,
        etaAt: planStop?.etaAt ?? null,
        color: stop.shipmentId ? colorFor(stop.shipmentId) : '',
        jointDelivery: shipment?.jointDelivery ?? false,
        stale: expired,
        ownerNote: stop.ownerNote ?? null,
      };
    });
  }, [orderedLocalStops, shipmentById, plan, colorFor, expired]);

  /**
   * El mapa solo dibuja paradas con pin: la comida no lleva coordenadas ni
   * marcador y no desplaza tramos ni colores (E02-REQ-34).
   */
  const planStops: PlanMapStop[] = useMemo(() => {
    const mapped: PlanMapStop[] = [];
    for (const view of sequenceViews) {
      const local = orderedLocalStops.find((stop) => stop.clientId === view.clientId);
      const planStop = plan?.stops.find((candidate) => candidate.clientId === view.clientId);
      const shipmentData =
        local?.stopType === 'entrega' && local.shipmentId
          ? (shipmentById.get(local.shipmentId) ?? null)
          : null;
      const lat = planStop?.lat ?? shipmentData?.lat ?? null;
      const lng = planStop?.lng ?? shipmentData?.lng ?? null;
      if (lat === null || lng === null) continue;
      mapped.push({
        clientId: view.clientId,
        sequence: view.sequence,
        lat,
        lng,
        // La parada especial conserva su pin pero no tiene color de envío.
        color: view.color || centerColor,
        title: view.title,
        stale: view.stale,
      });
    }
    return mapped;
  }, [sequenceViews, orderedLocalStops, shipmentById, plan, centerColor]);

  // Avisos de ocupación compuestos desde `fields` y desde la lectura de
  // disponibilidad, nunca desde el mensaje del error: así no se repiten el
  // nombre del operador ni el folio del viaje (E02-REQ-38, E02-REQ-40).
  const selectedUnit = catalogs?.units.find((unit) => unit.id === unitId) ?? null;
  const selectedOperator =
    catalogs?.operators.find((operator) => operator.id === operatorId) ?? null;

  const unitBusyNotice = saveUnitBusy
    ? `La unidad ${saveUnitBusy.unitCode} ya tiene un viaje sin cerrar${
        saveUnitBusy.folio ? ` (${saveUnitBusy.folio})` : ''
      }. Elige otra.`
    : availability?.unit
      ? `La unidad ${selectedUnit?.code ?? 'elegida'} ya tiene un viaje sin cerrar (${formatTripFolio(
          availability.unit.tripNumber,
        )}). Elige otra.`
      : null;

  const operatorBusyNotice = saveOperatorBusy
    ? saveOperatorBusy.folio
      ? `${saveOperatorBusy.operatorName} ya va en el viaje ${saveOperatorBusy.folio}.`
      : `${saveOperatorBusy.operatorName} ya va en otro viaje abierto.`
    : availability?.operator
      ? `${selectedOperator?.fullName ?? 'El operador'} ya va en el viaje ${formatTripFolio(
          availability.operator.tripNumber,
        )}.`
      : null;

  /** Hex resuelto por envío: Google Maps no acepta `var()` en el trazo. */
  const legColorByClientId = useMemo(() => {
    const map = new Map<string, string>();
    for (const stop of orderedLocalStops) {
      map.set(
        stop.clientId,
        stop.shipmentId
          ? resolvePaletteColor(colorIndexByIdRef.current.get(stop.shipmentId) ?? 0)
          : centerColor,
      );
    }
    return map;
  }, [orderedLocalStops, themeVersion, centerColor]);

  const planLegs = useMemo(() => {
    if (!plan) return [];
    // Los tramos salen del plan, no de la vista: `buildPlanMapLegs` espera un
    // nodo por parada ruteable más los dos del centro, y una parada fuera del
    // plan (tomada por otro supervisor) desplazaría la geometría recibida.
    // Solo las paradas con pin abren tramo; la comida no (E02-REQ-34).
    const routable = plan.stops.flatMap((planStop) =>
      planStop.lat === null || planStop.lng === null
        ? []
        : [{ clientId: planStop.clientId, lat: planStop.lat, lng: planStop.lng }],
    );
    return buildPlanMapLegs({
      center: mapCenter,
      stops: routable.map((stop) => ({
        ...stop,
        color: legColorByClientId.get(stop.clientId) ?? centerColor,
      })),
      legs: plan.route.legs,
      geometry: plan.route.geometry,
      centerColor,
    });
  }, [plan, legColorByClientId, mapCenter, centerColor]);

  const candidatePins = useMemo(() => {
    if (mode !== 'add') return [];
    const inTrip = new Set(localStops.map((stop) => stop.shipmentId));
    return allShipments
      .filter((shipment) => !inTrip.has(shipment.id))
      .map((shipment) => ({
        id: shipment.id,
        lat: shipment.lat,
        lng: shipment.lng,
        color: colorFor(shipment.id),
        label: shipment.orders[0]?.customerNameSnapshot ?? 'Envío',
      }));
  }, [mode, localStops, allShipments, colorFor]);

  const planTotals = plan
    ? {
        stops: plan.totals.stops,
        durationSeconds: plan.totals.durationSeconds,
        distanceMeters: plan.totals.distanceMeters,
      }
    : null;

  const pivotShipment = pivotShipmentId ? shipmentById.get(pivotShipmentId) ?? null : null;
  const useGoogleMaps = Boolean(googleMapsApiKey && !mapsFailed);
  const routeStrokeColor = resolveCssColor('--primary', '#0B4F8A');
  const pairDistanceLabel = activePair ? `${activePair.distanceMeters} m` : '30 m';
  const pairShipments = activePair
    ? allShipments.filter(
        (shipment) =>
          shipment.id === activePair.aShipmentId || shipment.id === activePair.bShipmentId,
      )
    : [];
  const hasItems = (data?.items.length ?? 0) > 0;
  const inArmado = mode !== 'list';

  return (
    <div className="flex min-h-screen flex-col bg-[var(--surface)] text-[var(--ink)] lg:h-[100dvh] lg:min-h-0 lg:overflow-hidden">
      <header className="flex h-[52px] shrink-0 items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--card)] px-4">
        <div className="flex items-center gap-2.5">
          <div className="grid h-[26px] w-[26px] place-items-center rounded-[8px] bg-[var(--primary)] text-[13px] font-extrabold text-[var(--primary-fg)]">
            G
          </div>
          <span className="text-[15px] font-bold tracking-[-0.01em]">Geokontrol</span>
          <span className="rounded-full bg-[var(--muted)] px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-[0.04em] text-[var(--ink)]">
            {user ? `${ROLE_LABELS[user.role]} · Despacho` : 'Despacho'}
          </span>
        </div>

        <div className="flex items-center gap-3 text-[12.5px] text-[var(--ink-muted)]">
          <Link
            to="/monitoreo"
            className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 font-semibold text-[var(--ink)]"
          >
            Mapa en vivo
          </Link>
          <Link
            to="/combustible"
            className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 font-semibold text-[var(--ink)]"
          >
            Combustible
          </Link>
          <Link
            to="/analisis"
            className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 font-semibold text-[var(--ink)]"
          >
            Análisis
          </Link>
          <Link
            to="/dispositivos"
            className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 font-semibold text-[var(--ink)]"
          >
            Dispositivos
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

      {!companyConfigured && (
        <div
          role="status"
          className="border-b border-[var(--border)] bg-[var(--danger-bg)] px-4 py-2 text-[13px] text-[var(--danger-fg)]"
        >
          <strong>Centro de distribución sin configurar:</strong> la vista previa de ruta está
          deshabilitada hasta que el administrador fije el pin del centro en{' '}
          <code>/admin/empresa</code>.
        </div>
      )}

      {savedNotice && (
        <div
          role="status"
          data-testid="dispatch-saved-notice"
          className="flex items-center gap-2 border-b border-[var(--border)] bg-[var(--ok-bg)] px-4 py-2 text-[12.5px] text-[var(--ok-fg)]"
        >
          <span>{savedNotice}</span>
          <span className="flex-1" />
          <button
            type="button"
            onClick={() => setSavedNotice(null)}
            className="gk-focus cursor-pointer rounded-[8px] border border-[var(--ok-fg)] bg-[var(--card)] px-2 py-0.5 text-[11.5px] font-semibold text-[var(--ok-fg)]"
          >
            Cerrar aviso
          </button>
        </div>
      )}

      <BoardStrip
        board={board}
        readOnly={!isSupervisor}
        timeZone={APP_TIMEZONE}
        error={boardError}
        streamNotice={
          stream.status === 'reconectando' ||
          stream.status === 'no_disponible' ||
          stream.status === 'finalizado'
            ? stream.message
            : null
        }
        // Solo `no_disponible` se puede reintentar: una sesión terminada manda
        // al login y `reconectando` se recupera solo.
        onRetryStream={stream.status === 'no_disponible' ? stream.retry : undefined}
        onRetry={() => void loadBoard()}
        onOpenTrip={(tripId) => {
          setActiveTab('viajes');
          setSelectedTripId(tripId);
        }}
        onAttend={(tripId) => {
          setActiveTab('viajes');
          setSelectedTripId(tripId);
        }}
      />

      <main className="grid flex-1 grid-cols-1 lg:min-h-0 lg:grid-cols-[40fr_60fr] lg:overflow-hidden">
        <section className="flex min-w-0 flex-col border-b border-[var(--border)] bg-[var(--surface)] lg:min-h-0 lg:overflow-hidden lg:border-b-0 lg:border-r">
          {mode === 'armado' ? (
            <ArmadoPanel
              pivotTitle={pivotShipment?.orders[0]?.customerNameSnapshot ?? null}
              pivotFolio={pivotShipment?.orders.map((order) => order.erpFolio).join(' · ') ?? null}
              departureAt={departureAt}
              departureValue={formatClock(departureAt, APP_TIMEZONE)}
              returnLabel={plan ? formatClock(plan.returnAt, APP_TIMEZONE) : null}
              timeZone={APP_TIMEZONE}
              orderMode={orderMode}
              stops={sequenceViews}
              totals={planTotals}
              planLoading={planStatus === 'loading'}
              planError={planError}
              saving={saving}
              saveError={saveError}
              expired={expired}
              expiresAt={expiresAt}
              editing={Boolean(editingTripId)}
              conflictNotice={conflictNotice}
              reorderNotice={reorderNotice}
              catalogs={catalogs}
              specialPicker={specialPicker}
              unitId={unitId}
              operatorId={operatorId}
              assistantIds={assistantIds}
              unitBusyNotice={unitBusyNotice}
              operatorBusyNotice={operatorBusyNotice}
              confirmingOperatorBusy={confirmingOperatorBusy}
              saveButtonRef={saveButtonRef}
              selectedClientId={selectedStopClientId}
              onDepartureChange={handleDepartureChange}
              onExpire={handleExpire}
              onRetake={handleRetake}
              onDiscard={() => void handleDiscard()}
              onSave={() => void handleSave()}
              onAddShipments={() => setMode('add')}
              onAddFuelStation={handleAddFuelStation}
              onAddWarehouse={handleAddWarehouse}
              onAddMeal={handleAddMeal}
              onPickSpecial={handlePickSpecial}
              onCloseSpecialPicker={() => setSpecialPicker(null)}
              onMove={handleMoveStop}
              onReorder={handleReorderStop}
              onRemove={handleRemoveStop}
              onSelectStop={setSelectedStopClientId}
              onUnitChange={handleUnitChange}
              onOperatorChange={handleOperatorChange}
              onAssistantToggle={handleAssistantToggle}
              onConfirmOperatorBusy={handleConfirmOperatorBusy}
              onCancelOperatorBusy={handleCancelOperatorBusy}
            />
          ) : (
            <>
              <div className="flex shrink-0 items-end justify-between gap-2 border-b border-[var(--border)] bg-[var(--card)] px-3 pt-2">
                <div role="tablist" aria-label="Vistas del despacho" className="flex gap-1.5">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === 'envios'}
                    onClick={() => setActiveTab('envios')}
                    className={`gk-focus inline-flex cursor-pointer items-center gap-1.5 border-b-2 px-2.5 pb-2 text-[13px] font-semibold ${
                      activeTab === 'envios'
                        ? 'border-[var(--primary)] text-[var(--primary)]'
                        : 'border-transparent text-[var(--ink-muted)]'
                    }`}
                  >
                    <span>Envíos</span>
                    <span
                      data-testid="dispatch-today-count"
                      className="tnum rounded-full bg-[var(--muted)] px-2 py-0.5 text-[11px] font-bold text-[var(--ink)]"
                    >
                      {data?.counts.today ?? 0}
                    </span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === 'viajes'}
                    onClick={() => setActiveTab('viajes')}
                    className={`gk-focus inline-flex cursor-pointer items-center gap-1.5 border-b-2 px-2.5 pb-2 text-[13px] font-semibold ${
                      activeTab === 'viajes'
                        ? 'border-[var(--primary)] text-[var(--primary)]'
                        : 'border-transparent text-[var(--ink-muted)]'
                    }`}
                  >
                    <span>Viajes</span>
                    <span
                      data-testid="dispatch-trips-count"
                      className="tnum rounded-full bg-[var(--muted)] px-2 py-0.5 text-[11px] font-bold text-[var(--ink)]"
                    >
                      {trips?.counts.total ?? 0}
                    </span>
                  </button>
                </div>
                <div className="pb-2 text-[11px] text-[var(--ink-muted)]">
                  <h1 className="m-0 text-[13px] font-bold tracking-[-0.01em] text-[var(--ink)]">
                    {mode === 'add' ? 'Agregando envíos' : 'Despacho'}
                  </h1>
                  <span>
                    {mode === 'add'
                      ? `${localStops.length} en el viaje`
                      : 'Agrupación y asignación de envíos'}
                  </span>
                </div>
              </div>

              {activeTab === 'viajes' ? (
                <TripsPanel
                  trips={trips}
                  loading={tripsLoading}
                  error={tripsError}
                  selectedTripId={selectedTripId}
                  onSelect={setSelectedTripId}
                  onReload={() => void loadTrips()}
                  onReloadCatalogs={() => void loadCatalogs()}
                  onEditStops={handleEditTripStops}
                  onChanged={() => {
                    void loadTrips({ silent: true });
                    void loadShipments({ silent: true });
                    setBoardRefreshKey((value) => value + 1);
                  }}
                  readOnly={!isSupervisor}
                  pendingCancellations={board?.pendingCancellations ?? []}
                  catalogs={catalogs}
                  timeZone={APP_TIMEZONE}
                  serverTime={board?.serverTime ?? null}
                  refreshKey={pollTick}
                  onDetail={setVisibleTrip}
                />
              ) : (
              <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-auto p-3">
                {mode === 'add' && (
                  <div className="flex items-center gap-2 rounded-[8px] border border-[var(--border)] bg-[var(--card)] p-2 text-[11.5px] text-[var(--ink-muted)]">
                    <span className="flex-1">
                      Cada alta reserva el envío a tu nombre hasta guardar, salir o vencer el
                      plazo.
                    </span>
                    <button
                      type="button"
                      onClick={() => setMode('armado')}
                      className="gk-focus cursor-pointer rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 font-semibold text-[var(--ink)]"
                    >
                      Volver al armado
                    </button>
                  </div>
                )}

                {mode === 'add' ? (
                  <section data-testid="add-shipments" aria-label="Envíos disponibles" className="flex flex-col gap-1.5">
                    {allShipments.map((shipment) => {
                      const inTrip = localStops.some((stop) => stop.shipmentId === shipment.id);
                      const reservedByOther =
                        shipment.reservation && !shipment.reservation.mine
                          ? shipment.reservation
                          : null;
                      const label =
                        shipment.orders[0]?.customerNameSnapshot ?? 'Envío';
                      return (
                        <button
                          key={shipment.id}
                          type="button"
                          data-testid={`add-shipment-${shipment.id}`}
                          disabled={inTrip || Boolean(reservedByOther)}
                          onClick={() => handleAddShipment(shipment)}
                          className={`grid w-full grid-cols-[14px_1fr_auto] items-center gap-2.5 rounded-[8px] border p-2 text-left ${
                            reservedByOther
                              ? 'border-[var(--border)] bg-[var(--muted)] opacity-60'
                              : 'border-[var(--border)] bg-[var(--card)] hover:border-[var(--primary)]'
                          } gk-focus cursor-pointer disabled:cursor-not-allowed`}
                        >
                          <span
                            className="h-[11px] w-[11px] rounded-full"
                            style={{ backgroundColor: colorFor(shipment.id) }}
                          />
                          <span className="min-w-0">
                            <span className="block truncate text-[12.5px] font-semibold">
                              {label}{' '}
                              <span className="font-mono text-[11.5px] text-[var(--ink-muted)]">
                                {shipment.orders.map((order) => order.erpFolio).join(' · ')}
                              </span>
                            </span>
                            <span className="block truncate text-[11px] text-[var(--ink-muted)]">
                              {reservedByOther
                                ? `Reservado por ${reservedByOther.supervisorName} desde ${formatClock(
                                    reservedByOther.reservedAt,
                                    APP_TIMEZONE,
                                  )}`
                                : `${formatDistanceKm(shipment.distanceMeters)} · ${
                                    shipment.orderCount
                                  } ${shipment.orderCount === 1 ? 'pedido' : 'pedidos'}`}
                            </span>
                          </span>
                          <span className="rounded-full border border-[var(--border)] px-2 py-[1px] text-[10.5px] font-semibold text-[var(--ink-muted)]">
                            {inTrip ? 'en el viaje' : reservedByOther ? 'reservado' : '＋ agregar'}
                          </span>
                        </button>
                      );
                    })}
                  </section>
                ) : (
                  <>
                    {loading && (
                      <div data-testid="dispatch-loading" className="flex flex-col gap-2">
                        {[0, 1, 2].map((key) => (
                          <div
                            key={key}
                            className="h-[52px] animate-pulse rounded-[8px] border border-[var(--border)] bg-[var(--muted)]"
                          />
                        ))}
                      </div>
                    )}

                    {!loading && error && (
                      <div
                        role="alert"
                        className="rounded-[8px] border border-[var(--border)] bg-[var(--danger-bg)] p-3 text-[12.5px] text-[var(--danger-fg)]"
                      >
                        <p className="m-0">{error}</p>
                        <button
                          type="button"
                          onClick={() => void loadShipments()}
                          className="gk-focus mt-2 cursor-pointer rounded-[8px] border border-[var(--danger-fg)] bg-[var(--card)] px-2.5 py-1 text-[12px] font-semibold text-[var(--danger-fg)]"
                        >
                          Reintentar
                        </button>
                      </div>
                    )}

                    {!loading && !error && activePair && (
                      <div
                        role="group"
                        aria-label="Sugerencia de unión"
                        data-testid="merge-suggestion"
                        className="rounded-[8px] border border-[var(--warn-bg)] bg-[var(--warn-bg)] p-2.5 text-[var(--warn-fg)]"
                      >
                        <b className="block text-[12.5px]">
                          {pairShipments.length === 2 ? '2 pines a' : 'Pines a'} {pairDistanceLabel}
                        </b>
                        <p className="m-0 mt-0.5 text-[11.5px]">
                          {pairShipments.map((shipment) => shipment.orders[0]?.deliveryAddressSnapshot).filter(Boolean).join(' y ')}{' '}
                          · mismo acceso, distinto cliente. No se agrupan sin tu confirmación.
                        </p>
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {isSupervisor && (
                            <button
                              type="button"
                              onClick={() => void handleMergePair(activePair)}
                              disabled={mergingPairKey !== null}
                              className="gk-focus cursor-pointer rounded-[8px] border border-[var(--warn-fg)] bg-[var(--card)] px-2.5 py-1 text-[12px] font-semibold text-[var(--warn-fg)] disabled:cursor-not-allowed disabled:opacity-60"
                            >
                              {mergingPairKey !== null ? 'Uniendo…' : 'Unir en una parada'}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleDismissPair(activePair)}
                            className="gk-focus cursor-pointer rounded-[8px] border border-[var(--warn-fg)] bg-[var(--card)] px-2.5 py-1 text-[12px] font-semibold text-[var(--warn-fg)]"
                          >
                            Mantener separados
                          </button>
                        </div>
                        {mergeError && (
                          <p role="alert" className="m-0 mt-1.5 text-[11.5px] font-semibold">
                            {mergeError}
                          </p>
                        )}
                      </div>
                    )}

                    {!loading && !error && !hasItems && (
                      <div
                        data-testid="dispatch-empty"
                        className="rounded-[8px] border border-[var(--border)] bg-[var(--card)] p-3 text-[12.5px] text-[var(--ink-muted)]"
                      >
                        <p className="m-0">
                          No hay pedidos capturados pendientes de despacho para hoy.
                        </p>
                        {(data?.counts.overdue ?? 0) > 0 && (
                          <button
                            type="button"
                            onClick={() => setOverdueOpen(true)}
                            className="gk-focus mt-2 cursor-pointer rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[12px] font-semibold text-[var(--primary)]"
                          >
                            Ver atrasados
                          </button>
                        )}
                      </div>
                    )}

                    {!loading && !error && todayShipments.length > 0 && (
                      <section aria-label="Envíos de hoy" className="flex flex-col gap-1.5">
                        <h2 className="m-0 text-[10.5px] font-bold uppercase tracking-[0.04em] text-[var(--ink-muted)]">
                          Hoy
                        </h2>
                        {todayShipments.map((shipment) => (
                          <React.Fragment key={shipment.id}>
                            <ShipmentRow
                              shipment={shipment}
                              selected={shipment.id === selectedId}
                              color={colorFor(shipment.id)}
                              isNearby={nearbyShipmentIds.has(shipment.id)}
                              onSelect={() => handleSelect(shipment.id)}
                            />
                            {shipment.id === selectedId && shipment.customerCount > 1 && (
                              <ShipmentCustomerDetail shipment={shipment} />
                            )}
                          </React.Fragment>
                        ))}
                      </section>
                    )}

                    {!loading && !error && upcomingShipments.length > 0 && (
                      <section aria-label="Envíos próximos" className="flex flex-col gap-1.5">
                        <h2 className="m-0 text-[10.5px] font-bold uppercase tracking-[0.04em] text-[var(--ink-muted)]">
                          Próximos
                        </h2>
                        {upcomingShipments.map((shipment) => (
                          <React.Fragment key={shipment.id}>
                            <ShipmentRow
                              shipment={shipment}
                              selected={shipment.id === selectedId}
                              color={colorFor(shipment.id)}
                              isNearby={nearbyShipmentIds.has(shipment.id)}
                              showDeliveryDate
                              onSelect={() => handleSelect(shipment.id)}
                            />
                            {shipment.id === selectedId && shipment.customerCount > 1 && (
                              <ShipmentCustomerDetail shipment={shipment} />
                            )}
                          </React.Fragment>
                        ))}
                        <p className="m-0 text-[11px] text-[var(--ink-muted)]">
                          Puedes adelantar los envíos de fechas futuras.
                        </p>
                      </section>
                    )}

                    {!loading && !error && (data?.counts.overdue ?? 0) > 0 && (
                      <section aria-label="Envíos atrasados" className="mt-1">
                        <button
                          type="button"
                          aria-expanded={overdueOpen}
                          onClick={() => setOverdueOpen((previous) => !previous)}
                          className="gk-focus flex w-full cursor-pointer items-center justify-between rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1.5 text-[12px] font-semibold text-[var(--ink)]"
                        >
                          <span>Atrasados</span>
                          <span className="tnum rounded-full bg-[var(--warn-bg)] px-2 py-0.5 text-[11px] font-bold text-[var(--warn-fg)]">
                            {data?.counts.overdue ?? 0}
                          </span>
                        </button>
                        {overdueOpen && (
                          <div data-testid="overdue-list" className="mt-1.5 flex flex-col gap-1.5">
                            {(data?.overdue ?? []).map((shipment) => (
                              <React.Fragment key={shipment.id}>
                                <ShipmentRow
                                  shipment={shipment}
                                  selected={shipment.id === selectedId}
                                  color={colorFor(shipment.id)}
                                  isNearby={nearbyShipmentIds.has(shipment.id)}
                                  showDeliveryDate
                                  onSelect={() => handleSelect(shipment.id)}
                                />
                                {shipment.id === selectedId && shipment.customerCount > 1 && (
                                  <ShipmentCustomerDetail shipment={shipment} />
                                )}
                              </React.Fragment>
                            ))}
                          </div>
                        )}
                      </section>
                    )}
                  </>
                )}
              </div>
              )}

              <div className="flex shrink-0 items-center gap-2 border-t border-[var(--border)] bg-[var(--card)] px-3 py-2 text-[11.5px] text-[var(--ink-muted)]">
                <span className="tnum">
                  {activeTab === 'viajes'
                    ? `${trips?.counts.total ?? 0} viajes del día`
                    : `${data?.counts.today ?? 0} de hoy · ${data?.counts.upcoming ?? 0} próximos · ${
                        data?.counts.overdue ?? 0
                      } atrasados`}
                </span>
                <span className="flex-1" />
                {activeTab === 'envios' &&
                  mode === 'list' &&
                  isSupervisor &&
                  companyConfigured &&
                  selected && (
                    <button
                      type="button"
                      onClick={handleStartArmado}
                      className="gk-focus cursor-pointer rounded-[8px] border border-[var(--primary)] bg-[var(--primary)] px-2.5 py-1 text-[11.5px] font-semibold text-[var(--primary-fg)]"
                    >
                      Armar viaje
                    </button>
                  )}
                {activeTab === 'envios' && mode === 'list' && isSupervisor && companyConfigured && (
                  <button
                    type="button"
                    data-testid="start-fuel-only"
                    onClick={handleStartSpecialArmado}
                    className="gk-focus cursor-pointer rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[11.5px] font-semibold text-[var(--ink)]"
                  >
                    ＋ Viaje solo de carga
                  </button>
                )}
                <button
                  type="button"
                  onClick={() =>
                    activeTab === 'viajes'
                      ? void loadTrips({ silent: true })
                      : void loadShipments({ silent: true })
                  }
                  className="gk-focus cursor-pointer rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-[11.5px] font-semibold text-[var(--ink)]"
                >
                  Actualizar
                </button>
              </div>
            </>
          )}
        </section>

        <section className="relative flex min-h-[420px] min-w-0 flex-col bg-[var(--map-bg)] lg:min-h-0">
          <span className="pointer-events-none absolute left-3 top-3 z-10 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2 py-1 text-[10.5px] font-bold uppercase tracking-[0.06em] text-[var(--ink-muted)]">
            {activeTab === 'viajes'
              ? 'Mapa · viaje seleccionado'
              : inArmado
                ? 'Mapa · ruta planeada del viaje'
                : 'Mapa · ruta del envío seleccionado'}
          </span>

          {activeTab === 'viajes' && !inArmado ? (
            visibleTrip ? (
              <PlanMap
                center={visibleTrip.departureCenter}
                stops={visibleTrip.stops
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
                  visibleTrip.plannedRoute.geometry.length >= 2
                    ? [{ color: 'var(--primary)', path: visibleTrip.plannedRoute.geometry }]
                    : []
                }
                candidates={[]}
                selectedClientId={null}
                onSelectStop={() => undefined}
                useGoogleMaps={useGoogleMaps}
                googleMapsApiKey={googleMapsApiKey}
                onMapsError={() => setMapsFailed(true)}
              />
            ) : (
              <div className="flex flex-1 items-center justify-center p-6 text-center text-[12.5px] text-[var(--ink-muted)]">
                Elige un viaje para ver su ruta planeada. La posición viva de la unidad llega con
                E05.
              </div>
            )
          ) : inArmado ? (
            <PlanMap
              center={mapCenter}
              stops={planStops}
              legs={planLegs}
              candidates={candidatePins}
              selectedClientId={selectedStopClientId}
              onSelectStop={setSelectedStopClientId}
              useGoogleMaps={useGoogleMaps}
              googleMapsApiKey={googleMapsApiKey}
              onMapsError={() => setMapsFailed(true)}
            />
          ) : useGoogleMaps ? (
            <MapErrorBoundary onError={() => setMapsFailed(true)}>
              <APIProvider
                apiKey={googleMapsApiKey}
                libraries={['marker']}
                onError={() => setMapsFailed(true)}
              >
                <GoogleMap
                  key={`${mapCenter.lat},${mapCenter.lng}`}
                  defaultCenter={mapCenter}
                  defaultZoom={11}
                  mapId="geokontrol-despacho"
                  gestureHandling="greedy"
                  className="h-full min-h-[420px] w-full flex-1 lg:min-h-0"
                >
                  <AdvancedMarker position={mapCenter} title="Centro de distribución" />
                  {allShipments.map((shipment) => {
                    const isSelected = shipment.id === selectedId;
                    const color = colorFor(shipment.id);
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
                  {route?.geometry && route.geometry.length >= 2 && (
                    <Polyline
                      path={route.geometry}
                      strokeColor={routeStrokeColor}
                      strokeOpacity={0.9}
                      strokeWeight={4}
                    />
                  )}
                  <DispatchMapFitter center={mapCenter} selected={selected} route={route} />
                </GoogleMap>
              </APIProvider>
            </MapErrorBoundary>
          ) : (
            <DispatchFallbackMap
              center={mapCenter}
              shipments={allShipments}
              selectedId={selectedId}
              route={route}
              colorFor={colorFor}
            />
          )}

          <div className="pointer-events-none absolute bottom-3 left-3 z-10 max-w-[62%] rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-2 text-[11.5px] text-[var(--ink-muted)]">
            {inArmado ? (
              planError ? (
                <span role="alert">{planError}</span>
              ) : planStatus === 'loading' ? (
                <span>Calculando ruta…</span>
              ) : plan ? (
                <span>
                  <b className="text-[var(--ink)]">
                    <span className="tnum">{formatDuration(plan.totals.durationSeconds)}</span> ·{' '}
                    <span className="tnum">{formatDistanceKm(plan.totals.distanceMeters)}</span>
                  </b>{' '}
                  · el mapa solo dibuja la ruta planeada
                </span>
              ) : (
                <span>Agrega paradas para ver la ruta planeada.</span>
              )
            ) : !companyConfigured ? (
              <span>Fija el centro de distribución para ver la ruta del envío.</span>
            ) : routeLoading ? (
              <span>Calculando ruta…</span>
            ) : routeError ? (
              <span role="alert">{routeError}</span>
            ) : route && route.outcome === 'ruta_disponible' ? (
              <span>
                <b className="text-[var(--ink)]">
                  <span className="tnum">{formatEtaMinutes(route.durationSeconds)}</span> ·{' '}
                  <span className="tnum">{formatDistanceKm(route.distanceMeters)}</span>
                </b>{' '}
                desde el centro de distribución
              </span>
            ) : route && route.outcome === 'fuera_de_cobertura' ? (
              <span>El pin queda fuera de cobertura: sin ruta.</span>
            ) : route && route.outcome === 'ruteo_no_disponible' ? (
              <span>Ruteo no disponible: el servicio interno no respondió.</span>
            ) : selected ? (
              <span>El mapa no decide nada: solo dibuja la ruta que calculó el backend.</span>
            ) : (
              <span>Selecciona un envío para dibujar su ruta.</span>
            )}
          </div>

          {selected && !inArmado && (
            <div
              data-testid="selected-shipment-summary"
              className="pointer-events-none absolute right-3 top-3 z-10 max-w-[240px] rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-2 text-[11.5px]"
            >
              <b className="block text-[12.5px]">
                {selected.orders[0]?.customerNameSnapshot ?? 'Envío'}
              </b>
              <span className="text-[var(--ink-muted)]">
                {selected.orderCount} {selected.orderCount === 1 ? 'pedido' : 'pedidos'} ·{' '}
                {selected.customerCount}{' '}
                {selected.customerCount === 1 ? 'cliente' : 'clientes'}
              </span>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
