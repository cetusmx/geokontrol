import { useEffect, useState } from 'react';
import { APIProvider, AdvancedMarker, Map } from '@vis.gl/react-google-maps';
import { useAuth } from '../../auth/AuthContext.js';
import { getDefaultMapCenter } from '../../lib/map.js';
import { MapErrorBoundary } from '../dispatch/MapErrorBoundary.js';
import { MapFallback, type MapFallbackPoint } from '../../components/MapFallback.js';

export interface PinCaptureBlockProps {
  /** Prefijo de los `id` de latitud y longitud. */
  idPrefix: string;
  /** Rótulo de la franja: `Pin de la gasolinera` o `Pin del almacén`. */
  pinLabel: string;
  /** Instrucción del bloque; cada lista trae la suya. */
  pinHint?: string;
  /** Nombre capturado de la fila; se pinta en la etiqueta del pin. */
  name: string;
  /** Letra del pin: `G` gasolinera, `A` almacén. */
  letter?: string;
  latValue: string;
  lngValue: string;
  onLatChange: (value: string) => void;
  onLngChange: (value: string) => void;
  /** Error de la API en `fields.pin`; se pinta bajo el bloque. */
  error?: string;
  /** Campos de solo lectura mientras la petición está en vuelo. */
  readOnly?: boolean;
  /**
   * Nota del pie del bloque. Por defecto, la del catálogo —se guarda una sola
   * vez y el despacho lo reutiliza—; quien reutilice el bloque para otro pin
   * debe declarar lo que ese pin hace de verdad.
   */
  saveNote?: string;
}

const DEFAULT_SAVE_NOTE =
  'Se guarda una sola vez: el despacho lo reutiliza sin volver a geocodificar.';

function getDefaultCenter(): MapFallbackPoint {
  // Una variable vacía no puede centrar el mapa en `0,0` (E05-REQ-18).
  return getDefaultMapCenter();
}

