import { performance } from 'node:perf_hooks';

export interface FuelBudget {
  readonly budgetMs: number;
  readonly startedAtMs: number;
  readonly deadlineMs: number;
  remainingMs(): number;
  expired(): boolean;
}

/** Presupuesto acotado contado desde un instante monótono del proceso (`AD-56`). */
export function createFuelBudget(
  budgetMs: number,
  startedAtMs: number = performance.now(),
): FuelBudget {
  const deadlineMs = startedAtMs + budgetMs;
  return {
    budgetMs,
    startedAtMs,
    deadlineMs,
    remainingMs() {
      return Math.max(0, deadlineMs - performance.now());
    },
    expired() {
      return performance.now() >= deadlineMs;
    },
  };
}

export function unlimitedFuelBudget(): FuelBudget {
  return {
    budgetMs: Number.POSITIVE_INFINITY,
    startedAtMs: 0,
    deadlineMs: Number.POSITIVE_INFINITY,
    remainingMs() {
      return Number.POSITIVE_INFINITY;
    },
    expired() {
      return false;
    },
  };
}
