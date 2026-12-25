import fp from 'fastify-plugin';
import { createHash, timingSafeEqual } from 'node:crypto';
import type { Pool } from 'pg';
import {
  AppError,
  ERROR_CODES,
  MOBILE_TOKEN_PREFIX,
  type AuthUser,
  type MobileDeviceStatus,
  type Role,
} from '@geokontrol/core';
import {
  SESSION_COOKIE_NAME,
  authenticateAndSlideSession,
  clearSessionCookie,
  peekSession,
  setSessionCookie,
  type AuthenticatedSession,
} from './session.js';

declare module 'fastify' {
  interface FastifyContextConfig {
    /**
     * `public` no pide credenciales, `session` usa la cookie y `internal` valida
     * `X-Internal-Token` contra `INTERNAL_API_TOKEN` (costura E05 → E02).
     * `session_peek` valida la cookie **sin** deslizarla ni reescribirla: es la
     * ruta del flujo en vivo, que no puede mantener viva una sesión (AD-33).
     * `device` valida `Authorization: Bearer gkm_...` contra
     * `mobile_device_credentials` (E03, AD-83) y nunca acepta cookie.
     */
    auth?: 'public' | 'session' | 'internal' | 'session_peek' | 'device';
    allowMustChangePassword?: boolean;
    roles?: readonly Role[];
  }

  interface MobileRequestDevice {
    id: string;
    alias: string;
    status: MobileDeviceStatus;
    publishedTripId: string | null;
    credentialId: string;
    clientId: string;
  }

  interface FastifyRequest {
    authUser: AuthUser | null;
    sessionId: string | null;
    /** Token crudo de la cookie, para revalidar el flujo sin *sliding*. */
    sessionToken: string | null;
    /** Teléfono autenticado por credencial Bearer (`auth: 'device'`). */
    mobileDevice: MobileRequestDevice | null;
    mobileCredentialId: string | null;
  }
}

export interface AuthPluginOptions {
  pool: Pool;
  cookieSecure: boolean;
  internalApiToken?: string;
}

/** Comparación en tiempo constante que tolera longitudes distintas. */
function sameToken(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export const authPlugin = fp<AuthPluginOptions>(async (fastify, options) => {
  fastify.decorateRequest('authUser', null);
  fastify.decorateRequest('sessionId', null);
  fastify.decorateRequest('sessionToken', null);
  fastify.decorateRequest('mobileDevice', null);
  fastify.decorateRequest('mobileCredentialId', null);

  fastify.addHook('onRequest', async (request, reply) => {
    const routeConfig = request.routeOptions.config;
    if (request.url === '/health' || routeConfig?.auth === 'public') {
      return;
    }

    if (routeConfig?.auth === 'device') {
      const header = request.headers.authorization;
      const raw = Array.isArray(header) ? header[0] : header;
      const match = typeof raw === 'string' ? /^Bearer\s+(.+)$/i.exec(raw.trim()) : null;
      const token = match?.[1]?.trim() ?? '';
      if (!token.startsWith(MOBILE_TOKEN_PREFIX)) {
        throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Credencial de dispositivo requerida.');
      }
      const tokenHash = createHash('sha256').update(token, 'utf8').digest();
      const result = await options.pool.query<{
        credential_id: string;
        client_id: string;
        revoked_at: Date | null;
        device_id: string;
        alias: string;
        status: MobileDeviceStatus;
        published_trip_id: string | null;
      }>(
        `SELECT c.id AS credential_id,
                c.client_id,
                c.revoked_at,
                d.id AS device_id,
                d.alias,
                d.status,
                d.published_trip_id
           FROM mobile_device_credentials c
           JOIN mobile_devices d ON d.id = c.mobile_device_id
          WHERE c.token_hash = $1`,
        [tokenHash],
      );
      const row = result.rows[0];
      if (!row) {
        throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Credencial de dispositivo inválida.');
      }
      if (row.revoked_at !== null || row.status !== 'vinculado') {
        throw new AppError(
          401,
          ERROR_CODES.MOBILE_DEVICE_REVOKED,
          'El teléfono fue revocado por el supervisor.',
        );
      }
      request.mobileDevice = {
        id: row.device_id,
        alias: row.alias,
        status: row.status,
        publishedTripId: row.published_trip_id,
        credentialId: row.credential_id,
        clientId: row.client_id,
      };
      request.mobileCredentialId = row.credential_id;
      return;
    }

    // Sin token configurado la costura queda cerrada: nunca abierta por olvido.
    if (routeConfig?.auth === 'internal') {
      const header = request.headers['x-internal-token'];
      const provided = Array.isArray(header) ? header[0] : header;
      const expected = options.internalApiToken;
      if (!expected || typeof provided !== 'string' || !sameToken(provided, expected)) {
        throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Token interno requerido.');
      }
      return;
    }

    const rawToken = request.cookies?.[SESSION_COOKIE_NAME];
    if (!rawToken) {
      throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Sesión no iniciada o expirada.');
    }

    let session: AuthenticatedSession;
    if (routeConfig?.auth === 'session_peek') {
      // El flujo valida sin *sliding* y sin reescribir la cookie: una conexión
      // abierta no extiende la sesión (AD-14, AD-33).
      const peeked = await peekSession(options.pool, rawToken);
      if (!('session' in peeked)) {
        // La cookie vencida se borra al conectar: el navegador no vuelve a
        // reintentar el flujo con una credencial muerta (E05-REQ-24).
        clearSessionCookie(reply, options.cookieSecure);
        throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Tu sesión expiró o fue revocada.');
      }
      session = peeked.session;
    } else {
      const slid = await authenticateAndSlideSession(options.pool, rawToken);
      if (!slid) {
        clearSessionCookie(reply, options.cookieSecure);
        throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Tu sesión expiró o fue revocada.');
      }
      setSessionCookie(reply, rawToken, slid.expiresAt, options.cookieSecure);
      session = slid;
    }

    request.authUser = session.user;
    request.sessionId = session.sessionId;
    request.sessionToken = rawToken;

    // Guarda única para ambas ramas: contraseña temporal obligatoria y roles.
    if (session.user.mustChangePassword && !routeConfig?.allowMustChangePassword) {
      throw new AppError(
        403,
        ERROR_CODES.PASSWORD_CHANGE_REQUIRED,
        'Debes cambiar tu contraseña temporal antes de continuar.',
      );
    }

    if (routeConfig?.roles && !routeConfig.roles.includes(session.user.role)) {
      throw new AppError(
        403,
        ERROR_CODES.FORBIDDEN,
        'No tienes permiso para acceder a este recurso.',
      );
    }
  });
});
