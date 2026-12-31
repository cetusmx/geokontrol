import { describe, expect, it } from 'vitest';
import type { Pool } from 'pg';
import { MIGRATION_FILES, prepareDatabase } from './support/index.js';

const PHASES = ['down inicial', 'up inicial', 'down verificación', 'up final'] as const;

interface FakePoolOptions {
  failOn?: { phase: (typeof PHASES)[number]; index: number };
  skipVersion?: string;
  leftoverObjects?: Array<{ kind: string; name: string }>;
}

function createFakePool(options: FakePoolOptions = {}) {
  const total = MIGRATION_FILES.length;
  const applied = new Set<string>();
  const released: Array<Error | boolean | undefined> = [];
  let migrationStatements = 0;
  let migrationPhase = 0;

  const query = async (text: string, values: unknown[] = []) => {
    const sql = text.trim();

    if (sql.startsWith('CREATE TABLE IF NOT EXISTS schema_migrations')) {
      return { rows: [], rowCount: 0 };
    }
    if (sql.startsWith('DELETE FROM schema_migrations')) {
      applied.delete(String(values[0]));
      return { rows: [], rowCount: 0 };
    }
    if (sql.startsWith('INSERT INTO schema_migrations')) {
      const version = String(values[0]);
      if (version !== options.skipVersion) applied.add(version);
      return { rows: [], rowCount: 0 };
    }
    if (sql.includes('SELECT version FROM schema_migrations')) {
      return {
        rows: [...applied].sort().map((version) => ({ version })),
        rowCount: applied.size,
      };
    }
    if (sql.includes('FROM pg_class c')) {
      const rows = options.leftoverObjects ?? [];
      return { rows, rowCount: rows.length };
    }

    // Cualquier otra consulta es una sección up/down de una migración.
    const index = migrationStatements % total;
    const phase = PHASES[migrationPhase]!;
    migrationStatements += 1;
    migrationPhase = Math.floor(migrationStatements / total);
    if (options.failOn?.phase === phase && options.failOn.index === index) {
      throw new Error(`fallo simulado en ${phase} #${index}`);
    }
    return { rows: [], rowCount: 0 };
  };

  const client = {
    query,
    release: (error?: Error | boolean) => {
      released.push(error);
    },
  };

  return {
    pool: { connect: async () => client } as unknown as Pool,
    released,
  };
}

describe('Ciclo reversible de migraciones (REQ-04)', () => {
  const total = MIGRATION_FILES.length;

  it('nombra archivo, fase y estado parcial cuando falla una migración', async () => {
    const failing = MIGRATION_FILES[total - 2]!;
    const { pool, released } = createFakePool({
      failOn: { phase: 'down inicial', index: 1 },
      leftoverObjects: [{ kind: 'tabla', name: 'units' }],
    });

    const error = await prepareDatabase(pool).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(Error);
    const message = (error as Error).message;
    expect(message).toContain(
      `Ciclo reversible de ${total} migraciones falló en fase 'down inicial'`,
    );
    expect(message).toContain(
      `falló down de ${failing.file} (2/${total}, versión ${failing.version}) en fase 'down inicial'`,
    );
    expect(message).toContain('fallo simulado en down inicial #1');
    expect(message).toContain(`posible esquema parcial: schema_migrations 0/${total}`);
    expect(message).toContain('objetos públicos [tabla:units]');
    expect((error as Error).cause).toBeInstanceOf(Error);
    expect(released).toHaveLength(1);
    expect(released[0]).toBeInstanceOf(Error);
  });

  it('detecta objetos públicos residuales después de la bajada', async () => {
    const { pool, released } = createFakePool({
      leftoverObjects: [{ kind: 'vista', name: 'restos_v' }],
    });

    const error = await prepareDatabase(pool).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(Error);
    const message = (error as Error).message;
    expect(message).toContain(
      `Ciclo reversible de ${total} migraciones falló en fase 'down inicial'`,
    );
    expect(message).toContain('Esquema parcial tras la fase \'down inicial\'');
    expect(message).toContain('quedan 1 objetos públicos [vista:restos_v]');
    expect(released).toHaveLength(1);
    expect(released[0]).toBeInstanceOf(Error);
  });

  it('reporta versiones faltantes después de la subida', async () => {
    const skipped = MIGRATION_FILES[0]!;
    const { pool, released } = createFakePool({ skipVersion: skipped.version });

    const error = await prepareDatabase(pool).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(Error);
    const message = (error as Error).message;
    expect(message).toContain(
      `Ciclo reversible de ${total} migraciones falló en fase 'up inicial'`,
    );
    expect(message).toContain('Esquema parcial tras la fase \'up inicial\'');
    expect(message).toContain(`schema_migrations tiene ${total - 1}/${total} versiones`);
    expect(message).toContain(`faltan [${skipped.version}]`);
    expect(released).toHaveLength(1);
    expect(released[0]).toBeInstanceOf(Error);
  });
});
