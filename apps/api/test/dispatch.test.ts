import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { Pool } from 'pg';
import { getTodayInTimezone, type OrderStatus, type Role } from '@geokontrol/core';
import { buildApp } from '../src/app.js';
import { SESSION_COOKIE_NAME } from '../src/auth/session.js';
import { hashPassword } from '../src/auth/password.js';

const TZ = 'America/Mexico_City';
const TODAY = getTodayInTimezone(TZ);
const TOMORROW = getTodayInTimezone(TZ, new Date(Date.now() + 86_400_000));
const YESTERDAY = getTodayInTimezone(TZ, new Date(Date.now() - 86_400_000));

interface UserRecord {
  id: string;
  username: string;
  full_name: string;
  password_hash: string;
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
  revoke_reason: string | null;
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
  joint_delivery_group_id: string | null;
  status: OrderStatus;
  shipment_id: string | null;
  initial_eta_seconds: number;
  initial_distance_meters: number;
  created_at: Date;
}

interface ShipmentRecord {
  id: string;
  delivery_point_id: string | null;
  lat: string;
  lng: string;
  created_by: string;
  created_at: Date;
}

interface ReservationRecord {
  id: string;
  shipment_id: string;
  draft_id: string;
  supervisor_id: string;
  expires_at: Date;
  last_action_at: Date;
  released_at: Date | null;
  created_at: Date;
}

interface DispatchEventRecord {
  id: string;
  entity_type: 'shipment' | 'trip';
  entity_id: string;
  event_type: string;
  payload: Record<string, unknown>;
  author_id: string;
  created_at: Date;
}

/**
 * Doble de `Pool` en memoria por coincidencia de SQL, igual que las suites de
 * E01: serializa conexiones para que `withTransaction` funcione sin un
 * PostgreSQL real.
 */
