export interface FixedWindowRateLimiterOptions {
  limit: number;
  windowMs: number;
  now?: () => Date;
}

interface Bucket {
  count: number;
  resetAt: number;
}

/** Límite simple por IP para el canje público de emparejamiento (E03). */
export class FixedWindowRateLimiter {
  private readonly buckets = new Map<string, Bucket>();
  private readonly limit: number;
  private readonly windowMs: number;
  private readonly now: () => Date;

  constructor(options: FixedWindowRateLimiterOptions) {
    this.limit = options.limit;
    this.windowMs = options.windowMs;
    this.now = options.now ?? (() => new Date());
  }

  consume(key: string): boolean {
    const current = this.now().getTime();
    const bucket = this.buckets.get(key);
    if (!bucket || current >= bucket.resetAt) {
      this.buckets.set(key, { count: 1, resetAt: current + this.windowMs });
      return true;
    }
    if (bucket.count >= this.limit) {
      return false;
    }
    bucket.count += 1;
    return true;
  }

  reset(): void {
    this.buckets.clear();
  }
}
