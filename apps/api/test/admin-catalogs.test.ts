import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Pool } from 'pg';
import type { Role } from '@geokontrol/core';
import { buildApp } from '../src/app.js';
import { createSession, SESSION_COOKIE_NAME } from '../src/auth/session.js';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');

interface UserRecord {
  id: string;
  username: string;
  full_name: string;
  role: Role;
  status: 'active' | 'inactive';
  must_change_password: boolean;
}

interface SessionRecord {
  id: string;
  user_id: string;
  token_hash: Buffer;
  created_at: Date;
  last_activity_at: Date;
  expires_at: Date;
  max_expires_at: Date;
  revoked_at: Date | null;
}

interface AuditFields {
  created_by: string | null;
  created_at: Date;
  updated_by: string | null;
  updated_at: Date;
}

interface UnitRecord extends AuditFields {
  id: string;
  code: string;
  plate: string | null;
  is_active: boolean;
}

interface OperatorRecord extends AuditFields {
  id: string;
  full_name: string;
  phone: string | null;
  is_active: boolean;
}

interface AssistantRecord extends AuditFields {
  id: string;
  full_name: string;
  is_active: boolean;
}

interface FuelStationRecord extends AuditFields {
  id: string;
  name: string;
  lat: string;
  lng: string;
  is_active: boolean;
}

interface WarehouseRecord extends AuditFields {
  id: string;
  name: string;
  lat: string;
  lng: string;
  loading_minutes: number;
  is_active: boolean;
}

interface CompanyRecord {
  id: 1;
  dist_center_lat: string | null;
  dist_center_lng: string | null;
  stop_service_minutes: number;
  dispatch_reservation_minutes: number;
  dispatch_settings_updated_by: string | null;
  dispatch_settings_updated_at: Date | null;
}

/**
 * El corralón que siembra el `PUT` de empresa (`REQ-02`). El doble solo guarda
 * lo que la siembra escribe: la pantalla del corralón tiene su propia suite.
 */
interface GeofenceRecord {
  id: string;
  kind: 'corralon';
  name: string;
  lat: string;
  lng: string;
  radius_m: number;
  is_active: boolean;
  created_by: string | null;
  created_at: Date;
  updated_by: string | null;
  updated_at: Date;
}

const emptyResult = (rows: unknown[] = []) => ({ rows, rowCount: rows.length });

function duplicateKeyError(): Error & { code: string } {
  const error = new Error('duplicate key value violates unique constraint "units_code_uidx"') as Error & {
    code: string;
  };
  error.code = '23505';
  return error;
}

/**
 * Doble de `Pool` en memoria por coincidencia de SQL, como `routes.test.ts`.
 * Emula la fila única de empresa, las cinco tablas del catálogo y la resolución
 * del autor por `COALESCE(updated_by, created_by)`.
 */
