import fp from 'fastify-plugin';
import type { Pool } from 'pg';
import { AppError, ERROR_CODES, type AuthUser, type Role } from '@geokontrol/core';
import {
  SESSION_COOKIE_NAME,
  authenticateAndSlideSession,
  clearSessionCookie,
  setSessionCookie,
} from './session.js';

declare module 'fastify' {
  interface FastifyContextConfig {
    auth?: 'public' | 'session';
    allowMustChangePassword?: boolean;
    roles?: readonly Role[];
  }

  interface FastifyRequest {
    authUser: AuthUser | null;
    sessionId: string | null;
  }
}

export interface AuthPluginOptions {
  pool: Pool;
  cookieSecure: boolean;
}

export const authPlugin = fp<AuthPluginOptions>(async (fastify, options) => {
  fastify.decorateRequest('authUser', null);
  fastify.decorateRequest('sessionId', null);

  fastify.addHook('onRequest', async (request, reply) => {
    const routeConfig = request.routeOptions.config;
    if (request.url === '/health' || routeConfig?.auth === 'public') {
      return;
    }

    const rawToken = request.cookies?.[SESSION_COOKIE_NAME];
    if (!rawToken) {
      throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Sesión no iniciada o expirada.');
    }

    const session = await authenticateAndSlideSession(options.pool, rawToken);
    if (!session) {
      clearSessionCookie(reply, options.cookieSecure);
      throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Tu sesión expiró o fue revocada.');
    }

    setSessionCookie(reply, rawToken, session.expiresAt, options.cookieSecure);
    request.authUser = session.user;
    request.sessionId = session.sessionId;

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