function createDispatchPool() {
  const users = new Map<string, UserRecord>();
  const sessions = new Map<string, SessionRecord>();
  const orders = new Map<string, OrderRecord>();
  const shipments = new Map<string, ShipmentRecord>();
  const reservations = new Map<string, ReservationRecord>();
  const events: DispatchEventRecord[] = [];
  let company: { dist_center_lat: string | null; dist_center_lng: string | null } = {
    dist_center_lat: '21.104210',
    dist_center_lng: '-101.621840',
  };
  let txLock: Promise<void> = Promise.resolve();

  const runQuery = async (sql: string, params: unknown[] = []) => {
    const normalized = sql.replace(/\s+/g, ' ').trim();

    if (normalized === 'SELECT 1') {
      return { rows: [{ '?column?': 1 }], rowCount: 1 };
    }

    if (
      normalized.startsWith(
        'SELECT id, username, full_name, password_hash, role, status, must_change_password FROM users WHERE lower(username) = lower($1)',
      )
    ) {
      const target = String(params[0]).toLowerCase();
      const match = [...users.values()].find((u) => u.username === target);
      return { rows: match ? [match] : [], rowCount: match ? 1 : 0 };
    }

    if (normalized.startsWith('INSERT INTO sessions (')) {
      const userId = String(params[0]);
      const tokenHash = params[1] as Buffer;
      const user = users.get(userId);
      if (!user || user.status !== 'active') {
        return { rows: [], rowCount: 0 };
      }
      const now = new Date();
      const expiresAt = new Date(now.getTime() + 12 * 3600_000);
      const maxExpiresAt = new Date(now.getTime() + 7 * 86400_000);
      const session: SessionRecord = {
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
      sessions.set(session.id, session);
      return { rows: [{ expires_at: expiresAt, max_expires_at: maxExpiresAt }], rowCount: 1 };
    }

    if (normalized.startsWith('SELECT s.id AS session_id')) {
      const tokenHash = params[0] as Buffer;
      const session = [...sessions.values()].find((s) => s.token_hash.equals(tokenHash));
      if (!session) return { rows: [], rowCount: 0 };
      const user = users.get(session.user_id);
      if (!user) return { rows: [], rowCount: 0 };
      return {
        rows: [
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
        ],
        rowCount: 1,
      };
    }

    if (normalized.startsWith('UPDATE sessions SET last_activity_at = now(),')) {
      const session = sessions.get(String(params[0]));
      if (!session) return { rows: [], rowCount: 0 };
      const slidingHours = Number(params[1]);
      const now = new Date();
      session.last_activity_at = now;
      const slid = new Date(now.getTime() + slidingHours * 3600_000);
      session.expires_at = slid < session.max_expires_at ? slid : session.max_expires_at;
      return { rows: [{ expires_at: session.expires_at }], rowCount: 1 };
    }

    if (
      normalized.startsWith(
        'SELECT dist_center_lat, dist_center_lng FROM company_settings WHERE id = 1',
      )
    ) {
      return { rows: [company], rowCount: 1 };
    }
    if (
      normalized.startsWith(
        'SELECT id, delivery_lat, delivery_lng, delivery_point_id, created_at FROM orders WHERE shipment_id IS NULL AND status = ',
      )
    ) {
      const filterIds =
        normalized.includes('AND id = ANY($1::uuid[])') && Array.isArray(params[0])
          ? new Set(params[0] as string[])
          : null;
      const rows = [...orders.values()]
        .filter(
          (o) =>
            o.shipment_id === null &&
            o.status === 'capturado' &&
            (filterIds === null || filterIds.has(o.id)),
        )
        .sort((a, b) => a.created_at.getTime() - b.created_at.getTime() || a.id.localeCompare(b.id))
        .map((o) => ({
          id: o.id,
          delivery_lat: o.delivery_lat,
          delivery_lng: o.delivery_lng,
          delivery_point_id: o.delivery_point_id,
          created_at: o.created_at,
        }));
      return { rows, rowCount: rows.length };
    }

    if (
      normalized.startsWith(
        'INSERT INTO dispatch_shipments (delivery_point_id, lat, lng, created_by)',
      )
    ) {
      const lat = String(params[1]);
      const lng = String(params[2]);
      const existing = [...shipments.values()].find((s) => s.lat === lat && s.lng === lng);
      if (existing) {
        return { rows: [], rowCount: 0 };
      }
      const shipment: ShipmentRecord = {
        id: crypto.randomUUID(),
        delivery_point_id: (params[0] as string | null) ?? null,
        lat,
        lng,
        created_by: String(params[3]),
        created_at: new Date(),
      };
      shipments.set(shipment.id, shipment);
      return { rows: [{ id: shipment.id }], rowCount: 1 };
    }

    if (
      normalized.startsWith('SELECT id FROM dispatch_shipments WHERE lat = $1 AND lng = $2')
    ) {
      const lat = String(params[0]);
      const lng = String(params[1]);
      const match = [...shipments.values()].find((s) => s.lat === lat && s.lng === lng);
      return { rows: match ? [{ id: match.id }] : [], rowCount: match ? 1 : 0 };
    }

    if (
      normalized.startsWith(
        'UPDATE orders SET shipment_id = $1 WHERE id = ANY($2::uuid[]) AND shipment_id IS NULL',
      )
    ) {
      const shipmentId = String(params[0]);
      const ids = new Set(params[1] as string[]);
      let count = 0;
      for (const order of orders.values()) {
        if (ids.has(order.id) && order.shipment_id === null) {
          order.shipment_id = shipmentId;
          count += 1;
        }
      }
      return { rows: [], rowCount: count };
    }

    if (
      normalized.startsWith(
        'SELECT s.id, s.delivery_point_id, s.lat, s.lng, EXISTS (',
      )
    ) {
      const idFilter =
        normalized.includes('AND s.id = ANY($1::uuid[])') && Array.isArray(params[0])
          ? new Set(params[0] as string[])
          : null;
      const rows = [...shipments.values()]
        .filter((s) => (idFilter === null ? true : idFilter.has(s.id)))
        .filter((s) =>
          [...orders.values()].some((o) => o.shipment_id === s.id && o.status === 'capturado'),
        )
        .sort((a, b) => a.id.localeCompare(b.id))
        .map((s) => ({
          id: s.id,
          delivery_point_id: s.delivery_point_id,
          lat: s.lat,
          lng: s.lng,
          has_trip_orders: [...orders.values()].some(
            (o) =>
              o.shipment_id === s.id &&
              (o.status === 'asignado' || o.status === 'cancelacion_solicitada'),
          ),
        }));
      return { rows, rowCount: rows.length };
    }

    if (normalized.startsWith('SELECT o.id, o.shipment_id, o.erp_folio,')) {
      const ids = new Set(params[0] as string[]);
      const rows = [...orders.values()]
        .filter((o) => o.shipment_id !== null && ids.has(o.shipment_id) && o.status === 'capturado')
        .sort((a, b) => a.created_at.getTime() - b.created_at.getTime() || a.id.localeCompare(b.id))
        .map((o) => ({
          id: o.id,
          shipment_id: o.shipment_id!,
          erp_folio: o.erp_folio,
          customer_id: o.customer_id,
          customer_name_snapshot: o.customer_name_snapshot,
          delivery_address_snapshot: o.delivery_address_snapshot,
          delivery_lat: o.delivery_lat,
          delivery_lng: o.delivery_lng,
          contact_phone: o.contact_phone,
          delivery_window_text: o.delivery_window_text,
          joint_delivery_group_id: o.joint_delivery_group_id,
          probable_delivery_date: o.probable_delivery_date,
          status: o.status,
          initial_eta_seconds: o.initial_eta_seconds,
          initial_distance_meters: o.initial_distance_meters,
        }));
      return { rows, rowCount: rows.length };
    }

    if (normalized.startsWith('SELECT r.shipment_id, r.supervisor_id,')) {
      const ids = new Set(params[0] as string[]);
      const now = Date.now();
      const rows = [...reservations.values()]
        .filter(
          (r) =>
            ids.has(r.shipment_id) &&
            r.released_at === null &&
            r.expires_at.getTime() > now,
        )
        .map((r) => {
          const supervisor = users.get(r.supervisor_id);
          return {
            shipment_id: r.shipment_id,
            supervisor_id: r.supervisor_id,
            supervisor_name: supervisor?.full_name ?? '',
            draft_id: r.draft_id,
            created_at: r.created_at,
            expires_at: r.expires_at,
          };
        });
      return { rows, rowCount: rows.length };
    }

    if (normalized.startsWith('SELECT id, lat, lng FROM dispatch_shipments WHERE id = $1')) {
      const shipment = shipments.get(String(params[0]));
      return {
        rows: shipment ? [{ id: shipment.id, lat: shipment.lat, lng: shipment.lng }] : [],
        rowCount: shipment ? 1 : 0,
      };
    }

    if (
      normalized.startsWith(
        'SELECT id, delivery_point_id, lat, lng FROM dispatch_shipments WHERE id = ANY($1::uuid[]) FOR UPDATE',
      )
    ) {
      const ids = new Set(params[0] as string[]);
      const rows = [...shipments.values()]
        .filter((s) => ids.has(s.id))
        .map((s) => ({
          id: s.id,
          delivery_point_id: s.delivery_point_id,
          lat: s.lat,
          lng: s.lng,
        }));
      return { rows, rowCount: rows.length };
    }

    if (normalized.startsWith('SELECT shipment_id FROM dispatch_reservations')) {
      const ids = new Set(params[0] as string[]);
      const supervisorId = String(params[1]);
      const now = Date.now();
      const rows = [...reservations.values()]
        .filter(
          (r) =>
            ids.has(r.shipment_id) &&
            r.released_at === null &&
            r.expires_at.getTime() > now &&
            r.supervisor_id !== supervisorId,
        )
        .map((r) => ({ shipment_id: r.shipment_id }));
      return { rows, rowCount: rows.length };
    }

    if (
      normalized.startsWith(
        'SELECT id, shipment_id, status FROM orders WHERE shipment_id = ANY($1::uuid[]) FOR UPDATE',
      )
    ) {
      const ids = new Set(params[0] as string[]);
      const rows = [...orders.values()]
        .filter((o) => o.shipment_id !== null && ids.has(o.shipment_id))
        .map((o) => ({ id: o.id, shipment_id: o.shipment_id!, status: o.status }));
      return { rows, rowCount: rows.length };
    }

    if (normalized.startsWith('UPDATE orders SET shipment_id = $1 WHERE shipment_id = $2')) {
      const survivorId = String(params[0]);
      const absorbedId = String(params[1]);
      let count = 0;
      for (const order of orders.values()) {
        if (order.shipment_id === absorbedId) {
          order.shipment_id = survivorId;
          count += 1;
        }
      }
      return { rows: [], rowCount: count };
    }

    if (normalized.startsWith('DELETE FROM dispatch_shipments WHERE id = $1')) {
      const deleted = shipments.delete(String(params[0]));
      return { rows: [], rowCount: deleted ? 1 : 0 };
    }

    if (normalized.startsWith('INSERT INTO dispatch_events (')) {
      const record: DispatchEventRecord = {
        id: crypto.randomUUID(),
        entity_type: 'shipment',
        entity_id: String(params[0]),
        event_type: 'shipment_merged',
        payload: JSON.parse(String(params[1])),
        author_id: String(params[2]),
        created_at: new Date(),
      };
      events.push(record);
      return { rows: [{ id: record.id }], rowCount: 1 };
    }

    throw new Error(`Unhandled query in dispatch fake pool: ${normalized}`);
  };

  const pool = {
    users,
    sessions,
    orders,
    shipments,
    reservations,
    events,
    setCenter(lat: string | null, lng: string | null) {
      company = { dist_center_lat: lat, dist_center_lng: lng };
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
    users: Map<string, UserRecord>;
    orders: Map<string, OrderRecord>;
    shipments: Map<string, ShipmentRecord>;
    reservations: Map<string, ReservationRecord>;
    events: DispatchEventRecord[];
    setCenter: (lat: string | null, lng: string | null) => void;
  };
}

type DispatchPool = ReturnType<typeof createDispatchPool>;

function fixed(value: number): string {
  return value.toFixed(6);
}

let sequence = 0;

async function seedUser(
  pool: DispatchPool,
  options: { username: string; role: Role; fullName: string },
): Promise<UserRecord> {
  const record: UserRecord = {
    id: crypto.randomUUID(),
    username: options.username,
    full_name: options.fullName,
    password_hash: await hashPassword('DispatchPass123!'),
    role: options.role,
    status: 'active',
    must_change_password: false,
  };
  pool.users.set(record.id, record);
  return record;
}

function seedOrder(
  pool: DispatchPool,
  options: {
    erpFolio: string;
    customerId?: string;
    customerName?: string;
    lat: number;
    lng: number;
    probableDeliveryDate?: string;
    jointDeliveryGroupId?: string | null;
    status?: OrderStatus;
    etaSeconds?: number;
    distanceMeters?: number;
    createdAt?: Date;
  },
): OrderRecord {
  sequence += 1;
  const order: OrderRecord = {
    id: crypto.randomUUID(),
    erp_folio: options.erpFolio,
    probable_delivery_date: options.probableDeliveryDate ?? TODAY,
    customer_id: options.customerId ?? crypto.randomUUID(),
    customer_name_snapshot: options.customerName ?? `Cliente ${options.erpFolio}`,
    delivery_point_id: crypto.randomUUID(),
    delivery_address_snapshot: `Calle ${options.erpFolio} 100`,
    delivery_lat: fixed(options.lat),
    delivery_lng: fixed(options.lng),
    contact_phone: '477 123 4567',
    delivery_window_text: '09:00 a 14:00',
    joint_delivery_group_id: options.jointDeliveryGroupId ?? null,
    status: options.status ?? 'capturado',
    shipment_id: null,
    initial_eta_seconds: options.etaSeconds ?? 1800,
    initial_distance_meters: options.distanceMeters ?? 24600,
    created_at: options.createdAt ?? new Date(Date.now() + sequence * 1000),
  };
  pool.orders.set(order.id, order);
  return order;
}

async function login(app: Awaited<ReturnType<typeof buildApp>>, username: string): Promise<string> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    payload: { username, password: 'DispatchPass123!' },
  });
  expect(res.statusCode).toBe(200);
  const header = res.headers['set-cookie'];
  const list = Array.isArray(header) ? header : header ? [header] : [];
  const raw = list.find((item) => item.startsWith(`${SESSION_COOKIE_NAME}=`));
  if (!raw) throw new Error('gk_session cookie not found');
  return raw.split(';')[0]!.slice(`${SESSION_COOKIE_NAME}=`.length);
}