function createCatalogPool() {
  const users = new Map<string, UserRecord>();
  const sessions = new Map<string, SessionRecord>();
  const units = new Map<string, UnitRecord>();
  const operators = new Map<string, OperatorRecord>();
  const assistants = new Map<string, AssistantRecord>();
  const fuelStations = new Map<string, FuelStationRecord>();
  const warehouses = new Map<string, WarehouseRecord>();
  const geofences = new Map<string, GeofenceRecord>();
  let company: CompanyRecord | null = null;
  let txLock: Promise<void> = Promise.resolve();

  const authorName = (row: AuditFields): string | null => {
    const id = row.updated_by ?? row.created_by;
    return id ? (users.get(id)?.full_name ?? null) : null;
  };

  // `now()` en PostgreSQL siempre avanza: el doble garantiza que la edición
  // deje una hora posterior a la del alta aunque corran en el mismo milisegundo.
  const advanced = (current: Date): Date =>
    new Date(Math.max(Date.now(), current.getTime() + 1));

  const runQuery = async (sql: string, params: unknown[] = []) => {
    const normalized = sql.replace(/\s+/g, ' ').trim();

    /* ------------------------------- auth -------------------------------- */
    if (normalized === 'SELECT 1') {
      return emptyResult([{ '?column?': 1 }]);
    }

    if (normalized.startsWith('INSERT INTO sessions (')) {
      const userId = String(params[0]);
      const user = users.get(userId);
      if (!user || user.status !== 'active') return emptyResult();
      const now = new Date();
      const session: SessionRecord = {
        id: crypto.randomUUID(),
        user_id: userId,
        token_hash: params[1] as Buffer,
        created_at: now,
        last_activity_at: now,
        expires_at: new Date(now.getTime() + 12 * 3600_000),
        max_expires_at: new Date(now.getTime() + 7 * 86400_000),
        revoked_at: null,
      };
      sessions.set(session.id, session);
      return emptyResult([{ expires_at: session.expires_at, max_expires_at: session.max_expires_at }]);
    }

    if (normalized.startsWith('SELECT s.id AS session_id')) {
      const tokenHash = params[0] as Buffer;
      const session = [...sessions.values()].find((candidate) =>
        candidate.token_hash.equals(tokenHash),
      );
      if (!session) return emptyResult();
      const user = users.get(session.user_id);
      if (!user) return emptyResult();
      return emptyResult([
        {
          session_id: session.id,
          revoked_at: session.revoked_at,
          expires_at: session.expires_at,
          max_expires_at: session.max_expires_at,
          user_id: user.id,
          username: user.username,
          full_name: user.full_name,
          role: user.role,
          must_change_password: user.must_change_password,
          user_status: user.status,
        },
      ]);
    }

    if (normalized.startsWith('UPDATE sessions SET last_activity_at = now(),')) {
      const session = sessions.get(String(params[0]));
      if (!session) return emptyResult();
      const slidingHours = Number(params[1]);
      const now = new Date();
      session.last_activity_at = now;
      const slid = new Date(now.getTime() + slidingHours * 3600_000);
      session.expires_at = slid < session.max_expires_at ? slid : session.max_expires_at;
      return emptyResult([{ expires_at: session.expires_at }]);
    }

    /* -------------------- lectura de administración ---------------------- */
    if (
      normalized.startsWith(
        'SELECT u.id, u.code, u.plate, u.is_active, u.updated_at, a.full_name AS updated_by_name FROM units u',
      )
    ) {
      const rows = [...units.values()]
        .sort((left, right) => (left.code < right.code ? -1 : left.code > right.code ? 1 : 0))
        .map((unit) => ({ ...unit, updated_by_name: authorName(unit) }));
      return emptyResult(rows);
    }

    if (
      normalized.startsWith(
        'SELECT o.id, o.full_name, o.phone, o.is_active, o.updated_at, a.full_name AS updated_by_name FROM operators o',
      )
    ) {
      const rows = [...operators.values()]
        .sort((left, right) => left.full_name.localeCompare(right.full_name))
        .map((operator) => ({ ...operator, updated_by_name: authorName(operator) }));
      return emptyResult(rows);
    }

    if (
      normalized.startsWith(
        'SELECT s.id, s.full_name, s.is_active, s.updated_at, a.full_name AS updated_by_name FROM assistants s',
      )
    ) {
      const rows = [...assistants.values()]
        .sort((left, right) => left.full_name.localeCompare(right.full_name))
        .map((assistant) => ({ ...assistant, updated_by_name: authorName(assistant) }));
      return emptyResult(rows);
    }

    if (
      normalized.startsWith(
        'SELECT f.id, f.name, f.lat, f.lng, f.is_active, f.updated_at, a.full_name AS updated_by_name FROM fuel_stations f',
      )
    ) {
      const rows = [...fuelStations.values()]
        .sort((left, right) => left.name.localeCompare(right.name))
        .map((station) => ({ ...station, updated_by_name: authorName(station) }));
      return emptyResult(rows);
    }

    if (
      normalized.startsWith(
        'SELECT w.id, w.name, w.lat, w.lng, w.loading_minutes, w.is_active, w.updated_at, a.full_name AS updated_by_name FROM warehouses w',
      )
    ) {
      const rows = [...warehouses.values()]
        .sort((left, right) => left.name.localeCompare(right.name))
        .map((warehouse) => ({ ...warehouse, updated_by_name: authorName(warehouse) }));
      return emptyResult(rows);
    }

    if (
      normalized.startsWith(
        'SELECT c.stop_service_minutes, c.dispatch_reservation_minutes, c.dispatch_settings_updated_at',
      )
    ) {
      if (!company) return emptyResult();
      return emptyResult([
        {
          stop_service_minutes: company.stop_service_minutes,
          dispatch_reservation_minutes: company.dispatch_reservation_minutes,
          dispatch_settings_updated_at: company.dispatch_settings_updated_at,
          updated_by_name: company.dispatch_settings_updated_by
            ? (users.get(company.dispatch_settings_updated_by)?.full_name ?? null)
            : null,
        },
      ]);
    }

    /* ------------------- parámetros del despacho (PUT) ------------------- */
    if (
      normalized.startsWith(
        'SELECT c.stop_service_minutes, c.dispatch_reservation_minutes, c.dispatch_settings_updated_by,',
      )
    ) {
      if (!company) return emptyResult();
      return emptyResult([
        {
          stop_service_minutes: company.stop_service_minutes,
          dispatch_reservation_minutes: company.dispatch_reservation_minutes,
          dispatch_settings_updated_by: company.dispatch_settings_updated_by,
          dispatch_settings_updated_at: company.dispatch_settings_updated_at,
          updated_by_name: company.dispatch_settings_updated_by
            ? (users.get(company.dispatch_settings_updated_by)?.full_name ?? null)
            : null,
        },
      ]);
    }

    if (
      normalized.startsWith(
        'INSERT INTO company_settings ( id, stop_service_minutes, dispatch_reservation_minutes',
      )
    ) {
      const now = new Date();
      // El `UPSERT` conserva el centro ya configurado y crea la fila si faltaba.
      company = {
        id: 1,
        dist_center_lat: company?.dist_center_lat ?? null,
        dist_center_lng: company?.dist_center_lng ?? null,
        stop_service_minutes: Number(params[0]),
        dispatch_reservation_minutes: Number(params[1]),
        dispatch_settings_updated_by: String(params[2]),
        dispatch_settings_updated_at: now,
      };
      return emptyResult([
        {
          stop_service_minutes: company.stop_service_minutes,
          dispatch_reservation_minutes: company.dispatch_reservation_minutes,
          dispatch_settings_updated_at: company.dispatch_settings_updated_at,
        },
      ]);
    }

    if (normalized.startsWith('UPDATE company_settings SET stop_service_minutes = $1,')) {
      if (!company) return emptyResult();
      company = {
        ...company,
        stop_service_minutes: Number(params[0]),
        dispatch_reservation_minutes: Number(params[1]),
        dispatch_settings_updated_by: String(params[2]),
        dispatch_settings_updated_at: company.dispatch_settings_updated_at
          ? advanced(company.dispatch_settings_updated_at)
          : new Date(),
      };
      return emptyResult([
        {
          stop_service_minutes: company.stop_service_minutes,
          dispatch_reservation_minutes: company.dispatch_reservation_minutes,
          dispatch_settings_updated_at: company.dispatch_settings_updated_at,
        },
      ]);
    }

    /* -------------------- datos de empresa (PUT de E01) ------------------ */
    if (
      normalized.startsWith(
        'INSERT INTO company_settings ( id, legal_name, trade_name, rfc, phone, address_text, dist_center_lat,',
      )
    ) {
      const now = new Date();
      // El `UPSERT` de empresa escribe sólo sus columnas: los cuatro valores
      // del despacho y su auditoría siguen como estaban (`AD-25`).
      company = {
        id: 1,
        dist_center_lat:
          params[5] === null || params[5] === undefined ? null : String(params[5]),
        dist_center_lng:
          params[6] === null || params[6] === undefined ? null : String(params[6]),
        stop_service_minutes: company?.stop_service_minutes ?? 15,
        dispatch_reservation_minutes: company?.dispatch_reservation_minutes ?? 20,
        dispatch_settings_updated_by: company?.dispatch_settings_updated_by ?? null,
        dispatch_settings_updated_at: company?.dispatch_settings_updated_at ?? null,
      };
      return emptyResult([
        {
          legal_name: String(params[0]),
          trade_name: String(params[1]),
          rfc: (params[2] as string | null) ?? null,
          phone: (params[3] as string | null) ?? null,
          address_text: String(params[4]),
          dist_center_lat: company.dist_center_lat,
          dist_center_lng: company.dist_center_lng,
          dist_center_updated_at: now,
          updated_at: now,
        },
      ]);
    }

    /* ------------------ siembra del corralón (REQ-02) ------------------- */
    if (
      normalized.startsWith(
        `INSERT INTO geofences (kind, name, lat, lng, radius_m, created_by) SELECT 'corralon'`,
      )
    ) {
      // `WHERE NOT EXISTS` + `ON CONFLICT DO NOTHING`: con una fila previa —de
      // alta o de baja— no se escribe ni se duplica.
      if ([...geofences.values()].some((geofence) => geofence.kind === 'corralon')) {
        return emptyResult();
      }
      const now = new Date();
      const geofence: GeofenceRecord = {
        id: crypto.randomUUID(),
        kind: 'corralon',
        name: 'Corralón',
        lat: String(params[0]),
        lng: String(params[1]),
        radius_m: 200,
        is_active: true,
        created_by: String(params[2]),
        created_at: now,
        updated_by: null,
        updated_at: now,
      };
      geofences.set(geofence.id, geofence);
      return emptyResult();
    }

    /* ------------------- lectura del despacho (solo activas) ------------- */
    if (normalized.startsWith('SELECT id, code, plate, is_active FROM units WHERE is_active = true')) {
      const rows = [...units.values()]
        .filter((unit) => unit.is_active)
        .sort((left, right) => (left.code < right.code ? -1 : left.code > right.code ? 1 : 0));
      return emptyResult(rows);
    }

    if (
      normalized.startsWith(
        'SELECT id, full_name, phone, is_active FROM operators WHERE is_active = true',
      )
    ) {
      return emptyResult(
        [...operators.values()]
          .filter((operator) => operator.is_active)
          .sort((left, right) => left.full_name.localeCompare(right.full_name)),
      );
    }

    if (
      normalized.startsWith('SELECT id, full_name, is_active FROM assistants WHERE is_active = true')
    ) {
      return emptyResult(
        [...assistants.values()]
          .filter((assistant) => assistant.is_active)
          .sort((left, right) => left.full_name.localeCompare(right.full_name)),
      );
    }

    if (
      normalized.startsWith(
        'SELECT id, name, lat, lng, is_active FROM fuel_stations WHERE is_active = true',
      )
    ) {
      return emptyResult([...fuelStations.values()].filter((station) => station.is_active));
    }

    if (
      normalized.startsWith(
        'SELECT id, name, lat, lng, loading_minutes, is_active FROM warehouses WHERE is_active = true',
      )
    ) {
      return emptyResult([...warehouses.values()].filter((warehouse) => warehouse.is_active));
    }

    if (normalized.startsWith('SELECT dist_center_lat, dist_center_lng, stop_service_minutes')) {
      if (!company) return emptyResult();
      return emptyResult([
        {
          dist_center_lat: company.dist_center_lat,
          dist_center_lng: company.dist_center_lng,
          stop_service_minutes: company.stop_service_minutes,
          dispatch_reservation_minutes: company.dispatch_reservation_minutes,
        },
      ]);
    }

    /* ------------------------------ unidades ----------------------------- */
    if (normalized.startsWith('INSERT INTO units (code, plate, created_by, updated_by)')) {
      const code = String(params[0]);
      if ([...units.values()].some((unit) => unit.code === code)) {
        throw duplicateKeyError();
      }
      const now = new Date();
      const unit: UnitRecord = {
        id: crypto.randomUUID(),
        code,
        plate: (params[1] as string | null) ?? null,
        is_active: true,
        // El INSERT envía el autor en $3 para created_by y updated_by.
        created_by: String(params[2]),
        created_at: now,
        updated_by: String(params[2]),
        updated_at: now,
      };
      units.set(unit.id, unit);
      return emptyResult([unit]);
    }

    if (
      normalized.startsWith(
        'SELECT id, code, plate, is_active, updated_at FROM units WHERE id = $1 FOR UPDATE',
      )
    ) {
      const unit = units.get(String(params[0]));
      return emptyResult(unit ? [unit] : []);
    }

    if (normalized.startsWith('UPDATE units SET code = $2,')) {
      const unit = units.get(String(params[0]));
      if (!unit) return emptyResult();
      const code = String(params[1]);
      if ([...units.values()].some((candidate) => candidate.id !== unit.id && candidate.code === code)) {
        throw duplicateKeyError();
      }
      unit.code = code;
      unit.plate = (params[2] as string | null) ?? null;
      unit.is_active = Boolean(params[3]);
      unit.updated_by = String(params[4]);
      unit.updated_at = new Date();
      return emptyResult([unit]);
    }

    /* ----------------------------- operadores ---------------------------- */
    if (
      normalized.startsWith('INSERT INTO operators (full_name, phone, created_by, updated_by)')
    ) {
      const now = new Date();
      const operator: OperatorRecord = {
        id: crypto.randomUUID(),
        full_name: String(params[0]),
        phone: (params[1] as string | null) ?? null,
        is_active: true,
        // El INSERT envía el autor en $3 para created_by y updated_by.
        created_by: String(params[2]),
        created_at: now,
        updated_by: String(params[2]),
        updated_at: now,
      };
      operators.set(operator.id, operator);
      return emptyResult([operator]);
    }

    if (
      normalized.startsWith(
        'SELECT id, full_name, phone, is_active, updated_at FROM operators WHERE id = $1 FOR UPDATE',
      )
    ) {
      const operator = operators.get(String(params[0]));
      return emptyResult(operator ? [operator] : []);
    }

    if (normalized.startsWith('UPDATE operators SET full_name = $2,')) {
      const operator = operators.get(String(params[0]));
      if (!operator) return emptyResult();
      operator.full_name = String(params[1]);
      operator.phone = (params[2] as string | null) ?? null;
      operator.is_active = Boolean(params[3]);
      operator.updated_by = String(params[4]);
      operator.updated_at = new Date();
      return emptyResult([operator]);
    }

    /* ------------------------------ ayudantes ---------------------------- */
    if (normalized.startsWith('INSERT INTO assistants (full_name, created_by, updated_by)')) {
      const now = new Date();
      const assistant: AssistantRecord = {
        id: crypto.randomUUID(),
        full_name: String(params[0]),
        is_active: true,
        // El INSERT envía el autor en $2 para created_by y updated_by.
        created_by: String(params[1]),
        created_at: now,
        updated_by: String(params[1]),
        updated_at: now,
      };
      assistants.set(assistant.id, assistant);
      return emptyResult([assistant]);
    }

    if (
      normalized.startsWith(
        'SELECT id, full_name, is_active, updated_at FROM assistants WHERE id = $1 FOR UPDATE',
      )
    ) {
      const assistant = assistants.get(String(params[0]));
      return emptyResult(assistant ? [assistant] : []);
    }

    if (normalized.startsWith('UPDATE assistants SET full_name = $2,')) {
      const assistant = assistants.get(String(params[0]));
      if (!assistant) return emptyResult();
      assistant.full_name = String(params[1]);
      assistant.is_active = Boolean(params[2]);
      assistant.updated_by = String(params[3]);
      assistant.updated_at = new Date();
      return emptyResult([assistant]);
    }

    /* ----------------------------- gasolineras --------------------------- */
    if (
      normalized.startsWith(
        'INSERT INTO fuel_stations (name, lat, lng, created_by, updated_by)',
      )
    ) {
      const now = new Date();
      const station: FuelStationRecord = {
        id: crypto.randomUUID(),
        name: String(params[0]),
        lat: String(params[1]),
        lng: String(params[2]),
        is_active: true,
        // El INSERT envía el autor en $4 para created_by y updated_by.
        created_by: String(params[3]),
        created_at: now,
        updated_by: String(params[3]),
        updated_at: now,
      };
      fuelStations.set(station.id, station);
      return emptyResult([station]);
    }

    if (
      normalized.startsWith(
        'SELECT id, name, lat, lng, is_active, updated_at FROM fuel_stations WHERE id = $1 FOR UPDATE',
      )
    ) {
      const station = fuelStations.get(String(params[0]));
      return emptyResult(station ? [station] : []);
    }

    if (normalized.startsWith('UPDATE fuel_stations SET name = $2,')) {
      const station = fuelStations.get(String(params[0]));
      if (!station) return emptyResult();
      station.name = String(params[1]);
      station.lat = String(params[2]);
      station.lng = String(params[3]);
      station.is_active = Boolean(params[4]);
      station.updated_by = String(params[5]);
      station.updated_at = advanced(station.updated_at);
      return emptyResult([station]);
    }

    /* ------------------------------ almacenes ---------------------------- */
    if (
      normalized.startsWith(
        'INSERT INTO warehouses (name, lat, lng, loading_minutes, created_by, updated_by)',
      )
    ) {
      const now = new Date();
      const minutes = params[3] === null || params[3] === undefined ? 30 : Number(params[3]);
      const warehouse: WarehouseRecord = {
        id: crypto.randomUUID(),
        name: String(params[0]),
        lat: String(params[1]),
        lng: String(params[2]),
        // Sin minutos (null) la base aplica 30 (E09-REQ-16).
        loading_minutes: minutes,
        is_active: true,
        // El INSERT envía el autor en $5 para created_by y updated_by.
        created_by: String(params[4]),
        created_at: now,
        updated_by: String(params[4]),
        updated_at: now,
      };
      warehouses.set(warehouse.id, warehouse);
      return emptyResult([warehouse]);
    }

    if (
      normalized.startsWith(
        'SELECT id, name, lat, lng, loading_minutes, is_active, updated_at FROM warehouses WHERE id = $1 FOR UPDATE',
      )
    ) {
      const warehouse = warehouses.get(String(params[0]));
      return emptyResult(warehouse ? [warehouse] : []);
    }

    if (normalized.startsWith('UPDATE warehouses SET name = $2,')) {
      const warehouse = warehouses.get(String(params[0]));
      if (!warehouse) return emptyResult();
      warehouse.name = String(params[1]);
      warehouse.lat = String(params[2]);
      warehouse.lng = String(params[3]);
      warehouse.loading_minutes = Number(params[4]);
      warehouse.is_active = Boolean(params[5]);
      warehouse.updated_by = String(params[6]);
      warehouse.updated_at = advanced(warehouse.updated_at);
      return emptyResult([warehouse]);
    }

    throw new Error(`Unhandled query in fake pool: ${normalized}`);
  };

  const pool = {
    users,
    sessions,
    units,
    operators,
    assistants,
    fuelStations,
    warehouses,
    geofences,
    setCompany(next: CompanyRecord | null) {
      company = next;
    },
    getCompany(): CompanyRecord | null {
      return company;
    },
    query: (sql: string, params?: unknown[]) => runQuery(sql, params),
    connect: async () => {
      let releasePrev!: () => void;
      const prev = txLock;
      txLock = new Promise<void>((resolve) => {
        releasePrev = resolve;
      });
      await prev;
      return {
        query: async (sql: string, params?: unknown[]) => {
          if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
            return emptyResult();
          }
          return runQuery(sql, params);
        },
        release: () => {
          releasePrev();
        },
      };
    },
    end: async () => undefined,
  };

  return pool as unknown as Pool & typeof pool;
}

