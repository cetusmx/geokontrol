import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type { Pool } from 'pg';
import {
  CompanySettingsSchema,
  UpdateCompanyRequestSchema,
  type CompanySettings,
} from '@geokontrol/core';
import { withTransaction } from '../db.js';

export interface AdminCompanyRoutesOptions {
  pool: Pool;
}

interface CompanyRow {
  legal_name: string;
  trade_name: string;
  rfc: string | null;
  phone: string | null;
  address_text: string;
  dist_center_lat: string | null;
  dist_center_lng: string | null;
  dist_center_updated_at: Date | null;
  updated_at: Date;
}

function mapCompanySettings(row: CompanyRow | undefined): CompanySettings {
  if (!row) {
    return {
      legalName: '',
      tradeName: '',
      rfc: null,
      phone: null,
      addressText: '',
      distCenterLat: null,
      distCenterLng: null,
      distCenterUpdatedAt: null,
      updatedAt: new Date().toISOString(),
    };
  }

  return {
    legalName: row.legal_name,
    tradeName: row.trade_name,
    rfc: row.rfc,
    phone: row.phone,
    addressText: row.address_text,
    distCenterLat: row.dist_center_lat !== null ? Number(row.dist_center_lat) : null,
    distCenterLng: row.dist_center_lng !== null ? Number(row.dist_center_lng) : null,
    distCenterUpdatedAt: row.dist_center_updated_at
      ? new Date(row.dist_center_updated_at).toISOString()
      : null,
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

export async function adminCompanyRoutes(
  fastify: FastifyInstance,
  options: AdminCompanyRoutesOptions,
): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  app.get(
    '/api/v1/admin/company',
    {
      config: { roles: ['administrador'] },
      schema: {
        response: { 200: CompanySettingsSchema },
      },
    },
    async () => {
      const result = await options.pool.query<CompanyRow>(
        `SELECT
          legal_name,
          trade_name,
          rfc,
          phone,
          address_text,
          dist_center_lat,
          dist_center_lng,
          dist_center_updated_at,
          updated_at
         FROM company_settings
         WHERE id = 1`,
      );
      return mapCompanySettings(result.rows[0]);
    },
  );

  app.put(
    '/api/v1/admin/company',
    {
      config: { roles: ['administrador'] },
      schema: {
        body: UpdateCompanyRequestSchema,
        response: { 200: CompanySettingsSchema },
      },
    },
    async (request) => {
      const actor = request.authUser!;
      const { legalName, tradeName, rfc, phone, addressText, distCenterLat, distCenterLng } =
        request.body;

      return withTransaction(options.pool, async (client) => {
        const result = await client.query<CompanyRow>(
          `INSERT INTO company_settings (
            id,
            legal_name,
            trade_name,
            rfc,
            phone,
            address_text,
            dist_center_lat,
            dist_center_lng,
            dist_center_updated_by,
            dist_center_updated_at,
            updated_by,
            updated_at
          )
          VALUES (1, $1, $2, $3, $4, $5, $6, $7, $8, now(), $8, now())
          ON CONFLICT (id) DO UPDATE SET
            legal_name = EXCLUDED.legal_name,
            trade_name = EXCLUDED.trade_name,
            rfc = EXCLUDED.rfc,
            phone = EXCLUDED.phone,
            address_text = EXCLUDED.address_text,
            dist_center_lat = EXCLUDED.dist_center_lat,
            dist_center_lng = EXCLUDED.dist_center_lng,
            dist_center_updated_by = EXCLUDED.dist_center_updated_by,
            dist_center_updated_at = now(),
            updated_by = EXCLUDED.updated_by,
            updated_at = now()
          RETURNING
            legal_name,
            trade_name,
            rfc,
            phone,
            address_text,
            dist_center_lat,
            dist_center_lng,
            dist_center_updated_at,
            updated_at`,
          [
            legalName,
            tradeName,
            rfc ?? null,
            phone ?? null,
            addressText,
            distCenterLat,
            distCenterLng,
            actor.id,
          ],
        );

        // La siembra del corralón (`REQ-02`): una instalación configurada
        // después de migrar necesita la geocerca para evaluar corralón, abrir
        // `corralon_fuera_de_hora` y cerrar sola. Solo se crea cuando no hay
        // ninguna fila —activa o de baja—, así guardar el centro no pisa un
        // pin editado ni duplica el patio, y nunca se siembra `(0, 0)`: ese pin
        // no describe ningún patio y la tarjeta lo rechaza. El `ON CONFLICT`
        // sin objetivo absorbe en la misma sentencia los dos índices únicos
        // —el del único activo y el del nombre—, así la carrera de dos
        // guardados simultáneos no aborta la transacción ni deja la empresa sin
        // persistir.
        await client.query(
          `INSERT INTO geofences (kind, name, lat, lng, radius_m, created_by)
           SELECT 'corralon', 'Corralón', $1, $2, 200, $3
            WHERE NOT EXISTS (SELECT 1 FROM geofences WHERE kind = 'corralon')
              AND NOT ($1::numeric = 0 AND $2::numeric = 0)
           ON CONFLICT DO NOTHING`,
          [distCenterLat, distCenterLng, actor.id],
        );

        return mapCompanySettings(result.rows[0]);
      });
    },
  );
}
