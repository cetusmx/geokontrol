/** Centro de mapa por defecto: el pin del centro de distribución lo reemplaza. */
export interface MapCenter {
  lat: number;
  lng: number;
}

/**
 * Respaldo del centro del mapa (`E05-REQ-18`): el Bajío, nunca `0,0`. Un
 * `0,0` es una coordenada válida para el tipo y basura para la operación —
 * manda el encuadre al golfo de Guinea.
 */
export const FALLBACK_MAP_CENTER: MapCenter = { lat: 21.1219, lng: -101.6824 };

function parseCoordinate(raw: unknown, min: number, max: number, fallback: number): number {
  if (typeof raw !== 'string' && typeof raw !== 'number') return fallback;
  const text = String(raw).trim();
  // `Number('')` es `0`: una variable presente pero vacía no puede centrar el
  // mapa en `0,0`.
  if (text === '') return fallback;
  const value = Number(text);
  if (!Number.isFinite(value) || value < min || value > max) return fallback;
  return value;
}

/**
 * Centro por defecto de los mapas. Valida cada coordenada: cadena vacía, valor
 * no numérico o fuera de rango caen al respaldo por separado, así una latitud
 * correcta con longitud vacía no pierde el pin.
 */
export function getDefaultMapCenter(): MapCenter {
  return {
    lat: parseCoordinate(
      import.meta.env.VITE_DEFAULT_MAP_CENTER_LAT,
      -90,
      90,
      FALLBACK_MAP_CENTER.lat,
    ),
    lng: parseCoordinate(
      import.meta.env.VITE_DEFAULT_MAP_CENTER_LNG,
      -180,
      180,
      FALLBACK_MAP_CENTER.lng,
    ),
  };
}
