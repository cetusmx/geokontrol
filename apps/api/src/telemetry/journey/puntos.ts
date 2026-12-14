import {
  DEVICE_REPORTING_WINDOW_MINUTES,
  type JourneyEntry,
  type JourneyPoint,
  type TelemetrySource,
  type UnitJourney,
} from '@geokontrol/core';
import {
  classifyPreferred,
  distanceMeters,
} from '@geokontrol/telemetry';
import { toNumber, type JourneyDb } from './compartido.js';

export interface PointRow {
  id: string;
  origin_time: Date | string;
  lat: string | number;
  lng: string | number;
  source: string;
  speed_kmh: string | number | null;
  valid: boolean;
}

export interface ClassifiedPoint {
  row: PointRow;
  at: Date;
  lat: number;
  lng: number;
  source: TelemetrySource;
  preferred: boolean;
  insideDay: boolean;
}

export async function loadPointRows(
  db: JourneyDb,
  unitId: string,
  windowFrom: Date,
  windowTo: Date,
): Promise<PointRow[]> {
  const pointRes = await db.query<PointRow>(
    `SELECT id, origin_time, lat, lng, source, speed_kmh, valid
         FROM telemetry_points
        WHERE unit_id = $1
          AND origin_time >= $2
          AND origin_time < $3
        ORDER BY origin_time ASC, source ASC`,
    [unitId, windowFrom, windowTo],
  );
  return pointRes.rows;
}

/**
 * Preferencia de fuente al leer (`AD-31`, `E05-REQ-43`).
 *
 * La ventana trae noventa segundos de vecinos a cada lado para que el par
 * teléfono/localizador no se corte en el borde del día; la regla de los 50 m la
 * decide la misma `classifyPreferred` que usa la cobertura del veredicto y la
 * misma `isPreferred` que aplicó el ingestor, no una copia en SQL. Después se
 * emite solo lo que cae dentro del día: el vecino que sirvió para decidir no se
 * pinta como si fuera de la jornada.
 */
export function classifyPoints(
  rows: PointRow[],
  range: { from: number; to: number },
): ClassifiedPoint[] {
  const classified: ClassifiedPoint[] = rows.map((row) => ({
    row,
    at: new Date(row.origin_time),
    lat: Number(row.lat),
    lng: Number(row.lng),
    source: row.source as TelemetrySource,
    preferred: false,
    insideDay: false,
  }));

  const preferred = classifyPreferred(
    classified.map((point) => ({
      source: point.source,
      originTime: point.at,
      lat: point.lat,
      lng: point.lng,
      valid: point.row.valid,
    })),
  );

  for (const [index, point] of classified.entries()) {
    point.preferred = preferred[index] === true;
    const at = point.at.getTime();
    point.insideDay = at >= range.from && at < range.to;
  }
  return classified;
}

export function toJourneyPoints(
  dayPoints: ClassifiedPoint[],
): JourneyPoint[] {
  // Presencia y trazo: preferidos y con fix (punto efectivo, D-3).
  const effective = dayPoints.filter((point) => point.preferred && point.row.valid);
  return effective.map((point) => ({
    lat: point.lat,
    lng: point.lng,
    at: point.at.toISOString(),
    source: point.source,
    speedKmh: toNumber(point.row.speed_kmh),
    valid: point.row.valid,
  }));
}

export function pointEntries(
  dayPoints: ClassifiedPoint[],
): JourneyEntry[] {
  const entries: JourneyEntry[] = [];
  for (const point of dayPoints) {
    entries.push({
      kind: 'punto',
      originTime: point.at.toISOString(),
      payload: {
        pointId: point.row.id,
        lat: point.lat,
        lng: point.lng,
        source: point.source,
        speedKmh: toNumber(point.row.speed_kmh),
        valid: point.row.valid,
        // El cubierto no desaparece: se declara como corroboración (`AD-31`).
        preferred: point.preferred,
      },
    });
  }
  return entries;
}

/**
 * Distancia de la jornada: suma de segmentos entre puntos preferidos.
 *
 * Un salto de más de quince minutos entre dos puntos no es trayectoria —es un
 * hueco sin telemetría— y sumarlo inventaría kilómetros que la unidad no
 * recorrió (`INV-9`). Además la suma es en línea recta entre puntos, no el
 * kilometraje ruteado del plan, y la pantalla lo rotula así para que nadie las
 * compare como si fueran lo mismo.
 */
export function summarizePoints(
  points: JourneyPoint[],
): UnitJourney['summary'] {
  const gapLimitMs = DEVICE_REPORTING_WINDOW_MINUTES * 60_000;
  let distanceMetersTotal = 0;
  for (let index = 1; index < points.length; index += 1) {
    const previous = points[index - 1]!;
    const current = points[index]!;
    if (Date.parse(current.at) - Date.parse(previous.at) > gapLimitMs) continue;
    distanceMetersTotal += distanceMeters(previous, current);
  }

  return {
    pointCount: points.length,
    distanceMeters: distanceMetersTotal,
    firstAt: points[0]?.at ?? null,
    lastAt: points[points.length - 1]?.at ?? null,
  };
}
