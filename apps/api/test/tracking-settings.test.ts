import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { Pool } from 'pg';
import type { Role } from '@geokontrol/core';
import { buildApp } from '../src/app.js';
import { createSession, SESSION_COOKIE_NAME } from '../src/auth/session.js';

const CORRALON_URL = '/api/v1/admin/seguimiento/corralon';
const PARAMS_URL = '/api/v1/admin/seguimiento/parametros';
const READ_URL = '/api/v1/admin/seguimiento';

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

/**
 * La fila única de empresa (`INV-15`) con los seis parámetros de `AD-39` y su
 * par de auditoría. `telemetry_settings_updated_by/at` nacen nulos, como la
 * migración los deja: es el caso «sin cambios desde la instalación».
 */
interface CompanyRecord {
  id: 1;
  telemetry_corridor_width_m: number;
  telemetry_stop_radius_m: number;
  corralon_expected_arrival: string;
  corralon_tolerance_minutes: number;
  verdict_min_coverage: number;
  verdict_reconciliation_hours: number;
  device_city_radius_km?: number;
  device_gate_phase?: 'fase_1' | 'fase_2_plus';
  telemetry_settings_updated_by: string | null;
  telemetry_settings_updated_at: Date | null;
  stop_service_minutes: number;
  dispatch_reservation_minutes: number;
  dispatch_settings_updated_by: string | null;
  dispatch_settings_updated_at: Date | null;
}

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

type Conflict = 'active' | 'name' | null;

const emptyResult = (rows: unknown[] = []) => ({ rows, rowCount: rows.length });

/** Error de PostgreSQL con el nombre del índice que el cliente sí trae. */
function duplicateKeyError(constraint: string): Error & { code: string; constraint: string } {
  const error = new Error(
    `duplicate key value violates unique constraint "${constraint}"`,
  ) as Error & { code: string; constraint: string };
  error.code = '23505';
  error.constraint = constraint;
  return error;
}

/**
 * Doble de `Pool` en memoria por coincidencia de SQL, como `admin-catalogs.test.ts`.
 * Emula la fila única de empresa, la única geocerca de corralón y la resolución
 * del autor por `COALESCE(updated_by, created_by)`.
 */
