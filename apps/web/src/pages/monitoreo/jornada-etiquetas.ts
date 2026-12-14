/** Etiqueta y tono del estado del viaje; el estado sale de `/live` (AD-34). */
export const TRIP_STATUS_LABELS: Record<string, string> = {
  asignado: 'asignado',
  en_curso: 'en curso',
  cerrado: 'cerrado',
  cancelado: 'cancelado',
};

export function tripStatusClass(status: string): string {
  return status === 'en_curso'
    ? 'bg-[var(--ok-bg)] text-[var(--ok-fg)]'
    : 'bg-[var(--muted)] text-[var(--ink)]';
}

/**
 * Veredicto de continuidad (`AD-38`, `AD-6`). Un viaje sin fila no está juzgado
 * y lo dice: no existe el estado `pendiente` (`E05-REQ-60`).
 */
export const VERDICT_LABELS: Record<string, string> = {
  completo: 'completo',
  incompleto: 'incompleto',
  excluido: 'excluido',
};

export function verdictLabel(verdict: string | null | undefined): string {
  if (verdict === null || verdict === undefined) return 'sin juzgar';
  return VERDICT_LABELS[verdict] ?? verdict;
}

export function verdictClass(verdict: string | null | undefined): string {
  if (verdict === 'completo') return 'bg-[var(--ok-bg)] text-[var(--ok-fg)]';
  if (verdict === 'incompleto') return 'bg-[var(--warn-bg)] text-[var(--warn-fg)]';
  return 'bg-[var(--muted)] text-[var(--ink-muted)]';
}

/** Cómo se cerró el viaje: el disparador es parte del juicio (`AD-37`). */
export const CLOSE_SOURCE_LABELS: Record<string, string> = {
  manual: 'cierre manual',
  automatico: 'cierre automático',
};

/** Metros del backend a kilómetros de pantalla: no es un cálculo de distancia. */
export function kilometers(meters: number): string {
  return `${(meters / 1000).toFixed(1)} km`;
}
