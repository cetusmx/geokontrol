import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type { Pool } from 'pg';
import {
  AdminAssistantSchema,
  AdminCatalogsSchema,
  AdminFuelStationSchema,
  AdminOperatorSchema,
  AdminUnitSchema,
  AppError,
  CatalogEntryIdParamsSchema,
  CreateCatalogAssistantRequestSchema,
  CreateCatalogOperatorRequestSchema,
  CreateCatalogUnitRequestSchema,
  ERROR_CODES,
  UpdateCatalogAssistantRequestSchema,
  UpdateCatalogOperatorRequestSchema,
  UpdateCatalogUnitRequestSchema,
  type AdminAssistant,
  type AdminCatalogs,
  type AdminDispatchSettings,
  type AdminFuelStation,
  type AdminOperator,
  type AdminUnit,
  type AdminWarehouse,
} from '@geokontrol/core';
import { withTransaction, type DbClient } from '../db.js';
import { DEFAULT_STOP_SERVICE_MINUTES } from '../dispatch/plan.js';
import { DEFAULT_RESERVATION_MINUTES } from '../dispatch/reservations.js';

export interface AdminCatalogRoutesOptions {
  pool: Pool;
}

interface UnitRow {
  id: string;
  code: string;
  plate: string | null;
  is_active: boolean;
  updated_at: Date;
  updated_by_name?: string | null;
}

interface OperatorRow {
  id: string;
  full_name: string;
  phone: string | null;
  is_active: boolean;
  updated_at: Date;
  updated_by_name?: string | null;
}

interface AssistantRow {
  id: string;
  full_name: string;
  is_active: boolean;
  updated_at: Date;
  updated_by_name?: string | null;
}

interface FuelStationRow {
  id: string;
  name: string;
  lat: string;
  lng: string;
  is_active: boolean;
  updated_at: Date;
  updated_by_name?: string | null;
}

interface WarehouseRow {
  id: string;
  name: string;
  lat: string;
  lng: string;
  loading_minutes: number | string;
  is_active: boolean;
  updated_at: Date;
  updated_by_name?: string | null;
}

interface DispatchSettingsRow {
  stop_service_minutes: number | string | null;
  dispatch_reservation_minutes: number | string | null;
  dispatch_settings_updated_at: Date | null;
  updated_by_name: string | null;
}

function iso(value: Date | string | null | undefined): string {
  return new Date(value ?? Date.now()).toISOString();
}

function mapUnit(row: UnitRow, authorName: string | null): AdminUnit {
  return {
    id: row.id,
    code: row.code,
    plate: row.plate,
    isActive: row.is_active,
    updatedAt: iso(row.updated_at),
    updatedByName: row.updated_by_name ?? authorName,
  };
}

function mapOperator(row: OperatorRow, authorName: string | null): AdminOperator {
  return {
    id: row.id,
    fullName: row.full_name,
    phone: row.phone,
    isActive: row.is_active,
    updatedAt: iso(row.updated_at),
    updatedByName: row.updated_by_name ?? authorName,
  };
}

function mapAssistant(row: AssistantRow, authorName: string | null): AdminAssistant {
  return {
    id: row.id,
    fullName: row.full_name,
    isActive: row.is_active,
    updatedAt: iso(row.updated_at),
    updatedByName: row.updated_by_name ?? authorName,
  };
}

function mapFuelStation(row: FuelStationRow): AdminFuelStation {
  return {
    id: row.id,
    name: row.name,
    lat: Number(row.lat),
    lng: Number(row.lng),
    isActive: row.is_active,
    updatedAt: iso(row.updated_at),
    updatedByName: row.updated_by_name ?? null,
  };
}

function mapWarehouse(row: WarehouseRow): AdminWarehouse {
  return {
    id: row.id,
    name: row.name,
    lat: Number(row.lat),
    lng: Number(row.lng),
    loadingMinutes: Number(row.loading_minutes),
    isActive: row.is_active,
    updatedAt: iso(row.updated_at),
    updatedByName: row.updated_by_name ?? null,
  };
}

