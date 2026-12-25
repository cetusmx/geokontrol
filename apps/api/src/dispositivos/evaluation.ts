import {
  DEVICE_VERIFY_LAST_SEEN_MAX_AGE_SECONDS,
  DEVICE_VERIFY_STEP5_CLOCK_TOLERANCE_SECONDS,
  DEVICE_VOLTAGE_RANGES,
  isVoltageInRange,
  type DeviceModel,
  type DeviceReadingSource,
  type DeviceVerificationStep,
} from '@geokontrol/core';
import { haversineMeters } from '@geokontrol/telemetry';

/** Hoja de instalación sección 6 (FMC130). */
export const VERIFICATION_CAUSES = {
  noConnection: 'No aparece en Traccar: APN o puerto mal; SIM sin datos.',
  noFix: 'Aparece sin fix: montaje bajo metal o antena tapada.',
  voltageZero: 'Voltaje en 0: masa mala.',
  ignitionInverted: 'Ignición invertida: ramal equivocado.',
  clockSkew: 'Hora corrida: zona horaria local en el equipo.',
  duplicatePoints: 'Puntos duplicados: no es del equipo: revisar la llave de ingesta.',
} as const;

export const VERIFICATION_CAUSES_FMC130 = VERIFICATION_CAUSES;

/** Hoja de instalación anexo 10.5 (FMC003). */
export const VERIFICATION_CAUSES_FMC003 = {
  noConnection: 'No aparece en Traccar: APN o puerto mal; SIM sin datos.',
  intermittentDisconnection:
    'Desconexión intermitente: puerto OBD-II no conmutado o conector sin asegurar; revisar sujeción y riesgo de desconexión.',
  noFix: 'Aparece sin fix: montaje bajo metal o antena tapada.',
  voltageIssue:
    'Voltaje en 0 o fuera de rango: conector OBD-II flojo o desconectado; puerto sin alimentación.',
  ignitionNoChange:
    'Ignición no cambia: fuente de ignición mal configurada: umbral de voltaje 12/24 V o RPM por OBD.',
  ignitionInvertedOrAlwaysOn:
    'Ignición invertida o siempre encendida: umbral de voltaje o condición de RPM mal ajustados.',
  clockSkew: 'Hora corrida: zona horaria local en el equipo.',
  duplicatePoints: 'Puntos duplicados: no es del equipo: revisar la llave de ingesta.',
} as const;

function modelCauses(model: DeviceModel) {
  return model === 'FMC003' ? VERIFICATION_CAUSES_FMC003 : VERIFICATION_CAUSES_FMC130;
}

export interface VerificationCenter {
  lat: number;
  lng: number;
}

export interface VerificationDraftFacts {
  startedAt: Date;
  voltageOffV: number | null;
  voltageOnV: number | null;
  voltageOffSource: DeviceReadingSource | null;
  voltageOnSource: DeviceReadingSource | null;
  firmware: string | null;
  firmwareSource: DeviceReadingSource | null;
}

export interface VerificationIgnitionPoint {
  originTime: Date;
  ignition: boolean;
}

export interface VerificationIgnitionTransition {
  originTime: Date;
  ignition: boolean;
  previousIgnition: boolean;
}

export interface VerificationPoint {
  originTime: Date;
  unitId: string;
  lat: number;
  lng: number;
  valid: boolean;
}

export interface VerificationEvaluationInput {
  now: Date;
  /** Modelo del localizador; los cinco pasos y su lógica son iguales, solo cambian causas. */
  deviceModel?: DeviceModel;
  /** True si el localizador ya tuvo algún reporte/punto previo (FMC003). */
  hasPriorReport?: boolean;
  cityRadiusKm: number;
  center: VerificationCenter | null;
  lastSeenAt: Date | null;
  lastValidFix: VerificationPoint | null;
  draft: VerificationDraftFacts | null;
  /** Últimos puntos con ignición no nula del localizador, del más nuevo al más viejo. */
  ignitionPoints: VerificationIgnitionPoint[];
  /** Último cambio de ignición entre dos puntos consecutivos no nulos, si existe. */
  ignitionTransition?: VerificationIgnitionTransition | null;
  /** Último punto aceptado del localizador en `telemetry_points`. */
  latestPoint: VerificationPoint | null;
  linkedUnitId: string | null;
  linkedUnitCode: string | null;
  dayWindow: { from: Date; to: Date };
}

function secondsBetween(now: Date, then: Date): number {
  return Math.max(0, Math.floor((now.getTime() - then.getTime()) / 1000));
}

