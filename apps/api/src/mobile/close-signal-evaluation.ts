import {
  CLOSE_SIGNAL_FUTURE_TOLERANCE_SECONDS,
  CLOSE_SIGNAL_WINDOW_AFTER_MINUTES,
  CLOSE_SIGNAL_WINDOW_BEFORE_MINUTES,
  ERROR_CODES,
  type CloseSignalReason,
} from '@geokontrol/core';
import {
  classifyPreferred,
  closeGateAt,
  CORRALON_EXIT_TOLERANCE_MS,
  haversineMeters,
} from '@geokontrol/telemetry';

export function closeSignalMessage(
  outcome: 'aceptada' | 'no_procede',
  reasonCode: CloseSignalReason,
): string {
  if (outcome === 'aceptada') {
    return 'Señal recibida, el supervisor confirmará el cierre.';
  }
  switch (reasonCode) {
    case 'trip_no_en_curso':
      return 'Viaje ya no está en curso.';
    case 'trip_no_publicado':
      return 'Viaje no publicado en este teléfono.';
    case 'sin_prueba_corralon':
      return 'Sin prueba de regreso al corralón: falta arranque, salida o telemetría preferida en el corralón antes de la compuerta.';
    case 'en_o_despues_de_compuerta':
      return 'La señal ocurrió en o después de la compuerta: no se abre cierre_sugerido y el cierre sigue el camino de E05.';
    case 'corralon_probado_antes_de_compuerta':
      return 'Señal recibida, el supervisor confirmará el cierre.';
  }
}

export interface CloseSignalCorralon {
  lat: number;
  lng: number;
  radiusM: number;
}

export interface CloseSignalTelemetryPoint {
  id: string;
  source: 'localizador' | 'telefono';
  originTime: Date;
  lat: number;
  lng: number;
  valid: boolean;
}

export interface CloseSignalExitEvidence {
  id: string;
  originTime: Date | string;
}

export interface EvaluateCloseSignalInput {
  tripStatus: string;
  isPublishedTrip: boolean;
  capturedAt: Date;
  serverNow: Date;
  startedAt: Date | string | null;
  exitEvidence: CloseSignalExitEvidence | null;
  corralon: CloseSignalCorralon | null;
  telemetryPoints: readonly CloseSignalTelemetryPoint[];
  plannedDepartureAt: Date | string | null;
  plannedReturnAt: Date | string | null;
}

export type CloseSignalEvaluation =
  | {
      outcome: 'error';
      code: typeof ERROR_CODES.CLOSE_SIGNAL_TIME_IN_FUTURE;
      message: string;
    }
  | {
      outcome: 'no_procede';
      reasonCode: Exclude<CloseSignalReason, 'corralon_probado_antes_de_compuerta'>;
      message: string;
    }
  | {
      outcome: 'aceptada';
      reasonCode: 'corralon_probado_antes_de_compuerta';
      message: string;
      gateAt: Date | null;
      evidencePointId: string;
      startedAt: Date;
      exitEvidenceId: string;
      exitEvidenceAt: Date;
    };

