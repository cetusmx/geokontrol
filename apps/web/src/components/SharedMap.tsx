import React, { Component, useEffect, useState } from 'react';
import type { MouseEvent, ReactNode } from 'react';
import { APIProvider } from '@vis.gl/react-google-maps';

export interface MapPoint {
  lat: number;
  lng: number;
}

/** Clave pública de Google Maps; vacía significa usar solo el respaldo SVG. */
export function getGoogleMapsApiKey(): string {
  return (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) || '';
}

/** Aísla una falla de carga de Google Maps sin romper la consola. */
export class MapErrorBoundary extends Component<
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
    if (this.state.hasError) {
      return null;
    }
    return this.props.children;
  }
}

/**
 * Proveedor único de Google Maps para las pantallas de despacho y
 * administración: el límite de error y la carga de la librería `marker` viven
 * en un solo lugar.
 */
export function GoogleMapProvider(props: {
  apiKey: string;
  onError: () => void;
  children: ReactNode;
}) {
  return (
    <MapErrorBoundary onError={props.onError}>
      <APIProvider
        apiKey={props.apiKey}
        libraries={['marker']}
        onError={props.onError}
      >
        {props.children}
      </APIProvider>
    </MapErrorBoundary>
  );
}

type AuthFailureHandler = () => void;

interface AuthFailureInstallation {
  handler: AuthFailureHandler;
  previous: AuthFailureHandler | undefined;
}

const authFailureListeners = new Set<AuthFailureHandler>();
let authFailureInstallation: AuthFailureInstallation | null = null;

/**
 * Un solo manejador global de `gm_authFailure` atiende a todas las superficies
 * montadas y se retira solo cuando la última se desmonta. Así un desmontaje
 * fuera de orden no borra el manejador de otra pantalla viva.
 */
function subscribeAuthFailure(listener: AuthFailureHandler): () => void {
  authFailureListeners.add(listener);
  if (authFailureInstallation === null) {
    const win = window as unknown as { gm_authFailure?: AuthFailureHandler };
    const previous = win.gm_authFailure;
    const handler: AuthFailureHandler = () => {
      if (typeof previous === 'function') previous();
      for (const current of [...authFailureListeners]) current();
    };
    authFailureInstallation = { handler, previous };
    win.gm_authFailure = handler;
  }
  return () => {
    authFailureListeners.delete(listener);
    if (authFailureListeners.size === 0 && authFailureInstallation !== null) {
      const win = window as unknown as { gm_authFailure?: AuthFailureHandler };
      if (win.gm_authFailure === authFailureInstallation.handler) {
        win.gm_authFailure = authFailureInstallation.previous;
      }
      authFailureInstallation = null;
    }
  };
}

/**
 * Estado de fallo del proveedor de mapas. Cuando la pantalla ya escuchaba
 * `gm_authFailure`, se encadena el manejador anterior para no silenciar a otra
 * superficie montada.
 */
export function useGoogleMapsFallback(
  apiKey: string,
  options: { watchAuthFailure?: boolean } = {},
): { mapsFailed: boolean; setMapsFailed: (failed: boolean) => void } {
  const watchAuthFailure = options.watchAuthFailure ?? true;
  const [mapsFailed, setMapsFailed] = useState(false);

  useEffect(() => {
    if (!watchAuthFailure || !apiKey) return;
    return subscribeAuthFailure(() => setMapsFailed(true));
  }, [apiKey, watchAuthFailure]);

  return { mapsFailed, setMapsFailed };
}

export interface FallbackMapSurfaceProps {
  width: number;
  height: number;
  gridHorizontal: readonly number[];
  gridVertical: readonly number[];
  roads: ReadonlyArray<{ d: string; strokeWidth: number }>;
  testId?: string;
  ariaLabel?: string;
  role?: string;
  className: string;
  onClick?: (event: MouseEvent<SVGSVGElement>) => void;
  children?: ReactNode;
}

/** Base SVG compartida del mapa de respaldo: fondo, rejilla y vialidades. */
export function FallbackMapSurface(props: FallbackMapSurfaceProps) {
  return (
    <svg
      data-testid={props.testId}
      viewBox={`0 0 ${props.width} ${props.height}`}
      preserveAspectRatio="xMidYMid slice"
      role={props.role}
      aria-label={props.ariaLabel}
      onClick={props.onClick}
      className={props.className}
    >
      <rect width={props.width} height={props.height} fill="var(--map-bg)" />
      <g stroke="var(--map-grid)" strokeWidth="1">
        <path
          d={props.gridHorizontal
            .map((y) => `M0 ${y} H${props.width}`)
            .join(' ')}
        />
        <path
          d={props.gridVertical
            .map((x) => `M${x} 0 V${props.height}`)
            .join(' ')}
        />
      </g>
      <g stroke="var(--map-road)" strokeLinecap="round" fill="none">
        {props.roads.map((road, index) => (
          <path key={index} d={road.d} strokeWidth={road.strokeWidth} />
        ))}
      </g>
      {props.children}
    </svg>
  );
}

/** Marcador cuadrado del centro de distribución en los mapas de respaldo. */
export function FallbackCenterMarker(props: {
  x: number;
  y: number;
  variant: 'compact' | 'large';
}) {
  const large = props.variant === 'large';
  const circleRadius = large ? 28 : 18;
  const squareHalf = large ? 14 : 12;
  const radius = large ? 8 : 6;
  const fontSize = large ? 12 : 11;
  const fontWeight = large ? 800 : 700;
  const textY = large ? 5 : 4;

  return (
    <g transform={`translate(${props.x},${props.y})`}>
      <circle r={circleRadius} fill="var(--primary)" opacity={large ? '0.16' : '0.18'} />
      <rect
        x={-squareHalf}
        y={-squareHalf}
        width={squareHalf * 2}
        height={squareHalf * 2}
        rx={radius}
        fill="var(--primary)"
        stroke="var(--card)"
        strokeWidth="2.5"
      />
      <text
        x="0"
        y={textY}
        textAnchor="middle"
        fill="var(--primary-fg)"
        fontSize={fontSize}
        fontWeight={fontWeight}
      >
        CD
      </text>
      {large && (
        <>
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
        </>
      )}
    </g>
  );
}

const COMPANY_FALLBACK_GRID = {
  width: 700,
  height: 420,
  gridHorizontal: [80, 160, 240, 320],
  gridVertical: [100, 200, 300, 400, 500, 600],
  roads: [
    { d: 'M-20 290 Q 240 240 460 190 T 720 140', strokeWidth: 16 },
    { d: 'M240 0 L 310 420', strokeWidth: 10 },
  ],
} as const;

export const ADMIN_FALLBACK_GRID = COMPANY_FALLBACK_GRID;

export const DISPATCH_FALLBACK_GRID = {
  width: 800,
  height: 620,
  gridHorizontal: [110, 220, 330, 440, 550],
  gridVertical: [110, 220, 330, 440, 550, 660],
  roads: [
    { d: 'M-20 470 Q 220 420 420 310 T 820 170', strokeWidth: 16 },
    { d: 'M160 0 L 260 620', strokeWidth: 10 },
    { d: 'M40 240 L 760 440', strokeWidth: 9 },
  ],
} as const;

export const CATALOG_FALLBACK_GRID = {
  ...COMPANY_FALLBACK_GRID,
  roads: [
    ...COMPANY_FALLBACK_GRID.roads,
    { d: 'M0 60 Q 260 110 520 70 T 740 96', strokeWidth: 7 },
  ],
} as const;