function evaluateLastConnection(
  input: VerificationEvaluationInput,
): DeviceVerificationStep {
  const { now, lastSeenAt, deviceModel = 'FMC130', hasPriorReport = false } = input;
  const causes = modelCauses(deviceModel);
  const maxAgeSeconds = DEVICE_VERIFY_LAST_SEEN_MAX_AGE_SECONDS;
  if (lastSeenAt === null) {
    const cause =
      deviceModel === 'FMC003' && hasPriorReport
        ? VERIFICATION_CAUSES_FMC003.intermittentDisconnection
        : causes.noConnection;
    return {
      step: 1,
      key: 'ultima_conexion',
      title: 'Última conexión menor a 2 minutos',
      status: 'fallido',
      measured: { lastSeenAt: null, ageSeconds: null, maxAgeSeconds, serverTime: now.toISOString() },
      probableCause: cause,
      message: 'Sin conexión registrada del localizador.',
    };
  }
  const ageSeconds = secondsBetween(now, lastSeenAt);
  const diffMs = now.getTime() - lastSeenAt.getTime();
  const approved = diffMs < maxAgeSeconds * 1000;
  const failedCause =
    deviceModel === 'FMC003'
      ? VERIFICATION_CAUSES_FMC003.intermittentDisconnection
      : causes.noConnection;
  return {
    step: 1,
    key: 'ultima_conexion',
    title: 'Última conexión menor a 2 minutos',
    status: approved ? 'aprobado' : 'fallido',
    measured: {
      lastSeenAt: lastSeenAt.toISOString(),
      ageSeconds,
      maxAgeSeconds,
      serverTime: now.toISOString(),
    },
    probableCause: approved ? null : failedCause,
    message: approved
      ? `Última conexión hace ${ageSeconds} s; regla: menos de 2 minutos respecto de la hora del servidor.`
      : `Última conexión hace ${ageSeconds} s; debe ser menor a 2 minutos respecto de la hora del servidor.`,
  };
}

function evaluateFixAndRadius(
  input: VerificationEvaluationInput,
): DeviceVerificationStep {
  const { lastValidFix, center, cityRadiusKm, deviceModel = 'FMC130' } = input;
  const causes = modelCauses(deviceModel);
  const base = {
    step: 2 as const,
    key: 'fix_y_radio' as const,
    title: 'Fix válido dentro del radio configurable',
  };
  if (lastValidFix === null) {
    return {
      ...base,
      status: 'fallido',
      measured: { fix: null, center, radiusKm: cityRadiusKm },
      probableCause: causes.noFix,
      message: 'Sin fix válido.',
    };
  }
  if (center === null) {
    return {
      ...base,
      status: 'fallido',
      measured: {
        fix: {
          originTime: lastValidFix.originTime.toISOString(),
          lat: lastValidFix.lat,
          lng: lastValidFix.lng,
        },
        center: null,
        radiusKm: cityRadiusKm,
      },
      probableCause: null,
      message: 'Sin centro de distribución configurado para evaluar el radio.',
    };
  }
  const distanceMeters = haversineMeters(center, lastValidFix);
  const distanceKm = Math.round((distanceMeters / 1000) * 100) / 100;
  const approved = distanceMeters <= cityRadiusKm * 1000;
  const measured = {
    fixAt: lastValidFix.originTime.toISOString(),
    lat: lastValidFix.lat,
    lng: lastValidFix.lng,
    center,
    distanceMeters: Math.round(distanceMeters),
    distanceKm,
    radiusKm: cityRadiusKm,
  };
  return {
    ...base,
    status: approved ? 'aprobado' : 'fallido',
    measured,
    probableCause: null,
    message: approved
      ? `Fix válido a ${distanceKm.toFixed(1)} km del centro de distribución · radio configurable ${cityRadiusKm} km.`
      : `Fix fuera del radio configurable: ${distanceKm.toFixed(1)} km > ${cityRadiusKm} km.`,
  };
}