export function toDateOrNull(value: Date | string | null): Date | null {
  if (value === null) return null;
  const parsed = value instanceof Date ? value : new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/**
 * Evaluación pura de la señal de cierre sugerido. No escribe nada: resume las
 * reglas de E05 que el servidor verifica antes de abrir o mantener la alerta
 * `cierre_sugerido` (E03-REQ-68..72, AD-89).
 */
export function evaluateCloseSignal(input: EvaluateCloseSignalInput): CloseSignalEvaluation {
  if (
    input.capturedAt.getTime() >
    input.serverNow.getTime() + CLOSE_SIGNAL_FUTURE_TOLERANCE_SECONDS * 1000
  ) {
    return {
      outcome: 'error',
      code: ERROR_CODES.CLOSE_SIGNAL_TIME_IN_FUTURE,
      message: 'La hora de captura de la señal está en el futuro respecto al servidor.',
    };
  }

  if (input.tripStatus !== 'en_curso') {
    const reasonCode = 'trip_no_en_curso' as const;
    return {
      outcome: 'no_procede',
      reasonCode,
      message: closeSignalMessage('no_procede', reasonCode),
    };
  }

  if (!input.isPublishedTrip) {
    const reasonCode = 'trip_no_publicado' as const;
    return {
      outcome: 'no_procede',
      reasonCode,
      message: closeSignalMessage('no_procede', reasonCode),
    };
  }

  const startedAt = toDateOrNull(input.startedAt);
  const exitEvidenceAt =
    input.exitEvidence === null ? null : toDateOrNull(input.exitEvidence.originTime);
  if (
    startedAt === null ||
    input.exitEvidence === null ||
    exitEvidenceAt === null ||
    startedAt.getTime() > input.capturedAt.getTime() ||
    exitEvidenceAt.getTime() > input.capturedAt.getTime()
  ) {
    const reasonCode = 'sin_prueba_corralon' as const;
    return {
      outcome: 'no_procede',
      reasonCode,
      message: closeSignalMessage('no_procede', reasonCode),
    };
  }

  if (input.corralon === null) {
    const reasonCode = 'sin_prueba_corralon' as const;
    return {
      outcome: 'no_procede',
      reasonCode,
      message: closeSignalMessage('no_procede', reasonCode),
    };
  }

  const preferred = classifyPreferred(
    input.telemetryPoints.map((point) => ({
      source: point.source,
      originTime: point.originTime,
      lat: point.lat,
      lng: point.lng,
      valid: point.valid,
    })),
  );
  const gateAt = closeGateAt(input.plannedDepartureAt, input.plannedReturnAt);
  const gateMs = gateAt === null ? null : gateAt.getTime();
  const windowStart = Math.max(
    input.capturedAt.getTime() - CLOSE_SIGNAL_WINDOW_BEFORE_MINUTES * 60_000,
    startedAt.getTime() - CORRALON_EXIT_TOLERANCE_MS,
  );
  const windowEnd = input.capturedAt.getTime() + CLOSE_SIGNAL_WINDOW_AFTER_MINUTES * 60_000;
  const center = { lat: input.corralon.lat, lng: input.corralon.lng };
  const proofPoints: CloseSignalTelemetryPoint[] = [];
  for (let index = 0; index < input.telemetryPoints.length; index += 1) {
    const point = input.telemetryPoints[index]!;
    if (!preferred[index] || !point.valid) continue;
    const time = point.originTime.getTime();
    if (time < windowStart || time > windowEnd) continue;
    if (gateMs !== null && time >= gateMs) continue;
    if (haversineMeters(point, center) > input.corralon.radiusM) continue;
    proofPoints.push(point);
  }
  if (proofPoints.length === 0) {
    const reasonCode = 'sin_prueba_corralon' as const;
    return {
      outcome: 'no_procede',
      reasonCode,
      message: closeSignalMessage('no_procede', reasonCode),
    };
  }

  if (gateMs !== null && input.capturedAt.getTime() >= gateMs) {
    const reasonCode = 'en_o_despues_de_compuerta' as const;
    return {
      outcome: 'no_procede',
      reasonCode,
      message: closeSignalMessage('no_procede', reasonCode),
    };
  }

  const capturedMs = input.capturedAt.getTime();
  proofPoints.sort((left, right) => {
    const diff =
      Math.abs(left.originTime.getTime() - capturedMs) -
      Math.abs(right.originTime.getTime() - capturedMs);
    return diff !== 0 ? diff : left.id.localeCompare(right.id);
  });
  const evidencePointId = proofPoints[0]!.id;
  return {
    outcome: 'aceptada',
    reasonCode: 'corralon_probado_antes_de_compuerta',
    message: closeSignalMessage('aceptada', 'corralon_probado_antes_de_compuerta'),
    gateAt,
    evidencePointId,
    startedAt,
    exitEvidenceId: input.exitEvidence.id,
    exitEvidenceAt,
  };
}
