import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type { Pool } from 'pg';
import {
  AdminCorralonSchema,
  AdminTrackingSchema,
  AdminTrackingSettingsSchema,
  AppError,
  ERROR_CODES,
  UpdateCorralonRequestSchema,
  UpdateTrackingSettingsRequestSchema,
  type AdminCorralon,
  type AdminTracking,
  type AdminTrackingSettings,
} from '@geokontrol/core';
import { withTransaction, type DbClient } from '../db.js';
import { requireCorralonPin } from './pins.js';

export interface AdminTrackingRoutesOptions {
  pool: Pool;
}

/**
 * Valores del contrato (`AD-39`) para una instalación sin fila de empresa. Son
 * los mismos `DEFAULT` de la migración: la lectura no inventa parámetros, solo
 * los declara cuando la fila todavía no existe.
 */
const DEFAULTS = {
  corridorWidthM: 500,
  stopRadiusM: 150,
  corralonExpectedArrival: '20:00',
  corralonToleranceMinutes: 90,
  verdictMinCoverage: 0.8,
  verdictReconciliationHours: 72,
  deviceCityRadiusKm: 100,
  deviceGatePhase: 'fase_1' as const,
} as const;

interface CorralonRow {
  id: string;
  name: string;
  lat: string | number;
  lng: string | number;
  radius_m: number | string;
  is_active: boolean;
  updated_at: Date;
  updated_by_name?: string | null;
}

interface TrackingSettingsRow {
  telemetry_corridor_width_m: number | string | null;
  telemetry_stop_radius_m: number | string | null;
  corralon_expected_arrival: string | null;
  corralon_tolerance_minutes: number | string | null;
  verdict_min_coverage: number | string | null;
  verdict_reconciliation_hours: number | string | null;
  device_city_radius_km?: number | string | null;
  device_gate_phase?: string | null;
  telemetry_settings_updated_at: Date | null;
  updated_by_name?: string | null;
}

function iso(value: Date | string): string {
  return new Date(value).toISOString();
}

function mapCorralon(row: CorralonRow, authorName: string | null = null): AdminCorralon {
  return {
    id: row.id,
    name: row.name,
    lat: Number(row.lat),
    lng: Number(row.lng),
    radiusM: Number(row.radius_m),
    isActive: row.is_active,
    updatedAt: iso(row.updated_at),
    // `updated_by` pinta el último cambio; sin él, el autor del alta, que
    // también puede ser nulo cuando lo sembró la migración.
    updatedByName: row.updated_by_name ?? authorName,
  };
}

function mapSettings(row: TrackingSettingsRow | undefined): AdminTrackingSettings {
  if (!row) {
    return {
      ...DEFAULTS,
      updatedAt: null,
      updatedByName: null,
    };
  }
  return {
    corridorWidthM: Number(row.telemetry_corridor_width_m ?? DEFAULTS.corridorWidthM),
    stopRadiusM: Number(row.telemetry_stop_radius_m ?? DEFAULTS.stopRadiusM),
    corralonExpectedArrival:
      row.corralon_expected_arrival ?? DEFAULTS.corralonExpectedArrival,
    corralonToleranceMinutes: Number(
      row.corralon_tolerance_minutes ?? DEFAULTS.corralonToleranceMinutes,
    ),
    verdictMinCoverage: Number(row.verdict_min_coverage ?? DEFAULTS.verdictMinCoverage),
    verdictReconciliationHours: Number(
      row.verdict_reconciliation_hours ?? DEFAULTS.verdictReconciliationHours,
    ),
    deviceCityRadiusKm: Number(
      row.device_city_radius_km ?? DEFAULTS.deviceCityRadiusKm,
    ),
    deviceGatePhase:
      row.device_gate_phase === 'fase_2_plus' ? 'fase_2_plus' : DEFAULTS.deviceGatePhase,
    updatedAt: row.telemetry_settings_updated_at
      ? iso(row.telemetry_settings_updated_at)
      : null,
    updatedByName: row.updated_by_name ?? null,
  };
}

/**
 * La lectura de la pantalla: el corralón vigente y los seis parámetros. Un
 * corralón dado de baja se devuelve igual —la pantalla lo reactiva al guardar—
 * y sin fila `corralon` viaja nulo para que la píldora diga «pendiente».
 */
