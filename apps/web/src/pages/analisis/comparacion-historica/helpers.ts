import {
  MONTHLY_TRIP_REASON_CODES,
  type MonthlyComparisonReason,
  type MonthlyComparisonStatus,
  type MonthlyTripReasonCode,
  type NonComparableTripRow,
} from '@geokontrol/core';
import { formatDateOnly } from '../format.js';

const MONTH_NAMES = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
] as const;

export function monthLabel(month: string | null | undefined): string {
  if (!month) return '—';
  const match = /^(\d{4})-(\d{2})$/.exec(month);
  if (!match) return month;
  const monthIndex = Number(match[2]) - 1;
  const name = MONTH_NAMES[monthIndex] ?? match[2] ?? '';
  return `${name.charAt(0).toUpperCase()}${name.slice(1)} ${match[1]}`;
}

export function monthShortLabel(month: string | null | undefined): string {
  if (!month) return '—';
  const match = /^(\d{4})-(\d{2})$/.exec(month);
  if (!match) return month;
  const monthIndex = Number(match[2]) - 1;
  const name = MONTH_NAMES[monthIndex] ?? match[2] ?? '';
  return `${name.slice(0, 3)} ${match[1]}`;
}

export function formatKmPerL(value: string | null | undefined): string {
  if (value === null || value === undefined) return '—';
  return `${value} km/L`;
}

export function formatSignedPct(value: string | null | undefined): string {
  if (value === null || value === undefined) return '—';
  return `${value} %`;
}

export function formatSignedMinutes(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—';
  if (value === 0) return '0 min';
  return `${value > 0 ? '+' : ''}${value} min`;
}

const MONTHLY_REASON_LABEL: Record<string, string> = {
  sin_datos_suficientes: 'sin datos suficientes',
  muestra_insuficiente: 'muestra insuficiente',
  sin_referencia: 'sin referencia',
  sin_consumo: 'sin consumo',
  sin_km: 'sin km',
  sin_atribucion: 'sin atribución',
  tramo_abierto: 'tramo abierto',
  atribucion_en_calculo: 'atribución en cálculo',
  tramo_incompleto: 'tramo incompleto',
  sin_paradas_de_entrega: 'sin paradas de entrega',
  arribo_incompleto: 'arribo incompleto: paradas sin arribo o sin ETA',
  desvio_incompleto: 'desvío incompleto: sin ruta vigente o puntos insuficientes',
  tiempo_incompleto: 'tiempo incompleto: sin salida o regreso real',
  sin_atribucion_por_viaje: 'sin atribución por viaje',
  referencia_no_disponible: 'referencia no disponible',
  sin_ruta_planeada: 'sin ruta planeada vigente',
  sin_puntos_validos: 'sin puntos válidos de telemetría',
  puntos_insuficientes: 'sin puntos suficientes para evaluar el corredor',
  hueco_sin_estimar: 'hueco sin estimar',
  viaje_incompleto: 'viaje incompleto',
  viaje_sin_veredicto: 'viaje sin veredicto',
  viaje_excluido: 'viaje excluido',
  sin_viajes: 'sin viajes',
};

export function monthlyReasonLabel(code: string): string {
  return MONTHLY_REASON_LABEL[code] ?? code;
}

export function blockReasonText(
  reasons: readonly { code: string; detail: string | null }[] | null | undefined,
  fallback: string,
): string {
  const parts: string[] = [];
  for (const reason of reasons ?? []) {
    const detail = reason.detail?.trim();
    const text = detail && detail.length > 0 ? detail : monthlyReasonLabel(reason.code);
    if (!parts.includes(text)) parts.push(text);
  }
  return parts.length > 0 ? parts.join('; ') : fallback;
}

export function directionPhrase(
  direction: 'consume_mas' | 'consume_menos' | 'igual' | null | undefined,
  referenceLabel = 'la referencia',
): string {
  if (direction === 'consume_mas') return `consume más que ${referenceLabel}`;
  if (direction === 'consume_menos') return `consume menos que ${referenceLabel}`;
  if (direction === 'igual') return `igual que ${referenceLabel}`;
  return 'No comparable';
}