function parseCoordinate(value: string): number | null {
  if (value.trim() === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Bloque de pin del formulario de gasolinera y almacén (`pin-capture-block`):
 * rejilla `42fr 58fr` con latitud y longitud editables sincronizadas en dos
 * direcciones con el mapa, franja `lat, lng` a seis decimales y píldora
 * `Capturado`/`Pendiente`. Al editar se encuadra en el pin de la fila; al crear,
 * en el centro de distribución (`E09-REQ-13`, `E09-REQ-14`).
 */
export function PinCaptureBlock(props: PinCaptureBlockProps) {
  const { distributionCenter } = useAuth();
  const googleMapsApiKey = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) || '';
  const [mapsFailed, setMapsFailed] = useState(false);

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

  const parsedLat = parseCoordinate(props.latValue);
  const parsedLng = parseCoordinate(props.lngValue);
  const pinned =
    parsedLat !== null &&
    parsedLng !== null &&
    parsedLat >= -90 &&
    parsedLat <= 90 &&
    parsedLng >= -180 &&
    parsedLng <= 180;
  const pin = pinned ? { lat: parsedLat!, lng: parsedLng! } : null;
  // El encuadre se ancla una sola vez por formulario abierto: el pin de la fila
  // al editar y el centro de distribución al crear. Se fija en el montaje
  // (el bloque se remonta con cada formulario), así capturar no recentra el mapa
  // y dos clics en el mismo punto devuelven la misma coordenada.
  const [frameCenter] = useState<MapFallbackPoint>(() => {
    const initialLat = parseCoordinate(props.latValue);
    const initialLng = parseCoordinate(props.lngValue);
    if (
      initialLat !== null &&
      initialLng !== null &&
      initialLat >= -90 &&
      initialLat <= 90 &&
      initialLng >= -180 &&
      initialLng <= 180
    ) {
      return { lat: initialLat, lng: initialLng };
    }
    return distributionCenter ?? getDefaultCenter();
  });

  const pick = (lat: number, lng: number) => {
    // Durante el guardado el formulario es de solo lectura: un clic o un
    // arrastre no puede cambiar lo que ya se está enviando.
    if (props.readOnly) return;
    props.onLatChange(lat.toFixed(6));
    props.onLngChange(lng.toFixed(6));
  };

  const inputClass = (invalid: boolean) =>
    `tnum min-h-[36px] rounded-[8px] border px-2.5 font-mono text-[13px] text-[var(--ink)] ${
      invalid
        ? 'border-2 border-[var(--danger-fg)] bg-[var(--danger-bg)]'
        : 'border-[var(--border)] bg-[var(--card)]'
    }`;

  const errorId = `${props.idPrefix}-pin-error`;
  const latId = `${props.idPrefix}-lat`;
  const lngId = `${props.idPrefix}-lng`;

  return (
    <div className="flex flex-col gap-2">
      <div className="grid grid-cols-1 items-stretch gap-4 lg:grid-cols-[42fr_58fr]">
        <div className="flex flex-col gap-2.5">
          <div className="grid grid-cols-2 gap-2.5">
            <div className="flex flex-col gap-1">
              <label htmlFor={latId} className="text-[12px] font-semibold text-[var(--ink)]">
                Latitud *
              </label>
              <input
                id={latId}
                type="number"
                step="any"
                value={props.latValue}
                readOnly={props.readOnly}
                aria-required
                aria-invalid={props.error ? true : undefined}
                aria-describedby={props.error ? errorId : undefined}
                onChange={(event) => props.onLatChange(event.target.value)}
                placeholder="21.121900"
                className={inputClass(Boolean(props.error))}
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor={lngId} className="text-[12px] font-semibold text-[var(--ink)]">
                Longitud *
              </label>
              <input
                id={lngId}
                type="number"
                step="any"
                value={props.lngValue}
                readOnly={props.readOnly}
                aria-required
                aria-invalid={props.error ? true : undefined}
                aria-describedby={props.error ? errorId : undefined}
                onChange={(event) => props.onLngChange(event.target.value)}
                placeholder="-101.682400"
                className={inputClass(Boolean(props.error))}
              />
            </div>
          </div>

          <div className="rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-[12px] text-[var(--ink-muted)]">
            {props.pinHint ??
              'Haz clic en el mapa para marcar el punto, o escribe las coordenadas. El pin que se guarda es el que queda en el mapa.'}
          </div>
          <p className="m-0 text-[12px] text-[var(--ink-muted)]">
            {props.saveNote ?? DEFAULT_SAVE_NOTE}
          </p>
        </div>

        <div className="relative flex min-h-[280px] flex-col overflow-hidden rounded-[12px] border border-[var(--border)] bg-[var(--map-bg)]">
          <div className="absolute inset-x-2.5 top-2.5 z-10 flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3 py-2 text-[12.5px]">
            <span>
              <strong>{props.pinLabel}:</strong>{' '}
              {pin ? (
                <span className="tnum font-mono">
                  {pin.lat.toFixed(6)}, {pin.lng.toFixed(6)}
                </span>
              ) : (
                <span>sin capturar</span>
              )}
            </span>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[11.5px] font-bold ${
                pin
                  ? 'bg-[var(--ok-bg)] text-[var(--ok-fg)]'
                  : 'bg-[var(--warn-bg)] text-[var(--warn-fg)]'
              }`}
            >
              {pin ? 'Capturado' : 'Pendiente'}
            </span>
          </div>

          {googleMapsApiKey && !mapsFailed ? (
            <MapErrorBoundary onError={() => setMapsFailed(true)}>
              <APIProvider
                apiKey={googleMapsApiKey}
                libraries={['marker']}
                onError={() => setMapsFailed(true)}
              >
                <Map
                  defaultCenter={frameCenter}
                  defaultZoom={14}
                  mapId="geokontrol-catalog-pin"
                  onClick={(event) => {
                    if (event.detail.latLng) {
                      pick(event.detail.latLng.lat, event.detail.latLng.lng);
                    }
                  }}
                  className="h-full min-h-[280px] w-full flex-1"
                >
                  {pin && (
                    <AdvancedMarker
                      position={pin}
                      draggable
                      onDragEnd={(event) => {
                        if (event.latLng) pick(event.latLng.lat(), event.latLng.lng());
                      }}
                    />
                  )}
                </Map>
              </APIProvider>
            </MapErrorBoundary>
          ) : (
            <MapFallback
              center={frameCenter}
              pin={pin}
              label={props.name}
              letter={props.letter}
              onPick={pick}
            />
          )}
        </div>
      </div>

      {props.error && (
        <p
          id={errorId}
          className="m-0 border-l-[3px] border-[var(--danger-fg)] pl-2 text-[12px] font-semibold text-[var(--danger-fg)]"
        >
          {props.error}
        </p>
      )}
    </div>
  );
}
