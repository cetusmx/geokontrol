import type { FormEvent } from 'react';
import type {
  MobileDeviceDetail,
  MobileDeviceSummary,
  ReportedQueueItem,
  TripSummary,
} from '@geokontrol/core';
import { formatDateTime } from '../../../lib/datetime.js';
import { DiscardAuditList } from './DiscardAuditList.js';
import { QueueReportSection } from './QueueReportSection.js';
import {
  STATUS_LABELS,
  statusPillClass,
  tripLabel,
  tripOptionLabel,
} from './shared.js';

export interface PhoneDetailPanelProps {
  selectedId: string;
  detailLoading: boolean;
  detailError: string | null;
  detail: MobileDeviceDetail | null;
  busy: boolean;
  aliasDraft: string;
  confirmRevoke: boolean;
  publishOtherOpen: boolean;
  publishTripId: string;
  eligibleTrips: TripSummary[];
  reportedQueueItems: ReportedQueueItem[];
  activeElementIds: Set<string>;
  elementTarget: ReportedQueueItem | null;
  elementReason: string;
  elementError: string | null;
  confirmDiscard: boolean;
  discardQuantity: string;
  discardBalance: number;
  onClose: () => void;
  onOpenReissue: (
    device: MobileDeviceSummary,
    mode: 'revalidate' | 'other',
  ) => void;
  onRequestRevoke: () => void;
  onCancelRevoke: () => void;
  onRevoke: () => void | Promise<void>;
  onOpenPublishOther: () => void;
  onCancelPublishOther: () => void;
  onPublishTripIdChange: (value: string) => void;
  onPublishOther: (event: FormEvent) => void | Promise<void>;
  onAliasDraftChange: (value: string) => void;
  onSaveAlias: () => void | Promise<void>;
  onSelectElement: (item: ReportedQueueItem) => void;
  onCancelElement: () => void;
  onElementReasonChange: (value: string) => void;
  onElementDiscard: () => void | Promise<void>;
  onOpenDiscardConfirm: () => void;
  onCancelDiscardConfirm: () => void;
  onDiscardQuantityChange: (value: string) => void;
  onDiscard: () => void | Promise<void>;
}

