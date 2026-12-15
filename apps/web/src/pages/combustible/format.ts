import { FUEL_PHOTO_MAX_BYTES, FUEL_PHOTO_MEDIA_TYPES } from '@geokontrol/core';

export function formatMoney(decimal: string): string {
  const [wholeRaw = '0', fractionRaw = ''] = decimal.split('.');
  const whole = wholeRaw.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const fraction = (fractionRaw + '00').slice(0, 2);
  return `$${whole}.${fraction}`;
}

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
