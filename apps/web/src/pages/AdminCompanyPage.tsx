import {
  Component,
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { APIProvider, AdvancedMarker, Map } from '@vis.gl/react-google-maps';
import { ERROR_CODES, type AdminCorralon, type AdminTracking, type AdminTrackingSettings } from '@geokontrol/core';
import { api, formatApiError, ApiError } from '../lib/api.js';
import { APP_TIMEZONE, formatLastChange } from '../lib/datetime.js';
import { getDefaultMapCenter } from '../lib/map.js';
import { useAuth } from '../auth/AuthContext.js';
import { AdminLayout } from '../components/AdminLayout.js';
import { PinCaptureBlock } from './admin/PinCaptureBlock.js';
import { TrackingSettingsPanel } from './admin/TrackingSettingsPanel.js';
import type { CatalogStrip } from './admin/CatalogListPanel.js';

class CompanyMapErrorBoundary extends Component<
  { onError: () => void; children: ReactNode },
  { hasError: boolean }
> {
  constructor(props: { onError: () => void; children: ReactNode }) {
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
    if (this.state.hasError) return null;
    return this.props.children;
  }
}

function getDefaultCenter(): { lat: number; lng: number } {
  // Una variable vacía no puede centrar el mapa en `0,0` (E05-REQ-18).
  return getDefaultMapCenter();
}

export function AdminCompanyPage() {
  const { refreshMe } = useAuth();
  const defaultCenter = getDefaultCenter();
  const googleMapsApiKey = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) || '';
  const [mapsFailed, setMapsFailed] = useState(false);

  const [legalName, setLegalName] = useState('');
  const [tradeName, setTradeName] = useState('');
  const [rfc, setRfc] = useState('');
  const [phone, setPhone] = useState('');
  const [addressText, setAddressText] = useState('');
  const [latInput, setLatInput] = useState('');
  const [lngInput, setLngInput] = useState('');
  const [cameraCenter, setCameraCenter] = useState<{ lat: number; lng: number }>(defaultCenter);
  const [hasSavedPin, setHasSavedPin] = useState(false);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [okMessage, setOkMessage] = useState<string | null>(null);

  /* ------------------- corralón y parámetros del seguimiento ------------------ */

  const [tracking, setTracking] = useState<AdminTracking | null>(null);
  const [trackingLoading, setTrackingLoading] = useState(true);
  const [trackingFailed, setTrackingFailed] = useState(false);
  const [trackingStrip, setTrackingStrip] = useState<CatalogStrip | null>(null);

  const [corralonName, setCorralonName] = useState('Corralón');
  const [corralonRadius, setCorralonRadius] = useState('200');
  const [corralonLatInput, setCorralonLatInput] = useState('');
  const [corralonLngInput, setCorralonLngInput] = useState('');
  const [corralonSaving, setCorralonSaving] = useState(false);
  const [corralonPinError, setCorralonPinError] = useState<string | null>(null);
  const [corralonNameError, setCorralonNameError] = useState<string | null>(null);
  const [corralonRadiusError, setCorralonRadiusError] = useState<string | null>(null);

  // Los campos tal como están ahora, para decidir si una relectura puede
  // hidratarlos sin borrar lo que el administrador tecleó.
  const corralonFieldsRef = useRef({
    name: corralonName,
    radius: corralonRadius,
    lat: corralonLatInput,
    lng: corralonLngInput,
  });
  useEffect(() => {
    corralonFieldsRef.current = {
      name: corralonName,
      radius: corralonRadius,
      lat: corralonLatInput,
      lng: corralonLngInput,
    };
  }, [corralonName, corralonRadius, corralonLatInput, corralonLngInput]);

  const hydrateCorralon = useCallback((corralon: AdminCorralon) => {
    setCorralonName(corralon.name);
    setCorralonRadius(String(corralon.radiusM));
    setCorralonLatInput(corralon.lat.toFixed(6));
    setCorralonLngInput(corralon.lng.toFixed(6));
  }, []);

  const applyTracking = useCallback(
    (data: AdminTracking) => {
      setTracking(data);
      // Toda lectura exitosa borra el aviso de la lectura fallida anterior.
      setTrackingFailed(false);
      if (data.corralon) hydrateCorralon(data.corralon);
    },
    [hydrateCorralon],
  );

  /**
   * Lectura del seguimiento, compartida por el montaje y por `Reintentar`:
   * declara la carga, aplica lo leído y deja limpio el aviso de fallo.
   */
  const loadTracking = useCallback(async () => {
    setTrackingLoading(true);
    try {
      applyTracking(await api.getTrackingAdmin());
    } catch {
      setTrackingFailed(true);
    } finally {
      setTrackingLoading(false);
    }
  }, [applyTracking]);

  const applyCorralon = (corralon: AdminCorralon) => {
    setTracking((prev) => (prev ? { ...prev, corralon } : prev));
    hydrateCorralon(corralon);
  };

  const applyTrackingSettings = (settings: AdminTrackingSettings) => {
    setTracking((prev) => (prev ? { ...prev, settings } : prev));
  };

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const data = await api.getCompany();
        if (!active) return;
        setLegalName(data.legalName);
        setTradeName(data.tradeName);
        setRfc(data.rfc ?? '');
        setPhone(data.phone ?? '');
        setAddressText(data.addressText);
        if (data.distCenterLat !== null && data.distCenterLng !== null) {
          setLatInput(data.distCenterLat.toFixed(6));
          setLngInput(data.distCenterLng.toFixed(6));
          setCameraCenter({ lat: data.distCenterLat, lng: data.distCenterLng });
          setHasSavedPin(true);
        } else {
          setLatInput('');
          setLngInput('');
          setCameraCenter(defaultCenter);
          setHasSavedPin(false);
        }
      } catch (err) {
        if (!active) return;
        setErrorMessage(
          formatApiError(err, 'No se pudo cargar la configuración de empresa.'),
        );
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  /**
   * El seguimiento se lee aparte de la empresa: una lectura fallida no borra el
   * formulario de empresa y viceversa. Sin corralón la tarjeta arranca con el
   * nombre y el radio por defecto del contrato (`AD-39`) y el pin vacío.
   */
  useEffect(() => {
    void loadTracking();
  }, [loadTracking]);

  /** Un campo numérico vacío viaja como `null`: nunca como `0`. */
  const coordinateOrNull = (value: string): number | null => {
    const trimmed = value.trim();
    if (trimmed === '') return null;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  };

  const handleCorralonSubmit = async (event: FormEvent) => {
    event.preventDefault();
    // Sin la lectura resuelta no se sabe si el `PUT` actualiza o crea.
    if (corralonSaving || trackingLoading || tracking === null) return;

    setTrackingStrip(null);
    setCorralonPinError(null);
    setCorralonNameError(null);
    setCorralonRadiusError(null);
    setCorralonSaving(true);

    try {
      const saved = await api.updateCorralon({
        name: corralonName.trim(),
        lat: coordinateOrNull(corralonLatInput),
        lng: coordinateOrNull(corralonLngInput),
        // Un radio no numérico viaja como `null` y la API responde `fields.radiusM`.
        radiusM: Number(corralonRadius.trim()),
      });
      applyCorralon(saved);
      setTrackingStrip({
        kind: 'ok',
        text: `Corralón guardado: ${saved.name}, radio de ${saved.radiusM} m.`,
      });
    } catch (err) {
      if (err instanceof ApiError && err.code === ERROR_CODES.VALIDATION_ERROR && err.fields) {
        let firstMessage: string | undefined;
        for (const [path, messages] of Object.entries(err.fields)) {
          const key = path.split('.').pop() ?? path;
          const message = messages[0];
          if (!message) continue;
          if (key === 'pin') setCorralonPinError(message);
          else if (key === 'name') setCorralonNameError(message);
          else if (key === 'radiusM') setCorralonRadiusError(message);
          // `corralon` —el índice del único activo— no tiene campo propio: su
          // mensaje va a la franja; los demás campos también se repiten ahí.
          firstMessage ??= message;
        }
        setTrackingStrip({
          kind: 'danger',
          text: firstMessage ?? 'No se guardó el corralón: revisa los campos marcados.',
        });
      } else {
        setTrackingStrip({
          kind: 'danger',
          text: formatApiError(err, 'No se guardó el corralón.'),
        });
      }
    } finally {
      setCorralonSaving(false);
    }
  };

  const corralonConfigured = tracking?.corralon?.isActive === true;
  const corralonInactive = tracking !== null && tracking.corralon !== null && !corralonConfigured;
  // La píldora solo habla cuando la lectura llegó: mientras carga o si falló no
  // hay hecho que declarar y «pendiente» sería una conclusion inventada.
  const corralonKnown = tracking !== null && !trackingFailed;
  // La clave remonta el bloque una vez que la lectura trae el corralón, para que
  // el mapa encuadre el pin guardado; con la misma fila no se vuelve a montar.
  const corralonPinKey = tracking?.corralon?.id ?? 'corralon-nuevo';
  // `updated_by` pinta el último cambio y, sin él, el autor del alta; sin fila,
  // no hay cambio que fechar.
  const corralonLastChange = tracking?.corralon
    ? formatLastChange(
        tracking.corralon.updatedByName,
        tracking.corralon.updatedAt,
        APP_TIMEZONE,
      )
    : 'sin corralón registrado todavía';

  useEffect(() => {
    if (!googleMapsApiKey) return;
    const win = window as unknown as { gm_authFailure?: () => void };
    const prevHandler = win.gm_authFailure;
    win.gm_authFailure = () => {
      // El manejador previo puede ser de otra pantalla: se respeta antes de
      // cambiar al respaldo.
      if (typeof prevHandler === 'function') prevHandler();
      setMapsFailed(true);
    };
    return () => {
      win.gm_authFailure = prevHandler;
    };
  }, [googleMapsApiKey]);

  const parsedLat = latInput.trim() === '' ? null : Number(latInput);
  const parsedLng = lngInput.trim() === '' ? null : Number(lngInput);
  const pinValid =
    parsedLat !== null &&
    parsedLng !== null &&
    Number.isFinite(parsedLat) &&
    Number.isFinite(parsedLng) &&
    parsedLat >= -90 &&
    parsedLat <= 90 &&
    parsedLng >= -180 &&
    parsedLng <= 180;

  const setCoordinates = (lat: number, lng: number) => {
    setLatInput(lat.toFixed(6));
    setLngInput(lng.toFixed(6));
    setCameraCenter({ lat, lng });
  };

  const handleFallbackMapClick = (event: MouseEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const relX = (event.clientX - rect.left) / rect.width - 0.5;
    const relY = 0.5 - (event.clientY - rect.top) / rect.height;
    const lat = Number((defaultCenter.lat + relY * 0.08).toFixed(6));
    const lng = Number((defaultCenter.lng + relX * 0.1).toFixed(6));
    setCoordinates(lat, lng);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setErrorMessage(null);
    setOkMessage(null);

    if (!pinValid) {
      setErrorMessage('Define coordenadas válidas para el centro de distribución (lat [-90, 90], lng [-180, 180]).');
      return;
    }

    setSaving(true);
    try {
      // Sin corralón antes de guardar, el `PUT` pudo sembrarlo (`REQ-02`) y la
      // tarjeta de abajo tiene que reflejarlo. Con corralón ya existente la
      // siembra no escribe nada, así que no se relee: una relectura pisaría lo
      // que el administrador tenga tecleado en la tarjeta del patio.
      const hadCorralon = tracking !== null && tracking.corralon !== null;
      const updated = await api.updateCompany({
        legalName: legalName.trim(),
        tradeName: tradeName.trim(),
        rfc: rfc.trim() || null,
        phone: phone.trim() || null,
        addressText: addressText.trim(),
        distCenterLat: parsedLat!,
        distCenterLng: parsedLng!,
      });
      setHasSavedPin(updated.distCenterLat !== null && updated.distCenterLng !== null);
      await refreshMe();
      if (!hadCorralon) {
        // Solo se relee el corralón: la identidad de `settings` no cambia y el
        // panel de parámetros no se reinicia. Si la lectura falla, la empresa ya
        // quedó guardada y la tarjeta conserva su último estado conocido.
        try {
          const fresh = await api.getTrackingAdmin();
          setTracking((prev) => (prev ? { ...prev, corralon: fresh.corralon } : fresh));
          setTrackingFailed(false);
          if (fresh.corralon) {
            // Los campos se hidratan solo si nadie los tocó: el valor por
            // defecto del formulario no es una decisión del administrador.
            const fields = corralonFieldsRef.current;
            const untouched =
              fields.name === 'Corralón' &&
              fields.radius === '200' &&
              fields.lat.trim() === '' &&
              fields.lng.trim() === '';
            if (untouched) hydrateCorralon(fresh.corralon);
          }
        } catch {
          // El guardado de la empresa no depende de la lectura del patio.
        }
      }
      setOkMessage('Empresa y centro de distribución guardados.');
    } catch (err) {
      setOkMessage(null);
      setErrorMessage(formatApiError(err, 'Error al guardar la configuración de empresa.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <AdminLayout>
      <div className="flex flex-col gap-3.5">
        <div>
          <h1 className="m-0 text-[20px] font-bold tracking-[-0.02em]">
            Empresa y centro de distribución
          </h1>
          <p className="mt-0.5 text-[13px] text-[var(--ink-muted)]">
            Datos de la empresa e instalación única (AD-1) y punto de origen para cálculos viales en OSRM.
          </p>
        </div>

        {!loading && !hasSavedPin && (
          <div
            role="status"
            className="rounded-[8px] border border-[var(--border)] bg-[var(--warn-bg)] px-3.5 py-2.5 text-[13px] text-[var(--warn-fg)]"
          >
            <strong>Centro de distribución sin configurar:</strong> mientras no guardes este pin, el mostrador bloqueará la validación de pedidos nuevos.
          </div>
        )}

        {errorMessage && (
          <div
            role="alert"
            className="rounded-[8px] border border-[var(--border)] bg-[var(--danger-bg)] px-3.5 py-2.5 text-[13px] text-[var(--danger-fg)]"
          >
            {errorMessage}
          </div>
        )}

        {okMessage && (
          <div
            role="status"
            className="rounded-[8px] border border-[var(--border)] bg-[var(--ok-bg)] px-3.5 py-2.5 text-[13px] text-[var(--ok-fg)]"
          >
            {okMessage}
          </div>
        )}

        <div className="grid grid-cols-1 items-stretch gap-4 lg:grid-cols-[42fr_58fr]">
          <form
            onSubmit={handleSubmit}
            className="flex flex-col gap-2.5 rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-4"
          >
            <div className="flex flex-col gap-1">
              <label htmlFor="company-legal-name" className="text-[12px] font-semibold">
                Razón social *
              </label>
              <input
                id="company-legal-name"
                required
                value={legalName}
                onChange={(e) => setLegalName(e.target.value)}
                placeholder="Materiales del Bajío S.A. de C.V."
                className="gk-focus min-h-[36px] rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 text-[13.5px] text-[var(--ink)]"
              />
            </div>

            <div className="flex flex-col gap-1">
              <label htmlFor="company-trade-name" className="text-[12px] font-semibold">
                Nombre comercial / centro de distribución *
              </label>
              <input
                id="company-trade-name"
                required
                value={tradeName}
                onChange={(e) => setTradeName(e.target.value)}
                placeholder="Matriz Norte · Blvd. Aeropuerto"
                className="gk-focus min-h-[36px] rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 text-[13.5px] text-[var(--ink)]"
              />
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div className="flex flex-col gap-1">
                <label htmlFor="company-rfc" className="text-[12px] font-semibold">
                  RFC
                </label>
                <input
                  id="company-rfc"
                  value={rfc}
                  onChange={(e) => setRfc(e.target.value)}
                  className="gk-focus min-h-[36px] rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 font-mono text-[13px] text-[var(--ink)]"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="company-phone" className="text-[12px] font-semibold">
                  Teléfono
                </label>
                <input
                  id="company-phone"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="gk-focus tnum min-h-[36px] rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 text-[13.5px] text-[var(--ink)]"
                />
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <label htmlFor="company-address" className="text-[12px] font-semibold">
                Domicilio de referencia *
              </label>
              <input
                id="company-address"
                required
                value={addressText}
                onChange={(e) => setAddressText(e.target.value)}
                placeholder="Blvd. Aeropuerto Km 3.2, León, Gto."
                className="gk-focus min-h-[36px] rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 text-[13.5px] text-[var(--ink)]"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="flex flex-col gap-1">
                <label htmlFor="company-lat" className="text-[12px] font-semibold">
                  Latitud del centro *
                </label>
                <input
                  id="company-lat"
                  type="number"
                  step="any"
                  required
                  value={latInput}
                  onChange={(e) => setLatInput(e.target.value)}
                  placeholder={String(defaultCenter.lat)}
                  className="gk-focus tnum min-h-[36px] rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 font-mono text-[13px] text-[var(--ink)]"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="company-lng" className="text-[12px] font-semibold">
                  Longitud del centro *
                </label>
                <input
                  id="company-lng"
                  type="number"
                  step="any"
                  required
                  value={lngInput}
                  onChange={(e) => setLngInput(e.target.value)}
                  placeholder={String(defaultCenter.lng)}
                  className="gk-focus tnum min-h-[36px] rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 font-mono text-[13px] text-[var(--ink)]"
                />
              </div>
            </div>

            <div className="mt-1 rounded-[8px] border border-[var(--border)] bg-[var(--ok-bg)] px-3 py-2 text-[12px] text-[var(--ok-fg)]">
              Cambiar este pin aplica solo a pedidos futuros; los pedidos ya guardados conservan su primer ETA.
            </div>

            <div className="mt-1 flex justify-end">
              <button
                type="submit"
                disabled={saving || loading}
                className="gk-focus min-h-[36px] cursor-pointer rounded-[8px] border-0 bg-[var(--primary)] px-4 text-[13px] font-semibold text-[var(--primary-fg)] disabled:opacity-60"
              >
                {saving ? 'Guardando...' : 'Guardar empresa y pin'}
              </button>
            </div>
          </form>

          <div className="relative flex min-h-[390px] flex-col overflow-hidden rounded-[12px] border border-[var(--border)] bg-[var(--map-bg)]">
            <div className="absolute left-2.5 right-2.5 top-2.5 z-10 flex items-center justify-between gap-2 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3 py-2 text-[12.5px]">
              <span>
                <strong>Pin del centro:</strong>{' '}
                {pinValid ? (
                  <span className="tnum font-mono">
                    {parsedLat!.toFixed(5)}, {parsedLng!.toFixed(5)}
                  </span>
                ) : (
                  <span>haz clic en el mapa para ubicar (base {defaultCenter.lat}, {defaultCenter.lng})</span>
                )}
              </span>
              <span
                className={`rounded-full px-2.5 py-0.5 text-[11.5px] font-bold ${
                  hasSavedPin
                    ? 'bg-[var(--ok-bg)] text-[var(--ok-fg)]'
                    : 'bg-[var(--warn-bg)] text-[var(--warn-fg)]'
                }`}
              >
                {hasSavedPin ? 'Configurado' : 'Pendiente'}
              </span>
            </div>

            {googleMapsApiKey && !mapsFailed ? (
              <CompanyMapErrorBoundary onError={() => setMapsFailed(true)}>
                <APIProvider
                  apiKey={googleMapsApiKey}
                  libraries={['marker']}
                  onError={() => setMapsFailed(true)}
                >
                  <Map
                    defaultCenter={defaultCenter}
                    center={cameraCenter}
                    defaultZoom={13}
                    mapId="geokontrol-admin-cd"
                    mapTypeControl
                    onCenterChanged={(ev) => setCameraCenter(ev.detail.center)}
                    onClick={(ev) => {
                      if (ev.detail.latLng) {
                        setCoordinates(ev.detail.latLng.lat, ev.detail.latLng.lng);
                      }
                    }}
                    className="h-full min-h-[390px] w-full flex-1"
                  >
                    {pinValid && (
                      <AdvancedMarker
                        position={{ lat: parsedLat!, lng: parsedLng! }}
                        draggable
                        onDragEnd={(ev) => {
                          if (ev.latLng) {
                            setCoordinates(ev.latLng.lat(), ev.latLng.lng());
                          }
                        }}
                      />
                    )}
                  </Map>
                </APIProvider>
              </CompanyMapErrorBoundary>
            ) : (
              <svg
                data-testid="company-fallback-map"
                viewBox="0 0 700 420"
                preserveAspectRatio="xMidYMid slice"
                onClick={handleFallbackMapClick}
                className="h-full min-h-[390px] w-full flex-1 cursor-crosshair"
              >
                <rect width="700" height="420" fill="var(--map-bg)" />
                <g stroke="var(--map-grid)" strokeWidth="1">
                  <path d="M0 80 H700 M0 160 H700 M0 240 H700 M0 320 H700" />
                  <path d="M100 0 V420 M200 0 V420 M300 0 V420 M400 0 V420 M500 0 V420 M600 0 V420" />
                </g>
                <g stroke="var(--map-road)" strokeLinecap="round" fill="none">
                  <path d="M-20 290 Q 240 240 460 190 T 720 140" strokeWidth="16" />
                  <path d="M240 0 L 310 420" strokeWidth="10" />
                </g>
                <g
                  transform={`translate(${
                    pinValid
                      ? Math.min(672, Math.max(28, (0.5 + (parsedLng! - defaultCenter.lng) / 0.1) * 700))
                      : 350
                  },${
                    pinValid
                      ? Math.min(392, Math.max(28, (0.5 - (parsedLat! - defaultCenter.lat) / 0.08) * 420))
                      : 210
                  })`}
                  style={{ opacity: pinValid ? 1 : 0.28 }}
                >
                  <circle r="28" fill="var(--primary)" opacity="0.16" />
                  <rect
                    x="-14"
                    y="-14"
                    width="28"
                    height="28"
                    rx="8"
                    fill="var(--primary)"
                    stroke="var(--card)"
                    strokeWidth="2.5"
                  />
                  <text
                    x="0"
                    y="5"
                    textAnchor="middle"
                    fill="var(--primary-fg)"
                    fontSize="12"
                    fontWeight="800"
                  >
                    CD
                  </text>
                  <rect
                    x="-84"
                    y="22"
                    width="168"
                    height="24"
                    rx="6"
                    fill="var(--card)"
                    stroke="var(--border)"
                  />
                  <text
                    x="0"
                    y="38"
                    textAnchor="middle"
                    fill="var(--ink)"
                    fontSize="11.5"
                    fontWeight="700"
                  >
                    Centro de distribución
                  </text>
                </g>
              </svg>
            )}
          </div>
        </div>

        {/* Corralón y parámetros del seguimiento: la otra mitad de la pantalla.
            El corralón se siembra al guardar el centro (`REQ-02`) y aquí se
            edita con su pin, su radio y su nombre; los seis parámetros se
            guardan juntos con autor y hora (`REQ-03`, `AD-39`). */}
        <section className="flex flex-col gap-3.5">
          <div>
            <h2 className="m-0 text-[16px] font-bold">Corralón y seguimiento</h2>
            <p className="mt-0.5 text-[13px] text-[var(--ink-muted)]">
              La geocerca del patio y los seis parámetros con los que el
              seguimiento evalúa corredor, paradas, corralón y veredicto.
            </p>
          </div>

          {trackingStrip && (
            <div
              role={trackingStrip.kind === 'ok' ? 'status' : 'alert'}
              className={`flex flex-wrap items-start gap-2.5 rounded-[8px] border px-3.5 py-2.5 text-[13px] ${
                trackingStrip.kind === 'ok'
                  ? 'border-[var(--ok-fg)] bg-[var(--ok-bg)] text-[var(--ok-fg)]'
                  : 'border-[var(--danger-fg)] bg-[var(--danger-bg)] text-[var(--danger-fg)]'
              }`}
            >
              <span className="mt-px rounded-[4px] border border-current px-1.5 text-[10px] font-extrabold uppercase tracking-[0.06em]">
                {trackingStrip.kind === 'ok' ? 'Guardado' : 'Error'}
              </span>
              <span>{trackingStrip.text}</span>
            </div>
          )}

          {trackingFailed && (
            <div
              role="alert"
              className="flex flex-wrap items-center gap-3 rounded-[8px] border border-[var(--border)] bg-[var(--danger-bg)] px-3.5 py-2.5 text-[13px] text-[var(--danger-fg)]"
            >
              <span className="mr-auto">
                No se pudo cargar el corralón ni los parámetros del seguimiento.
              </span>
              <button
                type="button"
                onClick={() => void loadTracking()}
                disabled={trackingLoading}
                className="gk-focus min-h-[30px] cursor-pointer rounded-[8px] border border-[var(--danger-fg)] bg-[var(--card)] px-2.5 text-[12px] font-semibold text-[var(--danger-fg)] disabled:opacity-60"
              >
                {trackingLoading ? 'Reintentando…' : 'Reintentar'}
              </button>
            </div>
          )}

          <div className="rounded-[12px] border border-[var(--border)] bg-[var(--card)]">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] px-4 py-2.5">
              <h3 className="m-0 text-[16px] font-bold">Corralón</h3>
              {corralonKnown && (
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11.5px] font-bold ${
                    corralonConfigured
                      ? 'bg-[var(--ok-bg)] text-[var(--ok-fg)]'
                      : 'bg-[var(--warn-bg)] text-[var(--warn-fg)]'
                  }`}
                >
                  {corralonConfigured ? 'Corralón configurado' : 'Corralón pendiente'}
                </span>
              )}
            </div>

            <form onSubmit={handleCorralonSubmit} noValidate>
              <div className="flex flex-col gap-3.5 p-4">
                {corralonInactive && (
                  <div
                    role="status"
                    className="rounded-[8px] border border-[var(--border)] bg-[var(--warn-bg)] px-3 py-2 text-[12.5px] text-[var(--warn-fg)]"
                  >
                    El corralón está dado de baja: guardar esta tarjeta reactiva el
                    único patio, sin crear una segunda geocerca.
                  </div>
                )}

                <div className="grid gap-2.5 sm:grid-cols-2">
                  <div className="flex flex-col gap-1">
                    <label htmlFor="corralon-name" className="text-[12px] font-semibold">
                      Nombre del corralón *
                    </label>
                    <input
                      id="corralon-name"
                      value={corralonName}
                      onChange={(event) => {
                        setCorralonName(event.target.value);
                        // Teclear limpia la marca: el aviso ya no describe el valor.
                        setCorralonNameError(null);
                      }}
                      readOnly={corralonSaving}
                      aria-invalid={corralonNameError ? true : undefined}
                      aria-describedby={corralonNameError ? 'corralon-name-error' : undefined}
                      className={`gk-focus min-h-[36px] rounded-[8px] border px-2.5 text-[13.5px] text-[var(--ink)] ${
                        corralonNameError
                          ? 'border-2 border-[var(--danger-fg)] bg-[var(--danger-bg)]'
                          : 'border-[var(--border)] bg-[var(--card)]'
                      }`}
                    />
                    {corralonNameError && (
                      <p
                        id="corralon-name-error"
                        role="alert"
                        className="m-0 border-l-[3px] border-[var(--danger-fg)] pl-2 text-[12px] font-semibold text-[var(--danger-fg)]"
                      >
                        {corralonNameError}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-col gap-1">
                    <label htmlFor="corralon-radius" className="text-[12px] font-semibold">
                      Radio del corralón (m) *
                    </label>
                    <input
                      id="corralon-radius"
                      type="text"
                      inputMode="numeric"
                      value={corralonRadius}
                      onChange={(event) => {
                        setCorralonRadius(event.target.value);
                        setCorralonRadiusError(null);
                      }}
                      readOnly={corralonSaving}
                      aria-invalid={corralonRadiusError ? true : undefined}
                      aria-describedby={
                        corralonRadiusError ? 'corralon-radius-error' : 'corralon-radius-hint'
                      }
                      className={`tnum min-h-[36px] w-32 rounded-[8px] border px-2.5 text-right font-mono text-[13.5px] text-[var(--ink)] ${
                        corralonRadiusError
                          ? 'border-2 border-[var(--danger-fg)] bg-[var(--danger-bg)]'
                          : 'border-[var(--border)] bg-[var(--card)]'
                      }`}
                    />
                    <p
                      id="corralon-radius-hint"
                      className="m-0 text-[12px] text-[var(--ink-muted)]"
                    >
                      De 10 a 5000 m. Es el único radio del sistema.
                    </p>
                    {corralonRadiusError && (
                      <p
                        id="corralon-radius-error"
                        role="alert"
                        className="m-0 border-l-[3px] border-[var(--danger-fg)] pl-2 text-[12px] font-semibold text-[var(--danger-fg)]"
                      >
                        {corralonRadiusError}
                      </p>
                    )}
                  </div>
                </div>

                <PinCaptureBlock
                  key={corralonPinKey}
                  idPrefix="corralon"
                  pinLabel="Pin del corralón"
                  pinHint="Haz clic en el mapa para marcar el patio, o escribe las coordenadas. La entrada sostenida a este radio cierra el viaje."
                  saveNote="Este pin es el patio: la entrada sostenida a su radio cierra el viaje y cuenta la noche en el corralón (KR-3.2)."
                  name={corralonName}
                  letter="C"
                  latValue={corralonLatInput}
                  lngValue={corralonLngInput}
                  onLatChange={(value) => {
                    setCorralonLatInput(value);
                    setCorralonPinError(null);
                  }}
                  onLngChange={(value) => {
                    setCorralonLngInput(value);
                    setCorralonPinError(null);
                  }}
                  error={corralonPinError ?? undefined}
                  readOnly={corralonSaving}
                />

                <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border)] pt-2.5">
                  <span className="tnum mr-auto text-[12px] text-[var(--ink-muted)]">
                    Último cambio: {corralonKnown ? corralonLastChange : '—'}
                  </span>
                  <button
                    type="submit"
                    disabled={corralonSaving || trackingLoading || tracking === null}
                    className="gk-focus min-h-[36px] cursor-pointer rounded-[8px] border-0 bg-[var(--primary)] px-3.5 text-[13px] font-semibold text-[var(--primary-fg)] disabled:opacity-60"
                  >
                    {corralonSaving ? 'Guardando…' : 'Guardar corralón'}
                  </button>
                </div>
              </div>
            </form>
          </div>

          <TrackingSettingsPanel
            settings={tracking?.settings ?? null}
            loading={trackingLoading}
            failed={trackingFailed}
            onStrip={setTrackingStrip}
            onSaved={applyTrackingSettings}
          />
        </section>
      </div>
    </AdminLayout>
  );
}