function mapSettings(row: DispatchSettingsRow | undefined): AdminDispatchSettings {
  if (!row) {
    return {
      stopServiceMinutes: DEFAULT_STOP_SERVICE_MINUTES,
      dispatchReservationMinutes: DEFAULT_RESERVATION_MINUTES,
      updatedAt: null,
      updatedByName: null,
    };
  }
  return {
    stopServiceMinutes:
      row.stop_service_minutes === null || row.stop_service_minutes === undefined
        ? DEFAULT_STOP_SERVICE_MINUTES
        : Number(row.stop_service_minutes),
    dispatchReservationMinutes:
      row.dispatch_reservation_minutes === null || row.dispatch_reservation_minutes === undefined
        ? DEFAULT_RESERVATION_MINUTES
        : Number(row.dispatch_reservation_minutes),
    updatedAt: row.dispatch_settings_updated_at
      ? new Date(row.dispatch_settings_updated_at).toISOString()
      : null,
    updatedByName: row.updated_by_name ?? null,
  };
}

function notFound(): never {
  throw new AppError(
    404,
    ERROR_CODES.CATALOG_ENTRY_NOT_FOUND,
    'El registro del catálogo no existe.',
  );
}

function requirePayload(hasField: boolean): void {
  if (!hasField) {
    throw new AppError(
      400,
      ERROR_CODES.EMPTY_PATCH_PAYLOAD,
      'Envía al menos un campo para actualizar.',
    );
  }
}

/**
 * El único índice único del catálogo es `units.code`: el `409` traduce el
 * `23505` de PostgreSQL y nunca deja ver su mensaje (E09-REQ-06).
 */
function rethrowUnitCodeTaken(err: unknown, code: string): never {
  const pgErr = err as { code?: string };
  if (pgErr.code === '23505') {
    const message = `El código ${code} ya existe en otra unidad.`;
    throw new AppError(409, ERROR_CODES.UNIT_CODE_TAKEN, message, { code: [message] });
  }
  throw err;
}

/**
 * Lectura compartida de las cinco listas con activas e inactivas. El autor del
 * último cambio sale de `COALESCE(updated_by, created_by)`, así que una fila
 * sembrada a mano sin autor devuelve `null` y la celda pinta `—`.
 */
async function loadAdminCatalogs(client: DbClient): Promise<AdminCatalogs> {
  const unitsRes = await client.query<UnitRow>(
    `SELECT u.id,
            u.code,
            u.plate,
            u.is_active,
            u.updated_at,
            a.full_name AS updated_by_name
     FROM units u
     LEFT JOIN users a ON a.id = COALESCE(u.updated_by, u.created_by)
     ORDER BY u.code ASC`,
  );
  const operatorsRes = await client.query<OperatorRow>(
    `SELECT o.id,
            o.full_name,
            o.phone,
            o.is_active,
            o.updated_at,
            a.full_name AS updated_by_name
     FROM operators o
     LEFT JOIN users a ON a.id = COALESCE(o.updated_by, o.created_by)
     ORDER BY o.full_name ASC`,
  );
  const assistantsRes = await client.query<AssistantRow>(
    `SELECT s.id,
            s.full_name,
            s.is_active,
            s.updated_at,
            a.full_name AS updated_by_name
     FROM assistants s
     LEFT JOIN users a ON a.id = COALESCE(s.updated_by, s.created_by)
     ORDER BY s.full_name ASC`,
  );
  const fuelStationsRes = await client.query<FuelStationRow>(
    `SELECT f.id,
            f.name,
            f.lat,
            f.lng,
            f.is_active,
            f.updated_at,
            a.full_name AS updated_by_name
     FROM fuel_stations f
     LEFT JOIN users a ON a.id = COALESCE(f.updated_by, f.created_by)
     ORDER BY f.name ASC`,
  );
  const warehousesRes = await client.query<WarehouseRow>(
    `SELECT w.id,
            w.name,
            w.lat,
            w.lng,
            w.loading_minutes,
            w.is_active,
            w.updated_at,
            a.full_name AS updated_by_name
     FROM warehouses w
     LEFT JOIN users a ON a.id = COALESCE(w.updated_by, w.created_by)
     ORDER BY w.name ASC`,
  );
  const settingsRes = await client.query<DispatchSettingsRow>(
    `SELECT c.stop_service_minutes,
            c.dispatch_reservation_minutes,
            c.dispatch_settings_updated_at,
            a.full_name AS updated_by_name
     FROM company_settings c
     LEFT JOIN users a ON a.id = c.dispatch_settings_updated_by
     WHERE c.id = 1`,
  );

  return {
    units: unitsRes.rows.map((row) => mapUnit(row, null)),
    operators: operatorsRes.rows.map((row) => mapOperator(row, null)),
    assistants: assistantsRes.rows.map((row) => mapAssistant(row, null)),
    fuelStations: fuelStationsRes.rows.map(mapFuelStation),
    warehouses: warehousesRes.rows.map(mapWarehouse),
    settings: mapSettings(settingsRes.rows[0]),
  };
}

