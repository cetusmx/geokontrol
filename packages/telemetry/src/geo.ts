import type { TelemetrySource } from '@geokontrol/core';

/**
 * Geometría compartida (`AD-10`, `AD-35`): la distancia se calcula en el
 * backend, con proyección local a metros, y nunca en la base. Vive en el
 * paquete para que la ingesta, el flujo y los reportes apliquen la misma regla
 * y no dos implementaciones que discrepen sobre el mismo punto.
 */

export interface Coordinates {
  lat: number;
  lng: number;
}

const EARTH_RADIUS_M = 6371008.8;

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

/** Distancia en metros entre dos coordenadas por la fórmula del semiverseno. */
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

/**
 * Ventana de deduplicación entre fuentes (`AD-31`). Dos puntos de la misma
 * unidad separados por menos de 90 s y 50 m describen el mismo instante; el del
 * localizador es el preferido y el del teléfono queda como corroboración.
 */
export const PHONE_MATCH_SECONDS = 90;
export const PHONE_MATCH_METERS = 50;

export interface PreferredPoint extends Coordinates {
  source: TelemetrySource;
  originTime: Date;
}

/**
 * ¿El punto aporta la posición? Un punto del localizador siempre; uno del
 * teléfono solo cuando ningún localizador lo cubre en la ventana de 90 s y
 * 50 m. Los dos se guardan: la deduplicación es de lectura (`INV-17`, AD-31).
 */
export function isPreferred(point: PreferredPoint, neighbors: PreferredPoint[] = []): boolean {
  if (point.source === 'localizador') return true;
  const toleranceMs = PHONE_MATCH_SECONDS * 1000;
  return !neighbors.some(
    (neighbor) =>
      neighbor.source === 'localizador' &&
      Math.abs(neighbor.originTime.getTime() - point.originTime.getTime()) <= toleranceMs &&
      haversineMeters(neighbor, point) <= PHONE_MATCH_METERS,
  );
}