type CatalogPool = ReturnType<typeof createCatalogPool>;

async function seedUser(
  pool: CatalogPool,
  options: { username: string; fullName: string; role: Role },
): Promise<UserRecord> {
  const user: UserRecord = {
    id: crypto.randomUUID(),
    username: options.username,
    full_name: options.fullName,
    role: options.role,
    status: 'active',
    must_change_password: false,
  };
  pool.users.set(user.id, user);
  return user;
}

function seedUnit(
  pool: CatalogPool,
  options: { code: string; plate?: string | null; isActive?: boolean; createdBy?: string | null },
): UnitRecord {
  const now = new Date();
  const unit: UnitRecord = {
    id: crypto.randomUUID(),
    code: options.code,
    plate: options.plate ?? null,
    is_active: options.isActive ?? true,
    created_by: options.createdBy ?? null,
    created_at: now,
    updated_by: null,
    updated_at: now,
  };
  pool.units.set(unit.id, unit);
  return unit;
}

function seedOperator(
  pool: CatalogPool,
  options: { fullName: string; phone?: string | null; isActive?: boolean },
): OperatorRecord {
  const now = new Date();
  const operator: OperatorRecord = {
    id: crypto.randomUUID(),
    full_name: options.fullName,
    phone: options.phone ?? null,
    is_active: options.isActive ?? true,
    created_by: null,
    created_at: now,
    updated_by: null,
    updated_at: now,
  };
  pool.operators.set(operator.id, operator);
  return operator;
}

function seedAssistant(
  pool: CatalogPool,
  options: { fullName: string; isActive?: boolean },
): AssistantRecord {
  const now = new Date();
  const assistant: AssistantRecord = {
    id: crypto.randomUUID(),
    full_name: options.fullName,
    is_active: options.isActive ?? true,
    created_by: null,
    created_at: now,
    updated_by: null,
    updated_at: now,
  };
  pool.assistants.set(assistant.id, assistant);
  return assistant;
}

function seedWarehouse(pool: CatalogPool, name: string, loadingMinutes = 30): WarehouseRecord {
  const now = new Date();
  const warehouse: WarehouseRecord = {
    id: crypto.randomUUID(),
    name,
    lat: '21.130800',
    lng: '-101.690500',
    loading_minutes: loadingMinutes,
    is_active: true,
    created_by: null,
    created_at: now,
    updated_by: null,
    updated_at: now,
  };
  pool.warehouses.set(warehouse.id, warehouse);
  return warehouse;
}

function seedFuelStation(
  pool: CatalogPool,
  options: { name: string; lat?: string; lng?: string; isActive?: boolean },
): FuelStationRecord {
  const now = new Date();
  const station: FuelStationRecord = {
    id: crypto.randomUUID(),
    name: options.name,
    lat: options.lat ?? '21.123456',
    lng: options.lng ?? '-101.680112',
    is_active: options.isActive ?? true,
    created_by: null,
    created_at: now,
    updated_by: null,
    updated_at: now,
  };
  pool.fuelStations.set(station.id, station);
  return station;
}

/** La fila única de empresa con los dos parámetros del despacho (`AD-25`). */
function seedCompany(
  pool: CatalogPool,
  overrides: Partial<Omit<CompanyRecord, 'id'>> = {},
): CompanyRecord {
  const company: CompanyRecord = {
    id: 1,
    dist_center_lat: overrides.dist_center_lat ?? '21.104210',
    dist_center_lng: overrides.dist_center_lng ?? '-101.621840',
    stop_service_minutes: overrides.stop_service_minutes ?? 15,
    dispatch_reservation_minutes: overrides.dispatch_reservation_minutes ?? 20,
    dispatch_settings_updated_by: overrides.dispatch_settings_updated_by ?? null,
    dispatch_settings_updated_at: overrides.dispatch_settings_updated_at ?? null,
  };
  pool.setCompany(company);
  return company;
}

/** Sesión de otro usuario sobre el mismo doble, sin pasar por el login. */
async function cookieFor(pool: CatalogPool, userId: string) {
  const session = await createSession(pool, userId);
  return { [SESSION_COOKIE_NAME]: session!.rawToken };
}

async function setup() {
  const pool = createCatalogPool();
  const admin = await seedUser(pool, {
    username: 'r.salazar',
    fullName: 'Roberto Salazar',
    role: 'administrador',
  });
  const supervisor = await seedUser(pool, {
    username: 's.catalogos',
    fullName: 'Ana Torres',
    role: 'supervisor',
  });
  const app = await buildApp({ pool, cookieSecure: false });

  const adminSession = await createSession(pool, admin.id);
  const supervisorSession = await createSession(pool, supervisor.id);

  return {
    app,
    pool,
    admin,
    supervisor,
    adminCookie: { [SESSION_COOKIE_NAME]: adminSession!.rawToken },
    supervisorCookie: { [SESSION_COOKIE_NAME]: supervisorSession!.rawToken },
  };
}

type Ctx = Awaited<ReturnType<typeof setup>>;