export function PhoneDetailPanel({
  selectedId,
  detailLoading,
  detailError,
  detail,
  busy,
  aliasDraft,
  confirmRevoke,
  publishOtherOpen,
  publishTripId,
  eligibleTrips,
  reportedQueueItems,
  activeElementIds,
  elementTarget,
  elementReason,
  elementError,
  confirmDiscard,
  discardQuantity,
  discardBalance,
  onClose,
  onOpenReissue,
  onRequestRevoke,
  onCancelRevoke,
  onRevoke,
  onOpenPublishOther,
  onCancelPublishOther,
  onPublishTripIdChange,
  onPublishOther,
  onAliasDraftChange,
  onSaveAlias,
  onSelectElement,
  onCancelElement,
  onElementReasonChange,
  onElementDiscard,
  onOpenDiscardConfirm,
  onCancelDiscardConfirm,
  onDiscardQuantityChange,
  onDiscard,
}: PhoneDetailPanelProps) {
  return (
    <section
      id="phone-drawer"
      aria-label="Ficha del teléfono"
      className="rounded-[10px] border border-t border-[var(--border)] border-l-4 border-l-[var(--primary)] bg-[var(--surface)] p-4"
    >
      {detailLoading && !detail ? (
        <div role="status" className="text-[13px] text-[var(--ink-muted)]">
          Cargando detalle del teléfono…
        </div>
      ) : detailError ? (
        <div role="alert" className="flex flex-col items-start gap-2">
          <div className="rounded-[8px] border border-[var(--danger-fg)] bg-[var(--danger-bg)] px-3 py-2 text-[12.5px] text-[var(--danger-fg)]">
            {detailError}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="gk-focus h-9 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3 text-[12.5px] font-semibold"
          >
            Cerrar
          </button>
        </div>
      ) : detail ? (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="m-0 text-[16px] font-bold">Teléfono · {detail.alias}</h3>
              <div className="mt-1.5 flex flex-wrap gap-1.5 text-[11px] font-bold">
                <span
                  className={`rounded-full px-2.5 py-0.5 ${statusPillClass(detail.status)}`}
                >
                  {STATUS_LABELS[detail.status]}
                </span>
                {detail.publishedTrip && (
                  <span className="rounded-full bg-[var(--muted)] px-2.5 py-0.5">
                    {tripLabel(detail)}
                  </span>
                )}
                {detail.lastQueue && (
                  <span className="rounded-full bg-[var(--warn-bg)] px-2.5 py-0.5 text-[var(--warn-fg)]">
                    cola pendiente (último conteo conocido) {detail.lastQueue.total} elementos
                  </span>
                )}
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {detail.status === 'revocado' ? (
                <button
                  type="button"
                  onClick={() => onOpenReissue(detail, 'revalidate')}
                  className="gk-focus h-9 rounded-[8px] border border-[var(--primary)] bg-[var(--primary)] px-3 text-[12.5px] font-semibold text-[var(--primary-fg)]"
                >
                  Generar código para re-vincular
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onRequestRevoke}
                  className="gk-focus h-9 rounded-[8px] border border-[var(--danger-fg)] bg-[var(--danger-bg)] px-3 text-[12.5px] font-semibold text-[var(--danger-fg)]"
                >
                  Revocar teléfono
                </button>
              )}
              <button
                type="button"
                onClick={onOpenPublishOther}
                className="gk-focus h-9 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3 text-[12.5px] font-semibold"
              >
                Publicar otro viaje
              </button>
              <button
                type="button"
                onClick={onClose}
                className="gk-focus h-9 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3 text-[12.5px] font-semibold"
              >
                Cerrar
              </button>
            </div>
          </div>

          {confirmRevoke && (
            <div
              role="alertdialog"
              aria-label="Confirmar revocación"
              className="rounded-[10px] border border-[var(--danger-fg)] bg-[var(--card)] p-3"
            >
              <div className="text-[13.5px] font-bold">¿Revocar este teléfono?</div>
              <p className="mt-1 text-[12.5px]">
                El acceso se corta al instante: toda lectura y sincronización se rechaza. La
                cola local (último conteo conocido:{' '}
                <strong>
                  {detail.lastQueue
                    ? `${detail.lastQueue.total} elementos al ${formatDateTime(detail.lastQueue.reportedAt)}`
                    : 'sin conteo reportado'}
                </strong>
                ) se conserva en el teléfono y no se borra. Sin conexión no se conoce el estado
                actual; el descarte es una instrucción que se aplica al re-vincular y sin
                contacto no hay borrado remoto. Para usarlo de nuevo, genera un código y
                re-vincúlalo.
              </p>
              <div className="mt-2 flex gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={onCancelRevoke}
                  className="gk-focus h-9 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3 text-[12.5px] font-semibold"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void onRevoke()}
                  className="gk-focus h-9 rounded-[8px] border border-[var(--danger-fg)] bg-[var(--danger-bg)] px-3 text-[12.5px] font-semibold text-[var(--danger-fg)]"
                >
                  {busy ? 'Revocando…' : 'Revocar teléfono'}
                </button>
              </div>
            </div>
          )}

          {publishOtherOpen && (
            <form
              onSubmit={(event) => void onPublishOther(event)}
              className="rounded-[10px] border border-[var(--accent)] bg-[var(--card)] p-3"
            >
              <div className="text-[13.5px] font-bold">Publicar otro viaje a este teléfono</div>
              <p className="mt-1 text-[12.5px]">
                Al canjear el nuevo código, este teléfono mostrará únicamente la hoja de ruta
                del viaje nuevo (reemplaza la hoja visible), pero <strong>no borra la cola local</strong>:
                los pendientes del viaje anterior siguen visibles con su estado hasta
                sincronizarse o descartarse.
              </p>
              <label className="mt-2 flex max-w-[380px] flex-col gap-1 text-[12.5px]">
                <span className="text-[11.5px] font-bold">
                  Viaje publicado <span className="text-[var(--danger-fg)]">*</span>
                </span>
                <select
                  value={publishTripId}
                  onChange={(event) => onPublishTripIdChange(event.target.value)}
                  className="h-9 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 text-[13px]"
                >
                  <option value="">Selecciona un viaje</option>
                  {eligibleTrips.map((trip) => (
                    <option key={trip.id} value={trip.id}>
                      {tripOptionLabel(trip)}
                    </option>
                  ))}
                </select>
              </label>
              <div className="mt-2 flex gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={onCancelPublishOther}
                  className="gk-focus h-9 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3 text-[12.5px] font-semibold"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="gk-focus h-9 rounded-[8px] border border-[var(--accent)] bg-[var(--accent)] px-3 text-[12.5px] font-semibold text-[var(--accent-fg)]"
                >
                  {busy ? 'Generando…' : 'Generar código de emparejamiento'}
                </button>
              </div>
            </form>
          )}

          <section aria-label="Alias y datos" className="grid gap-3 md:grid-cols-2">
            <div className="rounded-[10px] border border-[var(--border)] bg-[var(--card)] p-3">
              <h4 className="m-0 text-[11px] font-bold uppercase tracking-wide text-[var(--ink-muted)]">
                Alias operativo
              </h4>
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  void onSaveAlias();
                }}
                className="mt-2 flex items-end gap-2"
              >
                <label className="flex flex-1 flex-col gap-1 text-[12px]">
                  <span className="font-bold">Alias</span>
                  <input
                    value={aliasDraft}
                    onChange={(event) => onAliasDraftChange(event.target.value)}
                    maxLength={60}
                    className="h-9 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 text-[13px]"
                  />
                </label>
                <button
                  type="submit"
                  disabled={busy || aliasDraft.trim() === ''}
                  className="gk-focus h-9 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3 text-[12.5px] font-semibold"
                >
                  Guardar alias
                </button>
              </form>
              <p className="mt-1.5 text-[11px] text-[var(--ink-muted)]">
                Etiqueta operativa editable; no identifica al operador. La identidad del
                operador sale del viaje y su corrección.
              </p>
            </div>
            <div className="rounded-[10px] border border-[var(--border)] bg-[var(--card)] p-3 text-[12px]">
              <h4 className="m-0 text-[11px] font-bold uppercase tracking-wide text-[var(--ink-muted)]">
                Contacto y publicación
              </h4>
              <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
                <dt className="text-[var(--ink-muted)]">Viaje publicado</dt>
                <dd className="m-0 font-semibold">{tripLabel(detail)}</dd>
                <dt className="text-[var(--ink-muted)]">Último contacto</dt>
                <dd className="m-0 tabular-nums">{formatDateTime(detail.lastContactAt)}</dd>
                <dt className="text-[var(--ink-muted)]">Última sincronización</dt>
                <dd className="m-0 tabular-nums">{formatDateTime(detail.lastSyncAt)}</dd>
                <dt className="text-[var(--ink-muted)]">App</dt>
                <dd className="m-0">
                  {detail.appVersion
                    ? `${detail.appVersion} (${detail.appBuild ?? 0})`
                    : 'sin dato'}
                </dd>
                <dt className="text-[var(--ink-muted)]">Modelo / sistema</dt>
                <dd className="m-0">
                  {[detail.deviceModel, detail.osVersion].filter(Boolean).join(' · ') || 'sin dato'}
                </dd>
              </dl>
            </div>
          </section>

          <QueueReportSection
            detail={detail}
            reportedQueueItems={reportedQueueItems}
            activeElementIds={activeElementIds}
            elementTarget={elementTarget}
            elementReason={elementReason}
            elementError={elementError}
            busy={busy}
            confirmDiscard={confirmDiscard}
            discardQuantity={discardQuantity}
            discardBalance={discardBalance}
            onSelectElement={onSelectElement}
            onCancelElement={onCancelElement}
            onElementReasonChange={onElementReasonChange}
            onElementDiscard={onElementDiscard}
            onOpenDiscardConfirm={onOpenDiscardConfirm}
            onCancelDiscardConfirm={onCancelDiscardConfirm}
            onDiscardQuantityChange={onDiscardQuantityChange}
            onDiscard={onDiscard}
          />

          <DiscardAuditList instructions={detail.discardInstructions} />
        </div>
      ) : null}
    </section>
  );
}
