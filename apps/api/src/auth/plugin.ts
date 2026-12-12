import fp from 'fastify-plugin';
import { timingSafeEqual } from 'node:crypto';
import type { Pool } from 'pg';
import { AppError, ERROR_CODES, type AuthUser, type Role } from '@geokontrol/core';
import {
  SESSION_COOKIE_NAME,
  authenticateAndSlideSession,
  clearSessionCookie,
  peekSession,
  setSessionCookie,
} from './session.js';

declare module 'fastify' {
  interface FastifyContextConfig {
    /**
     * `public` no pide credenciales, `session` usa la cookie y `internal` valida
     * `X-Internal-Token` contra `INTERNAL_API_TOKEN` (costura E05 → E02).
     * `session_peek` valida la cookie **sin** deslizarla ni reescribirla: es la
     * ruta del flujo en vivo, que no puede mantener viva una sesión (AD-33).
     */
    auth?: 'public' | 'session' | 'internal' | 'session_peek';
    allowMustChangePassword?: boolean;
    roles?: readonly Role[];
  }

  interface FastifyRequest {
    authUser: AuthUser | null;
    sessionId: string | null;
    /** Token crudo de la cookie, para revalidar el flujo sin *sliding*. */
    sessionToken: string | null;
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

  fastify.addHook('onRequest', async (request, reply) => {
    const routeConfig = request.routeOptions.config;
    if (request.url === '/health' || routeConfig?.auth === 'public') {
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

    // El flujo valida sin *sliding* y sin reescribir la cookie: una conexión
    // abierta no extiende la sesión (AD-14, AD-33).
    if (routeConfig?.auth === 'session_peek') {
      const peeked = await peekSession(options.pool, rawToken);
      if (!('session' in peeked)) {
        // La cookie vencida se borra al conectar: el navegador no vuelve a
        // reintentar el flujo con una credencial muerta (E05-REQ-24).
        clearSessionCookie(reply, options.cookieSecure);
        throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Tu sesión expiró o fue revocada.');
      }
      request.authUser = peeked.session.user;
      request.sessionId = peeked.session.sessionId;
      request.sessionToken = rawToken;

      if (peeked.session.user.mustChangePassword && !routeConfig?.allowMustChangePassword) {
        throw new AppError(
          403,
          ERROR_CODES.PASSWORD_CHANGE_REQUIRED,
          'Debes cambiar tu contraseña temporal antes de continuar.',
        );
      }

      if (routeConfig?.roles && !routeConfig.roles.includes(peeked.session.user.role)) {
        throw new AppError(
          403,
          ERROR_CODES.FORBIDDEN,
          'No tienes permiso para acceder a este recurso.',
        );
      }
      return;
    }

    const session = await authenticateAndSlideSession(options.pool, rawToken);
    if (!session) {
      clearSessionCookie(reply, options.cookieSecure);
      throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Tu sesión expiró o fue revocada.');
    }

    setSessionCookie(reply, rawToken, session.expiresAt, options.cookieSecure);
    request.authUser = session.user;
    request.sessionId = session.sessionId;
    request.sessionToken = rawToken;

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
