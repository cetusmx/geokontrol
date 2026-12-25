import type {
  DeviceModel,
  DevicePhotoKind,
  DeviceTraccarSyncStatus,
  DeviceUnitRef,
  DeviceVerificationStatus,
} from '@geokontrol/core';
import { APP_TIMEZONE, formatDateTime } from '../../lib/datetime.js';

export const DEVICE_INTAKE_PHASE_NOTE =
  'Fase 1 es solo FMC130: su cohorte operativa y la captura de traza real se mantienen con FMC130; FMC003 se habilita para vehículos candidatos después de la puerta Fase 1, sin bloqueo duro por fase.';
export const PHASE_GATE_MODEL_NOTE =
  'La Fase 1 y su cohorte operativa siguen siendo solo FMC130; la captura de la traza real se mantiene con una unidad FMC130 instalada y verificada. FMC003 se habilita para vehículos candidatos después de la puerta Fase 1; el sistema acepta ambos modelos en el alta sin bloqueo duro por fase.';
export const FMC003_OBD_WARNING =
  'En FMC003 el localizador se conecta al puerto OBD-II; el puerto no es conmutado (puede seguir alimentado con la llave apagada) y el conector puede desconectarse. Asegura el conector y sujeta el cable cada 20-30 cm sin tensión sobre el conector. El riesgo de desconexión se revisa en la verificación.';
export const FMC003_HEALTH_NOTE =
  'En FMC003 el voltaje se lee del puerto OBD-II y la ignición se configura por umbral de voltaje 12 V o 24 V o por RPM mediante OBD. Sin entradas/salidas, 1-Wire, impulsos, CAN ni odómetro/combustible OBD en esta versión.';
export const FMC003_IGNITION_GUIDE =
  'En FMC003 la ignición se configura por umbral de voltaje (12 V o 24 V) o por RPM mediante OBD. Gira la llave o enciende el motor y espera a que el cambio llegue a Traccar y a Geokontrol.';
export const FMC003_PHOTO_HELP =
  'Conector OBD-II asegurado y cable sujeto cada 20-30 cm sin tensión sobre el conector; nunca en caja de carga ni en los bajos.';
export const POSTERIOR_CORRECTIONS_NOTE =
  'La corrección posterior se registra como defecto nuevo con autor y hora; no requiere una nueva firma de revisión ni edita la verificación, la revisión ni las fotos firmadas. Solo los defectos corregidos en la revisión del mismo día cuentan para la señal de defectos de la puerta Fase 1; una corrección posterior no cuenta ni mueve el semáforo retroactivamente.';
export const POSTERIOR_CORRECTIONS_READONLY_NOTE =
  'Las correcciones posteriores se registran como defecto nuevo y no editan la verificación, la revisión ni las fotos firmadas; no cuentan para la señal de defectos de la puerta Fase 1.';

export function deviceModelValue(model: DeviceModel | string | null | undefined): string {
  return model === 'FMC130' || model === 'FMC003' ? model : 'sin dato';
}

export function photoKindLabel(kind: DevicePhotoKind): string {
  if (kind === 'montaje') return 'montaje';
  if (kind === 'fusible') return 'fusible';
  return 'conexión OBD';
}

export function photoKindsForModel(model: DeviceModel | string | null | undefined): readonly DevicePhotoKind[] {
  return model === 'FMC003' ? (['montaje', 'conexion_obd'] as const) : (['montaje', 'fusible'] as const);
}

export function formatMissingToken(token: string): string {
  if (token === 'foto_montaje') return 'foto de montaje';
  if (token === 'foto_fusible') return 'foto de fusible';
  if (token === 'foto_conexion_obd') return 'foto de conexión OBD';
  if (token === 'firmware') return 'firmware';
  const step = /^paso_(\d+)$/.exec(token);
  if (step) return `paso ${step[1]}`;
  return token.replace(/_/g, ' ');
}