export const REASON_LABEL: Record<string, string> = {
  cancelado: 'Cancelados sin métricas',
  excluido: 'Excluidos',
  incompleto: 'Incompletos',
  sin_veredicto: 'Sin veredicto',
  resumen_pendiente: 'Resumen pendiente',
  resumen_en_calculo: 'Resumen en cálculo',
  sin_congelar: 'Sin congelar',
  viaje_abierto: 'Viaje abierto',
  sin_ruta_planeada: 'Sin ruta o evidencia insuficiente',
  sin_puntos_validos: 'Sin ruta o evidencia insuficiente',
  puntos_insuficientes: 'Sin ruta o evidencia insuficiente',
  tiempo_incompleto: 'Sin ruta o evidencia insuficiente',
  fuera_de_periodo: 'Fuera de periodo',
};

export function reasonLabel(reason: string): string {
  return REASON_LABEL[reason] ?? reason;
}

const REASON_ORDER = new Map<string, number>(
  MONTHLY_TRIP_REASON_CODES.map((code, index) => [code, index]),
);

export function sortedReasonEntries(
  byReason: Record<string, number>,
): Array<[string, number]> {
  return Object.entries(byReason)
    .filter(([, count]) => count > 0)
    .sort(([left], [right]) => {
      const leftIndex = REASON_ORDER.get(left) ?? Number.MAX_SAFE_INTEGER;
      const rightIndex = REASON_ORDER.get(right) ?? Number.MAX_SAFE_INTEGER;
      if (leftIndex !== rightIndex) return leftIndex - rightIndex;
      return left.localeCompare(right);
    });
}

/** Agrupa por etiqueta visible conservando el orden del catálogo. */
export function groupedReasonEntries(
  byReason: Record<string, number>,
): Array<[string, number]> {
  const grouped = new Map<string, { order: number; count: number }>();
  for (const [reason, count] of sortedReasonEntries(byReason)) {
    const label = reasonLabel(reason);
    const existing = grouped.get(label);
    if (existing) {
      existing.count += count;
    } else {
      grouped.set(label, { order: grouped.size, count });
    }
  }
  return [...grouped.entries()]
    .sort((left, right) => left[1].order - right[1].order)
    .map(([label, entry]) => [label, entry.count]);
}

export const TRIP_LABEL_DISPLAY: Record<string, string> = {
  comparable: 'comparable',
  cancelado: 'cancelado',
  excluido: 'excluido',
  incompleto: 'incompleto',
  sin_veredicto: 'sin veredicto',
  resumen_pendiente: 'resumen pendiente',
  resumen_en_calculo: 'resumen en cálculo',
  sin_congelar: 'sin congelar',
  viaje_abierto: 'viaje abierto',
  sin_ruta: 'sin ruta',
  evidencia_insuficiente: 'evidencia insuficiente',
  fuera_de_periodo: 'fuera de periodo',
};

export function comparisonDisplay(
  status: MonthlyComparisonStatus,
  reason: MonthlyComparisonReason | null | undefined,
  reasonDetail: string | null | undefined,
  kind: 'previous' | 'interannual',
): { primary: string; secondary: string } {
  if (status === 'comparable') return { primary: '', secondary: '' };
  if (status === 'sin_comparacion') {
    if (reason === 'fuera_de_retencion') {
      return {
        primary: 'Sin comparación interanual',
        secondary: 'El mismo mes del año anterior está fuera de la retención de 3 años.',
      };
    }
    return {
      primary: kind === 'interannual' ? 'Sin comparación interanual' : 'Sin comparación',
      secondary: reasonDetail ?? 'No hay informe cerrado para el periodo base.',
    };
  }
  return {
    primary: 'No comparable',
    secondary: reasonDetail ?? (reason ? monthlyReasonLabel(reason) : 'Métrica incompleta'),
  };
}

export function tripDeepLink(trip: NonComparableTripRow | { tripId: string; operationalDate: string }, unitId: string): string {
  const search = new URLSearchParams();
  search.set('modo', 'lista');
  search.set('unitId', unitId);
  search.set('from', trip.operationalDate);
  search.set('to', trip.operationalDate);
  search.set('trip', trip.tripId);
  return `/analisis/planeado-contra-real?${search.toString()}`;
}

