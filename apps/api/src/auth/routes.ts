import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type { Pool } from 'pg';
import {
  AppError,
  AuthMeResponseSchema,
  ChangePasswordRequestSchema,
  ChangePasswordResponseSchema,
  ERROR_CODES,
  LoginRequestSchema,
  LoginResponseSchema,
  REDIRECT_MAP,
  getPostLoginRedirect,
  validatePasswordPolicy,
  type Role,
} from '@geokontrol/core';
import { withTransaction } from '../db.js';
import { hashPassword, verifyDummyPassword, verifyPassword } from './password.js';
import {
  clearSessionCookie,
  createSession,
  revokeAllUserSessions,
  revokeSessionById,
  setSessionCookie,
} from './session.js';

export interface AuthRoutesOptions {
  pool: Pool;
  cookieSecure: boolean;
}

interface LoginUserRow {
  id: string;
  username: string;
  full_name: string;
  password_hash: string;
  role: Role;
  status: 'active' | 'inactive';
  must_change_password: boolean;
}

export async function authRoutes(
  fastify: FastifyInstance,
  options: AuthRoutesOptions,
): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  app.post(
    '/api/v1/auth/login',
    {
      config: { auth: 'public' },
      schema: {
        body: LoginRequestSchema,
        response: { 200: LoginResponseSchema },
      },
    },
    async (request, reply) => {
      const { username, password } = request.body;

      const result = await options.pool.query<LoginUserRow>(
        `SELECT id, username, full_name, password_hash, role, status, must_change_password
         FROM users
         WHERE lower(username) = lower($1)`,
        [username],
      );

      const row = result.rows[0];
      if (!row) {
        await verifyDummyPassword(password);
        throw new AppError(
          401,
          ERROR_CODES.INVALID_CREDENTIALS,
          'Usuario o contraseña incorrectos, o cuenta desactivada.',
        );
      }

      const passwordValid = await verifyPassword(password, row.password_hash);
      if (!passwordValid || row.status !== 'active') {
        throw new AppError(
          401,
          ERROR_CODES.INVALID_CREDENTIALS,
          'Usuario o contraseña incorrectos, o cuenta desactivada.',
        );
      }

      const session = await createSession(options.pool, row.id);
      if (!session) {
        throw new AppError(
          401,
          ERROR_CODES.INVALID_CREDENTIALS,
          'Usuario o contraseña incorrectos, o cuenta desactivada.',
        );
      }

      setSessionCookie(reply, session.rawToken, session.expiresAt, options.cookieSecure);

      const user = {
        id: row.id,
        username: row.username,
        fullName: row.full_name,
        role: row.role,
        mustChangePassword: row.must_change_password,
      };

      return {
        user,
        redirectTo: getPostLoginRedirect(user),
      };
    },
  );

  app.post(
    '/api/v1/auth/logout',
    {
      config: { allowMustChangePassword: true },
    },
    async (request, reply) => {
      if (request.sessionId) {
        await revokeSessionById(options.pool, request.sessionId, 'logout');
      }
      clearSessionCookie(reply, options.cookieSecure);
      return reply.status(204).send();
    },
  );

  app.get(
    '/api/v1/auth/me',
    {
      config: { allowMustChangePassword: true },
      schema: {
        response: { 200: AuthMeResponseSchema },
      },
    },
    async (request) => {
      const authUser = request.authUser!;
      const companyRes = await options.pool.query<{
        dist_center_lat: string | null;
        dist_center_lng: string | null;
      }>(`SELECT dist_center_lat, dist_center_lng FROM company_settings WHERE id = 1`);

      const companyRow = companyRes.rows[0];
      const companyConfigured = Boolean(
        companyRow &&
          companyRow.dist_center_lat !== null &&
          companyRow.dist_center_lng !== null,
      );

      return {
        user: authUser,
        companyConfigured,
        distributionCenter: companyConfigured
          ? {
              lat: Number(companyRow!.dist_center_lat),
              lng: Number(companyRow!.dist_center_lng),
            }
          : null,
      };
    },
  );

  app.post(
    '/api/v1/auth/change-password',
    {
      config: { allowMustChangePassword: true },
      schema: {
        body: ChangePasswordRequestSchema,
        response: { 200: ChangePasswordResponseSchema },
      },
    },
    async (request) => {
      const authUser = request.authUser!;
      const sessionId = request.sessionId!;
      const { currentPassword, newPassword } = request.body;

      const policy = validatePasswordPolicy(newPassword, currentPassword);
      if (!policy.valid) {
        throw new AppError(
          400,
          ERROR_CODES.PASSWORD_POLICY_VIOLATION,
          policy.violations[0] ?? 'La nueva contraseña no cumple la política mínima.',
          { newPassword: policy.violations },
        );
      }

      const userRes = await options.pool.query<{
        id: string;
        password_hash: string;
        status: 'active' | 'inactive';
        role: Role;
      }>(`SELECT id, password_hash, status, role FROM users WHERE id = $1`, [authUser.id]);

      const userRow = userRes.rows[0];
      if (!userRow || userRow.status !== 'active') {
        throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Sesión inválida.');
      }

      const validCurrent = await verifyPassword(currentPassword, userRow.password_hash);
      if (!validCurrent) {
        throw new AppError(
          401,
          ERROR_CODES.INVALID_CURRENT_PASSWORD,
          'La contraseña actual es incorrecta.',
          { currentPassword: ['La contraseña actual es incorrecta.'] },
        );
      }

      const newHash = await hashPassword(newPassword);

      await withTransaction(options.pool, async (client) => {
        await client.query(
          `UPDATE users
           SET password_hash = $2,
               must_change_password = false,
               updated_by = $1,
               updated_at = now()
           WHERE id = $1`,
          [authUser.id, newHash],
        );

        await revokeAllUserSessions(client, authUser.id, 'password_changed', sessionId);
      });

      return {
        redirectTo: REDIRECT_MAP[userRow.role],
      };
    },
  );
}
