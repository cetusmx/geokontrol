import { Component, useEffect, useState, type FormEvent, type MouseEvent, type ReactNode } from 'react';
import { APIProvider, AdvancedMarker, Map } from '@vis.gl/react-google-maps';
import { api, formatApiError } from '../lib/api.js';
import { useAuth } from '../auth/AuthContext.js';
import { AdminLayout } from '../components/AdminLayout.js';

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
  const rawLat = Number(import.meta.env.VITE_DEFAULT_MAP_CENTER_LAT ?? 21.1219);
  const rawLng = Number(import.meta.env.VITE_DEFAULT_MAP_CENTER_LNG ?? -101.6824);
  return {
    lat: Number.isFinite(rawLat) ? rawLat : 21.1219,
    lng: Number.isFinite(rawLng) ? rawLng : -101.6824,
  };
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
      </div>
    </AdminLayout>
  );
}
