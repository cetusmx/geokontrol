import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { Pool } from 'pg';
import { getTodayInTimezone, type OrderStatus, type OsrmOutcome, type Role, type UserStatus } from '@geokontrol/core';
import { buildApp } from '../src/app.js';
import { SESSION_COOKIE_NAME } from '../src/auth/session.js';
import { seedInitialAdmin } from '../src/admin/seed.js';

interface UserRecord {
  id: string;
  username: string;
  full_name: string;
  password_hash: string;
  role: Role;
  status: UserStatus;
  must_change_password: boolean;
  created_at: Date;
  updated_at: Date;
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
  revoke_reason: string | null;
}

interface CompanyRecord {
  id: 1;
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

interface ValidationRecord {
  id: string;
  requested_by: string;
  origin_lat: string;
  origin_lng: string;
  dest_lat: string;
  dest_lng: string;
  outcome: OsrmOutcome;
  eta_seconds: number | null;
  distance_meters: number | null;
  snap_distance_meters: number | null;
  http_status: number | null;
  created_at: Date;
}

interface IncidentRecord {
  id: string;
  incident_type: string;
  severity: string;
  osrm_validation_id: string;
  detail: unknown;
  created_at: Date;
}

interface CustomerRecord {
  id: string;
  name: string;
  normalized_name: string;
  phone: string;
  created_by: string;
  created_at: Date;
}

interface DeliveryPointRecord {
  id: string;
  customer_id: string;
  address_text: string;
  lat: string;
  lng: string;
  last_verified_at: Date;
  created_by: string;
  created_at: Date;
  updated_by: string;
  updated_at: Date;
}

interface OrderRecord {
  id: string;
  erp_folio: string;
  probable_delivery_date: string;
  customer_id: string;
  customer_name_snapshot: string;
  delivery_point_id: string;
  delivery_address_snapshot: string;
  delivery_lat: string;
  delivery_lng: string;
  contact_phone: string;
  delivery_window_text: string;
  notes: string | null;
  dist_center_lat: string;
  dist_center_lng: string;
  initial_eta_seconds: number;
  initial_distance_meters: number;
  osrm_snap_distance_meters: number;
  osrm_validation_id: string;
  joint_delivery_group_id: string | null;
  status: OrderStatus;
  created_by: string;
  created_at: Date;
  updated_by: string | null;
  updated_at: Date;
  cancelled_by: string | null;
  cancelled_at: Date | null;
}

interface AuditRecord {
  id: string;
  order_id: string;
  event_type: string;
  payload: unknown;
  author_id: string;
  created_at: Date;
}

function createOrdersInMemoryPool() {
  const users = new Map<string, UserRecord>();
  const sessions = new Map<string, SessionRecord>();
  let company: CompanyRecord | null = null;
  const validations = new Map<string, ValidationRecord>();
  const incidents: IncidentRecord[] = [];
  const customers = new Map<string, CustomerRecord>();
  const deliveryPoints = new Map<string, DeliveryPointRecord>();
  const orders = new Map<string, OrderRecord>();
  const auditEvents: AuditRecord[] = [];
  let txLock: Promise<void> = Promise.resolve();

  const runQuery = async (sql: string, params: unknown[] = []) => {
    const normalized = sql.replace(/\s+/g, ' ').trim();

    if (normalized === 'SELECT 1') {
      return { rows: [{ '?column?': 1 }], rowCount: 1 };
    }

    if (normalized.startsWith('SELECT id, role FROM users WHERE lower(username) = lower($1)')) {
      const target = String(params[0]).toLowerCase();
      const match = [...users.values()].find((u) => u.username.toLowerCase() === target);
      return { rows: match ? [{ id: match.id, role: match.role }] : [], rowCount: match ? 1 : 0 };
    }

    if (normalized.startsWith('INSERT INTO users (')) {
      const isSeed = normalized.includes('NULL, NULL');
      const username = String(params[0]);
      const duplicate = [...users.values()].find(
        (u) => u.username.toLowerCase() === username.toLowerCase(),
      );
      if (duplicate) {
        if (normalized.includes('ON CONFLICT')) return { rows: [], rowCount: 0 };
        const err = new Error('duplicate') as Error & { code: string };
        err.code = '23505';
        throw err;
      }
      const now = new Date();
      const record: UserRecord = {
        id: crypto.randomUUID(),
        username,
        full_name: String(params[1]),
        password_hash: String(params[2]),
        role: isSeed ? 'administrador' : (params[3] as Role),
        status: 'active',
        must_change_password: isSeed ? Boolean(params[3]) : true,
        created_at: now,
        updated_at: now,
      };
      users.set(record.id, record);
      return { rows: [record], rowCount: 1 };
    }

    if (normalized.startsWith('SELECT id, username, full_name, password_hash, role, status, must_change_password FROM users WHERE lower(username) = lower($1)')) {
      const target = String(params[0]).toLowerCase();
      const match = [...users.values()].find((u) => u.username.toLowerCase() === target);
      return { rows: match ? [match] : [], rowCount: match ? 1 : 0 };
    }

    if (normalized.startsWith('INSERT INTO sessions (')) {
      const userId = String(params[0]);
      const tokenHash = params[1] as Buffer;
      const slidingHours = Number(params[2]);
      const maxDays = Number(params[3]);
      const user = users.get(userId);
      if (!user || user.status !== 'active') return { rows: [], rowCount: 0 };
      const now = new Date();
      const expiresAt = new Date(now.getTime() + slidingHours * 3600_000);
      const maxExpiresAt = new Date(now.getTime() + maxDays * 86400_000);
      const sess: SessionRecord = {
        id: crypto.randomUUID(),
        user_id: userId,
        token_hash: tokenHash,
        created_at: now,
        last_activity_at: now,
        expires_at: expiresAt,
        max_expires_at: maxExpiresAt,
        revoked_at: null,
        revoke_reason: null,
      };
      sessions.set(sess.id, sess);
      return { rows: [{ expires_at: expiresAt, max_expires_at: maxExpiresAt }], rowCount: 1 };
    }

    if (normalized.startsWith('WITH valid_session AS')) {
      const tokenHash = params[0] as Buffer;
      const slidingHours = Number(params[1]);
      const now = new Date();
      const sess = [...sessions.values()].find(
        (s) =>
          s.token_hash.equals(tokenHash) &&
          s.revoked_at === null &&
          s.expires_at > now &&
          s.max_expires_at > now,
      );
      if (!sess) return { rows: [], rowCount: 0 };
      const user = users.get(sess.user_id);
      if (!user || user.status !== 'active') return { rows: [], rowCount: 0 };
      sess.last_activity_at = now;
      const slid = new Date(now.getTime() + slidingHours * 3600_000);
      sess.expires_at = slid < sess.max_expires_at ? slid : sess.max_expires_at;
      return {
        rows: [
          {
            session_id: sess.id,
            expires_at: sess.expires_at,
            user_id: user.id,
            username: user.username,
            full_name: user.full_name,
            role: user.role,
            must_change_password: user.must_change_password,
          },
        ],
        rowCount: 1,
      };
    }

    if (normalized.startsWith('UPDATE sessions SET revoked_at = now(), revoke_reason = $2 WHERE user_id = $1')) {
      const userId = String(params[0]);
      const reason = String(params[1]);
      const exceptId = params[2] ? String(params[2]) : undefined;
      for (const s of sessions.values()) {
        if (s.user_id === userId && s.revoked_at === null && s.id !== exceptId) {
          s.revoked_at = new Date();
          s.revoke_reason = reason;
        }
      }
      return { rows: [], rowCount: 1 };
    }

    if (normalized.startsWith('SELECT id, password_hash, status, role FROM users WHERE id = $1')) {
      const user = users.get(String(params[0]));
      return { rows: user ? [user] : [], rowCount: user ? 1 : 0 };
    }

    if (normalized.startsWith('UPDATE users SET password_hash = $2, must_change_password = false')) {
      const user = users.get(String(params[0]));
      if (!user) return { rows: [], rowCount: 0 };
      user.password_hash = String(params[1]);
      user.must_change_password = false;
      user.updated_at = new Date();
      return { rows: [user], rowCount: 1 };
    }

    if (normalized.startsWith('SELECT dist_center_lat, dist_center_lng FROM company_settings WHERE id = 1')) {
      return {
        rows: company
          ? [{ dist_center_lat: company.dist_center_lat, dist_center_lng: company.dist_center_lng }]
          : [],
        rowCount: company ? 1 : 0,
      };
    }

    if (normalized.startsWith('INSERT INTO company_settings (')) {
      const now = new Date();
      company = {
        id: 1,
        legal_name: String(params[0]),
        trade_name: String(params[1]),
        rfc: (params[2] as string | null) ?? null,
        phone: (params[3] as string | null) ?? null,
        address_text: String(params[4]),
        dist_center_lat: Number(params[5]).toFixed(6),
        dist_center_lng: Number(params[6]).toFixed(6),
        dist_center_updated_at: now,
        updated_at: now,
      };
      return { rows: [company], rowCount: 1 };
    }

    if (normalized.startsWith('INSERT INTO osrm_validations (')) {
      const now = new Date();
      const record: ValidationRecord = {
        id: crypto.randomUUID(),
        requested_by: String(params[0]),
        origin_lat: Number(params[1]).toFixed(6),
        origin_lng: Number(params[2]).toFixed(6),
        dest_lat: Number(params[3]).toFixed(6),
        dest_lng: Number(params[4]).toFixed(6),
        outcome: params[5] as OsrmOutcome,
        eta_seconds: params[6] !== null ? Number(params[6]) : null,
        distance_meters: params[7] !== null ? Number(params[7]) : null,
        snap_distance_meters: params[8] !== null ? Number(params[8]) : null,
        http_status: params[9] !== null ? Number(params[9]) : null,
        created_at: now,
      };
      validations.set(record.id, record);
      return { rows: [{ id: record.id, created_at: record.created_at }], rowCount: 1 };
    }

    if (normalized.startsWith('INSERT INTO operational_incidents (')) {
      const record: IncidentRecord = {
        id: crypto.randomUUID(),
        incident_type: String(params[0]),
        severity: String(params[1]),
        osrm_validation_id: String(params[2]),
        detail: JSON.parse(String(params[3])),
        created_at: new Date(),
      };
      incidents.push(record);
      return { rows: [{ id: record.id }], rowCount: 1 };
    }

    if (normalized.startsWith('SELECT id, requested_by, origin_lat, origin_lng, dest_lat, dest_lng, outcome, eta_seconds, distance_meters, snap_distance_meters FROM osrm_validations WHERE id = $1 FOR UPDATE')) {
      const row = validations.get(String(params[0]));
      return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
    }

    if (normalized.startsWith('SELECT id FROM orders WHERE osrm_validation_id = $1 LIMIT 1')) {
      const valId = String(params[0]);
      const match = [...orders.values()].find((o) => o.osrm_validation_id === valId);
      return { rows: match ? [{ id: match.id }] : [], rowCount: match ? 1 : 0 };
    }

    if (normalized.startsWith('INSERT INTO customers (')) {
      const record: CustomerRecord = {
        id: crypto.randomUUID(),
        name: String(params[0]),
        normalized_name: String(params[1]),
        phone: String(params[2]),
        created_by: String(params[3]),
        created_at: new Date(),
      };
      customers.set(record.id, record);
      return { rows: [{ id: record.id }], rowCount: 1 };
    }

    if (normalized.startsWith('INSERT INTO delivery_points (')) {
      const now = new Date();
      const record: DeliveryPointRecord = {
        id: crypto.randomUUID(),
        customer_id: String(params[0]),
        address_text: String(params[1]),
        lat: Number(params[2]).toFixed(6),
        lng: Number(params[3]).toFixed(6),
        last_verified_at: now,
        created_by: String(params[4]),
        created_at: now,
        updated_by: String(params[4]),
        updated_at: now,
      };
      deliveryPoints.set(record.id, record);
      return { rows: [{ id: record.id }], rowCount: 1 };
    }

    if (normalized.startsWith('INSERT INTO orders (')) {
      const valId = String(params[16]);
      if ([...orders.values()].some((o) => o.osrm_validation_id === valId)) {
        const err = new Error('duplicate') as Error & { code: string };
        err.code = '23505';
        throw err;
      }
      const now = new Date();
      const record: OrderRecord = {
        id: crypto.randomUUID(),
        erp_folio: String(params[0]),
        probable_delivery_date: String(params[1]),
        customer_id: String(params[2]),
        customer_name_snapshot: String(params[3]),
        delivery_point_id: String(params[4]),
        delivery_address_snapshot: String(params[5]),
        delivery_lat: Number(params[6]).toFixed(6),
        delivery_lng: Number(params[7]).toFixed(6),
        contact_phone: String(params[8]),
        delivery_window_text: String(params[9]),
        notes: (params[10] as string | null) ?? null,
        dist_center_lat: Number(params[11]).toFixed(6),
        dist_center_lng: Number(params[12]).toFixed(6),
        initial_eta_seconds: Number(params[13]),
        initial_distance_meters: Number(params[14]),
        osrm_snap_distance_meters: Number(params[15]),
        osrm_validation_id: valId,
        joint_delivery_group_id: null,
        status: 'capturado',
        created_by: String(params[17]),
        created_at: now,
        updated_by: String(params[17]),
        updated_at: now,
        cancelled_by: null,
        cancelled_at: null,
      };
      orders.set(record.id, record);
      return { rows: [record], rowCount: 1 };
    }

    if (normalized.startsWith('INSERT INTO order_audit_events (')) {
      auditEvents.push({
        id: crypto.randomUUID(),
        order_id: String(params[0]),
        event_type: String(params[1]),
        payload: JSON.parse(String(params[2])),
        author_id: String(params[3]),
        created_at: new Date(),
      });
      return { rows: [], rowCount: 1 };
    }

    throw new Error(`Unhandled query in fake orders pool: ${normalized}`);
  };

  const pool = {
    validations,
    incidents,
    customers,
    deliveryPoints,
    orders,
    auditEvents,
    query: (sql: string, params?: unknown[]) => runQuery(sql, params),
    connect: async () => {
      let releasePrev!: () => void;
      const prev = txLock;
      txLock = new Promise<void>((res) => {
        releasePrev = res;
      });
      await prev;
      return {
        query: async (sql: string, params?: unknown[]) => {
          if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
            return { rows: [], rowCount: 0 };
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

  return pool as unknown as Pool & {
    validations: Map<string, ValidationRecord>;
    incidents: IncidentRecord[];
    customers: Map<string, CustomerRecord>;
    deliveryPoints: Map<string, DeliveryPointRecord>;
    orders: Map<string, OrderRecord>;
    auditEvents: AuditRecord[];
  };
}

function getCookie(setCookie: string | string[] | undefined): string {
  const list = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
  const raw = list.find((item) => item.startsWith(`${SESSION_COOKIE_NAME}=`));
  if (!raw) throw new Error('Expected gk_session cookie');
  return raw.split(';')[0]!.slice(`${SESSION_COOKIE_NAME}=`.length);
}

async function createLoggedInUser(
  app: Awaited<ReturnType<typeof buildApp>>,
  adminCookie: string,
  username: string,
  role: Role,
) {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/admin/users',
    cookies: { [SESSION_COOKIE_NAME]: adminCookie },
    payload: {
      username,
      fullName: username,
      role,
      temporaryPassword: 'TempPassword123!',
    },
  });
  expect(res.statusCode).toBe(201);

  const loginRes = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    payload: { username, password: 'TempPassword123!' },
  });
  const cookie = getCookie(loginRes.headers['set-cookie']);

  await app.inject({
    method: 'POST',
    url: '/api/v1/auth/change-password',
    cookies: { [SESSION_COOKIE_NAME]: cookie },
    payload: { currentPassword: 'TempPassword123!', newPassword: 'FinalPassword123!' },
  });

  return { cookie, userId: res.json().user.id as string };
}

describe('Orders capture & OSRM validation routes (E01-S2)', () => {
  it('enforces distribution center requirement, role isolation, OSRM outcome persistence, field validation, and FOR UPDATE validationId concurrency', async () => {
    const pool = createOrdersInMemoryPool();
    let osrmMode: 'ok' | 'noroute' | 'timeout' | '500' = 'ok';

    const app = await buildApp({
      pool,
      cookieSecure: false,
      appTimezone: 'America/Mexico_City',
      osrm: {
        baseUrl: 'http://osrm:5000',
        originSnapRadiusM: 500,
        destSnapRadiusM: 2000,
        timeoutMs: 30,
        fetch: async (url, init) => {
          expect(String(url)).toContain('overview=false&alternatives=false&steps=false&radiuses=500;2000');
          if (osrmMode === 'timeout') {
            return new Promise<Response>((_res, reject) => {
              init?.signal?.addEventListener('abort', () => {
                const err = new Error('aborted');
                err.name = 'AbortError';
                reject(err);
              });
            });
          }
          if (osrmMode === '500') {
            return new Response(JSON.stringify({ message: 'Internal error' }), { status: 500 });
          }
          if (osrmMode === 'noroute') {
            return new Response(JSON.stringify({ code: 'NoRoute' }), { status: 400 });
          }
          return new Response(
            JSON.stringify({
              code: 'Ok',
              routes: [{ duration: 2280, distance: 24600 }],
              waypoints: [{ distance: 10 }, { distance: 45 }],
            }),
            { status: 200 },
          );
        },
      },
    });

    await seedInitialAdmin({
      pool,
      username: 'r.salazar',
      fullName: 'Roberto Salazar',
      password: 'AdminPassword123!',
    });

    const adminLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { username: 'r.salazar', password: 'AdminPassword123!' },
    });
    const adminCookie = getCookie(adminLogin.headers['set-cookie']);

    const seller1 = await createLoggedInUser(app, adminCookie, 'c.mendoza', 'vendedor');
    const seller2 = await createLoggedInUser(app, adminCookie, 'm.lopez', 'vendedor');
    const supervisor = await createLoggedInUser(app, adminCookie, 'l.ramirez', 'supervisor');

    // Non-vendedor gets 403 FORBIDDEN
    const forbiddenRes = await app.inject({
      method: 'POST',
      url: '/api/v1/orders/validate-pin',
      cookies: { [SESSION_COOKIE_NAME]: supervisor.cookie },
      payload: { lat: 21.1167, lng: -101.6833 },
    });
    expect(forbiddenRes.statusCode).toBe(403);
    expect(forbiddenRes.json().code).toBe('FORBIDDEN');

    // Unconfigured distribution center -> 409 DISTRIBUTION_CENTER_NOT_CONFIGURED
    const noCdRes = await app.inject({
      method: 'POST',
      url: '/api/v1/orders/validate-pin',
      cookies: { [SESSION_COOKIE_NAME]: seller1.cookie },
      payload: { lat: 21.1167, lng: -101.6833 },
    });
    expect(noCdRes.statusCode).toBe(409);
    expect(noCdRes.json().code).toBe('DISTRIBUTION_CENTER_NOT_CONFIGURED');

    // Configure distribution center
    await app.inject({
      method: 'PUT',
      url: '/api/v1/admin/company',
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      payload: {
        legalName: 'Materiales del Bajío SA',
        tradeName: 'Matriz Norte',
        addressText: 'Blvd Aeropuerto Km 3',
        distCenterLat: 21.10421,
        distCenterLng: -101.62184,
      },
    });

    // NoRoute -> 200 fuera_de_cobertura with 0 incidents
    osrmMode = 'noroute';
    const noRouteRes = await app.inject({
      method: 'POST',
      url: '/api/v1/orders/validate-pin',
      cookies: { [SESSION_COOKIE_NAME]: seller1.cookie },
      payload: { lat: 21.1167, lng: -101.6833 },
    });
    expect(noRouteRes.statusCode).toBe(200);
    expect(noRouteRes.json().outcome).toBe('fuera_de_cobertura');
    expect(pool.incidents).toHaveLength(0);
    const nonRoutableValidationId = noRouteRes.json().validationId as string;

    // Timeout -> 200 ruteo_no_disponible with 1 incident
    osrmMode = 'timeout';
    const timeoutRes = await app.inject({
      method: 'POST',
      url: '/api/v1/orders/validate-pin',
      cookies: { [SESSION_COOKIE_NAME]: seller1.cookie },
      payload: { lat: 21.1167, lng: -101.6833 },
    });
    expect(timeoutRes.statusCode).toBe(200);
    expect(timeoutRes.json().outcome).toBe('ruteo_no_disponible');
    expect(pool.incidents).toHaveLength(1);

    // 500 -> 200 ruteo_no_disponible with 2nd incident
    osrmMode = '500';
    const errRes = await app.inject({
      method: 'POST',
      url: '/api/v1/orders/validate-pin',
      cookies: { [SESSION_COOKIE_NAME]: seller1.cookie },
      payload: { lat: 21.1167, lng: -101.6833 },
    });
    expect(errRes.statusCode).toBe(200);
    expect(errRes.json().outcome).toBe('ruteo_no_disponible');
    expect(pool.incidents).toHaveLength(2);

    // Ok -> 200 ruta_disponible, still 2 incidents
    osrmMode = 'ok';
    const okValRes = await app.inject({
      method: 'POST',
      url: '/api/v1/orders/validate-pin',
      cookies: { [SESSION_COOKIE_NAME]: seller1.cookie },
      payload: { lat: 21.1167, lng: -101.6833 },
    });
    expect(okValRes.statusCode).toBe(200);
    expect(okValRes.json()).toMatchObject({
      outcome: 'ruta_disponible',
      etaSeconds: 2280,
      distanceMeters: 24600,
      snapDistanceMeters: 45,
      distCenterLat: 21.10421,
      distCenterLng: -101.62184,
    });
    expect(pool.incidents).toHaveLength(2);
    const validValidationId = okValRes.json().validationId as string;

    const today = getTodayInTimezone('America/Mexico_City');
    const baseOrderPayload = {
      erpFolio: 'REM-4821',
      probableDeliveryDate: today,
      customerName: 'Constructora del Bajío S.A.',
      deliveryAddressText: 'Blvd. Adolfo López Mateos 1420',
      contactPhone: '477 812 3490',
      deliveryWindowText: '08:00 a 14:00',
      notes: 'Portón lateral',
      lat: 21.1167,
      lng: -101.6833,
      validationId: validValidationId,
    };

    // Invalid form fields -> 400 VALIDATION_ERROR with fields
    const badFieldsRes = await app.inject({
      method: 'POST',
      url: '/api/v1/orders',
      cookies: { [SESSION_COOKIE_NAME]: seller1.cookie },
      payload: {
        ...baseOrderPayload,
        erpFolio: '   ',
        contactPhone: 'sin digitos',
      },
    });
    expect(badFieldsRes.statusCode).toBe(400);
    expect(badFieldsRes.json().code).toBe('VALIDATION_ERROR');
    expect(badFieldsRes.json().fields.erpFolio).toBeDefined();
    expect(badFieldsRes.json().fields.contactPhone).toBeDefined();

    // Past date in APP_TIMEZONE -> 400 VALIDATION_ERROR
    const pastDateRes = await app.inject({
      method: 'POST',
      url: '/api/v1/orders',
      cookies: { [SESSION_COOKIE_NAME]: seller1.cookie },
      payload: {
        ...baseOrderPayload,
        probableDeliveryDate: '2020-01-01',
      },
    });
    expect(pastDateRes.statusCode).toBe(400);
    expect(pastDateRes.json().code).toBe('VALIDATION_ERROR');
    expect(pastDateRes.json().fields.probableDeliveryDate).toBeDefined();

    // Non-existent validationId -> 422 VALIDATION_NOT_FOUND
    const missingValRes = await app.inject({
      method: 'POST',
      url: '/api/v1/orders',
      cookies: { [SESSION_COOKIE_NAME]: seller1.cookie },
      payload: {
        ...baseOrderPayload,
        validationId: '01950000-0000-7000-8000-000000000999',
      },
    });
    expect(missingValRes.statusCode).toBe(422);
    expect(missingValRes.json().code).toBe('VALIDATION_NOT_FOUND');

    // Foreign validationId -> 422 VALIDATION_NOT_FOUND
    const foreignValRes = await app.inject({
      method: 'POST',
      url: '/api/v1/orders',
      cookies: { [SESSION_COOKIE_NAME]: seller2.cookie },
      payload: baseOrderPayload,
    });
    expect(foreignValRes.statusCode).toBe(422);
    expect(foreignValRes.json().code).toBe('VALIDATION_NOT_FOUND');

    // Non-routable validationId -> 422 VALIDATION_NOT_ROUTABLE
    const nonRoutableRes = await app.inject({
      method: 'POST',
      url: '/api/v1/orders',
      cookies: { [SESSION_COOKIE_NAME]: seller1.cookie },
      payload: {
        ...baseOrderPayload,
        validationId: nonRoutableValidationId,
      },
    });
    expect(nonRoutableRes.statusCode).toBe(422);
    expect(nonRoutableRes.json().code).toBe('VALIDATION_NOT_ROUTABLE');

    // Coords mismatch > 1e-6 -> 422 VALIDATION_COORDS_MISMATCH
    const mismatchRes = await app.inject({
      method: 'POST',
      url: '/api/v1/orders',
      cookies: { [SESSION_COOKIE_NAME]: seller1.cookie },
      payload: {
        ...baseOrderPayload,
        lat: 21.116705,
      },
    });
    expect(mismatchRes.statusCode).toBe(422);
    expect(mismatchRes.json().code).toBe('VALIDATION_COORDS_MISMATCH');

    // Concurrent POST /api/v1/orders using the same validationId -> [201, 409 VALIDATION_ALREADY_USED]
    const [race1, race2] = await Promise.all([
      app.inject({
        method: 'POST',
        url: '/api/v1/orders',
        cookies: { [SESSION_COOKIE_NAME]: seller1.cookie },
        payload: baseOrderPayload,
      }),
      app.inject({
        method: 'POST',
        url: '/api/v1/orders',
        cookies: { [SESSION_COOKIE_NAME]: seller1.cookie },
        payload: baseOrderPayload,
      }),
    ]);

    expect([race1.statusCode, race2.statusCode].sort()).toEqual([201, 409]);
    const winner = race1.statusCode === 201 ? race1 : race2;
    const loser = race1.statusCode === 409 ? race1 : race2;
    expect(loser.json().code).toBe('VALIDATION_ALREADY_USED');
    expect(winner.json().order).toMatchObject({
      erpFolio: 'REM-4821',
      status: 'capturado',
      initialEtaSeconds: 2280,
      initialDistanceMeters: 24600,
      osrmSnapDistanceMeters: 45,
      createdBy: seller1.userId,
    });
    expect(pool.orders.size).toBe(1);
    expect(pool.customers.size).toBe(1);
    expect(pool.deliveryPoints.size).toBe(1);
    expect(pool.auditEvents).toHaveLength(1);
    expect(pool.auditEvents[0]?.event_type).toBe('created');

    // Distribution center changed after validation -> 422 VALIDATION_COORDS_MISMATCH
    const valBeforeCdMove = await app.inject({
      method: 'POST',
      url: '/api/v1/orders/validate-pin',
      cookies: { [SESSION_COOKIE_NAME]: seller1.cookie },
      payload: { lat: 21.1167, lng: -101.6833 },
    });
    const staleValId = valBeforeCdMove.json().validationId as string;

    await app.inject({
      method: 'PUT',
      url: '/api/v1/admin/company',
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      payload: {
        legalName: 'Materiales del Bajío SA',
        tradeName: 'Matriz Sur',
        addressText: 'Blvd Sur 99',
        distCenterLat: 21.08,
        distCenterLng: -101.65,
      },
    });

    const cdMovedRes = await app.inject({
      method: 'POST',
      url: '/api/v1/orders',
      cookies: { [SESSION_COOKIE_NAME]: seller1.cookie },
      payload: {
        ...baseOrderPayload,
        validationId: staleValId,
      },
    });
    expect(cdMovedRes.statusCode).toBe(422);
    expect(cdMovedRes.json().code).toBe('VALIDATION_COORDS_MISMATCH');

    await app.close();
  }, 20_000);
});
