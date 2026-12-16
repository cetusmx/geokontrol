import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  ERROR_CODES,
  type CatalogUnit,
  type FuelLoadDetail,
  type FuelLoadPhotoMeta,
  type FuelLoadSummary,
  type FuelUnitOption,
} from '@geokontrol/core';
import { ApiError, api, formatApiError } from '../../lib/api.js';
import { APP_TIMEZONE, formatDateTime } from '../../lib/datetime.js';
import { formatMoney, fuelUnitLabel } from './format.js';
import { LoadDetailDrawer } from './LoadDetailDrawer.js';
import { LoadForm, type FuelStrip } from './LoadForm.js';

export interface CargasPanelProps {
  canWrite: boolean;
  username: string;
}

interface AppliedFilters {
  unitId?: string;
  isFull?: boolean;
  from?: string;
  to?: string;
}

function sortLoads(items: FuelLoadSummary[]): FuelLoadSummary[] {
  return [...items].sort((a, b) => {
    const occurred = new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime();
    if (occurred !== 0) return occurred;
    const captured = new Date(b.capturedAt).getTime() - new Date(a.capturedAt).getTime();
    if (captured !== 0) return captured;
    return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
  });
}

function dateKeyInTimezone(iso: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: APP_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(iso));
  const value = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  return `${value('year')}-${value('month')}-${value('day')}`;
}

function matchesFilters(load: FuelLoadSummary, filters: AppliedFilters): boolean {
  if (filters.unitId && load.unitId !== filters.unitId) return false;
  if (filters.isFull !== undefined && load.isFull !== filters.isFull) return false;
  const day = dateKeyInTimezone(load.occurredAt);
  if (filters.from && day < filters.from) return false;
  if (filters.to && day > filters.to) return false;
  return true;
}

