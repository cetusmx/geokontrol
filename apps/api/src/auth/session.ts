import crypto from 'node:crypto';
import type { FastifyReply } from 'fastify';
import type { AuthUser, Role, StreamSessionReason } from '@geokontrol/core';
import type { DbClient } from '../db.js';

export const SESSION_COOKIE_NAME = 'gk_session';
export const SLIDING_TTL_HOURS = 12;
export const ABSOLUTE_MAX_DAYS = 7;

export function generateSessionToken(): { rawToken: string; tokenHash: Buffer } {
  const rawToken = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashSessionToken(rawToken);
  return { rawToken, tokenHash };
}

export function hashSessionToken(rawToken: string): Buffer {
  return crypto.createHash('sha256').update(rawToken, 'utf8').digest();
}

export interface CreatedSession {
  rawToken: string;
  expiresAt: Date;
  maxExpiresAt: Date;
}

/**
 * Atomically creates a session only if the user is still `active` at commit time,
 * preventing session creation if the account was deactivated concurrently during `scrypt`.
 */
export async function createSession(db: DbClient, userId: string): Promise<CreatedSession | null> {
  const { rawToken, tokenHash } = generateSessionToken();

  const result = await db.query<{ expires_at: Date; max_expires_at: Date }>(
    `INSERT INTO sessions (
      user_id,
      token_hash,
      created_at,
      last_activity_at,
      expires_at,
      max_expires_at
    )
    SELECT
      u.id,
      $2,
      now(),
      now(),
      now() + ($3 || ' hours')::interval,
      now() + ($4 || ' days')::interval
    FROM users u
    WHERE u.id = $1 AND u.status = 'active'
    RETURNING expires_at, max_expires_at`,
    [userId, tokenHash, String(SLIDING_TTL_HOURS), String(ABSOLUTE_MAX_DAYS)],
  );

  const row = result.rows[0];
  if (!row) {
    return null;
  }

  return {
    rawToken,
    expiresAt: new Date(row.expires_at),
    maxExpiresAt: new Date(row.max_expires_at),
  };
}

export interface AuthenticatedSession {
  sessionId: string;
  user: AuthUser;
  expiresAt: Date;
}

/** Resultado de validar una sesión sin deslizarla (`AD-33`). */
export type PeekedSession =
  | { session: AuthenticatedSession }
  | { reason: StreamSessionReason };

interface SessionPeekRow {
  session_id: string;
  revoked_at: Date | null;
  expires_at: Date;
  max_expires_at: Date;
  user_id: string;
  username: string;
  full_name: string;
  role: Role;
  must_change_password: boolean;
  user_status: string;
}

/**
 * Valida la cookie **sin** extender la sesión y sin reescribir la cookie. Es la
 * lectura que usa el flujo abierto para revalidarse cada cinco minutos: un
 * flujo no mantiene viva una sesión (`AD-14`, `AD-33`).
 *
 * Devuelve el motivo del cierre para que el flujo pueda emitir `event: session`
 * con `revoked`, `expired` o `password_required` antes de cortar.
 */
export async function peekSession(
  db: DbClient,
  rawToken: string,
): Promise<PeekedSession> {
  if (!rawToken) {
    return { reason: 'expired' };
  }

  const tokenHash = hashSessionToken(rawToken);
  const result = await db.query<SessionPeekRow>(
    `SELECT s.id AS session_id,
            s.revoked_at,
            s.expires_at,
            s.max_expires_at,
            u.id AS user_id,
            u.username,
            u.full_name,
            u.role,
            u.must_change_password,
            u.status AS user_status
       FROM sessions s
       JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = $1`,
    [tokenHash],
  );

  const row = result.rows[0];
  if (!row) {
    return { reason: 'expired' };
  }
  if (row.revoked_at !== null || row.user_status !== 'active') {
    return { reason: 'revoked' };
  }

  const now = Date.now();
  if (
    new Date(row.expires_at).getTime() <= now ||
    new Date(row.max_expires_at).getTime() <= now
  ) {
    return { reason: 'expired' };
  }

  return {
    session: {
      sessionId: row.session_id,
      expiresAt: new Date(row.expires_at),
      user: {
        id: row.user_id,
        username: row.username,
        fullName: row.full_name,
        role: row.role,
        mustChangePassword: row.must_change_password,
      },
    },
  };
}

interface SessionLookupRow {
  session_id: string;
  expires_at: Date;
  user_id: string;
  username: string;
  full_name: string;
  role: Role;
  must_change_password: boolean;
}

/**
 * Validates the opaque session token and slides `expires_at` up to `max_expires_at`.
 */
export async function authenticateAndSlideSession(
  db: DbClient,
  rawToken: string,
): Promise<AuthenticatedSession | null> {
  if (!rawToken) {
    return null;
  }

  const tokenHash = hashSessionToken(rawToken);
  const result = await db.query<SessionLookupRow>(
    `WITH valid_session AS (
      SELECT s.id
      FROM sessions s
      JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = $1
        AND s.revoked_at IS NULL
        AND u.status = 'active'
        AND s.expires_at > now()
        AND s.max_expires_at > now()
    ),
    updated AS (
      UPDATE sessions s
      SET last_activity_at = now(),
          expires_at = LEAST(now() + ($2 || ' hours')::interval, s.max_expires_at)
      FROM valid_session vs
      WHERE s.id = vs.id
      RETURNING s.id, s.user_id, s.expires_at
    )
    SELECT
      up.id AS session_id,
      up.expires_at,
      u.id AS user_id,
      u.username,
      u.full_name,
      u.role,
      u.must_change_password
    FROM updated up
    JOIN users u ON u.id = up.user_id`,
    [tokenHash, String(SLIDING_TTL_HOURS)],
  );

  const row = result.rows[0];
  if (!row) {
    return null;
  }

  return {
    sessionId: row.session_id,
    expiresAt: new Date(row.expires_at),
    user: {
      id: row.user_id,
      username: row.username,
      fullName: row.full_name,
      role: row.role,
      mustChangePassword: row.must_change_password,
    },
  };
}

export async function revokeSessionById(
  db: DbClient,
  sessionId: string,
  reason: string,
): Promise<void> {
  await db.query(
    `UPDATE sessions
     SET revoked_at = now(), revoke_reason = $2
     WHERE id = $1 AND revoked_at IS NULL`,
    [sessionId, reason],
  );
}

export async function revokeAllUserSessions(
  db: DbClient,
  userId: string,
  reason: string,
  exceptSessionId?: string,
): Promise<void> {
  if (exceptSessionId) {
    await db.query(
      `UPDATE sessions
       SET revoked_at = now(), revoke_reason = $2
       WHERE user_id = $1 AND revoked_at IS NULL AND id <> $3`,
      [userId, reason, exceptSessionId],
    );
    return;
  }

  await db.query(
    `UPDATE sessions
     SET revoked_at = now(), revoke_reason = $2
     WHERE user_id = $1 AND revoked_at IS NULL`,
    [userId, reason],
  );
}

export function setSessionCookie(
  reply: FastifyReply,
  rawToken: string,
  expiresAt: Date,
  cookieSecure: boolean,
): void {
  reply.setCookie(SESSION_COOKIE_NAME, rawToken, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: cookieSecure,
    expires: expiresAt,
  });
}

export function clearSessionCookie(reply: FastifyReply, cookieSecure: boolean): void {
  reply.clearCookie(SESSION_COOKIE_NAME, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: cookieSecure,
  });
}
