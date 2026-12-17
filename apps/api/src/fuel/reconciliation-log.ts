export type FuelReconcileLog = (event: Record<string, unknown>) => void;

/**
 * Log estructurado de reconciliación de combustible en el mismo formato JSON
 * que usa el worker (`level`, `event`, `timestamp` y campos extra).
 */
export function defaultFuelReconcileLog(event: Record<string, unknown>): void {
  console.log(
    JSON.stringify({
      level: 'warn',
      timestamp: new Date().toISOString(),
      ...event,
    }),
  );
}
