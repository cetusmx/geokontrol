import path from 'node:path';
import { resolveFuelRoutingVersion } from '@geokontrol/fuel';

export interface ApiConfig {
  databaseUrl: string;
  host: string;
  port: number;
  cookieSecure: boolean;
  corsOrigin?: string;
  migrationsDir: string;
  appTimezone: string;
  osrmBaseUrl: string;
  osrmOriginSnapRadiusM: number;
  osrmDestSnapRadiusM: number;
  osrmTimeoutMs: number;
  osrmRoutingVersion: string;
  internalApiToken: string;
  telemetryStreamMaxClients: number;
  telemetryStreamPollMs: number;
}

export function parsePositiveInt(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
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
    osrmBaseUrl: (env.OSRM_BASE_URL || 'http://osrm:5000').replace(/\/+$/, ''),
    osrmOriginSnapRadiusM: parsePositiveInt(env.OSRM_ORIGIN_SNAP_RADIUS_M, 500),
    osrmDestSnapRadiusM: parsePositiveInt(env.OSRM_DEST_SNAP_RADIUS_M, 2000),
    osrmTimeoutMs: parsePositiveInt(env.OSRM_TIMEOUT_MS, 3000),
    osrmRoutingVersion: resolveFuelRoutingVersion(env.OSRM_ROUTING_VERSION),
    internalApiToken: env.INTERNAL_API_TOKEN ?? '',
    telemetryStreamMaxClients: parsePositiveInt(env.TELEMETRY_STREAM_MAX_CLIENTS, 20),
    telemetryStreamPollMs: parsePositiveInt(env.TELEMETRY_STREAM_POLL_MS, 2000),
  };
}