export function nonComparableDetail(trip: NonComparableTripRow, month: string): string {
  switch (trip.reasonCode) {
    case 'cancelado':
      return `Cancelado: «${trip.cancelReason ?? 'Sin motivo registrado'}» · Hora de cancelación: ${
        trip.cancelledAt ? formatDateTimeLocal(trip.cancelledAt) : '—'
      } · sin métricas de comparación.`;
    case 'excluido':
      return `Excluido por ${trip.excludedByName ?? 'sistema'} el ${
        trip.excludedAt ? formatDateTimeLocal(trip.excludedAt) : '—'
      }. Motivo: «${trip.exclusionReason ?? 'Sin motivo registrado'}». Datos disponibles marcados no comparable.`;
    case 'incompleto':
      return trip.reasonDetail ?? 'Veredicto incompleto de continuidad.';
    case 'sin_ruta_planeada':
      return trip.reasonDetail ?? 'Sin ruta planeada vigente.';
    case 'sin_puntos_validos':
    case 'puntos_insuficientes':
    case 'tiempo_incompleto':
      return trip.reasonDetail ?? 'Evidencia insuficiente para evaluar el corredor.';
    case 'sin_veredicto':
      return 'Sin veredicto (pendiente de evaluación).';
    case 'resumen_pendiente':
      return trip.reasonDetail ?? 'Resumen pendiente: no se calcula al abrir la vista.';
    case 'resumen_en_calculo':
      return trip.reasonDetail ?? 'Resumen en cálculo: se está actualizando.';
    case 'sin_congelar':
      return trip.reasonDetail ?? 'Viaje sin congelar al vencer la ventana; no comparable.';
    case 'viaje_abierto':
      return trip.reasonDetail ?? 'Viaje abierto: no comparable.';
    case 'fuera_de_periodo':
      return `Fecha operativa ${formatDateOnly(trip.operationalDateOriginal)} fuera de ${monthLabel(month)}; queda fuera de totales y promedios y se cuenta aparte.`;
    default:
      return trip.reasonDetail ?? 'No comparable.';
  }
}

export function nonComparableMetricsText(reasonCode: string | null): string {
  switch (reasonCode) {
    case 'cancelado':
      return 'Sin métricas de comparación';
    case 'excluido':
      return 'Datos disponibles marcados no comparable';
    case 'incompleto':
      return 'Métrica incompleta: tiempo, arribo y desvío';
    case 'sin_ruta_planeada':
    case 'sin_puntos_validos':
    case 'puntos_insuficientes':
      return 'Métrica afectada incompleta: tiempo, desvío';
    case 'tiempo_incompleto':
      return 'Métrica afectada incompleta: tiempo';
    case 'fuera_de_periodo':
      return 'Fuera de totales y promedios';
    case 'viaje_abierto':
      return 'Viaje abierto: no comparable';
    default:
      return 'Pendiente: no comparable';
  }
}

function formatDateTimeLocal(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('es-MX', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: 'America/Mexico_City',
  }).format(date);
}

export function reasonCodeLabel(code: MonthlyTripReasonCode | string): string {
  return reasonLabel(code);
}

export function incompleteSegmentReasonLabel(segment: {
  segmentStatus: string;
  completeness: string;
  reasonCodes: string[];
  incompleteReasons?: Array<{ code: string; detail?: string | null }>;
}): string {
  const detail = (segment.incompleteReasons ?? [])
    .map((reason) => reason.detail?.trim() || monthlyReasonLabel(reason.code))
    .filter((value) => value.length > 0)
    .join(', ');
  if (segment.segmentStatus === 'abierto') {
    return detail ? `abierto: ${detail}` : 'abierto';
  }
  if (segment.completeness === 'sin_calcular') {
    return detail ? `atribución en cálculo: ${detail}` : 'atribución en cálculo';
  }
  if (segment.reasonCodes.includes('sin_km')) return 'sin km';
  if (segment.reasonCodes.includes('sin_consumo')) return 'sin consumo';
  const base =
    detail ||
    segment.reasonCodes
      .map((code) => monthlyReasonLabel(code))
      .filter((label) => label.length > 0)
      .join(', ');
  return base ? `incompleto: ${base}` : 'incompleto';
}
