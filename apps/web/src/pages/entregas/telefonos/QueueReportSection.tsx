import {
  formatTripFolio,
  isPermanentQueueErrorCode,
  type MobileDeviceDetail,
  type ReportedQueueItem,
} from '@geokontrol/core';
import { formatDateTime } from '../../../lib/datetime.js';
import { QUEUE_KIND_LABELS } from './shared.js';

export interface QueueReportSectionProps {
  detail: MobileDeviceDetail;
  reportedQueueItems: ReportedQueueItem[];
  activeElementIds: Set<string>;
  elementTarget: ReportedQueueItem | null;
  elementReason: string;
  elementError: string | null;
  busy: boolean;
  confirmDiscard: boolean;
  discardQuantity: string;
  discardBalance: number;
  onSelectElement: (item: ReportedQueueItem) => void;
  onCancelElement: () => void;
  onElementReasonChange: (value: string) => void;
  onElementDiscard: () => void | Promise<void>;
  onOpenDiscardConfirm: () => void;
  onCancelDiscardConfirm: () => void;
  onDiscardQuantityChange: (value: string) => void;
  onDiscard: () => void | Promise<void>;
}

export function QueueReportSection({
  detail,
  reportedQueueItems,
  activeElementIds,
  elementTarget,
  elementReason,
  elementError,
  busy,
  confirmDiscard,
  discardQuantity,
  discardBalance,
  onSelectElement,
  onCancelElement,
  onElementReasonChange,
  onElementDiscard,
  onOpenDiscardConfirm,
  onCancelDiscardConfirm,
  onDiscardQuantityChange,
  onDiscard,
}: QueueReportSectionProps) {
  return (
    <section
      aria-label="Cola pendiente"
      className="rounded-[10px] border border-[var(--border)] bg-[var(--card)] p-3"
    >
      <h4 className="m-0 text-[11px] font-bold uppercase tracking-wide text-[var(--ink-muted)]">
        Cola pendiente · último conteo conocido
      </h4>
      {detail.lastQueue ? (
        <>
          <div className="mt-2 grid grid-cols-2 gap-2 md:grid-cols-4">
            <div className="rounded-[8px] border border-[var(--border)] p-2">
              <span className="block text-[10.5px] font-bold uppercase text-[var(--ink-muted)]">
                Total
              </span>
              <span className="text-[17px] font-bold tabular-nums">
                {detail.lastQueue.total}
              </span>
            </div>
            <div className="rounded-[8px] border border-[var(--border)] p-2">
              <span className="block text-[10.5px] font-bold uppercase text-[var(--ink-muted)]">
                Pendientes
              </span>
              <span className="text-[17px] font-bold tabular-nums">
                {detail.lastQueue.pending}
              </span>
            </div>
            <div className="rounded-[8px] border border-[var(--border)] p-2">
              <span className="block text-[10.5px] font-bold uppercase text-[var(--ink-muted)]">
                Errores
              </span>
              <span className="text-[17px] font-bold tabular-nums">
                {detail.lastQueue.error}
              </span>
            </div>
            <div className="rounded-[8px] border border-[var(--border)] p-2">
              <span className="block text-[10.5px] font-bold uppercase text-[var(--ink-muted)]">
                Reportado
              </span>
              <span className="text-[12px] font-semibold tabular-nums">
                {formatDateTime(detail.lastQueue.reportedAt)}
              </span>
            </div>
          </div>
          <p className="mt-2 text-[11.5px] text-[var(--ink-muted)]">
            Último conteo conocido con su hora. Sin conexión no se conoce el estado actual
            del teléfono.
          </p>
        </>
      ) : (
        <p className="mt-2 text-[12.5px] text-[var(--ink-muted)]">
          Sin conteo reportado. Sin conexión no se conoce el estado actual de la cola.
        </p>
      )}

      <div className="mt-4">
        <h4 className="m-0 text-[11px] font-bold uppercase tracking-wide text-[var(--ink-muted)]">
          Inventario reportado por el teléfono
        </h4>
        <p className="mt-1 text-[11.5px] text-[var(--ink-muted)]">
          Último inventario reportado en queue-status/sync. Es una caché de lectura: sin
          conexión no se conoce el estado actual del teléfono y el servidor no borra la
          cola local.
        </p>
        {reportedQueueItems.length === 0 ? (
          <p className="mt-2 text-[12px] text-[var(--ink-muted)]">
            Sin elementos reportados por el teléfono.
          </p>
        ) : (
          <ul className="mt-2 flex list-none flex-col gap-1.5 p-0">
            {reportedQueueItems.map((item) => {
              const permanent =
                item.status === 'error' &&
                Boolean(item.errorCode) &&
                isPermanentQueueErrorCode(item.errorCode);
              const selecting = elementTarget?.id === item.id;
              return (
                <li
                  key={item.id}
                  className="rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2.5 py-2 text-[12px]"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold">
                      {QUEUE_KIND_LABELS[item.kind]} · {item.id}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10.5px] font-bold ${
                        item.status === 'error'
                          ? 'bg-[var(--danger-bg)] text-[var(--danger-fg)]'
                          : 'bg-[var(--warn-bg)] text-[var(--warn-fg)]'
                      }`}
                    >
                      {item.status === 'error'
                        ? permanent
                          ? 'error permanente'
                          : 'error transitorio'
                        : 'pendiente'}
                    </span>
                  </div>
                  <div className="mt-1 text-[11.5px] text-[var(--ink-muted)]">
                    {item.errorCode
                      ? `Error: ${item.errorCode}${item.errorMessage ? ` · ${item.errorMessage}` : ''}`
                      : 'Sin error reportado'}
                  </div>
                  <div className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
                    Viaje {item.tripId ?? 'sin dato'} · unidad {item.unitId ?? 'sin dato'} ·
                    capturado {formatDateTime(item.capturedAt)} · reportado{' '}
                    {formatDateTime(item.reportedAt)}
                  </div>
                  {permanent && !activeElementIds.has(item.id) && (
                    <div className="mt-2">
                      {!selecting ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => onSelectElement(item)}
                          className="gk-focus h-9 rounded-[8px] border border-[var(--danger-fg)] bg-[var(--danger-bg)] px-3 text-[12px] font-semibold text-[var(--danger-fg)] disabled:opacity-55"
                        >
                          Instruir descarte por elemento…
                        </button>
                      ) : (
                        <div className="rounded-[10px] border border-[var(--danger-fg)] bg-[var(--danger-bg)] p-3 text-[var(--danger-fg)]">
                          <div className="text-[12.5px] font-bold">
                            Instrucción explícita por elemento
                          </div>
                          <p className="mt-1 text-[11.5px]">
                            Se registrará autor, hora del servidor, id, tipo, error y motivo
                            obligatorio. La app solo retirará este elemento exacto al
                            recibir la instrucción; no hay descarte silencioso.
                          </p>
                          <label className="mt-2 flex flex-col gap-1 text-[12px]">
                            <span className="font-bold">
                              Motivo obligatorio (1..500)
                            </span>
                            <textarea
                              aria-label="Motivo del descarte por elemento"
                              value={elementReason}
                              maxLength={500}
                              onChange={(event) => onElementReasonChange(event.target.value)}
                              rows={2}
                              className="rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1.5 text-[13px] text-[var(--ink)]"
                            />
                          </label>
                          {elementError && (
                            <div
                              role="alert"
                              className="mt-1 text-[11.5px] font-bold text-[var(--danger-fg)]"
                            >
                              {elementError}
                            </div>
                          )}
                          <div className="mt-2 flex flex-wrap gap-2">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={onCancelElement}
                              className="gk-focus h-9 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3 text-[12px] font-semibold text-[var(--ink)]"
                            >
                              Cancelar
                            </button>
                            <button
                              type="button"
                              disabled={busy || elementReason.trim().length === 0}
                              onClick={() => void onElementDiscard()}
                              className="gk-focus h-9 rounded-[8px] border border-[var(--danger-fg)] bg-[var(--danger-fg)] px-3 text-[12px] font-semibold text-[var(--card)] disabled:opacity-55"
                            >
                              {busy ? 'Registrando…' : 'Confirmar descarte por elemento'}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                  {permanent && activeElementIds.has(item.id) && (
                    <div className="mt-1.5 text-[11.5px] font-semibold text-[var(--ink-muted)]">
                      Ya existe una instrucción activa para este elemento.
                    </div>
                  )}
                  {!permanent && (
                    <div className="mt-1.5 text-[11.5px] text-[var(--ink-muted)]">
                      No elegible para descarte por elemento: está pendiente o su error
                      es transitorio y mantiene el reintento.
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {detail.lastQueue && detail.lastQueue.total > 0 && (
        <div className="mt-3">
          {!confirmDiscard ? (
            <button
              type="button"
              disabled={discardBalance <= 0}
              onClick={onOpenDiscardConfirm}
              className="gk-focus h-9 rounded-[8px] border border-[var(--border)] bg-[var(--warn-bg)] px-3 text-[12px] font-semibold text-[var(--warn-fg)] disabled:opacity-55"
            >
              Descartar pendientes…
            </button>
          ) : (
            <div className="rounded-[10px] border border-[var(--warn-fg)] bg-[var(--warn-bg)] p-3 text-[var(--warn-fg)]">
              <div className="text-[13px] font-bold">Confirmar descarte explícito</div>
              <p className="mt-1 text-[12px]">
                Se registrará la instrucción de descartar hasta la cantidad indicada de
                pendientes no sincronizables del teléfono de{' '}
                <strong>
                  {detail.publishedTrip
                    ? formatTripFolio(detail.publishedTrip.tripNumber)
                    : 'sin viaje publicado'}
                </strong>
                , con autor ({'usuario de sesión'}), hora del servidor y cantidad. La
                instrucción se aplicará cuando el teléfono se re-vinculé; sin contacto no
                hay borrado remoto. Los elementos descartados no se sincronizarán. Esta
                acción no se puede deshacer.
              </p>
              <label className="mt-2 flex max-w-[220px] flex-col gap-1 text-[12px]">
                <span className="font-bold">Cantidad a descartar (máx. {discardBalance})</span>
                <input
                  type="number"
                  min={1}
                  max={discardBalance}
                  value={discardQuantity}
                  onChange={(event) => onDiscardQuantityChange(event.target.value)}
                  className="h-9 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 text-[13px] text-[var(--ink)]"
                />
              </label>
              <div className="mt-2 flex gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={onCancelDiscardConfirm}
                  className="gk-focus h-9 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3 text-[12.5px] font-semibold text-[var(--ink)]"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void onDiscard()}
                  className="gk-focus h-9 rounded-[8px] border border-[var(--primary)] bg-[var(--primary)] px-3 text-[12.5px] font-semibold text-[var(--primary-fg)]"
                >
                  {busy ? 'Registrando…' : 'Confirmar descarte'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