describe('E09-S1 administración de catálogos operativos (doble de Pool)', () => {
  it('responde 403 FORBIDDEN a un rol que no es administrador en todas las rutas de catálogo', async () => {
    const ctx: Ctx = await setup();
    const unit = seedUnit(ctx.pool, { code: 'U-01' });
    const operator = seedOperator(ctx.pool, { fullName: 'Luis Ramírez' });
    const assistant = seedAssistant(ctx.pool, { fullName: 'Jorge Salas' });

    const read = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/admin/catalogos',
      cookies: ctx.supervisorCookie,
    });
    expect(read.statusCode).toBe(403);
    expect(read.json().code).toBe('FORBIDDEN');

    const station = seedFuelStation(ctx.pool, { name: 'Pemex Centro' });
    const warehouse = seedWarehouse(ctx.pool, 'Bodega Centro');

    const lists = [
      { list: 'unidades', create: { code: 'U-02' }, id: unit.id },
      { list: 'operadores', create: { fullName: 'Prohibido' }, id: operator.id },
      { list: 'ayudantes', create: { fullName: 'Prohibido' }, id: assistant.id },
      {
        list: 'gasolineras',
        create: { name: 'Prohibida', lat: 21.1, lng: -101.6 },
        id: station.id,
      },
      {
        list: 'almacenes',
        create: { name: 'Prohibido', lat: 21.1, lng: -101.6 },
        id: warehouse.id,
      },
    ] as const;

    for (const entry of lists) {
      const create = await ctx.app.inject({
        method: 'POST',
        url: `/api/v1/admin/catalogos/${entry.list}`,
        cookies: ctx.supervisorCookie,
        payload: entry.create,
      });
      expect(create.statusCode).toBe(403);
      expect(create.json().code).toBe('FORBIDDEN');

      const patch = await ctx.app.inject({
        method: 'PATCH',
        url: `/api/v1/admin/catalogos/${entry.list}/${entry.id}`,
        cookies: ctx.supervisorCookie,
        payload: { isActive: false },
      });
      expect(patch.statusCode).toBe(403);
      expect(patch.json().code).toBe('FORBIDDEN');
    }

    // Ninguna escritura ocurrió.
    expect(ctx.pool.units.size).toBe(1);
    expect(ctx.pool.operators.size).toBe(1);
    expect(ctx.pool.assistants.size).toBe(1);
    expect(ctx.pool.fuelStations.size).toBe(1);
    expect(ctx.pool.warehouses.size).toBe(1);
    expect(ctx.pool.units.get(unit.id)!.is_active).toBe(true);
    expect(ctx.pool.operators.get(operator.id)!.is_active).toBe(true);
    expect(ctx.pool.assistants.get(assistant.id)!.is_active).toBe(true);
    expect(ctx.pool.fuelStations.get(station.id)!.is_active).toBe(true);
    expect(ctx.pool.warehouses.get(warehouse.id)!.is_active).toBe(true);

    // Los parámetros tampoco se escriben desde un rol ajeno (`E09-REQ-02`).
    seedCompany(ctx.pool);
    const putSettings = await ctx.app.inject({
      method: 'PUT',
      url: '/api/v1/admin/catalogos/parametros',
      cookies: ctx.supervisorCookie,
      payload: { stopServiceMinutes: 20, dispatchReservationMinutes: 30 },
    });
    expect(putSettings.statusCode).toBe(403);
    expect(putSettings.json().code).toBe('FORBIDDEN');

    const listedSettings = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/admin/catalogos',
      cookies: ctx.adminCookie,
    });
    expect(listedSettings.json().settings).toMatchObject({
      stopServiceMinutes: 15,
      dispatchReservationMinutes: 20,
      updatedAt: null,
      updatedByName: null,
    });

    await ctx.app.close();
  });

  it('lista unidades por código y el resto por nombre, con activas, inactivas y autor resuelto', async () => {
    const ctx: Ctx = await setup();
    seedUnit(ctx.pool, { code: 'U-2', plate: 'JHM-1', createdBy: ctx.admin.id });
    seedUnit(ctx.pool, { code: 'U-10' });
    seedUnit(ctx.pool, { code: 'U-3', isActive: false, createdBy: ctx.admin.id });
    seedOperator(ctx.pool, { fullName: 'Zoe Ramírez', phone: '477 111 2222' });
    seedOperator(ctx.pool, { fullName: 'Ana Torres', isActive: false });
    seedAssistant(ctx.pool, { fullName: 'Miriam Cruz' });
    seedWarehouse(ctx.pool, 'Bodega Norte', 45);

    const res = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/admin/catalogos',
      cookies: ctx.adminCookie,
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();

    expect(body.units.map((unit: { code: string }) => unit.code)).toEqual(['U-10', 'U-2', 'U-3']);
    expect(body.units[1].isActive).toBe(true);
    expect(body.units[2].isActive).toBe(false);
    expect(body.units[0].updatedByName).toBeNull();
    expect(body.units[1].updatedByName).toBe('Roberto Salazar');
    expect(body.units[0].updatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);

    expect(body.operators.map((operator: { fullName: string }) => operator.fullName)).toEqual([
      'Ana Torres',
      'Zoe Ramírez',
    ]);
    expect(body.operators[0].isActive).toBe(false);
    expect(body.assistants.map((assistant: { fullName: string }) => assistant.fullName)).toEqual([
      'Miriam Cruz',
    ]);
    expect(body.warehouses[0]).toMatchObject({ name: 'Bodega Norte', loadingMinutes: 45 });

    // Sin fila de empresa, los parámetros caen al respaldo y no hay autor.
    expect(body.settings).toEqual({
      stopServiceMinutes: 15,
      dispatchReservationMinutes: 20,
      updatedAt: null,
      updatedByName: null,
    });

    await ctx.app.close();
  });

  it('da de alta y edita unidades, operadores y ayudantes con autor y hora', async () => {
    const ctx: Ctx = await setup();

    const created = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/admin/catalogos/unidades',
      cookies: ctx.adminCookie,
      payload: { code: ' U-05 ', plate: 'JHM-3350-D' },
    });
    expect(created.statusCode).toBe(201);
    const createdUnit = created.json();
    expect(createdUnit).toMatchObject({
      code: 'U-05',
      plate: 'JHM-3350-D',
      isActive: true,
      updatedByName: 'Roberto Salazar',
    });
    expect(createdUnit.updatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);

    // La lista resuelve el autor de la fila recién insertada (E09-REQ-26).
    const listedAfterCreate = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/admin/catalogos',
      cookies: ctx.adminCookie,
    });
    expect(listedAfterCreate.statusCode).toBe(200);
    expect(
      listedAfterCreate
        .json()
        .units.find((unit: { id: string }) => unit.id === createdUnit.id),
    ).toMatchObject({ code: 'U-05', updatedByName: 'Roberto Salazar' });

    const updated = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/catalogos/unidades/${createdUnit.id}`,
      cookies: ctx.adminCookie,
      payload: { code: 'U-06', plate: null },
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json()).toMatchObject({
      id: createdUnit.id,
      code: 'U-06',
      plate: null,
      isActive: true,
      updatedByName: 'Roberto Salazar',
    });

    const duplicate = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/admin/catalogos/unidades',
      cookies: ctx.adminCookie,
      payload: { code: 'U-06' },
    });
    expect(duplicate.statusCode).toBe(409);
    expect(duplicate.json().code).toBe('UNIT_CODE_TAKEN');
    expect(duplicate.json().fields.code[0]).toContain('El código U-06 ya existe en otra unidad.');

    seedUnit(ctx.pool, { code: 'U-07' });
    const duplicateOnEdit = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/catalogos/unidades/${createdUnit.id}`,
      cookies: ctx.adminCookie,
      payload: { code: 'U-07' },
    });
    expect(duplicateOnEdit.statusCode).toBe(409);
    expect(duplicateOnEdit.json().code).toBe('UNIT_CODE_TAKEN');
    expect(ctx.pool.units.get(createdUnit.id)!.code).toBe('U-06');

    const operator = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/admin/catalogos/operadores',
      cookies: ctx.adminCookie,
      payload: { fullName: 'Luis Ramírez', phone: '477 555 1122' },
    });
    expect(operator.statusCode).toBe(201);
    expect(operator.json()).toMatchObject({ fullName: 'Luis Ramírez', phone: '477 555 1122' });

    const operatorWithoutPhone = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/admin/catalogos/operadores',
      cookies: ctx.adminCookie,
      payload: { fullName: 'Sin Teléfono' },
    });
    expect(operatorWithoutPhone.statusCode).toBe(201);
    expect(operatorWithoutPhone.json().phone).toBeNull();

    const renamedOperator = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/catalogos/operadores/${operator.json().id}`,
      cookies: ctx.adminCookie,
      payload: { fullName: 'Luis Ramírez Cornejo' },
    });
    expect(renamedOperator.statusCode).toBe(200);
    expect(renamedOperator.json().fullName).toBe('Luis Ramírez Cornejo');
    expect(renamedOperator.json().phone).toBe('477 555 1122');

    // El toggle sólo cambia `isActive`: nombre y teléfono sobreviven al merge.
    const deactivatedOperator = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/catalogos/operadores/${operator.json().id}`,
      cookies: ctx.adminCookie,
      payload: { isActive: false },
    });
    expect(deactivatedOperator.statusCode).toBe(200);
    expect(deactivatedOperator.json()).toMatchObject({
      id: operator.json().id,
      fullName: 'Luis Ramírez Cornejo',
      phone: '477 555 1122',
      isActive: false,
    });

    const reactivatedOperator = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/catalogos/operadores/${operator.json().id}`,
      cookies: ctx.adminCookie,
      payload: { isActive: true },
    });
    expect(reactivatedOperator.statusCode).toBe(200);
    expect(reactivatedOperator.json()).toMatchObject({
      fullName: 'Luis Ramírez Cornejo',
      phone: '477 555 1122',
      isActive: true,
    });

    const assistant = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/admin/catalogos/ayudantes',
      cookies: ctx.adminCookie,
      payload: { fullName: 'Jorge Salas' },
    });
    expect(assistant.statusCode).toBe(201);
    expect(assistant.json()).toMatchObject({ fullName: 'Jorge Salas', isActive: true });

    const renamedAssistant = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/catalogos/ayudantes/${assistant.json().id}`,
      cookies: ctx.adminCookie,
      payload: { fullName: 'Jorge Salas Ruiz' },
    });
    expect(renamedAssistant.statusCode).toBe(200);
    expect(renamedAssistant.json().fullName).toBe('Jorge Salas Ruiz');

    await ctx.app.close();
  });

  it('rechaza el alta sin el campo obligatorio, el PATCH vacío y el id inexistente', async () => {
    const ctx: Ctx = await setup();

    const unitWithoutCode = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/admin/catalogos/unidades',
      cookies: ctx.adminCookie,
      payload: { plate: 'JHM-0001' },
    });
    expect(unitWithoutCode.statusCode).toBe(400);
    expect(unitWithoutCode.json().code).toBe('VALIDATION_ERROR');
    expect(unitWithoutCode.json().fields.code).toBeDefined();

    const operatorWithoutName = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/admin/catalogos/operadores',
      cookies: ctx.adminCookie,
      payload: { phone: '477 000 0000' },
    });
    expect(operatorWithoutName.statusCode).toBe(400);
    expect(operatorWithoutName.json().fields.fullName).toBeDefined();

    const assistantWithoutName = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/admin/catalogos/ayudantes',
      cookies: ctx.adminCookie,
      payload: {},
    });
    expect(assistantWithoutName.statusCode).toBe(400);
    expect(assistantWithoutName.json().fields.fullName).toBeDefined();

    const unknown = crypto.randomUUID();
    for (const list of ['unidades', 'operadores', 'ayudantes'] as const) {
      const emptyPatch = await ctx.app.inject({
        method: 'PATCH',
        url: `/api/v1/admin/catalogos/${list}/${unknown}`,
        cookies: ctx.adminCookie,
        payload: {},
      });
      expect(emptyPatch.statusCode).toBe(400);
      expect(emptyPatch.json().code).toBe('EMPTY_PATCH_PAYLOAD');

      const notFoundPatch = await ctx.app.inject({
        method: 'PATCH',
        url: `/api/v1/admin/catalogos/${list}/${unknown}`,
        cookies: ctx.adminCookie,
        payload: list === 'ayudantes' ? { fullName: 'Nadie' } : { isActive: false },
      });
      expect(notFoundPatch.statusCode).toBe(404);
      expect(notFoundPatch.json().code).toBe('CATALOG_ENTRY_NOT_FOUND');
    }

    // Un campo mal escrito no se confunde con un cuerpo vacío.
    const typo = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/catalogos/unidades/${unknown}`,
      cookies: ctx.adminCookie,
      payload: { codee: 'U-07' },
    });
    expect(typo.statusCode).toBe(400);
    expect(typo.json().code).toBe('VALIDATION_ERROR');

    await ctx.app.close();
  });

  it('desactiva y reactiva sin borrar, y el despacho solo ofrece activas al instante', async () => {
    const ctx: Ctx = await setup();
    const unit = seedUnit(ctx.pool, { code: 'U-01' });
    const assistant = seedAssistant(ctx.pool, { fullName: 'Miriam Cruz' });
    seedUnit(ctx.pool, { code: 'U-02', isActive: false });

    const deactivated = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/catalogos/unidades/${unit.id}`,
      cookies: ctx.adminCookie,
      payload: { isActive: false },
    });
    expect(deactivated.statusCode).toBe(200);
    expect(deactivated.json().isActive).toBe(false);
    // La baja es lógica: la fila sigue existiendo.
    expect(ctx.pool.units.get(unit.id)!.is_active).toBe(false);

    const dispatchAfterDeactivate = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/dispatch/catalogs',
      cookies: ctx.supervisorCookie,
    });
    expect(dispatchAfterDeactivate.statusCode).toBe(200);
    expect(dispatchAfterDeactivate.json().units).toEqual([]);

    const reactivated = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/catalogos/unidades/${unit.id}`,
      cookies: ctx.adminCookie,
      payload: { isActive: true },
    });
    expect(reactivated.statusCode).toBe(200);
    expect(reactivated.json().isActive).toBe(true);

    const createdAssistant = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/admin/catalogos/ayudantes',
      cookies: ctx.adminCookie,
      payload: { fullName: 'Nuevo Ayudante' },
    });
    expect(createdAssistant.statusCode).toBe(201);

    const dispatchActive = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/dispatch/catalogs',
      cookies: ctx.supervisorCookie,
    });
    const active = dispatchActive.json();
    expect(active.units.map((row: { code: string }) => row.code)).toEqual(['U-01']);
    expect(active.assistants.map((row: { fullName: string }) => row.fullName)).toEqual([
      'Miriam Cruz',
      'Nuevo Ayudante',
    ]);

    const deactivatedAssistant = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/catalogos/ayudantes/${assistant.id}`,
      cookies: ctx.adminCookie,
      payload: { isActive: false },
    });
    expect(deactivatedAssistant.statusCode).toBe(200);

    const dispatchAfterAssistant = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/dispatch/catalogs',
      cookies: ctx.supervisorCookie,
    });
    expect(
      dispatchAfterAssistant
        .json()
        .assistants.map((row: { fullName: string }) => row.fullName),
    ).toEqual(['Nuevo Ayudante']);

    await ctx.app.close();
  });

  it('lee los parámetros vigentes con su autor y hora cuando la fila existe', async () => {
    const ctx: Ctx = await setup();
    ctx.pool.setCompany({
      id: 1,
      dist_center_lat: '21.104210',
      dist_center_lng: '-101.621840',
      stop_service_minutes: 20,
      dispatch_reservation_minutes: 30,
      dispatch_settings_updated_by: ctx.admin.id,
      dispatch_settings_updated_at: new Date('2026-12-11T18:04:00.000Z'),
    });

    const res = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/admin/catalogos',
      cookies: ctx.adminCookie,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().settings).toEqual({
      stopServiceMinutes: 20,
      dispatchReservationMinutes: 30,
      updatedAt: '2026-12-11T18:04:00.000Z',
      updatedByName: 'Roberto Salazar',
    });

    await ctx.app.close();
  });
});