function findShipmentIdByOrder(pool: DispatchPool, orderId: string): string {  const order = pool.orders.get(orderId);
  if (!order || !order.shipment_id) {
    throw new Error(`Order ${orderId} was not materialized`);
  }
  return order.shipment_id;
}

function seedShipment(pool: DispatchPool, lat: number, lng: number): ShipmentRecord {
  const shipment: ShipmentRecord = {
    id: crypto.randomUUID(),
    delivery_point_id: null,
    lat: fixed(lat),
    lng: fixed(lng),
    created_by: [...pool.users.values()][0]!.id,
    created_at: new Date(),
  };
  pool.shipments.set(shipment.id, shipment);
  return shipment;
}

async function setupApp() {
  const pool = createDispatchPool();
  await seedUser(pool, { username: 's.despacho', role: 'supervisor', fullName: 'Ana Torres' });
  await seedUser(pool, { username: 'd.despacho', role: 'dueno', fullName: 'Dueño General' });
  await seedUser(pool, { username: 'v.despacho', role: 'vendedor', fullName: 'Vendedor Uno' });

  const osrmCalls: string[] = [];
  let osrmHandler: (url: string) => Promise<Response> = async () =>
    new Response(
      JSON.stringify({
        code: 'Ok',
        routes: [
          {
            duration: 1800,
            distance: 24600,
            geometry: {
              type: 'LineString',
              coordinates: [
                [-101.62184, 21.10421],
                [-101.65, 21.11],
                [-101.6833, 21.1167],
              ],
            },
          },
        ],
        waypoints: [{ distance: 8 }, { distance: 35 }],
      }),
      { status: 200 },
    );

  const app = await buildApp({
    pool,
    cookieSecure: false,
    appTimezone: TZ,
    osrm: {
      baseUrl: 'http://osrm:5000',
      originSnapRadiusM: 500,
      destSnapRadiusM: 2000,
      timeoutMs: 3000,
      fetch: (input) => {
        const url = String(input);
        osrmCalls.push(url);
        return osrmHandler(url);
      },
    },
  });

  const supervisorCookie = await login(app, 's.despacho');
  const duenoCookie = await login(app, 'd.despacho');
  const vendorCookie = await login(app, 'v.despacho');

  return {
    app,
    pool,
    osrmCalls,
    supervisorCookie,
    duenoCookie,
    vendorCookie,
    setOsrmHandler(handler: (url: string) => Promise<Response>) {
      osrmHandler = handler;
    },
  };
}

