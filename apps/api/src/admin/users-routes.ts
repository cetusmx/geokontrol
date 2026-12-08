import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type { Pool } from 'pg';
import {
  AppError,
  CreateUserRequestSchema,
  CreateUserResponseSchema,
  ERROR_CODES,
  ListUsersQuerySchema,
  ListUsersResponseSchema,
  ResetPasswordRequestSchema,
  ResetPasswordResponseSchema,
  UpdateUserRequestSchema,
  UpdateUserResponseSchema,
  UserIdParamsSchema,
  validatePasswordPolicy,
  type Role,
  type UserStatus,
  type UserSummary,
} from '@geokontrol/core';
import { hashPassword } from '../auth/password.js';
import { revokeAllUserSessions } from '../auth/session.js';
import { withTransaction } from '../db.js';

export interface AdminUsersRoutesOptions {
  pool: Pool;
}

interface UserRow {
  id: string;
  username: string;
  full_name: string;
  role: Role;
  status: UserStatus;
  must_change_password: boolean;
  created_at: Date;
  updated_at: Date;
}

function mapUserSummary(row: UserRow): UserSummary {
  return {
    id: row.id,
    username: row.username,
    fullName: row.full_name,
    role: row.role,
    status: row.status,
    mustChangePassword: row.must_change_password,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

export async function adminUsersRoutes(
  fastify: FastifyInstance,
  options: AdminUsersRoutesOptions,
): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  app.get(
    '/api/v1/admin/users',
    {
      config: { roles: ['administrador'] },
      schema: {
        querystring: ListUsersQuerySchema,
        response: { 200: ListUsersResponseSchema },
      },
    },
    async (request) => {
      const { limit, cursor } = request.query;
      const fetchLimit = limit + 1;

      const result = cursor
        ? await options.pool.query<UserRow>(
            `SELECT id, username, full_name, role, status, must_change_password, created_at, updated_at
             FROM users
             WHERE id < $1
             ORDER BY id DESC
             LIMIT $2`,
            [cursor, fetchLimit],
          )
        : await options.pool.query<UserRow>(
            `SELECT id, username, full_name, role, status, must_change_password, created_at, updated_at
             FROM users
             ORDER BY id DESC
             LIMIT $1`,
            [fetchLimit],
          );

      const hasMore = result.rows.length > limit;
      const slice = hasMore ? result.rows.slice(0, limit) : result.rows;
      const lastItem = slice[slice.length - 1];

      return {
        items: slice.map(mapUserSummary),
        nextCursor: hasMore && lastItem ? lastItem.id : null,
      };
    },
  );

  app.post(
    '/api/v1/admin/users',
    {
      config: { roles: ['administrador'] },
      schema: {
        body: CreateUserRequestSchema,
        response: { 201: CreateUserResponseSchema },
      },
    },
    async (request, reply) => {
      const actor = request.authUser!;
      const { username, fullName, role, temporaryPassword } = request.body;

      const policy = validatePasswordPolicy(temporaryPassword);
      if (!policy.valid) {
        throw new AppError(
          400,
          ERROR_CODES.PASSWORD_POLICY_VIOLATION,
          policy.violations[0] ?? 'La contraseña temporal no cumple la política mínima.',
          { temporaryPassword: policy.violations },
        );
      }

      const passwordHash = await hashPassword(temporaryPassword);

      try {
        const result = await options.pool.query<UserRow>(
          `INSERT INTO users (
            username,
            full_name,
            password_hash,
            role,
            status,
            must_change_password,
            created_by,
            updated_by
          )
          VALUES ($1, $2, $3, $4, 'active', true, $5, $5)
          RETURNING id, username, full_name, role, status, must_change_password, created_at, updated_at`,
          [username, fullName, passwordHash, role, actor.id],
        );

        return reply.status(201).send({ user: mapUserSummary(result.rows[0]!) });
      } catch (err) {
        const pgErr = err as { code?: string };
        if (pgErr.code === '23505') {
          throw new AppError(
            409,
            ERROR_CODES.USERNAME_TAKEN,
            `El usuario '${username}' ya está registrado.`,
            { username: ['Este nombre de usuario ya existe.'] },
          );
        }
        throw err;
      }
    },
  );

  app.patch(
    '/api/v1/admin/users/:id',
    {
      config: { roles: ['administrador'] },
      schema: {
        params: UserIdParamsSchema,
        body: UpdateUserRequestSchema,
        response: { 200: UpdateUserResponseSchema },
      },
    },
    async (request) => {
      const actor = request.authUser!;
      const { id } = request.params;
      const { fullName, role, status } = request.body;

      const updatedUser = await withTransaction(options.pool, async (client) => {
        // Lock active admins in deterministic ID order first whenever role or status may change
        // so concurrent updates on different admins serialize cleanly without deadlocks.
        let lockedActiveAdmins: string[] | null = null;
        if (role !== undefined || status !== undefined) {
          const adminsRes = await client.query<{ id: string }>(
            `SELECT id
             FROM users
             WHERE role = 'administrador' AND status = 'active'
             ORDER BY id
             FOR UPDATE`,
          );
          lockedActiveAdmins = adminsRes.rows.map((r) => r.id);
        }

        const targetRes = await client.query<UserRow>(
          `SELECT id, username, full_name, role, status, must_change_password, created_at, updated_at
           FROM users
           WHERE id = $1
           FOR UPDATE`,
          [id],
        );

        const current = targetRes.rows[0];
        if (!current) {
          throw new AppError(404, ERROR_CODES.USER_NOT_FOUND, 'Cuenta de usuario no encontrada.');
        }

        const nextFullName = fullName ?? current.full_name;
        const nextRole = role ?? current.role;
        const nextStatus = status ?? current.status;

        const isRemovingActiveAdmin =
          current.role === 'administrador' &&
          current.status === 'active' &&
          (nextRole !== 'administrador' || nextStatus !== 'active');

        if (
          isRemovingActiveAdmin &&
          lockedActiveAdmins !== null &&
          lockedActiveAdmins.length <= 1 &&
          lockedActiveAdmins.includes(current.id)
        ) {
          throw new AppError(
            409,
            ERROR_CODES.LAST_ACTIVE_ADMIN_PROTECTED,
            'No puedes desactivar al último administrador activo de la instalación.',
          );
        }

        const updateRes = await client.query<UserRow>(
          `UPDATE users
           SET full_name = $2,
               role = $3,
               status = $4,
               updated_by = $5,
               updated_at = now()
           WHERE id = $1
           RETURNING id, username, full_name, role, status, must_change_password, created_at, updated_at`,
          [id, nextFullName, nextRole, nextStatus, actor.id],
        );

        if (nextStatus === 'inactive' || nextRole !== current.role) {
          const reason = nextStatus === 'inactive' ? 'account_deactivated' : 'role_changed';
          await revokeAllUserSessions(client, id, reason);
        }

        return mapUserSummary(updateRes.rows[0]!);
      });

      return { user: updatedUser };
    },
  );

  app.post(
    '/api/v1/admin/users/:id/reset-password',
    {
      config: { roles: ['administrador'] },
      schema: {
        params: UserIdParamsSchema,
        body: ResetPasswordRequestSchema,
        response: { 200: ResetPasswordResponseSchema },
      },
    },
    async (request) => {
      const actor = request.authUser!;
      const { id } = request.params;
      const { temporaryPassword } = request.body;

      const policy = validatePasswordPolicy(temporaryPassword);
      if (!policy.valid) {
        throw new AppError(
          400,
          ERROR_CODES.PASSWORD_POLICY_VIOLATION,
          policy.violations[0] ?? 'La contraseña temporal no cumple la política mínima.',
          { temporaryPassword: policy.violations },
        );
      }

      const passwordHash = await hashPassword(temporaryPassword);

      const user = await withTransaction(options.pool, async (client) => {
        const res = await client.query<UserRow>(
          `UPDATE users
           SET password_hash = $2,
               must_change_password = true,
               updated_by = $3,
               updated_at = now()
           WHERE id = $1
           RETURNING id, username, full_name, role, status, must_change_password, created_at, updated_at`,
          [id, passwordHash, actor.id],
        );

        const row = res.rows[0];
        if (!row) {
          throw new AppError(404, ERROR_CODES.USER_NOT_FOUND, 'Cuenta de usuario no encontrada.');
        }

        await revokeAllUserSessions(client, id, 'password_reset');
        return mapUserSummary(row);
      });

      return { user };
    },
  );
}