describe('E09-S2 gasolineras y almacenes del catálogo (doble de Pool)', () => {
  it('da de alta y edita una gasolinera con su pin y su autor', async () => {
    const ctx: Ctx = await setup();

    const created = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/admin/catalogos/gasolineras',
      cookies: ctx.adminCookie,
      payload: { name: ' Pemex Blvd. Aeropuerto ', lat: 21.1219, lng: -101.6824 },
    });
    expect(created.statusCode, JSON.stringify(created.json())).toBe(201);
    const station = created.json();
    expect(station).toMatchObject({
      name: 'Pemex Blvd. Aeropuerto',
      lat: 21.1219,
      lng: -101.6824,
      isActive: true,
      updatedByName: 'Roberto Salazar',
    });
    expect(station.updatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);

    const listed = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/admin/catalogos',
      cookies: ctx.adminCookie,
    });
    expect(
      listed.json().fuelStations.find((row: { id: string }) => row.id === station.id),
    ).toMatchObject({ name: 'Pemex Blvd. Aeropuerto', updatedByName: 'Roberto Salazar' });

    const updated = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/catalogos/gasolineras/${station.id}`,
      cookies: ctx.adminCookie,
      payload: { name: 'Pemex Salida a Silao', lat: 21.098812, lng: -101.6743 },
    });
    expect(updated.statusCode, JSON.stringify(updated.json())).toBe(200);
    expect(updated.json()).toMatchObject({
      id: station.id,
      name: 'Pemex Salida a Silao',
      lat: 21.098812,
      lng: -101.6743,
      updatedByName: 'Roberto Salazar',
    });
    expect(ctx.pool.fuelStations.get(station.id)!.lat).toBe('21.098812');

    await ctx.app.close();
  });

  it('rechaza el alta sin pin, el pin fuera de rango y el pin limpiado en la edición', async () => {
    const ctx: Ctx = await setup();

    const withoutPin = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/admin/catalogos/gasolineras',
      cookies: ctx.adminCookie,
      payload: { name: 'Sin Pin' },
    });
    expect(withoutPin.statusCode).toBe(400);
    expect(withoutPin.json().code).toBe('VALIDATION_ERROR');
    expect(withoutPin.json().fields.pin[0]).toContain('Falta el pin');
    expect(ctx.pool.fuelStations.size).toBe(0);

    const halfPin = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/admin/catalogos/gasolineras',
      cookies: ctx.adminCookie,
      payload: { name: 'Media Coordenada', lat: 21.12 },
    });
    expect(halfPin.statusCode).toBe(400);
    expect(halfPin.json().fields.pin).toBeDefined();
    expect(ctx.pool.fuelStations.size).toBe(0);

    for (const payload of [
      { name: 'Latitud Loca', lat: 95, lng: -101.68 },
      { name: 'Longitud Loca', lat: 21.12, lng: 200 },
    ]) {
      const outOfRange = await ctx.app.inject({
        method: 'POST',
        url: '/api/v1/admin/catalogos/gasolineras',
        cookies: ctx.adminCookie,
        payload,
      });
      expect(outOfRange.statusCode).toBe(400);
      expect(outOfRange.json().code).toBe('VALIDATION_ERROR');
      expect(outOfRange.json().fields.pin).toBeDefined();
      expect(ctx.pool.fuelStations.size).toBe(0);
    }

    const station = seedFuelStation(ctx.pool, { name: 'Pemex Centro' });
    const cleared = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/catalogos/gasolineras/${station.id}`,
      cookies: ctx.adminCookie,
      payload: { lat: null },
    });
    expect(cleared.statusCode).toBe(400);
    expect(cleared.json().code).toBe('VALIDATION_ERROR');
    expect(cleared.json().fields.pin).toBeDefined();
    // Nada se escribió: la fila conserva nombre y pin.
    expect(ctx.pool.fuelStations.get(station.id)!.lat).toBe('21.123456');
    expect(ctx.pool.fuelStations.get(station.id)!.name).toBe('Pemex Centro');

    // Un cambio de estado no pide pin (E09-REQ-14).
    const toggled = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/catalogos/gasolineras/${station.id}`,
      cookies: ctx.adminCookie,
      payload: { isActive: false },
    });
    expect(toggled.statusCode, JSON.stringify(toggled.json())).toBe(200);
    expect(toggled.json()).toMatchObject({ isActive: false, lat: 21.123456 });

    await ctx.app.close();
  });

  it('da de alta un almacén con 45 minutos, sin minutos guarda 30 y rechaza fuera de rango', async () => {
    const ctx: Ctx = await setup();

    const created = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/admin/catalogos/almacenes',
      cookies: ctx.adminCookie,
      payload: { name: 'Bodega Norte', lat: 21.1308, lng: -101.6905, loadingMinutes: 45 },
    });
    expect(created.statusCode, JSON.stringify(created.json())).toBe(201);
    const warehouse = created.json();
    expect(warehouse).toMatchObject({
      name: 'Bodega Norte',
      loadingMinutes: 45,
      lat: 21.1308,
      lng: -101.6905,
      isActive: true,
      updatedByName: 'Roberto Salazar',
    });

    const withDefault = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/admin/catalogos/almacenes',
      cookies: ctx.adminCookie,
      payload: { name: 'Bodega Sur', lat: 21.0811, lng: -101.6602 },
    });
    expect(withDefault.statusCode, JSON.stringify(withDefault.json())).toBe(201);
    expect(withDefault.json().loadingMinutes).toBe(30);

    for (const loadingMinutes of [0, 481]) {
      const outOfRange = await ctx.app.inject({
        method: 'POST',
        url: '/api/v1/admin/catalogos/almacenes',
        cookies: ctx.adminCookie,
        payload: { name: 'Bodega Loca', lat: 21.1, lng: -101.6, loadingMinutes },
      });
      expect(outOfRange.statusCode).toBe(400);
      expect(outOfRange.json().code).toBe('VALIDATION_ERROR');
      expect(outOfRange.json().fields.loadingMinutes).toBeDefined();
    }
    expect(ctx.pool.warehouses.size).toBe(2);

    // El mismo rango se exige en la edición: un 481 no debe llegar al CHECK.
    for (const loadingMinutes of [0, 481]) {
      const invalidPatch = await ctx.app.inject({
        method: 'PATCH',
        url: `/api/v1/admin/catalogos/almacenes/${warehouse.id}`,
        cookies: ctx.adminCookie,
        payload: { loadingMinutes },
      });
      expect(invalidPatch.statusCode).toBe(400);
      expect(invalidPatch.json().code).toBe('VALIDATION_ERROR');
      expect(invalidPatch.json().fields.loadingMinutes).toBeDefined();
    }
    expect(ctx.pool.warehouses.get(warehouse.id)!.loading_minutes).toBe(45);

    const noPin = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/admin/catalogos/almacenes',
      cookies: ctx.adminCookie,
      payload: { name: 'Bodega Sin Pin', loadingMinutes: 20 },
    });
    expect(noPin.statusCode).toBe(400);
    expect(noPin.json().fields.pin).toBeDefined();
    expect(ctx.pool.warehouses.size).toBe(2);

    const updated = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/catalogos/almacenes/${warehouse.id}`,
      cookies: ctx.adminCookie,
      payload: { name: 'Bodega Norte', lat: 21.1401, lng: -101.7002, loadingMinutes: 60 },
    });
    expect(updated.statusCode, JSON.stringify(updated.json())).toBe(200);
    expect(updated.json()).toMatchObject({
      id: warehouse.id,
      loadingMinutes: 60,
      lat: 21.1401,
      lng: -101.7002,
      updatedByName: 'Roberto Salazar',
    });

    const minutesOnly = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/catalogos/almacenes/${warehouse.id}`,
      cookies: ctx.adminCookie,
      payload: { loadingMinutes: 15 },
    });
    expect(minutesOnly.statusCode, JSON.stringify(minutesOnly.json())).toBe(200);
    expect(minutesOnly.json()).toMatchObject({
      loadingMinutes: 15,
      lat: 21.1401,
      lng: -101.7002,
      isActive: true,
    });

    await ctx.app.close();
  });

  it('responde 404 en el id inexistente y 400 en el PATCH vacío de las dos listas', async () => {
    const ctx: Ctx = await setup();
    const unknown = crypto.randomUUID();

    for (const list of ['gasolineras', 'almacenes'] as const) {
      const emptyPatch = await ctx.app.inject({
        method: 'PATCH',
        url: `/api/v1/admin/catalogos/${list}/${unknown}`,
        cookies: ctx.adminCookie,
        payload: {},
      });
      expect(emptyPatch.statusCode).toBe(400);
      expect(emptyPatch.json().code).toBe('EMPTY_PATCH_PAYLOAD');

      const notFound = await ctx.app.inject({
        method: 'PATCH',
        url: `/api/v1/admin/catalogos/${list}/${unknown}`,
        cookies: ctx.adminCookie,
        payload: { name: 'Nadie' },
      });
      expect(notFound.statusCode).toBe(404);
      expect(notFound.json().code).toBe('CATALOG_ENTRY_NOT_FOUND');
    }

    await ctx.app.close();
  });

  it('desactiva y reactiva gasolineras y almacenes y el despacho solo ofrece activas', async () => {
    const ctx: Ctx = await setup();
    const station = seedFuelStation(ctx.pool, { name: 'Pemex Centro' });
    const warehouse = seedWarehouse(ctx.pool, 'Bodega Norte', 45);

    for (const [list, id] of [
      ['gasolineras', station.id],
      ['almacenes', warehouse.id],
    ] as const) {
      const deactivated = await ctx.app.inject({
        method: 'PATCH',
        url: `/api/v1/admin/catalogos/${list}/${id}`,
        cookies: ctx.adminCookie,
        payload: { isActive: false },
      });
      expect(deactivated.statusCode, JSON.stringify(deactivated.json())).toBe(200);
      expect(deactivated.json().isActive).toBe(false);
    }

    const dispatchOff = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/dispatch/catalogs',
      cookies: ctx.supervisorCookie,
    });
    expect(dispatchOff.statusCode).toBe(200);
    expect(dispatchOff.json().fuelStations).toEqual([]);
    expect(dispatchOff.json().warehouses).toEqual([]);

    // La lista de administración conserva las dos filas con su estado.
    const adminList = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/admin/catalogos',
      cookies: ctx.adminCookie,
    });
    expect(adminList.json().fuelStations).toHaveLength(1);
    expect(adminList.json().warehouses).toHaveLength(1);
    expect(adminList.json().warehouses[0]).toMatchObject({ isActive: false, loadingMinutes: 45 });

    for (const [list, id] of [
      ['gasolineras', station.id],
      ['almacenes', warehouse.id],
    ] as const) {
      const reactivated = await ctx.app.inject({
        method: 'PATCH',
        url: `/api/v1/admin/catalogos/${list}/${id}`,
        cookies: ctx.adminCookie,
        payload: { isActive: true },
      });
      expect(reactivated.statusCode, JSON.stringify(reactivated.json())).toBe(200);
      expect(reactivated.json().isActive).toBe(true);
    }

    const dispatchBack = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/dispatch/catalogs',
      cookies: ctx.supervisorCookie,
    });
    expect(dispatchBack.json().fuelStations.map((row: { name: string }) => row.name)).toEqual([
      'Pemex Centro',
    ]);
    expect(
      dispatchBack.json().warehouses.map((row: { loadingMinutes: number }) => row.loadingMinutes),
    ).toEqual([45]);

    await ctx.app.close();
  });

  it('mueve el autor y la hora al editar una gasolinera y un almacén y conserva el creador', async () => {
    const ctx: Ctx = await setup();
    const editor = await seedUser(ctx.pool, {
      username: 'a.gutierrez',
      fullName: 'Ana Gutiérrez',
      role: 'administrador',
    });
    const editorSession = await createSession(ctx.pool, editor.id);
    const editorCookie = { [SESSION_COOKIE_NAME]: editorSession!.rawToken };

    // Filas creadas por el administrador de la sesión inicial.
    const station = seedFuelStation(ctx.pool, { name: 'Pemex Centro' });
    const warehouse = seedWarehouse(ctx.pool, 'Bodega Norte', 45);
    for (const row of [station, warehouse]) {
      row.created_by = ctx.admin.id;
      row.updated_by = ctx.admin.id;
    }
    const stationCreatedAt = station.created_at;
    const warehouseCreatedAt = warehouse.created_at;

    const stationEdit = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/catalogos/gasolineras/${station.id}`,
      cookies: editorCookie,
      payload: { name: 'Pemex Editada' },
    });
    expect(stationEdit.statusCode, JSON.stringify(stationEdit.json())).toBe(200);
    expect(stationEdit.json()).toMatchObject({
      id: station.id,
      name: 'Pemex Editada',
      updatedByName: 'Ana Gutiérrez',
    });

    const warehouseEdit = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/catalogos/almacenes/${warehouse.id}`,
      cookies: editorCookie,
      payload: { loadingMinutes: 60 },
    });
    expect(warehouseEdit.statusCode, JSON.stringify(warehouseEdit.json())).toBe(200);
    expect(warehouseEdit.json()).toMatchObject({
      id: warehouse.id,
      loadingMinutes: 60,
      updatedByName: 'Ana Gutiérrez',
    });

    const stationRow = ctx.pool.fuelStations.get(station.id)!;
    expect(stationRow.created_by).toBe(ctx.admin.id);
    expect(stationRow.updated_by).toBe(editor.id);
    expect(stationRow.updated_at.getTime()).toBeGreaterThan(stationCreatedAt.getTime());

    const warehouseRow = ctx.pool.warehouses.get(warehouse.id)!;
    expect(warehouseRow.created_by).toBe(ctx.admin.id);
    expect(warehouseRow.updated_by).toBe(editor.id);
    expect(warehouseRow.updated_at.getTime()).toBeGreaterThan(warehouseCreatedAt.getTime());

    await ctx.app.close();
  });

  it('rechaza limpiar el pin de un almacén sin escribir', async () => {
    const ctx: Ctx = await setup();
    const warehouse = seedWarehouse(ctx.pool, 'Bodega Norte', 45);

    const cleared = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/catalogos/almacenes/${warehouse.id}`,
      cookies: ctx.adminCookie,
      payload: { lat: null },
    });
    expect(cleared.statusCode).toBe(400);
    expect(cleared.json().code).toBe('VALIDATION_ERROR');
    expect(cleared.json().fields.pin).toBeDefined();

    // Nada se escribió: la fila conserva su pin y sus minutos.
    const stored = ctx.pool.warehouses.get(warehouse.id)!;
    expect(stored.lat).toBe('21.130800');
    expect(stored.lng).toBe('-101.690500');
    expect(stored.loading_minutes).toBe(45);
    expect(stored.updated_by).toBeNull();

    await ctx.app.close();
  });

  it('rechaza el pin fuera de rango y las dos coordenadas vacías en la edición de las dos listas', async () => {
    const ctx: Ctx = await setup();
    const station = seedFuelStation(ctx.pool, { name: 'Pemex Centro' });
    const warehouse = seedWarehouse(ctx.pool, 'Bodega Norte', 45);

    for (const [list, id] of [
      ['gasolineras', station.id],
      ['almacenes', warehouse.id],
    ] as const) {
      for (const payload of [{ lat: 95 }, { lat: null, lng: null }]) {
        const rejected = await ctx.app.inject({
          method: 'PATCH',
          url: `/api/v1/admin/catalogos/${list}/${id}`,
          cookies: ctx.adminCookie,
          payload,
        });
        expect(rejected.statusCode).toBe(400);
        expect(rejected.json().code).toBe('VALIDATION_ERROR');
        expect(rejected.json().fields.pin).toBeDefined();
      }
    }

    const storedStation = ctx.pool.fuelStations.get(station.id)!;
    expect(storedStation.lat).toBe('21.123456');
    expect(storedStation.lng).toBe('-101.680112');
    expect(storedStation.name).toBe('Pemex Centro');
    expect(storedStation.updated_by).toBeNull();

    const storedWarehouse = ctx.pool.warehouses.get(warehouse.id)!;
    expect(storedWarehouse.lat).toBe('21.130800');
    expect(storedWarehouse.lng).toBe('-101.690500');
    expect(storedWarehouse.loading_minutes).toBe(45);
    expect(storedWarehouse.updated_by).toBeNull();

    await ctx.app.close();
  });

  it('rechaza campos desconocidos en el alta y minutos no numéricos con su propio mensaje', async () => {
    const ctx: Ctx = await setup();

    const stationWithExtra = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/admin/catalogos/gasolineras',
      cookies: ctx.adminCookie,
      payload: { name: 'Pemex Centro', lat: 21.12, lng: -101.68, plate: 'JHM-1' },
    });
    expect(stationWithExtra.statusCode).toBe(400);
    expect(stationWithExtra.json().code).toBe('VALIDATION_ERROR');
    expect(Object.keys(stationWithExtra.json().fields).length).toBeGreaterThan(0);

    const warehouseWithExtra = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/admin/catalogos/almacenes',
      cookies: ctx.adminCookie,
      payload: { name: 'Bodega Norte', lat: 21.13, lng: -101.69, code: 'ALM-1' },
    });
    expect(warehouseWithExtra.statusCode).toBe(400);
    expect(warehouseWithExtra.json().code).toBe('VALIDATION_ERROR');
    expect(Object.keys(warehouseWithExtra.json().fields).length).toBeGreaterThan(0);
    expect(ctx.pool.fuelStations.size).toBe(0);
    expect(ctx.pool.warehouses.size).toBe(0);

    const warehouse = seedWarehouse(ctx.pool, 'Bodega Norte', 45);
    for (const loadingMinutes of [null, 4.5]) {
      const invalid = await ctx.app.inject({
        method: 'PATCH',
        url: `/api/v1/admin/catalogos/almacenes/${warehouse.id}`,
        cookies: ctx.adminCookie,
        payload: { loadingMinutes },
      });
      expect(invalid.statusCode).toBe(400);
      expect(invalid.json().code).toBe('VALIDATION_ERROR');
      const message = invalid.json().fields.loadingMinutes[0] as string;
      expect(message).toBeTruthy();
      // El rango exacto se reserva para 0 y 481: aquí el error es de tipo.
      expect(message).not.toBe('Los minutos de carga deben estar entre 1 y 480.');
    }
    expect(ctx.pool.warehouses.get(warehouse.id)!.loading_minutes).toBe(45);

    await ctx.app.close();
  });
});

