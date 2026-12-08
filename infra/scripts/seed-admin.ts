import { pathToFileURL } from 'node:url';
import { seedInitialAdmin } from '../../apps/api/src/admin/seed.js';
import { runSeedAdminCli } from '../../apps/api/src/admin/seed-cli.js';

export { seedInitialAdmin, runSeedAdminCli };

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