async function loadTracking(client: DbClient): Promise<AdminTracking> {
  const corralonRes = await client.query<CorralonRow>(
    `SELECT g.id,
            g.name,
            g.lat,
            g.lng,
            g.radius_m,
            g.is_active,
            g.updated_at,
            a.full_name AS updated_by_name
       FROM geofences g
       LEFT JOIN users a ON a.id = COALESCE(g.updated_by, g.created_by)
      WHERE g.kind = 'corralon'
      ORDER BY g.is_active DESC, g.created_at DESC
      LIMIT 1`,
  );
  const settingsRes = await client.query<TrackingSettingsRow>(
    `SELECT c.telemetry_corridor_width_m,
            c.telemetry_stop_radius_m,
            to_char(c.corralon_expected_arrival, 'HH24:MI') AS corralon_expected_arrival,
            c.corralon_tolerance_minutes,
            c.verdict_min_coverage,
            c.verdict_reconciliation_hours,
            c.device_city_radius_km,
            c.device_gate_phase,
            c.telemetry_settings_updated_at,
            a.full_name AS updated_by_name
       FROM company_settings c
       LEFT JOIN users a ON a.id = c.telemetry_settings_updated_by
      WHERE c.id = 1`,
  );

  const corralon = corralonRes.rows[0];
  return {
    corralon: corralon ? mapCorralon(corralon) : null,
    settings: mapSettings(settingsRes.rows[0]),
  };
}

/**
 * El `23505` se traduce a un `400` que nombra el campo de la pantalla, nunca el
 * mensaje de PostgreSQL (`REQ-01`). Los dos índices que puede violar el
 * corralón son el del único activo y el del nombre por tipo; el primero es el
 * que aparece cuando dos guardados simultáneos se cruzan, y la carrera no se
 * silencia: el perdedor recibe el `400`.
 *
 * Se mira la restricción por nombre y, si el cliente no la trae, el texto del
 * error: la prueba del doble construye el error igual que `pg`.
 */
function rethrowCorralonConflict(err: unknown): never {
  const pgErr = err as { code?: string; constraint?: string; message?: string };
  if (pgErr.code === '23505') {
    const described = `${pgErr.constraint ?? ''} ${pgErr.message ?? ''}`;
    if (described.includes('geofences_kind_name_uidx')) {
      const message = 'El nombre del corralón ya existe en otra geocerca.';
      throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, message, { name: [message] });
    }
    if (described.includes('geofences_active_corralon_uidx')) {
      const message =
        'Ya hay otro corralón activo: no se puede guardar un segundo patio.';
      throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, message, {
        corralon: [message],
      });
    }
  }
  throw err;
}

