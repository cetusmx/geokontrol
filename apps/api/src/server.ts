import { loadApiConfig } from './config.js';
import { createPool, verifyMigrationsApplied } from './db.js';
import { buildApp } from './app.js';

async function main(): Promise<void> {
  const config = loadApiConfig();
  const pool = createPool(config.databaseUrl);

  try {
    await verifyMigrationsApplied(pool, config.migrationsDir);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(JSON.stringify({ level: 'fatal', event: 'migration_guard_failed', message }));
    await pool.end();
    process.exit(1);
  }

  const app = await buildApp({
    pool,
    cookieSecure: config.cookieSecure,
    corsOrigin: config.corsOrigin,
    logger: true,
    appTimezone: config.appTimezone,
    internalApiToken: config.internalApiToken,
    osrm: {
      baseUrl: config.osrmBaseUrl,
      originSnapRadiusM: config.osrmOriginSnapRadiusM,
      destSnapRadiusM: config.osrmDestSnapRadiusM,
      timeoutMs: config.osrmTimeoutMs,
    },
    telemetryStream: {
      maxClients: config.telemetryStreamMaxClients,
      pollMs: config.telemetryStreamPollMs,
    },
  });

  const shutdown = async () => {
    await app.close();
    await pool.end();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());

  await app.listen({ host: config.host, port: config.port });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
