import { FUEL_PHOTO_MAX_BYTES, FUEL_PHOTO_MEDIA_TYPES } from '@geokontrol/core';

export function fuelUnitLabel(unit: {
  code: string;
  plate: string | null;
  isActive: boolean;
}): string {
  const base = unit.plate ? `${unit.code} · ${unit.plate}` : unit.code;
  return unit.isActive ? base : `${base} · inactiva`;
}

export function deviationDirection(deviationPct: string): string {
  if (deviationPct.startsWith('-')) return 'consume menos que la referencia';
  return Number(deviationPct) === 0
    ? 'igual que la referencia'
    : 'consume más que la referencia';
}

export function formatMoney(decimal: string): string {
  const [wholeRaw = '0', fractionRaw = ''] = decimal.split('.');
  const whole = wholeRaw.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const fraction = (fractionRaw + '00').slice(0, 2);
  return `$${whole}.${fraction}`;
}

export function formatKm(meters: number): string {
  return `${(meters / 1000).toLocaleString('es-MX', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })} km`;
}

export function formatPercentRatio(ratio: string): string {
  const value = Number(ratio);
  if (!Number.isFinite(value)) return '0.0 %';
  return `${(value * 100).toLocaleString('es-MX', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })} %`;
}

export const SEGMENT_PORTION_LABELS: Record<string, string> = {
  completa: 'Viaje completo',
  antes_del_cierre: 'Pieza anterior al corte',
  despues_de_apertura: 'Pieza posterior a la apertura',
  entre_cortes: 'Pieza entre cortes',
};

export const SEGMENT_PORTION_NOTES: Record<string, string> = {
  antes_del_cierre:
    'El viaje siguió abierto cuando la carga llena cerró este tramo; esta pieza cubre solo su parte anterior.',
  despues_de_apertura:
    'El viaje venía abierto cuando la carga llena abrió este tramo; esta pieza cubre su parte posterior.',
};

export const SEGMENT_REASON_LABELS: Record<string, string> = {
  sin_viajes: 'Sin viajes con salida en el intervalo',
  sin_km: 'Sin kilómetros de telemetría en los viajes',
  viaje_incompleto: 'Viaje con veredicto incompleto',
  viaje_sin_veredicto: 'Viaje sin veredicto de continuidad',
  viaje_excluido: 'Viaje excluido de la comparación',
  hueco_sin_estimar: 'Hueco de telemetría sin estimar',
  sin_referencia: 'La unidad no tiene rendimiento de referencia',
  sin_consumo: 'Sin consumo calculable',
};

export const GAP_REASON_LABELS: Record<string, string> = {
  sin_punto_antes: 'Hueco sin punto real antes',
  sin_punto_despues: 'Hueco sin punto real después',
  fuera_de_cobertura: 'Fuera de cobertura de ruteo',
  ruteo_no_disponible: 'Ruteo no disponible: se reintenta',
};

export function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
  return `${(bytes / 1024).toFixed(0)} KB`;
}

export function validatePhotoFile(file: File): string | null {
  if (!(FUEL_PHOTO_MEDIA_TYPES as readonly string[]).includes(file.type)) {
    return 'Formato no admitido: usa JPEG, PNG o WebP.';
  }
  if (file.size > FUEL_PHOTO_MAX_BYTES) {
    return 'La foto supera el máximo de 5 MiB.';
  }
  return null;
}

export function validateDecimalField(value: string, field: 'liters' | 'cost'): string | null {
  const trimmed = value.trim();
  const messages =
    field === 'liters'
      ? {
          missing: 'Captura los litros.',
          positive: 'Los litros deben ser mayores que cero.',
          decimals: 'Usa hasta dos decimales en los litros.',
        }
      : {
          missing: 'Captura el costo en MXN.',
          positive: 'El costo debe ser mayor que cero.',
          decimals: 'Usa hasta dos decimales en el costo.',
        };
  if (trimmed.length === 0) return messages.missing;
  if (!/^[+-]?\d+(?:\.\d+)?$/.test(trimmed)) return messages.missing;
  const fraction = trimmed.split('.')[1];
  if (fraction !== undefined && fraction.length > 2) return messages.decimals;
  if (trimmed.startsWith('-')) return messages.positive;
  const cents = parseCents(trimmed);
  if (cents === null) return messages.missing;
  if (cents <= 0n) return messages.positive;
  return null;
}

function parseCents(value: string): bigint | null {
  const match = /^\+?(\d+)(?:\.(\d{1,2}))?$/.exec(value);
  if (!match) return null;
  return BigInt(match[1]!) * 100n + BigInt((match[2] ?? '').padEnd(2, '0'));
}

export const REVISION_ACTION_LABELS: Record<string, string> = {
  captura: 'captura',
  correccion: 'corrección',
  foto_adjuntada: 'foto adjuntada',
  foto_retirada: 'foto retirada',
};

export const CHANGED_FIELD_LABELS: Record<string, string> = {
  unitId: 'unidad',
  occurredAt: 'hora de la carga',
  liters: 'litros',
  costMxn: 'costo',
  isFull: 'tanque lleno',
  note: 'nota',
  photo: 'foto',
};
