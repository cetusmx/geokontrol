import React, {
  Component,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type MouseEvent,
} from 'react';
import { useNavigate } from 'react-router-dom';
import {
  APIProvider,
  AdvancedMarker,
  Map,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  ERROR_CODES,
  getTodayInTimezone,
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

  return (
    <svg
      data-testid="mostrador-fallback-map"
      viewBox="0 0 800 620"
      preserveAspectRatio="xMidYMid slice"
      onClick={handleSvgClick}
      className="h-full min-h-[460px] w-full flex-1 cursor-crosshair"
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

  // 7 capture fields
  const [erpFolio, setErpFolio] = useState('');
  const [probableDeliveryDate, setProbableDeliveryDate] = useState(todayInTz);
  const [customerName, setCustomerName] = useState('');
  const [deliveryAddressText, setDeliveryAddressText] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [deliveryWindowText, setDeliveryWindowText] = useState('');
  const [notes, setNotes] = useState('');

  // Map & pin validation state
  const [pin, setPin] = useState<LatLng | null>(null);
  const [cameraCenter, setCameraCenter] = useState<LatLng>(initialCenter);
  const [validation, setValidation] = useState<ValidatePinResponse | null>(null);
  const [validating, setValidating] = useState(false);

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
  const activePinRef = useRef<LatLng | null>(pin);
  activePinRef.current = pin;

  useEffect(() => {
    if (!pin && distributionCenter) {
      setCameraCenter(distributionCenter);
    }
  }, [distributionCenter, pin]);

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

  const handleSelectPlace = (place: {
    lat: number;
    lng: number;
    formattedAddress: string | null;
  }) => {
    if (interactionLocked) return;
    updatePin(place.lat, place.lng);
    if (deliveryAddressText.trim() === '' && place.formattedAddress) {
      setDeliveryAddressText(place.formattedAddress);
    }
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
        customerName,
        deliveryAddressText,
        contactPhone,
        deliveryWindowText,
        notes: notes.trim() ? notes : null,
        lat: pin.lat,
        lng: pin.lng,
        validationId: validation.validationId,
      });

      setSaveSuccess({
        erpFolio: res.order.erpFolio,
        initialEtaSeconds: res.order.initialEtaSeconds,
        initialDistanceMeters: res.order.initialDistanceMeters,
      });
      setErpFolio('');
      setProbableDeliveryDate(getTodayInTimezone(APP_TIMEZONE));
      setCustomerName('');
      setDeliveryAddressText('');
      setContactPhone('');
      setDeliveryWindowText('');
      setNotes('');
      setPin(null);
      setValidation(null);
      setCameraCenter(distributionCenter ?? defaultCenter);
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

  const etaPillText = validating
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

  const useGoogleMaps = Boolean(googleMapsApiKey && !mapsFailed);

  return (
    <div className="flex min-h-screen flex-col bg-[var(--surface)] text-[var(--ink)]">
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

      <main className="grid flex-1 grid-cols-1 lg:grid-cols-[40fr_60fr]">
        <section
          aria-label="Capturar pedido"
          className="flex min-w-0 flex-col gap-3 border-b border-[var(--border)] bg-[var(--surface)] p-4 lg:border-b-0 lg:border-r"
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
                  <label htmlFor="order-customer-name" className="text-[12px] font-semibold">
                    Cliente *
                  </label>
                  <input
                    id="order-customer-name"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="Constructora del Bajío S.A."
                    className="gk-focus min-h-[36px] rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 text-[13.5px] text-[var(--ink)]"
                  />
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

                <div className="flex flex-col gap-1">
                  <label htmlFor="order-contact-phone" className="text-[12px] font-semibold">
                    Teléfono *
                  </label>
                  <input
                    id="order-contact-phone"
                    value={contactPhone}
                    onChange={(e) => setContactPhone(e.target.value)}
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

        <section
          aria-label="Mapa de pin verificado"
          className="relative flex min-h-[460px] flex-col overflow-hidden bg-[var(--map-bg)]"
        >
          <div className="pointer-events-none absolute left-3 right-3 top-3 z-10 flex flex-wrap items-start justify-between gap-2.5">
            <div className="flex flex-col gap-2">
              <div className="pointer-events-auto flex items-center gap-2 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3 py-1.5 text-[12.5px]">
                <strong>Pin de entrega:</strong>
                <span>
                  {pin ? (
                    <span className="tnum font-mono">
                      {pin.lat.toFixed(6)}, {pin.lng.toFixed(6)}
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
                <div className="pointer-events-none absolute left-3 top-14 z-10">
                  <PlacesSearchControl
                    biasCenter={initialCenter}
                    disabled={!centerConfigured || interactionLocked}
                    onSelectPlace={handleSelectPlace}
                  />
                </div>
                <Map
                  defaultCenter={initialCenter}
                  center={cameraCenter}
                  defaultZoom={13}
                  mapId="geokontrol-mostrador"
                  mapTypeControl
                  onCenterChanged={(ev) => setCameraCenter(ev.detail.center)}
                  onClick={(ev) => {
                    if (!interactionLocked && ev.detail.latLng) {
                      updatePin(ev.detail.latLng.lat, ev.detail.latLng.lng);
                    }
                  }}
                  className="h-full min-h-[460px] w-full flex-1"
                >
                  {distributionCenter && (
                    <AdvancedMarker position={distributionCenter} title="Centro de distribución" />
                  )}
                  {pin && (
                    <AdvancedMarker
                      position={pin}
                      draggable={!interactionLocked}
                      title="Pin de entrega"
                      onDragEnd={(ev) => {
                        if (!interactionLocked && ev.latLng) {
                          updatePin(ev.latLng.lat(), ev.latLng.lng());
                        }
                      }}
                    />
                  )}
                </Map>
              </APIProvider>
            </MapErrorBoundary>
          ) : (
            <MostradorFallbackMap
              mapCenter={initialCenter}
              distributionCenter={distributionCenter}
              pin={pin}
              validation={validation}
              disabled={interactionLocked}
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
          </div>
        </section>
      </main>
    </div>
  );
}
