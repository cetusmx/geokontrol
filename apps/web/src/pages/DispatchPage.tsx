import React, {
  Component,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useNavigate } from 'react-router-dom';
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
  getTodayInTimezone,
  type DispatchShipment,
  type DispatchShipmentRouteResponse,
  type ListDispatchShipmentsResponse,
  type ShipmentOrderRef,
  type SuggestedShipmentPair,
} from '@geokontrol/core';
import { api, formatApiError } from '../lib/api.js';
import { useAuth } from '../auth/AuthContext.js';
import { ThemeToggle } from '../components/ThemeToggle.js';

interface LatLng {
  lat: number;
  lng: number;
}

const APP_TIMEZONE =
  (import.meta.env.VITE_APP_TIMEZONE as string | undefined) || 'America/Mexico_City';

/** Paleta fija de seis colores; el color no se persiste ni se liga al cliente. */
const PALETTE_SIZE = 6;

function paletteColor(index: number): string {
  return `var(--c${(index % PALETTE_SIZE) + 1})`;
}

function getDefaultCenter(): LatLng {
  const rawLat = Number(import.meta.env.VITE_DEFAULT_MAP_CENTER_LAT ?? 21.1219);
  const rawLng = Number(import.meta.env.VITE_DEFAULT_MAP_CENTER_LNG ?? -101.6824);
  return {
    lat: Number.isFinite(rawLat) ? rawLat : 21.1219,
    lng: Number.isFinite(rawLng) ? rawLng : -101.6824,
  };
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
 * Resuelve un token de `tokens.css` en el tema vigente (día o noche) y cae al
 * literal cuando no hay hoja de estilos disponible, como en las pruebas.
 */
function resolveCssColor(variable: string, fallback: string): string {
  if (typeof window === 'undefined' || !window.getComputedStyle) {
    return fallback;
  }
  const value = window
    .getComputedStyle(window.document.documentElement)
    .getPropertyValue(variable)
    .trim();
  return value.length > 0 ? value : fallback;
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

class MapErrorBoundary extends Component<
  { onError: () => void; children: React.ReactNode },
  { hasError: boolean }
> {
  constructor(props: { onError: () => void; children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  override componentDidCatch(): void {
    this.props.onError();
  }

  override render() {
    if (this.state.hasError) {
      return null;
    }
    return this.props.children;
  }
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
  // Encuadre calculado con lo que hay en pantalla: centro, pines del día y la
  // polilínea ya calculada. Sin esto, los pines de un radio de ~100 km caen en
  // el borde y el mapa de respaldo no muestra nada útil.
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

  const listSeqRef = useRef(0);
  const listAbortRef = useRef<AbortController | null>(null);
  const routeSeqRef = useRef(0);
  const routeAbortRef = useRef<AbortController | null>(null);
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
  // ya calculó (INV-11) y nunca escribe nada (INV-10).
  useEffect(() => {
    if (!selectedId || !companyConfigured) {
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
  }, [selectedId, companyConfigured]);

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
      // El conservado mantiene su color; el absorbido lo libera.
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

  const useGoogleMaps = Boolean(googleMapsApiKey && !mapsFailed);
  // El trazo resuelve el token del tema vigente (día o noche), con literal de respaldo.
  const routeStrokeColor = resolveCssColor('--primary', '#0B4F8A');
  const pairDistanceLabel = activePair ? `${activePair.distanceMeters} m` : '30 m';
  const pairShipments = activePair
    ? allShipments.filter(
        (shipment) =>
          shipment.id === activePair.aShipmentId || shipment.id === activePair.bShipmentId,
      )
    : [];
  const hasItems = (data?.items.length ?? 0) > 0;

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

      <main className="grid flex-1 grid-cols-1 lg:min-h-0 lg:grid-cols-[40fr_60fr] lg:overflow-hidden">
        <section className="flex min-w-0 flex-col border-b border-[var(--border)] bg-[var(--surface)] lg:min-h-0 lg:overflow-hidden lg:border-b-0 lg:border-r">
          <div className="flex shrink-0 items-end justify-between gap-2 border-b border-[var(--border)] bg-[var(--card)] px-3 pt-2">
            <div role="tablist" aria-label="Vistas del despacho" className="flex gap-1.5">
              <button
                type="button"
                role="tab"
                aria-selected="true"
                className="gk-focus inline-flex cursor-pointer items-center gap-1.5 border-b-2 border-[var(--primary)] px-2.5 pb-2 text-[13px] font-semibold text-[var(--primary)]"
              >
                <span>Envíos</span>
                <span
                  data-testid="dispatch-today-count"
                  className="tnum rounded-full bg-[var(--muted)] px-2 py-0.5 text-[11px] font-bold text-[var(--ink)]"
                >
                  {data?.counts.today ?? 0}
                </span>
              </button>
            </div>
            <div className="pb-2 text-[11px] text-[var(--ink-muted)]">
              <h1 className="m-0 text-[13px] font-bold tracking-[-0.01em] text-[var(--ink)]">
                Despacho
              </h1>
              <span>Agrupación y asignación de envíos</span>
            </div>
          </div>

          <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-auto p-3">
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
          </div>

          <div className="flex shrink-0 items-center gap-2 border-t border-[var(--border)] bg-[var(--card)] px-3 py-2 text-[11.5px] text-[var(--ink-muted)]">
            <span className="tnum">
              {data?.counts.today ?? 0} de hoy · {data?.counts.upcoming ?? 0} próximos ·{' '}
              {data?.counts.overdue ?? 0} atrasados
            </span>
            <span className="flex-1" />
            <button
              type="button"
              onClick={() => void loadShipments({ silent: true })}
              className="gk-focus cursor-pointer rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-[11.5px] font-semibold text-[var(--ink)]"
            >
              Actualizar
            </button>
          </div>
        </section>

        <section className="relative flex min-h-[420px] min-w-0 flex-col bg-[var(--map-bg)] lg:min-h-0">
          <span className="pointer-events-none absolute left-3 top-3 z-10 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2 py-1 text-[10.5px] font-bold uppercase tracking-[0.06em] text-[var(--ink-muted)]">
            Mapa · ruta del envío seleccionado
          </span>

          {useGoogleMaps ? (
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
            {!companyConfigured ? (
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

          {selected && (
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
