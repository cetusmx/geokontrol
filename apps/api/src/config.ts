import path from 'node:path';

export interface ApiConfig {
  databaseUrl: string;
  host: string;
  port: number;
  cookieSecure: boolean;
  corsOrigin?: string;
  migrationsDir: string;
  appTimezone: string;
}

export function loadApiConfig(env: NodeJS.ProcessEnv = process.env): ApiConfig {
  const databaseUrl = env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL environment variable is required.');
  }

  const defaultMigrationsDir = path.resolve(import.meta.dirname, '../../../infra/migrations');
  return {
    databaseUrl,
    host: env.HOST ?? '0.0.0.0',
    port: Number(env.PORT ?? 3000),
    cookieSecure: env.COOKIE_SECURE === 'true',
    corsOrigin: env.CORS_ORIGIN || undefined,
    migrationsDir: env.MIGRATIONS_DIR || defaultMigrationsDir,
    appTimezone: env.APP_TIMEZONE || 'America/Mexico_City',
  };
}
