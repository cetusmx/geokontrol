import { formatTripFolio, type AlertType, type JourneyEntry, type JourneyEntryKind } from '@geokontrol/core';
import { ALERT_LABELS } from './alertas-detalle.js';

/** Etiquetas de la línea de tiempo de la jornada (`JourneyEntry.kind`). */
export const JOURNEY_KIND_LABELS: Record<JourneyEntryKind, string> = {
  punto: 'Punto',
  geocerca: 'Geocerca',
  alerta: 'Alerta',
  viaje: 'Viaje',
  entrega: 'Entrega',
  bitacora: 'Bitácora',
};

/** Rótulo de la bitácora de despacho; un tipo nuevo se pinta crudo, no se omite. */
export const DISPATCH_EVENT_LABELS: Record<string, string> = {
  trip_created: 'viaje creado',
  stops_updated: 'paradas corregidas',
  reordered: 'reordenado',
  shipment_added: 'envío agregado',
  shipment_removed: 'envío retirado',
  special_stop_added: 'parada especial',
  crew_corrected: 'tripulación corregida',
  trip_started: 'salida',
  trip_closed: 'cierre',
  trip_cancelled: 'anulación',
  cancellation_concluded: 'cancelación concluida',
  shipment_merged: 'envíos unidos',
};

function payloadText(payload: Record<string, unknown>, key: string): string | null {
  const value = payload[key];
  if (typeof value === 'string' && value.trim() !== '') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return null;
}

/**
 * Segunda línea de una entrada de la jornada. Se compone con lo que el backend
 * ya decidió: la fuente y la preferencia del punto (`INV-1`, `AD-31`), el tipo
 * de cruce, el estado de la alerta o el evento de bitácora. `entrega` no tiene
 * forma propia porque E05 no produce entregas.
 *
 * Presencia es `preferred && valid`: un punto sin fix no define dónde está la
 * unidad aunque ninguna otra fuente lo cubra, y la línea lo declara como
 * corroboración (`INV-1`, `INV-9`).
 */
export function journeyEntryDetail(entry: JourneyEntry): string | null {
  const payload = entry.payload;
  if (entry.kind === 'punto') {
    const source = payloadText(payload, 'source') ?? '—';
    // El punto del teléfono cubierto no se oculta: declara que solo corrobora.
    const role =
      payload.preferred === true && payload.valid !== false ? 'presencia' : 'corroboración';
    const parts = [source, role];
    if (payload.valid === false) parts.push('sin fix');
    return parts.join(' · ');
  }

  if (entry.kind === 'geocerca') {
    const kind = payloadText(payload, 'geofenceKind');
    const event = payloadText(payload, 'event');
    return kind === null || event === null ? null : `${kind} · ${event}`;
  }

  if (entry.kind === 'alerta') {
    const type = payloadText(payload, 'type');
    const status = payloadText(payload, 'status');
    if (type === null) return null;
    const label = type in ALERT_LABELS ? ALERT_LABELS[type as AlertType] : type;
    return status === null ? label : `${label} · ${status}`;
  }

  if (entry.kind === 'viaje') {
    const tripNumber = payload.tripNumber;
    if (typeof tripNumber !== 'number') return null;
    const event = payload.event === 'arranque' ? 'arranque' : 'cierre';
    return `${formatTripFolio(tripNumber)} · ${event}`;
  }

  if (entry.kind === 'bitacora') {
    const eventType = payloadText(payload, 'eventType');
    if (eventType === null) return null;
    return DISPATCH_EVENT_LABELS[eventType] ?? eventType;
  }

  return null;
}
