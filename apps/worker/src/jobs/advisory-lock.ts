export interface DailyQueryable {
  query<T = Record<string, unknown>>(
    text: string,
    values?: unknown[],
  ): Promise<{ rows: T[]; rowCount: number | null }>;
}

export interface DailyClient extends DailyQueryable {
  release(): void;
}

export interface DailyPool {
  connect(): Promise<DailyClient>;
}

export interface AdvisoryLockOptions<T> {
  pool: DailyPool;
  key: number;
  busyEvent: string;
  log: (event: Record<string, unknown>) => void;
  onError?: (error: unknown) => void;
  run: (client: DailyClient) => Promise<T>;
}

export type AdvisoryLockOutcome<T> = { acquired: true; value: T } | { acquired: false };

export async function withAdvisoryLock<T>(
  options: AdvisoryLockOptions<T>,
): Promise<AdvisoryLockOutcome<T>> {
  const client = await options.pool.connect();
  let locked = false;
  try {
    const lock = await client.query<{ locked: boolean }>(
      'SELECT pg_try_advisory_lock($1) AS locked',
      [options.key],
    );
    locked = lock.rows[0]?.locked === true;
    if (!locked) {
      options.log({ event: options.busyEvent, reason: 'advisory_lock_busy' });
      return { acquired: false };
    }

    return { acquired: true, value: await options.run(client) };
  } catch (error) {
    options.onError?.(error);
    throw error;
  } finally {
    if (locked) {
      await client
        .query('SELECT pg_advisory_unlock($1)', [options.key])
        .catch(() => undefined);
    }
    client.release();
  }
}