function createTrackingPool() {
  const users = new Map<string, UserRecord>();
  const sessions = new Map<string, SessionRecord>();
  const geofences = new Map<string, GeofenceRecord>();
  /** Claves de `unit_geofence_state` que la ruta mandó borrar. */
  const clearedStateKeys: string[] = [];
  let company: CompanyRecord | null = null;
  let conflict: Conflict = null;
  let txLock: Promise<void> = Promise.resolve();

  const corralonOf = (): GeofenceRecord | null => {
    const rows = [...geofences.values()].sort(
      (left, right) =>
        Number(right.is_active) - Number(left.is_active) ||
        right.created_at.getTime() - left.created_at.getTime(),
    );
    return rows[0] ?? null;
  };

  const withAuthor = (geofence: GeofenceRecord) => ({
    ...geofence,
    updated_by_name: geofence.updated_by
      ? (users.get(geofence.updated_by)?.full_name ?? null)
      : geofence.created_by
        ? (users.get(geofence.created_by)?.full_name ?? null)
        : null,
  });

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
      return emptyResult([
        { expires_at: session.expires_at, max_expires_at: session.max_expires_at },
      ]);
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

    /* ------------------------ lectura del seguimiento -------------------- */
    if (
      normalized.startsWith(
        'SELECT g.id, g.name, g.lat, g.lng, g.radius_m, g.is_active, g.updated_at, a.full_name AS updated_by_name FROM geofences g',
      )
    ) {
      const corralon = corralonOf();
      return emptyResult(corralon ? [withAuthor(corralon)] : []);
    }

    if (normalized.startsWith('SELECT c.telemetry_corridor_width_m,')) {
      if (!company) return emptyResult();
      return emptyResult([
        {
          ...company,
          updated_by_name: company.telemetry_settings_updated_by
            ? (users.get(company.telemetry_settings_updated_by)?.full_name ?? null)
            : null,
        },
      ]);
    }

    /* ------------------------ el único corralón -------------------------- */
    if (
      normalized.startsWith(
        `SELECT id, name, lat, lng, radius_m, is_active, updated_at FROM geofences WHERE kind = 'corralon'`,
      )
    ) {
      const corralon = corralonOf();
      return emptyResult(corralon ? [corralon] : []);
    }

    if (normalized.startsWith('UPDATE geofences SET name = $2,')) {
      if (conflict === 'active') throw duplicateKeyError('geofences_active_corralon_uidx');
      if (conflict === 'name') throw duplicateKeyError('geofences_kind_name_uidx');
      const current = corralonOf();
      if (!current) return emptyResult();
      current.name = String(params[1]);
      current.lat = String(params[2]);
      current.lng = String(params[3]);
      current.radius_m = Number(params[4]);
      current.is_active = true;
      current.updated_by = String(params[5]);
      current.updated_at = new Date(current.updated_at.getTime() + 1);
      return emptyResult([current]);
    }

    if (
      normalized.startsWith(
        `DELETE FROM unit_geofence_state WHERE geofence_key = 'corralon:' || $1::text`,
      )
    ) {
      // El estado de geocerca es derivado: la ruta lo borra al editar el pin.
      clearedStateKeys.push(String(params[0]));
      return emptyResult();
    }

    if (normalized.startsWith('INSERT INTO geofences ( kind, name, lat, lng, radius_m')) {
      if (conflict === 'active') throw duplicateKeyError('geofences_active_corralon_uidx');
      if (conflict === 'name') throw duplicateKeyError('geofences_kind_name_uidx');
      const now = new Date();
      const geofence: GeofenceRecord = {
        id: crypto.randomUUID(),
        kind: 'corralon',
        name: String(params[0]),
        lat: String(params[1]),
        lng: String(params[2]),
        radius_m: Number(params[3]),
        is_active: true,
        created_by: String(params[4]),
        created_at: now,
        updated_by: String(params[4]),
        updated_at: now,
      };
      geofences.set(geofence.id, geofence);
      return emptyResult([geofence]);
    }

    /* ---------------------- parámetros del seguimiento ------------------- */
    if (
      normalized.startsWith(
        'INSERT INTO company_settings ( id, telemetry_corridor_width_m, telemetry_stop_radius_m,',
      )
    ) {
      company = {
        id: 1,
        telemetry_corridor_width_m: Number(params[0]),
        telemetry_stop_radius_m: Number(params[1]),
        corralon_expected_arrival: String(params[2]),
        corralon_tolerance_minutes: Number(params[3]),
        verdict_min_coverage: Number(params[4]),
        verdict_reconciliation_hours: Number(params[5]),
        device_city_radius_km:
          params[7] === null || params[7] === undefined
            ? (company?.device_city_radius_km ?? 100)
            : Number(params[7]),
        device_gate_phase:
          params[8] === null || params[8] === undefined
            ? (company?.device_gate_phase ?? 'fase_1')
            : (String(params[8]) as 'fase_1' | 'fase_2_plus'),
        telemetry_settings_updated_by: String(params[6]),
        telemetry_settings_updated_at: new Date(),
        stop_service_minutes: company?.stop_service_minutes ?? 15,
        dispatch_reservation_minutes: company?.dispatch_reservation_minutes ?? 20,
        dispatch_settings_updated_by: company?.dispatch_settings_updated_by ?? null,
        dispatch_settings_updated_at: company?.dispatch_settings_updated_at ?? null,
      };
      return emptyResult([
        {
          ...company,
          updated_by_name: users.get(String(params[6]))?.full_name ?? null,
        },
      ]);
    }

    throw new Error(`Unhandled query in fake pool: ${normalized}`);
  };

  const pool = {
    users,
    sessions,
    geofences,
    clearedStateKeys,
    setCompany(next: CompanyRecord | null) {
      company = next;
    },
    getCompany(): CompanyRecord | null {
      return company;
    },
    setConflict(next: Conflict) {
      conflict = next;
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

type TrackingPool = ReturnType<typeof createTrackingPool>;

async function seedUser(
  pool: TrackingPool,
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

function seedCompany(
  pool: TrackingPool,
  overrides: Partial<Omit<CompanyRecord, 'id'>> = {},
): CompanyRecord {
  const company: CompanyRecord = {
    id: 1,
    telemetry_corridor_width_m: overrides.telemetry_corridor_width_m ?? 500,
    telemetry_stop_radius_m: overrides.telemetry_stop_radius_m ?? 150,
    corralon_expected_arrival: overrides.corralon_expected_arrival ?? '20:00',
    corralon_tolerance_minutes: overrides.corralon_tolerance_minutes ?? 90,
    verdict_min_coverage: overrides.verdict_min_coverage ?? 0.8,
    verdict_reconciliation_hours: overrides.verdict_reconciliation_hours ?? 72,
    device_city_radius_km: overrides.device_city_radius_km ?? 100,
    device_gate_phase: overrides.device_gate_phase ?? 'fase_1',
    telemetry_settings_updated_by: overrides.telemetry_settings_updated_by ?? null,
    telemetry_settings_updated_at: overrides.telemetry_settings_updated_at ?? null,
    stop_service_minutes: overrides.stop_service_minutes ?? 15,
    dispatch_reservation_minutes: overrides.dispatch_reservation_minutes ?? 20,
    dispatch_settings_updated_by: overrides.dispatch_settings_updated_by ?? null,
    dispatch_settings_updated_at: overrides.dispatch_settings_updated_at ?? null,
  };
  pool.setCompany(company);
  return company;
}

function seedCorralon(
  pool: TrackingPool,
  options: { name?: string; isActive?: boolean; createdBy?: string | null } = {},
): GeofenceRecord {
  const now = new Date();
  const corralon: GeofenceRecord = {
    id: crypto.randomUUID(),
    kind: 'corralon',
    name: options.name ?? 'Corralón',
    lat: '21.104210',
    lng: '-101.621840',
    radius_m: 200,
    is_active: options.isActive ?? true,
    created_by: options.createdBy ?? null,
    created_at: now,
    updated_by: null,
    updated_at: now,
  };
  pool.geofences.set(corralon.id, corralon);
  return corralon;
}

/** Sesión de un usuario sobre el mismo doble, sin pasar por el login. */
async function cookieFor(pool: TrackingPool, userId: string) {
  const session = await createSession(pool, userId);
  return { [SESSION_COOKIE_NAME]: session!.rawToken };
}

async function setup() {
  const pool = createTrackingPool();
  const admin = await seedUser(pool, {
    username: 'r.seguimiento',
    fullName: 'Roberto Seguimiento',
    role: 'administrador',
  });
  const supervisor = await seedUser(pool, {
    username: 's.seguimiento',
    fullName: 'Ana Seguimiento',
    role: 'supervisor',
  });
  const owner = await seedUser(pool, {
    username: 'd.seguimiento',
    fullName: 'Dueña Seguimiento',
    role: 'dueno',
  });
  const app = await buildApp({ pool, cookieSecure: false });

  return {
    app,
    pool,
    admin,
    supervisor,
    owner,
    adminCookie: await cookieFor(pool, admin.id),
    supervisorCookie: await cookieFor(pool, supervisor.id),
    ownerCookie: await cookieFor(pool, owner.id),
  };
}

type Ctx = Awaited<ReturnType<typeof setup>>;

describe('E09-S4 corralón y parámetros del seguimiento (doble de Pool)', () => {
  it('lee el corralón vigente y los parámetros, y rechaza a supervisor y dueño (REQ-06)', async () => {
    const ctx: Ctx = await setup();
    seedCorralon(ctx.pool, { name: 'Patio Norte', createdBy: ctx.admin.id });
    seedCompany(ctx.pool);

    const read = await ctx.app.inject({
      method: 'GET',
      url: READ_URL,
      cookies: ctx.adminCookie,
    });
    expect(read.statusCode, JSON.stringify(read.json())).toBe(200);
    expect(read.json()).toMatchObject({
      corralon: {
        name: 'Patio Norte',
        lat: 21.10421,
        lng: -101.62184,
        radiusM: 200,
        isActive: true,
        // Sin `updated_by`, el autor del alta.
        updatedByName: 'Roberto Seguimiento',
      },
      settings: {
        corridorWidthM: 500,
        stopRadiusM: 150,
        corralonExpectedArrival: '20:00',
        corralonToleranceMinutes: 90,
        verdictMinCoverage: 0.8,
        verdictReconciliationHours: 72,
        deviceCityRadiusKm: 100,
        deviceGatePhase: 'fase_1',
        // Sin autor ni hora: la tarjeta dirá «sin cambios desde la instalación».
        updatedAt: null,
        updatedByName: null,
      },
    });

    // Sin geocerca, `corralon` viaja nulo: la píldora dice «pendiente».
    ctx.pool.geofences.clear();
    const empty = await ctx.app.inject({
      method: 'GET',
      url: READ_URL,
      cookies: ctx.adminCookie,
    });
    expect(empty.statusCode, JSON.stringify(empty.json())).toBe(200);
    expect(empty.json().corralon).toBeNull();

    // `supervisor` y `dueño` leen el estado de ingesta, no editan el seguimiento.
    for (const cookie of [ctx.supervisorCookie, ctx.ownerCookie]) {
      for (const [method, url] of [
        ['GET', READ_URL],
        ['PUT', CORRALON_URL],
        ['PUT', PARAMS_URL],
      ] as const) {
        const response = await ctx.app.inject({
          method,
          url,
          cookies: cookie,
          payload: {
            name: 'Prohibido',
            lat: 21.1,
            lng: -101.6,
            radiusM: 200,
            corridorWidthM: 500,
            stopRadiusM: 150,
            corralonExpectedArrival: '20:00',
            corralonToleranceMinutes: 90,
            verdictMinCoverage: 0.8,
            verdictReconciliationHours: 72,
          },
        });
        expect(response.statusCode, `${method} ${url}`).toBe(403);
        expect(response.json().code).toBe('FORBIDDEN');
      }
    }

    await ctx.app.close();
  });

  it('rechaza el pin vacío y el (0, 0) con fields.pin y sin escribir (REQ-01)', async () => {
    const ctx: Ctx = await setup();
    seedCompany(ctx.pool);

    const emptyPin = await ctx.app.inject({
      method: 'PUT',
      url: CORRALON_URL,
      cookies: ctx.adminCookie,
      payload: { name: 'Patio', lat: null, lng: null, radiusM: 200 },
    });
    expect(emptyPin.statusCode, JSON.stringify(emptyPin.json())).toBe(400);
    expect(emptyPin.json().code).toBe('VALIDATION_ERROR');
    expect(emptyPin.json().fields.pin).toBeTruthy();

    // Media coordenada tampoco es un pin.
    const halfPin = await ctx.app.inject({
      method: 'PUT',
      url: CORRALON_URL,
      cookies: ctx.adminCookie,
      payload: { name: 'Patio', lat: 21.1, lng: null, radiusM: 200 },
    });
    expect(halfPin.statusCode).toBe(400);
    expect(halfPin.json().fields.pin).toBeTruthy();

    // `(0, 0)` es el «sin capturar» de medio mundo de mapas, no un patio.
    const origin = await ctx.app.inject({
      method: 'PUT',
      url: CORRALON_URL,
      cookies: ctx.adminCookie,
      payload: { name: 'Patio', lat: 0, lng: 0, radiusM: 200 },
    });
    expect(origin.statusCode, JSON.stringify(origin.json())).toBe(400);
    expect(origin.json().code).toBe('VALIDATION_ERROR');
    expect(origin.json().fields.pin[0]).toMatch(/\(0, 0\)/);

    expect(ctx.pool.geofences.size).toBe(0);

    // Un pin válido sí escribe, con autor de alta y hora.
    const saved = await ctx.app.inject({
      method: 'PUT',
      url: CORRALON_URL,
      cookies: ctx.adminCookie,
      payload: { name: 'Patio Sur', lat: 21.1, lng: -101.62, radiusM: 5000 },
    });
    expect(saved.statusCode, JSON.stringify(saved.json())).toBe(200);
    expect(saved.json()).toMatchObject({
      name: 'Patio Sur',
      lat: 21.1,
      lng: -101.62,
      radiusM: 5000,
      isActive: true,
      updatedByName: 'Roberto Seguimiento',
    });
    const [row] = [...ctx.pool.geofences.values()];
    expect(row).toMatchObject({
      created_by: ctx.admin.id,
      updated_by: ctx.admin.id,
      is_active: true,
    });

    await ctx.app.close();
  });

  it('acota radio, corredor, parada, hora, tolerancia, cobertura y reconciliación con su campo (REQ-01, REQ-03)', async () => {
    const ctx: Ctx = await setup();
    seedCompany(ctx.pool);
    const corralon = seedCorralon(ctx.pool);

    // El pin se fusiona con la fila: editar el radio no lo pide.
    for (const radiusM of [9, 5001, 0]) {
      const response = await ctx.app.inject({
        method: 'PUT',
        url: CORRALON_URL,
        cookies: ctx.adminCookie,
        payload: { name: 'Corralón', radiusM },
      });
      expect(response.statusCode, `radio ${radiusM}`).toBe(400);
      expect(response.json().code).toBe('VALIDATION_ERROR');
      expect(response.json().fields.radiusM).toBeTruthy();
    }
    // Sin pin en la fila tampoco hay fusión posible.
    ctx.pool.geofences.clear();
    const noRow = await ctx.app.inject({
      method: 'PUT',
      url: CORRALON_URL,
      cookies: ctx.adminCookie,
      payload: { name: 'Corralón', radiusM: 200 },
    });
    expect(noRow.statusCode).toBe(400);
    expect(noRow.json().fields.pin).toBeTruthy();
    expect(corralon.radius_m).toBe(200);

    // Los seis parámetros, cada uno con su campo y sin escribir nada.
    const valid = {
      corridorWidthM: 500,
      stopRadiusM: 150,
      corralonExpectedArrival: '20:00',
      corralonToleranceMinutes: 90,
      verdictMinCoverage: 0.8,
      verdictReconciliationHours: 72,
    };
    const invalid: Array<Record<string, unknown>> = [
      { ...valid, corridorWidthM: 50 },
      { ...valid, corridorWidthM: 5001 },
      { ...valid, stopRadiusM: 10 },
      { ...valid, stopRadiusM: 1001 },
      { ...valid, corralonExpectedArrival: '25:00' },
      { ...valid, corralonExpectedArrival: '8:00' },
      { ...valid, corralonToleranceMinutes: 721 },
      { ...valid, verdictMinCoverage: 0 },
      // Por debajo de `0,0001` la base la guardaría como 0 y el veredicto la
      // leería como `0,80`: se rechaza antes de escribir.
      { ...valid, verdictMinCoverage: 0.00001 },
      { ...valid, verdictMinCoverage: 1.5 },
      { ...valid, verdictReconciliationHours: 0 },
      { ...valid, verdictReconciliationHours: 721 },
    ];
    const before = { ...ctx.pool.getCompany()! };
    for (const payload of invalid) {
      const response = await ctx.app.inject({
        method: 'PUT',
        url: PARAMS_URL,
        cookies: ctx.adminCookie,
        payload,
      });
      expect(response.statusCode, JSON.stringify(payload)).toBe(400);
      expect(response.json().code).toBe('VALIDATION_ERROR');
      expect(Object.keys(response.json().fields).length).toBeGreaterThan(0);
    }
    expect(ctx.pool.getCompany()).toEqual(before);

    // Una llave desconocida también se rechaza: el cuerpo es estricto.
    const unknownKey = await ctx.app.inject({
      method: 'PUT',
      url: PARAMS_URL,
      cookies: ctx.adminCookie,
      payload: { ...valid, companyId: 1 },
    });
    expect(unknownKey.statusCode).toBe(400);
    expect(unknownKey.json().code).toBe('VALIDATION_ERROR');

    await ctx.app.close();
  });

  it('reactiva el único corralón de baja en vez de crear un segundo (REQ-01, REQ-02)', async () => {
    const ctx: Ctx = await setup();
    seedCompany(ctx.pool);
    const inactive = seedCorralon(ctx.pool, { name: 'Patio viejo', isActive: false });

    const saved = await ctx.app.inject({
      method: 'PUT',
      url: CORRALON_URL,
      cookies: ctx.adminCookie,
      payload: { name: 'Patio viejo', radiusM: 300 },
    });
    expect(saved.statusCode, JSON.stringify(saved.json())).toBe(200);
    expect(saved.json()).toMatchObject({ radiusM: 300, isActive: true });
    expect(ctx.pool.geofences.size).toBe(1);
    expect(ctx.pool.geofences.get(inactive.id)).toMatchObject({
      is_active: true,
      radius_m: 300,
      // El pin de la fila se conservó: no se pidió y no se inventó.
      lat: '21.10421',
      lng: '-101.62184',
    });
    // La rama de `UPDATE` invalida el estado derivado de la geocerca.
    expect(ctx.pool.clearedStateKeys).toEqual([inactive.id]);

    await ctx.app.close();
  });

  it('lee valores por defecto sin fila de empresa y el único corralón de baja (REQ-01, REQ-03)', async () => {
    const ctx: Ctx = await setup();

    // Sin `company_settings`: los seis valores del contrato y `corralon: null`.
    const empty = await ctx.app.inject({
      method: 'GET',
      url: READ_URL,
      cookies: ctx.adminCookie,
    });
    expect(empty.statusCode, JSON.stringify(empty.json())).toBe(200);
    expect(empty.json()).toEqual({
      corralon: null,
      settings: {
        corridorWidthM: 500,
        stopRadiusM: 150,
        corralonExpectedArrival: '20:00',
        corralonToleranceMinutes: 90,
        verdictMinCoverage: 0.8,
        verdictReconciliationHours: 72,
        deviceCityRadiusKm: 100,
        deviceGatePhase: 'fase_1',
        updatedAt: null,
        updatedByName: null,
      },
    });

    // El único corralón de baja se devuelve con `isActive: false`: la pantalla
    // avisa y lo reactiva al guardar, no lo esconde.
    seedCompany(ctx.pool);
    seedCorralon(ctx.pool, { name: 'Patio de baja', isActive: false });
    const downgraded = await ctx.app.inject({
      method: 'GET',
      url: READ_URL,
      cookies: ctx.adminCookie,
    });
    expect(downgraded.statusCode, JSON.stringify(downgraded.json())).toBe(200);
    expect(downgraded.json().corralon).toMatchObject({
      name: 'Patio de baja',
      isActive: false,
      radiusM: 200,
    });

    await ctx.app.close();
  });

  it('crea la fila única de empresa al guardar parámetros sin fila previa (REQ-03, INV-15)', async () => {
    const ctx: Ctx = await setup();
    expect(ctx.pool.getCompany()).toBeNull();

    const saved = await ctx.app.inject({
      method: 'PUT',
      url: PARAMS_URL,
      cookies: ctx.adminCookie,
      payload: {
        corridorWidthM: 700,
        stopRadiusM: 180,
        corralonExpectedArrival: '19:15',
        corralonToleranceMinutes: 30,
        verdictMinCoverage: 0.9,
        verdictReconciliationHours: 24,
      },
    });
    expect(saved.statusCode, JSON.stringify(saved.json())).toBe(200);
    expect(saved.json()).toMatchObject({
      corridorWidthM: 700,
      corralonExpectedArrival: '19:15',
      verdictMinCoverage: 0.9,
      updatedByName: 'Roberto Seguimiento',
    });

    const row = ctx.pool.getCompany()!;
    expect(row).toMatchObject({
      telemetry_corridor_width_m: 700,
      telemetry_stop_radius_m: 180,
      corralon_expected_arrival: '19:15',
      corralon_tolerance_minutes: 30,
      verdict_min_coverage: 0.9,
      verdict_reconciliation_hours: 24,
      telemetry_settings_updated_by: ctx.admin.id,
    });

    const read = await ctx.app.inject({
      method: 'GET',
      url: READ_URL,
      cookies: ctx.adminCookie,
    });
    expect(read.json().settings).toMatchObject({
      corridorWidthM: 700,
      updatedByName: 'Roberto Seguimiento',
    });

    await ctx.app.close();
  });

  it('dos guardados con los mismos valores: el segundo administrador queda como autor (REQ-03)', async () => {
    const ctx: Ctx = await setup();
    seedCompany(ctx.pool);
    const second = await seedUser(ctx.pool, {
      username: 'a.seguimiento',
      fullName: 'Ana Seguimiento',
      role: 'administrador',
    });
    const secondCookie = await cookieFor(ctx.pool, second.id);
    const payload = {
      corridorWidthM: 600,
      stopRadiusM: 200,
      corralonExpectedArrival: '19:00',
      corralonToleranceMinutes: 45,
      verdictMinCoverage: 0.9,
      verdictReconciliationHours: 48,
    };

    const first = await ctx.app.inject({
      method: 'PUT',
      url: PARAMS_URL,
      cookies: ctx.adminCookie,
      payload,
    });
    expect(first.statusCode, JSON.stringify(first.json())).toBe(200);
    expect(first.json().updatedByName).toBe('Roberto Seguimiento');

    // Mismos valores, otra persona: los parámetros siempre estampan autor y
    // hora, así que el segundo queda como el último que los guardó.
    const again = await ctx.app.inject({
      method: 'PUT',
      url: PARAMS_URL,
      cookies: secondCookie,
      payload,
    });
    expect(again.statusCode, JSON.stringify(again.json())).toBe(200);
    expect(again.json()).toMatchObject({
      corridorWidthM: 600,
      verdictMinCoverage: 0.9,
      updatedByName: 'Ana Seguimiento',
    });
    expect(ctx.pool.getCompany()!.telemetry_settings_updated_by).toBe(second.id);

    await ctx.app.close();
  });

  it('traduce los dos 23505 a un 400 con el campo de la pantalla (REQ-01)', async () => {
    const ctx: Ctx = await setup();
    seedCompany(ctx.pool);

    ctx.pool.setConflict('active');
    const active = await ctx.app.inject({
      method: 'PUT',
      url: CORRALON_URL,
      cookies: ctx.adminCookie,
      payload: { name: 'Patio', lat: 21.1, lng: -101.6, radiusM: 200 },
    });
    expect(active.statusCode, JSON.stringify(active.json())).toBe(400);
    expect(active.json().code).toBe('VALIDATION_ERROR');
    expect(active.json().fields.corralon).toBeTruthy();
    // Nunca el mensaje de PostgreSQL.
    expect(JSON.stringify(active.json())).not.toMatch(/geofences_active_corralon_uidx/);

    ctx.pool.setConflict('name');
    const name = await ctx.app.inject({
      method: 'PUT',
      url: CORRALON_URL,
      cookies: ctx.adminCookie,
      payload: { name: 'Patio', lat: 21.1, lng: -101.6, radiusM: 200 },
    });
    expect(name.statusCode, JSON.stringify(name.json())).toBe(400);
    expect(name.json().code).toBe('VALIDATION_ERROR');
    expect(name.json().fields.name).toBeTruthy();
    expect(JSON.stringify(name.json())).not.toMatch(/geofences_kind_name_uidx/);

    await ctx.app.close();
  });

  it('guarda radio y fase aditivos y conserva el vigente cuando se omiten (AD-76)', async () => {
    const ctx: Ctx = await setup();
    seedCompany(ctx.pool);
    const base = {
      corridorWidthM: 500,
      stopRadiusM: 150,
      corralonExpectedArrival: '20:00',
      corralonToleranceMinutes: 90,
      verdictMinCoverage: 0.8,
      verdictReconciliationHours: 72,
    };

    const saved = await ctx.app.inject({
      method: 'PUT',
      url: PARAMS_URL,
      cookies: ctx.adminCookie,
      payload: { ...base, deviceCityRadiusKm: 250, deviceGatePhase: 'fase_2_plus' },
    });
    expect(saved.statusCode, JSON.stringify(saved.json())).toBe(200);
    expect(saved.json()).toMatchObject({
      deviceCityRadiusKm: 250,
      deviceGatePhase: 'fase_2_plus',
      updatedByName: 'Roberto Seguimiento',
    });

    const omitted = await ctx.app.inject({
      method: 'PUT',
      url: PARAMS_URL,
      cookies: ctx.adminCookie,
      payload: base,
    });
    expect(omitted.statusCode, JSON.stringify(omitted.json())).toBe(200);
    expect(omitted.json()).toMatchObject({
      deviceCityRadiusKm: 250,
      deviceGatePhase: 'fase_2_plus',
    });
    expect(ctx.pool.getCompany()).toMatchObject({
      device_city_radius_km: 250,
      device_gate_phase: 'fase_2_plus',
    });

    for (const payload of [
      { ...base, deviceCityRadiusKm: 0 },
      { ...base, deviceCityRadiusKm: 1001 },
      { ...base, deviceCityGatePhase: 'fase_3' },
      { ...base, deviceGatePhase: 'fase_3' },
      { ...base, extraDevice: true },
    ]) {
      const invalid = await ctx.app.inject({
        method: 'PUT',
        url: PARAMS_URL,
        cookies: ctx.adminCookie,
        payload,
      });
      expect(invalid.statusCode, JSON.stringify(payload)).toBe(400);
      expect(invalid.json().code).toBe('VALIDATION_ERROR');
    }

    await ctx.app.close();
  });

  it('guarda los seis parámetros con autor y hora y no toca los del despacho (REQ-03)', async () => {
    const ctx: Ctx = await setup();
    const dispatchAt = new Date('2026-12-11T18:04:00.000Z');
    seedCompany(ctx.pool, {
      stop_service_minutes: 20,
      dispatch_reservation_minutes: 30,
      dispatch_settings_updated_by: ctx.admin.id,
      dispatch_settings_updated_at: dispatchAt,
    });

    const saved = await ctx.app.inject({
      method: 'PUT',
      url: PARAMS_URL,
      cookies: ctx.adminCookie,
      payload: {
        corridorWidthM: 800,
        stopRadiusM: 200,
        corralonExpectedArrival: '19:30',
        corralonToleranceMinutes: 45,
        verdictMinCoverage: 0.95,
        verdictReconciliationHours: 48,
      },
    });
    expect(saved.statusCode, JSON.stringify(saved.json())).toBe(200);
    expect(saved.json()).toMatchObject({
      corridorWidthM: 800,
      stopRadiusM: 200,
      corralonExpectedArrival: '19:30',
      corralonToleranceMinutes: 45,
      verdictMinCoverage: 0.95,
      verdictReconciliationHours: 48,
      updatedByName: 'Roberto Seguimiento',
    });
    expect(saved.json().updatedAt).toEqual(expect.any(String));

    const row = ctx.pool.getCompany()!;
    expect(row).toMatchObject({
      telemetry_corridor_width_m: 800,
      telemetry_stop_radius_m: 200,
      corralon_expected_arrival: '19:30',
      corralon_tolerance_minutes: 45,
      verdict_min_coverage: 0.95,
      verdict_reconciliation_hours: 48,
      telemetry_settings_updated_by: ctx.admin.id,
      // El despacho no se movió: cada grupo guarda su propio autor y hora.
      stop_service_minutes: 20,
      dispatch_reservation_minutes: 30,
      dispatch_settings_updated_by: ctx.admin.id,
      dispatch_settings_updated_at: dispatchAt,
    });
    expect(row.telemetry_settings_updated_at).toBeInstanceOf(Date);

    // La lectura devuelve lo último guardado con su autor.
    const read = await ctx.app.inject({
      method: 'GET',
      url: READ_URL,
      cookies: ctx.adminCookie,
    });
    expect(read.json().settings).toMatchObject({
      corridorWidthM: 800,
      verdictMinCoverage: 0.95,
      updatedByName: 'Roberto Seguimiento',
    });

    await ctx.app.close();
  });
});