describe('E09-S3 parámetros del despacho (doble de Pool)', () => {
  const PARAMS_URL = '/api/v1/admin/catalogos/parametros';

  it('guarda los dos valores con autor y hora y el despacho lee el valor vigente', async () => {
    const ctx: Ctx = await setup();
    seedCompany(ctx.pool);

    const saved = await ctx.app.inject({
      method: 'PUT',
      url: PARAMS_URL,
      cookies: ctx.adminCookie,
      payload: { stopServiceMinutes: 20, dispatchReservationMinutes: 30 },
    });
    expect(saved.statusCode, JSON.stringify(saved.json())).toBe(200);
    expect(saved.json()).toMatchObject({
      stopServiceMinutes: 20,
      dispatchReservationMinutes: 30,
      updatedByName: 'Roberto Salazar',
    });
    expect(saved.json().updatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);

    const read = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/admin/catalogos',
      cookies: ctx.adminCookie,
    });
    expect(read.json().settings).toEqual({
      stopServiceMinutes: 20,
      dispatchReservationMinutes: 30,
      updatedAt: saved.json().updatedAt,
      updatedByName: 'Roberto Salazar',
    });

    // El despacho lee los dos valores vigentes en la misma llamada de catálogos.
    const dispatch = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/dispatch/catalogs',
      cookies: ctx.supervisorCookie,
    });
    expect(dispatch.statusCode).toBe(200);
    expect(dispatch.json().settings).toEqual({
      stopServiceMinutes: 20,
      dispatchReservationMinutes: 30,
    });

    await ctx.app.close();
  });

  it('rechaza 0, 241 y 15.5 con el campo culpable y sin escribir (E09-REQ-19, 20)', async () => {
    const ctx: Ctx = await setup();
    seedCompany(ctx.pool);

    for (const payload of [
      { stopServiceMinutes: 0, dispatchReservationMinutes: 20 },
      { stopServiceMinutes: 241, dispatchReservationMinutes: 20 },
      { stopServiceMinutes: 15.5, dispatchReservationMinutes: 20 },
    ]) {
      const res = await ctx.app.inject({
        method: 'PUT',
        url: PARAMS_URL,
        cookies: ctx.adminCookie,
        payload,
      });
      expect(res.statusCode, JSON.stringify(res.json())).toBe(400);
      expect(res.json().code).toBe('VALIDATION_ERROR');
      expect(res.json().fields.stopServiceMinutes?.[0]).toBeTruthy();
    }

    for (const value of [0, 241]) {
      const res = await ctx.app.inject({
        method: 'PUT',
        url: PARAMS_URL,
        cookies: ctx.adminCookie,
        payload: { stopServiceMinutes: 20, dispatchReservationMinutes: value },
      });
      expect(res.statusCode).toBe(400);
      expect(res.json().code).toBe('VALIDATION_ERROR');
      expect(res.json().fields.dispatchReservationMinutes?.[0]).toBeTruthy();
    }

    // Nada se escribió: el valor vigente y el pie siguen como estaban.
    const company = ctx.pool.getCompany()!;
    expect(company.stop_service_minutes).toBe(15);
    expect(company.dispatch_reservation_minutes).toBe(20);
    expect(company.dispatch_settings_updated_by).toBeNull();
    expect(company.dispatch_settings_updated_at).toBeNull();

    await ctx.app.close();
  });

  it('con autor previo guarda los mismos valores sin mover autor ni hora (E09-REQ-21)', async () => {
    const ctx: Ctx = await setup();
    const at = new Date('2026-12-11T18:04:00.000Z');
    seedCompany(ctx.pool, {
      stop_service_minutes: 20,
      dispatch_reservation_minutes: 30,
      dispatch_settings_updated_by: ctx.admin.id,
      dispatch_settings_updated_at: at,
    });

    const res = await ctx.app.inject({
      method: 'PUT',
      url: PARAMS_URL,
      cookies: ctx.adminCookie,
      payload: { stopServiceMinutes: 20, dispatchReservationMinutes: 30 },
    });
    expect(res.statusCode, JSON.stringify(res.json())).toBe(200);
    expect(res.json()).toEqual({
      stopServiceMinutes: 20,
      dispatchReservationMinutes: 30,
      updatedAt: at.toISOString(),
      updatedByName: 'Roberto Salazar',
    });

    const company = ctx.pool.getCompany()!;
    expect(company.dispatch_settings_updated_by).toBe(ctx.admin.id);
    expect(company.dispatch_settings_updated_at).toEqual(at);

    await ctx.app.close();
  });

  it('sin autor previo la primera confirmación estampa autor y hora (E09-REQ-21)', async () => {
    const ctx: Ctx = await setup();
    seedCompany(ctx.pool);

    const res = await ctx.app.inject({
      method: 'PUT',
      url: PARAMS_URL,
      cookies: ctx.adminCookie,
      payload: { stopServiceMinutes: 15, dispatchReservationMinutes: 20 },
    });
    expect(res.statusCode, JSON.stringify(res.json())).toBe(200);
    expect(res.json()).toMatchObject({
      stopServiceMinutes: 15,
      dispatchReservationMinutes: 20,
      updatedByName: 'Roberto Salazar',
    });
    expect(res.json().updatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);

    const company = ctx.pool.getCompany()!;
    expect(company.dispatch_settings_updated_by).toBe(ctx.admin.id);
    expect(company.dispatch_settings_updated_at).toBeInstanceOf(Date);

    await ctx.app.close();
  });

  it('crea la fila de empresa con los valores, el autor y la hora si faltaba', async () => {
    const ctx: Ctx = await setup();
    ctx.pool.setCompany(null);

    const res = await ctx.app.inject({
      method: 'PUT',
      url: PARAMS_URL,
      cookies: ctx.adminCookie,
      payload: { stopServiceMinutes: 20, dispatchReservationMinutes: 30 },
    });
    expect(res.statusCode, JSON.stringify(res.json())).toBe(200);
    expect(res.json()).toMatchObject({
      stopServiceMinutes: 20,
      dispatchReservationMinutes: 30,
      updatedByName: 'Roberto Salazar',
    });

    const company = ctx.pool.getCompany();
    expect(company).not.toBeNull();
    expect(company).toMatchObject({
      id: 1,
      stop_service_minutes: 20,
      dispatch_reservation_minutes: 30,
      dispatch_settings_updated_by: ctx.admin.id,
    });
    expect(company!.dispatch_settings_updated_at).toBeInstanceOf(Date);

    const read = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/admin/catalogos',
      cookies: ctx.adminCookie,
    });
    expect(read.json().settings).toEqual({
      stopServiceMinutes: 20,
      dispatchReservationMinutes: 30,
      updatedAt: res.json().updatedAt,
      updatedByName: 'Roberto Salazar',
    });

    await ctx.app.close();
  });

  it('guarda sólo el plazo cuando únicamente el plazo cambia (E09-REQ-20, 21)', async () => {
    const ctx: Ctx = await setup();
    const at = new Date('2026-12-11T18:04:00.000Z');
    seedCompany(ctx.pool, {
      stop_service_minutes: 15,
      dispatch_reservation_minutes: 20,
      dispatch_settings_updated_by: ctx.admin.id,
      dispatch_settings_updated_at: at,
    });

    const res = await ctx.app.inject({
      method: 'PUT',
      url: PARAMS_URL,
      cookies: ctx.adminCookie,
      payload: { stopServiceMinutes: 15, dispatchReservationMinutes: 30 },
    });
    expect(res.statusCode, JSON.stringify(res.json())).toBe(200);
    expect(res.json()).toMatchObject({
      stopServiceMinutes: 15,
      dispatchReservationMinutes: 30,
      updatedByName: 'Roberto Salazar',
    });

    const company = ctx.pool.getCompany()!;
    expect(company.stop_service_minutes).toBe(15);
    expect(company.dispatch_reservation_minutes).toBe(30);
    expect(company.dispatch_settings_updated_by).toBe(ctx.admin.id);
    expect(company.dispatch_settings_updated_at!.getTime()).toBeGreaterThan(at.getTime());

    await ctx.app.close();
  });

  it('un segundo administrador guarda los valores vigentes sin mover autor ni hora', async () => {
    const ctx: Ctx = await setup();
    const second = await seedUser(ctx.pool, {
      username: 'a.identicos',
      fullName: 'Ana Administradora',
      role: 'administrador',
    });
    const secondCookie = await cookieFor(ctx.pool, second.id);
    const at = new Date('2026-12-11T18:04:00.000Z');
    seedCompany(ctx.pool, {
      stop_service_minutes: 20,
      dispatch_reservation_minutes: 30,
      dispatch_settings_updated_by: ctx.admin.id,
      dispatch_settings_updated_at: at,
    });

    const res = await ctx.app.inject({
      method: 'PUT',
      url: PARAMS_URL,
      cookies: secondCookie,
      payload: { stopServiceMinutes: 20, dispatchReservationMinutes: 30 },
    });
    expect(res.statusCode, JSON.stringify(res.json())).toBe(200);
    // El pie devuelve a quien confirmó los valores vigentes, no a quien
    // reenvió los mismos números.
    expect(res.json()).toEqual({
      stopServiceMinutes: 20,
      dispatchReservationMinutes: 30,
      updatedAt: at.toISOString(),
      updatedByName: 'Roberto Salazar',
    });

    const company = ctx.pool.getCompany()!;
    expect(company.dispatch_settings_updated_by).toBe(ctx.admin.id);
    expect(company.dispatch_settings_updated_at).toEqual(at);

    await ctx.app.close();
  });

  it('el PUT de empresa no toca los parámetros y el de parámetros rechaza claves desconocidas', async () => {
    const ctx: Ctx = await setup();
    const at = new Date('2026-12-11T18:04:00.000Z');
    seedCompany(ctx.pool, {
      stop_service_minutes: 20,
      dispatch_reservation_minutes: 30,
      dispatch_settings_updated_by: ctx.admin.id,
      dispatch_settings_updated_at: at,
    });

    const companyRes = await ctx.app.inject({
      method: 'PUT',
      url: '/api/v1/admin/company',
      cookies: ctx.adminCookie,
      payload: {
        legalName: 'Materiales del Bajío SA',
        tradeName: 'Matriz Norte',
        addressText: 'Blvd Aeropuerto Km 3.2',
        distCenterLat: 21.10421,
        distCenterLng: -101.62184,
      },
    });
    expect(companyRes.statusCode, JSON.stringify(companyRes.json())).toBe(200);

    const afterCompany = { ...ctx.pool.getCompany()! };
    expect(afterCompany).toMatchObject({
      stop_service_minutes: 20,
      dispatch_reservation_minutes: 30,
      dispatch_settings_updated_by: ctx.admin.id,
      dispatch_settings_updated_at: at,
    });

    // La siembra del corralón (`REQ-02`): sin geocerca previa, guardar el
    // centro crea el patio con el radio de 200 m y el autor del alta.
    const seeded = [...ctx.pool.geofences.values()];
    expect(seeded).toHaveLength(1);
    expect(seeded[0]).toMatchObject({
      kind: 'corralon',
      name: 'Corralón',
      lat: '21.10421',
      lng: '-101.62184',
      radius_m: 200,
      is_active: true,
      created_by: ctx.admin.id,
    });

    // Un segundo guardado del mismo centro no pisa el pin ni duplica el patio.
    const again = await ctx.app.inject({
      method: 'PUT',
      url: '/api/v1/admin/company',
      cookies: ctx.adminCookie,
      payload: {
        legalName: 'Materiales del Bajío SA',
        tradeName: 'Matriz Norte',
        addressText: 'Blvd Aeropuerto Km 3.2',
        distCenterLat: 21.10421,
        distCenterLng: -101.62184,
      },
    });
    expect(again.statusCode, JSON.stringify(again.json())).toBe(200);
    expect([...ctx.pool.geofences.values()]).toEqual(seeded);

    const read = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/admin/catalogos',
      cookies: ctx.adminCookie,
    });
    expect(read.json().settings).toEqual({
      stopServiceMinutes: 20,
      dispatchReservationMinutes: 30,
      updatedAt: at.toISOString(),
      updatedByName: 'Roberto Salazar',
    });

    // El cuerpo es estricto: una llave ajena se rechaza y no escribe nada.
    const unknownKey = await ctx.app.inject({
      method: 'PUT',
      url: PARAMS_URL,
      cookies: ctx.adminCookie,
      payload: { stopServiceMinutes: 20, dispatchReservationMinutes: 30, companyId: 1 },
    });
    expect(unknownKey.statusCode).toBe(400);
    expect(unknownKey.json().code).toBe('VALIDATION_ERROR');
    expect(Object.keys(unknownKey.json().fields).length).toBeGreaterThan(0);
    expect(ctx.pool.getCompany()).toEqual(afterCompany);

    await ctx.app.close();
  });

  it('un segundo administrador mueve el autor y la hora al cambiar un valor (E09-REQ-21)', async () => {
    const ctx: Ctx = await setup();
    const second = await seedUser(ctx.pool, {
      username: 'a.parametros',
      fullName: 'Ana Administradora',
      role: 'administrador',
    });
    const secondCookie = await cookieFor(ctx.pool, second.id);
    const at = new Date('2026-12-11T18:04:00.000Z');
    seedCompany(ctx.pool, {
      stop_service_minutes: 20,
      dispatch_reservation_minutes: 30,
      dispatch_settings_updated_by: ctx.admin.id,
      dispatch_settings_updated_at: at,
    });

    const changed = await ctx.app.inject({
      method: 'PUT',
      url: PARAMS_URL,
      cookies: secondCookie,
      payload: { stopServiceMinutes: 25, dispatchReservationMinutes: 30 },
    });
    expect(changed.statusCode, JSON.stringify(changed.json())).toBe(200);
    expect(changed.json()).toMatchObject({
      stopServiceMinutes: 25,
      dispatchReservationMinutes: 30,
      updatedByName: 'Ana Administradora',
    });

    const company = ctx.pool.getCompany()!;
    expect(company.dispatch_settings_updated_by).toBe(second.id);
    expect(company.dispatch_settings_updated_at!.getTime()).toBeGreaterThan(at.getTime());

    await ctx.app.close();
  });

  it('no agrega columnas ajenas a company_settings (INV-15)', async () => {
    const migrationsDir = path.join(REPO_ROOT, 'infra', 'migrations');
    const base = await fs.readFile(
      path.join(migrationsDir, '202612070001_auth_company_settings.sql'),
      'utf8',
    );
    const catalogs = await fs.readFile(
      path.join(migrationsDir, '202612090001_dispatch_catalogs.sql'),
      'utf8',
    );

    // El conjunto exacto se lee del DDL de las dos migraciones, no de una lista
    // a mano, y se compara con las dieciséis columnas de la fila de empresa.
    const createStart = base.indexOf('CREATE TABLE company_settings (');
    const createTable = base.slice(createStart, base.indexOf(');', createStart));
    const created = [
      ...createTable.matchAll(
        /^ {2}([a-z_]+) (?:SMALLINT|TEXT|UUID|NUMERIC|TIMESTAMPTZ|BOOLEAN|INTEGER)/gm,
      ),
    ].map((match) => match[1]!);
    const alter = catalogs.slice(
      catalogs.indexOf('ALTER TABLE company_settings'),
      catalogs.indexOf('-- migrate:down'),
    );
    const added = [...alter.matchAll(/ADD COLUMN ([a-z_]+)/g)].map((match) => match[1]!);

    expect([...created, ...added].sort()).toEqual([
      'address_text',
      'dispatch_reservation_minutes',
      'dispatch_settings_updated_at',
      'dispatch_settings_updated_by',
      'dist_center_lat',
      'dist_center_lng',
      'dist_center_updated_at',
      'dist_center_updated_by',
      'id',
      'legal_name',
      'phone',
      'rfc',
      'stop_service_minutes',
      'trade_name',
      'updated_at',
      'updated_by',
    ]);
  });
});
