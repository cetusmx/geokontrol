import {
  formatTripFolio,
  type DiscardInstruction,
  type MobileDeviceStatus,
  type MobileDeviceSummary,
  type QueueItemKind,
  type TripSummary,
} from '@geokontrol/core';

export type ResultStrip = { tone: 'ok' | 'warn' | 'danger'; message: string } | null;
export type PanelMode = 'create' | 'reissue';

export const STATUS_LABELS: Record<MobileDeviceStatus, string> = {
  pendiente_canje: 'pendiente de canje',
  vinculado: 'vinculado',
  revocado: 'revocado',
};

export function statusPillClass(status: MobileDeviceStatus): string {
  if (status === 'vinculado') return 'bg-[var(--ok-bg)] text-[var(--ok-fg)]';
  if (status === 'pendiente_canje') return 'bg-[var(--warn-bg)] text-[var(--warn-fg)]';
  return 'bg-[var(--danger-bg)] text-[var(--danger-fg)]';
}

export function tripLabel(device: MobileDeviceSummary): string {
  const trip = device.publishedTrip;
  if (!trip) return 'Sin viaje publicado';
  return `${formatTripFolio(trip.tripNumber)} · ${trip.unit.code} · ${trip.status}`;
}

export function tripOptionLabel(trip: TripSummary): string {
  const stops = `${trip.stopCount} parada${trip.stopCount === 1 ? '' : 's'}`;
  const deliveries = `${trip.deliveryCount} pedido${trip.deliveryCount === 1 ? '' : 's'}`;
  return `${formatTripFolio(trip.tripNumber)} · ${trip.unit.code} · ${trip.status} · ${stops} · ${deliveries}`;
}

export const QUEUE_KIND_LABELS: Record<QueueItemKind, string> = {
  delivery_event: 'entrega',
  gps_point: 'punto GPS',
  close_signal: 'señal de cierre',
};

export const DELIVERY_VIA_LABELS: Record<string, string> = {
  canje: 'canje',
  route_sheet: 'hoja de ruta',
  sync: 'sincronización',
};

export function discardStatusLabel(instruction: DiscardInstruction): string {
  if (instruction.status === 'aplicada') return 'aplicada';
  if (instruction.status === 'entregada') return 'entregada, pendiente de acuse';
  return 'instrucción pendiente de entrega al sincronizar o re-vincular';
}