export async function adminTrackingRoutes(
  fastify: FastifyInstance,
  options: AdminTrackingRoutesOptions,
): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  app.get(
    '/api/v1/admin/seguimiento',
    {
      config: { roles: ['administrador'] },
      schema: {
        response: { 200: AdminTrackingSchema },
      },
    },
    async () => withTransaction(options.pool, (client) => loadTracking(client)),
  );

  /**
   * El corralón es recurso único (`REQ-01`): la transacción bloquea la fila
   * que la pantalla edita —la activa, o la única de baja— y la actualiza; sin
   * fila inserta. Reactivar es guardar, no hay baja: el índice parcial impide
   * un segundo activo y la pantalla no ofrece desactivar el único patio.
   *
   * Sin fila, `FOR UPDATE` no bloquea: dos guardados simultáneos pueden chocar
   * y el perdedor recibe el `400` del índice, que es la traducción pedida.
   */
  app.put(
    '/api/v1/admin/seguimiento/corralon',
    {
      config: { roles: ['administrador'] },
      schema: {
        body: UpdateCorralonRequestSchema,
        response: { 200: AdminCorralonSchema },
      },
    },
    async (request) => {
      const actor = request.authUser!;
      const { name, lat, lng, radiusM } = request.body;

      return withTransaction(options.pool, async (client) => {
        const currentRes = await client.query<CorralonRow>(
          `SELECT id, name, lat, lng, radius_m, is_active, updated_at
             FROM geofences
            WHERE kind = 'corralon'
            ORDER BY is_active DESC, created_at DESC
            LIMIT 1
            FOR UPDATE`,
        );
        const current = currentRes.rows[0];

        // El pin se valida fusionado con la fila: editar solo el radio no pide
        // pin, y limpiarlo con `null` responde `fields.pin` sin escribir.
        const nextLat = lat === undefined ? (current ? Number(current.lat) : null) : lat;
        const nextLng = lng === undefined ? (current ? Number(current.lng) : null) : lng;
        const pin = requireCorralonPin(nextLat, nextLng);

        try {
          if (current) {
            const updated = await client.query<CorralonRow>(
              `UPDATE geofences
                  SET name = $2,
                      lat = $3,
                      lng = $4,
                      radius_m = $5,
                      is_active = true,
                      updated_by = $6,
                      updated_at = now()
                WHERE id = $1
                RETURNING id, name, lat, lng, radius_m, is_active, updated_at`,
              [current.id, name, pin.lat, pin.lng, radiusM, actor.id],
            );
            // El estado de geocerca es derivado, no evidencia: mover el pin
            // invalida la permanencia y la transición guardadas. Sin esto, el
            // siguiente punto emitiría una `salida` o una `entrada` fantasma y
            // podría arrancar o cerrar un viaje. `geofence_events` no se toca.
            await client.query(
              `DELETE FROM unit_geofence_state WHERE geofence_key = 'corralon:' || $1::text`,
              [current.id],
            );
            return mapCorralon(updated.rows[0]!, actor.fullName);
          }

          const inserted = await client.query<CorralonRow>(
            `INSERT INTO geofences (
               kind, name, lat, lng, radius_m, is_active, created_by, updated_by
             )
             VALUES ('corralon', $1, $2, $3, $4, true, $5, $5)
             RETURNING id, name, lat, lng, radius_m, is_active, updated_at`,
            [name, pin.lat, pin.lng, radiusM, actor.id],
          );
          return mapCorralon(inserted.rows[0]!, actor.fullName);
        } catch (err) {
          rethrowCorralonConflict(err);
        }
      });
    },
  );

  /**
   * Los seis parámetros se guardan juntos y **siempre** estampan autor y hora:
   * a diferencia del despacho no hay columnas propias que puedan quedarse
   * quietas sin mentir, y aquí el pie del formulario es la única auditoría.
   * El `UPSERT` crea la fila única de empresa si no existe (`INV-15`).
   */
  app.put(
    '/api/v1/admin/seguimiento/parametros',
    {
      config: { roles: ['administrador'] },
      schema: {
        body: UpdateTrackingSettingsRequestSchema,
        response: { 200: AdminTrackingSettingsSchema },
      },
    },
    async (request) => {
      const actor = request.authUser!;
      const {
        corridorWidthM,
        stopRadiusM,
        corralonExpectedArrival,
        corralonToleranceMinutes,
        verdictMinCoverage,
        verdictReconciliationHours,
        deviceCityRadiusKm = null,
        deviceGatePhase = null,
      } = request.body;

      return withTransaction(options.pool, async (client) => {
        const result = await client.query<TrackingSettingsRow>(
          `INSERT INTO company_settings (
             id,
             telemetry_corridor_width_m,
             telemetry_stop_radius_m,
             corralon_expected_arrival,
             corralon_tolerance_minutes,
             verdict_min_coverage,
             verdict_reconciliation_hours,
             telemetry_settings_updated_by,
             telemetry_settings_updated_at,
             device_city_radius_km,
             device_gate_phase
           )
           VALUES (1, $1, $2, $3::time, $4, $5, $6, $7, now(), COALESCE($8, 100), COALESCE($9, 'fase_1'))
           ON CONFLICT (id) DO UPDATE SET
             telemetry_corridor_width_m = EXCLUDED.telemetry_corridor_width_m,
             telemetry_stop_radius_m = EXCLUDED.telemetry_stop_radius_m,
             corralon_expected_arrival = EXCLUDED.corralon_expected_arrival,
             corralon_tolerance_minutes = EXCLUDED.corralon_tolerance_minutes,
             verdict_min_coverage = EXCLUDED.verdict_min_coverage,
             verdict_reconciliation_hours = EXCLUDED.verdict_reconciliation_hours,
             device_city_radius_km = COALESCE($8, company_settings.device_city_radius_km),
             device_gate_phase = COALESCE($9, company_settings.device_gate_phase),
             telemetry_settings_updated_by = EXCLUDED.telemetry_settings_updated_by,
             telemetry_settings_updated_at = now()
           RETURNING telemetry_corridor_width_m,
                     telemetry_stop_radius_m,
                     to_char(corralon_expected_arrival, 'HH24:MI') AS corralon_expected_arrival,
                     corralon_tolerance_minutes,
                     verdict_min_coverage,
                     verdict_reconciliation_hours,
                     device_city_radius_km,
                     device_gate_phase,
                     telemetry_settings_updated_at`,
          [
            corridorWidthM,
            stopRadiusM,
            corralonExpectedArrival,
            corralonToleranceMinutes,
            verdictMinCoverage,
            verdictReconciliationHours,
            actor.id,
            deviceCityRadiusKm,
            deviceGatePhase,
          ],
        );
        return mapSettings({ ...result.rows[0]!, updated_by_name: actor.fullName });
      });
    },
  );
}
