export interface Coordinates {
  lat: number;
  lng: number;
}

/** Radio máximo para proponer o confirmar la fusión de dos pines (E02-REQ-04). */
export const SHIPMENT_MERGE_RADIUS_M = 30;

const EARTH_RADIUS_M = 6371008.8;

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

/**
 * Distancia en metros entre dos coordenadas por la fórmula del semiverseno.
 * La geometría se calcula en el backend y nunca en la base (AD-10).
 */
export function haversineMeters(a: Coordinates, b: Coordinates): number {
  const deltaLat = toRadians(b.lat - a.lat);
  const deltaLng = toRadians(b.lng - a.lng);
  const latA = toRadians(a.lat);
  const latB = toRadians(b.lat);

  const sinLat = Math.sin(deltaLat / 2);
  const sinLng = Math.sin(deltaLng / 2);
  const h = sinLat * sinLat + Math.cos(latA) * Math.cos(latB) * sinLng * sinLng;
  const c = 2 * Math.asin(Math.min(1, Math.sqrt(h)));
  return EARTH_RADIUS_M * c;
}

/** Redondea a metros enteros, que es la unidad que consume la UI. */
export function distanceMeters(a: Coordinates, b: Coordinates): number {
  return Math.round(haversineMeters(a, b));
}