export const TRACCAR_SYNC_NOTE =
  'El reintento es automático cada 60 s por el worker; no hay botón de reintento manual. El alta no depende de Traccar: el localizador sigue activo aunque la sincronización esté pendiente o en error. La baja en Geokontrol no borra el dispositivo en Traccar.';
export const TRACCAR_SYNC_INACTIVE_NOTE =
  'Localizador inactivo: el worker ya no reintenta su sincronización y su dispositivo no se borra de Traccar.';
export const TRACCAR_SYNC_BATCH_NOTE =
  'El alta no depende de Traccar: cada localizador aceptado queda activo y su sincronización se registra como pendiente y se reintenta automáticamente cada 60 s.';

export function traccarSyncStatus(
  status: DeviceTraccarSyncStatus | string | null | undefined,
): DeviceTraccarSyncStatus | null {
  if (status === 'registrado' || status === 'pendiente' || status === 'error') return status;
  return null;
}

export function traccarSyncLabel(
  status: DeviceTraccarSyncStatus | string | null | undefined,
): string {
  return traccarSyncStatus(status) ?? 'sin dato';
}

export function traccarSyncTone(
  status: DeviceTraccarSyncStatus | string | null | undefined,
): 'ok' | 'warn' | 'danger' | 'neutral' {
  const normalized = traccarSyncStatus(status);
  if (normalized === 'registrado') return 'ok';
  if (normalized === 'pendiente') return 'warn';
  if (normalized === 'error') return 'danger';
  return 'neutral';
}

export function traccarSyncErrorParts(lastError: string | null | undefined): {
  readable: string;
  raw: string | null;
} {
  const raw = (lastError ?? '').trim().slice(0, 500);
  if (!raw) return { readable: 'Error al sincronizar con Traccar.', raw: null };
  if (raw.startsWith('TRACCAR_NOT_CONFIGURED')) {
    return {
      readable:
        'Traccar no está configurado en el servidor. El alta no se revierte; la sincronización se reintenta automáticamente.',
      raw,
    };
  }
  if (raw.startsWith('TRACCAR_DUPLICATE_UNIQUE_ID')) {
    return {
      readable:
        'Traccar tiene más de un dispositivo con este IMEI. No se creó ni borró ninguno; requiere revisión de operación.',
      raw,
    };
  }
  if (raw.startsWith('TRACCAR_CONFLICT_UNRESOLVED')) {
    return {
      readable:
        'Traccar rechazó el registro por conflicto de IMEI y no se pudo confirmar el dispositivo; requiere revisión de operación.',
      raw,
    };
  }
  return { readable: raw, raw: null };
}

export function traccarSyncVerificationNotice(
  status: DeviceTraccarSyncStatus | string | null | undefined,
  lastError: string | null | undefined,
): string | null {
  const normalized = traccarSyncStatus(status);
  if (normalized === 'pendiente') {
    return 'Sincronización con Traccar: pendiente. El localizador aún no está registrado en Traccar; el worker reintenta cada 60 s. No es un paso de la verificación ni bloquea la firma; los pasos 1, 4 y 5 pueden fallar mientras no esté registrado.';
  }
  if (normalized === 'error') {
    const readable = traccarSyncErrorParts(lastError).readable.replace(/\.+$/, '');
    return `Sincronización con Traccar: error. ${readable}. No es un paso de la verificación ni bloquea la firma; si los pasos 1, 4 o 5 fallan, revisa la causa probable.`;
  }
  return null;
}

/** Cadencia de refresco de salud mientras la pestaña está visible (30–60 s). */
export const DEVICES_HEALTH_REFRESH_MS = 45_000;

const MONTHS_SHORT_ES = [
  'ene',
  'feb',
  'mar',
  'abr',
  'may',
  'jun',
  'jul',
  'ago',
  'sep',
  'oct',
  'nov',
  'dic',
] as const;

