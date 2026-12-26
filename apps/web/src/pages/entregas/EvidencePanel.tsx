import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  formatTripFolio,
  getTodayInTimezone,
  isValidCalendarDate,
  type DeliveryChannel,
  type EvidenceTripDetail,
  type EvidenceTripListResponse,
  type EvidenceTripSummary,
  type FuelUnitOption,
  type TripStatus,
} from '@geokontrol/core';
import { ApiError, api, formatApiError } from '../../lib/api.js';
import { APP_TIMEZONE, formatDateTime } from '../../lib/datetime.js';
import { useAuth } from '../../auth/AuthContext.js';
import { EvidenceCard } from './EvidenceCard.js';
import { CrewCorrectionForm } from './CrewCorrectionForm.js';

const CHANNELS: DeliveryChannel[] = ['campo', 'mostrador'];
const STATUSES: TripStatus[] = ['asignado', 'en_curso', 'cerrado', 'cancelado'];

function verdictLabel(trip: EvidenceTripSummary): string {
  if (!trip.verdict) return 'Sin veredicto (pendiente de evaluación)';
  const frozen = trip.verdict.frozen ? 'congelado' : 'en conciliación';
  return `${trip.verdict.verdict ?? 'sin dato'} · ${frozen}`;
}

function statusPillClass(status: TripStatus): string {
  if (status === 'en_curso') return 'bg-[var(--ok-bg)] text-[var(--ok-fg)]';
  if (status === 'cancelado') return 'bg-[var(--danger-bg)] text-[var(--danger-fg)]';
  return 'bg-[var(--muted)] text-[var(--ink)]';
}

function reconciliationBanner(detail: EvidenceTripDetail): {
  tone: 'ok' | 'warn' | 'neutral';
  text: string;
} {
  const frozen = detail.verdict?.frozen ?? false;
  if (frozen) {
    return {
      tone: 'warn',
      text: `Veredicto congelado el ${formatDateTime(detail.verdict?.frozenAt)} (America/Mexico_City): la evidencia es de solo lectura definitiva; no se aceptan capturas en mostrador ni correcciones de tripulación.`,
    };
  }
  if (detail.trip.status === 'cancelado') {
    return {
      tone: 'warn',
      text: 'Viaje cancelado: no admite captura en mostrador ni corrección de tripulación; la evidencia existente sigue consultable.',
    };
  }
  if (detail.trip.status === 'asignado') {
    return {
      tone: 'neutral',
      text: 'Viaje asignado: la captura en mostrador y la corrección de tripulación de viaje cerrado aún no aplican.',
    };
  }
  return {
    tone: 'ok',
    text: 'Ventana de reconciliación abierta: el veredicto de E05 aún no está congelado. Se puede capturar en mostrador y, si el viaje está cerrado, corregir la tripulación.',
  };
}

function counterBlockMessage(detail: EvidenceTripDetail): string {
  if (detail.eligibility.counterBlockReason === 'cancelado') {
    return 'Un viaje cancelado no admite captura en mostrador.';
  }
  if (detail.eligibility.counterBlockReason === 'veredicto_congelado') {
    return 'El veredicto ya está congelado; la captura en mostrador no está disponible.';
  }
  return 'La captura en mostrador solo está disponible para viajes en curso o cerrados con el veredicto de E05 sin congelar.';
}

