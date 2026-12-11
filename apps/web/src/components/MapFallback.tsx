import type { MouseEvent } from 'react';

export interface MapFallbackPoint {
  lat: number;
  lng: number;
}

export interface MapFallbackProps {
  /** Centro del encuadre: el pin de la fila al editar, el centro de distribución al crear. */
  center: MapFallbackPoint;
  /** Pin capturado; `null` dibuja el marcador pendiente. */
  pin: MapFallbackPoint | null;
  /** Rótulo bajo el pin: el nombre de la fila. */
  label: string;
  /** Letra del pin (`G` gasolinera, `A` almacén). */
  letter?: string;
  onPick: (lat: number, lng: number) => void;
  /** Grados que cubre el encuadre; el pin se dibuja relativo a `center`. */
  spanLat?: number;
  spanLng?: number;
  note?: string;
}

const VIEW_WIDTH = 700;
const VIEW_HEIGHT = 420;
const DEFAULT_SPAN_LAT = 0.08;
const DEFAULT_SPAN_LNG = 0.1;
const DEFAULT_NOTE =
  'Mapa aproximado: haz clic para ajustar el punto; el pin se guarda donde lo dejes.';

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Respaldo del mapa del bloque de pin (`E09-REQ-13`). Reutiliza la cuadrícula,
 * las vialidades y el pin desplazado por lat/lng de `Empresa y centro`, con la
 * escala calculada sobre el pin de la fila y el clic capturando el punto. No
 * reemplaza los respaldos existentes de otras pantallas.
 */
export function MapFallback(props: MapFallbackProps) {
  const {
    center,
    pin,
    label,
    letter = '·',
    onPick,
    spanLat = DEFAULT_SPAN_LAT,
    spanLng = DEFAULT_SPAN_LNG,
    note = DEFAULT_NOTE,
  } = props;

  const handleClick = (event: MouseEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    // `preserveAspectRatio="xMidYMid slice"` escala por el mayor de los dos
    // cocientes y recorta lo que sobra, así que el rect del elemento no es el
    // viewBox. Se reconstruye el punto visible antes de convertirlo a grados,
    // igual que dibuja el pin (coordenadas del viewBox).
    const scale = Math.max(rect.width / VIEW_WIDTH, rect.height / VIEW_HEIGHT);
    const offsetX = (rect.width - VIEW_WIDTH * scale) / 2;
    const offsetY = (rect.height - VIEW_HEIGHT * scale) / 2;
    const viewX = clamp((event.clientX - rect.left - offsetX) / scale, 0, VIEW_WIDTH);
    const viewY = clamp((event.clientY - rect.top - offsetY) / scale, 0, VIEW_HEIGHT);
    const relX = viewX / VIEW_WIDTH - 0.5;
    const relY = 0.5 - viewY / VIEW_HEIGHT;
    onPick(
      Number((center.lat + relY * spanLat).toFixed(6)),
      Number((center.lng + relX * spanLng).toFixed(6)),
    );
  };

  const x = pin
    ? clamp((0.5 + (pin.lng - center.lng) / spanLng) * VIEW_WIDTH, 42, VIEW_WIDTH - 42)
    : VIEW_WIDTH / 2;
  const y = pin
    ? clamp((0.5 - (pin.lat - center.lat) / spanLat) * VIEW_HEIGHT, 42, VIEW_HEIGHT - 42)
    : VIEW_HEIGHT / 2;

  return (
    <div className="relative flex min-h-[280px] flex-1 flex-col">
      <svg
        data-testid="map-fallback"
        viewBox={`0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}`}
        preserveAspectRatio="xMidYMid slice"
        role="img"
        aria-label="Mapa de respaldo del catálogo"
        onClick={handleClick}
        className="h-full min-h-[280px] w-full flex-1 cursor-crosshair"
      >
        <rect width={VIEW_WIDTH} height={VIEW_HEIGHT} fill="var(--map-bg)" />
        <g stroke="var(--map-grid)" strokeWidth="1">
          <path d="M0 80 H700 M0 160 H700 M0 240 H700 M0 320 H700" />
          <path d="M100 0 V420 M200 0 V420 M300 0 V420 M400 0 V420 M500 0 V420 M600 0 V420" />
        </g>
        <g stroke="var(--map-road)" strokeLinecap="round" fill="none">
          <path d="M-20 290 Q 240 240 460 190 T 720 140" strokeWidth="16" />
          <path d="M240 0 L 310 420" strokeWidth="10" />
          <path d="M0 60 Q 260 110 520 70 T 740 96" strokeWidth="7" />
        </g>
        <g
          data-testid="map-fallback-pin"
          data-captured={pin ? 'true' : 'false'}
          data-pin={pin ? `${pin.lat.toFixed(6)},${pin.lng.toFixed(6)}` : ''}
          transform={`translate(${x.toFixed(1)},${y.toFixed(1)})`}
          style={{ opacity: pin ? 1 : 0.32 }}
          onClick={(event) => event.stopPropagation()}
        >
          <circle r="30" fill="var(--primary)" opacity="0.16" />
          <rect
            x="-13"
            y="-13"
            width="26"
            height="26"
            rx="8"
            fill={pin ? 'var(--primary)' : 'var(--ink-muted)'}
            stroke="var(--card)"
            strokeWidth="2.5"
            strokeDasharray={pin ? undefined : '4 3'}
          />
          <text
            x="0"
            y="4.5"
            textAnchor="middle"
            fill={pin ? 'var(--primary-fg)' : 'var(--card)'}
            fontSize="11.5"
            fontWeight="800"
          >
            {pin ? letter : '?'}
          </text>
          {label ? (
            <>
              <rect
                x="-92"
                y="22"
                width="184"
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
                {label.length > 28 ? `${label.slice(0, 27)}…` : label}
              </text>
            </>
          ) : null}
        </g>
      </svg>
      <p
        onClick={(event) => event.stopPropagation()}
        className="pointer-events-none absolute inset-x-2.5 bottom-2.5 m-0 rounded-[6px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1.5 text-[11.5px] text-[var(--ink-muted)]"
      >
        {note}
      </p>
    </div>
  );
}
