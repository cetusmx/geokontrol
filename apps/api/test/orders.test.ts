import crypto from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Pool } from 'pg';
import {
  getTodayInTimezone,
  type BoardNoticeStatus,
  type BoardNoticeType,
  type OrderStatus,
  type OsrmOutcome,
  type Role,
  type UserStatus,
} from '@geokontrol/core';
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
  references_text: string | null;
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
  delivery_references_snapshot: string | null;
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

interface BoardNoticeRecord {
  id: string;
  order_id: string;
  notice_type: BoardNoticeType;
  status: BoardNoticeStatus;
  erp_folio_snapshot: string;
  customer_name_snapshot: string;
  reason: string | null;
  created_by: string;
  created_at: Date;
  resolved_by: string | null;
  resolved_at: Date | null;
}

function createOrdersInMemoryPool() {
  const users = new Map<string, UserRecord>();
  const sessions = new Map<string, SessionRecord>();
  const geofences: Array<{
    id: string;
    lat: string;
    lng: string;
    radius_m: number;
    created_by: string;
  }> = [];
  let company: CompanyRecord | null = null;
  const validations = new Map<string, ValidationRecord>();
  const incidents: IncidentRecord[] = [];
  const customers = new Map<string, CustomerRecord>();
  const deliveryPoints = new Map<string, DeliveryPointRecord>();
  const orders = new Map<string, OrderRecord>();
  const auditEvents: AuditRecord[] = [];
  const boardNotices = new Map<string, BoardNoticeRecord>();
  /** Viaje abierto/cerrado del pedido y pedidos con evento de entrega (guarda del vendedor). */
  const orderTrips = new Map<string, string>();
  const deliveryEvents = new Set<string>();
  let txLock: Promise<void> = Promise.resolve();

  const filterOrdersForList = (normalized: string, params: unknown[]) => {
    const tz = String(params[0]);
    const effectiveDate = String(params[1]);
    let idx = 2;
    let statusFilter: string | null = null;
    if (normalized.includes('AND status = $')) {
      statusFilter = String(params[idx++]);
    }
    let qLower: string | null = null;
    if (normalized.includes('erp_folio ILIKE')) {
      const escaped = String(params[idx++]);
      qLower = escaped.replace(/\\(.)/g, '$1').toLowerCase();
    }
    let cursorTs: Date | null = null;
    let cursorId: string | null = null;
    if (normalized.includes('(created_at, id) <')) {
      cursorTs = new Date(params[idx++] as Date | string);
      cursorId = String(params[idx++]);
    }

    return [...orders.values()]
      .filter((o) => {
        if (getTodayInTimezone(tz, o.created_at) !== effectiveDate) return false;
        if (statusFilter && o.status !== statusFilter) return false;
        if (
          qLower !== null &&
          !o.erp_folio.toLowerCase().includes(qLower) &&
          !o.customer_name_snapshot.toLowerCase().includes(qLower) &&
          !o.delivery_address_snapshot.toLowerCase().includes(qLower)
        ) {
          return false;
        }
        if (cursorTs && cursorId) {
          const ot = o.created_at.getTime();
          const ct = cursorTs.getTime();
          if (ot > ct || (ot === ct && o.id >= cursorId)) return false;
        }
        return true;
      })
      .sort((a, b) => b.created_at.getTime() - a.created_at.getTime() || b.id.localeCompare(a.id));
  };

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

    if (normalized.startsWith('SELECT s.id AS session_id')) {
      const tokenHash = params[0] as Buffer;
      const sess = [...sessions.values()].find((s) => s.token_hash.equals(tokenHash));
      if (!sess) return { rows: [], rowCount: 0 };
      const user = users.get(sess.user_id);
      if (!user) return { rows: [], rowCount: 0 };
      return {
        rows: [
          {
            session_id: sess.id,
            revoked_at: sess.revoked_at,
            expires_at: sess.expires_at,
            max_expires_at: sess.max_expires_at,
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
      const sess = sessions.get(String(params[0]));
      if (!sess) return { rows: [], rowCount: 0 };
      const slidingHours = Number(params[1]);
      const now = new Date();
      sess.last_activity_at = now;
      const slid = new Date(now.getTime() + slidingHours * 3600_000);
      sess.expires_at = slid < sess.max_expires_at ? slid : sess.max_expires_at;
      return { rows: [{ expires_at: sess.expires_at }], rowCount: 1 };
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

    // La siembra del corralón al guardar el centro (`REQ-02`): una sola fila,
    // sin pisar la existente.
    if (
      normalized.startsWith(
        `INSERT INTO geofences (kind, name, lat, lng, radius_m, created_by) SELECT 'corralon'`,
      )
    ) {
      if (geofences.length === 0) {
        geofences.push({
          id: crypto.randomUUID(),
          lat: Number(params[0]).toFixed(6),
          lng: Number(params[1]).toFixed(6),
          radius_m: 200,
          created_by: String(params[2]),
        });
      }
      return { rows: [], rowCount: 0 };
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

    if (normalized.startsWith('SELECT id, name, phone FROM customers WHERE normalized_name LIKE')) {
      const escapedNeedle = String(params[0]);
      const norm = String(params[1]);
      const limit = Number(params[2]);
      const unescapedNeedle = escapedNeedle.replace(/\\(.)/g, '$1');
      const trigrams = (s: string) => {
        const padded = `  ${s} `;
        const set = new Set<string>();
        for (let i = 0; i <= padded.length - 3; i += 1) {
          set.add(padded.slice(i, i + 3));
        }
        return set;
      };
      const sim = (a: string, b: string) => {
        const ta = trigrams(a);
        const tb = trigrams(b);
        let inter = 0;
        for (const t of ta) if (tb.has(t)) inter += 1;
        const union = ta.size + tb.size - inter;
        return union === 0 ? 0 : inter / union;
      };

      const matched = [...customers.values()]
        .filter((c) => c.normalized_name.includes(unescapedNeedle) || sim(c.normalized_name, norm) >= 0.3)
        .sort((a, b) => {
          const aPrefix = a.normalized_name.startsWith(unescapedNeedle) ? 1 : 0;
          const bPrefix = b.normalized_name.startsWith(unescapedNeedle) ? 1 : 0;
          if (bPrefix !== aPrefix) return bPrefix - aPrefix;
          const simDiff = sim(b.normalized_name, norm) - sim(a.normalized_name, norm);
          if (simDiff !== 0) return simDiff;
          return a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
        })
        .slice(0, limit)
        .map((c) => ({ id: c.id, name: c.name, phone: c.phone }));

      return { rows: matched, rowCount: matched.length };
    }

    if (normalized.startsWith('SELECT id, customer_id, address_text, references_text, lat, lng, last_verified_at, updated_at FROM delivery_points WHERE customer_id = ANY($1::uuid[])')) {
      const customerIds = new Set(params[0] as string[]);
      const matched = [...deliveryPoints.values()]
        .filter((dp) => customerIds.has(dp.customer_id))
        .sort((a, b) => {
          const vDiff = b.last_verified_at.getTime() - a.last_verified_at.getTime();
          if (vDiff !== 0) return vDiff;
          const uDiff = b.updated_at.getTime() - a.updated_at.getTime();
          if (uDiff !== 0) return uDiff;
          return a.id.localeCompare(b.id);
        });
      return { rows: matched, rowCount: matched.length };
    }

    if (normalized.startsWith('SELECT id, erp_folio, customer_id, delivery_point_id, delivery_address_snapshot, status, joint_delivery_group_id, created_at FROM orders WHERE customer_id = ANY($1::uuid[])')) {
      const customerIds = new Set(params[0] as string[]);
      const tz = String(params[1]);
      const today = getTodayInTimezone(tz, new Date());
      const matched = [...orders.values()]
        .filter(
          (o) =>
            customerIds.has(o.customer_id) &&
            (o.status === 'capturado' || o.status === 'asignado') &&
            getTodayInTimezone(tz, o.created_at) === today,
        )
        .sort((a, b) => b.created_at.getTime() - a.created_at.getTime() || a.id.localeCompare(b.id));
      return { rows: matched, rowCount: matched.length };
    }

    if (normalized.startsWith('SELECT id FROM customers WHERE id = $1')) {
      const customer = customers.get(String(params[0]));
      return { rows: customer ? [{ id: customer.id }] : [], rowCount: customer ? 1 : 0 };
    }

    if (normalized.startsWith('SELECT id, customer_id FROM delivery_points WHERE id = $1 FOR UPDATE')) {
      const dp = deliveryPoints.get(String(params[0]));
      return {
        rows: dp ? [{ id: dp.id, customer_id: dp.customer_id }] : [],
        rowCount: dp ? 1 : 0,
      };
    }

    if (normalized.startsWith('SELECT id, customer_id, delivery_point_id, status, joint_delivery_group_id,')) {
      const order = orders.get(String(params[0]));
      const tz = String(params[1]);
      if (!order) return { rows: [], rowCount: 0 };
      const isToday = getTodayInTimezone(tz, order.created_at) === getTodayInTimezone(tz, new Date());
      return {
        rows: [
          {
            id: order.id,
            customer_id: order.customer_id,
            delivery_point_id: order.delivery_point_id,
            status: order.status,
            joint_delivery_group_id: order.joint_delivery_group_id,
            is_today: isToday,
          },
        ],
        rowCount: 1,
      };
    }

    if (normalized.startsWith('UPDATE orders SET joint_delivery_group_id = uuidv7() WHERE id = $1')) {
      const order = orders.get(String(params[0]));
      if (!order) return { rows: [], rowCount: 0 };
      order.joint_delivery_group_id = crypto.randomUUID();
      return {
        rows: [{ joint_delivery_group_id: order.joint_delivery_group_id }],
        rowCount: 1,
      };
    }

    if (normalized.startsWith('UPDATE delivery_points SET address_text = $2, references_text = $3,')) {
      const dp = deliveryPoints.get(String(params[0]));
      if (!dp) return { rows: [], rowCount: 0 };
      const now = new Date();
      dp.address_text = String(params[1]);
      dp.references_text = (params[2] as string | null) ?? null;
      dp.lat = Number(params[3]).toFixed(6);
      dp.lng = Number(params[4]).toFixed(6);
      dp.last_verified_at = now;
      dp.updated_by = String(params[5]);
      dp.updated_at = now;
      return { rows: [dp], rowCount: 1 };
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
        references_text: (params[2] as string | null) ?? null,
        lat: Number(params[3]).toFixed(6),
        lng: Number(params[4]).toFixed(6),
        last_verified_at: now,
        created_by: String(params[5]),
        created_at: now,
        updated_by: String(params[5]),
        updated_at: now,
      };
      deliveryPoints.set(record.id, record);
      return { rows: [{ id: record.id }], rowCount: 1 };
    }

    if (normalized.startsWith('INSERT INTO orders (')) {
      const valId = String(params[17]);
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
        delivery_references_snapshot: (params[6] as string | null) ?? null,
        delivery_lat: Number(params[7]).toFixed(6),
        delivery_lng: Number(params[8]).toFixed(6),
        contact_phone: String(params[9]),
        delivery_window_text: String(params[10]),
        notes: (params[11] as string | null) ?? null,
        dist_center_lat: Number(params[12]).toFixed(6),
        dist_center_lng: Number(params[13]).toFixed(6),
        initial_eta_seconds: Number(params[14]),
        initial_distance_meters: Number(params[15]),
        osrm_snap_distance_meters: Number(params[16]),
        osrm_validation_id: valId,
        joint_delivery_group_id: (params[18] as string | null) ?? null,
        status: 'capturado',
        created_by: String(params[19]),
        created_at: now,
        updated_by: String(params[19]),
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

    if (normalized.startsWith('SELECT count(*)::int AS total FROM orders WHERE')) {
      const matched = filterOrdersForList(normalized, params);
      return { rows: [{ total: matched.length }], rowCount: 1 };
    }

    if (normalized.startsWith('SELECT id, created_at FROM orders WHERE id = $1')) {
      const order = orders.get(String(params[0]));
      return {
        rows: order ? [{ id: order.id, created_at: order.created_at }] : [],
        rowCount: order ? 1 : 0,
      };
    }

    if (
      normalized.startsWith(
        'SELECT id, erp_folio, probable_delivery_date::text AS probable_delivery_date, customer_id, customer_name_snapshot, delivery_address_snapshot, delivery_lat, delivery_lng, initial_eta_seconds, initial_distance_meters, joint_delivery_group_id, status, created_by, created_at, updated_at FROM orders WHERE',
      )
    ) {
      const limit = Number(params[params.length - 1]);
      const matched = filterOrdersForList(normalized, params).slice(0, limit);
      return { rows: matched, rowCount: matched.length };
    }

    if (
      normalized.startsWith(
        'SELECT id, erp_folio, probable_delivery_date::text AS probable_delivery_date, customer_id, customer_name_snapshot, delivery_point_id,',
      ) &&
      normalized.includes('FROM orders WHERE id = $1')
    ) {
      const order = orders.get(String(params[0]));
      return { rows: order ? [{ ...order }] : [], rowCount: order ? 1 : 0 };
    }

    if (
      normalized.startsWith(
        'SELECT id, order_id, event_type, payload, author_id, created_at FROM order_audit_events WHERE order_id = $1',
      )
    ) {
      const orderId = String(params[0]);
      const rows = auditEvents
        .filter((ev) => ev.order_id === orderId)
        .sort((a, b) => a.created_at.getTime() - b.created_at.getTime() || a.id.localeCompare(b.id));
      return { rows, rowCount: rows.length };
    }

    if (normalized.startsWith('UPDATE orders SET erp_folio = $2,')) {
      const order = orders.get(String(params[0]));
      if (!order) return { rows: [], rowCount: 0 };
      order.erp_folio = String(params[1]);
      order.probable_delivery_date = String(params[2]);
      order.customer_name_snapshot = String(params[3]);
      order.delivery_references_snapshot = (params[4] as string | null) ?? null;
      order.contact_phone = String(params[5]);
      order.delivery_window_text = String(params[6]);
      order.notes = (params[7] as string | null) ?? null;
      order.updated_by = String(params[8]);
      order.updated_at = new Date();
      return { rows: [order], rowCount: 1 };
    }

    if (normalized.startsWith('SELECT joint_delivery_group_id FROM orders WHERE id = $1')) {
      const order = orders.get(String(params[0]));
      return {
        rows: order ? [{ joint_delivery_group_id: order.joint_delivery_group_id }] : [],
        rowCount: order ? 1 : 0,
      };
    }

    if (
      normalized.startsWith(
        "SELECT id FROM orders WHERE joint_delivery_group_id = $1 AND status <> 'cancelado'",
      )
    ) {
      const groupId = String(params[0]);
      const rows = Array.from(orders.values())
        .filter((o) => o.joint_delivery_group_id === groupId && o.status !== 'cancelado')
        .sort((a, b) => a.id.localeCompare(b.id))
        .map((o) => ({ id: o.id }));
      return { rows, rowCount: rows.length };
    }

    if (normalized.startsWith('SELECT id FROM orders WHERE joint_delivery_group_id = $1')) {
      const groupId = String(params[0]);
      const rows = Array.from(orders.values())
        .filter((o) => o.joint_delivery_group_id === groupId)
        .sort((a, b) => a.id.localeCompare(b.id))
        .map((o) => ({ id: o.id }));
      return { rows, rowCount: rows.length };
    }

    if (
      normalized.startsWith('UPDATE orders SET joint_delivery_group_id = NULL, updated_at = now()')
    ) {
      const order = orders.get(String(params[0]));
      if (!order) return { rows: [], rowCount: 0 };
      order.joint_delivery_group_id = null;
      order.updated_at = new Date();
      return { rows: [], rowCount: 1 };
    }

    if (
      normalized.startsWith(
        "UPDATE orders SET status = 'cancelado', joint_delivery_group_id = NULL,",
      )
    ) {
      const order = orders.get(String(params[0]));
      if (!order) return { rows: [], rowCount: 0 };
      const now = new Date();
      order.status = 'cancelado';
      order.joint_delivery_group_id = null;
      order.cancelled_by = String(params[1]);
      order.cancelled_at = now;
      order.updated_by = String(params[1]);
      order.updated_at = now;
      return { rows: [order], rowCount: 1 };
    }

    if (
      normalized.startsWith(
        'SELECT ( SELECT t.status FROM trip_stop_orders tso JOIN trip_stops ts',
      )
    ) {
      const orderId = String(params[0]);
      return {
        rows: [
          {
            trip_status: orderTrips.get(orderId) ?? null,
            has_delivery_event: deliveryEvents.has(orderId),
          },
        ],
        rowCount: 1,
      };
    }

    if (normalized.startsWith("UPDATE orders SET status = 'cancelacion_solicitada',")) {
      const order = orders.get(String(params[0]));
      if (!order) return { rows: [], rowCount: 0 };
      order.status = 'cancelacion_solicitada';
      order.updated_by = String(params[1]);
      order.updated_at = new Date();
      return { rows: [order], rowCount: 1 };
    }

    if (normalized.startsWith('INSERT INTO order_board_notices (')) {
      const record: BoardNoticeRecord = {
        id: crypto.randomUUID(),
        order_id: String(params[0]),
        notice_type: params[1] as BoardNoticeType,
        status: params[2] as BoardNoticeStatus,
        erp_folio_snapshot: String(params[3]),
        customer_name_snapshot: String(params[4]),
        reason: (params[5] as string | null) ?? null,
        created_by: String(params[6]),
        created_at: new Date(),
        resolved_by: null,
        resolved_at: null,
      };
      boardNotices.set(record.id, record);
      return { rows: [record], rowCount: 1 };
    }

    if (normalized.startsWith('SELECT id, created_at FROM order_board_notices WHERE id = $1')) {
      const notice = boardNotices.get(String(params[0]));
      return {
        rows: notice ? [{ id: notice.id, created_at: notice.created_at }] : [],
        rowCount: notice ? 1 : 0,
      };
    }

    if (
      normalized.startsWith(
        'SELECT id, order_id, notice_type, status, erp_folio_snapshot, customer_name_snapshot, reason, created_by, created_at, resolved_by, resolved_at FROM order_board_notices',
      )
    ) {
      let idx = 0;
      let statusFilter: string | null = null;
      if (normalized.includes('status = $')) {
        statusFilter = String(params[idx++]);
      }
      let noticeTypeFilter: string | null = null;
      if (normalized.includes('notice_type = $')) {
        noticeTypeFilter = String(params[idx++]);
      }
      let sinceDate: Date | null = null;
      if (normalized.includes('created_at >= $')) {
        sinceDate = new Date(String(params[idx++]));
      }
      let cursorTs: Date | null = null;
      let cursorId: string | null = null;
      if (normalized.includes('(created_at, id) <')) {
        cursorTs = new Date(params[idx++] as Date | string);
        cursorId = String(params[idx++]);
      }
      const limit = Number(params[idx]);

      const rows = [...boardNotices.values()]
        .filter((n) => {
          if (statusFilter && n.status !== statusFilter) return false;
          if (noticeTypeFilter && n.notice_type !== noticeTypeFilter) return false;
          if (sinceDate && n.created_at < sinceDate) return false;
          if (cursorTs && cursorId) {
            const nt = n.created_at.getTime();
            const ct = cursorTs.getTime();
            if (nt > ct || (nt === ct && n.id >= cursorId)) return false;
          }
          return true;
        })
        .sort((a, b) => b.created_at.getTime() - a.created_at.getTime() || b.id.localeCompare(a.id))
        .slice(0, limit);

      return { rows, rowCount: rows.length };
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
    boardNotices,
    geofences,
    orderTrips,
    deliveryEvents,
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
    boardNotices: Map<string, BoardNoticeRecord>;
    geofences: typeof geofences;
    orderTrips: Map<string, string>;
    deliveryEvents: Set<string>;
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
          expect(String(url)).toContain(
            'overview=full&geometries=geojson&alternatives=false&steps=false&radiuses=500;2000',
          );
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
              routes: [
                {
                  duration: 2280,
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
    // El centro queda configurado y el corralón sembrado con él (`REQ-02`).
    expect(pool.geofences).toHaveLength(1);
    expect(pool.geofences[0]).toMatchObject({ radius_m: 200, lat: '21.104210' });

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
      routeGeometry: [
        { lat: 21.10421, lng: -101.62184 },
        { lat: 21.11, lng: -101.65 },
        { lat: 21.1167, lng: -101.6833 },
      ],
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

describe('Customer autocomplete, saved pin reuse, and joint delivery (E01-S3)', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  async function setupS3App() {
    const pool = createOrdersInMemoryPool();
    let routeDuration = 2280;
    let routeDistance = 24600;

    const app = await buildApp({
      pool,
      cookieSecure: false,
      appTimezone: 'America/Mexico_City',
      osrm: {
        baseUrl: 'http://osrm:5000',
        originSnapRadiusM: 500,
        destSnapRadiusM: 2000,
        timeoutMs: 3000,
        fetch: async () =>
          new Response(
            JSON.stringify({
              code: 'Ok',
              routes: [{ duration: routeDuration, distance: routeDistance }],
              waypoints: [{ distance: 10 }, { distance: 35 }],
            }),
            { status: 200 },
          ),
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

    const seller = await createLoggedInUser(app, adminCookie, 'c.mendoza', 'vendedor');
    const supervisor = await createLoggedInUser(app, adminCookie, 'l.ramirez', 'supervisor');

    const validatePin = async (lat: number, lng: number) => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/orders/validate-pin',
        cookies: { [SESSION_COOKIE_NAME]: seller.cookie },
        payload: { lat, lng },
      });
      expect(res.statusCode).toBe(200);
      return res.json().validationId as string;
    };

    return {
      pool,
      app,
      seller,
      supervisor,
      validatePin,
      setOsrmRoute: (duration: number, distance: number) => {
        routeDuration = duration;
        routeDistance = distance;
      },
    };
  }

  it('supports accent-insensitive customer search, role check, query validation, diacritics short-circuit, LIKE escaping, and APP_TIMEZONE day boundary', async () => {
    const { pool, app, seller, supervisor, validatePin } = await setupS3App();

    // Role isolation
    const forbidden = await app.inject({
      method: 'GET',
      url: '/api/v1/customers/search?q=Bajio',
      cookies: { [SESSION_COOKIE_NAME]: supervisor.cookie },
    });
    expect(forbidden.statusCode).toBe(403);
    expect(forbidden.json().code).toBe('FORBIDDEN');

    // Too short after trim -> 400 VALIDATION_ERROR
    const tooShort = await app.inject({
      method: 'GET',
      url: '/api/v1/customers/search?q=%20%20a%20',
      cookies: { [SESSION_COOKIE_NAME]: seller.cookie },
    });
    expect(tooShort.statusCode).toBe(400);
    expect(tooShort.json().code).toBe('VALIDATION_ERROR');

    // Only diacritics -> 200 []
    const onlyDiacritics = await app.inject({
      method: 'GET',
      url: `/api/v1/customers/search?q=${encodeURIComponent('\u0301\u0301')}`,
      cookies: { [SESSION_COOKIE_NAME]: seller.cookie },
    });
    expect(onlyDiacritics.statusCode).toBe(200);
    expect(onlyDiacritics.json()).toEqual({ items: [] });

    // Create customer & initial order at 2026-12-08T02:00:00Z (= 2026-12-07 20:00 MX)
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-08T02:00:00.000Z'));

    const val1 = await validatePin(21.1167, -101.6833);
    const todayMx = getTodayInTimezone('America/Mexico_City');
    expect(todayMx).toBe('2026-12-07');

    const create1 = await app.inject({
      method: 'POST',
      url: '/api/v1/orders',
      cookies: { [SESSION_COOKIE_NAME]: seller.cookie },
      payload: {
        erpFolio: 'REM-4809',
        probableDeliveryDate: todayMx,
        customerName: 'Constructora del Bajío S.A.',
        deliveryAddressText: 'Blvd. López Mateos 1420',
        contactPhone: '477 812 3490',
        deliveryWindowText: '08:00 a 14:00',
        lat: 21.1167,
        lng: -101.6833,
        validationId: val1,
      },
    });
    expect(create1.statusCode).toBe(201);
    const order1 = create1.json().order;

    // Create a second customer with 100% literal in name and a cancelled order today
    const val2 = await validatePin(21.12, -101.67);
    const create2 = await app.inject({
      method: 'POST',
      url: '/api/v1/orders',
      cookies: { [SESSION_COOKIE_NAME]: seller.cookie },
      payload: {
        erpFolio: 'REM-4810',
        probableDeliveryDate: todayMx,
        customerName: 'Materiales 100% Norte',
        deliveryAddressText: 'Av. Norte 100',
        contactPhone: '477 999 0000',
        deliveryWindowText: '09:00 a 12:00',
        lat: 21.12,
        lng: -101.67,
        validationId: val2,
      },
    });
    expect(create2.statusCode).toBe(201);
    const order2 = create2.json().order;
    pool.orders.get(order2.id)!.status = 'cancelado';

    // At 2026-12-08T03:00:00Z (= 2026-12-07 21:00 MX), order1 is STILL today in MX!
    vi.setSystemTime(new Date('2026-12-08T03:00:00.000Z'));
    const searchMxSameDay = await app.inject({
      method: 'GET',
      url: '/api/v1/customers/search?q=Bajio',
      cookies: { [SESSION_COOKIE_NAME]: seller.cookie },
    });
    expect(searchMxSameDay.statusCode).toBe(200);
    expect(searchMxSameDay.json().items).toHaveLength(1);
    expect(searchMxSameDay.json().items[0]).toMatchObject({
      id: order1.customerId,
      name: 'Constructora del Bajío S.A.',
      phone: '477 812 3490',
    });
    expect(searchMxSameDay.json().items[0].deliveryPoints).toHaveLength(1);
    expect(searchMxSameDay.json().items[0].activeTodayOrders).toHaveLength(1);
    expect(searchMxSameDay.json().items[0].activeTodayOrders[0].erpFolio).toBe('REM-4809');

    // Escaped LIKE wildcard '%' should only match 'Materiales 100% Norte'
    const wildcardSearch = await app.inject({
      method: 'GET',
      url: `/api/v1/customers/search?q=${encodeURIComponent('100%')}`,
      cookies: { [SESSION_COOKIE_NAME]: seller.cookie },
    });
    expect(wildcardSearch.statusCode).toBe(200);
    expect(wildcardSearch.json().items).toHaveLength(1);
    expect(wildcardSearch.json().items[0].name).toBe('Materiales 100% Norte');
    // Cancelled order is excluded from activeTodayOrders
    expect(wildcardSearch.json().items[0].activeTodayOrders).toEqual([]);

    // Next MX day (2026-12-08T07:00:00Z = 2026-12-08 01:00 MX): order1 is no longer today
    vi.setSystemTime(new Date('2026-12-08T07:00:00.000Z'));
    const searchNextDay = await app.inject({
      method: 'GET',
      url: '/api/v1/customers/search?q=Bajio',
      cookies: { [SESSION_COOKIE_NAME]: seller.cookie },
    });
    expect(searchNextDay.statusCode).toBe(200);
    expect(searchNextDay.json().items[0].activeTodayOrders).toEqual([]);

    await app.close();
  });

  it('reuses/updates delivery_points without mutating historical orders (INV-12), enforces mismatches, and manages joint delivery groups with FOR UPDATE concurrency', async () => {
    const { pool, app, seller, validatePin, setOsrmRoute } = await setupS3App();
    const todayMx = getTodayInTimezone('America/Mexico_City');

    // 1. Create customer A with initial order O1 at point P1
    const val1 = await validatePin(21.1167, -101.6833);
    const res1 = await app.inject({
      method: 'POST',
      url: '/api/v1/orders',
      cookies: { [SESSION_COOKIE_NAME]: seller.cookie },
      payload: {
        erpFolio: 'REM-1001',
        probableDeliveryDate: todayMx,
        customerName: 'Constructora Alpha',
        deliveryAddressText: 'Obra Original 100',
        deliveryReferencesText: 'Portón azul frente a Pemex',
        contactPhone: '477 111 2233',
        deliveryWindowText: '08:00 a 14:00',
        lat: 21.1167,
        lng: -101.6833,
        validationId: val1,
      },
    });
    expect(res1.statusCode).toBe(201);
    const order1 = res1.json().order;

    // Create customer B with order O_B at point P_B
    const valB = await validatePin(21.14, -101.65);
    const resB = await app.inject({
      method: 'POST',
      url: '/api/v1/orders',
      cookies: { [SESSION_COOKIE_NAME]: seller.cookie },
      payload: {
        erpFolio: 'REM-2001',
        probableDeliveryDate: todayMx,
        customerName: 'Ferretera Beta',
        deliveryAddressText: 'Av. Beta 200',
        contactPhone: '477 444 5566',
        deliveryWindowText: '10:00 a 16:00',
        lat: 21.14,
        lng: -101.65,
        validationId: valB,
      },
    });
    expect(resB.statusCode).toBe(201);
    const orderB = resB.json().order;

    // 2. Rejections for customerId / deliveryPointId
    const valErr = await validatePin(21.125, -101.69);

    const missingCustomerRes = await app.inject({
      method: 'POST',
      url: '/api/v1/orders',
      cookies: { [SESSION_COOKIE_NAME]: seller.cookie },
      payload: {
        erpFolio: 'REM-ERR1',
        probableDeliveryDate: todayMx,
        customerId: '01950000-0000-7000-8000-000000009999',
        customerName: 'Inexistente',
        deliveryAddressText: 'Dir',
        contactPhone: '4771234567',
        deliveryWindowText: '08:00',
        lat: 21.125,
        lng: -101.69,
        validationId: valErr,
      },
    });
    expect(missingCustomerRes.statusCode).toBe(422);
    expect(missingCustomerRes.json().code).toBe('VALIDATION_ERROR');

    const pointWithoutCustomerRes = await app.inject({
      method: 'POST',
      url: '/api/v1/orders',
      cookies: { [SESSION_COOKIE_NAME]: seller.cookie },
      payload: {
        erpFolio: 'REM-ERR2',
        probableDeliveryDate: todayMx,
        customerName: 'Constructora Alpha',
        deliveryPointId: order1.deliveryPointId,
        deliveryAddressText: 'Dir',
        contactPhone: '4771234567',
        deliveryWindowText: '08:00',
        lat: 21.125,
        lng: -101.69,
        validationId: valErr,
      },
    });
    expect(pointWithoutCustomerRes.statusCode).toBe(422);
    expect(pointWithoutCustomerRes.json().code).toBe('DELIVERY_POINT_CUSTOMER_MISMATCH');

    const foreignPointRes = await app.inject({
      method: 'POST',
      url: '/api/v1/orders',
      cookies: { [SESSION_COOKIE_NAME]: seller.cookie },
      payload: {
        erpFolio: 'REM-ERR3',
        probableDeliveryDate: todayMx,
        customerId: order1.customerId,
        customerName: 'Constructora Alpha',
        deliveryPointId: orderB.deliveryPointId,
        deliveryAddressText: 'Dir',
        contactPhone: '4771234567',
        deliveryWindowText: '08:00',
        lat: 21.125,
        lng: -101.69,
        validationId: valErr,
      },
    });
    expect(foreignPointRes.statusCode).toBe(422);
    expect(foreignPointRes.json().code).toBe('DELIVERY_POINT_CUSTOMER_MISMATCH');

    // 3. Existing customerId without deliveryPointId creates a 2nd delivery_point P2
    const resNewPoint = await app.inject({
      method: 'POST',
      url: '/api/v1/orders',
      cookies: { [SESSION_COOKIE_NAME]: seller.cookie },
      payload: {
        erpFolio: 'REM-1002',
        probableDeliveryDate: todayMx,
        customerId: order1.customerId,
        customerName: 'Constructora Alpha',
        deliveryAddressText: 'Sucursal Sur 500',
        contactPhone: '477 111 2233',
        deliveryWindowText: '09:00 a 13:00',
        lat: 21.125,
        lng: -101.69,
        validationId: valErr,
      },
    });
    expect(resNewPoint.statusCode).toBe(201);
    const order2 = resNewPoint.json().order;
    expect(order2.customerId).toBe(order1.customerId);
    expect(order2.deliveryPointId).not.toBe(order1.deliveryPointId);
    expect(pool.customers.size).toBe(2);
    expect(pool.deliveryPoints.size).toBe(3);

    // 4. Joint delivery rejections
    const valJointErr = await validatePin(21.118, -101.685);

    // Different deliveryPointId -> 422 JOINT_DELIVERY_DIFFERENT_POINT
    const diffPointJoint = await app.inject({
      method: 'POST',
      url: '/api/v1/orders',
      cookies: { [SESSION_COOKIE_NAME]: seller.cookie },
      payload: {
        erpFolio: 'REM-JERR1',
        probableDeliveryDate: todayMx,
        customerId: order1.customerId,
        customerName: 'Constructora Alpha',
        deliveryPointId: order2.deliveryPointId,
        deliveryAddressText: 'Sucursal Sur 500',
        contactPhone: '477 111 2233',
        deliveryWindowText: '09:00 a 13:00',
        lat: 21.118,
        lng: -101.685,
        validationId: valJointErr,
        jointDeliveryWithOrderId: order1.id,
      },
    });
    expect(diffPointJoint.statusCode).toBe(422);
    expect(diffPointJoint.json().code).toBe('JOINT_DELIVERY_DIFFERENT_POINT');

    // No deliveryPointId -> 422 JOINT_DELIVERY_DIFFERENT_POINT
    const noPointJoint = await app.inject({
      method: 'POST',
      url: '/api/v1/orders',
      cookies: { [SESSION_COOKIE_NAME]: seller.cookie },
      payload: {
        erpFolio: 'REM-JERR2',
        probableDeliveryDate: todayMx,
        customerId: order1.customerId,
        customerName: 'Constructora Alpha',
        deliveryAddressText: 'Otro',
        contactPhone: '477 111 2233',
        deliveryWindowText: '09:00 a 13:00',
        lat: 21.118,
        lng: -101.685,
        validationId: valJointErr,
        jointDeliveryWithOrderId: order1.id,
      },
    });
    expect(noPointJoint.statusCode).toBe(422);
    expect(noPointJoint.json().code).toBe('JOINT_DELIVERY_DIFFERENT_POINT');

    // Other customer -> 422 JOINT_DELIVERY_INELIGIBLE
    const otherCustJoint = await app.inject({
      method: 'POST',
      url: '/api/v1/orders',
      cookies: { [SESSION_COOKIE_NAME]: seller.cookie },
      payload: {
        erpFolio: 'REM-JERR3',
        probableDeliveryDate: todayMx,
        customerId: order1.customerId,
        customerName: 'Constructora Alpha',
        deliveryPointId: order1.deliveryPointId,
        deliveryAddressText: 'Obra Original 100',
        contactPhone: '477 111 2233',
        deliveryWindowText: '09:00 a 13:00',
        lat: 21.118,
        lng: -101.685,
        validationId: valJointErr,
        jointDeliveryWithOrderId: orderB.id,
      },
    });
    expect(otherCustJoint.statusCode).toBe(422);
    expect(otherCustJoint.json().code).toBe('JOINT_DELIVERY_INELIGIBLE');

    // Cancelled / cancelacion_solicitada / yesterday -> 422 JOINT_DELIVERY_INELIGIBLE
    pool.orders.get(order2.id)!.status = 'cancelacion_solicitada';
    const reqCancelJoint = await app.inject({
      method: 'POST',
      url: '/api/v1/orders',
      cookies: { [SESSION_COOKIE_NAME]: seller.cookie },
      payload: {
        erpFolio: 'REM-JERR4',
        probableDeliveryDate: todayMx,
        customerId: order1.customerId,
        customerName: 'Constructora Alpha',
        deliveryPointId: order2.deliveryPointId,
        deliveryAddressText: 'Sucursal Sur 500',
        contactPhone: '477 111 2233',
        deliveryWindowText: '09:00 a 13:00',
        lat: 21.118,
        lng: -101.685,
        validationId: valJointErr,
        jointDeliveryWithOrderId: order2.id,
      },
    });
    expect(reqCancelJoint.statusCode).toBe(422);
    expect(reqCancelJoint.json().code).toBe('JOINT_DELIVERY_INELIGIBLE');

    pool.orders.get(order2.id)!.status = 'capturado';
    pool.orders.get(order2.id)!.created_at = new Date(Date.now() - 48 * 3600_000);
    const yesterdayJoint = await app.inject({
      method: 'POST',
      url: '/api/v1/orders',
      cookies: { [SESSION_COOKIE_NAME]: seller.cookie },
      payload: {
        erpFolio: 'REM-JERR5',
        probableDeliveryDate: todayMx,
        customerId: order1.customerId,
        customerName: 'Constructora Alpha',
        deliveryPointId: order2.deliveryPointId,
        deliveryAddressText: 'Sucursal Sur 500',
        contactPhone: '477 111 2233',
        deliveryWindowText: '09:00 a 13:00',
        lat: 21.118,
        lng: -101.685,
        validationId: valJointErr,
        jointDeliveryWithOrderId: order2.id,
      },
    });
    expect(yesterdayJoint.statusCode).toBe(422);
    expect(yesterdayJoint.json().code).toBe('JOINT_DELIVERY_INELIGIBLE');

    // 5. Reuse P1 with moved pin + new address + joint delivery with order1!
    // Must update delivery_points P1, share joint_delivery_group_id, and NOT alter order1 snapshots (INV-12)
    setOsrmRoute(3120, 31400);
    const valJointMoveA = await validatePin(21.118, -101.685);
    const valJointMoveB = await validatePin(21.118, -101.685);

    const [jointA, jointB] = await Promise.all([
      app.inject({
        method: 'POST',
        url: '/api/v1/orders',
        cookies: { [SESSION_COOKIE_NAME]: seller.cookie },
        payload: {
          erpFolio: 'REM-1003',
          probableDeliveryDate: todayMx,
          customerId: order1.customerId,
          customerName: 'Constructora Alpha',
          deliveryPointId: order1.deliveryPointId,
          deliveryAddressText: 'Obra Original 100 (Portón 2)',
          deliveryReferencesText: 'Acceso por portón lateral sur',
          contactPhone: '477 111 2233',
          deliveryWindowText: '12:00 a 16:00',
          lat: 21.118,
          lng: -101.685,
          validationId: valJointMoveA,
          jointDeliveryWithOrderId: order1.id,
        },
      }),
      app.inject({
        method: 'POST',
        url: '/api/v1/orders',
        cookies: { [SESSION_COOKIE_NAME]: seller.cookie },
        payload: {
          erpFolio: 'REM-1004',
          probableDeliveryDate: todayMx,
          customerId: order1.customerId,
          customerName: 'Constructora Alpha',
          deliveryPointId: order1.deliveryPointId,
          deliveryAddressText: 'Obra Original 100 (Portón 2)',
          deliveryReferencesText: 'Acceso por portón lateral sur',
          contactPhone: '477 111 2233',
          deliveryWindowText: '12:00 a 16:00',
          lat: 21.118,
          lng: -101.685,
          validationId: valJointMoveB,
          jointDeliveryWithOrderId: order1.id,
        },
      }),
    ]);

    expect(jointA.statusCode).toBe(201);
    expect(jointB.statusCode).toBe(201);

    const groupA = jointA.json().order.jointDeliveryGroupId;
    const groupB = jointB.json().order.jointDeliveryGroupId;
    const targetAfter = pool.orders.get(order1.id)!;

    expect(groupA).toBeTruthy();
    expect(groupA).toBe(groupB);
    expect(targetAfter.joint_delivery_group_id).toBe(groupA);

    // INV-12: historical order1 snapshot and initial_eta_seconds remain untouched!
    expect(targetAfter.delivery_address_snapshot).toBe('Obra Original 100');
    expect(targetAfter.delivery_references_snapshot).toBe('Portón azul frente a Pemex');
    expect(Number(targetAfter.delivery_lat)).toBeCloseTo(21.1167, 6);
    expect(Number(targetAfter.delivery_lng)).toBeCloseTo(-101.6833, 6);
    expect(targetAfter.initial_eta_seconds).toBe(2280);

    // delivery_points P1 updated for future searches/sales!
    const updatedPoint = pool.deliveryPoints.get(order1.deliveryPointId)!;
    expect(updatedPoint.address_text).toBe('Obra Original 100 (Portón 2)');
    expect(updatedPoint.references_text).toBe('Acceso por portón lateral sur');
    expect(Number(updatedPoint.lat)).toBeCloseTo(21.118, 6);
    expect(Number(updatedPoint.lng)).toBeCloseTo(-101.685, 6);

    await app.close();
  });
});

describe('Orders listing, detail, PATCH, cancellation, and board-notices (E01-S4)', () => {
  async function setupS4App() {
    const pool = createOrdersInMemoryPool();
    const app = await buildApp({
      pool,
      cookieSecure: false,
      appTimezone: 'America/Mexico_City',
      osrm: {
        baseUrl: 'http://osrm:5000',
        originSnapRadiusM: 500,
        destSnapRadiusM: 2000,
        timeoutMs: 3000,
        fetch: async () =>
          new Response(
            JSON.stringify({
              code: 'Ok',
              routes: [{ duration: 2280, distance: 24600 }],
              waypoints: [{ distance: 10 }, { distance: 35 }],
            }),
            { status: 200 },
          ),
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

    const seller = await createLoggedInUser(app, adminCookie, 'c.mendoza', 'vendedor');
    const supervisor = await createLoggedInUser(app, adminCookie, 'l.ramirez', 'supervisor');
    const dueno = await createLoggedInUser(app, adminCookie, 'j.dueno', 'dueno');

    const createOrder = async (overrides: Partial<{
      erpFolio: string;
      customerName: string;
      deliveryAddressText: string;
      deliveryReferencesText: string | null;
      notes: string | null;
      jointDeliveryWithOrderId: string;
      customerId: string;
      deliveryPointId: string;
    }> = {}) => {
      const valRes = await app.inject({
        method: 'POST',
        url: '/api/v1/orders/validate-pin',
        cookies: { [SESSION_COOKIE_NAME]: seller.cookie },
        payload: { lat: 21.1167, lng: -101.6833 },
      });
      const validationId = valRes.json().validationId as string;

      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/orders',
        cookies: { [SESSION_COOKIE_NAME]: seller.cookie },
        payload: {
          erpFolio: overrides.erpFolio ?? 'REM-5001',
          probableDeliveryDate: getTodayInTimezone('America/Mexico_City'),
          ...(overrides.customerId ? { customerId: overrides.customerId } : {}),
          customerName: overrides.customerName ?? 'Constructora del Bajío S.A.',
          ...(overrides.deliveryPointId ? { deliveryPointId: overrides.deliveryPointId } : {}),
          deliveryAddressText: overrides.deliveryAddressText ?? 'Blvd. López Mateos 1420',
          deliveryReferencesText:
            overrides.deliveryReferencesText !== undefined
              ? overrides.deliveryReferencesText
              : 'Portón azul',
          contactPhone: '477 812 3490',
          deliveryWindowText: '08:00 a 14:00',
          notes: overrides.notes !== undefined ? overrides.notes : 'Nota inicial',
          lat: 21.1167,
          lng: -101.6833,
          validationId,
          ...(overrides.jointDeliveryWithOrderId
            ? { jointDeliveryWithOrderId: overrides.jointDeliveryWithOrderId }
            : {}),
        },
      });
      expect(res.statusCode).toBe(201);
      return res.json().order as Record<string, unknown> & {
        id: string;
        customerId: string;
        deliveryPointId: string;
      };
    };

    return { pool, app, adminCookie, seller, supervisor, dueno, createOrder };
  }

  it('lists orders by operational date with counts.total, cursor pagination, detail audit events, and role access', async () => {
    const { pool, app, adminCookie, seller, supervisor, dueno, createOrder } = await setupS4App();

    const o1 = await createOrder({ erpFolio: 'REM-1001', customerName: 'Cliente Uno 100%' });
    const o2 = await createOrder({ erpFolio: 'REM-1002', customerName: 'Cliente Dos' });
    const o3 = await createOrder({ erpFolio: 'FAC-1003', customerName: 'Cliente Tres' });

    // Deterministic timestamps for cursor ordering
    const baseTime = Date.now();
    pool.orders.get(o1.id)!.created_at = new Date(baseTime - 3000);
    pool.orders.get(o2.id)!.created_at = new Date(baseTime - 2000);
    pool.orders.get(o3.id)!.created_at = new Date(baseTime - 1000);

    // Role isolation: vendedor, supervisor, dueno -> 200; administrador -> 403
    for (const cookie of [seller.cookie, supervisor.cookie, dueno.cookie]) {
      const r = await app.inject({
        method: 'GET',
        url: '/api/v1/orders',
        cookies: { [SESSION_COOKIE_NAME]: cookie },
      });
      expect(r.statusCode).toBe(200);
    }
    const adminList = await app.inject({
      method: 'GET',
      url: '/api/v1/orders',
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
    });
    expect(adminList.statusCode).toBe(403);
    expect(adminList.json().code).toBe('FORBIDDEN');

    // Pagination keeps counts.total independent of limit & cursor
    const page1 = await app.inject({
      method: 'GET',
      url: '/api/v1/orders?limit=2',
      cookies: { [SESSION_COOKIE_NAME]: seller.cookie },
    });
    expect(page1.statusCode).toBe(200);
    expect(page1.json().counts.total).toBe(3);
    expect(page1.json().items).toHaveLength(2);
    expect(page1.json().items.map((x: { erpFolio: string }) => x.erpFolio)).toEqual([
      'FAC-1003',
      'REM-1002',
    ]);
    const nextCursor = page1.json().nextCursor as string;
    expect(nextCursor).toBeTruthy();

    const page2 = await app.inject({
      method: 'GET',
      url: `/api/v1/orders?limit=2&cursor=${nextCursor}`,
      cookies: { [SESSION_COOKIE_NAME]: seller.cookie },
    });
    expect(page2.statusCode).toBe(200);
    expect(page2.json().counts.total).toBe(3);
    expect(page2.json().items).toHaveLength(1);
    expect(page2.json().items[0].erpFolio).toBe('REM-1001');
    expect(page2.json().nextCursor).toBeNull();

    // Non-existent cursor returns empty items cleanly without 500
    const missingCursor = await app.inject({
      method: 'GET',
      url: '/api/v1/orders?cursor=01950000-0000-7000-8000-000000009999',
      cookies: { [SESSION_COOKIE_NAME]: seller.cookie },
    });
    expect(missingCursor.statusCode).toBe(200);
    expect(missingCursor.json()).toEqual({ items: [], counts: { total: 3 }, nextCursor: null });

    // Escaped LIKE search for '100%'
    const qRes = await app.inject({
      method: 'GET',
      url: `/api/v1/orders?q=${encodeURIComponent('100%')}`,
      cookies: { [SESSION_COOKIE_NAME]: seller.cookie },
    });
    expect(qRes.statusCode).toBe(200);
    expect(qRes.json().counts.total).toBe(1);
    expect(qRes.json().items[0].id).toBe(o1.id);

    // Order detail + 404
    const detailRes = await app.inject({
      method: 'GET',
      url: `/api/v1/orders/${o1.id}`,
      cookies: { [SESSION_COOKIE_NAME]: supervisor.cookie },
    });
    expect(detailRes.statusCode).toBe(200);
    expect(detailRes.json().order.id).toBe(o1.id);
    expect(detailRes.json().auditEvents).toHaveLength(1);
    expect(detailRes.json().auditEvents[0].eventType).toBe('created');

    const notFoundRes = await app.inject({
      method: 'GET',
      url: '/api/v1/orders/01950000-0000-7000-8000-000000009999',
      cookies: { [SESSION_COOKIE_NAME]: seller.cookie },
    });
    expect(notFoundRes.statusCode).toBe(404);
    expect(notFoundRes.json().code).toBe('ORDER_NOT_FOUND');

    await app.close();
  });

  it('enforces PATCH immutability before Zod strip, rejects {}, preserves omitted fields, and guards status', async () => {
    const { pool, app, adminCookie, seller, supervisor, dueno, createOrder } = await setupS4App();

    const order = await createOrder();
    const originalCustomerName = pool.customers.get(order.customerId)!.name;
    const originalPointRefs = pool.deliveryPoints.get(order.deliveryPointId)!.references_text;

    // Non-vendedor -> 403 FORBIDDEN
    for (const cookie of [supervisor.cookie, dueno.cookie, adminCookie]) {
      const r = await app.inject({
        method: 'PATCH',
        url: `/api/v1/orders/${order.id}`,
        cookies: { [SESSION_COOKIE_NAME]: cookie },
        payload: { erpFolio: 'NEW-1' },
      });
      expect(r.statusCode).toBe(403);
    }

    // Forbidden location keys rejected in preValidation BEFORE Zod strip/type checks
    for (const badPayload of [
      { addressText: 'Otra calle' },
      { lat: 'not-even-a-number', erpFolio: 'REM-X' },
      { lng: -101.5 },
      { deliveryAddressText: 'Calle falsa' },
      { deliveryLat: 21.2 },
      { deliveryLng: -101.2 },
      { deliveryPointId: 'not-a-uuid' },
    ]) {
      const locRes = await app.inject({
        method: 'PATCH',
        url: `/api/v1/orders/${order.id}`,
        cookies: { [SESSION_COOKIE_NAME]: seller.cookie },
        payload: badPayload,
      });
      expect(locRes.statusCode).toBe(400);
      expect(locRes.json().code).toBe('LOCATION_FIELDS_IMMUTABLE');
    }

    // Empty {} rejected with 400 EMPTY_PATCH_PAYLOAD and 0 new audit events
    const auditCountBefore = pool.auditEvents.length;
    const emptyRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/orders/${order.id}`,
      cookies: { [SESSION_COOKIE_NAME]: seller.cookie },
      payload: {},
    });
    expect(emptyRes.statusCode).toBe(400);
    expect(emptyRes.json().code).toBe('EMPTY_PATCH_PAYLOAD');
    expect(pool.auditEvents).toHaveLength(auditCountBefore);

    // Partial PATCH updates only specified fields, preserves omitted ones, does NOT mutate customers or delivery_points
    const patchRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/orders/${order.id}`,
      cookies: { [SESSION_COOKIE_NAME]: seller.cookie },
      payload: {
        customerName: 'Razón Social Corregida S.A.',
        deliveryReferencesText: 'Portón rojo actualizado',
        contactPhone: '477 000 9999',
      },
    });
    expect(patchRes.statusCode).toBe(200);
    expect(patchRes.json().order).toMatchObject({
      erpFolio: 'REM-5001',
      customerNameSnapshot: 'Razón Social Corregida S.A.',
      deliveryReferencesSnapshot: 'Portón rojo actualizado',
      contactPhone: '477 000 9999',
      deliveryWindowText: '08:00 a 14:00',
      notes: 'Nota inicial',
    });

    expect(pool.customers.get(order.customerId)!.name).toBe(originalCustomerName);
    expect(pool.deliveryPoints.get(order.deliveryPointId)!.references_text).toBe(originalPointRefs);
    expect(pool.auditEvents[pool.auditEvents.length - 1]?.event_type).toBe('edited');

    // Past probableDeliveryDate rejected when changed, allowed when untouched
    pool.orders.get(order.id)!.probable_delivery_date = '2020-01-01';
    const untouchedDatePatch = await app.inject({
      method: 'PATCH',
      url: `/api/v1/orders/${order.id}`,
      cookies: { [SESSION_COOKIE_NAME]: seller.cookie },
      payload: { notes: '   ' },
    });
    expect(untouchedDatePatch.statusCode).toBe(200);
    expect(untouchedDatePatch.json().order.notes).toBeNull();

    // No-op PATCH matching current values must not append an empty 'edited' audit event
    const auditCountBeforeNoop = pool.auditEvents.length;
    const noopPatch = await app.inject({
      method: 'PATCH',
      url: `/api/v1/orders/${order.id}`,
      cookies: { [SESSION_COOKIE_NAME]: seller.cookie },
      payload: { notes: null, erpFolio: 'REM-5001' },
    });
    expect(noopPatch.statusCode).toBe(200);
    expect(pool.auditEvents).toHaveLength(auditCountBeforeNoop);

    const changedPastDate = await app.inject({
      method: 'PATCH',
      url: `/api/v1/orders/${order.id}`,
      cookies: { [SESSION_COOKIE_NAME]: seller.cookie },
      payload: { probableDeliveryDate: '2021-05-01' },
    });
    expect(changedPastDate.statusCode).toBe(400);
    expect(changedPastDate.json().code).toBe('VALIDATION_ERROR');

    // Non-capturado -> 409 ORDER_NOT_EDITABLE_IN_STATUS
    for (const status of ['asignado', 'cancelacion_solicitada', 'cancelado'] as const) {
      pool.orders.get(order.id)!.status = status;
      const lockedRes = await app.inject({
        method: 'PATCH',
        url: `/api/v1/orders/${order.id}`,
        cookies: { [SESSION_COOKIE_NAME]: seller.cookie },
        payload: { erpFolio: 'REM-LOCKED' },
      });
      expect(lockedRes.statusCode).toBe(409);
      expect(lockedRes.json().code).toBe('ORDER_NOT_EDITABLE_IN_STATUS');
    }

    await app.close();
  });

  it('handles direct cancel, request-cancellation, omitted body, joint_delivery_group_id cleanup, and board-notices', async () => {
    const { pool, app, adminCookie, seller, supervisor, dueno, createOrder } = await setupS4App();

    const o1 = await createOrder({ erpFolio: 'REM-C1' });
    const o2 = await createOrder({
      erpFolio: 'REM-C2',
      customerId: o1.customerId,
      deliveryPointId: o1.deliveryPointId,
      jointDeliveryWithOrderId: o1.id,
    });
    const o3 = await createOrder({ erpFolio: 'REM-REQ' });

    // Omitted body on /cancel in capturado clears joint_delivery_group_id and emits info notice
    const cancelO1 = await app.inject({
      method: 'POST',
      url: `/api/v1/orders/${o1.id}/cancel`,
      cookies: { [SESSION_COOKIE_NAME]: seller.cookie },
    });
    expect(cancelO1.statusCode).toBe(200);
    expect(cancelO1.json().order.status).toBe('cancelado');
    expect(cancelO1.json().order.jointDeliveryGroupId).toBeNull();
    expect(cancelO1.json().order.cancelledBy).toBe(seller.userId);
    expect(cancelO1.json().order.cancelledAt).toBeTruthy();
    // Singleton partner surviving cancellation also clears its orphaned joint_delivery_group_id
    expect(pool.orders.get(o2.id)!.joint_delivery_group_id).toBeNull();

    // When 3 orders share a group and 1 cancels, the remaining 2 keep the group ID
    const g1 = await createOrder({ erpFolio: 'REM-G1' });
    const g2 = await createOrder({
      erpFolio: 'REM-G2',
      customerId: g1.customerId,
      deliveryPointId: g1.deliveryPointId,
      jointDeliveryWithOrderId: g1.id,
    });
    const g3 = await createOrder({
      erpFolio: 'REM-G3',
      customerId: g1.customerId,
      deliveryPointId: g1.deliveryPointId,
      jointDeliveryWithOrderId: g1.id,
    });
    const cancelG1 = await app.inject({
      method: 'POST',
      url: `/api/v1/orders/${g1.id}/cancel`,
      cookies: { [SESSION_COOKIE_NAME]: seller.cookie },
    });
    expect(cancelG1.statusCode).toBe(200);
    expect(pool.orders.get(g2.id)!.joint_delivery_group_id).toBeTruthy();
    expect(pool.orders.get(g2.id)!.joint_delivery_group_id).toBe(
      pool.orders.get(g3.id)!.joint_delivery_group_id,
    );

    // Cancel already cancelado -> 409 ORDER_NOT_CANCELLABLE_IN_STATUS
    const cancelAgain = await app.inject({
      method: 'POST',
      url: `/api/v1/orders/${o1.id}/cancel`,
      cookies: { [SESSION_COOKIE_NAME]: seller.cookie },
      payload: { reason: 'duplicado' },
    });
    expect(cancelAgain.statusCode).toBe(409);
    expect(cancelAgain.json().code).toBe('ORDER_NOT_CANCELLABLE_IN_STATUS');

    // Request-cancellation on capturado -> 409 ORDER_NOT_ASSIGNED_FOR_REQUEST
    const reqOnCapturado = await app.inject({
      method: 'POST',
      url: `/api/v1/orders/${o2.id}/request-cancellation`,
      cookies: { [SESSION_COOKIE_NAME]: seller.cookie },
      payload: {},
    });
    expect(reqOnCapturado.statusCode).toBe(409);
    expect(reqOnCapturado.json().code).toBe('ORDER_NOT_ASSIGNED_FOR_REQUEST');

    // Mark o3 as asignado in an open trip -> direct cancel fails with ORDER_ALREADY_ASSIGNED; request-cancellation succeeds
    pool.orders.get(o3.id)!.status = 'asignado';
    pool.orderTrips.set(o3.id, 'en_curso');
    pool.orders.get(o3.id)!.joint_delivery_group_id = '01950000-0000-7000-8000-000000007777';

    const directOnAssigned = await app.inject({
      method: 'POST',
      url: `/api/v1/orders/${o3.id}/cancel`,
      cookies: { [SESSION_COOKIE_NAME]: seller.cookie },
      payload: { reason: 'Cliente canceló' },
    });
    expect(directOnAssigned.statusCode).toBe(409);
    expect(directOnAssigned.json().code).toBe('ORDER_ALREADY_ASSIGNED');

    const reqCancel = await app.inject({
      method: 'POST',
      url: `/api/v1/orders/${o3.id}/request-cancellation`,
      cookies: { [SESSION_COOKIE_NAME]: seller.cookie },
      payload: { reason: 'Cliente ya no recibe material' },
    });
    expect(reqCancel.statusCode).toBe(200);
    expect(reqCancel.json().order.status).toBe('cancelacion_solicitada');
    expect(reqCancel.json().order.cancelledBy).toBeNull();
    expect(reqCancel.json().order.cancelledAt).toBeNull();
    expect(reqCancel.json().order.jointDeliveryGroupId).toBe(
      '01950000-0000-7000-8000-000000007777',
    );

    // board-notices role isolation: vendedor & admin -> 403; supervisor & dueno -> 200
    for (const cookie of [seller.cookie, adminCookie]) {
      const r = await app.inject({
        method: 'GET',
        url: '/api/v1/board-notices',
        cookies: { [SESSION_COOKIE_NAME]: cookie },
      });
      expect(r.statusCode).toBe(403);
      expect(r.json().code).toBe('FORBIDDEN');
    }

    const noticesSup = await app.inject({
      method: 'GET',
      url: '/api/v1/board-notices?status=pending',
      cookies: { [SESSION_COOKIE_NAME]: supervisor.cookie },
    });
    expect(noticesSup.statusCode).toBe(200);
    expect(noticesSup.json().items).toHaveLength(1);
    expect(noticesSup.json().items[0]).toMatchObject({
      orderId: o3.id,
      noticeType: 'cancellation_requested',
      status: 'pending',
      reason: 'Cliente ya no recibe material',
    });

    const noticesDueno = await app.inject({
      method: 'GET',
      url: '/api/v1/board-notices?limit=1',
      cookies: { [SESSION_COOKIE_NAME]: dueno.cookie },
    });
    expect(noticesDueno.statusCode).toBe(200);
    expect(noticesDueno.json().items).toHaveLength(1);
    expect(noticesDueno.json().nextCursor).toBeTruthy();

    // Invalid since -> 400; missing cursor -> empty items; ack endpoint not implemented (404)
    const badSince = await app.inject({
      method: 'GET',
      url: '/api/v1/board-notices?since=2026-12-08',
      cookies: { [SESSION_COOKIE_NAME]: supervisor.cookie },
    });
    expect(badSince.statusCode).toBe(400);

    const missingNoticeCursor = await app.inject({
      method: 'GET',
      url: '/api/v1/board-notices?cursor=01950000-0000-7000-8000-000000009999',
      cookies: { [SESSION_COOKIE_NAME]: supervisor.cookie },
    });
    expect(missingNoticeCursor.statusCode).toBe(200);
    expect(missingNoticeCursor.json()).toEqual({ items: [], nextCursor: null });

    const ackUnimplemented = await app.inject({
      method: 'POST',
      url: `/api/v1/board-notices/${noticesSup.json().items[0].id}/ack`,
      cookies: { [SESSION_COOKIE_NAME]: supervisor.cookie },
    });
    expect(ackUnimplemented.statusCode).toBe(404);

    await app.close();
  });

  it('guarda la solicitud de cancelación: viaje cerrado/cancelado o pedido entregado responden 409 sin aviso (GUARD)', async () => {
    const { pool, app, seller, createOrder } = await setupS4App();
    const closedOrder = await createOrder({ erpFolio: 'GUARD-CLOSED' });
    const cancelledOrder = await createOrder({ erpFolio: 'GUARD-CANCELLED' });
    const deliveredOrder = await createOrder({ erpFolio: 'GUARD-DELIVERED' });
    const tripMissing = await createOrder({ erpFolio: 'GUARD-NO-TRIP' });

    for (const order of [closedOrder, cancelledOrder, deliveredOrder, tripMissing]) {
      pool.orders.get(order.id)!.status = 'asignado';
    }
    pool.orderTrips.set(closedOrder.id, 'cerrado');
    pool.orderTrips.set(cancelledOrder.id, 'cancelado');
    pool.orderTrips.set(deliveredOrder.id, 'en_curso');
    pool.deliveryEvents.add(deliveredOrder.id);

    for (const order of [closedOrder, cancelledOrder, deliveredOrder, tripMissing]) {
      const res = await app.inject({
        method: 'POST',
        url: `/api/v1/orders/${order.id}/request-cancellation`,
        cookies: { [SESSION_COOKIE_NAME]: seller.cookie },
        payload: { reason: 'Intento fuera de guarda' },
      });
      expect(res.statusCode).toBe(409);
      expect(res.json().code).toBe('ORDER_CANCELLATION_TRIP_NOT_OPEN');
      expect(pool.orders.get(order.id)!.status).toBe('asignado');
    }

    expect(pool.boardNotices.size).toBe(0);
    expect(
      pool.auditEvents.filter((event) => event.event_type === 'cancellation_requested'),
    ).toHaveLength(0);

    await app.close();
  });
});
