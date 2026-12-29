import type { Pool } from 'pg';
import {
  AppError,
  ERROR_CODES,
  formatTripFolio,
  getTodayInTimezone,
  type StartByUnitResponse,
  type TripDetail,
} from '@geokontrol/core';
import { withTransaction } from '../../db.js';
import {
  findOpenTrip,
  insertDispatchEvent,
  loadAssistantsForSave,
  loadTripRow,
  MAX_TRIP_ASSISTANTS,
} from './compartido.js';
import { loadTripDetail } from './guardado.js';
export interface UpdateTripCrewOptions {
  tripId: string;
  actorId: string;
  operatorId: string;
  assistantIds: string[];
  unitId?: string | null;
  reason?: string | null;
}

export interface CrewCorrectionStateError {
  statusCode: number;
  code: string;
  message: string;
}

/**
 * Regla de estado de la corrección de tripulación (E02 + extensión aditiva
 * E03-S5): abierto conserva E02; `cerrado` solo antes de congelar el veredicto
 * de E05; `cancelado` no admite corrección (E03-REQ-94, 97, 98).
 */
export function crewCorrectionStateError(
  status: string,
  verdictFrozen: boolean,
): CrewCorrectionStateError | null {
  if (status === 'asignado' || status === 'en_curso') return null;
  if (status === 'cerrado') {
    if (verdictFrozen) {
      return {
        statusCode: 409,
        code: ERROR_CODES.TRIP_VERDICT_FROZEN,
        message: 'El veredicto ya está congelado; la corrección de tripulación no está disponible.',
      };
    }
    return null;
  }
  return {
    statusCode: 409,
    code: ERROR_CODES.TRIP_NOT_EDITABLE_IN_STATUS,
    message: 'El viaje ya no admite corrección de tripulación.',
  };
}

/** La unidad se corrige nunca; no depende del estado del viaje (INV-19). */
export function crewCorrectionUnitError(
  tripUnitId: string,
  requestedUnitId: string | null | undefined,
): AppError | null {
  if (!requestedUnitId) return null;
  if (requestedUnitId.toLowerCase() === tripUnitId.toLowerCase()) return null;
  return new AppError(
    409,
    ERROR_CODES.TRIP_UNIT_IMMUTABLE,
    'La unidad del viaje no se puede cambiar.',
    { unitId: ['Corrige el operador o los ayudantes; la unidad queda como está.'] },
  );
}

/**
 * ¿La corrección cambia operador o conjunto de ayudantes? Normaliza UUID a
 * minúsculas y compara ayudantes como conjunto: el orden posicional no es un
 * cambio real y `reason` no decide (AD-90).
 */
export function crewCorrectionHasChange(
  current: { operatorId: string; assistantIds: readonly string[] },
  requested: { operatorId: string; assistantIds: readonly string[] },
): boolean {
  if (requested.operatorId.toLowerCase() !== current.operatorId.toLowerCase()) {
    return true;
  }
  const currentAssistants = new Set(
    current.assistantIds.map((id) => id.toLowerCase()),
  );
  const requestedAssistants = new Set(
    requested.assistantIds.map((id) => id.toLowerCase()),
  );
  if (currentAssistants.size !== requestedAssistants.size) return true;
  for (const id of requestedAssistants) {
    if (!currentAssistants.has(id)) return true;
  }
  return false;
}

export function buildCrewCorrectionPayload(options: {
  tripNumber: number;
  unitCode: string;
  previousOperator: { id: string; fullName: string };
  previousAssistants: Array<{ id: string; fullName: string }>;
  nextOperator: { id: string; fullName: string };
  nextAssistants: Array<{ id: string; fullName: string }>;
  reason: string | null;
}): Record<string, unknown> {
  return {
    tripNumber: options.tripNumber,
    unitCode: options.unitCode,
    previous: {
      operatorId: options.previousOperator.id,
      operatorFullName: options.previousOperator.fullName,
      assistantIds: options.previousAssistants.map((assistant) => assistant.id),
      assistantNames: options.previousAssistants.map((assistant) => assistant.fullName),
    },
    next: {
      operatorId: options.nextOperator.id,
      operatorFullName: options.nextOperator.fullName,
      assistantIds: options.nextAssistants.map((assistant) => assistant.id),
      assistantNames: options.nextAssistants.map((assistant) => assistant.fullName),
    },
    reason: options.reason,
  };
}

