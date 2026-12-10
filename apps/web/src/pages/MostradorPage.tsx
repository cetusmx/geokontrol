import React, {
  Component,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type MouseEvent,
} from 'react';
import { useNavigate } from 'react-router-dom';
import {
  APIProvider,
  AdvancedMarker,
  Map,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  ERROR_CODES,
  getTodayInTimezone,
  type ActiveTodayOrder,
  type AuthUser,
  type CustomerSearchItem,
  type DeliveryPoint,
  type OrderAuditEvent,
  type OrderAuditEventType,
  type OrderDetail,
  type OrderStatus,
  type OrderSummary,
  type PatchOrderRequest,
  type ValidatePinResponse,
} from '@geokontrol/core';
import { ApiError, api, formatApiError } from '../lib/api.js';
import { useAuth } from '../auth/AuthContext.js';
import { ThemeToggle } from '../components/ThemeToggle.js';

interface LatLng {
  lat: number;
  lng: number;
}

const APP_TIMEZONE =
  (import.meta.env.VITE_APP_TIMEZONE as string | undefined) || 'America/Mexico_City';

const INVALID_VALIDATION_CODES = new Set<string>([
  ERROR_CODES.VALIDATION_ALREADY_USED,
  ERROR_CODES.VALIDATION_NOT_FOUND,
  ERROR_CODES.VALIDATION_NOT_ROUTABLE,
  ERROR_CODES.VALIDATION_COORDS_MISMATCH,
]);

function getDefaultCenter(): LatLng {
  const rawLat = Number(import.meta.env.VITE_DEFAULT_MAP_CENTER_LAT ?? 21.1219);
  const rawLng = Number(import.meta.env.VITE_DEFAULT_MAP_CENTER_LNG ?? -101.6824);
  return {
    lat: Number.isFinite(rawLat) ? rawLat : 21.1219,
    lng: Number.isFinite(rawLng) ? rawLng : -101.6824,
  };
}

function formatEtaMinutes(seconds: number): string {
  const mins = Math.max(1, Math.round(seconds / 60));
  return `${mins} min`;
}

