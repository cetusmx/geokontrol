import type { Pool } from 'pg';
import { validatePasswordPolicy } from '@geokontrol/core';
import { hashPassword } from '../auth/password.js';

export interface SeedAdminInput {
  pool: Pool;
  username: string;
  fullName: string;
  password: string;
  mustChangePassword?: boolean;
}

export interface SeedAdminResult {
  action: 'created' | 'already_exists';
  userId: string;
  username: string;
}

/**
 * Idempotently seeds the initial administrator account without logging credentials.
 */
export async function seedInitialAdmin(input: SeedAdminInput): Promise<SeedAdminResult> {
  const normalizedUsername = input.username.trim().toLowerCase();
  if (!normalizedUsername) {
    throw new Error('SEED_ADMIN_USERNAME is required.');
  }

  const fullName = input.fullName.trim();
  if (!fullName) {
    throw new Error('SEED_ADMIN_FULL_NAME is required.');
  }

  const existing = await input.pool.query<{ id: string; role: string }>(
    `SELECT id, role FROM users WHERE lower(username) = lower($1)`,
    [normalizedUsername],
  );

  const existingRow = existing.rows[0];
  if (existingRow) {
    if (existingRow.role !== 'administrador') {
      throw new Error(
        `Cannot seed admin '${normalizedUsername}': account exists with role '${existingRow.role}'.`,
      );
    }
    return {
      action: 'already_exists',
      userId: existingRow.id,
      username: normalizedUsername,
    };
  }

  if (!input.password) {
    throw new Error('SEED_ADMIN_PASSWORD is required when creating the initial administrator.');
  }

  const policy = validatePasswordPolicy(input.password);
  if (!policy.valid) {
    throw new Error(`SEED_ADMIN_PASSWORD violates password policy: ${policy.violations.join(' ')}`);
  }

  const passwordHash = await hashPassword(input.password);
  const mustChangePassword = input.mustChangePassword ?? false;

  const inserted = await input.pool.query<{ id: string }>(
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
    VALUES ($1, $2, $3, 'administrador', 'active', $4, NULL, NULL)
    ON CONFLICT (lower(username)) DO NOTHING
    RETURNING id`,
    [normalizedUsername, fullName, passwordHash, mustChangePassword],
  );

  if (inserted.rows[0]) {
    return {
      action: 'created',
      userId: inserted.rows[0].id,
      username: normalizedUsername,
    };
  }

  const reread = await input.pool.query<{ id: string }>(
    `SELECT id FROM users WHERE lower(username) = lower($1)`,
    [normalizedUsername],
  );
  const rereadRow = reread.rows[0];
  if (!rereadRow) {
    throw new Error(`Failed to seed or locate administrator '${normalizedUsername}'.`);
  }

  return {
    action: 'already_exists',
    userId: rereadRow.id,
    username: normalizedUsername,
  };
}