function evaluateVoltage(
  draft: VerificationDraftFacts | null,
  deviceModel: DeviceModel,
): DeviceVerificationStep {
  const base = {
    step: 3 as const,
    key: 'voltaje' as const,
    title: 'Voltaje con motor apagado y encendido',
  };
  const ranges = DEVICE_VOLTAGE_RANGES.map((range) => ({ ...range }));
  if (draft === null) {
    return {
      ...base,
      status: 'pendiente',
      measured: {
        voltageOffV: null,
        voltageOnV: null,
        voltageOffSource: null,
        voltageOnSource: null,
        firmware: null,
        firmwareSource: null,
        voltageRanges: ranges,
      },
      probableCause: null,
      message: 'Sin lectura de voltaje capturada.',
    };
  }

  const off = draft.voltageOffV;
  const on = draft.voltageOnV;
  const firmware = draft.firmware?.trim() ? draft.firmware.trim() : null;
  const hasAnyReading = off !== null || on !== null || firmware !== null;
  const measured = {
    voltageOffV: off,
    voltageOnV: on,
    voltageOffSource: draft.voltageOffSource,
    voltageOnSource: draft.voltageOnSource,
    firmware,
    firmwareSource: draft.firmwareSource,
    voltageRanges: ranges,
  };

  if (!hasAnyReading) {
    return {
      ...base,
      status: 'pendiente',
      measured,
      probableCause: null,
      message: 'Sin lectura de voltaje capturada.',
    };
  }

  const offInRange = isVoltageInRange(off);
  const onInRange = isVoltageInRange(on);
  const sourcesPresent =
    (off === null || draft.voltageOffSource !== null) &&
    (on === null || draft.voltageOnSource !== null) &&
    (firmware === null || draft.firmwareSource !== null);
  const approved =
    off !== null &&
    on !== null &&
    offInRange === true &&
    onInRange === true &&
    sourcesPresent &&
    firmware !== null;

  if (approved) {
    return {
      ...base,
      status: 'aprobado',
      measured,
      probableCause: null,
      message: `Voltaje en rango con motor apagado (${off.toFixed(1)} V) y encendido (${on.toFixed(1)} V).`,
    };
  }

  if (off === null || on === null) {
    return {
      ...base,
      status: 'fallido',
      measured,
      probableCause: null,
      message: off === null ? 'Sin lectura de voltaje con motor apagado.' : 'Sin lectura de voltaje con motor encendido.',
    };
  }
  if (offInRange !== true || onInRange !== true || off === 0 || on === 0) {
    const bad = offInRange !== true || off === 0 ? off : on;
    return {
      ...base,
      status: 'fallido',
      measured,
      probableCause:
        deviceModel === 'FMC003'
          ? VERIFICATION_CAUSES_FMC003.voltageIssue
          : VERIFICATION_CAUSES_FMC130.voltageZero,
      message: `Lectura fuera de rango: ${bad.toFixed(1)} V.`,
    };
  }
  if (!sourcesPresent) {
    return {
      ...base,
      status: 'fallido',
      measured,
      probableCause: null,
      message: 'Falta el origen de una lectura de voltaje o del firmware.',
    };
  }
  return {
    ...base,
    status: 'fallido',
    measured,
    probableCause: null,
    message: 'Falta el firmware leído del equipo.',
  };
}

function evaluateIgnition(input: VerificationEvaluationInput): DeviceVerificationStep {
  const deviceModel = input.deviceModel ?? 'FMC130';
  const base = {
    step: 4 as const,
    key: 'ignicion' as const,
    title: 'Cambio de ignición llega a Traccar y a Geokontrol',
  };
  const latest = input.ignitionPoints[0] ?? null;
  const previous = input.ignitionPoints[1] ?? null;
  // Si el llamador no entrega la transición, se deriva de los puntos dados;
  // así la función pura sigue siendo evaluable con sólo la lista de puntos.
  const transition =
    input.ignitionTransition !== undefined
      ? input.ignitionTransition
      : (() => {
          for (let index = 0; index < input.ignitionPoints.length - 1; index += 1) {
            const current = input.ignitionPoints[index]!;
            const prior = input.ignitionPoints[index + 1]!;
            if (current.ignition !== prior.ignition) {
              return {
                originTime: current.originTime,
                ignition: current.ignition,
                previousIgnition: prior.ignition,
              };
            }
          }
          return null;
        })();
  const measured = {
    current: latest?.ignition ?? null,
    currentAt: latest?.originTime.toISOString() ?? null,
    previous: previous?.ignition ?? null,
    previousAt: previous?.originTime.toISOString() ?? null,
    changeAt: transition?.originTime.toISOString() ?? null,
    startedAt: input.draft?.startedAt.toISOString() ?? null,
  };

  if (input.draft === null) {
    return {
      ...base,
      status: 'pendiente',
      measured,
      probableCause: null,
      message: 'Gira la llave y espera a que el cambio llegue a Traccar y a Geokontrol.',
    };
  }
  if (transition === null) {
    return {
      ...base,
      status: 'fallido',
      measured,
      probableCause:
        deviceModel === 'FMC003'
          ? VERIFICATION_CAUSES_FMC003.ignitionNoChange
          : VERIFICATION_CAUSES_FMC130.ignitionInverted,
      message: 'Aún no se recibe un cambio de ignición posterior al inicio de la verificación.',
    };
  }
  const approved = transition.originTime.getTime() >= input.draft.startedAt.getTime();
  return {
    ...base,
    status: approved ? 'aprobado' : 'fallido',
    measured,
    probableCause: approved
      ? null
      : deviceModel === 'FMC003'
        ? VERIFICATION_CAUSES_FMC003.ignitionInvertedOrAlwaysOn
        : VERIFICATION_CAUSES_FMC130.ignitionInverted,
    message: approved
      ? `Ignición actual: ${transition.previousIgnition ? 'encendida' : 'apagada'} → ${transition.ignition ? 'encendida' : 'apagada'} · último cambio ${transition.originTime.toISOString()}.`
      : 'El último cambio de ignición es anterior al inicio de la verificación.',
  };
}

