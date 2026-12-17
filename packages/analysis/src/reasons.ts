import type { AnalysisReason, AnalysisReasonCode, AnalysisReasonScope } from '@geokontrol/core';

/** Textos legibles por defecto de los motivos (`reason-list-analysis`). */
export const DEFAULT_REASON_DETAIL: Record<AnalysisReasonCode, string> = {
  viaje_cancelado: 'Viaje cancelado antes de salir; sin métricas de comparación',
  veredicto_pendiente: 'Sin veredicto (pendiente de evaluación)',
  veredicto_incompleto: 'Veredicto incompleto de continuidad',
  veredicto_excluido: 'Viaje excluido de la comparación',
  cobertura_insuficiente: 'Cobertura de telemetría insuficiente',
  sin_ruta_planeada: 'Sin ruta planeada vigente',
  sin_started_at: 'Sin hora de salida real',
  sin_closed_at: 'Sin hora de regreso real',
  sin_regreso_planeado: 'Sin hora de regreso planeada',
  closed_at_antes_de_started_at: 'El regreso real es anterior a la salida real',
  sin_arribo: 'Sin arribo por geocerca de parada',
  sin_eta_planeado: 'Parada sin ETA planeado',
  pedido_incompleto: 'Pedido con métrica incompleta',
  sin_puntos_validos: 'Sin puntos válidos de telemetría',
  puntos_insuficientes: 'Sin puntos suficientes para evaluar el corredor',
  sin_atribucion: 'Sin atribución de combustible guardada en E04',
  tramo_abierto: 'Viaje dentro de un tramo de combustible abierto',
  atribucion_en_calculo: 'Atribución en cálculo en E04',
  viaje_incompleto: 'Viaje con veredicto incompleto',
  viaje_sin_veredicto: 'Viaje sin veredicto de continuidad',
  viaje_excluido: 'Viaje excluido de la comparación',
  sin_viajes: 'Tramo sin viajes',
  sin_km: 'Sin kilómetros de telemetría en el tramo',
  hueco_sin_estimar: 'Hueco de telemetría sin estimar',
  sin_referencia: 'La unidad no tiene rendimiento de referencia',
  sin_consumo: 'Sin consumo calculable',
  resumen_pendiente: 'Resumen pendiente: no se calcula al abrir la vista',
  resumen_en_calculo: 'Resumen en cálculo: se está actualizando',
};

export function analysisReason(
  code: AnalysisReasonCode,
  scope: AnalysisReasonScope,
  options: {
    tripStopId?: string | null;
    orderId?: string | null;
    detail?: string | null;
  } = {},
): AnalysisReason {
  return {
    code,
    scope,
    tripStopId: options.tripStopId ?? null,
    orderId: options.orderId ?? null,
    detail: options.detail ?? DEFAULT_REASON_DETAIL[code],
  };
}

/** Ordena y deduplica motivos por ámbito/código/parada/pedido. */
export function collectReasons(reasons: readonly AnalysisReason[]): AnalysisReason[] {
  const seen = new Set<string>();
  const result: AnalysisReason[] = [];
  for (const reason of reasons) {
    const key = [
      reason.scope,
      reason.code,
      reason.tripStopId ?? '',
      reason.orderId ?? '',
      reason.detail ?? '',
    ].join('|');
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(reason);
  }
  return result;
}

export function isoOrNull(value: Date | string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function isoRequired(value: Date | string): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) throw new Error(`Fecha inválida: ${String(value)}`);
  return date.toISOString();
}

export function secondsBetween(from: Date, to: Date): number {
  return Math.round((to.getTime() - from.getTime()) / 1000);
}