/** `17 dic 2026` a partir de `YYYY-MM-DD`, sin desplazar el día por zona. */
export function formatCloseDateLong(date: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) return date;
  const year = match[1]!;
  const month = Number(match[2]);
  const day = Number(match[3]);
  const monthLabel = MONTHS_SHORT_ES[month - 1] ?? match[2]!;
  return `${day} ${monthLabel} ${year}`;
}

/** `16 y 17 dic 2026`, `30 nov y 1 dic 2026` o con año en ambos extremos. */
export function formatEscalationSpan(previous: string, close: string): string {
  const parse = (value: string) => {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (!match) return null;
    const month = Number(match[2]);
    return {
      year: match[1]!,
      month,
      day: Number(match[3]),
      monthLabel: MONTHS_SHORT_ES[month - 1] ?? match[2]!,
    };
  };
  const left = parse(previous);
  const right = parse(close);
  if (!left || !right) return `${formatCloseDateLong(previous)} y ${formatCloseDateLong(close)}`;
  if (left.year === right.year && left.month === right.month) {
    return `${left.day} y ${right.day} ${right.monthLabel} ${right.year}`;
  }
  if (left.year === right.year) {
    return `${left.day} ${left.monthLabel} y ${right.day} ${right.monthLabel} ${right.year}`;
  }
  return `${formatCloseDateLong(previous)} y ${formatCloseDateLong(close)}`;
}

/** `1 d 1 h 50 min`, `11 h 20 min` o `45 min` para la antigüedad al cierre. */
export function formatLineAge(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) {
    return 'Sin conexión previa';
  }
  const totalMinutes = Math.max(0, Math.floor(seconds / 60));
  const days = Math.floor(totalMinutes / (24 * 60));
  const hours = Math.floor((totalMinutes % (24 * 60)) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0) return `${days} d ${hours} h ${minutes} min`;
  if (hours > 0) return `${hours} h ${minutes} min`;
  return `${minutes} min`;
}

export function formatAge(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) {
    return 'sin dato';
  }
  const total = Math.max(0, Math.floor(seconds));
  if (total < 60) return `hace ${total} s`;
  const minutes = Math.floor(total / 60);
  if (minutes < 60) return `hace ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    const rest = minutes % 60;
    return rest > 0 ? `hace ${hours} h ${rest} min` : `hace ${hours} h`;
  }
  const days = Math.floor(hours / 24);
  return `hace ${days} d`;
}

export function formatDeviceDate(
  iso: string | null | undefined,
  timeZone: string = APP_TIMEZONE,
): string {
  if (!iso) return 'sin dato';
  return formatDateTime(iso, timeZone);
}

export function formatDeviceTimestamp(iso: string | null | undefined): string {
  if (!iso) return 'sin dato';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'sin dato';
  return new Intl.DateTimeFormat('es-MX', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
    timeZone: APP_TIMEZONE,
  }).format(date);
}

export function formatUnitLabel(unit: DeviceUnitRef): string {
  const base = unit.plate ? `${unit.code} · ${unit.plate}` : unit.code;
  return unit.isActive ? base : `${base} · inactiva`;
}

export function formatUnitPlain(unit: DeviceUnitRef): string {
  return unit.plate ? `${unit.code} · ${unit.plate}` : unit.code;
}

export function verificationLabel(status: DeviceVerificationStatus): string {
  if (status === 'verificada') return 'verificada';
  if (status === 'pendiente_revision') return 'pendiente de revisión';
  return 'sin verificar';
}

export function verificationTone(status: DeviceVerificationStatus): 'ok' | 'warn' | 'neutral' {
  if (status === 'verificada') return 'ok';
  if (status === 'pendiente_revision') return 'warn';
  return 'neutral';
}

export function linkEventLabel(event: string): string {
  switch (event) {
    case 'alta':
      return 'alta';
    case 'vinculo':
      return 'vínculo';
    case 'reasignacion':
      return 'reasignación';
    case 'repuesto':
      return 'repuesto';
    case 'baja_vinculo':
      return 'baja de vínculo';
    case 'baja_localizador':
      return 'baja de localizador';
    default:
      return event;
  }
}