export function CargasPanel(props: CargasPanelProps) {
  const { canWrite, username } = props;
  const [searchParams] = useSearchParams();
  const deepLinkLoad = searchParams.get('load');
  const lastDeepLinkRef = useRef<string | null>(null);

  const [units, setUnits] = useState<CatalogUnit[]>([]);
  const [unitsLoading, setUnitsLoading] = useState(true);
  const [filterUnits, setFilterUnits] = useState<FuelUnitOption[]>([]);
  const [filterUnitsError, setFilterUnitsError] = useState(false);
  const [filterUnitsRetrying, setFilterUnitsRetrying] = useState(false);
  const filterUnitsSeqRef = useRef(0);

  const [items, setItems] = useState<FuelLoadSummary[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [filterError, setFilterError] = useState<string | null>(null);
  const [strip, setStrip] = useState<FuelStrip>(null);

  const [filterUnit, setFilterUnit] = useState('');
  const [filterType, setFilterType] = useState<'' | 'true' | 'false'>('');
  const [filterFrom, setFilterFrom] = useState('');
  const [filterTo, setFilterTo] = useState('');
  const [appliedFilters, setAppliedFilters] = useState<AppliedFilters>({});

  const [captureOpen, setCaptureOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<FuelLoadDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState(false);
  const [requestEdit, setRequestEdit] = useState(false);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const detailSeqRef = useRef(0);
  const listSeqRef = useRef(0);

  const loadLoads = useCallback(async (filters: AppliedFilters, cursor?: string) => {
    const seq = listSeqRef.current + 1;
    listSeqRef.current = seq;
    setLoading(cursor === undefined);
    setLoadingMore(cursor !== undefined);
    if (cursor === undefined) setLoadError(false);
    try {
      const res = await api.listFuelLoads({
        ...filters,
        ...(cursor ? { cursor } : {}),
      });
      if (seq !== listSeqRef.current) return;
      if (cursor) {
        setItems((prev) => {
          const seen = new Set(prev.map((item) => item.id));
          return [...prev, ...res.items.filter((item) => !seen.has(item.id))];
        });
      } else {
        setItems(res.items);
      }
      setTotal(res.counts?.total ?? res.items.length);
      setNextCursor(res.nextCursor ?? null);
      setLoadError(false);
      setFilterError(null);
    } catch (err) {
      if (seq === listSeqRef.current) {
        if (
          err instanceof ApiError &&
          err.status === 400 &&
          (err.fields?.from !== undefined || err.fields?.to !== undefined)
        ) {
          setFilterError(
            err.fields?.from?.[0] ??
              err.fields?.to?.[0] ??
              err.message ??
              'La fecha Desde no puede ser posterior a Hasta.',
          );
          setLoadError(false);
        } else {
          setLoadError(true);
        }
      }
    } finally {
      if (seq === listSeqRef.current) {
        setLoading(false);
        setLoadingMore(false);
      }
    }
  }, []);

  const loadUnits = useCallback(async () => {
    setUnitsLoading(true);
    try {
      const catalogs = await api.getDispatchCatalogs();
      setUnits(catalogs.units);
    } catch {
      setUnits([]);
    } finally {
      setUnitsLoading(false);
    }
  }, []);

  const loadFilterUnits = useCallback(async () => {
    const seq = filterUnitsSeqRef.current + 1;
    filterUnitsSeqRef.current = seq;
    setFilterUnitsRetrying(true);
    try {
      const res = await api.listFuelUnits();
      if (seq !== filterUnitsSeqRef.current) return;
      setFilterUnits(res.items);
      setFilterUnitsError(false);
    } catch {
      if (seq !== filterUnitsSeqRef.current) return;
      setFilterUnits([]);
      setFilterUnitsError(true);
    } finally {
      if (seq === filterUnitsSeqRef.current) setFilterUnitsRetrying(false);
    }
  }, []);

  useEffect(() => {
    void loadUnits();
    void loadFilterUnits();
    void loadLoads({});
  }, [loadLoads, loadFilterUnits, loadUnits]);

  const appliedActive =
    appliedFilters.unitId !== undefined ||
    appliedFilters.isFull !== undefined ||
    appliedFilters.from !== undefined ||
    appliedFilters.to !== undefined;

  const applyFilters = (event?: FormEvent) => {
    event?.preventDefault();
    if (filterFrom && filterTo && filterFrom > filterTo) {
      listSeqRef.current += 1;
      setLoading(false);
      setLoadingMore(false);
      setLoadError(false);
      setFilterError('La fecha Desde no puede ser posterior a Hasta.');
      return;
    }
    setFilterError(null);
    const next: AppliedFilters = {};
    if (filterUnit) next.unitId = filterUnit;
    if (filterType === 'true') next.isFull = true;
    if (filterType === 'false') next.isFull = false;
    if (filterFrom) next.from = filterFrom;
    if (filterTo) next.to = filterTo;
    setAppliedFilters(next);
    setSelectedId(null);
    setDetail(null);
    setNextCursor(null);
    void loadLoads(next);
  };

  const clearFilters = () => {
    setFilterUnit('');
    setFilterType('');
    setFilterFrom('');
    setFilterTo('');
    setFilterError(null);
    setAppliedFilters({});
    setSelectedId(null);
    setDetail(null);
    setNextCursor(null);
    void loadLoads({});
  };

  const loadMore = () => {
    if (!nextCursor || loadingMore) return;
    void loadLoads(appliedFilters, nextCursor);
  };

  const openDetail = async (loadId: string, edit = false) => {
    if (!edit && selectedId === loadId && detail) {
      setSelectedId(null);
      setDetail(null);
      setDetailError(false);
      return;
    }
    setStrip(null);
    setCaptureOpen(false);
    setSelectedId(loadId);
    setDetailLoading(true);
    setDetailError(false);
    setRequestEdit(edit);
    const seq = detailSeqRef.current + 1;
    detailSeqRef.current = seq;
    try {
      const res = await api.getFuelLoad(loadId);
      if (detailSeqRef.current !== seq) return;
      setDetail(res);
    } catch (err) {
      if (detailSeqRef.current !== seq) return;
      setDetail(null);
      setDetailError(true);
      const notFound =
        err instanceof ApiError &&
        err.status === 404 &&
        err.code === ERROR_CODES.FUEL_LOAD_NOT_FOUND;
      setStrip({
        kind: 'danger',
        text: notFound
          ? 'La carga ya no está disponible.'
          : formatApiError(err, 'No se pudo cargar la carga.'),
      });
    } finally {
      if (detailSeqRef.current === seq) setDetailLoading(false);
    }
  };

  useEffect(() => {
    if (deepLinkLoad === lastDeepLinkRef.current) return;
    lastDeepLinkRef.current = deepLinkLoad;
    if (deepLinkLoad) void openDetail(deepLinkLoad);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deepLinkLoad]);

  const handleCreated = async (
    created: FuelLoadDetail,
    photoFailure: string | null,
    photoMeta: FuelLoadPhotoMeta | null,
  ) => {
    setCaptureOpen(false);
    setHighlightId(created.load.id);
    const detailSeq = detailSeqRef.current + 1;
    detailSeqRef.current = detailSeq;
    const visible = matchesFilters(created.load, appliedFilters);
    if (visible) {
      setItems((prev) => {
        const exists = prev.some((item) => item.id === created.load.id);
        const next = exists
          ? prev.map((item) => (item.id === created.load.id ? created.load : item))
          : [created.load, ...prev];
        return sortLoads(next);
      });
      if (!items.some((item) => item.id === created.load.id)) {
        setTotal((value) => (value ?? 0) + 1);
      }
    }

    const summaryText = `Carga registrada: ${created.load.unitCode} · ${created.load.liters} L · ${formatMoney(
      created.load.costMxn,
    )} · tanque ${created.load.isFull ? 'lleno' : 'parcial'}.${
      created.load.outsideSegment
        ? ' Parcial fuera de tramo: aún no hay una carga llena que abra tramo.'
        : ''
    }`;

    if (photoFailure) {
      setStrip({
        kind: 'warn',
        text: `Carga guardada, pero la foto no se adjuntó: ${photoFailure}. Puedes reintentarla desde la carga.`,
      });
      setSelectedId(created.load.id);
      setDetail(created);
      setRequestEdit(false);
      try {
        const fresh = await api.getFuelLoad(created.load.id);
        if (detailSeqRef.current === detailSeq && fresh.load.id === created.load.id) {
          setDetail(fresh);
        }
      } catch {
        // La carga guardada sigue visible aunque la relectura falle.
      }
      return;
    }

    if (photoMeta) {
      const fallback: FuelLoadDetail = {
        ...created,
        load: {
          ...created.load,
          hasPhoto: true,
          version: created.load.version + 1,
        },
        photo: photoMeta,
      };
      setSelectedId(created.load.id);
      setDetail(fallback);
      setRequestEdit(false);
      setItems((prev) =>
        sortLoads(
          prev.map((item) => (item.id === fallback.load.id ? fallback.load : item)),
        ),
      );
      try {
        const fresh = await api.getFuelLoad(created.load.id);
        if (detailSeqRef.current === detailSeq && fresh.load.id === created.load.id) {
          setDetail(fresh);
          setItems((prev) =>
            sortLoads(
              prev.map((item) => (item.id === fresh.load.id ? fresh.load : item)),
            ),
          );
        }
      } catch {
        // Se conserva la carga recién creada con sus metadatos de foto.
      }
      setStrip({ kind: 'ok', text: summaryText });
      return;
    }

    setStrip({ kind: 'ok', text: summaryText });
  };

  const handleDetailChanged = (updated: FuelLoadDetail) => {
    setDetail((current) =>
      current !== null && current.load.id === updated.load.id ? updated : current,
    );
    setItems((prev) =>
      sortLoads(prev.map((item) => (item.id === updated.load.id ? updated.load : item))),
    );
  };

  const countText = total === null ? '—' : `${total} ${total === 1 ? 'carga' : 'cargas'}`;
  const selectedInItems = selectedId !== null && items.some((item) => item.id === selectedId);
  const standaloneDetail = !loading && selectedId !== null && !selectedInItems;
  const standaloneDetailActive =
    standaloneDetail &&
    (detailLoading || (detail !== null && detail.load.id === selectedId));
  const showEmpty = !loading && !loadError && items.length === 0 && !standaloneDetailActive;
  const showFilterEmpty = showEmpty && appliedActive;

  const renderRow = (load: FuelLoadSummary) => {
    const selected = selectedId === load.id;
    return (
      <FragmentRow
        key={load.id}
        load={load}
        selected={selected}
        highlighted={highlightId === load.id}
        canWrite={canWrite}
        onSelect={() => void openDetail(load.id)}
        onEdit={() => void openDetail(load.id, true)}
      >
        {selected && (
          <tr>
            <td colSpan={9} className="p-0">
              {detailLoading ? (
                <div className="border-l-4 border-[var(--primary)] bg-[var(--surface)] px-4 py-4 text-[12.5px] text-[var(--ink-muted)]">
                  Cargando carga…
                </div>
              ) : detailError ? (
                <div
                  role="alert"
                  className="border-l-4 border-[var(--danger-fg)] bg-[var(--danger-bg)] px-4 py-4 text-[12.5px] text-[var(--danger-fg)]"
                >
                  No se pudo abrir la carga.
                </div>
              ) : detail && detail.load.id === load.id ? (
                <LoadDetailDrawer
                  detail={detail}
                  canWrite={canWrite}
                  requestEdit={requestEdit}
                  onEditConsumed={() => setRequestEdit(false)}
                  onDetailChanged={handleDetailChanged}
                  onStrip={setStrip}
                />
              ) : null}
            </td>
          </tr>
        )}
      </FragmentRow>
    );
  };

  return (
    <div className="flex flex-col gap-3">
      {strip && (
        <div
          role={strip.kind === 'danger' ? 'alert' : 'status'}
          className={`flex flex-wrap items-start gap-2.5 rounded-[8px] border px-3.5 py-2.5 text-[13px] ${
            strip.kind === 'ok'
              ? 'border-[var(--ok-fg)] bg-[var(--ok-bg)] text-[var(--ok-fg)]'
              : strip.kind === 'warn'
                ? 'border-[var(--warn-fg)] bg-[var(--warn-bg)] text-[var(--warn-fg)]'
                : 'border-[var(--danger-fg)] bg-[var(--danger-bg)] text-[var(--danger-fg)]'
          }`}
        >
          <span className="mt-px rounded-[4px] border border-current px-1.5 text-[10px] font-extrabold uppercase tracking-[0.06em]">
            {strip.kind === 'ok' ? 'Guardado' : strip.kind === 'warn' ? 'Aviso' : 'Error'}
          </span>
          <span>{strip.text}</span>
        </div>
      )}

      {loadError && (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-3 rounded-[8px] border border-[var(--border)] bg-[var(--danger-bg)] px-3.5 py-2.5 text-[13px] text-[var(--danger-fg)]"
        >
          <span className="mr-auto">No se pudieron cargar las cargas.</span>
          <button
            type="button"
            onClick={() => void loadLoads(appliedFilters)}
            className="gk-focus min-h-[36px] cursor-pointer rounded-[8px] border border-[var(--danger-fg)] bg-[var(--card)] px-2.5 text-[12px] font-semibold text-[var(--danger-fg)]"
          >
            Reintentar
          </button>
        </div>
      )}

      <section className="overflow-hidden rounded-[12px] border border-[var(--border)] bg-[var(--card)]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] px-4 py-2.5">
          <h3 className="m-0 text-[16px] font-bold">Cargas de combustible</h3>
          <div className="flex flex-wrap items-center gap-3">
            <span className="tnum text-[12.5px] text-[var(--ink-muted)]">{countText}</span>
            {canWrite && items.length > 0 && (
              <button
                type="button"
                aria-pressed={captureOpen}
                onClick={() => {
                  setCaptureOpen((open) => !open);
                  setSelectedId(null);
                  setDetail(null);
                }}
                className="gk-focus min-h-[36px] rounded-[8px] border border-[var(--primary)] bg-[var(--primary)] px-3 text-[13px] font-semibold text-[var(--primary-fg)]"
              >
                ＋ Capturar carga
              </button>
            )}
          </div>
        </div>

        <form
          onSubmit={applyFilters}
          aria-label="Filtros de cargas"
          className="flex flex-wrap items-end gap-2.5 border-b border-[var(--border)] bg-[var(--card)] px-4 py-3"
        >
          <div className="flex flex-col gap-1">
            <label htmlFor="fuel-filter-unit" className="text-[11px] font-bold uppercase tracking-[0.04em] text-[var(--ink-muted)]">
              Unidad
            </label>
            <select
              id="fuel-filter-unit"
              value={filterUnit}
              onChange={(event) => setFilterUnit(event.target.value)}
              className="min-h-[36px] rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2 text-[13px]"
            >
              <option value="">Todas</option>
              {filterUnits.map((unit) => (
                <option
                  key={unit.id}
                  value={unit.id}
                  className={unit.isActive ? undefined : 'text-[var(--ink-muted)]'}
                  data-unit-active={unit.isActive ? 'true' : 'false'}
                >
                  {fuelUnitLabel(unit)}
                </option>
              ))}
            </select>
            {filterUnitsError && (
              <div
                role="alert"
                className="flex flex-wrap items-center gap-2 rounded-[8px] border border-[var(--danger-fg)] bg-[var(--danger-bg)] px-2.5 py-1.5 text-[11.5px] text-[var(--danger-fg)]"
              >
                <span>No se pudieron cargar las unidades.</span>
                <button
                  type="button"
                  onClick={() => void loadFilterUnits()}
                  disabled={filterUnitsRetrying}
                  className="gk-focus min-h-[36px] cursor-pointer rounded-[8px] border border-[var(--danger-fg)] bg-[var(--card)] px-2 text-[11.5px] font-semibold text-[var(--danger-fg)] disabled:opacity-55"
                >
                  {filterUnitsRetrying ? 'Reintentando…' : 'Reintentar'}
                </button>
              </div>
            )}
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="fuel-filter-type" className="text-[11px] font-bold uppercase tracking-[0.04em] text-[var(--ink-muted)]">
              Tipo de carga
            </label>
            <select
              id="fuel-filter-type"
              value={filterType}
              onChange={(event) => setFilterType(event.target.value as '' | 'true' | 'false')}
              className="min-h-[36px] rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2 text-[13px]"
            >
              <option value="">Todas</option>
              <option value="true">Llenas</option>
              <option value="false">Parciales</option>
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="fuel-filter-from" className="text-[11px] font-bold uppercase tracking-[0.04em] text-[var(--ink-muted)]">
              Desde
            </label>
            <input
              id="fuel-filter-from"
              type="date"
              value={filterFrom}
              onChange={(event) => setFilterFrom(event.target.value)}
              className="tnum min-h-[36px] rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2 font-mono text-[12.5px]"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="fuel-filter-to" className="text-[11px] font-bold uppercase tracking-[0.04em] text-[var(--ink-muted)]">
              Hasta
            </label>
            <input
              id="fuel-filter-to"
              type="date"
              value={filterTo}
              onChange={(event) => setFilterTo(event.target.value)}
              className="tnum min-h-[36px] rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2 font-mono text-[12.5px]"
            />
          </div>
          <button
            type="submit"
            className="gk-focus min-h-[36px] rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3 text-[12.5px] font-semibold"
          >
            Aplicar filtros
          </button>
          {(appliedActive || filterUnit || filterType || filterFrom || filterTo) && (
            <button
              type="button"
              onClick={clearFilters}
              className="gk-focus min-h-[36px] rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3 text-[12.5px] font-semibold"
            >
              Limpiar filtros
            </button>
          )}
        </form>

        {filterError && (
          <div
            role="alert"
            className="border-b border-[var(--border)] bg-[var(--danger-bg)] px-4 py-2.5 text-[12.5px] text-[var(--danger-fg)]"
          >
            {filterError}
          </div>
        )}

        {captureOpen && canWrite && (
          <LoadForm
            units={units}
            unitsLoading={unitsLoading}
            username={username}
            onCreated={(created, photoFailure, photoMeta) => {
              void handleCreated(created, photoFailure, photoMeta);
            }}
            onClose={() => setCaptureOpen(false)}
            onStrip={setStrip}
          />
        )}

        {showEmpty ? (
          <div className="px-4 py-8 text-center">
            <div className="text-[14px] font-bold">
              {showFilterEmpty ? 'Sin resultados con estos filtros.' : 'Sin cargas de combustible.'}
            </div>
            {!showFilterEmpty && (
              <p className="mx-auto mt-1 mb-0 max-w-[62ch] text-[13px] text-[var(--ink-muted)]">
                Captura la primera carga cuando la unidad llene el tanque; no necesita un viaje
                previo.
              </p>
            )}
            {canWrite && !captureOpen && !showFilterEmpty && (
              <button
                type="button"
                onClick={() => {
                  setCaptureOpen(true);
                  setSelectedId(null);
                  setDetail(null);
                }}
                className="gk-focus mt-3 min-h-[36px] rounded-[8px] border border-[var(--primary)] bg-[var(--primary)] px-3 text-[13px] font-semibold text-[var(--primary-fg)]"
              >
                ＋ Capturar carga
              </button>
            )}
          </div>
        ) : standaloneDetailActive && items.length === 0 ? null : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse">
              <caption className="sr-only">Cargas de combustible</caption>
              <thead>
                <tr>
                  {['Unidad', 'Hora de la carga', 'Litros', 'Costo', 'Tanque', 'Tramo', 'Foto', 'Captura', 'Acciones'].map(
                    (header) => (
                      <th
                        key={header}
                        scope="col"
                        className="whitespace-nowrap border-b border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 text-left text-[11px] font-bold uppercase tracking-[0.04em] text-[var(--ink-muted)]"
                      >
                        {header}
                      </th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody>
                {items.length === 0
                  ? (
                      <tr>
                        <td colSpan={9} className="px-4 py-6 text-center text-[13px] text-[var(--ink-muted)]">
                          {loadError ? 'No se pudieron cargar las cargas.' : 'Cargando cargas…'}
                        </td>
                      </tr>
                    )
                  : items.flatMap(renderRow)}
              </tbody>
            </table>
          </div>
        )}

        {nextCursor !== null && (
          <div className="flex justify-center border-t border-[var(--border)] px-4 py-3">
            <button
              type="button"
              onClick={loadMore}
              disabled={loading || loadingMore}
              className="gk-focus min-h-[36px] rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3 text-[12.5px] font-semibold disabled:opacity-55"
            >
              {loadingMore ? 'Cargando…' : 'Cargar más'}
            </button>
          </div>
        )}
      </section>

      {standaloneDetailActive && (
        <section className="overflow-hidden rounded-[12px] border border-[var(--border)] bg-[var(--card)]">
          {detailLoading ? (
            <div className="border-l-4 border-[var(--primary)] bg-[var(--surface)] px-4 py-4 text-[12.5px] text-[var(--ink-muted)]">
              Cargando carga…
            </div>
          ) : detail && detail.load.id === selectedId ? (
            <LoadDetailDrawer
              detail={detail}
              canWrite={canWrite}
              requestEdit={requestEdit}
              onEditConsumed={() => setRequestEdit(false)}
              onDetailChanged={handleDetailChanged}
              onStrip={setStrip}
            />
          ) : null}
        </section>
      )}
    </div>
  );
}

interface FragmentRowProps {
  load: FuelLoadSummary;
  selected: boolean;
  highlighted: boolean;
  canWrite: boolean;
  onSelect: () => void;
  onEdit: () => void;
  children?: ReactNode;
}

function FragmentRow(props: FragmentRowProps) {
  const { load, selected, highlighted, canWrite, onSelect, onEdit, children } = props;
  return (
    <>
      <tr
        tabIndex={0}
        aria-selected={selected}
        onClick={onSelect}
        onKeyDown={(event) => {
          if (event.target !== event.currentTarget) return;
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            onSelect();
          }
        }}
        data-testid={`fuel-load-row-${load.id}`}
        className={`cursor-pointer border-b border-[var(--border)] ${
          selected
            ? 'bg-[var(--muted)] shadow-[inset_3px_0_0_var(--primary)]'
            : highlighted
              ? 'bg-[var(--ok-bg)]'
              : 'bg-[var(--card)]'
        }`}
      >
        <td className="px-3.5 py-2 align-middle text-[13px]">
          <span className="font-mono text-[13px] font-semibold">{load.unitCode}</span>
          {load.unitPlate && (
            <span className="block text-[11.5px] text-[var(--ink-muted)]">{load.unitPlate}</span>
          )}
        </td>
        <td className="tnum px-3.5 py-2 align-middle text-[13px]">
          {formatDateTime(load.occurredAt)}
        </td>
        <td className="tnum px-3.5 py-2 align-middle text-[13px]">{load.liters} L</td>
        <td className="tnum px-3.5 py-2 align-middle text-[13px]">{formatMoney(load.costMxn)}</td>
        <td className="px-3.5 py-2 align-middle text-[13px]">
          <span
            className={`inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11.5px] font-bold ${
              load.isFull
                ? 'bg-[var(--ok-bg)] text-[var(--ok-fg)]'
                : 'border border-dashed border-[var(--border)] bg-[var(--muted)] text-[var(--ink)]'
            }`}
          >
            {load.isFull ? 'lleno' : 'parcial'}
          </span>
        </td>
        <td className="px-3.5 py-2 align-middle text-[13px]">
          {load.segmentId ? (
            'En tramo'
          ) : load.outsideSegment ? (
            <>
              <span className="inline-block whitespace-nowrap rounded-full border border-dashed border-[var(--border)] bg-[var(--muted)] px-2.5 py-0.5 text-[11.5px] font-bold text-[var(--ink)]">
                fuera de tramo
              </span>
              <span className="mt-0.5 block text-[11.5px] text-[var(--ink-muted)]">
                parcial antes de la primera carga llena
              </span>
            </>
          ) : (
            '—'
          )}
        </td>
        <td className="px-3.5 py-2 align-middle text-[13px] text-[var(--ink-muted)]">
          {load.hasPhoto ? 'con foto' : 'sin foto'}
        </td>
        <td className="px-3.5 py-2 align-middle text-[13px]">
          {load.capturedByName} · <span className="tnum">{formatDateTime(load.capturedAt)}</span>
          {load.correctedAt && (
            <span className="mt-0.5 block text-[11.5px] text-[var(--ink-muted)]">
              Corregida <span className="tnum">{formatDateTime(load.correctedAt)}</span>
            </span>
          )}
        </td>
        <td className="px-3.5 py-2 align-middle text-[13px]">
          {canWrite ? (
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                onEdit();
              }}
              className="gk-focus min-h-[36px] rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3 text-[12.5px] font-semibold"
            >
              Corregir
            </button>
          ) : (
            <span className="text-[12px] text-[var(--ink-muted)]">solo lectura</span>
          )}
        </td>
      </tr>
      {children}
    </>
  );
}
