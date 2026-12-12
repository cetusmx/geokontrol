/** Centro de mapa por defecto: el pin del centro de distribución lo reemplaza. */
export interface MapCenter {
  lat: number;
  lng: number;
}

export function getDefaultMapCenter(): MapCenter {
  const rawLat = Number(import.meta.env.VITE_DEFAULT_MAP_CENTER_LAT ?? 21.1219);
  const rawLng = Number(import.meta.env.VITE_DEFAULT_MAP_CENTER_LNG ?? -101.6824);
  return {
    lat: Number.isFinite(rawLat) ? rawLat : 21.1219,
    lng: Number.isFinite(rawLng) ? rawLng : -101.6824,
  };
}
