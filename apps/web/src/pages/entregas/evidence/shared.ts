import type {
  DeliveryChannel,
  EvidenceTripDetail,
  EvidenceTripSummary,
  TripStatus,
} from '@geokontrol/core';
import { formatDateTime } from '../../../lib/datetime.js';

export const CHANNELS: DeliveryChannel[] = ['campo', 'mostrador'];
export const STATUSES: TripStatus[] = ['asignado', 'en_curso', 'cerrado', 'cancelado'];

export function verdictLabel(trip: EvidenceTripSummary): string {
  if (!trip.verdict) return 'Sin veredicto (pendiente de evaluación)';
  const frozen = trip.verdict.frozen ? 'congelado' : 'en conciliación';
  return `${trip.verdict.verdict ?? 'sin dato'} · ${frozen}`;
}

export function statusPillClass(status: TripStatus): string {
  if (status === 'en_curso') return 'bg-[var(--ok-bg)] text-[var(--ok-fg)]';
  if (status === 'cancelado') return 'bg-[var(--danger-bg)] text-[var(--danger-fg)]';
  return 'bg-[var(--muted)] text-[var(--ink)]';
}

export function reconciliationBanner(detail: EvidenceTripDetail): {
  tone: 'ok' | 'warn' | 'neutral';
  text: string;
} {
  const frozen = detail.verdict?.frozen ?? false;
  if (frozen) {
    return {
      tone: 'warn',
      text: `Veredicto congelado el ${formatDateTime(detail.verdict?.frozenAt)} (America/Mexico_City): la evidencia es de solo lectura definitiva; no se aceptan capturas en mostrador ni correcciones de tripulación.`,
    };
  }
  if (detail.trip.status === 'cancelado') {
    return {
      tone: 'warn',
      text: 'Viaje cancelado: no admite captura en mostrador ni corrección de tripulación; la evidencia existente sigue consultable.',
    };
  }
  if (detail.trip.status === 'asignado') {
    return {
      tone: 'neutral',
      text: 'Viaje asignado: la captura en mostrador y la corrección de tripulación de viaje cerrado aún no aplican.',
    };
  }
  return {
    tone: 'ok',
    text: 'Ventana de reconciliación abierta: el veredicto de E05 aún no está congelado. Se puede capturar en mostrador y, si el viaje está cerrado, corregir la tripulación.',
  };
}

export function counterBlockMessage(detail: EvidenceTripDetail): string {
  if (detail.eligibility.counterBlockReason === 'cancelado') {
    return 'Un viaje cancelado no admite captura en mostrador.';
  }
  if (detail.eligibility.counterBlockReason === 'veredicto_congelado') {
    return 'El veredicto ya está congelado; la captura en mostrador no está disponible.';
  }
  return 'La captura en mostrador solo está disponible para viajes en curso o cerrados con el veredicto de E05 sin congelar.';
}
