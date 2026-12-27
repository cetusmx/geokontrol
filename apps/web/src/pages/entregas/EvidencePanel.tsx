import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  getTodayInTimezone,
  isValidCalendarDate,
  type DeliveryChannel,
  type EvidenceTripDetail as EvidenceTripDetailData,
  type EvidenceTripListResponse,
  type FuelUnitOption,
  type TripStatus,
} from '@geokontrol/core';
import { ApiError, api, formatApiError } from '../../lib/api.js';
import { APP_TIMEZONE, formatDateTime } from '../../lib/datetime.js';
import { useAuth } from '../../auth/AuthContext.js';
import { EvidenceFilters } from './evidence/EvidenceFilters.js';
import { EvidenceTripDetail } from './evidence/EvidenceTripDetail.js';
import { EvidenceTripList } from './evidence/EvidenceTripList.js';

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
  const [detail, setDetail] = useState<EvidenceTripDetailData | null>(null);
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
    let refreshed: EvidenceTripDetailData | null = null;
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
      <EvidenceFilters
        search={search}
        date={date}
        dateError={dateError}
        unitId={unitId}
        units={units}
        channel={channel}
        status={status}
        hasActiveFilters={hasActiveFilters}
        onSearchChange={setSearch}
        onDateChange={setDate}
        onDateErrorClear={() => setDateError(null)}
        onUnitIdChange={setUnitId}
        onChannelChange={setChannel}
        onStatusChange={setStatus}
        onApply={handleApply}
        onClear={handleClear}
      />
      <EvidenceTripList
        loading={loading}
        error={error}
        list={list}
        hasActiveAppliedFilters={hasActiveAppliedFilters}
        appliedDate={applied.date}
        selectedTripId={selectedTripId}
        loadingMore={loadingMore}
        onClear={handleClear}
        onOpenTrip={openTrip}
        onLoadMore={loadMore}
        onRetry={loadList}
      />
      {selectedTripId && (
        <EvidenceTripDetail
          selectedTripId={selectedTripId}
          readOnly={readOnly}
          detailLoading={detailLoading}
          detailError={detailError}
          detail={detail}
          highlightOrderId={highlightOrderId}
          crewStrip={crewStrip}
          crewFormOpen={crewFormOpen}
          onClose={closeTrip}
          onRetryDetail={loadDetail}
          onOpenCrewForm={() => {
            setCrewStrip(null);
            setCrewFormOpen(true);
          }}
          onCancelCrewForm={() => setCrewFormOpen(false)}
          onCrewSaved={(nextOperatorName) =>
            detail
              ? handleCrewSaved(
                  detail.trip.tripId,
                  detail.crew.operator.fullName,
                  nextOperatorName,
                )
              : Promise.resolve()
          }
        />
      )}
    </div>
  );
}
