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
    mobile: {
      minAppVersion: config.mobileMinAppVersion,
      minBuild: config.mobileMinBuild,
    },
    osrm: {
      baseUrl: config.osrmBaseUrl,
      originSnapRadiusM: config.osrmOriginSnapRadiusM,
      destSnapRadiusM: config.osrmDestSnapRadiusM,
      timeoutMs: config.osrmTimeoutMs,
      routingVersion: config.osrmRoutingVersion,
    },
    telemetryStream: {
      maxClients: config.telemetryStreamMaxClients,
      pollMs: config.telemetryStreamPollMs,
    },
  });

  // El plugin de telemetría cierra los flujos SSE abiertos en su `preClose`:
  // sin eso `app.close()` esperaría para siempre a un cliente que no se va
  // (E05-REQ-21). El `finally` garantiza que el pool también se cierre.
  let shuttingDown = false;
  const shutdown = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    let exitCode = 0;
    try {
      await app.close();
    } catch (err) {
      exitCode = 1;
      console.error(err);
    } finally {
      await pool.end();
    }
    process.exit(exitCode);
  };

  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());

  await app.listen({ host: config.host, port: config.port });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
