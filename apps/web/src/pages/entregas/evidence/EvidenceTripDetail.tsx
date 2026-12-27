import { Link } from 'react-router-dom';
import {
  formatTripFolio,
  type EvidenceTripDetail as EvidenceTripDetailData,
} from '@geokontrol/core';
import { formatDateTime } from '../../../lib/datetime.js';
import { EvidenceCard } from '../EvidenceCard.js';
import { CrewCorrectionForm } from '../CrewCorrectionForm.js';
import {
  counterBlockMessage,
  reconciliationBanner,
} from './shared.js';

export interface EvidenceTripDetailProps {
  selectedTripId: string;
  readOnly: boolean;
  detailLoading: boolean;
  detailError: string | null;
  detail: EvidenceTripDetailData | null;
  highlightOrderId: string | null;
  crewStrip: { tone: 'ok' | 'danger'; text: string } | null;
  crewFormOpen: boolean;
  onClose: () => void;
  onRetryDetail: (tripId: string) => void | Promise<unknown>;
  onOpenCrewForm: () => void;
  onCancelCrewForm: () => void;
  onCrewSaved: (nextOperatorName: string) => void | Promise<void>;
}

export function EvidenceTripDetail({
  selectedTripId,
  readOnly,
  detailLoading,
  detailError,
  detail,
  highlightOrderId,
  crewStrip,
  crewFormOpen,
  onClose,
  onRetryDetail,
  onOpenCrewForm,
  onCancelCrewForm,
  onCrewSaved,
}: EvidenceTripDetailProps) {
  return (
    <section
      data-testid="trip-evidence-detail"
      className="flex flex-col gap-3 rounded-[12px] border border-[var(--border)] border-l-4 border-l-[var(--primary)] bg-[var(--card)] p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="m-0 text-[16px] font-bold">Evidencia de entrega</h2>
        <button
          type="button"
          onClick={onClose}
          className="gk-focus h-8 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 text-[12.5px] font-semibold text-[var(--ink)]"
        >
          Cerrar
        </button>
      </div>
      <p className="m-0 text-[12px] text-[var(--ink-muted)]">
        Solo se muestra lo sincronizado; los pendientes de la cola del teléfono no aparecen
        aquí.
      </p>
      {detailLoading && (
        <div role="status" className="text-[12.5px] text-[var(--ink-muted)]">
          Cargando evidencia del viaje…
        </div>
      )}
      {detailError && (
        <div role="alert" className="text-[12.5px] text-[var(--danger-fg)]">
          {detailError}{' '}
          {detailError !== 'El viaje ya no está disponible.' && (
            <button
              type="button"
              className="gk-focus font-semibold underline"
              onClick={() => void onRetryDetail(selectedTripId)}
            >
              Reintentar
            </button>
          )}
        </div>
      )}
      {detail && detail.trip.tripId === selectedTripId && (
        <>
          <div className="flex flex-wrap items-center gap-2 text-[12.5px] text-[var(--ink)]">
            <span className="font-mono font-bold">
              {formatTripFolio(detail.trip.tripNumber)}
            </span>
            <span>{detail.trip.operationalDate}</span>
            <span>
              {detail.crew.unit.code}
              {detail.crew.unit.plate ? ` · ${detail.crew.unit.plate}` : ''}
            </span>
            <span className="rounded-full bg-[var(--muted)] px-2 py-0.5 text-[11px] font-bold">
              {detail.trip.status}
            </span>
            {detail.verdict && (
              <span className="rounded-full bg-[var(--muted)] px-2 py-0.5 text-[11px] font-bold">
                {`${detail.verdict.verdict ?? 'sin dato'} · ${detail.verdict.frozen ? 'congelado' : 'en conciliación'}`}
              </span>
            )}
            <span>{formatDateTime(detail.trip.plannedDepartureAt)}</span>
          </div>

          {(() => {
            const banner = reconciliationBanner(detail);
            const toneClass =
              banner.tone === 'ok'
                ? 'bg-[var(--ok-bg)] text-[var(--ok-fg)] border-[var(--ok-fg)]'
                : banner.tone === 'warn'
                  ? 'bg-[var(--warn-bg)] text-[var(--warn-fg)] border-[var(--warn-fg)]'
                  : 'bg-[var(--surface)] text-[var(--ink)] border-[var(--border)]';
            return (
              <div
                role="status"
                className={`rounded-[8px] border p-3 text-[12.5px] ${toneClass}`}
              >
                {banner.text}
              </div>
            );
          })()}

          {crewStrip && (
            <div
              role={crewStrip.tone === 'ok' ? 'status' : 'alert'}
              className={`rounded-[8px] border p-3 text-[12.5px] ${
                crewStrip.tone === 'ok'
                  ? 'border-[var(--ok-fg)] bg-[var(--ok-bg)] text-[var(--ok-fg)]'
                  : 'border-[var(--danger-fg)] bg-[var(--danger-bg)] text-[var(--ink)]'
              }`}
            >
              {crewStrip.text}
            </div>
          )}

          {!readOnly && (
            <div className="flex flex-wrap items-center gap-2">
              {detail.eligibility.canCaptureCounter ? (
                <Link
                  to={`/entregas/mostrador?trip=${detail.trip.tripId}`}
                  className="gk-focus inline-flex h-9 items-center rounded-[8px] bg-[var(--primary)] px-3 text-[12.5px] font-bold text-[var(--primary-fg)]"
                >
                  Capturar en mostrador
                </Link>
              ) : (
                <button
                  type="button"
                  disabled
                  title={counterBlockMessage(detail)}
                  className="gk-focus h-9 rounded-[8px] bg-[var(--primary)] px-3 text-[12.5px] font-bold text-[var(--primary-fg)] opacity-50"
                >
                  Capturar en mostrador
                </button>
              )}
              {!detail.eligibility.canCaptureCounter && (
                <span className="text-[12px] text-[var(--ink-muted)]">
                  {counterBlockMessage(detail)}
                </span>
              )}
              {detail.trip.status === 'cerrado' &&
                detail.eligibility.canCorrectCrew &&
                !crewFormOpen && (
                  <button
                    type="button"
                    onClick={onOpenCrewForm}
                    className="gk-focus h-9 rounded-[8px] border border-[var(--primary)] bg-[var(--card)] px-3 text-[12.5px] font-bold text-[var(--ink)]"
                  >
                    Corregir tripulación
                  </button>
                )}
              {(detail.trip.status === 'asignado' || detail.trip.status === 'en_curso') && (
                <span className="text-[12px] text-[var(--ink-muted)]">
                  La tripulación de un viaje en curso o asignado se corrige desde Despacho.
                </span>
              )}
            </div>
          )}

          <div className="rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-3 text-[12.5px]">
            <div className="font-semibold">Tripulación vigente</div>
            <div>{`Operador: ${detail.crew.operator.fullName}`}</div>
            <div>
              {detail.crew.assistants.length > 0
                ? `Ayudantes: ${detail.crew.assistants.map((item) => item.fullName).join(', ')}`
                : 'Sin ayudantes'}
            </div>
            <div>{`Unidad: ${detail.crew.unit.code}${detail.crew.unit.plate ? ` · ${detail.crew.unit.plate}` : ''}`}</div>
            <div className="mt-1 text-[11.5px] text-[var(--ink-muted)]">
              La unidad no cambia al corregir tripulación (INV-19). La identidad del operador
              de los eventos de entrega se lee de la tripulación vigente; la evidencia no se
              reescribe.
            </div>
          </div>

          {!readOnly &&
            crewFormOpen &&
            detail.trip.status === 'cerrado' &&
            detail.eligibility.canCorrectCrew && (
              <CrewCorrectionForm
                detail={detail}
                onCancel={onCancelCrewForm}
                onSaved={(nextOperatorName) => void onCrewSaved(nextOperatorName)}
              />
            )}

          {(detail.crewHistory.length > 0 || detail.trip.status === 'cerrado') && (
            <div
              data-testid="crew-history-list"
              className="rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-3 text-[12.5px]"
            >
              <div className="font-semibold">Historial de correcciones</div>
              {detail.crewHistory.length === 0 ? (
                <div className="text-[var(--ink-muted)]">Sin correcciones de tripulación.</div>
              ) : (
                <ul className="m-0 flex list-none flex-col gap-2 p-0">
                  {detail.crewHistory.map((entry) => (
                    <li key={entry.id} className="rounded-[6px] border border-[var(--border)] bg-[var(--card)] p-2">
                      <div className="font-semibold">
                        {`Corrección · ${entry.author.fullName} · ${formatDateTime(entry.correctedAt)}`}
                      </div>
                      <div>{`Antes: Operador ${entry.previous.operatorFullName || 'sin dato'} · Ayudantes: ${entry.previous.assistantNames.length > 0 ? entry.previous.assistantNames.join(', ') : 'sin ayudantes'}`}</div>
                      <div>{`Después: Operador ${entry.next.operatorFullName || 'sin dato'} · Ayudantes: ${entry.next.assistantNames.length > 0 ? entry.next.assistantNames.join(', ') : 'sin ayudantes'}`}</div>
                      <div className="text-[var(--ink-muted)]">
                        {`Motivo: ${entry.reason ?? 'Sin motivo'}`}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              <div className="mt-1 text-[11.5px] text-[var(--ink-muted)]">
                El historial es de solo adición; las correcciones anteriores no se borran. La
                evidencia de entrega no se reescribe.
              </div>
            </div>
          )}

          <div className="text-[13px] font-bold">Evidencia por pedido</div>
          <div className="flex flex-col gap-3">
            {detail.stops.length === 0 && (
              <div className="text-[12.5px] text-[var(--ink-muted)]">
                Este viaje no tiene paradas de entrega.
              </div>
            )}
            {detail.stops.map((stop) => (
              <div key={stop.tripStopId} className="flex flex-col gap-2">
                <div className="text-[13px] font-bold">
                  {`Parada ${stop.sequence}${stop.label ? ` · ${stop.label}` : ''}`}
                </div>
                {stop.orders.map((order) => {
                  const highlighted = highlightOrderId === order.orderId;
                  return (
                    <div
                      key={order.orderId}
                      id={`evidence-order-${order.orderId}`}
                      data-testid={`evidence-order-${order.orderId}`}
                      data-highlighted={highlighted ? 'true' : undefined}
                      className={`flex flex-col gap-2 rounded-[10px] border p-3 ${
                        highlighted
                          ? 'border-[var(--primary)] ring-2 ring-[var(--primary)]'
                          : 'border-[var(--border)]'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono text-[12.5px] font-bold">
                          {order.erpFolio}
                        </span>
                        <span className="rounded-full bg-[var(--muted)] px-2 py-0.5 text-[11px] font-bold text-[var(--ink)]">
                          {order.orderStatus}
                        </span>
                      </div>
                      {order.event ? (
                        <EvidenceCard event={order.event} erpFolio={order.erpFolio} />
                      ) : (
                        <div className="rounded-[8px] border border-dashed border-[var(--border)] p-2.5 text-[12.5px] text-[var(--ink-muted)]">
                          <div className="font-semibold text-[var(--ink)]">
                            Sin evento de entrega.
                          </div>
                          <div>
                            No todos los pedidos tienen evento: los pedidos no entregados o la
                            parte no entregada de una entrega parcial no lo reciben; la ausencia
                            de evento no es un error.
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
          <p className="m-0 text-[11.5px] text-[var(--ink-muted)]">
            Solo se muestra lo sincronizado; los elementos pendientes de la cola del teléfono
            no aparecen aquí (E03-REQ-54). No hay botones de editar ni borrar en la evidencia
            (INV-16).
          </p>
        </>
      )}
    </section>
  );
}