type Ctx = Awaited<ReturnType<typeof setupApp>>;

function listShipments(
  ctx: Ctx,
  cookie: string,
  query = '',
): Promise<{ statusCode: number; body: Record<string, unknown> }> {
  return ctx.app
    .inject({
      method: 'GET',
      url: `/api/v1/dispatch/shipments${query}`,
      cookies: { [SESSION_COOKIE_NAME]: cookie },
    })
    .then((res) => ({ statusCode: res.statusCode, body: res.json() }));
}

interface ShipmentBody {
  id: string;
  lat: number;
  lng: number;
  orderCount: number;
  customerCount: number;
  orderIds: string[];
  jointDelivery: boolean;
  earliestDeliveryDate: string;
  etaSeconds: number | null;
  distanceMeters: number | null;
  orders: Array<{ id: string; erpFolio: string; customerId: string; status: string }>;
  reservation: unknown;
  activeTrip: unknown;
}

interface ListBody {
  items: ShipmentBody[];
  overdue: ShipmentBody[];
  suggestedPairs: Array<{ aShipmentId: string; bShipmentId: string; distanceMeters: number }>;
  counts: { today: number; upcoming: number; overdue: number };
}

describe('E02-S1 consola de despacho: envíos por coordenada', () => {
  it('agrupa por coordenada, separa hoy/próximos/atrasados y propone el par a 30 m', async () => {
    const ctx = await setupApp();
    try {
      const a1 = seedOrder(ctx.pool, {
        erpFolio: 'F-1001',
        customerName: 'Materiales Pérez',
        lat: 21.1,
        lng: -101.6,
        etaSeconds: 1500,
        distanceMeters: 24000,
      });
      const a2 = seedOrder(ctx.pool, {
        erpFolio: 'F-1002',
        customerName: 'Ferretería El Roble',
        lat: 21.1,
        lng: -101.6,
        jointDeliveryGroupId: crypto.randomUUID(),
        etaSeconds: 1500,
        distanceMeters: 24000,
      });
      const b = seedOrder(ctx.pool, {
        erpFolio: 'F-1003',
        lat: 21.2,
        lng: -101.7,
        probableDeliveryDate: TODAY,
      });
      const future = seedOrder(ctx.pool, {
        erpFolio: 'F-1004',
        lat: 21.15,
        lng: -101.65,
        probableDeliveryDate: TOMORROW,
      });
      const late = seedOrder(ctx.pool, {
        erpFolio: 'F-1005',
        lat: 21.05,
        lng: -101.55,
        probableDeliveryDate: YESTERDAY,
      });
      const nearA = seedOrder(ctx.pool, {
        erpFolio: 'F-1006',
        lat: 21.3,
        lng: -101.8,
        etaSeconds: 2400,
        distanceMeters: 31000,
      });
      const nearB = seedOrder(ctx.pool, {
        erpFolio: 'F-1007',
        lat: 21.3002,
        lng: -101.8,
        etaSeconds: 2400,
        distanceMeters: 31000,
      });

      const res = await listShipments(ctx, ctx.supervisorCookie);
      expect(res.statusCode).toBe(200);
      const body = res.body as unknown as ListBody;

      expect(body.counts).toEqual({ today: 4, upcoming: 1, overdue: 1 });
      expect(body.items).toHaveLength(5);
      expect(body.items.map((item) => item.earliestDeliveryDate)).toEqual([
        TODAY,
        TODAY,
        TODAY,
        TODAY,
        TOMORROW,
      ]);
      expect(body.overdue).toHaveLength(1);
      expect(body.overdue[0]!.orderIds).toEqual([late.id]);

      const grouped = body.items.find((item) => item.orderIds.includes(a1.id))!;
      expect(grouped).toBeDefined();
      expect(grouped.orderCount).toBe(2);
      expect(grouped.customerCount).toBe(2);
      expect(grouped.orderIds).toEqual([a1.id, a2.id]);
      expect(grouped.jointDelivery).toBe(true);
      expect(grouped.earliestDeliveryDate).toBe(TODAY);
      expect(grouped.etaSeconds).toBe(1500);
      expect(grouped.distanceMeters).toBe(24000);
      expect(grouped.orders.map((order) => order.erpFolio)).toEqual(['F-1001', 'F-1002']);
      expect(grouped.reservation).toBeNull();
      expect(grouped.activeTrip).toBeNull();
      expect(grouped.lat).toBeCloseTo(21.1, 6);

      // Dos clientes en el mismo predio: un solo envío, nunca uno por cliente.
      const singleOrderShipment = body.items.find((item) => item.orderIds.includes(b.id))!;
      expect(singleOrderShipment.orderCount).toBe(1);
      expect(singleOrderShipment.customerCount).toBe(1);
      expect(singleOrderShipment.jointDelivery).toBe(false);
      expect(body.items.some((item) => item.orderIds.includes(future.id))).toBe(true);

      expect(body.suggestedPairs).toHaveLength(1);
      const pair = body.suggestedPairs[0]!;
      expect([pair.aShipmentId, pair.bShipmentId].sort()).toEqual(
        [
          findShipmentIdByOrder(ctx.pool, nearA.id),
          findShipmentIdByOrder(ctx.pool, nearB.id),
        ].sort(),
      );
      expect(pair.distanceMeters).toBeGreaterThan(0);
      expect(pair.distanceMeters).toBeLessThanOrEqual(30);

      // Nada se fusionó solo: cada pedido conserva su envío.
      expect(findShipmentIdByOrder(ctx.pool, nearA.id)).not.toBe(
        findShipmentIdByOrder(ctx.pool, nearB.id),
      );
    } finally {
      await ctx.app.close();
    }
  });

  it('materializa de forma idempotente y nunca crea envíos de pedidos cancelados', async () => {
    const ctx = await setupApp();
    try {
      const order = seedOrder(ctx.pool, { erpFolio: 'F-2001', lat: 21.12, lng: -101.62 });
      const cancelled = seedOrder(ctx.pool, {
        erpFolio: 'F-2002',
        lat: 21.4,
        lng: -101.9,
        status: 'cancelado',
      });

      const first = await listShipments(ctx, ctx.supervisorCookie);
      const firstBody = first.body as unknown as ListBody;
      expect(firstBody.items).toHaveLength(1);
      expect(ctx.pool.shipments.size).toBe(1);

      const second = await listShipments(ctx, ctx.supervisorCookie);
      const secondBody = second.body as unknown as ListBody;
      expect(secondBody.items).toHaveLength(1);
      expect(secondBody.items[0]!.id).toBe(firstBody.items[0]!.id);
      expect(ctx.pool.shipments.size).toBe(1);

      expect(ctx.pool.orders.get(order.id)!.shipment_id).toBe(firstBody.items[0]!.id);
      expect(ctx.pool.orders.get(cancelled.id)!.shipment_id).toBeNull();
      expect(
        [...ctx.pool.shipments.values()].some((shipment) => shipment.lat === fixed(21.4)),
      ).toBe(false);

      // `includeOverdue=false` omite el grupo pero conserva el conteo.
      seedOrder(ctx.pool, {
        erpFolio: 'F-2003',
        lat: 21.05,
        lng: -101.55,
        probableDeliveryDate: YESTERDAY,
      });
      const withoutOverdue = await listShipments(
        ctx,
        ctx.supervisorCookie,
        '?includeOverdue=false',
      );
      const withoutBody = withoutOverdue.body as unknown as ListBody;
      expect(withoutBody.overdue).toEqual([]);
      expect(withoutBody.counts.overdue).toBe(1);

      // `date` mueve el «hoy» de referencia.
      const shifted = await listShipments(ctx, ctx.supervisorCookie, `?date=${TOMORROW}`);
      const shiftedBody = shifted.body as unknown as ListBody;
      expect(shiftedBody.counts.today).toBe(0);
      expect(shiftedBody.counts.overdue).toBe(2);
      expect(shiftedBody.items).toEqual([]);
    } finally {
      await ctx.app.close();
    }
  });

  it('lista por la fecha pendiente más antigua: un envío atrasado manda sobre sus fechas de hoy', async () => {
    const ctx = await setupApp();
    try {
      const yesterdayOrder = seedOrder(ctx.pool, {
        erpFolio: 'F-2101',
        lat: 21.21,
        lng: -101.61,
        probableDeliveryDate: YESTERDAY,
      });
      const todayOrder = seedOrder(ctx.pool, {
        erpFolio: 'F-2102',
        lat: 21.21,
        lng: -101.61,
        probableDeliveryDate: TODAY,
      });

      const res = await listShipments(ctx, ctx.supervisorCookie);
      const body = res.body as unknown as ListBody;

      const overdueMatch = body.overdue.filter((item) =>
        item.orderIds.includes(yesterdayOrder.id),
      );
      expect(overdueMatch).toHaveLength(1);
      expect(overdueMatch[0]!.orderCount).toBe(2);
      expect(overdueMatch[0]!.earliestDeliveryDate).toBe(YESTERDAY);
      expect(overdueMatch[0]!.orders.map((order) => order.erpFolio)).toEqual([
        'F-2101',
        'F-2102',
      ]);
      // No se duplica en el listado del día: el atrasado manda.
      expect(body.items.some((item) => item.orderIds.includes(todayOrder.id))).toBe(false);
      expect(body.counts).toEqual({ today: 0, upcoming: 0, overdue: 1 });
    } finally {
      await ctx.app.close();
    }
  });

  it('no propone pares que apuntan a envíos fuera de la respuesta (includeOverdue=false)', async () => {
    const ctx = await setupApp();
    try {
      const todayOrder = seedOrder(ctx.pool, { erpFolio: 'F-2201', lat: 21.16, lng: -101.66 });
      const overdueOrder = seedOrder(ctx.pool, {
        erpFolio: 'F-2202',
        lat: 21.1602,
        lng: -101.66,
        probableDeliveryDate: YESTERDAY,
      });

      const full = await listShipments(ctx, ctx.supervisorCookie);
      const fullBody = full.body as unknown as ListBody;
      expect(fullBody.suggestedPairs).toHaveLength(1);
      expect(fullBody.overdue).toHaveLength(1);

      const todayOnly = await listShipments(ctx, ctx.supervisorCookie, '?includeOverdue=false');
      const todayBody = todayOnly.body as unknown as ListBody;
      expect(todayBody.overdue).toEqual([]);
      expect(todayBody.suggestedPairs).toEqual([]);
      expect(todayBody.items.map((item) => item.orderIds)).toEqual([[todayOrder.id]]);
      expect(findShipmentIdByOrder(ctx.pool, overdueOrder.id)).not.toBe(
        findShipmentIdByOrder(ctx.pool, todayOrder.id),
      );
    } finally {
      await ctx.app.close();
    }
  });

  it('lee con supervisor y dueño, y niega toda escritura al vendedor o al dueño', async () => {
    const ctx = await setupApp();
    try {
      const a = seedOrder(ctx.pool, { erpFolio: 'F-3001', lat: 21.1, lng: -101.6 });
      const b = seedOrder(ctx.pool, { erpFolio: 'F-3002', lat: 21.1001, lng: -101.6 });

      const denied = await listShipments(ctx, ctx.vendorCookie);
      expect(denied.statusCode).toBe(403);
      expect(denied.body.code).toBe('FORBIDDEN');

      const ownerRead = await listShipments(ctx, ctx.duenoCookie);
      expect(ownerRead.statusCode).toBe(200);

      const shipmentA = findShipmentIdByOrder(ctx.pool, a.id);
      const shipmentB = findShipmentIdByOrder(ctx.pool, b.id);

      const ownerMerge = await ctx.app.inject({
        method: 'POST',
        url: `/api/v1/dispatch/shipments/${shipmentA}/merge`,
        cookies: { [SESSION_COOKIE_NAME]: ctx.duenoCookie },
        payload: { targetShipmentId: shipmentB },
      });
      expect(ownerMerge.statusCode).toBe(403);
      expect(ownerMerge.json().code).toBe('FORBIDDEN');

      const vendorMerge = await ctx.app.inject({
        method: 'POST',
        url: `/api/v1/dispatch/shipments/${shipmentA}/merge`,
        cookies: { [SESSION_COOKIE_NAME]: ctx.vendorCookie },
        payload: { targetShipmentId: shipmentB },
      });
      expect(vendorMerge.statusCode).toBe(403);

      const joined = await ctx.app.inject({
        method: 'POST',
        url: `/api/v1/dispatch/shipments/${shipmentA}/merge`,
        cookies: { [SESSION_COOKIE_NAME]: ctx.supervisorCookie },
        payload: { targetShipmentId: shipmentB },
      });
      expect(joined.statusCode).toBe(200);
    } finally {
      await ctx.app.close();
    }
  });

  it('devuelve la ruta del centro al pin como vista previa efímera', async () => {
    const ctx = await setupApp();
    try {
      const order = seedOrder(ctx.pool, { erpFolio: 'F-4001', lat: 21.1, lng: -101.6 });
      await listShipments(ctx, ctx.supervisorCookie);
      const shipmentId = findShipmentIdByOrder(ctx.pool, order.id);

      const eventsBefore = ctx.pool.events.length;
      const ok = await ctx.app.inject({
        method: 'GET',
        url: `/api/v1/dispatch/shipments/${shipmentId}/route`,
        cookies: { [SESSION_COOKIE_NAME]: ctx.supervisorCookie },
      });
      expect(ok.statusCode).toBe(200);
      const okBody = ok.json();
      expect(okBody.outcome).toBe('ruta_disponible');
      expect(okBody.durationSeconds).toBe(1800);
      expect(okBody.distanceMeters).toBe(24600);
      expect(okBody.geometry).toHaveLength(3);
      expect(ctx.pool.events.length).toBe(eventsBefore);
      expect(ctx.osrmCalls.at(-1)).toContain('/route/v1/driving/');
      expect(ctx.osrmCalls.at(-1)).toContain('-101.62184,21.10421');
      expect(ctx.osrmCalls.at(-1)).toContain('-101.6,21.1');

      // OSRM caído: resultado nombrado y geometría nula, sin persistir nada.
      ctx.setOsrmHandler(async () => new Response('down', { status: 500 }));
      const down = await ctx.app.inject({
        method: 'GET',
        url: `/api/v1/dispatch/shipments/${shipmentId}/route`,
        cookies: { [SESSION_COOKIE_NAME]: ctx.supervisorCookie },
      });
      expect(down.statusCode).toBe(200);
      expect(down.json().outcome).toBe('ruteo_no_disponible');
      expect(down.json().geometry).toBeNull();
      expect(ctx.pool.events.length).toBe(eventsBefore);

      const missing = await ctx.app.inject({
        method: 'GET',
        url: `/api/v1/dispatch/shipments/${crypto.randomUUID()}/route`,
        cookies: { [SESSION_COOKIE_NAME]: ctx.supervisorCookie },
      });
      expect(missing.statusCode).toBe(404);
      expect(missing.json().code).toBe('SHIPMENT_NOT_FOUND');

      ctx.pool.setCenter?.(null, null);
      const unconfigured = await ctx.app.inject({
        method: 'GET',
        url: `/api/v1/dispatch/shipments/${shipmentId}/route`,
        cookies: { [SESSION_COOKIE_NAME]: ctx.supervisorCookie },
      });
      expect(unconfigured.statusCode).toBe(409);
      expect(unconfigured.json().code).toBe('DISTRIBUTION_CENTER_NOT_CONFIGURED');
    } finally {
      await ctx.app.close();
    }
  });

  it('fusiona dos envíos a 30 m: mueve los pedidos, elimina el sobrante y audita autor y hora', async () => {
    const ctx = await setupApp();
    try {
      const customerA = crypto.randomUUID();
      const customerB = crypto.randomUUID();
      const survivorOrder = seedOrder(ctx.pool, {
        erpFolio: 'F-5001',
        customerId: customerA,
        customerName: 'Materiales Pérez',
        lat: 21.1,
        lng: -101.6,
      });
      const absorbedOrder = seedOrder(ctx.pool, {
        erpFolio: 'F-5002',
        customerId: customerB,
        customerName: 'Constructora Vega',
        lat: 21.1001,
        lng: -101.6,
      });

      await listShipments(ctx, ctx.supervisorCookie);
      const survivorId = findShipmentIdByOrder(ctx.pool, survivorOrder.id);
      const absorbedId = findShipmentIdByOrder(ctx.pool, absorbedOrder.id);
      expect(survivorId).not.toBe(absorbedId);

      const res = await ctx.app.inject({
        method: 'POST',
        // Ids en mayúsculas: el backend los normaliza antes de comparar.
        url: `/api/v1/dispatch/shipments/${survivorId.toUpperCase()}/merge`,
        cookies: { [SESSION_COOKIE_NAME]: ctx.supervisorCookie },
        payload: { targetShipmentId: absorbedId.toUpperCase() },
      });
      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body.mergedShipmentIds).toEqual([absorbedId]);
      expect(body.shipment.id).toBe(survivorId);
      expect(body.shipment.orderCount).toBe(2);
      expect(body.shipment.customerCount).toBe(2);
      expect(body.shipment.orderIds.sort()).toEqual([survivorOrder.id, absorbedOrder.id].sort());
      // El segundo cliente queda listado aparte dentro del envío conservado.
      expect(body.shipment.orders.map((order: { customerId: string }) => order.customerId).sort()).toEqual(
        [customerA, customerB].sort(),
      );

      expect(ctx.pool.shipments.has(absorbedId)).toBe(false);
      expect(ctx.pool.orders.get(absorbedOrder.id)!.shipment_id).toBe(survivorId);

      expect(ctx.pool.events).toHaveLength(1);
      const event = ctx.pool.events[0]!;
      expect(event.event_type).toBe('shipment_merged');
      expect(event.entity_type).toBe('shipment');
      expect(event.entity_id).toBe(survivorId);
      expect(event.author_id).toBe(
        [...ctx.pool.users.values()].find((user) => user.username === 's.despacho')!.id,
      );
      expect(event.payload.absorbedShipmentId).toBe(absorbedId);
      expect(event.payload.movedOrderIds).toEqual([absorbedOrder.id]);
      expect(event.created_at).toBeInstanceOf(Date);

      const after = await listShipments(ctx, ctx.supervisorCookie);
      const afterBody = after.body as unknown as ListBody;
      expect(afterBody.items).toHaveLength(1);
      expect(afterBody.items[0]!.id).toBe(survivorId);
    } finally {
      await ctx.app.close();
    }
  });

  it('rechaza fusiones inválidas sin mover ningún pedido', async () => {
    const ctx = await setupApp();
    try {
      const near = seedOrder(ctx.pool, { erpFolio: 'F-6001', lat: 21.1, lng: -101.6 });
      const far = seedOrder(ctx.pool, { erpFolio: 'F-6002', lat: 21.2, lng: -101.7 });
      await listShipments(ctx, ctx.supervisorCookie);

      const nearId = findShipmentIdByOrder(ctx.pool, near.id);
      const farId = findShipmentIdByOrder(ctx.pool, far.id);

      const merge = (body: unknown, id = nearId) =>
        ctx.app.inject({
          method: 'POST',
          url: `/api/v1/dispatch/shipments/${id}/merge`,
          cookies: { [SESSION_COOKIE_NAME]: ctx.supervisorCookie },
          payload: body as Record<string, unknown>,
        });

      const selfMerge = await merge({ targetShipmentId: nearId });
      expect(selfMerge.statusCode).toBe(400);
      expect(selfMerge.json().code).toBe('VALIDATION_ERROR');

      const tooFar = await merge({ targetShipmentId: farId });
      expect(tooFar.statusCode).toBe(409);
      expect(tooFar.json().code).toBe('SHIPMENT_MERGE_TOO_FAR');
      expect(tooFar.json().fields.distanceMeters).toBeDefined();

      // 30.4 m se redondea a 30 para la UI, pero no pasa la validación exacta.
      const edge = seedOrder(ctx.pool, { erpFolio: 'F-6004', lat: 21.100273, lng: -101.6 });
      await listShipments(ctx, ctx.supervisorCookie);
      const edgeId = findShipmentIdByOrder(ctx.pool, edge.id);
      const edgeMerge = await merge({ targetShipmentId: edgeId });
      expect(edgeMerge.statusCode).toBe(409);
      expect(edgeMerge.json().code).toBe('SHIPMENT_MERGE_TOO_FAR');

      const missingTarget = await merge({ targetShipmentId: crypto.randomUUID() });
      expect(missingTarget.statusCode).toBe(404);
      expect(missingTarget.json().code).toBe('SHIPMENT_NOT_FOUND');

      // Reservado por otro supervisor.
      ctx.pool.reservations.set(crypto.randomUUID(), {
        id: crypto.randomUUID(),
        shipment_id: farId,
        draft_id: crypto.randomUUID(),
        supervisor_id: [...ctx.pool.users.values()].find((u) => u.username === 'd.despacho')!.id,
        expires_at: new Date(Date.now() + 600_000),
        last_action_at: new Date(),
        released_at: null,
        created_at: new Date(),
      });
      const reserved = await merge({ targetShipmentId: farId });
      expect(reserved.statusCode).toBe(409);
      expect(reserved.json().code).toBe('SHIPMENT_RESERVED');

      // Pedidos ya asignados a un viaje (envío a menos de 30 m del conservado).
      ctx.pool.reservations.clear();
      const tripShipment = seedShipment(ctx.pool, 21.1001, -101.6);
      const inTrip = seedOrder(ctx.pool, {
        erpFolio: 'F-6003',
        lat: 21.1001,
        lng: -101.6,
        status: 'asignado',
      });
      ctx.pool.orders.get(inTrip.id)!.shipment_id = tripShipment.id;
      const differentTrip = await merge({ targetShipmentId: tripShipment.id });
      expect(differentTrip.statusCode).toBe(409);
      expect(differentTrip.json().code).toBe('SHIPMENT_MERGE_DIFFERENT_TRIP');

      // Ningún pedido cambió de envío ni se escribió bitácora.
      expect(ctx.pool.orders.get(near.id)!.shipment_id).toBe(nearId);
      expect(ctx.pool.orders.get(far.id)!.shipment_id).toBe(farId);
      expect(ctx.pool.shipments.has(farId)).toBe(true);
      expect(ctx.pool.shipments.has(tripShipment.id)).toBe(true);
      expect(ctx.pool.events).toHaveLength(0);
      expect(ctx.pool.orders.get(inTrip.id)!.shipment_id).toBe(tripShipment.id);
    } finally {
      await ctx.app.close();
    }
  });
});