function evaluateLinkedPoint(input: VerificationEvaluationInput): DeviceVerificationStep {
  const causes = modelCauses(input.deviceModel ?? 'FMC130');
  const base = {
    step: 5 as const,
    key: 'punto_vinculado' as const,
    title: 'Punto en la jornada de E05 de la unidad correcta con hora UTC',
  };
  const point = input.latestPoint;
  const measured = {
    pointAt: point?.originTime.toISOString() ?? null,
    unitId: point?.unitId ?? null,
    linkedUnitId: input.linkedUnitId,
    linkedUnitCode: input.linkedUnitCode,
    insideDay: point
      ? point.originTime.getTime() >= input.dayWindow.from.getTime() &&
        point.originTime.getTime() < input.dayWindow.to.getTime()
      : null,
    clockDriftSeconds: point
      ? Math.round((input.now.getTime() - point.originTime.getTime()) / 1000)
      : null,
    clockToleranceSeconds: DEVICE_VERIFY_STEP5_CLOCK_TOLERANCE_SECONDS,
    dayFrom: input.dayWindow.from.toISOString(),
    dayTo: input.dayWindow.to.toISOString(),
  };

  if (input.draft === null) {
    return {
      ...base,
      status: 'pendiente',
      measured,
      probableCause: null,
      message: 'Esperando un punto aceptado en la jornada de la unidad vinculada con hora de origen UTC.',
    };
  }
  if (point === null) {
    return {
      ...base,
      status: 'fallido',
      measured,
      probableCause: null,
      message: 'Sin punto aceptado del localizador en la jornada de E05.',
    };
  }
  const unitMatches = input.linkedUnitId !== null && point.unitId === input.linkedUnitId;
  const insideDay = measured.insideDay === true;
  const driftMs = Math.abs(input.now.getTime() - point.originTime.getTime());
  const withinClockTolerance = driftMs <= DEVICE_VERIFY_STEP5_CLOCK_TOLERANCE_SECONDS * 1000;

  if (unitMatches && insideDay && withinClockTolerance) {
    return {
      ...base,
      status: 'aprobado',
      measured,
      probableCause: null,
      message: `Punto ${point.originTime.toISOString()} UTC · ${input.linkedUnitCode ?? 'unidad vinculada'} · visible en la jornada de E05.`,
    };
  }
  if (!unitMatches) {
    return {
      ...base,
      status: 'fallido',
      measured,
      probableCause: causes.duplicatePoints,
      message: 'El punto pertenece a una unidad distinta de la unidad vinculada.',
    };
  }
  if (!withinClockTolerance || !insideDay) {
    return {
      ...base,
      status: 'fallido',
      measured,
      probableCause: causes.clockSkew,
      message: 'La hora de origen del punto no coincide con la hora UTC del servidor dentro de la tolerancia.',
    };
  }
  return {
    ...base,
    status: 'fallido',
    measured,
    probableCause: null,
    message: 'El punto no cumple la jornada de E05 de la unidad vinculada.',
  };
}

/**
 * Evaluación determinista de los cinco pasos en orden fijo 1..5 (AD-74).
 * No toca la base ni el reloj: todo lo que cambia entre lecturas entra como
 * hechos ya medidos por el servidor.
 */
export function evaluateVerification(input: VerificationEvaluationInput): DeviceVerificationStep[] {
  return [
    evaluateLastConnection(input),
    evaluateFixAndRadius(input),
    evaluateVoltage(input.draft, input.deviceModel ?? 'FMC130'),
    evaluateIgnition(input),
    evaluateLinkedPoint(input),
  ];
}
