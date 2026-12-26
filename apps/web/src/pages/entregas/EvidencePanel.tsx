import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  formatTripFolio,
  getTodayInTimezone,
  type DeliveryChannel,
  type EvidenceTripDetail,
  type EvidenceTripListResponse,
  type EvidenceTripSummary,
  type TripStatus,
} from '@geokontrol/core';
import { ApiError, api, formatApiError } from '../../lib/api.js';
import { APP_TIMEZONE, formatDateTime } from '../../lib/datetime.js';
import { EvidenceCard } from './EvidenceCard.js';

const CHANNELS: DeliveryChannel[] = ['campo', 'mostrador'];
const STATUSES: TripStatus[] = ['asignado', 'en_curso', 'cerrado', 'cancelado'];

function verdictLabel(trip: EvidenceTripSummary): string {
  if (!trip.verdict) return 'Sin veredicto (pendiente de evaluación)';
  const frozen = trip.verdict.frozen ? 'congelado' : 'en conciliación';
  return `${trip.verdict.verdict ?? 'sin dato'} · ${frozen}`;
}

function channelsLabel(trip: EvidenceTripSummary): string {
  return trip.channels.length > 0 ? trip.channels.join(', ') : 'Sin eventos sincronizados';
}

export function EvidencePanel({ readOnly = false }: { readOnly?: boolean }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTrip = searchParams.get('trip')?.toLowerCase() ?? null;
  const [list, setList] = useState<EvidenceTripListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const listRequestIdRef = useRef(0);
  const detailRequestIdRef = useRef(0);

  const [search, setSearch] = useState('');
  const [date, setDate] = useState(getTodayInTimezone(APP_TIMEZONE));
  const [channel, setChannel] = useState<DeliveryChannel | ''>('');
  const [status, setStatus] = useState<TripStatus | ''>('');
  const [applied, setApplied] = useState<{
    search?: string;
    date?: string;
    channel?: DeliveryChannel;
    status?: TripStatus;
  }>({ date: getTodayInTimezone(APP_TIMEZONE) });

  const [selectedTripId, setSelectedTripId] = useState<string | null>(initialTrip);
  const [detail, setDetail] = useState<EvidenceTripDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const loadList = useCallback(async (signal?: AbortSignal) => {
    const requestId = ++listRequestIdRef.current;
    setLoading(true);
    setError(null);
    setForbidden(false);
    try {
      const response = await api.listEvidenceTrips(applied, { signal });
      if (requestId !== listRequestIdRef.current) return;
      setList(response);
    } catch (err) {
      if (requestId !== listRequestIdRef.current) return;
      if (err instanceof DOMException && err.name === 'AbortError') return;
      if (err instanceof ApiError && err.status === 403) {
        setForbidden(true);
        setList(null);
      } else {
        setError(formatApiError(err, 'No se pudo cargar la evidencia de entrega.'));
      }
    } finally {
      if (requestId === listRequestIdRef.current) setLoading(false);
    }
  }, [applied]);

  useEffect(() => {
    const controller = new AbortController();
    void loadList(controller.signal);
    return () => controller.abort();
  }, [loadList]);

  const loadMore = useCallback(async () => {
    if (!list?.nextCursor || loadingMore) return;
    setLoadingMore(true);
    setError(null);
    try {
      const response = await api.listEvidenceTrips({
        ...applied,
        cursor: list.nextCursor,
      });
      setList((prev) =>
        prev
          ? {
              items: [...prev.items, ...response.items],
              counts: response.counts,
              nextCursor: response.nextCursor,
              serverTime: response.serverTime,
            }
          : response,
      );
    } catch (err) {
      setError(formatApiError(err, 'No se pudo cargar la siguiente página de evidencia.'));
    } finally {
      setLoadingMore(false);
    }
  }, [applied, list?.nextCursor, loadingMore]);

  const loadDetail = useCallback(async (tripId: string, signal?: AbortSignal) => {
    const requestId = ++detailRequestIdRef.current;
    setDetailLoading(true);
    setDetailError(null);
    try {
      const response = await api.getEvidenceTripDetail(tripId, { signal });
      if (requestId !== detailRequestIdRef.current) return;
      setDetail(response);
    } catch (err) {
      if (requestId !== detailRequestIdRef.current) return;
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setDetailError(formatApiError(err, 'No se pudo cargar la evidencia del viaje.'));
    } finally {
      if (requestId === detailRequestIdRef.current) setDetailLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!selectedTripId) {
      setDetail(null);
      return;
    }
    const controller = new AbortController();
    void loadDetail(selectedTripId, controller.signal);
    return () => controller.abort();
  }, [selectedTripId, loadDetail]);

  const handleApply = (event: FormEvent) => {
    event.preventDefault();
    const next: typeof applied = {};
    if (search.trim()) next.search = search.trim();
    if (date.trim()) next.date = date.trim();
    if (channel) next.channel = channel;
    if (status) next.status = status;
    setApplied(next);
  };

  const handleClear = () => {
    setSearch('');
    const today = getTodayInTimezone(APP_TIMEZONE);
    setDate(today);
    setChannel('');
    setStatus('');
    setApplied({ date: today });
  };

  const openTrip = (tripId: string) => {
    setSelectedTripId(tripId);
    const next = new URLSearchParams(searchParams);
    next.set('trip', tripId);
    setSearchParams(next, { replace: true });
  };

  const closeTrip = () => {
    setSelectedTripId(null);
    setDetail(null);
    const next = new URLSearchParams(searchParams);
    next.delete('trip');
    setSearchParams(next, { replace: true });
  };

  if (forbidden) {
    return (
      <section className="rounded-[12px] border border-[var(--danger-fg)] bg-[var(--danger-bg)] p-6">
        <h2 className="m-0 text-[17px] font-bold">Sin permiso</h2>
        <p className="mt-2 text-[13px] text-[var(--ink)]">
          Tu rol no tiene acceso a la evidencia de entrega.
        </p>
      </section>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="m-0 text-[17px] font-bold">Evidencia de entrega</h2>
          {readOnly && (
            <span className="rounded-full border border-dashed border-[var(--border)] px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide">
              solo lectura
            </span>
          )}
        </div>
        {!loading && !error && list && (
          <span className="text-[12px] text-[var(--ink-muted)]">{`${list.counts.total} viajes`}</span>
        )}
      </div>
      <form
        onSubmit={handleApply}
        className="flex flex-wrap items-end gap-2 rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-3"
      >
        <label className="flex flex-col gap-1 text-[12px] font-semibold text-[var(--ink)]">
          Buscar
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Folio ERP, viaje o unidad"
            className="gk-focus h-9 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2 text-[13px] font-normal"
          />
        </label>
        <label className="flex flex-col gap-1 text-[12px] font-semibold text-[var(--ink)]">
          Fecha
          <input
            type="date"
            value={date}
            onChange={(event) => setDate(event.target.value)}
            className="gk-focus h-9 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2 text-[13px] font-normal"
          />
        </label>
        <label className="flex flex-col gap-1 text-[12px] font-semibold text-[var(--ink)]">
          Canal
          <select
            value={channel}
            onChange={(event) => setChannel(event.target.value as DeliveryChannel | '')}
            className="gk-focus h-9 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2 text-[13px] font-normal"
          >
            <option value="">Todos</option>
            {CHANNELS.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-[12px] font-semibold text-[var(--ink)]">
          Estado
          <select
            value={status}
            onChange={(event) => setStatus(event.target.value as TripStatus | '')}
            className="gk-focus h-9 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2 text-[13px] font-normal"
          >
            <option value="">Todos</option>
            {STATUSES.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
        <button
          type="submit"
          className="gk-focus h-9 rounded-[8px] bg-[var(--primary)] px-3 text-[12.5px] font-bold text-[var(--primary-fg)]"
        >
          Aplicar filtros
        </button>
        <button
          type="button"
          onClick={handleClear}
          className="gk-focus h-9 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3 text-[12.5px] font-semibold text-[var(--ink)]"
        >
          Limpiar filtros
        </button>
      </form>

      {loading && (
        <div role="status" className="rounded-[10px] border border-[var(--border)] bg-[var(--card)] p-4 text-[13px] text-[var(--ink-muted)]">
          Cargando evidencia…
        </div>
      )}
      {error && (
        <div role="alert" className="rounded-[10px] border border-[var(--danger-fg)] bg-[var(--danger-bg)] p-4 text-[13px] text-[var(--ink)]">
          {error}{' '}
          <button
            type="button"
            className="gk-focus font-semibold underline"
            onClick={() => void loadList()}
          >
            Reintentar
          </button>
        </div>
      )}

      {!loading && !error && list && (
        <section className="overflow-hidden rounded-[12px] border border-[var(--border)] bg-[var(--card)]">
          {list.items.length === 0 ? (
            <div className="p-4 text-[13px] text-[var(--ink-muted)]">
              {applied.search || applied.channel || applied.status
                ? 'Sin resultados con estos filtros. Limpia los filtros o amplía la búsqueda.'
                : `Sin viajes con paradas de entrega para ${applied.date ?? 'la fecha'}.`}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-[12.5px]">
                <thead>
                  <tr className="border-b border-[var(--border)] bg-[var(--surface)]">
                    <th scope="col" className="px-3 py-2 font-semibold">Viaje</th>
                    <th scope="col" className="px-3 py-2 font-semibold">Unidad</th>
                    <th scope="col" className="px-3 py-2 font-semibold">Estado</th>
                    <th scope="col" className="px-3 py-2 font-semibold">Veredicto</th>
                    <th scope="col" className="px-3 py-2 font-semibold">Pedidos con evidencia</th>
                    <th scope="col" className="px-3 py-2 font-semibold">Canales</th>
                  </tr>
                </thead>
                <tbody>
                  {list.items.map((trip) => {
                    const selected = trip.tripId === selectedTripId;
                    return (
                      <tr
                        key={trip.tripId}
                        data-testid={`evidence-trip-row-${trip.tripId}`}
                        aria-selected={selected}
                        onClick={() => openTrip(trip.tripId)}
                        className={`cursor-pointer border-b border-[var(--border)] ${
                          selected ? 'bg-[var(--muted)]' : ''
                        }`}
                      >
                        <td className="px-3 py-2 font-mono font-semibold">
                          <button
                            type="button"
                            aria-expanded={selected}
                            className="gk-focus cursor-pointer text-left font-mono font-semibold text-[var(--ink)] underline-offset-2 hover:underline"
                            onClick={(event) => {
                              event.stopPropagation();
                              openTrip(trip.tripId);
                            }}
                          >
                            {formatTripFolio(trip.tripNumber)}
                          </button>
                        </td>
                        <td className="px-3 py-2">
                          {trip.unit.code}
                          {trip.unit.plate ? ` · ${trip.unit.plate}` : ''}
                        </td>
                        <td className="px-3 py-2">{trip.status}</td>
                        <td className="px-3 py-2">{verdictLabel(trip)}</td>
                        <td className="px-3 py-2 tabular-nums">
                          {`${trip.ordersWithEvidenceCount} de ${trip.deliveryOrderCount}`}
                        </td>
                        <td className="px-3 py-2">{channelsLabel(trip)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {list.nextCursor && (
            <div className="flex justify-center border-t border-[var(--border)] p-2.5">
              <button
                type="button"
                disabled={loadingMore}
                onClick={() => void loadMore()}
                className="gk-focus h-9 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3 text-[12.5px] font-semibold text-[var(--ink)] disabled:opacity-50"
              >
                {loadingMore ? 'Cargando más…' : 'Cargar más viajes'}
              </button>
            </div>
          )}
        </section>
      )}

      {selectedTripId && (
        <section
          data-testid="trip-evidence-detail"
          className="flex flex-col gap-3 rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="m-0 text-[16px] font-bold">Evidencia de entrega</h2>
            <button
              type="button"
              onClick={closeTrip}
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
              <button
                type="button"
                className="gk-focus font-semibold underline"
                onClick={() => void loadDetail(selectedTripId)}
              >
                Reintentar
              </button>
            </div>
          )}
          {detail && detail.trip.tripId === selectedTripId && (
            <>
              <div className="flex flex-wrap items-center gap-2 text-[12.5px] text-[var(--ink)]">
                <span className="font-mono font-bold">
                  {formatTripFolio(detail.trip.tripNumber)}
                </span>
                <span>
                  {detail.crew.unit.code}
                  {detail.crew.unit.plate ? ` · ${detail.crew.unit.plate}` : ''}
                </span>
                <span>{detail.trip.status}</span>
                <span>{formatDateTime(detail.trip.plannedDepartureAt)}</span>
              </div>
              <div className="rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-3 text-[12.5px]">
                <div className="font-semibold">Tripulación vigente</div>
                <div>{`Operador: ${detail.crew.operator.fullName}`}</div>
                <div>
                  {detail.crew.assistants.length > 0
                    ? `Ayudantes: ${detail.crew.assistants.map((item) => item.fullName).join(', ')}`
                    : 'Sin ayudantes'}
                </div>
                <div className="mt-1 text-[11.5px] text-[var(--ink-muted)]">
                  La identidad del operador de los eventos de entrega se lee de la tripulación
                  vigente; la evidencia no se reescribe.
                </div>
              </div>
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
                    {stop.orders.map((order) => (
                      <div
                        key={order.orderId}
                        className="flex flex-col gap-2 rounded-[10px] border border-[var(--border)] p-3"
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
                    ))}
                  </div>
                ))}
              </div>
            </>
          )}
        </section>
      )}
    </div>
  );
}
