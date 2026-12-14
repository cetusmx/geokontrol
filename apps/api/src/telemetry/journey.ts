import type {
  JourneyEntry,
  PlannedRoute,
  UnitJourney,
} from '@geokontrol/core';
import { loadAlertRows, alertEntries } from './journey/alertas.js';
import {
  loadDispatchEventRows,
  dispatchEventEntries,
  type DispatchEventRow,
} from './journey/bitacora.js';
import {
  resolveJourneyDay,
  type JourneyDb,
  type LoadJourneyOptions,
} from './journey/compartido.js';
import { loadGeofenceRows, geofenceEntries } from './journey/geocercas.js';
import {
  classifyPoints,
  loadPointRows,
  pointEntries,
  summarizePoints,
  toJourneyPoints,
} from './journey/puntos.js';
import { loadUnit } from './journey/unidad.js';
import {
  loadCurrentRoutes,
  loadTripRows,
  toJourneyTrips,
  tripEntries,
} from './journey/viajes.js';

export type { JourneyDb, LoadJourneyOptions } from './journey/compartido.js';

/**
 * Jornada de la unidad (`E05-REQ-40`, `E05-REQ-41`, `E05-REQ-43`).
 *
 * El backend compone y ordena lo que el supervisor necesita —viajes, puntos
 * efectivos, cruces de geocerca, alertas y bitácora—, así que la pantalla pinta
 * y no une fuentes (`KR-1.1`). La ventana del día se calcula en `APP_TIMEZONE` y
 * se consulta como rango UTC semiabierto, que es lo que el índice por unidad y
 * hora de origen puede servir: nada se filtra con `date_trunc` ni se ordena por
 * hora de recepción (`INV-2`).
 */
export async function loadUnitJourney(
  db: JourneyDb,
  options: LoadJourneyOptions,
): Promise<UnitJourney> {
  const day = resolveJourneyDay(options);
  const unit = await loadUnit(db, options.unitId);

  const [tripRows, pointRows, geofenceRows, alertRows] = await Promise.all([
    loadTripRows(db, options.unitId, day.date),
    loadPointRows(db, options.unitId, day.windowFrom, day.windowTo),
    loadGeofenceRows(db, options.unitId, day.from, day.to),
    loadAlertRows(db, options.unitId, day.from, day.to),
  ]);

  const tripIds = tripRows.map((row) => row.id);
  const [routes, eventRows] =
    tripIds.length === 0
      ? [new Map<string, PlannedRoute>(), [] as DispatchEventRow[]]
      : await Promise.all([
          loadCurrentRoutes(db, tripIds),
          loadDispatchEventRows(db, tripIds),
        ]);

  const trips = toJourneyTrips(tripRows, routes);
  const classified = classifyPoints(pointRows, {
    from: day.from.getTime(),
    to: day.to.getTime(),
  });
  const dayPoints = classified.filter((point) => point.insideDay);
  const points = toJourneyPoints(dayPoints);

  const entries: JourneyEntry[] = [
    ...pointEntries(dayPoints),
    ...geofenceEntries(geofenceRows),
    ...alertEntries(alertRows, unit.code),
    ...tripEntries(trips, day.from, day.to),
    ...dispatchEventEntries(eventRows),
  ];

  // `Array.prototype.sort` es estable: dos hechos de la misma hora conservan el
  // orden en que se compusieron y la jornada no cambia entre dos lecturas.
  entries.sort((left, right) => Date.parse(left.originTime) - Date.parse(right.originTime));

  return {
    unit,
    date: day.date,
    trips,
    points,
    entries,
    summary: summarizePoints(points),
  };
}