/** La persona se corrige; la unidad del viaje nunca cambia (AD-28). */
export async function updateTripCrew(
  pool: Pool,
  options: UpdateTripCrewOptions,
): Promise<TripDetail> {
  const operatorId = options.operatorId.toLowerCase();
  const assistantIds = options.assistantIds.map((id) => id.toLowerCase());
  const reason = options.reason?.trim() || null;

  if (assistantIds.length > MAX_TRIP_ASSISTANTS) {
    throw new AppError(
      400,
      ERROR_CODES.VALIDATION_ERROR,
      `Un viaje lleva como máximo ${MAX_TRIP_ASSISTANTS} ayudantes.`,
      { assistantIds: [`Máximo ${MAX_TRIP_ASSISTANTS} ayudantes.`] },
    );
  }
  if (new Set(assistantIds).size !== assistantIds.length) {
    throw new AppError(
      400,
      ERROR_CODES.VALIDATION_ERROR,
      'Un ayudante no puede ir dos veces en el mismo viaje.',
      { assistantIds: ['Quita los ayudantes repetidos.'] },
    );
  }

  await withTransaction(pool, async (client) => {
    const trip = await loadTripRow(client, options.tripId, true);
    const unitError = crewCorrectionUnitError(trip.unit_id, options.unitId);
    if (unitError) throw unitError;

    let verdictFrozen = false;
    if (trip.status === 'cerrado') {
      const verdict = await client.query<{ frozen_at: Date | string | null }>(
        `SELECT frozen_at
           FROM trip_verdicts
          WHERE trip_id = $1
          FOR SHARE`,
        [trip.id],
      );
      verdictFrozen = verdict.rows[0]?.frozen_at !== null && verdict.rows[0]?.frozen_at !== undefined;
    }
    const stateError = crewCorrectionStateError(trip.status, verdictFrozen);
    if (stateError) {
      throw new AppError(stateError.statusCode, stateError.code, stateError.message);
    }

    const previousRes = await client.query<{ assistant_id: string; full_name: string }>(
      `SELECT ta.assistant_id, a.full_name, ta.position
       FROM trip_assistants ta
       JOIN assistants a ON a.id = ta.assistant_id
       WHERE ta.trip_id = $1
       ORDER BY ta.position ASC`,
      [trip.id],
    );
    const hasChange = crewCorrectionHasChange(
      {
        operatorId: trip.operator_id,
        assistantIds: previousRes.rows.map((row) => row.assistant_id),
      },
      { operatorId, assistantIds },
    );
    if (!hasChange) {
      throw new AppError(
        409,
        ERROR_CODES.TRIP_CREW_NO_CHANGE,
        'La tripulación solicitada es la misma que la vigente; no hay cambio que corregir.',
      );
    }

    const operatorRes = await client.query<{ id: string; full_name: string }>(
      `SELECT id, full_name FROM operators WHERE id = $1 AND is_active = true`,
      [operatorId],
    );
    const operator = operatorRes.rows[0];
    if (!operator) {
      throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Selecciona un operador activo.', {
        operatorId: ['El operador no existe o está inactivo.'],
      });
    }

    // El operador de otro viaje abierto se rechaza en viajes abiertos: la
    // corrección no tiene confirmación en línea y duplicarlo dejaría a un chofer
    // en dos viajes (E02-REQ-26, E02-REQ-40). Un viaje ya ocurrido (`cerrado`)
    // no lo bloquea: la persona pudo salir después en otro viaje (ADR OQ-6).
    if (trip.status !== 'cerrado') {
      const operatorBusy = await findOpenTrip(
        client,
        'operator_id',
        operatorId,
        trip.id,
      );
      if (operatorBusy) {
        throw new AppError(
          409,
          ERROR_CODES.TRIP_OPERATOR_BUSY,
          `${operator.full_name} ya va en otro viaje abierto.`,
          {
            operatorName: [operator.full_name],
            conflictTripNumber: [formatTripFolio(Number(operatorBusy.trip_number))],
          },
        );
      }
    }

    const assistants = await loadAssistantsForSave(client, assistantIds);

    await client.query('DELETE FROM trip_assistants WHERE trip_id = $1', [trip.id]);
    for (const [index, assistant] of assistants.entries()) {
      await client.query(
        `INSERT INTO trip_assistants (trip_id, assistant_id, position)
         VALUES ($1, $2, $3)`,
        [trip.id, assistant.id, index + 1],
      );
    }

    await client.query(
      `UPDATE trips
       SET operator_id = $2,
           updated_by = $3,
           updated_at = now()
       WHERE id = $1`,
      [trip.id, operatorId, options.actorId],
    );

    await insertDispatchEvent(client, {
      tripId: trip.id,
      eventType: 'crew_corrected',
      payload: buildCrewCorrectionPayload({
        tripNumber: Number(trip.trip_number),
        unitCode: trip.unit_code,
        previousOperator: {
          id: trip.operator_id,
          fullName: trip.operator_full_name,
        },
        previousAssistants: previousRes.rows.map((row) => ({
          id: row.assistant_id,
          fullName: row.full_name,
        })),
        nextOperator: { id: operator.id, fullName: operator.full_name },
        nextAssistants: assistants.map((assistant) => ({
          id: assistant.id,
          fullName: assistant.fullName,
        })),
        reason,
      }),
      authorId: options.actorId,
    });
  });

  return withTransaction(pool, (client) => loadTripDetail(client, options.tripId));
}

