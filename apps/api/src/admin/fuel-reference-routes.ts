import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type { Pool } from 'pg';
import {
  AdminUnitFuelReferenceListResponseSchema,
  AdminUnitFuelReferenceSchema,
  AppError,
  CatalogEntryIdParamsSchema,
  ERROR_CODES,
  UpdateUnitFuelReferenceRequestSchema,
  type AdminUnitFuelReference,
  type AdminUnitFuelReferenceListResponse,
} from '@geokontrol/core';
import { l100kmToKmPerL } from '@geokontrol/fuel';
import { withTransaction } from '../db.js';

export interface AdminFuelReferenceRoutesOptions {
  pool: Pool;
}

interface UnitReferenceRow {
  unit_id: string;
  code: string;
  plate: string | null;
  is_active: boolean;
  fuel_reference_l100km: string | null;
  fuel_reference_updated_at: Date | string | null;
  updated_by_name?: string | null;
}

function formatFixed(value: string | number, scale: number): string {
  const raw = String(value).trim();
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(raw);
  if (!match) return raw;
  const sign = match[1] ?? '';
  const whole = match[2]!;
  const fraction = ((match[3] ?? '') + '0'.repeat(scale)).slice(0, scale);
  return scale === 0 ? `${sign}${whole}` : `${sign}${whole}.${fraction}`;
}

function isoOrNull(value: Date | string | null): string | null {
  return value === null ? null : new Date(value).toISOString();
}

function mapReference(
  row: UnitReferenceRow,
  authorName: string | null = null,
): AdminUnitFuelReference {
  const fuelReferenceL100km =
    row.fuel_reference_l100km === null ? null : formatFixed(row.fuel_reference_l100km, 2);
  return {
    unitId: row.unit_id,
    code: row.code,
    plate: row.plate,
    isActive: row.is_active,
    fuelReferenceL100km,
    referenceKmPerL: l100kmToKmPerL(fuelReferenceL100km),
    updatedAt: isoOrNull(row.fuel_reference_updated_at),
    updatedByName: row.updated_by_name ?? authorName,
  };
}

function unitNotFound(): never {
  throw new AppError(
    404,
    ERROR_CODES.CATALOG_ENTRY_NOT_FOUND,
    'El registro del catálogo no existe.',
  );
}

/**
 * Administración de la referencia por unidad (`AD-52`, `E04-REQ-58`..`62`).
 * Recurso propio de E04: no cambia `GET /admin/catalogos`, `AdminUnitSchema`
 * ni las rutas de E02/E09. El valor se guarda en L/100 km y el km/L solo se
 * deriva para la respuesta; las comparaciones guardadas no se tocan.
 */
export async function adminFuelReferenceRoutes(
  fastify: FastifyInstance,
  options: AdminFuelReferenceRoutesOptions,
): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  app.get(
    '/api/v1/admin/combustible/referencias',
    {
      config: { roles: ['administrador'] },
      schema: {
        response: { 200: AdminUnitFuelReferenceListResponseSchema },
      },
    },
    async (): Promise<AdminUnitFuelReferenceListResponse> =>
      withTransaction(options.pool, async (client) => {
        const res = await client.query<UnitReferenceRow>(
          `SELECT u.id AS unit_id,
                  u.code,
                  u.plate,
                  u.is_active,
                  u.fuel_reference_l100km,
                  u.fuel_reference_updated_at,
                  a.full_name AS updated_by_name
             FROM units u
             LEFT JOIN users a ON a.id = u.fuel_reference_updated_by
            ORDER BY u.code ASC`,
        );
        return { items: res.rows.map((row) => mapReference(row)) };
      }),
  );

  app.put(
    '/api/v1/admin/combustible/unidades/:id/referencia',
    {
      config: { roles: ['administrador'] },
      schema: {
        params: CatalogEntryIdParamsSchema,
        body: UpdateUnitFuelReferenceRequestSchema,
        response: { 200: AdminUnitFuelReferenceSchema },
      },
    },
    async (request) => {
      const actor = request.authUser!;
      const { id } = request.params;
      const { fuelReferenceL100km } = request.body;

      return withTransaction(options.pool, async (client) => {
        const currentRes = await client.query<UnitReferenceRow>(
          `SELECT u.id AS unit_id,
                  u.code,
                  u.plate,
                  u.is_active,
                  u.fuel_reference_l100km,
                  u.fuel_reference_updated_at,
                  a.full_name AS updated_by_name
             FROM units u
             LEFT JOIN users a ON a.id = u.fuel_reference_updated_by
            WHERE u.id = $1
            FOR UPDATE OF u`,
          [id],
        );
        if (!currentRes.rows[0]) unitNotFound();

        const updated = await client.query<UnitReferenceRow>(
          `UPDATE units
              SET fuel_reference_l100km = $2,
                  fuel_reference_updated_by = $3,
                  fuel_reference_updated_at = now(),
                  updated_by = $3,
                  updated_at = now()
            WHERE id = $1
            RETURNING id AS unit_id,
                      code,
                      plate,
                      is_active,
                      fuel_reference_l100km,
                      fuel_reference_updated_at`,
          [id, fuelReferenceL100km, actor.id],
        );
        return mapReference(updated.rows[0]!, actor.fullName);
      });
    },
  );
}
