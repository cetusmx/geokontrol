import { PHONE_MATCH_SECONDS, isPreferred, type PreferredPoint } from './geo.js';

/**
 * Preferencia de fuente al leer un lote de puntos (`AD-31`).
 *
 * Es la misma regla que aplica el ingestor —`isPreferred`— pero resuelta por
 * lotes: la jornada y la cobertura del veredicto la necesitan sobre una ventana
 * de puntos, no sobre un punto a la vez. Vive aquí para que haya una sola
 * lectura de la regla y no dos implementaciones que discrepen sobre el mismo
 * punto.
 *
 * La entrada llega ordenada o no: el clasificador ordena una copia por hora de
 * origen y recorre con dos punteros sobre los localizadores con fix, de modo
 * que cada teléfono compara contra su ventana de ±90 s y no contra todos los
 * localizadores del lote (que crecería al cuadrado en un día completo).
 */

/** Punto del lote; `valid` decide si un localizador puede cubrir a un teléfono. */
export interface ClassifiablePoint extends PreferredPoint {
  /** Sin el campo se asume un punto con fix, como un localizador ya filtrado. */
  valid?: boolean;
}

/**
 * Devuelve, en el mismo orden de la entrada, qué puntos aportan la presencia.
 * Un punto del localizador siempre; uno del teléfono solo cuando ningún
 * localizador con fix lo cubre en la ventana de 90 s y 50 m.
 */
export function classifyPreferred(points: readonly ClassifiablePoint[]): boolean[] {
  const preferred = new Array<boolean>(points.length).fill(false);

  const asPreferred = (point: ClassifiablePoint): PreferredPoint => ({
    source: point.source,
    originTime: point.originTime,
    lat: point.lat,
    lng: point.lng,
  });

  // Solo un localizador con fix puede cubrir a un teléfono. Se ordena por hora
  // para que la ventana de cada teléfono sea un tramo contiguo.
  const covering = points
    .map((point, index) => ({ point, index }))
    .filter(({ point }) => point.source === 'localizador' && point.valid !== false)
    .map(({ point }) => ({ at: point.originTime.getTime(), point: asPreferred(point) }))
    .sort((left, right) => left.at - right.at);

  const neighborMs = PHONE_MATCH_SECONDS * 1000;
  const order = points
    .map((point, index) => ({ point, index }))
    .sort((left, right) => left.point.originTime.getTime() - right.point.originTime.getTime());

  // La hora avanza en este recorrido, así que los dos punteros solo avanzan.
  let low = 0;
  let high = 0;
  for (const { point, index } of order) {
    const candidate = asPreferred(point);
    if (point.source === 'localizador') {
      // `isPreferred` declara preferido a todo localizador; no gasta ventana.
      preferred[index] = isPreferred(candidate);
      continue;
    }
    const at = point.originTime.getTime();
    while (low < covering.length && covering[low]!.at < at - neighborMs) low += 1;
    if (high < low) high = low;
    while (high < covering.length && covering[high]!.at <= at + neighborMs) high += 1;
    preferred[index] = isPreferred(
      candidate,
      covering.slice(low, high).map((neighbor) => neighbor.point),
    );
  }

  return preferred;
}
