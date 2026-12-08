import fs from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { verifyMigrationsApplied } from '../src/db.js';
import { hashPassword, verifyDummyPassword, verifyPassword } from '../src/auth/password.js';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');

describe('Infrastructure, INV-15 DDL, and OSRM isolation', () => {
  it('verifies docker-compose.yml exposes no ports on osrm', async () => {
    const composePath = path.join(REPO_ROOT, 'infra', 'docker-compose.yml');
    const content = await fs.readFile(composePath, 'utf8');

    const osrmSectionMatch = content.match(/^  osrm:\r?\n([\s\S]*?)(?=^  [a-z]+:|(?![\s\S]))/m);
    expect(osrmSectionMatch).not.toBeNull();
    const osrmSection = osrmSectionMatch![1]!;
    expect(osrmSection).toContain('osrm-routed');
    expect(osrmSection).not.toMatch(/^\s+ports:/m);
    expect(osrmSection).toMatch(/expose:/);
    expect(content).toMatch(/^  postgres:/m);
    expect(content).toMatch(/^  api:/m);
    expect(content).toMatch(/^  worker:/m);
    expect(content).toMatch(/^  proxy:/m);
  });

  it('verifies migration 202612070001 is reversible and contains zero empresa_id (INV-15)', async () => {
    const migPath = path.join(
      REPO_ROOT,
      'infra',
      'migrations',
      '202612070001_auth_company_settings.sql',
    );
    const sql = await fs.readFile(migPath, 'utf8');

    expect(sql).toContain('-- migrate:up');
    expect(sql).toContain('-- migrate:down');
    expect(sql.toLowerCase()).not.toContain('empresa_id');
    expect(sql).toContain('CHECK (id = 1)');
    expect(sql).toContain('CREATE UNIQUE INDEX users_username_lower_uidx ON users (lower(username))');
    expect(sql).toContain('DROP TABLE IF EXISTS company_settings');
    expect(sql).toContain('DROP TABLE IF EXISTS sessions');
    expect(sql).toContain('DROP TABLE IF EXISTS users');
  });
});

describe('Password scrypt hashing & migration guard', () => {
  it('hashes and verifies scrypt passwords with 16-byte random salt', async () => {
    const hash1 = await hashPassword('ClaveSegura123!');
    const hash2 = await hashPassword('ClaveSegura123!');

    expect(hash1).not.toBe(hash2);
    expect(hash1.startsWith('scrypt$')).toBe(true);
    expect(await verifyPassword('ClaveSegura123!', hash1)).toBe(true);
    expect(await verifyPassword('otra-clave', hash1)).toBe(false);
    expect(await verifyPassword('cualquier', 'malformed-hash')).toBe(false);
    await expect(verifyDummyPassword('test')).resolves.toBeUndefined();
  });

  it('aborts startup if schema_migrations is missing or has pending migrations', async () => {
    const migrationsDir = path.join(REPO_ROOT, 'infra', 'migrations');

    await expect(
      verifyMigrationsApplied(
        {
          query: async () => {
            const err = new Error('relation "schema_migrations" does not exist') as Error & {
              code: string;
            };
            err.code = '42P01';
            throw err;
          },
        } as never,
        migrationsDir,
      ),
    ).rejects.toThrow(/schema_migrations table does not exist/);

    await expect(
      verifyMigrationsApplied(
        {
          query: async () => ({ rows: [] }),
        } as never,
        migrationsDir,
      ),
    ).rejects.toThrow(/202612070001/);

    await expect(
      verifyMigrationsApplied(
        {
          query: async () => ({ rows: [{ version: '202612070001' }] }),
        } as never,
        migrationsDir,
      ),
    ).resolves.toBeUndefined();
  });
});