/* ------------------------------------------------------------------ *
 * Salida del viaje (E02-REQ-24, INV-3)
 * ------------------------------------------------------------------ */

export interface DepartTripOptions {
  tripId: string;
  actorId: string;
  occurredAt?: Date;
}

/** Salida registrada a mano: deja autor y hora en la bitácora (INV-3). */
export async function departTrip(pool: Pool, options: DepartTripOptions): Promise<TripDetail> {
  await withTransaction(pool, async (client) => {
    const trip = await loadTripRow(client, options.tripId, true);
    if (trip.status !== 'asignado') {
      throw new AppError(
        409,
        ERROR_CODES.TRIP_NOT_STARTABLE,
        'El viaje ya arrancó o no está asignado.',
      );
    }
    const startedAt = options.occurredAt ?? new Date();
    await client.query(
      `UPDATE trips
       SET status = 'en_curso',
           started_at = $2,
           started_by = $3,
           start_source = 'manual',
           updated_by = $3,
           updated_at = now()
       WHERE id = $1`,
      [options.tripId, startedAt, options.actorId],
    );
    await insertDispatchEvent(client, {
      tripId: options.tripId,
      eventType: 'trip_started',
      payload: {
        tripNumber: Number(trip.trip_number),
        unitCode: trip.unit_code,
        source: 'manual',
        plannedDepartureAt: new Date(trip.planned_departure_at).toISOString(),
        startedAt: startedAt.toISOString(),
      },
      authorId: options.actorId,
    });
  });

  return withTransaction(pool, (client) => loadTripDetail(client, options.tripId));
}

/**
 * Costura interna `E05 → E02`: la unidad reportó su primer punto. Idempotente y
 * sin autor porque no hay persona detrás; la bitácora se reserva a los actos
 * manuales (AD-28, AD-26).
 */
export async function startTripByUnit(
  pool: Pool,
  options: { unitId: string; occurredAt: Date; appTimezone: string },
): Promise<StartByUnitResponse> {
  const today = getTodayInTimezone(options.appTimezone, options.occurredAt);
  return withTransaction(pool, async (client) => {
    const res = await client.query<{ id: string; trip_number: number | string; status: string }>(
      `SELECT id, trip_number, status
       FROM trips
       WHERE unit_id = $1
         AND status IN ('asignado', 'en_curso')
         AND operational_date = $2
       ORDER BY trip_number ASC
       LIMIT 1
       FOR UPDATE`,
      [options.unitId, today],
    );
    const trip = res.rows[0];
    if (!trip) return { trip: null, started: false };
    const ref = {
      tripId: trip.id,
      tripNumber: Number(trip.trip_number),
      status: trip.status as NonNullable<StartByUnitResponse['trip']>['status'],
    };
    if (trip.status === 'en_curso') {
      return { trip: ref, started: false };
    }

    await client.query(
      `UPDATE trips
       SET status = 'en_curso',
           started_at = $2,
           started_by = NULL,
           start_source = 'telemetria',
           updated_at = now()
       WHERE id = $1`,
      [trip.id, options.occurredAt],
    );
    return { trip: { ...ref, status: 'en_curso' }, started: true };
  });
}
