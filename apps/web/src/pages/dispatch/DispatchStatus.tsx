import { Link } from 'react-router-dom';
import { ROLE_LABELS, type AuthUser, type DispatchBoard } from '@geokontrol/core';
import { ThemeToggle } from '../../components/ThemeToggle.js';
import { BoardStrip } from './BoardStrip.js';

export interface DispatchStatusProps {
  user: AuthUser | null;
  companyConfigured: boolean;
  savedNotice: string | null;
  onCloseSavedNotice: () => void;
  onLogout: () => void;
  board: DispatchBoard | null;
  boardError: string | null;
  readOnly: boolean;
  timeZone: string;
  streamNotice: string | null;
  onRetryStream?: () => void;
  onRetryBoard: () => void;
  onOpenTrip: (tripId: string) => void;
  onAttend: (tripId: string) => void;
}

/** Cabecera, avisos de página y franja del tablero del despacho. */
export function DispatchStatus(props: DispatchStatusProps) {
  return (
    <>
      <header className="flex h-[52px] shrink-0 items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--card)] px-4">
        <div className="flex items-center gap-2.5">
          <div className="grid h-[26px] w-[26px] place-items-center rounded-[8px] bg-[var(--primary)] text-[13px] font-extrabold text-[var(--primary-fg)]">
            G
          </div>
          <span className="text-[15px] font-bold tracking-[-0.01em]">Geokontrol</span>
          <span className="rounded-full bg-[var(--muted)] px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-[0.04em] text-[var(--ink)]">
            {props.user ? `${ROLE_LABELS[props.user.role]} · Despacho` : 'Despacho'}
          </span>
        </div>

        <div className="flex items-center gap-3 text-[12.5px] text-[var(--ink-muted)]">
          <Link
            to="/monitoreo"
            className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 font-semibold text-[var(--ink)]"
          >
            Mapa en vivo
          </Link>
          <Link
            to="/combustible"
            className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 font-semibold text-[var(--ink)]"
          >
            Combustible
          </Link>
          <Link
            to="/analisis"
            className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 font-semibold text-[var(--ink)]"
          >
            Análisis
          </Link>
          <Link
            to="/dispositivos"
            className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 font-semibold text-[var(--ink)]"
          >
            Dispositivos
          </Link>
          <ThemeToggle />
          <span>
            usuario: <strong className="font-mono text-[var(--ink)]">{props.user?.username}</strong>
          </span>
          <button
            type="button"
            onClick={props.onLogout}
            className="gk-focus h-8 cursor-pointer rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 text-[12.5px] font-semibold text-[var(--ink)]"
          >
            Cerrar sesión
          </button>
        </div>
      </header>

      {!props.companyConfigured && (
        <div
          role="status"
          className="border-b border-[var(--border)] bg-[var(--danger-bg)] px-4 py-2 text-[13px] text-[var(--danger-fg)]"
        >
          <strong>Centro de distribución sin configurar:</strong> la vista previa de ruta está
          deshabilitada hasta que el administrador fije el pin del centro en{' '}
          <code>/admin/empresa</code>.
        </div>
      )}

      {props.savedNotice && (
        <div
          role="status"
          data-testid="dispatch-saved-notice"
          className="flex items-center gap-2 border-b border-[var(--border)] bg-[var(--ok-bg)] px-4 py-2 text-[12.5px] text-[var(--ok-fg)]"
        >
          <span>{props.savedNotice}</span>
          <span className="flex-1" />
          <button
            type="button"
            onClick={props.onCloseSavedNotice}
            className="gk-focus cursor-pointer rounded-[8px] border border-[var(--ok-fg)] bg-[var(--card)] px-2 py-0.5 text-[11.5px] font-semibold text-[var(--ok-fg)]"
          >
            Cerrar aviso
          </button>
        </div>
      )}

      <BoardStrip
        board={props.board}
        readOnly={props.readOnly}
        timeZone={props.timeZone}
        error={props.boardError}
        streamNotice={props.streamNotice}
        onRetryStream={props.onRetryStream}
        onRetry={props.onRetryBoard}
        onOpenTrip={props.onOpenTrip}
        onAttend={props.onAttend}
      />
    </>
  );
}
