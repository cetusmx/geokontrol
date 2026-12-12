import type { DispatchBoard } from '@geokontrol/core';
import { formatTripFolio } from '@geokontrol/core';

export interface BoardStripProps {
  board: DispatchBoard | null;
  /** Un fallo de lectura no puede parecer «no hay avisos». */
  error?: string | null;
  /**
   * Estado del flujo en vivo (`Reconectando flujo en vivo`, `Flujo no
   * disponible`). Es un aviso no bloqueante más de la franja: si el flujo se
   * cae, el despacho no puede quedarse en silencio.
   */
  streamNotice?: string | null;
  /**
   * Reintento del flujo cuando el navegador dejó de reconectar solo. Sin él la
   * pantalla quedaría en `no_disponible` para siempre.
   */
  onRetryStream?: () => void;
  onRetry?: () => void;
  onOpenTrip: (tripId: string) => void;
  onAttend: (tripId: string) => void;
  /** El `dueño` ve los avisos pero no los atiende. */
  readOnly: boolean;
  timeZone: string;
}

function clock(value: string, timeZone: string): string {
  return new Intl.DateTimeFormat('es-MX', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone,
  }).format(new Date(value));
}

/**
 * Franja de avisos del despacho: no bloquea, no abre modal y se anuncia como
 * región viva (D-8, E02-REQ-43, E02-REQ-54). El sondeo vive en la página.
 */
export function BoardStrip(props: BoardStripProps) {
  const pending = props.board?.pendingCancellations ?? [];
  const notStarted = props.board?.notStarted ?? [];
  const empty =
    pending.length === 0 && notStarted.length === 0 && !props.error && !props.streamNotice;

  // La región viva se monta siempre (aunque esté vacía): un contenedor que
  // aparece junto con su contenido no se anuncia (E02-REQ-43).
  return (
    <div
      aria-live="polite"
      aria-atomic="false"
      data-testid="dispatch-board-strip"
      className={
        empty
          ? ''
          : 'flex flex-col gap-1 border-b border-[var(--border)] bg-[var(--warn-bg)] px-4 py-2 text-[12.5px] text-[var(--warn-fg)]'
      }
    >
      {props.streamNotice && (
        <div data-testid="dispatch-stream-notice" className="flex items-center gap-2">
          <span className="min-w-0 flex-1">{props.streamNotice}</span>
          {props.onRetryStream && (
            <button
              type="button"
              onClick={props.onRetryStream}
              className="gk-focus shrink-0 cursor-pointer rounded-[8px] border border-[var(--warn-fg)] bg-[var(--card)] px-2 py-0.5 text-[11.5px] font-semibold text-[var(--warn-fg)]"
            >
              Reintentar flujo
            </button>
          )}
        </div>
      )}
      {props.error && (
        <div className="flex items-center gap-2">
          <span className="min-w-0 flex-1">{props.error}</span>
          {props.onRetry && (
            <button
              type="button"
              onClick={props.onRetry}
              className="gk-focus cursor-pointer rounded-[8px] border border-[var(--warn-fg)] bg-[var(--card)] px-2 py-0.5 text-[11.5px] font-semibold text-[var(--warn-fg)]"
            >
              Reintentar
            </button>
          )}
        </div>
      )}
      {pending.map((notice) => (
        <div
          key={`cancel-${notice.id}`}
          data-testid={`board-notice-${notice.id}`}
          className="flex items-center gap-2"
        >
          <span className="min-w-0 flex-1">
            <strong>Cancelación solicitada</strong> · pedido {notice.erpFolioSnapshot} del viaje{' '}
            {formatTripFolio(notice.tripNumber)}
            {notice.reason ? ` · ${notice.reason}` : ''}
          </span>
          {!props.readOnly && (
            <button
              type="button"
              onClick={() => props.onAttend(notice.tripId)}
              className="gk-focus cursor-pointer rounded-[8px] border border-[var(--warn-fg)] bg-[var(--card)] px-2 py-0.5 text-[11.5px] font-semibold text-[var(--warn-fg)]"
            >
              Atender
            </button>
          )}
        </div>
      ))}
      {notStarted.map((notice) => (
        <div
          key={`start-${notice.tripId}`}
          data-testid={`board-not-started-${notice.tripNumber}`}
          className="flex items-center gap-2"
        >
          <span className="min-w-0 flex-1">
            <strong>El viaje {formatTripFolio(notice.tripNumber)} no arrancó</strong> · salida{' '}
            {clock(notice.plannedDepartureAt, props.timeZone)} · la unidad {notice.unitCode} sigue
            ocupada
          </span>
          <button
            type="button"
            onClick={() => props.onOpenTrip(notice.tripId)}
            className="gk-focus cursor-pointer rounded-[8px] border border-[var(--warn-fg)] bg-[var(--card)] px-2 py-0.5 text-[11.5px] font-semibold text-[var(--warn-fg)]"
          >
            Abrir viaje
          </button>
        </div>
      ))}
    </div>
  );
}