export function EvidencePanel({ readOnly = false }: { readOnly?: boolean }) {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTrip = searchParams.get('trip')?.toLowerCase() ?? null;
  const highlightOrderId = searchParams.get('order')?.toLowerCase() ?? null;
  const [list, setList] = useState<EvidenceTripListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const listRequestIdRef = useRef(0);
  const detailRequestIdRef = useRef(0);

  const [search, setSearch] = useState('');
  const [date, setDate] = useState(getTodayInTimezone(APP_TIMEZONE));
  const [dateError, setDateError] = useState<string | null>(null);
  const [unitId, setUnitId] = useState('');
  const [units, setUnits] = useState<FuelUnitOption[]>([]);
  const [channel, setChannel] = useState<DeliveryChannel | ''>('');
  const [status, setStatus] = useState<TripStatus | ''>('');
  const [applied, setApplied] = useState<{
    search?: string;
    date?: string;
    unitId?: string;
    channel?: DeliveryChannel;
    status?: TripStatus;
  }>({ date: getTodayInTimezone(APP_TIMEZONE) });

  const [selectedTripId, setSelectedTripId] = useState<string | null>(initialTrip);
  const selectedTripIdRef = useRef(selectedTripId);
  selectedTripIdRef.current = selectedTripId;
  const [detail, setDetail] = useState<EvidenceTripDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [crewFormOpen, setCrewFormOpen] = useState(false);
  const [crewStrip, setCrewStrip] = useState<{
    tone: 'ok' | 'danger';
    text: string;
  } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await api.listFuelUnits({ signal: controller.signal });
        setUnits(response.items);
      } catch {
        // El filtro de unidad es opcional; si el catálogo no está disponible se
        // conserva «Todas» sin bloquear la evidencia.
      }
    })();
    return () => controller.abort();
  }, []);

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
      if (requestId !== detailRequestIdRef.current) return null;
      setDetail(response);
      return response;
    } catch (err) {
      if (requestId !== detailRequestIdRef.current) return null;
      if (err instanceof DOMException && err.name === 'AbortError') return null;
      if (err instanceof ApiError && err.status === 404) {
        setDetailError('El viaje ya no está disponible.');
      } else {
        setDetailError(formatApiError(err, 'No se pudo cargar la evidencia del viaje.'));
      }
      return null;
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

  useEffect(() => {
    if (!detail || !highlightOrderId) return;
    const target = document.getElementById(`evidence-order-${highlightOrderId}`);
    if (target && typeof target.scrollIntoView === 'function') {
      target.scrollIntoView({ block: 'nearest' });
    }
  }, [detail, highlightOrderId]);

  const handleApply = (event: FormEvent) => {
    event.preventDefault();
    const trimmedDate = date.trim();
    if (!trimmedDate || !isValidCalendarDate(trimmedDate)) {
      setDateError('Indica una fecha válida.');
      return;
    }
    setDateError(null);
    const next: typeof applied = { date: trimmedDate };
    if (search.trim()) next.search = search.trim();
    if (unitId) next.unitId = unitId;
    if (channel) next.channel = channel;
    if (status) next.status = status;
    setApplied(next);
  };

  const handleClear = () => {
    setSearch('');
    const today = getTodayInTimezone(APP_TIMEZONE);
    setDate(today);
    setDateError(null);
    setUnitId('');
    setChannel('');
    setStatus('');
    setApplied({ date: today });
  };

  const closeTrip = () => {
    setSelectedTripId(null);
    setDetail(null);
    setCrewFormOpen(false);
    setCrewStrip(null);
    const next = new URLSearchParams(searchParams);
    next.delete('trip');
    setSearchParams(next, { replace: true });
  };

  const openTrip = (tripId: string) => {
    if (selectedTripId === tripId) {
      closeTrip();
      return;
    }
    setSelectedTripId(tripId);
    setCrewFormOpen(false);
    setCrewStrip(null);
    const next = new URLSearchParams(searchParams);
    next.set('trip', tripId);
    setSearchParams(next, { replace: true });
  };

  const handleCrewSaved = async (
    tripId: string,
    previousOperatorName: string,
    nextOperatorName: string,
  ) => {
    if (selectedTripIdRef.current !== tripId) return;
    let refreshed: EvidenceTripDetail | null = null;
    try {
      refreshed = await loadDetail(tripId);
    } catch {
      refreshed = null;
    }
    if (selectedTripIdRef.current !== tripId) return;
    if (!refreshed) {
      setCrewFormOpen(false);
      setCrewStrip({
        tone: 'danger',
        text: 'Corrección guardada, pero no se pudo recargar la evidencia. Reintenta para ver la tripulación vigente y el historial actualizados.',
      });
      return;
    }
    const lastEntry = refreshed.crewHistory[refreshed.crewHistory.length - 1];
    const author = user?.username ?? lastEntry?.author.fullName ?? 'supervisor';
    const when = formatDateTime(lastEntry?.correctedAt ?? new Date().toISOString());
    const after = refreshed.crew.operator.fullName ?? nextOperatorName;
    setCrewFormOpen(false);
    setCrewStrip({
      tone: 'ok',
      text: `Corrección registrada por ${author} · ${when}. Operador: ${previousOperatorName} → ${after}.`,
    });
  };

  useEffect(() => {
    if (!selectedTripId) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeTrip();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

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

  const today = getTodayInTimezone(APP_TIMEZONE);
  const hasAppliedDateFilter = Boolean(applied.date && applied.date !== today);
  const hasActiveFilters = Boolean(
    search.trim() ||
      unitId ||
      channel ||
      status ||
      hasAppliedDateFilter ||
      applied.search ||
      applied.unitId ||
      applied.channel ||
      applied.status,
  );
  const hasActiveAppliedFilters = Boolean(
    applied.search ||
      applied.channel ||
      applied.status ||
      applied.unitId ||
      hasAppliedDateFilter,
  );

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
        aria-label="Filtros de evidencia"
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
            aria-invalid={dateError ? 'true' : undefined}
            aria-describedby={dateError ? 'evidence-date-error' : undefined}
            onChange={(event) => {
              setDate(event.target.value);
              if (dateError) setDateError(null);
            }}
            className={`gk-focus h-9 rounded-[8px] border bg-[var(--surface)] px-2 text-[13px] font-normal tabular-nums ${
              dateError ? 'border-[var(--danger-fg)]' : 'border-[var(--border)]'
            }`}
          />
        </label>
        <label className="flex flex-col gap-1 text-[12px] font-semibold text-[var(--ink)]">
          Unidad
          <select
            value={unitId}
            onChange={(event) => setUnitId(event.target.value)}
            className="gk-focus h-9 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2 text-[13px] font-normal"
          >
            <option value="">Todas</option>
            {units.map((unit) => (
              <option key={unit.id} value={unit.id}>
                {`${unit.code}${unit.plate ? ` · ${unit.plate}` : ''}${unit.isActive ? '' : ' · inactiva'}`}
              </option>
            ))}
          </select>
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
          disabled={!hasActiveFilters}
          className="gk-focus h-9 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3 text-[12.5px] font-semibold text-[var(--ink)] disabled:opacity-50"
        >
          Limpiar filtros
        </button>
        {dateError && (
          <div id="evidence-date-error" className="w-full text-[12px] font-semibold text-[var(--danger-fg)]">
            {dateError}
          </div>
        )}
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
              {hasActiveAppliedFilters ? (
                <>
                  <div className="font-semibold text-[var(--ink)]">Sin resultados con estos filtros.</div>
                  <div>Limpia los filtros o amplía la búsqueda.</div>
                  <button
                    type="button"
                    onClick={handleClear}
                    className="gk-focus mt-2 h-8 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 text-[12px] font-semibold text-[var(--ink)]"
                  >
                    Limpiar filtros
                  </button>
                </>
              ) : (
                `Sin viajes con paradas de entrega para ${applied.date ?? 'la fecha'}.`
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-[12.5px]">
                <caption className="sr-only">Viajes con paradas de entrega</caption>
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
                        data-selected={selected ? 'true' : undefined}
                        tabIndex={0}
                        onClick={() => openTrip(trip.tripId)}
                        onKeyDown={(event) => {
                          if (event.target !== event.currentTarget) return;
                          if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault();
                            openTrip(trip.tripId);
                          }
                        }}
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
                          <div className="text-[11px] font-normal text-[var(--ink-muted)]">
                            {trip.operationalDate}
                          </div>
                        </td>
                        <td className="px-3 py-2">
                          {trip.unit.code}
                          {trip.unit.plate ? ` · ${trip.unit.plate}` : ''}
                        </td>
                        <td className="px-3 py-2">
                          <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${statusPillClass(trip.status)}`}>
                            {trip.status}
                          </span>
                        </td>
                        <td className="px-3 py-2">
                          <div>{verdictLabel(trip)}</div>
                          {trip.verdict && (
                            <div className="text-[11px] text-[var(--ink-muted)]">
                              {trip.verdict.frozen ? 'congelado' : 'en conciliación'}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2 tabular-nums">
                          {trip.ordersWithEvidenceCount > 0 ? (
                            `${trip.ordersWithEvidenceCount} de ${trip.deliveryOrderCount}`
                          ) : (
                            <>
                              <div>{`0 de ${trip.deliveryOrderCount}`}</div>
                              <div className="text-[11px] text-[var(--ink-muted)]">
                                Sin eventos sincronizados
                              </div>
                            </>
                          )}
                        </td>
                        <td className="px-3 py-2">
                          {trip.channels.length > 0 ? (
                            <span className="flex flex-wrap gap-1">
                              {trip.channels.map((value) => (
                                <span
                                  key={value}
                                  className="rounded-full bg-[var(--muted)] px-2 py-0.5 text-[11px] font-bold text-[var(--ink)]"
                                >
                                  {value}
                                </span>
                              ))}
                            </span>
                          ) : (
                            <span aria-label="Sin canales">—</span>
                          )}
                        </td>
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
          className="flex flex-col gap-3 rounded-[12px] border border-[var(--border)] border-l-4 border-l-[var(--primary)] bg-[var(--card)] p-4"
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
              {detailError !== 'El viaje ya no está disponible.' && (
                <button
                  type="button"
                  className="gk-focus font-semibold underline"
                  onClick={() => void loadDetail(selectedTripId)}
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
                        onClick={() => {
                          setCrewStrip(null);
                          setCrewFormOpen(true);
                        }}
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
                    onCancel={() => setCrewFormOpen(false)}
                    onSaved={(nextOperatorName) =>
                      handleCrewSaved(
                        detail.trip.tripId,
                        detail.crew.operator.fullName,
                        nextOperatorName,
                      )
                    }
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
      )}
    </div>
  );
}