export async function adminCatalogRoutes(
  fastify: FastifyInstance,
  options: AdminCatalogRoutesOptions,
): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  app.get(
    '/api/v1/admin/catalogos',
    {
      config: { roles: ['administrador'] },
      schema: {
        response: { 200: AdminCatalogsSchema },
      },
    },
    async () => withTransaction(options.pool, (client) => loadAdminCatalogs(client)),
  );

  /* ------------------------------ unidades ----------------------------- */

  app.post(
    '/api/v1/admin/catalogos/unidades',
    {
      config: { roles: ['administrador'] },
      schema: {
        body: CreateCatalogUnitRequestSchema,
        response: { 201: AdminUnitSchema },
      },
    },
    async (request, reply) => {
      const actor = request.authUser!;
      const { code, plate } = request.body;

      try {
        const result = await options.pool.query<UnitRow>(
          `INSERT INTO units (code, plate, created_by, updated_by)
           VALUES ($1, $2, $3, $3)
           RETURNING id, code, plate, is_active, updated_at`,
          [code, plate ?? null, actor.id],
        );
        return reply.status(201).send(mapUnit(result.rows[0]!, actor.fullName));
      } catch (err) {
        rethrowUnitCodeTaken(err, code);
      }
    },
  );

  app.patch(
    '/api/v1/admin/catalogos/unidades/:id',
    {
      config: { roles: ['administrador'] },
      schema: {
        params: CatalogEntryIdParamsSchema,
        body: UpdateCatalogUnitRequestSchema,
        response: { 200: AdminUnitSchema },
      },
    },
    async (request) => {
      const actor = request.authUser!;
      const { id } = request.params;
      const { code, plate, isActive } = request.body;

      requirePayload(code !== undefined || plate !== undefined || isActive !== undefined);

      return withTransaction(options.pool, async (client) => {
        const currentRes = await client.query<UnitRow>(
          `SELECT id, code, plate, is_active, updated_at
           FROM units
           WHERE id = $1
           FOR UPDATE`,
          [id],
        );
        const current = currentRes.rows[0];
        if (!current) notFound();

        const nextCode = code ?? current.code;
        const nextPlate = plate !== undefined ? plate : current.plate;
        const nextActive = isActive ?? current.is_active;

        try {
          const result = await client.query<UnitRow>(
            `UPDATE units
             SET code = $2,
                 plate = $3,
                 is_active = $4,
                 updated_by = $5,
                 updated_at = now()
             WHERE id = $1
             RETURNING id, code, plate, is_active, updated_at`,
            [id, nextCode, nextPlate, nextActive, actor.id],
          );
          return mapUnit(result.rows[0]!, actor.fullName);
        } catch (err) {
          rethrowUnitCodeTaken(err, nextCode);
        }
      });
    },
  );

  /* ----------------------------- operadores ---------------------------- */

  app.post(
    '/api/v1/admin/catalogos/operadores',
    {
      config: { roles: ['administrador'] },
      schema: {
        body: CreateCatalogOperatorRequestSchema,
        response: { 201: AdminOperatorSchema },
      },
    },
    async (request, reply) => {
      const actor = request.authUser!;
      const { fullName, phone } = request.body;

      const result = await options.pool.query<OperatorRow>(
        `INSERT INTO operators (full_name, phone, created_by, updated_by)
         VALUES ($1, $2, $3, $3)
         RETURNING id, full_name, phone, is_active, updated_at`,
        [fullName, phone ?? null, actor.id],
      );
      return reply.status(201).send(mapOperator(result.rows[0]!, actor.fullName));
    },
  );

  app.patch(
    '/api/v1/admin/catalogos/operadores/:id',
    {
      config: { roles: ['administrador'] },
      schema: {
        params: CatalogEntryIdParamsSchema,
        body: UpdateCatalogOperatorRequestSchema,
        response: { 200: AdminOperatorSchema },
      },
    },
    async (request) => {
      const actor = request.authUser!;
      const { id } = request.params;
      const { fullName, phone, isActive } = request.body;

      requirePayload(fullName !== undefined || phone !== undefined || isActive !== undefined);

      return withTransaction(options.pool, async (client) => {
        const currentRes = await client.query<OperatorRow>(
          `SELECT id, full_name, phone, is_active, updated_at
           FROM operators
           WHERE id = $1
           FOR UPDATE`,
          [id],
        );
        const current = currentRes.rows[0];
        if (!current) notFound();

        const nextName = fullName ?? current.full_name;
        const nextPhone = phone !== undefined ? phone : current.phone;
        const nextActive = isActive ?? current.is_active;

        const result = await client.query<OperatorRow>(
          `UPDATE operators
           SET full_name = $2,
               phone = $3,
               is_active = $4,
               updated_by = $5,
               updated_at = now()
           WHERE id = $1
           RETURNING id, full_name, phone, is_active, updated_at`,
          [id, nextName, nextPhone, nextActive, actor.id],
        );
        return mapOperator(result.rows[0]!, actor.fullName);
      });
    },
  );

  /* ------------------------------ ayudantes ---------------------------- */

  app.post(
    '/api/v1/admin/catalogos/ayudantes',
    {
      config: { roles: ['administrador'] },
      schema: {
        body: CreateCatalogAssistantRequestSchema,
        response: { 201: AdminAssistantSchema },
      },
    },
    async (request, reply) => {
      const actor = request.authUser!;
      const { fullName } = request.body;

      const result = await options.pool.query<AssistantRow>(
        `INSERT INTO assistants (full_name, created_by, updated_by)
         VALUES ($1, $2, $2)
         RETURNING id, full_name, is_active, updated_at`,
        [fullName, actor.id],
      );
      return reply.status(201).send(mapAssistant(result.rows[0]!, actor.fullName));
    },
  );

  app.patch(
    '/api/v1/admin/catalogos/ayudantes/:id',
    {
      config: { roles: ['administrador'] },
      schema: {
        params: CatalogEntryIdParamsSchema,
        body: UpdateCatalogAssistantRequestSchema,
        response: { 200: AdminAssistantSchema },
      },
    },
    async (request) => {
      const actor = request.authUser!;
      const { id } = request.params;
      const { fullName, isActive } = request.body;

      requirePayload(fullName !== undefined || isActive !== undefined);

      return withTransaction(options.pool, async (client) => {
        const currentRes = await client.query<AssistantRow>(
          `SELECT id, full_name, is_active, updated_at
           FROM assistants
           WHERE id = $1
           FOR UPDATE`,
          [id],
        );
        const current = currentRes.rows[0];
        if (!current) notFound();

        const nextName = fullName ?? current.full_name;
        const nextActive = isActive ?? current.is_active;

        const result = await client.query<AssistantRow>(
          `UPDATE assistants
           SET full_name = $2,
               is_active = $3,
               updated_by = $4,
               updated_at = now()
           WHERE id = $1
           RETURNING id, full_name, is_active, updated_at`,
          [id, nextName, nextActive, actor.id],
        );
        return mapAssistant(result.rows[0]!, actor.fullName);
      });
    },
  );
}