function formatDistanceKm(meters: number): string {
  return `${(meters / 1000).toFixed(1)} km`;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function formatTimeInTimezone(iso: string, timeZone: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('es-MX', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

function formatOrderStatusLabel(status: OrderStatus): string {
  switch (status) {
    case 'asignado':
      return 'Asignado';
    case 'cancelacion_solicitada':
      return 'Cancelación solicitada';
    case 'cancelado':
      return 'Cancelado';
    case 'capturado':
    default:
      return 'Capturado';
  }
}

function getOrderStatusPillClass(status: OrderStatus): string {
  switch (status) {
    case 'capturado':
      return 'bg-[var(--ok-bg)] text-[var(--ok-fg)]';
    case 'asignado':
    case 'cancelacion_solicitada':
      return 'bg-[var(--warn-bg)] text-[var(--warn-fg)]';
    case 'cancelado':
    default:
      return 'bg-[var(--muted)] text-[var(--ink)]';
  }
}

function formatAuditEventLabel(eventType: OrderAuditEventType): string {
  switch (eventType) {
    case 'created':
      return 'Pedido capturado';
    case 'edited':
      return 'Datos actualizados';
    case 'direct_cancelled':
      return 'Cancelación directa en mostrador';
    case 'cancellation_requested':
      return 'Solicitud de cancelación enviada';
    case 'assigned':
      return 'Asignado a reparto';
    case 'assignment_cancelled':
      return 'Asignación anulada';
  }
}

function formatActorLabel(actorId: string | null, currentUser: AuthUser | null): string {
  if (!actorId) return 'desconocido';
  if (currentUser && currentUser.id === actorId) {
    return currentUser.username;
  }
  return `usuario #${actorId.slice(-6)}`;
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

interface PlaceSelectEvent extends Event {
  placePrediction?: {
    toPlace: () => {
      fetchFields: (opts: { fields: string[] }) => Promise<{
        place: {
          location?: { lat: () => number; lng: () => number } | null;
          formattedAddress?: string | null;
        };
      }>;
    };
  };
}

function PlacesSearchControl({
  biasCenter,
  disabled,
  onSelectPlace,
}: {
  biasCenter: LatLng;
  disabled: boolean;
  onSelectPlace: (place: { lat: number; lng: number; formattedAddress: string | null }) => void;
}) {
  const coreLib = useMapsLibrary('core');
  const placesLib = useMapsLibrary('places');
  const containerRef = useRef<HTMLDivElement | null>(null);
  const onSelectRef = useRef(onSelectPlace);
  onSelectRef.current = onSelectPlace;

  useEffect(() => {
    const container = containerRef.current;
    if (!placesLib || !container || disabled) return;

    const deltaLat = 100 / 111.32;
    const cosLat = Math.max(Math.cos((biasCenter.lat * Math.PI) / 180), 0.1);
    const deltaLng = 100 / (111.32 * cosLat);

    const sw = {
      lat: Math.max(-85, biasCenter.lat - deltaLat),
      lng: biasCenter.lng - deltaLng,
    };
    const ne = {
      lat: Math.min(85, biasCenter.lat + deltaLat),
      lng: biasCenter.lng + deltaLng,
    };

    const LatLngBoundsCtor = (
      coreLib as unknown as {
        LatLngBounds?: new (sw: LatLng, ne: LatLng) => unknown;
      } | null
    )?.LatLngBounds;

    const locationBias = LatLngBoundsCtor
      ? new LatLngBoundsCtor(sw, ne)
      : { south: sw.lat, west: sw.lng, north: ne.lat, east: ne.lng };

    const PlaceAutocompleteCtor = (
      placesLib as unknown as {
        PlaceAutocompleteElement?: new (opts?: {
          includedRegionCodes?: string[];
          locationBias?: unknown;
        }) => HTMLElement;
      }
    ).PlaceAutocompleteElement;

    if (!PlaceAutocompleteCtor) return;

    const autocomplete = new PlaceAutocompleteCtor({
      includedRegionCodes: ['mx'],
      locationBias,
    });
    autocomplete.setAttribute('aria-label', 'Buscar domicilio en Google Places');
    autocomplete.className = 'w-full min-w-[220px] max-w-[360px]';

    const handleSelect = async (rawEvent: Event) => {
      const event = rawEvent as PlaceSelectEvent;
      const prediction = event.placePrediction;
      if (!prediction) return;
      try {
        const placeObj = prediction.toPlace();
        const result = await placeObj.fetchFields({
          fields: ['location', 'formattedAddress'],
        });
        const location = result?.place?.location;
        if (!location) return;
        const lat = location.lat();
        const lng = location.lng();
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
        onSelectRef.current({
          lat,
          lng,
          formattedAddress: result.place.formattedAddress ?? null,
        });
      } catch {
        // Ignore transient Places lookup error; manual map click remains active.
      }
    };

    autocomplete.addEventListener('gmp-select', handleSelect);
    container.innerHTML = '';
    container.appendChild(autocomplete);

    return () => {
      autocomplete.removeEventListener('gmp-select', handleSelect);
      container.innerHTML = '';
    };
  }, [coreLib, placesLib, biasCenter.lat, biasCenter.lng, disabled]);

  if (!placesLib || disabled) return null;

  return (
    <div
      ref={containerRef}
      data-testid="places-autocomplete-host"
      className="pointer-events-auto rounded-[8px] border border-[var(--border)] bg-[var(--card)] p-1"
    />
  );
}

function RoutePreviewOverlay({
  validation,
  pin,
  active,
  lastFittedValidationIdRef,
}: {
  validation: ValidatePinResponse | null;
  pin: LatLng | null;
  active: boolean;
  lastFittedValidationIdRef: React.MutableRefObject<string | null>;
}) {
  const map = useMap();
  const coreLib = useMapsLibrary('core');
  const mapsLib = useMapsLibrary('maps');

  const rawGeometry = validation?.routeGeometry ?? [];
  const routePath =
    active && validation?.outcome === 'ruta_disponible' && rawGeometry.length >= 2
      ? rawGeometry
      : null;

  useEffect(() => {
    if (!map || !mapsLib || !routePath) return;

    const polyline = new mapsLib.Polyline({
      path: routePath,
      map,
      strokeColor: '#0B4F8A',
      strokeOpacity: 0.85,
      strokeWeight: 4,
    });

    return () => {
      polyline.setMap(null);
    };
  }, [map, mapsLib, routePath]);

  useEffect(() => {
    if (!active || !map || !coreLib || !validation || validation.outcome !== 'ruta_disponible') {
      return;
    }
    if (lastFittedValidationIdRef.current === validation.validationId) {
      return;
    }

    const boundsPoints: LatLng[] = [
      { lat: validation.distCenterLat, lng: validation.distCenterLng },
      ...(validation.routeGeometry ?? []),
    ];
    if (pin) {
      boundsPoints.push(pin);
    }
    if (boundsPoints.length < 2) return;

    const bounds = new coreLib.LatLngBounds();
    for (const point of boundsPoints) {
      bounds.extend(point);
    }
    lastFittedValidationIdRef.current = validation.validationId;
    map.fitBounds(bounds, { top: 80, right: 44, bottom: 64, left: 44 });
  }, [active, map, coreLib, validation, pin, lastFittedValidationIdRef]);

  return null;
}

function MostradorFallbackMap({
  mapCenter,
  distributionCenter,
  pin,
  validation,
  disabled,
  onSelectCoords,
}: {
  mapCenter: LatLng;
  distributionCenter: LatLng | null;
  pin: LatLng | null;
  validation: ValidatePinResponse | null;
  disabled: boolean;
  onSelectCoords: (lat: number, lng: number) => void;
}) {
  const handleSvgClick = (event: MouseEvent<SVGSVGElement>) => {
    if (disabled) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const relX = (event.clientX - rect.left) / rect.width - 0.5;
    const relY = 0.5 - (event.clientY - rect.top) / rect.height;
    const lat = Number((mapCenter.lat + relY * 0.08).toFixed(6));
    const lng = Number((mapCenter.lng + relX * 0.1).toFixed(6));
    onSelectCoords(lat, lng);
  };

  const pinColor =
    validation?.outcome === 'fuera_de_cobertura'
      ? 'var(--warn-fg)'
      : validation?.outcome === 'ruteo_no_disponible'
        ? 'var(--route-deviation)'
        : 'var(--accent)';

  const cdPos = distributionCenter
    ? {
        x: clamp((0.5 + (distributionCenter.lng - mapCenter.lng) / 0.1) * 800, 32, 768),
        y: clamp((0.5 - (distributionCenter.lat - mapCenter.lat) / 0.08) * 620, 32, 588),
      }
    : null;

  const pinPos = pin
    ? {
        x: clamp((0.5 + (pin.lng - mapCenter.lng) / 0.1) * 800, 24, 776),
        y: clamp((0.5 - (pin.lat - mapCenter.lat) / 0.08) * 620, 24, 596),
      }
    : null;

  const fallbackGeometry = validation?.routeGeometry ?? [];
  const fallbackRoutePoints =
    validation?.outcome === 'ruta_disponible' && fallbackGeometry.length >= 2
      ? fallbackGeometry
          .map((pt) => {
            const x = clamp((0.5 + (pt.lng - mapCenter.lng) / 0.1) * 800, 12, 788);
            const y = clamp((0.5 - (pt.lat - mapCenter.lat) / 0.08) * 620, 12, 608);
            return `${x.toFixed(1)},${y.toFixed(1)}`;
          })
          .join(' ')
      : null;

  return (
    <svg
      data-testid="mostrador-fallback-map"
      viewBox="0 0 800 620"
      preserveAspectRatio="xMidYMid slice"
      onClick={handleSvgClick}
      className={`h-full min-h-[460px] w-full flex-1 lg:min-h-0 ${
        disabled ? 'cursor-default' : 'cursor-crosshair'
      }`}
    >
      <rect width="800" height="620" fill="var(--map-bg)" />
      <g stroke="var(--map-grid)" strokeWidth="1">
        <path d="M0 100 H800 M0 200 H800 M0 300 H800 M0 400 H800 M0 500 H800" />
        <path d="M120 0 V620 M240 0 V620 M360 0 V620 M480 0 V620 M600 0 V620 M720 0 V620" />
      </g>
      <g stroke="var(--map-road)" strokeLinecap="round" fill="none">
        <path d="M-20 470 Q 220 420 420 310 T 820 170" strokeWidth="16" />
        <path d="M160 0 L 260 620" strokeWidth="10" />
        <path d="M40 240 L 760 440" strokeWidth="9" />
      </g>

      {fallbackRoutePoints && (
        <polyline
          data-testid="route-preview-polyline"
          points={fallbackRoutePoints}
          fill="none"
          stroke="var(--primary)"
          strokeWidth="4"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeDasharray="8 5"
        />
      )}

      {cdPos && (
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
          <text
            x="0"
            y="28"
            textAnchor="middle"
            fill="var(--ink)"
            fontSize="12"
            fontWeight="700"
          >
            Centro
          </text>
        </g>
      )}

      {pinPos && (
        <g transform={`translate(${pinPos.x},${pinPos.y})`}>
          <circle r="22" fill={pinColor} opacity="0.2" />
          <path
            d="M0 -24 C-10 -24 -17 -16 -17 -7 C-17 5 0 18 0 18 C0 18 17 5 17 -7 C17 -16 10 -24 0 -24 Z"
            fill={pinColor}
            stroke="var(--card)"
            strokeWidth="2.5"
          />
          <circle cx="0" cy="-7" r="5" fill="var(--accent-fg)" />
        </g>
      )}
    </svg>
  );
}

export function MostradorPage() {
  const { user, companyConfigured, distributionCenter, logout } = useAuth();
  const navigate = useNavigate();

  const defaultCenter = useMemo(() => getDefaultCenter(), []);
  const googleMapsApiKey =
    (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) || '';
  const [mapsFailed, setMapsFailed] = useState(false);

  const initialCenter = distributionCenter ?? defaultCenter;
  const todayInTz = useMemo(() => getTodayInTimezone(APP_TIMEZONE), []);

  // 8 capture fields
  const [erpFolio, setErpFolio] = useState('');
  const [probableDeliveryDate, setProbableDeliveryDate] = useState(todayInTz);
  const [customerName, setCustomerName] = useState('');
  const [deliveryAddressText, setDeliveryAddressText] = useState('');
  const [deliveryReferencesText, setDeliveryReferencesText] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [deliveryWindowText, setDeliveryWindowText] = useState('');
  const [notes, setNotes] = useState('');

  // Map & pin validation state
  const [pin, setPin] = useState<LatLng | null>(null);
  const [cameraCenter, setCameraCenter] = useState<LatLng>(initialCenter);
  const [captureZoom, setCaptureZoom] = useState(13);
  const [placesSessionKey, setPlacesSessionKey] = useState(0);
  const [validation, setValidation] = useState<ValidatePinResponse | null>(null);
  const [validating, setValidating] = useState(false);

  // Customer autocomplete, saved delivery points, and joint delivery state (E01-S3)
  const [customerSuggestions, setCustomerSuggestions] = useState<CustomerSearchItem[]>([]);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [searchingCustomers, setSearchingCustomers] = useState(false);
  const [selectedCustomer, setSelectedCustomer] = useState<CustomerSearchItem | null>(null);
  const [selectedDeliveryPointId, setSelectedDeliveryPointId] = useState<string | null>(null);
  const [selectedJointTargetId, setSelectedJointTargetId] = useState<string | null>(null);
  const [jointDeliveryWithOrderId, setJointDeliveryWithOrderId] = useState<string | null>(null);
  const [jointMismatchNote, setJointMismatchNote] = useState(false);

  // Submission & feedback state
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [saveSuccess, setSaveSuccess] = useState<{
    erpFolio: string;
    initialEtaSeconds: number;
    initialDistanceMeters: number;
  } | null>(null);

  const validationSeqRef = useRef(0);
  const lastFittedValidationIdRef = useRef<string | null>(null);
  const activePinRef = useRef<LatLng | null>(pin);
  activePinRef.current = pin;
  const phoneAutoFilledRef = useRef(false);
  const referencesAutoFilledRef = useRef(false);
  const searchSeqRef = useRef(0);
  const searchAbortRef = useRef<AbortController | null>(null);
  const customerAutocompleteRef = useRef<HTMLDivElement | null>(null);

  // Pedidos del día tab state (E01-S4)
  const [activeTab, setActiveTab] = useState<'capture' | 'orders'>('capture');
  const [ordersCount, setOrdersCount] = useState<number>(0);
  const [ordersList, setOrdersList] = useState<OrderSummary[]>([]);
  const [ordersNextCursor, setOrdersNextCursor] = useState<string | null>(null);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [ordersLoadingMore, setOrdersLoadingMore] = useState(false);
  const [ordersError, setOrdersError] = useState<string | null>(null);
  const [ordersQuery, setOrdersQuery] = useState('');
  const [ordersStatusFilter, setOrdersStatusFilter] = useState<'' | OrderStatus>('');

  // Selected order & detail-drawer state
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [selectedOrderDetail, setSelectedOrderDetail] = useState<OrderDetail | null>(null);
  const [selectedOrderAudit, setSelectedOrderAudit] = useState<OrderAuditEvent[]>([]);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  // Drawer edit fields
  const [drawerErpFolio, setDrawerErpFolio] = useState('');
  const [drawerProbableDate, setDrawerProbableDate] = useState('');
  const [drawerCustomerName, setDrawerCustomerName] = useState('');
  const [drawerReferences, setDrawerReferences] = useState('');
  const [drawerPhone, setDrawerPhone] = useState('');
  const [drawerWindow, setDrawerWindow] = useState('');
  const [drawerNotes, setDrawerNotes] = useState('');
  const [drawerSaving, setDrawerSaving] = useState(false);
  const [drawerError, setDrawerError] = useState<string | null>(null);
  const [drawerFieldErrors, setDrawerFieldErrors] = useState<Record<string, string[]>>({});
  const [drawerSuccess, setDrawerSuccess] = useState<string | null>(null);

  // Single cancel confirmation modal
  const [cancelModalMode, setCancelModalMode] = useState<'direct' | 'request' | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelSubmitting, setCancelSubmitting] = useState(false);
  const [cancelModalError, setCancelModalError] = useState<string | null>(null);

  const ordersListSeqRef = useRef(0);
  const ordersListAbortRef = useRef<AbortController | null>(null);
  const detailSeqRef = useRef(0);
  const detailAbortRef = useRef<AbortController | null>(null);
  const selectedOrderIdRef = useRef<string | null>(selectedOrderId);
  selectedOrderIdRef.current = selectedOrderId;

  useEffect(() => {
    return () => {
      searchAbortRef.current?.abort();
      ordersListAbortRef.current?.abort();
      detailAbortRef.current?.abort();
    };
  }, []);

  const syncDrawerFieldsFromOrder = useCallback((order: OrderDetail) => {
    setDrawerErpFolio(order.erpFolio);
    setDrawerProbableDate(order.probableDeliveryDate);
    setDrawerCustomerName(order.customerNameSnapshot);
    setDrawerReferences(order.deliveryReferencesSnapshot ?? '');
    setDrawerPhone(order.contactPhone);
    setDrawerWindow(order.deliveryWindowText);
    setDrawerNotes(order.notes ?? '');
    setDrawerFieldErrors({});
  }, []);

  const fetchOrdersList = useCallback(
    async (opts: {
      q: string;
      status: '' | OrderStatus;
      silent?: boolean;
    }) => {
      const seq = ++ordersListSeqRef.current;
      ordersListAbortRef.current?.abort();
      const controller = new AbortController();
      ordersListAbortRef.current = controller;

      if (!opts.silent) {
        setOrdersLoading(true);
        setOrdersError(null);
      }
      setOrdersLoadingMore(false);

      try {
        const res = await api.listOrders(
          {
            q: opts.q.trim() || undefined,
            status: opts.status || undefined,
          },
          { signal: controller.signal },
        );
        if (ordersListSeqRef.current !== seq) return;
        setOrdersList(res.items);
        setOrdersNextCursor(res.nextCursor);
        if (opts.q.trim() === '' && opts.status === '') {
          setOrdersCount(res.counts.total);
        }
      } catch (err) {
        if (ordersListSeqRef.current !== seq) return;
        if (err instanceof DOMException && err.name === 'AbortError') return;
        if (!opts.silent) {
          setOrdersError(formatApiError(err, 'No se pudieron cargar los pedidos del día.'));
        }
      } finally {
        if (ordersListSeqRef.current === seq) {
          setOrdersLoading(false);
        }
      }
    },
    [],
  );

  const loadOrderDetail = useCallback(
    async (orderId: string) => {
      const seq = ++detailSeqRef.current;
      detailAbortRef.current?.abort();
      const controller = new AbortController();
      detailAbortRef.current = controller;

      setDetailLoading(true);
      setDetailError(null);

      try {
        const res = await api.getOrderDetail(orderId, { signal: controller.signal });
        if (detailSeqRef.current !== seq) return;
        setSelectedOrderDetail(res.order);
        setSelectedOrderAudit(res.auditEvents);
        syncDrawerFieldsFromOrder(res.order);
        setOrdersList((prev) =>
          prev.map((row) =>
            row.id === res.order.id
              ? {
                  ...row,
                  erpFolio: res.order.erpFolio,
                  probableDeliveryDate: res.order.probableDeliveryDate,
                  customerNameSnapshot: res.order.customerNameSnapshot,
                  status: res.order.status,
                  jointDeliveryGroupId: res.order.jointDeliveryGroupId,
                  updatedAt: res.order.updatedAt,
                }
              : row,
          ),
        );
      } catch (err) {
        if (detailSeqRef.current !== seq) return;
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setDetailError(formatApiError(err, 'No se pudo cargar el detalle del pedido.'));
      } finally {
        if (detailSeqRef.current === seq) {
          setDetailLoading(false);
        }
      }
    },
    [syncDrawerFieldsFromOrder],
  );

  // Silent initial count fetch for the "Pedidos del día" badge
  useEffect(() => {
    if (!user) return;
    void fetchOrdersList({ q: '', status: '', silent: true });
  }, [user, fetchOrdersList]);

  // Load filtered list whenever "Pedidos del día" tab is open or filters change
  useEffect(() => {
    if (activeTab !== 'orders' || !user) return;
    void fetchOrdersList({ q: ordersQuery, status: ordersStatusFilter });
  }, [activeTab, user, ordersQuery, ordersStatusFilter, fetchOrdersList]);

  // Close confirmation modal on Escape
  useEffect(() => {
    if (!cancelModalMode) return;
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape' && !cancelSubmitting) {
        setCancelModalMode(null);
        setCancelModalError(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [cancelModalMode, cancelSubmitting]);

  // Close customer autocomplete dropdown on outside click
  useEffect(() => {
    if (!dropdownOpen) return;
    const handlePointerDown = (event: globalThis.MouseEvent) => {
      if (
        customerAutocompleteRef.current &&
        !customerAutocompleteRef.current.contains(event.target as Node)
      ) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
    };
  }, [dropdownOpen]);

  useEffect(() => {
    if (!pin && distributionCenter) {
      setCameraCenter(distributionCenter);
    }
  }, [distributionCenter, pin]);

  useEffect(() => {
    if (!saveSuccess) return;
    const timer = window.setTimeout(() => {
      setSaveSuccess(null);
    }, 4000);
    return () => {
      window.clearTimeout(timer);
    };
  }, [saveSuccess]);

  useEffect(() => {
    if (!googleMapsApiKey) return;
    const win = window as unknown as { gm_authFailure?: () => void };
    const prevHandler = win.gm_authFailure;
    win.gm_authFailure = () => {
      setMapsFailed(true);
    };
    return () => {
      win.gm_authFailure = prevHandler;
    };
  }, [googleMapsApiKey]);

  const centerConfigured = Boolean(companyConfigured && distributionCenter);
  const interactionLocked = validating || submitting;
  const canValidate = centerConfigured && pin !== null && !interactionLocked;
  const canSave =
    centerConfigured &&
    pin !== null &&
    validation !== null &&
    validation.outcome === 'ruta_disponible' &&
    !interactionLocked;

  const activeTodayOrders = selectedCustomer?.activeTodayOrders ?? [];
  const activeJointTargetOrder: ActiveTodayOrder | null = useMemo(() => {
    if (activeTodayOrders.length === 0) return null;
    return activeTodayOrders.find((order) => order.id === selectedJointTargetId) ?? activeTodayOrders[0] ?? null;
  }, [activeTodayOrders, selectedJointTargetId]);
  const canLinkJoint = Boolean(
    activeJointTargetOrder &&
      selectedDeliveryPointId &&
      selectedDeliveryPointId === activeJointTargetOrder.deliveryPointId,
  );
  const isJointLinked = Boolean(
    canLinkJoint && activeJointTargetOrder && jointDeliveryWithOrderId === activeJointTargetOrder.id,
  );

  const cancelCustomerSearch = () => {
    searchSeqRef.current += 1;
    searchAbortRef.current?.abort();
    searchAbortRef.current = null;
    setSearchingCustomers(false);
  };

  const updatePin = (lat: number, lng: number) => {
    if (interactionLocked) return;
    const roundedLat = Number(lat.toFixed(6));
    const roundedLng = Number(lng.toFixed(6));
    const nextPin = { lat: roundedLat, lng: roundedLng };
    validationSeqRef.current += 1;
    activePinRef.current = nextPin;
    setPin(nextPin);
    setCameraCenter(nextPin);
    setValidation(null);
    setFormError(null);
    setSaveSuccess(null);
  };

  const handleCustomerNameChange = (nextName: string) => {
    setCustomerName(nextName);
    setSaveSuccess(null);

    if (selectedCustomer !== null) {
      setSelectedCustomer(null);
      setSelectedDeliveryPointId(null);
      setSelectedJointTargetId(null);
      setJointDeliveryWithOrderId(null);
      setJointMismatchNote(false);
      if (phoneAutoFilledRef.current) {
        setContactPhone('');
        phoneAutoFilledRef.current = false;
      }
      if (referencesAutoFilledRef.current) {
        setDeliveryReferencesText('');
        referencesAutoFilledRef.current = false;
      }
    }

    const trimmed = nextName.trim();
    if (trimmed.length < 2) {
      cancelCustomerSearch();
      setCustomerSuggestions([]);
      setDropdownOpen(false);
      return;
    }

    const seq = ++searchSeqRef.current;
    searchAbortRef.current?.abort();
    const controller = new AbortController();
    searchAbortRef.current = controller;
    setSearchingCustomers(true);
    setDropdownOpen(true);

    void api
      .searchCustomers(trimmed, 10, { signal: controller.signal })
      .then((res) => {
        if (searchSeqRef.current !== seq) return;
        setCustomerSuggestions(res.items);
        setDropdownOpen(res.items.length > 0);
      })
      .catch(() => {
        if (searchSeqRef.current !== seq) return;
        setCustomerSuggestions([]);
        setDropdownOpen(false);
      })
      .finally(() => {
        if (searchSeqRef.current === seq) {
          setSearchingCustomers(false);
        }
      });
  };

  const handleSelectCustomer = (item: CustomerSearchItem) => {
    cancelCustomerSearch();
    setCustomerName(item.name);
    setSelectedCustomer(item);
    setCustomerSuggestions([]);
    setDropdownOpen(false);
    setSelectedDeliveryPointId(null);
    setJointDeliveryWithOrderId(null);
    setJointMismatchNote(false);
    setSelectedJointTargetId(item.activeTodayOrders[0]?.id ?? null);
    setFormError(null);
    setSaveSuccess(null);

    if (contactPhone.trim() === '' && item.phone.trim() !== '') {
      setContactPhone(item.phone);
      phoneAutoFilledRef.current = true;
    } else {
      phoneAutoFilledRef.current = false;
    }
  };

  const handleContactPhoneChange = (nextPhone: string) => {
    phoneAutoFilledRef.current = false;
    setContactPhone(nextPhone);
  };

  const clearAutoFilledPointFields = (prevPoint: DeliveryPoint | undefined) => {
    if (prevPoint && deliveryAddressText === prevPoint.addressText) {
      setDeliveryAddressText('');
    }
    if (prevPoint && deliveryReferencesText === (prevPoint.referencesText ?? '')) {
      setDeliveryReferencesText('');
    }
    referencesAutoFilledRef.current = false;
  };

  const handleDeliveryReferencesChange = (nextRefs: string) => {
    referencesAutoFilledRef.current = false;
    setDeliveryReferencesText(nextRefs);
  };

  const handleSelectDeliveryPoint = (point: DeliveryPoint) => {
    if (interactionLocked) return;
    setSelectedDeliveryPointId(point.id);
    setDeliveryAddressText(point.addressText);
    setDeliveryReferencesText(point.referencesText ?? '');
    referencesAutoFilledRef.current = true;
    updatePin(point.lat, point.lng);
    if (activeJointTargetOrder && point.id !== activeJointTargetOrder.deliveryPointId) {
      setJointDeliveryWithOrderId(null);
      setJointMismatchNote(true);
    } else {
      setJointMismatchNote(false);
    }
  };

  const releaseSelectedDeliveryPoint = () => {
    const prevPoint = selectedCustomer?.deliveryPoints.find((p) => p.id === selectedDeliveryPointId);
    setSelectedDeliveryPointId(null);
    setJointDeliveryWithOrderId(null);
    if (activeTodayOrders.length > 0) {
      setJointMismatchNote(true);
    }
    return prevPoint;
  };

  const handleNewAddress = () => {
    if (interactionLocked) return;
    clearAutoFilledPointFields(releaseSelectedDeliveryPoint());
  };

  const handleSelectPlace = (place: {
    lat: number;
    lng: number;
    formattedAddress: string | null;
  }) => {
    if (interactionLocked) return;
    const prevPoint = releaseSelectedDeliveryPoint();
    updatePin(place.lat, place.lng);
    setCaptureZoom(16);
    if (place.formattedAddress && place.formattedAddress.trim() !== '') {
      setDeliveryAddressText(place.formattedAddress);
    }
    if (prevPoint && deliveryReferencesText === (prevPoint.referencesText ?? '')) {
      setDeliveryReferencesText('');
    }
    referencesAutoFilledRef.current = false;
  };

  const handleLinkJointDelivery = () => {
    if (!canLinkJoint || !activeJointTargetOrder || interactionLocked) return;
    setJointDeliveryWithOrderId(activeJointTargetOrder.id);
    setJointMismatchNote(false);
  };

  const handleSeparateJointDelivery = () => {
    if (interactionLocked) return;
    clearAutoFilledPointFields(releaseSelectedDeliveryPoint());
  };

  const handleChangeJointTargetOrder = (nextOrderId: string) => {
    setSelectedJointTargetId(nextOrderId);
    setJointDeliveryWithOrderId(null);
    const nextTarget = activeTodayOrders.find((order) => order.id === nextOrderId) ?? null;
    setJointMismatchNote(
      Boolean(
        selectedDeliveryPointId &&
          nextTarget &&
          selectedDeliveryPointId !== nextTarget.deliveryPointId,
      ),
    );
  };

  const handleValidatePin = async () => {
    if (!canValidate || !pin) return;
    const seq = ++validationSeqRef.current;
    const requestedPin = { lat: pin.lat, lng: pin.lng };
    setValidating(true);
    setValidation(null);
    setFormError(null);
    setSaveSuccess(null);
    try {
      const result = await api.validatePin(requestedPin);
      if (
        validationSeqRef.current !== seq ||
        activePinRef.current?.lat !== requestedPin.lat ||
        activePinRef.current?.lng !== requestedPin.lng
      ) {
        return;
      }
      setValidation(result);
    } catch (err) {
      if (validationSeqRef.current !== seq) return;
      setFormError(formatApiError(err, 'No se pudo validar el pin en OSRM.'));
    } finally {
      if (validationSeqRef.current === seq) {
        setValidating(false);
      }
    }
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!canSave || !pin || !validation) return;

    setSubmitting(true);
    setFormError(null);
    setFieldErrors({});
    setSaveSuccess(null);

    try {
      const res = await api.createOrder({
        erpFolio,
        probableDeliveryDate,
        ...(selectedCustomer ? { customerId: selectedCustomer.id } : {}),
        customerName,
        ...(selectedDeliveryPointId ? { deliveryPointId: selectedDeliveryPointId } : {}),
        deliveryAddressText,
        deliveryReferencesText: deliveryReferencesText.trim() ? deliveryReferencesText : null,
        contactPhone,
        deliveryWindowText,
        notes: notes.trim() ? notes : null,
        lat: pin.lat,
        lng: pin.lng,
        validationId: validation.validationId,
        ...(isJointLinked && activeJointTargetOrder
          ? { jointDeliveryWithOrderId: activeJointTargetOrder.id }
          : {}),
      });

      setSaveSuccess({
        erpFolio: res.order.erpFolio,
        initialEtaSeconds: res.order.initialEtaSeconds,
        initialDistanceMeters: res.order.initialDistanceMeters,
      });
      cancelCustomerSearch();
      setErpFolio('');
      setProbableDeliveryDate(getTodayInTimezone(APP_TIMEZONE));
      setCustomerName('');
      setDeliveryAddressText('');
      setDeliveryReferencesText('');
      setContactPhone('');
      setDeliveryWindowText('');
      setNotes('');
      setPin(null);
      setValidation(null);
      setCameraCenter(distributionCenter ?? defaultCenter);
      setCaptureZoom(13);
      setPlacesSessionKey((prev) => prev + 1);
      setSelectedCustomer(null);
      setCustomerSuggestions([]);
      setDropdownOpen(false);
      setSelectedDeliveryPointId(null);
      setSelectedJointTargetId(null);
      setJointDeliveryWithOrderId(null);
      setJointMismatchNote(false);
      phoneAutoFilledRef.current = false;
      referencesAutoFilledRef.current = false;
      setOrdersCount((prev) => prev + 1);
      void fetchOrdersList({ q: '', status: '', silent: true });
    } catch (err) {
      if (err instanceof ApiError) {
        setFormError(formatApiError(err, 'No se pudo guardar el pedido.'));
        if (err.fields) {
          setFieldErrors(err.fields);
        }
        // Keep validationId on 400 VALIDATION_ERROR so seller fixes fields without re-validating.
        if (err.status !== 400 && INVALID_VALIDATION_CODES.has(err.code)) {
          setValidation(null);
        }
      } else {
        setFormError('No se pudo conectar con el servidor. Intenta guardar de nuevo.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  const handleSelectOrderRow = (orderId: string) => {
    setSelectedOrderId(orderId);
    setSelectedOrderDetail(null);
    setSelectedOrderAudit([]);
    setDrawerError(null);
    setDrawerSuccess(null);
    setDrawerFieldErrors({});
    void loadOrderDetail(orderId);
  };

  const handleOrderRowKeyDown = (event: KeyboardEvent<HTMLTableRowElement>, orderId: string) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      handleSelectOrderRow(orderId);
    }
  };

  const handleLoadMoreOrders = async () => {
    if (!ordersNextCursor || ordersLoadingMore) return;
    const seq = ++ordersListSeqRef.current;
    ordersListAbortRef.current?.abort();
    const controller = new AbortController();
    ordersListAbortRef.current = controller;

    setOrdersLoadingMore(true);
    setOrdersError(null);
    try {
      const res = await api.listOrders(
        {
          q: ordersQuery.trim() || undefined,
          status: ordersStatusFilter || undefined,
          cursor: ordersNextCursor,
        },
        { signal: controller.signal },
      );
      if (ordersListSeqRef.current !== seq) return;
      setOrdersList((prev) => {
        const seen = new Set(prev.map((item) => item.id));
        const added = res.items.filter((item) => !seen.has(item.id));
        return [...prev, ...added];
      });
      setOrdersNextCursor(res.nextCursor);
    } catch (err) {
      if (ordersListSeqRef.current !== seq) return;
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setOrdersError(formatApiError(err, 'No se pudieron cargar más pedidos.'));
    } finally {
      if (ordersListSeqRef.current === seq) {
        setOrdersLoadingMore(false);
      }
    }
  };

  const buildPatchPayload = (current: OrderDetail): PatchOrderRequest => {
    const patch: PatchOrderRequest = {};
    if (drawerErpFolio.trim() !== current.erpFolio) {
      patch.erpFolio = drawerErpFolio.trim();
    }
    if (drawerProbableDate !== current.probableDeliveryDate) {
      patch.probableDeliveryDate = drawerProbableDate;
    }
    if (drawerCustomerName.trim() !== current.customerNameSnapshot) {
      patch.customerName = drawerCustomerName.trim();
    }
    const normalizedRefs = drawerReferences.trim() ? drawerReferences.trim() : null;
    if (normalizedRefs !== (current.deliveryReferencesSnapshot ?? null)) {
      patch.deliveryReferencesText = normalizedRefs;
    }
    if (drawerPhone.trim() !== current.contactPhone) {
      patch.contactPhone = drawerPhone.trim();
    }
    if (drawerWindow.trim() !== current.deliveryWindowText) {
      patch.deliveryWindowText = drawerWindow.trim();
    }
    const normalizedNotes = drawerNotes.trim() ? drawerNotes.trim() : null;
    if (normalizedNotes !== (current.notes ?? null)) {
      patch.notes = normalizedNotes;
    }
    return patch;
  };

  const activeOrderDetail =
    selectedOrderDetail && selectedOrderDetail.id === selectedOrderId ? selectedOrderDetail : null;

  const isDrawerDirty = useMemo(() => {
    if (!activeOrderDetail || activeOrderDetail.status !== 'capturado') return false;
    return Object.keys(buildPatchPayload(activeOrderDetail)).length > 0;
  }, [
    activeOrderDetail,
    drawerErpFolio,
    drawerProbableDate,
    drawerCustomerName,
    drawerReferences,
    drawerPhone,
    drawerWindow,
    drawerNotes,
  ]);

  const handleSaveOrderChanges = async (event: FormEvent) => {
    event.preventDefault();
    if (!activeOrderDetail || activeOrderDetail.status !== 'capturado' || drawerSaving) {
      return;
    }
    const patch = buildPatchPayload(activeOrderDetail);
    if (Object.keys(patch).length === 0) return;

    const targetOrderId = activeOrderDetail.id;
    setDrawerSaving(true);
    setDrawerError(null);
    setDrawerFieldErrors({});
    setDrawerSuccess(null);

    try {
      const res = await api.patchOrder(targetOrderId, patch);
      if (selectedOrderIdRef.current === targetOrderId) {
        setSelectedOrderDetail(res.order);
        syncDrawerFieldsFromOrder(res.order);
        setDrawerSuccess('Cambios guardados en el pedido.');
        await Promise.all([
          loadOrderDetail(res.order.id),
          fetchOrdersList({ q: ordersQuery, status: ordersStatusFilter, silent: true }),
        ]);
      } else {
        await fetchOrdersList({ q: ordersQuery, status: ordersStatusFilter, silent: true });
      }
    } catch (err) {
      if (err instanceof ApiError) {
        if (selectedOrderIdRef.current === targetOrderId) {
          setDrawerError(formatApiError(err, 'No se pudieron guardar los cambios.'));
          if (err.fields) {
            setDrawerFieldErrors(err.fields);
          }
          if (err.status === 409) {
            await Promise.all([
              loadOrderDetail(targetOrderId),
              fetchOrdersList({ q: ordersQuery, status: ordersStatusFilter, silent: true }),
            ]);
          }
        } else if (err.status === 409) {
          await fetchOrdersList({ q: ordersQuery, status: ordersStatusFilter, silent: true });
        }
      } else if (selectedOrderIdRef.current === targetOrderId) {
        setDrawerError('No se pudo conectar con el servidor. Intenta de nuevo.');
      }
    } finally {
      setDrawerSaving(false);
    }
  };

  const openCancelModal = (mode: 'direct' | 'request') => {
    setCancelReason('');
    setCancelModalError(null);
    setCancelModalMode(mode);
  };

  const closeCancelModal = () => {
    if (cancelSubmitting) return;
    setCancelModalMode(null);
    setCancelModalError(null);
  };

  const handleConfirmCancelModal = async () => {
    if (!activeOrderDetail || !cancelModalMode || cancelSubmitting) return;
    const targetOrderId = activeOrderDetail.id;
    const modeAtSubmit = cancelModalMode;
    setCancelSubmitting(true);
    setCancelModalError(null);
    setDrawerError(null);
    setDrawerSuccess(null);

    const payload = { reason: cancelReason.trim() ? cancelReason.trim() : null };

    try {
      const res =
        modeAtSubmit === 'direct'
          ? await api.cancelOrder(targetOrderId, payload)
          : await api.requestOrderCancellation(targetOrderId, payload);
      setCancelModalMode(null);
      if (selectedOrderIdRef.current === targetOrderId) {
        setSelectedOrderDetail(res.order);
        syncDrawerFieldsFromOrder(res.order);
        setDrawerSuccess(
          modeAtSubmit === 'direct'
            ? 'Pedido cancelado directamente. Aviso publicado en el tablero.'
            : 'Solicitud de cancelación enviada al supervisor.',
        );
        await Promise.all([
          loadOrderDetail(res.order.id),
          fetchOrdersList({ q: ordersQuery, status: ordersStatusFilter, silent: true }),
        ]);
      } else {
        await fetchOrdersList({ q: ordersQuery, status: ordersStatusFilter, silent: true });
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setCancelModalMode(null);
        if (selectedOrderIdRef.current === targetOrderId) {
          setDrawerError(formatApiError(err, 'El estado del pedido cambió.'));
          await Promise.all([
            loadOrderDetail(targetOrderId),
            fetchOrdersList({ q: ordersQuery, status: ordersStatusFilter, silent: true }),
          ]);
        } else {
          await fetchOrdersList({ q: ordersQuery, status: ordersStatusFilter, silent: true });
        }
      } else {
        setCancelModalError(
          formatApiError(err, 'No se pudo completar la operación de cancelación.'),
        );
      }
    } finally {
      setCancelSubmitting(false);
    }
  };

  const selectedSummaryOrder = useMemo(
    () => ordersList.find((row) => row.id === selectedOrderId) ?? null,
    [ordersList, selectedOrderId],
  );

  const frozenOrderForMap =
    activeTab === 'orders'
      ? selectedOrderDetail && selectedOrderDetail.id === selectedOrderId
        ? {
            lat: selectedOrderDetail.deliveryLat,
            lng: selectedOrderDetail.deliveryLng,
            etaSeconds: selectedOrderDetail.initialEtaSeconds,
            distanceMeters: selectedOrderDetail.initialDistanceMeters,
            distCenter: {
              lat: selectedOrderDetail.distCenterLat,
              lng: selectedOrderDetail.distCenterLng,
            },
          }
        : selectedSummaryOrder
          ? {
              lat: selectedSummaryOrder.deliveryLat,
              lng: selectedSummaryOrder.deliveryLng,
              etaSeconds: selectedSummaryOrder.initialEtaSeconds,
              distanceMeters: selectedSummaryOrder.initialDistanceMeters,
              distCenter: distributionCenter,
            }
          : null
      : null;

  const etaPillText =
    activeTab === 'orders'
      ? frozenOrderForMap
        ? `${formatEtaMinutes(frozenOrderForMap.etaSeconds)} · ${formatDistanceKm(frozenOrderForMap.distanceMeters)}`
        : 'Sin selección'
      : validating
        ? 'Calculando...'
        : validation?.outcome === 'ruta_disponible' &&
            validation.etaSeconds !== null &&
            validation.distanceMeters !== null
          ? `${formatEtaMinutes(validation.etaSeconds)} · ${formatDistanceKm(validation.distanceMeters)}`
          : validation?.outcome === 'fuera_de_cobertura'
            ? 'Sin ruta'
            : validation?.outcome === 'ruteo_no_disponible'
              ? 'Bloqueado'
              : 'Sin validar';

  const activeMapPin: LatLng | null =
    activeTab === 'orders'
      ? frozenOrderForMap
        ? { lat: frozenOrderForMap.lat, lng: frozenOrderForMap.lng }
        : null
      : pin;

  const activeMapDistributionCenter: LatLng | null =
    activeTab === 'orders'
      ? (frozenOrderForMap?.distCenter ?? distributionCenter)
      : distributionCenter;

  const activeMapCenter: LatLng =
    activeTab === 'orders'
      ? (activeMapPin ?? initialCenter)
      : cameraCenter;

  const mapReadOnly = activeTab === 'orders' || interactionLocked;
  const hasActiveOrdersFilters = ordersQuery.trim() !== '' || ordersStatusFilter !== '';
  const isDrawerEditable = activeOrderDetail?.status === 'capturado';

  const useGoogleMaps = Boolean(googleMapsApiKey && !mapsFailed);

  return (
    <div className="flex min-h-screen flex-col bg-[var(--surface)] text-[var(--ink)] lg:h-[100dvh] lg:min-h-0 lg:overflow-hidden">
      <header className="flex h-[52px] shrink-0 items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--card)] px-4">
        <div className="flex items-center gap-2.5">
          <div className="grid h-[26px] w-[26px] place-items-center rounded-[8px] bg-[var(--primary)] text-[13px] font-extrabold text-[var(--primary-fg)]">
            G
          </div>
          <span className="text-[15px] font-bold tracking-[-0.01em]">Geokontrol</span>
          <span className="rounded-full bg-[var(--muted)] px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-[0.04em] text-[var(--ink)]">
            Vendedor · Mostrador
          </span>
        </div>

        <div className="flex items-center gap-3 text-[12.5px] text-[var(--ink-muted)]">
          <span>{centerConfigured ? 'Centro: Configurado' : 'Centro: Sin configurar'}</span>
          <ThemeToggle />
          <span>
            vendedor: <strong className="font-mono text-[var(--ink)]">{user?.username}</strong>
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

      <main className="grid flex-1 grid-cols-1 lg:min-h-0 lg:grid-cols-[40fr_60fr] lg:overflow-hidden">
        <aside className="flex min-w-0 flex-col border-b border-[var(--border)] bg-[var(--surface)] lg:min-h-0 lg:overflow-hidden lg:border-b-0 lg:border-r">
          <div
            role="tablist"
            aria-label="Vistas de mostrador"
            className="flex shrink-0 gap-1.5 border-b border-[var(--border)] bg-[var(--card)] px-3"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'capture'}
              onClick={() => setActiveTab('capture')}
              className={`gk-focus inline-flex cursor-pointer items-center gap-1.5 border-b-2 px-2.5 py-2.5 text-[13px] font-semibold ${
                activeTab === 'capture'
                  ? 'border-[var(--primary)] text-[var(--primary)]'
                  : 'border-transparent text-[var(--ink-muted)]'
              }`}
            >
              Capturar pedido
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'orders'}
              onClick={() => setActiveTab('orders')}
              className={`gk-focus inline-flex cursor-pointer items-center gap-1.5 border-b-2 px-2.5 py-2.5 text-[13px] font-semibold ${
                activeTab === 'orders'
                  ? 'border-[var(--primary)] text-[var(--primary)]'
                  : 'border-transparent text-[var(--ink-muted)]'
              }`}
            >
              <span>Pedidos del día</span>
              <span
                data-testid="orders-count"
                className="tnum rounded-full bg-[var(--muted)] px-2 py-0.5 text-[11px] font-bold text-[var(--ink)]"
              >
                {ordersCount}
              </span>
            </button>
          </div>

          {activeTab === 'capture' ? (
            <section
              aria-label="Capturar pedido"
              className="gk-scrollbar-hidden flex min-w-0 flex-1 flex-col gap-3 p-4 lg:min-h-0 lg:overflow-y-auto"
            >
          <div className="flex items-baseline justify-between gap-2">
            <h1 className="m-0 text-[20px] font-bold tracking-[-0.02em]">
              Mostrador de ventas
            </h1>
            <span className="text-[12px] font-semibold uppercase tracking-[0.04em] text-[var(--ink-muted)]">
              Capturar pedido
            </span>
          </div>

          {!centerConfigured && (
            <div
              role="status"
              className="rounded-[8px] border border-[var(--border)] bg-[var(--danger-bg)] px-3.5 py-2.5 text-[12.5px] text-[var(--danger-fg)]"
            >
              <strong>Centro de distribución sin configurar:</strong> el administrador debe fijar
              el pin del centro en <code>/admin/empresa</code> antes de validar rutas y guardar
              pedidos.
            </div>
          )}

          {saveSuccess && (
            <div
              role="status"
              className="rounded-[8px] border border-[var(--border)] bg-[var(--ok-bg)] px-3.5 py-2.5 text-[12.5px] text-[var(--ok-fg)]"
            >
              Pedido <span className="font-mono font-bold">{saveSuccess.erpFolio}</span> guardado
              en estado <strong>capturado</strong> · 1er ETA:{' '}
              <span className="tnum font-semibold">
                {formatEtaMinutes(saveSuccess.initialEtaSeconds)} (
                {formatDistanceKm(saveSuccess.initialDistanceMeters)})
              </span>
              .
            </div>
          )}

          {selectedCustomer && activeJointTargetOrder && (
            <div
              data-testid="joint-delivery-banner"
              role="region"
              aria-label="Aviso de entrega conjunta"
              className="flex flex-col gap-1.5 rounded-[8px] border border-[var(--border)] bg-[var(--warn-bg)] px-3.5 py-2.5 text-[12.5px] text-[var(--warn-fg)]"
            >
              <div className="flex items-center justify-between gap-2 font-bold">
                <span>Este cliente ya tiene un pedido activo hoy</span>
                <span className="font-mono">{activeJointTargetOrder.erpFolio}</span>
              </div>

              <div>
                Destino previo: <strong>{activeJointTargetOrder.deliveryAddressSnapshot}</strong>{' '}
                ·{' '}
                <span className="tnum">
                  {formatTimeInTimezone(activeJointTargetOrder.createdAt, APP_TIMEZONE)}
                </span>{' '}
                ·{' '}
                <span className="inline-block rounded-full bg-[var(--muted)] px-2 py-0.5 text-[11px] font-bold text-[var(--ink)]">
                  {formatOrderStatusLabel(activeJointTargetOrder.status)}
                </span>
              </div>

              <div className="flex flex-col gap-1">
                <label
                  htmlFor="joint-target-order-select"
                  className="text-[11.5px] font-semibold"
                >
                  Pedido elegible de hoy
                </label>
                <select
                  id="joint-target-order-select"
                  aria-label="Pedido elegible de hoy"
                  value={activeJointTargetOrder.id}
                  onChange={(e) => handleChangeJointTargetOrder(e.target.value)}
                  disabled={interactionLocked}
                  className="gk-focus min-h-[32px] rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2 text-[12.5px] text-[var(--ink)]"
                >
                  {activeTodayOrders.map((order) => (
                    <option key={order.id} value={order.id}>
                      {order.erpFolio} · {order.deliveryAddressSnapshot} (
                      {formatOrderStatusLabel(order.status)})
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-wrap gap-2 pt-0.5">
                <button
                  type="button"
                  disabled={!canLinkJoint || interactionLocked}
                  onClick={handleLinkJointDelivery}
                  className="gk-focus min-h-[30px] cursor-pointer rounded-[8px] border-0 bg-[var(--accent)] px-2.5 text-[12px] font-semibold text-[var(--accent-fg)] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  Vincular entrega conjunta
                </button>
                <button
                  type="button"
                  disabled={interactionLocked}
                  onClick={handleSeparateJointDelivery}
                  className="gk-focus min-h-[30px] cursor-pointer rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2.5 text-[12px] font-semibold text-[var(--ink)] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  Es otro domicilio
                </button>
              </div>

              {isJointLinked ? (
                <div data-testid="joint-linked-note" className="font-semibold">
                  ✓ Vinculado como entrega conjunta con {activeJointTargetOrder.erpFolio}.
                </div>
              ) : jointMismatchNote ? (
                <div data-testid="joint-separated-note" className="font-semibold">
                  Al cambiar a un domicilio distinto, los pedidos quedan separados sin agrupar.
                </div>
              ) : !canLinkJoint ? (
                <div data-testid="joint-select-point-note" className="font-semibold">
                  Selecciona el mismo punto de entrega verificado para habilitar la entrega
                  conjunta.
                </div>
              ) : null}
            </div>
          )}

          <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-3">
            <div className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-3.5">
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div className="flex flex-col gap-1">
                  <label htmlFor="order-erp-folio" className="text-[12px] font-semibold">
                    Folio ERP *
                  </label>
                  <input
                    id="order-erp-folio"
                    value={erpFolio}
                    onChange={(e) => setErpFolio(e.target.value)}
                    placeholder="REM-4821"
                    className="gk-focus min-h-[36px] rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 font-mono text-[13px] text-[var(--ink)]"
                  />
                  {fieldErrors.erpFolio && (
                    <span className="text-[11.5px] text-[var(--danger-fg)]">
                      {fieldErrors.erpFolio[0]}
                    </span>
                  )}
                </div>

                <div className="flex flex-col gap-1">
                  <label htmlFor="order-probable-date" className="text-[12px] font-semibold">
                    Fecha probable *
                  </label>
                  <input
                    id="order-probable-date"
                    type="date"
                    min={todayInTz}
                    value={probableDeliveryDate}
                    onChange={(e) => setProbableDeliveryDate(e.target.value)}
                    className="gk-focus tnum min-h-[36px] rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 text-[13.5px] text-[var(--ink)]"
                  />
                  {fieldErrors.probableDeliveryDate && (
                    <span className="text-[11.5px] text-[var(--danger-fg)]">
                      {fieldErrors.probableDeliveryDate[0]}
                    </span>
                  )}
                </div>

                <div className="flex flex-col gap-1 sm:col-span-2">
                  <div className="flex items-center justify-between">
                    <label htmlFor="order-customer-name" className="text-[12px] font-semibold">
                      Cliente *
                    </label>
                    <span className="text-[11px] text-[var(--ink-muted)]">
                      {searchingCustomers ? 'Buscando...' : 'Autocompletado'}
                    </span>
                  </div>
                  <div ref={customerAutocompleteRef} className="relative">
                    <input
                      id="order-customer-name"
                      value={customerName}
                      autoComplete="off"
                      onChange={(e) => handleCustomerNameChange(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') {
                          setDropdownOpen(false);
                        }
                      }}
                      placeholder="Constructora del Bajío S.A."
                      className="gk-focus min-h-[36px] w-full rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 text-[13.5px] text-[var(--ink)]"
                    />
                    {dropdownOpen && customerSuggestions.length > 0 && (
                      <div
                        role="listbox"
                        aria-label="Sugerencias de clientes"
                        className="absolute left-0 right-0 top-full z-20 mt-1 flex max-h-56 flex-col gap-0.5 overflow-y-auto rounded-[8px] border border-[var(--border)] bg-[var(--card)] p-1"
                      >
                        {customerSuggestions.map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            role="option"
                            aria-selected={selectedCustomer?.id === item.id}
                            onClick={() => handleSelectCustomer(item)}
                            className="gk-focus flex w-full cursor-pointer items-center justify-between gap-2 rounded-[6px] px-2.5 py-2 text-left text-[12.5px] text-[var(--ink)] hover:bg-[var(--muted)]"
                          >
                            <div>
                              <div className="font-semibold">{item.name}</div>
                              <div className="tnum text-[11px] text-[var(--ink-muted)]">
                                {item.phone}
                              </div>
                            </div>
                            <div className="flex shrink-0 items-center gap-1.5">
                              <span className="rounded-full bg-[var(--muted)] px-2 py-0.5 text-[11px] font-semibold text-[var(--ink)]">
                                {item.deliveryPoints.length} punto(s)
                              </span>
                              {item.activeTodayOrders.length > 0 && (
                                <span className="rounded-full bg-[var(--warn-bg)] px-2 py-0.5 text-[11px] font-bold text-[var(--warn-fg)]">
                                  {item.activeTodayOrders.length} hoy
                                </span>
                              )}
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {selectedCustomer && (
                    <div
                      data-testid="saved-pins-list"
                      className="saved-pins mt-1 flex flex-col gap-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11.5px] font-semibold text-[var(--ink-muted)]">
                          Puntos de entrega guardados
                        </span>
                        <button
                          type="button"
                          disabled={interactionLocked}
                          onClick={handleNewAddress}
                          className="gk-focus min-h-[26px] cursor-pointer rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2 text-[11.5px] font-semibold text-[var(--ink)] disabled:cursor-not-allowed disabled:opacity-45"
                        >
                          Nuevo domicilio
                        </button>
                      </div>

                      {selectedCustomer.deliveryPoints.length > 0 ? (
                        selectedCustomer.deliveryPoints.map((point) => {
                          const isActive = selectedDeliveryPointId === point.id;
                          return (
                            <button
                              key={point.id}
                              type="button"
                              disabled={interactionLocked}
                              onClick={() => handleSelectDeliveryPoint(point)}
                              data-active={isActive ? 'true' : 'false'}
                              className={`pin-chip gk-focus flex cursor-pointer items-center justify-between gap-2 rounded-[8px] border px-2.5 py-2 text-left text-[12.5px] ${
                                isActive
                                  ? 'active border-[var(--accent)] bg-[var(--ok-bg)] text-[var(--ok-fg)]'
                                  : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]'
                              }`}
                            >
                              <div>
                                <strong className="block">{point.addressText}</strong>
                                {point.referencesText && (
                                  <small className="block text-[11px] opacity-95">
                                    Ref.: {point.referencesText}
                                  </small>
                                )}
                                <small className="tnum block text-[11px] opacity-90">
                                  Pin verificado · {point.lat.toFixed(5)}, {point.lng.toFixed(5)}
                                </small>
                              </div>
                              <span
                                className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                                  isActive
                                    ? 'bg-[var(--card)] text-[var(--ok-fg)]'
                                    : 'bg-[var(--muted)] text-[var(--ink)]'
                                }`}
                              >
                                {isActive ? 'Activo' : 'Elegir'}
                              </span>
                            </button>
                          );
                        })
                      ) : (
                        <div className="text-[11.5px] text-[var(--ink-muted)]">
                          Este cliente aún no tiene puntos verificados guardados.
                        </div>
                      )}
                    </div>
                  )}

                  {fieldErrors.customerName && (
                    <span className="text-[11.5px] text-[var(--danger-fg)]">
                      {fieldErrors.customerName[0]}
                    </span>
                  )}
                </div>

                <div className="flex flex-col gap-1 sm:col-span-2">
                  <label htmlFor="order-delivery-address" className="text-[12px] font-semibold">
                    Domicilio de entrega *
                  </label>
                  <input
                    id="order-delivery-address"
                    value={deliveryAddressText}
                    onChange={(e) => setDeliveryAddressText(e.target.value)}
                    placeholder="Blvd. Adolfo López Mateos 1420, Col. Industrial"
                    className="gk-focus min-h-[36px] rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 text-[13.5px] text-[var(--ink)]"
                  />
                  {fieldErrors.deliveryAddressText && (
                    <span className="text-[11.5px] text-[var(--danger-fg)]">
                      {fieldErrors.deliveryAddressText[0]}
                    </span>
                  )}
                </div>

                <div className="flex flex-col gap-1 sm:col-span-2">
                  <label
                    htmlFor="order-delivery-references"
                    className="flex items-center justify-between text-[12px] font-semibold"
                  >
                    <span>Referencias</span>
                    <span className="text-[11px] font-normal text-[var(--ink-muted)]">
                      Opcional
                    </span>
                  </label>
                  <input
                    id="order-delivery-references"
                    type="text"
                    value={deliveryReferencesText}
                    onChange={(e) => handleDeliveryReferencesChange(e.target.value)}
                    placeholder="Entre qué calles, color de fachada o puntos de referencia para el operador"
                    className="gk-focus min-h-[36px] rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 text-[13.5px] text-[var(--ink)]"
                  />
                  {fieldErrors.deliveryReferencesText && (
                    <span className="text-[11.5px] text-[var(--danger-fg)]">
                      {fieldErrors.deliveryReferencesText[0]}
                    </span>
                  )}
                </div>

                <div className="flex flex-col gap-1">
                  <label htmlFor="order-contact-phone" className="text-[12px] font-semibold">
                    Teléfono *
                  </label>
                  <input
                    id="order-contact-phone"
                    value={contactPhone}
                    onChange={(e) => handleContactPhoneChange(e.target.value)}
                    placeholder="477 812 3490"
                    className="gk-focus tnum min-h-[36px] rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 text-[13.5px] text-[var(--ink)]"
                  />
                  {fieldErrors.contactPhone && (
                    <span className="text-[11.5px] text-[var(--danger-fg)]">
                      {fieldErrors.contactPhone[0]}
                    </span>
                  )}
                </div>

                <div className="flex flex-col gap-1">
                  <label htmlFor="order-delivery-window" className="text-[12px] font-semibold">
                    Horarios de entrega *
                  </label>
                  <input
                    id="order-delivery-window"
                    value={deliveryWindowText}
                    onChange={(e) => setDeliveryWindowText(e.target.value)}
                    placeholder="08:00 a 14:00 y 16:00 a 18:00"
                    className="gk-focus min-h-[36px] rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 text-[13.5px] text-[var(--ink)]"
                  />
                  {fieldErrors.deliveryWindowText && (
                    <span className="text-[11.5px] text-[var(--danger-fg)]">
                      {fieldErrors.deliveryWindowText[0]}
                    </span>
                  )}
                </div>

                <div className="flex flex-col gap-1 sm:col-span-2">
                  <label
                    htmlFor="order-notes"
                    className="flex items-center justify-between text-[12px] font-semibold"
                  >
                    <span>Observaciones</span>
                    <span className="text-[11px] font-normal text-[var(--ink-muted)]">
                      Opcional
                    </span>
                  </label>
                  <textarea
                    id="order-notes"
                    rows={2}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Indicaciones de acceso o descarga"
                    className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1.5 text-[13.5px] text-[var(--ink)]"
                  />
                  {fieldErrors.notes && (
                    <span className="text-[11.5px] text-[var(--danger-fg)]">
                      {fieldErrors.notes[0]}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* pin-result-card (4 estados) */}
            {validating ? (
              <div
                data-testid="pin-result-card"
                data-state="validating"
                className="flex flex-col gap-1 rounded-[12px] border border-[var(--border)] bg-[var(--muted)] px-3.5 py-2.5 text-[13px] text-[var(--ink)]"
              >
                <div className="flex items-center justify-between gap-2 font-bold">
                  <span>Validando ruta desde el centro de distribución...</span>
                  <span className="font-mono text-[12px]">Consultando OSRM</span>
                </div>
                <div className="text-[12.5px]">
                  El guardado permanece deshabilitado hasta recibir respuesta vial del backend.
                </div>
              </div>
            ) : validation?.outcome === 'ruta_disponible' && pin ? (
              <div
                data-testid="pin-result-card"
                data-state="ruta_disponible"
                className="flex flex-col gap-1 rounded-[12px] border border-[var(--border)] bg-[var(--ok-bg)] px-3.5 py-2.5 text-[13px] text-[var(--ok-fg)]"
              >
                <div className="flex items-center justify-between gap-2 font-bold">
                  <span>
                    Ruta disponible ·{' '}
                    <span className="tnum">
                      {formatEtaMinutes(validation.etaSeconds ?? 0)} (
                      {formatDistanceKm(validation.distanceMeters ?? 0)})
                    </span>
                  </span>
                  <span className="tnum font-mono text-[12px]">
                    {pin.lat.toFixed(6)}, {pin.lng.toFixed(6)}
                  </span>
                </div>
                <div className="text-[12.5px]">
                  Primer tiempo estimado desde el centro de distribución. Coordenadas congeladas al
                  guardar.
                </div>
              </div>
            ) : validation?.outcome === 'fuera_de_cobertura' ? (
              <div
                data-testid="pin-result-card"
                data-state="fuera_de_cobertura"
                className="flex flex-col gap-1 rounded-[12px] border border-[var(--border)] bg-[var(--warn-bg)] px-3.5 py-2.5 text-[13px] text-[var(--warn-fg)]"
              >
                <div className="flex items-center justify-between gap-2 font-bold">
                  <span>Fuera de cobertura: mueve el pin a una vía transitable</span>
                  <span className="font-mono text-[12px]">Guardado bloqueado</span>
                </div>
                <div className="text-[12.5px]">
                  El servicio de ruteo no encontró acceso vial. Ajusta el pin en el mapa y vuelve a
                  validar.
                </div>
              </div>
            ) : validation?.outcome === 'ruteo_no_disponible' ? (
              <div
                data-testid="pin-result-card"
                data-state="ruteo_no_disponible"
                className="flex flex-col gap-1 rounded-[12px] border border-[var(--border)] bg-[var(--danger-bg)] px-3.5 py-2.5 text-[13px] text-[var(--danger-fg)]"
              >
                <div className="flex items-center justify-between gap-2 font-bold">
                  <span>Ruteo no disponible: el servicio interno no respondió</span>
                  <span className="font-mono text-[12px]">Incidente registrado</span>
                </div>
                <div className="text-[12.5px]">
                  No se puede guardar sin validación vial ni estimar tiempos a mano. Reintenta en
                  unos segundos.
                </div>
              </div>
            ) : (
              <div
                data-testid="pin-result-card"
                data-state="pending"
                className="flex flex-col gap-1 rounded-[12px] border border-[var(--border)] bg-[var(--muted)] px-3.5 py-2.5 text-[13px] text-[var(--ink)]"
              >
                <div className="flex items-center justify-between gap-2 font-bold">
                  <span>
                    {pin
                      ? 'Pin pendiente de validación vial'
                      : 'Coloca el pin en el mapa para validar ruta'}
                  </span>
                  {pin && (
                    <span className="tnum font-mono text-[12px]">
                      {pin.lat.toFixed(6)}, {pin.lng.toFixed(6)}
                    </span>
                  )}
                </div>
                <div className="text-[12.5px] text-[var(--ink-muted)]">
                  {pin
                    ? 'Pulsa Validar pin para calcular ruta y primer ETA desde el centro.'
                    : 'Haz clic en el mapa o busca una dirección para fijar el punto de entrega.'}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2 pt-0.5">
              <button
                type="button"
                disabled={!canValidate}
                onClick={handleValidatePin}
                className="gk-focus min-h-[36px] cursor-pointer rounded-[8px] border-0 bg-[var(--accent)] px-3.5 text-[13px] font-semibold text-[var(--accent-fg)] disabled:cursor-not-allowed disabled:opacity-45"
              >
                {validating ? 'Validando...' : 'Validar pin'}
              </button>
              <button
                type="submit"
                disabled={!canSave}
                className="gk-focus min-h-[36px] cursor-pointer rounded-[8px] border-0 bg-[var(--primary)] px-4 text-[13.5px] font-semibold text-[var(--primary-fg)] disabled:cursor-not-allowed disabled:opacity-45"
              >
                {submitting ? 'Guardando...' : 'Guardar pedido'}
              </button>
            </div>

            {formError && (
              <div
                role="alert"
                className="rounded-[8px] border border-[var(--border)] bg-[var(--danger-bg)] px-3.5 py-2.5 text-[12.5px] text-[var(--danger-fg)]"
              >
                {formError}
              </div>
            )}
          </form>
        </section>
          ) : (
            <section
              aria-label="Pedidos del día"
              className="gk-scrollbar-hidden flex min-w-0 flex-1 flex-col gap-3 p-4 lg:min-h-0 lg:overflow-y-auto"
            >
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="search"
                  aria-label="Buscar pedidos del día"
                  value={ordersQuery}
                  onChange={(e) => setOrdersQuery(e.target.value)}
                  placeholder="Buscar por folio ERP, cliente o domicilio..."
                  className="gk-focus min-h-[36px] min-w-[180px] flex-1 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 text-[13px] text-[var(--ink)]"
                />
                <select
                  aria-label="Filtrar por estado"
                  value={ordersStatusFilter}
                  onChange={(e) => setOrdersStatusFilter(e.target.value as '' | OrderStatus)}
                  className="gk-focus min-h-[36px] rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 text-[13px] text-[var(--ink)]"
                >
                  <option value="">Todos ({ordersCount})</option>
                  <option value="capturado">Capturado</option>
                  <option value="asignado">Asignado</option>
                  <option value="cancelacion_solicitada">Cancelación solicitada</option>
                  <option value="cancelado">Cancelado</option>
                </select>
              </div>

              {ordersError && (
                <div
                  role="alert"
                  className="flex items-center justify-between gap-2 rounded-[8px] border border-[var(--border)] bg-[var(--danger-bg)] px-3.5 py-2.5 text-[12.5px] text-[var(--danger-fg)]"
                >
                  <span>{ordersError}</span>
                  <button
                    type="button"
                    onClick={() => void fetchOrdersList({ q: ordersQuery, status: ordersStatusFilter })}
                    className="gk-focus cursor-pointer rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[12px] font-semibold text-[var(--ink)]"
                  >
                    Reintentar
                  </button>
                </div>
              )}

              {ordersLoading ? (
                <div
                  data-testid="orders-loading"
                  className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] px-4 py-6 text-center text-[13px] text-[var(--ink-muted)]"
                >
                  Cargando pedidos del día...
                </div>
              ) : ordersList.length === 0 ? (
                ordersError ? null : hasActiveOrdersFilters ? (
                  <div
                    data-testid="orders-empty-filtered"
                    className="flex flex-col items-center gap-2 rounded-[12px] border border-dashed border-[var(--border)] bg-[var(--card)] px-4 py-7 text-center"
                  >
                    <strong className="text-[13.5px]">
                      Sin coincidencias con los filtros actuales
                    </strong>
                    <span className="text-[12.5px] text-[var(--ink-muted)]">
                      Prueba con otro folio, nombre de cliente o cambia el estado seleccionado.
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setOrdersQuery('');
                        setOrdersStatusFilter('');
                      }}
                      className="gk-focus min-h-[32px] cursor-pointer rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3 text-[12.5px] font-semibold text-[var(--ink)]"
                    >
                      Limpiar filtros
                    </button>
                  </div>
                ) : (
                  <div
                    data-testid="orders-empty-today"
                    className="flex flex-col items-center gap-2 rounded-[12px] border border-dashed border-[var(--border)] bg-[var(--card)] px-4 py-7 text-center"
                  >
                    <strong className="text-[13.5px]">Sin pedidos capturados hoy (0)</strong>
                    <span className="text-[12.5px] text-[var(--ink-muted)]">
                      Los pedidos registrados en mostrador aparecerán aquí para editar datos o
                      cancelar.
                    </span>
                    <button
                      type="button"
                      onClick={() => setActiveTab('capture')}
                      className="gk-focus min-h-[32px] cursor-pointer rounded-[8px] border-0 bg-[var(--primary)] px-3 text-[12.5px] font-semibold text-[var(--primary-fg)]"
                    >
                      Capturar primer pedido
                    </button>
                  </div>
                )
              ) : (
                <div className="flex flex-col gap-2">
                  <div className="overflow-hidden rounded-[12px] border border-[var(--border)] bg-[var(--card)]">
                    <table className="w-full border-collapse" aria-label="Tabla de pedidos del día">
                      <thead>
                        <tr className="border-b border-[var(--border)] bg-[var(--surface)] text-left text-[11px] font-bold uppercase tracking-[0.04em] text-[var(--ink-muted)]">
                          <th className="px-2.5 py-2">Folio</th>
                          <th className="px-2.5 py-2">Cliente / Domicilio</th>
                          <th className="px-2.5 py-2">Estado</th>
                          <th className="px-2.5 py-2">1er ETA</th>
                        </tr>
                      </thead>
                      <tbody>
                        {ordersList.map((order) => {
                          const isSelected = selectedOrderId === order.id;
                          return (
                            <tr
                              key={order.id}
                              tabIndex={0}
                              aria-selected={isSelected}
                              onClick={() => handleSelectOrderRow(order.id)}
                              onKeyDown={(e) => handleOrderRowKeyDown(e, order.id)}
                              className={`gk-focus cursor-pointer border-b border-[var(--border)] last:border-b-0 ${
                                isSelected
                                  ? 'bg-[var(--muted)] outline-2 -outline-offset-2 outline-[var(--primary)]'
                                  : 'hover:bg-[var(--surface)]'
                              }`}
                            >
                              <td className="px-2.5 py-2 align-middle font-mono text-[12.5px] font-semibold">
                                {order.erpFolio}
                              </td>
                              <td className="px-2.5 py-2 align-middle text-[12.5px]">
                                <strong className="block font-semibold">
                                  {order.customerNameSnapshot}
                                </strong>
                                <span className="block text-[11.5px] text-[var(--ink-muted)]">
                                  {order.deliveryAddressSnapshot}
                                </span>
                              </td>
                              <td className="px-2.5 py-2 align-middle">
                                <span
                                  className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-bold ${getOrderStatusPillClass(order.status)}`}
                                >
                                  {formatOrderStatusLabel(order.status)}
                                </span>
                              </td>
                              <td className="tnum px-2.5 py-2 align-middle text-[12.5px]">
                                {formatEtaMinutes(order.initialEtaSeconds)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {ordersNextCursor && (
                    <button
                      type="button"
                      disabled={ordersLoadingMore}
                      onClick={() => void handleLoadMoreOrders()}
                      className="gk-focus min-h-[32px] cursor-pointer self-center rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3 text-[12.5px] font-semibold text-[var(--ink)] disabled:opacity-45"
                    >
                      {ordersLoadingMore ? 'Cargando...' : 'Cargar más pedidos'}
                    </button>
                  )}
                </div>
              )}

              {selectedOrderId && (
                <div
                  data-testid="order-detail-drawer"
                  className="flex flex-col gap-2.5 rounded-[12px] border border-[var(--border)] border-l-4 border-l-[var(--primary)] bg-[var(--surface)] p-3.5"
                >
                  {detailLoading && !activeOrderDetail ? (
                    <div className="text-[12.5px] text-[var(--ink-muted)]">
                      Cargando detalle del pedido...
                    </div>
                  ) : detailError && !activeOrderDetail ? (
                    <div
                      role="alert"
                      className="rounded-[8px] border border-[var(--border)] bg-[var(--danger-bg)] px-3 py-2 text-[12.5px] text-[var(--danger-fg)]"
                    >
                      {detailError}
                    </div>
                  ) : activeOrderDetail ? (
                    <>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[13px] font-bold">
                            {activeOrderDetail.erpFolio}
                          </span>
                          <span>·</span>
                          <strong className="text-[13px]">
                            {formatOrderStatusLabel(activeOrderDetail.status)}
                          </strong>
                        </div>
                        <span
                          className={`inline-block rounded-full px-2.5 py-0.5 text-[11px] font-bold ${getOrderStatusPillClass(activeOrderDetail.status)}`}
                        >
                          {activeOrderDetail.status === 'capturado'
                            ? 'Editable'
                            : activeOrderDetail.status === 'cancelado'
                              ? 'Cerrado'
                              : 'Solo lectura'}
                        </span>
                      </div>

                      {activeOrderDetail.status === 'capturado' && (
                        <div className="text-[12px] text-[var(--ink-muted)]">
                          Domicilio y pin quedan bloqueados después de guardar. Si la ubicación está
                          mal, cancela y recaptura.
                        </div>
                      )}

                      {activeOrderDetail.status === 'asignado' && (
                        <div className="rounded-[8px] border border-[var(--border)] bg-[var(--warn-bg)] px-3 py-2 text-[12.5px] text-[var(--warn-fg)]">
                          <strong className="block">Asignado a reparto · Solo lectura</strong>
                          Si el cliente cancela, envía una solicitud inmediata al supervisor.
                        </div>
                      )}

                      {activeOrderDetail.status === 'cancelacion_solicitada' && (
                        <div className="rounded-[8px] border border-[var(--border)] bg-[var(--warn-bg)] px-3 py-2 text-[12.5px] text-[var(--warn-fg)]">
                          <strong className="block">
                            Cancelación solicitada · Solo lectura
                          </strong>
                          El aviso ya está pendiente en el tablero del supervisor.
                        </div>
                      )}

                      {activeOrderDetail.status === 'cancelado' && (
                        <div className="rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3 py-2 text-[12.5px] text-[var(--ink-muted)]">
                          Cancelado en mostrador por{' '}
                          <strong className="text-[var(--ink)]">
                            {formatActorLabel(activeOrderDetail.cancelledBy, user)}
                          </strong>
                          {activeOrderDetail.cancelledAt && (
                            <>
                              {' '}
                              (<span className="tnum">
                                {formatTimeInTimezone(
                                  activeOrderDetail.cancelledAt,
                                  APP_TIMEZONE,
                                )}
                              </span>)
                            </>
                          )}
                          . Aviso publicado en tablero.
                        </div>
                      )}

                      {drawerSuccess && (
                        <div
                          role="status"
                          className="rounded-[8px] border border-[var(--border)] bg-[var(--ok-bg)] px-3 py-2 text-[12.5px] text-[var(--ok-fg)]"
                        >
                          {drawerSuccess}
                        </div>
                      )}

                      {drawerError && (
                        <div
                          role="alert"
                          className="rounded-[8px] border border-[var(--border)] bg-[var(--danger-bg)] px-3 py-2 text-[12.5px] text-[var(--danger-fg)]"
                        >
                          {drawerError}
                        </div>
                      )}

                      <form onSubmit={handleSaveOrderChanges} noValidate className="flex flex-col gap-2.5">
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          <div className="flex flex-col gap-1">
                            <label htmlFor="drawer-erp-folio" className="text-[12px] font-semibold">
                              Folio ERP
                            </label>
                            <input
                              id="drawer-erp-folio"
                              value={drawerErpFolio}
                              readOnly={!isDrawerEditable}
                              onChange={(e) => setDrawerErpFolio(e.target.value)}
                              className={`gk-focus min-h-[34px] rounded-[8px] border border-[var(--border)] px-2.5 font-mono text-[13px] ${
                                isDrawerEditable
                                  ? 'bg-[var(--card)] text-[var(--ink)]'
                                  : 'bg-[var(--muted)] text-[var(--ink-muted)]'
                              }`}
                            />
                            {drawerFieldErrors.erpFolio && (
                              <span className="text-[11.5px] text-[var(--danger-fg)]">
                                {drawerFieldErrors.erpFolio[0]}
                              </span>
                            )}
                          </div>

                          <div className="flex flex-col gap-1">
                            <label
                              htmlFor="drawer-probable-date"
                              className="text-[12px] font-semibold"
                            >
                              Fecha probable
                            </label>
                            <input
                              id="drawer-probable-date"
                              type="date"
                              value={drawerProbableDate}
                              min={isDrawerEditable ? todayInTz : undefined}
                              readOnly={!isDrawerEditable}
                              onChange={(e) => setDrawerProbableDate(e.target.value)}
                              className={`gk-focus tnum min-h-[34px] rounded-[8px] border border-[var(--border)] px-2.5 text-[13px] ${
                                isDrawerEditable
                                  ? 'bg-[var(--card)] text-[var(--ink)]'
                                  : 'bg-[var(--muted)] text-[var(--ink-muted)]'
                              }`}
                            />
                            {drawerFieldErrors.probableDeliveryDate && (
                              <span className="text-[11.5px] text-[var(--danger-fg)]">
                                {drawerFieldErrors.probableDeliveryDate[0]}
                              </span>
                            )}
                          </div>

                          <div className="flex flex-col gap-1 sm:col-span-2">
                            <label
                              htmlFor="drawer-customer-name"
                              className="text-[12px] font-semibold"
                            >
                              Cliente
                            </label>
                            <input
                              id="drawer-customer-name"
                              value={drawerCustomerName}
                              readOnly={!isDrawerEditable}
                              onChange={(e) => setDrawerCustomerName(e.target.value)}
                              className={`gk-focus min-h-[34px] rounded-[8px] border border-[var(--border)] px-2.5 text-[13px] ${
                                isDrawerEditable
                                  ? 'bg-[var(--card)] text-[var(--ink)]'
                                  : 'bg-[var(--muted)] text-[var(--ink-muted)]'
                              }`}
                            />
                            {drawerFieldErrors.customerName && (
                              <span className="text-[11.5px] text-[var(--danger-fg)]">
                                {drawerFieldErrors.customerName[0]}
                              </span>
                            )}
                          </div>

                          <div className="flex flex-col gap-1 sm:col-span-2">
                            <div className="flex items-center justify-between">
                              <label
                                htmlFor="drawer-address-locked"
                                className="text-[12px] font-semibold"
                              >
                                Domicilio
                              </label>
                              <span className="text-[11px] text-[var(--ink-muted)]">
                                Bloqueado · INV-12
                              </span>
                            </div>
                            <input
                              id="drawer-address-locked"
                              value={activeOrderDetail.deliveryAddressSnapshot}
                              readOnly
                              className="gk-focus min-h-[34px] cursor-not-allowed rounded-[8px] border border-[var(--border)] bg-[var(--muted)] px-2.5 text-[13px] text-[var(--ink-muted)]"
                            />
                            <div className="tnum flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-[var(--ink-muted)]">
                              <span className="font-mono">
                                Pin congelado: {activeOrderDetail.deliveryLat.toFixed(6)},{' '}
                                {activeOrderDetail.deliveryLng.toFixed(6)}
                              </span>
                              <span>
                                1er ETA: {formatEtaMinutes(activeOrderDetail.initialEtaSeconds)} (
                                {formatDistanceKm(activeOrderDetail.initialDistanceMeters)})
                              </span>
                            </div>
                          </div>

                          <div className="flex flex-col gap-1 sm:col-span-2">
                            <label htmlFor="drawer-references" className="text-[12px] font-semibold">
                              Referencias
                            </label>
                            <input
                              id="drawer-references"
                              type="text"
                              value={drawerReferences}
                              readOnly={!isDrawerEditable}
                              onChange={(e) => setDrawerReferences(e.target.value)}
                              className={`gk-focus min-h-[34px] rounded-[8px] border border-[var(--border)] px-2.5 text-[13px] ${
                                isDrawerEditable
                                  ? 'bg-[var(--card)] text-[var(--ink)]'
                                  : 'bg-[var(--muted)] text-[var(--ink-muted)]'
                              }`}
                            />
                            {drawerFieldErrors.deliveryReferencesText && (
                              <span className="text-[11.5px] text-[var(--danger-fg)]">
                                {drawerFieldErrors.deliveryReferencesText[0]}
                              </span>
                            )}
                          </div>

                          <div className="flex flex-col gap-1">
                            <label htmlFor="drawer-phone" className="text-[12px] font-semibold">
                              Teléfono
                            </label>
                            <input
                              id="drawer-phone"
                              value={drawerPhone}
                              readOnly={!isDrawerEditable}
                              onChange={(e) => setDrawerPhone(e.target.value)}
                              className={`gk-focus tnum min-h-[34px] rounded-[8px] border border-[var(--border)] px-2.5 text-[13px] ${
                                isDrawerEditable
                                  ? 'bg-[var(--card)] text-[var(--ink)]'
                                  : 'bg-[var(--muted)] text-[var(--ink-muted)]'
                              }`}
                            />
                            {drawerFieldErrors.contactPhone && (
                              <span className="text-[11.5px] text-[var(--danger-fg)]">
                                {drawerFieldErrors.contactPhone[0]}
                              </span>
                            )}
                          </div>

                          <div className="flex flex-col gap-1">
                            <label htmlFor="drawer-window" className="text-[12px] font-semibold">
                              Horarios de entrega
                            </label>
                            <input
                              id="drawer-window"
                              value={drawerWindow}
                              readOnly={!isDrawerEditable}
                              onChange={(e) => setDrawerWindow(e.target.value)}
                              className={`gk-focus min-h-[34px] rounded-[8px] border border-[var(--border)] px-2.5 text-[13px] ${
                                isDrawerEditable
                                  ? 'bg-[var(--card)] text-[var(--ink)]'
                                  : 'bg-[var(--muted)] text-[var(--ink-muted)]'
                              }`}
                            />
                            {drawerFieldErrors.deliveryWindowText && (
                              <span className="text-[11.5px] text-[var(--danger-fg)]">
                                {drawerFieldErrors.deliveryWindowText[0]}
                              </span>
                            )}
                          </div>

                          <div className="flex flex-col gap-1 sm:col-span-2">
                            <label htmlFor="drawer-notes" className="text-[12px] font-semibold">
                              Observaciones
                            </label>
                            <textarea
                              id="drawer-notes"
                              rows={2}
                              value={drawerNotes}
                              readOnly={!isDrawerEditable}
                              onChange={(e) => setDrawerNotes(e.target.value)}
                              className={`gk-focus rounded-[8px] border border-[var(--border)] px-2.5 py-1.5 text-[13px] ${
                                isDrawerEditable
                                  ? 'bg-[var(--card)] text-[var(--ink)]'
                                  : 'bg-[var(--muted)] text-[var(--ink-muted)]'
                              }`}
                            />
                            {drawerFieldErrors.notes && (
                              <span className="text-[11.5px] text-[var(--danger-fg)]">
                                {drawerFieldErrors.notes[0]}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="text-[11.5px] text-[var(--ink-muted)]">
                          Capturado por{' '}
                          <strong className="text-[var(--ink)]">
                            {formatActorLabel(activeOrderDetail.createdBy, user)}
                          </strong>{' '}
                          ·{' '}
                          <span className="tnum">
                            {formatTimeInTimezone(activeOrderDetail.createdAt, APP_TIMEZONE)}
                          </span>
                        </div>

                        {activeOrderDetail.status === 'capturado' && (
                          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                            <button
                              type="button"
                              disabled={drawerSaving}
                              onClick={() => openCancelModal('direct')}
                              className="gk-focus min-h-[34px] cursor-pointer rounded-[8px] border border-[var(--danger-fg)] bg-[var(--danger-bg)] px-3 text-[12.5px] font-semibold text-[var(--danger-fg)] disabled:opacity-45"
                            >
                              Cancelar pedido directo
                            </button>
                            <button
                              type="submit"
                              disabled={!isDrawerDirty || drawerSaving}
                              className="gk-focus min-h-[34px] cursor-pointer rounded-[8px] border-0 bg-[var(--primary)] px-3.5 text-[13px] font-semibold text-[var(--primary-fg)] disabled:cursor-not-allowed disabled:opacity-45"
                            >
                              {drawerSaving ? 'Guardando...' : 'Guardar cambios'}
                            </button>
                          </div>
                        )}

                        {activeOrderDetail.status === 'asignado' && (
                          <div className="flex justify-end pt-1">
                            <button
                              type="button"
                              onClick={() => openCancelModal('request')}
                              className="gk-focus min-h-[34px] cursor-pointer rounded-[8px] border border-[var(--danger-fg)] bg-[var(--danger-bg)] px-3 text-[12.5px] font-semibold text-[var(--danger-fg)]"
                            >
                              Solicitar cancelación al supervisor
                            </button>
                          </div>
                        )}
                      </form>

                      {selectedOrderAudit.length > 0 && (
                        <div className="mt-1 border-t border-[var(--border)] pt-2">
                          <div className="mb-1 text-[11px] font-bold uppercase tracking-[0.04em] text-[var(--ink-muted)]">
                            Historial de auditoría
                          </div>
                          <ul
                            data-testid="order-audit-list"
                            className="m-0 flex list-none flex-col gap-1 p-0 text-[12px]"
                          >
                            {selectedOrderAudit.map((ev) => (
                              <li
                                key={ev.id}
                                className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] bg-[var(--card)] px-2.5 py-1.5"
                              >
                                <span>
                                  <strong>{formatAuditEventLabel(ev.eventType)}</strong> ·{' '}
                                  <span className="text-[var(--ink-muted)]">
                                    {formatActorLabel(ev.authorId, user)}
                                  </span>
                                </span>
                                <span className="tnum text-[11px] text-[var(--ink-muted)]">
                                  {formatTimeInTimezone(ev.createdAt, APP_TIMEZONE)}
                                </span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </>
                  ) : null}
                </div>
              )}
            </section>
          )}
        </aside>

        <section
          aria-label="Mapa de pin verificado"
          className="relative flex min-h-[460px] flex-col overflow-hidden bg-[var(--map-bg)] lg:h-full lg:min-h-0"
        >
          <div className="pointer-events-none absolute left-3 right-3 top-3 z-10 flex flex-wrap items-start justify-between gap-2.5">
            <div className="flex flex-col gap-2">
              <div className="pointer-events-auto flex items-center gap-2 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3 py-1.5 text-[12.5px]">
                <strong>{activeTab === 'orders' ? 'Pin congelado:' : 'Pin de entrega:'}</strong>
                <span>
                  {activeTab === 'orders' ? (
                    activeMapPin ? (
                      <span className="tnum font-mono">
                        {activeMapPin.lat.toFixed(6)}, {activeMapPin.lng.toFixed(6)} · Solo lectura
                      </span>
                    ) : (
                      'Selecciona un pedido para ver su pin congelado'
                    )
                  ) : activeMapPin ? (
                    <span className="tnum font-mono">
                      {activeMapPin.lat.toFixed(6)}, {activeMapPin.lng.toFixed(6)}
                    </span>
                  ) : (
                    'Haz clic o arrastra el pin en el mapa'
                  )}
                </span>
              </div>
            </div>

            <div className="pointer-events-auto tnum flex items-center gap-1.5 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3 py-1.5 text-[12.5px]">
              <span>1er ETA:</span>
              <strong>{etaPillText}</strong>
            </div>
          </div>

          {useGoogleMaps ? (
            <MapErrorBoundary onError={() => setMapsFailed(true)}>
              <APIProvider
                apiKey={googleMapsApiKey}
                libraries={['places', 'marker']}
                onError={() => setMapsFailed(true)}
              >
                {activeTab === 'capture' && (
                  <div className="pointer-events-none absolute left-3 top-14 z-10">
                    <PlacesSearchControl
                      key={placesSessionKey}
                      biasCenter={initialCenter}
                      disabled={!centerConfigured || interactionLocked}
                      onSelectPlace={handleSelectPlace}
                    />
                  </div>
                )}
                <Map
                  defaultCenter={initialCenter}
                  center={activeMapCenter}
                  zoom={activeTab === 'orders' ? 15 : captureZoom}
                  mapId="geokontrol-mostrador"
                  mapTypeControl
                  onCenterChanged={(ev) => {
                    if (activeTab === 'capture') {
                      setCameraCenter(ev.detail.center);
                    }
                  }}
                  onZoomChanged={(ev) => {
                    if (activeTab === 'capture' && Number.isFinite(ev.detail.zoom)) {
                      setCaptureZoom(ev.detail.zoom);
                    }
                  }}
                  onClick={(ev) => {
                    if (activeTab === 'capture' && !interactionLocked && ev.detail.latLng) {
                      updatePin(ev.detail.latLng.lat, ev.detail.latLng.lng);
                    }
                  }}
                  className="h-full min-h-[460px] w-full flex-1 lg:min-h-0"
                >
                  {activeMapDistributionCenter && (
                    <AdvancedMarker
                      position={activeMapDistributionCenter}
                      title="Centro de distribución"
                    />
                  )}
                  {activeMapPin && (
                    <AdvancedMarker
                      position={activeMapPin}
                      draggable={!mapReadOnly}
                      title={
                        activeTab === 'orders' ? 'Pin congelado de entrega' : 'Pin de entrega'
                      }
                      onDragEnd={(ev) => {
                        if (activeTab === 'capture' && !interactionLocked && ev.latLng) {
                          updatePin(ev.latLng.lat(), ev.latLng.lng());
                        }
                      }}
                    />
                  )}
                  <RoutePreviewOverlay
                    validation={validation}
                    pin={pin}
                    active={activeTab === 'capture'}
                    lastFittedValidationIdRef={lastFittedValidationIdRef}
                  />
                </Map>
              </APIProvider>
            </MapErrorBoundary>
          ) : (
            <MostradorFallbackMap
              mapCenter={activeTab === 'orders' ? activeMapCenter : initialCenter}
              distributionCenter={activeMapDistributionCenter}
              pin={activeMapPin}
              validation={activeTab === 'capture' ? validation : null}
              disabled={mapReadOnly}
              onSelectCoords={updatePin}
            />
          )}

          <div className="absolute bottom-3 left-3 z-10 flex flex-wrap gap-3 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3 py-2 text-[12px]">
            <div className="inline-flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-full bg-[var(--primary)]" />
              <span>Centro de distribución</span>
            </div>
            <div className="inline-flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-full bg-[var(--accent)]" />
              <span>Pin único de entrega</span>
            </div>
            {activeTab === 'capture' &&
              validation?.outcome === 'ruta_disponible' &&
              (validation.routeGeometry?.length ?? 0) >= 2 && (
                <div data-testid="route-preview-legend" className="inline-flex items-center gap-1.5">
                  <span className="inline-block h-0.5 w-4 rounded bg-[var(--primary)]" />
                  <span>Vista previa vial</span>
                </div>
              )}
          </div>
        </section>
      </main>

      {cancelModalMode && activeOrderDetail && (
        <div
          data-testid="cancel-order-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="cancel-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              closeCancelModal();
            }
          }}
          className="fixed inset-0 z-30 flex items-center justify-center bg-slate-900/55 p-5"
        >
          <div className="flex w-full max-w-[440px] flex-col gap-3 rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-5 text-[var(--ink)]">
            <div className="flex items-center justify-between gap-2">
              <h3 id="cancel-modal-title" className="m-0 text-[16px] font-bold">
                {cancelModalMode === 'direct'
                  ? 'Confirmar cancelación directa'
                  : 'Solicitar cancelación al supervisor'}
              </h3>
              <button
                type="button"
                aria-label="Cerrar modal"
                disabled={cancelSubmitting}
                onClick={closeCancelModal}
                className="gk-focus cursor-pointer rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-[12.5px] font-semibold text-[var(--ink)] disabled:opacity-45"
              >
                ✕
              </button>
            </div>

            <div className="text-[13px]">
              {cancelModalMode === 'direct' ? (
                <>
                  El pedido <span className="font-mono font-bold">{activeOrderDetail.erpFolio}</span>{' '}
                  pasará a estado <strong>Cancelado</strong> sin intervención del supervisor y
                  publicará un aviso informativo en el tablero.
                </>
              ) : (
                <>
                  El pedido <span className="font-mono font-bold">{activeOrderDetail.erpFolio}</span>{' '}
                  ya está asignado a reparto. Se enviará una solicitud de cancelación pendiente al
                  tablero del supervisor.
                </>
              )}
            </div>

            <div className="flex flex-col gap-1">
              <label
                htmlFor="cancel-reason-input"
                className="flex items-center justify-between text-[12px] font-semibold"
              >
                <span>Motivo breve</span>
                <span className="text-[11px] font-normal text-[var(--ink-muted)]">Opcional</span>
              </label>
              <input
                id="cancel-reason-input"
                value={cancelReason}
                maxLength={500}
                disabled={cancelSubmitting}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="Ej. Error en pin de entrega; se capturará nuevo pedido."
                className="gk-focus min-h-[36px] rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 text-[13px] text-[var(--ink)]"
              />
            </div>

            {cancelModalError && (
              <div
                role="alert"
                className="rounded-[8px] border border-[var(--border)] bg-[var(--danger-bg)] px-3 py-2 text-[12.5px] text-[var(--danger-fg)]"
              >
                {cancelModalError}
              </div>
            )}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={cancelSubmitting}
                onClick={closeCancelModal}
                className="gk-focus min-h-[34px] cursor-pointer rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3 text-[12.5px] font-semibold text-[var(--ink)] disabled:opacity-45"
              >
                Volver
              </button>
              <button
                type="button"
                disabled={cancelSubmitting}
                onClick={() => void handleConfirmCancelModal()}
                className="gk-focus min-h-[34px] cursor-pointer rounded-[8px] border border-[var(--danger-fg)] bg-[var(--danger-bg)] px-3 text-[12.5px] font-semibold text-[var(--danger-fg)] disabled:opacity-45"
              >
                {cancelSubmitting
                  ? 'Procesando...'
                  : cancelModalMode === 'direct'
                    ? 'Confirmar cancelación'
                    : 'Enviar solicitud'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
