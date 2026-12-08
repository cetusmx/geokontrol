import { pathToFileURL } from 'node:url';
import { createPool } from '../db.js';
import { seedInitialAdmin } from './seed.js';

export async function runSeedAdminCli(env: NodeJS.ProcessEnv = process.env): Promise<void> {
  const databaseUrl = env.DATABASE_URL;
  if (!databaseUrl) {
    console.error('DATABASE_URL environment variable is required.');
    process.exit(1);
  }

  const username = env.SEED_ADMIN_USERNAME ?? 'admin';
  const fullName = env.SEED_ADMIN_FULL_NAME ?? 'Administrador Inicial';
  const password = env.SEED_ADMIN_PASSWORD ?? '';
  const mustChangePassword = env.SEED_ADMIN_MUST_CHANGE_PASSWORD === 'true';

  const pool = createPool(databaseUrl);
  try {
    const result = await seedInitialAdmin({
      pool,
      username,
      fullName,
      password,
      mustChangePassword,
    });
    if (result.action === 'created') {
      console.log(`Initial administrator '${result.username}' seeded (id=${result.userId}).`);
    } else {
      console.log(
        `Initial administrator '${result.username}' already exists (id=${result.userId}); no changes made.`,
      );
    }
  } finally {
    await pool.end();
  }
}

const isDirectExecution =
  typeof process.argv[1] === 'string' &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectExecution) {
  runSeedAdminCli().catch((err: unknown) => {
    const message = err instanceof Error ? err.message : 'Unknown error seeding administrator.';
    console.error(message);
    process.exit(1);
  });
}
