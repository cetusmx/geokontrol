import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  type FuelSegmentCompleteness,
  type FuelSegmentDetail,
  type FuelSegmentStatus,
  type FuelSegmentSummary,
  type FuelUnitOption,
} from '@geokontrol/core';
import { ApiError, api } from '../../lib/api.js';
import { formatDateTime } from '../../lib/datetime.js';
import {
  deviationDirection,
  formatKm,
  formatMoney,
  fuelUnitLabel,
} from './format.js';
import { SegmentDetailDrawer } from './SegmentDetailDrawer.js';
import {
  SegmentStatusPills,
  noComparableDetail,
  reasonText,
} from './segmentStatus.js';

export interface TramosPanelProps {
  canWrite?: boolean;
}

interface AppliedFilters {
  unitId?: string;
  status?: FuelSegmentStatus;
  completeness?: FuelSegmentCompleteness;
  from?: string;
  to?: string;
}

interface StripMessage {
  kind: 'ok' | 'warn' | 'danger';
  text: string;
}

function sortSegments(items: FuelSegmentSummary[]): FuelSegmentSummary[] {
  return [...items].sort((left, right) => {
    const opened = new Date(right.openedAt).getTime() - new Date(left.openedAt).getTime();
    if (opened !== 0) return opened;
    return left.id < right.id ? 1 : left.id > right.id ? -1 : 0;
  });
}

function SegmentRow(props: {
  segment: FuelSegmentSummary;
  selected: boolean;
  onSelect: () => void;
  children?: ReactNode;
}) {
  const { segment, selected, onSelect, children } = props;
  const isOpen = segment.status === 'abierto';
  const comparison = segment.comparison;
  const noComparable = noComparableDetail(comparison, segment.completeness);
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
        data-testid={`fuel-segment-row-${segment.id}`}
        className={`cursor-pointer border-b border-[var(--border)] ${
          selected
            ? 'bg-[var(--muted)] shadow-[inset_3px_0_0_var(--primary)]'
            : 'bg-[var(--card)]'
        }`}
      >
        <td className="px-3.5 py-2 align-middle text-[13px]">
          <span className="font-mono text-[13px] font-semibold">{segment.unitCode}</span>
        </td>
        <td className="tnum px-3.5 py-2 align-middle text-[13px]">
          {isOpen ? (
            <>desde {formatDateTime(segment.openedAt)}</>
          ) : (
            <>
              {formatDateTime(segment.openedAt)} → {formatDateTime(segment.closedAt)}
            </>
          )}
        </td>
        <td className="tnum px-3.5 py-2 align-middle text-[13px]">{segment.liters} L</td>
        <td className="tnum px-3.5 py-2 align-middle text-[13px]">
          {formatMoney(segment.costMxn)}
        </td>
        <td className="tnum px-3.5 py-2 align-middle text-[13px]">
          {isOpen ? (
            '—'
          ) : (
            <>
              {formatKm(segment.distanceM)}
              {segment.estimatedDistanceM > 0 && (
                <span className="mt-0.5 block text-[11px] text-[var(--ink-muted)]">
                  incluye {formatKm(segment.estimatedDistanceM)} estimados
                </span>
              )}
            </>
          )}
        </td>
        <td className="tnum px-3.5 py-2 align-middle text-[13px]">
          {isOpen ? (
            <span className="text-[var(--ink-muted)]">—</span>
          ) : comparison?.consumptionKmPerL ? (
            `${comparison.consumptionKmPerL} km/L`
          ) : (
            '—'
          )}
        </td>
        <td className="tnum px-3.5 py-2 align-middle text-[13px]">
          {isOpen ? (
            <span className="text-[var(--ink-muted)]">—</span>
          ) : comparison?.referenceKmPerL ? (
            `${comparison.referenceKmPerL} km/L`
          ) : comparison ? (
            <span className="inline-block whitespace-nowrap rounded-full bg-[var(--warn-bg)] px-2.5 py-0.5 text-[11.5px] font-bold text-[var(--warn-fg)]">
              sin referencia
            </span>
          ) : (
            '—'
          )}
        </td>
        <td className="tnum px-3.5 py-2 align-middle text-[13px]">
          {isOpen ? (
            <span className="text-[var(--ink-muted)]">Se calcula al cerrar</span>
          ) : comparison === null ? (
            '—'
          ) : comparison.isComplete && comparison.deviationPct !== null ? (
            <>
              {`${comparison.deviationPct} %`}
              <span className="mt-0.5 block text-[11px] text-[var(--ink-muted)]">
                {deviationDirection(comparison.deviationPct)}
              </span>
            </>
          ) : (
            <>
              No comparable
              <span className="mt-0.5 block text-[11px] text-[var(--ink-muted)]">
                {noComparable}
              </span>
            </>
          )}
        </td>
        <td className="px-3.5 py-2 align-middle text-[13px]">
          <SegmentStatusPills segment={segment} />
          {!isOpen && segment.isFrozen && segment.frozenAt && (
            <span className="mt-0.5 block text-[10.5px] text-[var(--ink-muted)]">
              Firme desde <span className="tnum">{formatDateTime(segment.frozenAt)}</span>
            </span>
          )}
          {!isOpen && segment.completeness === 'incompleto' && segment.incompleteReasons.length > 0 && (
            <span className="mt-0.5 block text-[10.5px] text-[var(--warn-fg)]">
              {segment.incompleteReasons.map(reasonText).join(' · ')}
            </span>
          )}
        </td>
      </tr>
      {children}
    </>
  );
}

export function TramosPanel(props: TramosPanelProps) {
  const { canWrite = false } = props;
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const deepLinkSegment = searchParams.get('segment');

  const [units, setUnits] = useState<FuelUnitOption[]>([]);
  const [unitsError, setUnitsError] = useState(false);
  const [unitsRetrying, setUnitsRetrying] = useState(false);
  const unitsSeqRef = useRef(0);
  const [items, setItems] = useState<FuelSegmentSummary[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [filterError, setFilterError] = useState<string | null>(null);
  const [strip, setStrip] = useState<StripMessage | null>(null);

  const [filterUnit, setFilterUnit] = useState('');
  const [filterStatus, setFilterStatus] = useState<'' | FuelSegmentStatus>('');
  const [filterCompleteness, setFilterCompleteness] = useState<'' | FuelSegmentCompleteness>('');
  const [filterFrom, setFilterFrom] = useState('');
  const [filterTo, setFilterTo] = useState('');
  const [appliedFilters, setAppliedFilters] = useState<AppliedFilters>({});

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<FuelSegmentDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const listSeqRef = useRef(0);
  const detailSeqRef = useRef(0);
  const lastDeepLinkRef = useRef<string | null>(null);

  const loadSegments = useCallback(async (filters: AppliedFilters, cursor?: string) => {
    const seq = listSeqRef.current + 1;
    listSeqRef.current = seq;
    setLoading(cursor === undefined);
    setLoadingMore(cursor !== undefined);
    if (cursor === undefined) setLoadError(false);
    try {
      const res = await api.listFuelSegments({
        ...filters,
        ...(cursor ? { cursor } : {}),
      });
      if (seq !== listSeqRef.current) return;
      if (cursor) {
        setItems((previous) => {
          const seen = new Set(previous.map((item) => item.id));
          return [...previous, ...res.items.filter((item) => !seen.has(item.id))];
        });
      } else {
        setItems(res.items);
      }
      setNextCursor(res.nextCursor ?? null);
      setLoadError(false);
      setFilterError(null);
    } catch (err) {
      if (seq === listSeqRef.current) {
        if (cursor === undefined) {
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
        } else {
          setStrip({ kind: 'danger', text: 'No se pudo cargar la página siguiente.' });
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
    const seq = unitsSeqRef.current + 1;
    unitsSeqRef.current = seq;
    setUnitsRetrying(true);
    try {
      const res = await api.listFuelUnits();
      if (seq !== unitsSeqRef.current) return;
      setUnits(res.items);
      setUnitsError(false);
    } catch {
      if (seq !== unitsSeqRef.current) return;
      setUnits([]);
      setUnitsError(true);
    } finally {
      if (seq === unitsSeqRef.current) setUnitsRetrying(false);
    }
  }, []);

  const openDetail = async (segmentId: string, force = false) => {
    if (!force && selectedId === segmentId && detail) {
      setSelectedId(null);
      setDetail(null);
      setDetailError(null);
      return;
    }
    setSelectedId(segmentId);
    setDetailLoading(true);
    setDetailError(null);
    setStrip(null);
    const seq = detailSeqRef.current + 1;
    detailSeqRef.current = seq;
    try {
      const res = await api.getFuelSegment(segmentId);
      if (detailSeqRef.current !== seq) return;
      setDetail(res);
    } catch (error) {
      if (detailSeqRef.current !== seq) return;
      setDetail(null);
      const message =
        error instanceof ApiError && error.status === 404
          ? 'El tramo ya no está disponible.'
          : 'No se pudo cargar el tramo.';
      setDetailError(message);
      setStrip({ kind: 'danger', text: message });
    } finally {
      if (detailSeqRef.current === seq) setDetailLoading(false);
    }
  };

  useEffect(() => {
    void loadUnits();
    void loadSegments({});
  }, [loadSegments, loadUnits]);

  useEffect(() => {
    if (deepLinkSegment === lastDeepLinkRef.current) return;
    lastDeepLinkRef.current = deepLinkSegment;
    if (deepLinkSegment) void openDetail(deepLinkSegment, true);
  }, [deepLinkSegment]);

  const appliedActive =
    appliedFilters.unitId !== undefined ||
    appliedFilters.status !== undefined ||
    appliedFilters.completeness !== undefined ||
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
    if (filterStatus) next.status = filterStatus;
    if (filterCompleteness) next.completeness = filterCompleteness;
    if (filterFrom) next.from = filterFrom;
    if (filterTo) next.to = filterTo;
    detailSeqRef.current += 1;
    setAppliedFilters(next);
    setSelectedId(null);
    setDetail(null);
    setDetailError(null);
    setDetailLoading(false);
    setStrip(null);
    setNextCursor(null);
    void loadSegments(next);
  };

  const clearFilters = () => {
    setFilterUnit('');
    setFilterStatus('');
    setFilterCompleteness('');
    setFilterFrom('');
    setFilterTo('');
    setFilterError(null);
    detailSeqRef.current += 1;
    setAppliedFilters({});
    setSelectedId(null);
    setDetail(null);
    setDetailError(null);
    setDetailLoading(false);
    setStrip(null);
    setNextCursor(null);
    void loadSegments({});
  };

  const loadMore = () => {
    if (!nextCursor || loadingMore) return;
    void loadSegments(appliedFilters, nextCursor);
  };

  const selectedInItems = selectedId !== null && items.some((item) => item.id === selectedId);
  const standaloneDetail = selectedId !== null && !selectedInItems;
  const showEmpty = !loading && !loadError && items.length === 0 && !standaloneDetail;
  const showFilterEmpty = showEmpty && appliedActive;
  const mainItems = items.filter((item) => item.completeness !== 'incompleto');
  const incompleteItems = items.filter((item) => item.completeness === 'incompleto');
  const onlyIncompleteFilter = appliedFilters.completeness === 'incompleto';
  const showMainTable = !onlyIncompleteFilter && (loading || mainItems.length > 0);
  const tablePlaceholder = loading
    ? 'Cargando tramos…'
    : loadError
      ? 'No se pudieron cargar los tramos.'
      : 'Sin tramos para mostrar.';

  const renderRow = (segment: FuelSegmentSummary) => {
    const selected = selectedId === segment.id;
    return (
      <SegmentRow
        key={segment.id}
        segment={segment}
        selected={selected}
        onSelect={() => void openDetail(segment.id)}
      >
        {selected && (
          <tr>
            <td colSpan={9} className="p-0">
              {detailLoading ? (
                <div className="border-l-4 border-[var(--primary)] bg-[var(--surface)] px-4 py-4 text-[12.5px] text-[var(--ink-muted)]">
                  Cargando tramo…
                </div>
              ) : detailError ? (
                <div
                  role="alert"
                  className="flex items-center justify-between gap-3 border-l-4 border-[var(--danger-fg)] bg-[var(--danger-bg)] px-4 py-4 text-[12.5px] text-[var(--danger-fg)]"
                >
                  <span>{detailError}</span>
                  {detailError !== 'El tramo ya no está disponible.' && (
                    <button
                      type="button"
                      onClick={() => void openDetail(segment.id, true)}
                      className="gk-focus min-h-[36px] cursor-pointer rounded-[8px] border border-[var(--danger-fg)] bg-[var(--card)] px-2.5 text-[12px] font-semibold text-[var(--danger-fg)]"
                    >
                      Reintentar
                    </button>
                  )}
                </div>
              ) : detail && detail.segment.id === segment.id ? (
                <SegmentDetailDrawer detail={detail} />
              ) : null}
            </td>
          </tr>
        )}
      </SegmentRow>
    );
  };

  const renderTable = (rows: FuelSegmentSummary[], caption: string) => (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            {[
              'Unidad',
              'Periodo',
              'Litros',
              'Costo',
              'Kilómetros',
              'Consumo',
              'Referencia',
              'Desviación',
              'Estado',
            ].map((header) => (
              <th
                key={header}
                scope="col"
                className="whitespace-nowrap border-b border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 text-left text-[11px] font-bold uppercase tracking-[0.04em] text-[var(--ink-muted)]"
              >
                {header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td colSpan={9} className="px-4 py-6 text-center text-[13px] text-[var(--ink-muted)]">
                {tablePlaceholder}
              </td>
            </tr>
          ) : (
            rows.flatMap(renderRow)
          )}
        </tbody>
      </table>
    </div>
  );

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
            {strip.kind === 'ok' ? 'Listo' : strip.kind === 'warn' ? 'Aviso' : 'Error'}
          </span>
          <span>{strip.text}</span>
        </div>
      )}

      {loadError && (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-3 rounded-[8px] border border-[var(--border)] bg-[var(--danger-bg)] px-3.5 py-2.5 text-[13px] text-[var(--danger-fg)]"
        >
          <span className="mr-auto">No se pudieron cargar los tramos.</span>
          <button
            type="button"
            onClick={() => void loadSegments(appliedFilters)}
            className="gk-focus min-h-[36px] cursor-pointer rounded-[8px] border border-[var(--danger-fg)] bg-[var(--card)] px-2.5 text-[12px] font-semibold text-[var(--danger-fg)]"
          >
            Reintentar
          </button>
        </div>
      )}

      <section className="overflow-hidden rounded-[12px] border border-[var(--border)] bg-[var(--card)]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] px-4 py-2.5">
          <h3 className="m-0 text-[16px] font-bold">Tramos de consumo</h3>
          <span className="tnum text-[12.5px] text-[var(--ink-muted)]">
            {loading ? 'Cargando…' : `${items.length} visibles`}
          </span>
        </div>

        <form
          onSubmit={applyFilters}
          aria-label="Filtros de tramos"
          className="flex flex-wrap items-end gap-2.5 border-b border-[var(--border)] bg-[var(--card)] px-4 py-3"
        >
          <div className="flex flex-col gap-1">
            <label
              htmlFor="fuel-segment-filter-unit"
              className="text-[11px] font-bold uppercase tracking-[0.04em] text-[var(--ink-muted)]"
            >
              Unidad
            </label>
            <select
              id="fuel-segment-filter-unit"
              value={filterUnit}
              onChange={(event) => setFilterUnit(event.target.value)}
              className="min-h-[36px] rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2 text-[13px]"
            >
              <option value="">Todas</option>
              {units.map((unit) => (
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
            {unitsError && (
              <div
                role="alert"
                className="flex flex-wrap items-center gap-2 rounded-[8px] border border-[var(--danger-fg)] bg-[var(--danger-bg)] px-2.5 py-1.5 text-[11.5px] text-[var(--danger-fg)]"
              >
                <span>No se pudieron cargar las unidades.</span>
                <button
                  type="button"
                  onClick={() => void loadUnits()}
                  disabled={unitsRetrying}
                  className="gk-focus min-h-[36px] cursor-pointer rounded-[8px] border border-[var(--danger-fg)] bg-[var(--card)] px-2 text-[11.5px] font-semibold text-[var(--danger-fg)] disabled:opacity-55"
                >
                  {unitsRetrying ? 'Reintentando…' : 'Reintentar'}
                </button>
              </div>
            )}
          </div>
          <div className="flex flex-col gap-1">
            <label
              htmlFor="fuel-segment-filter-status"
              className="text-[11px] font-bold uppercase tracking-[0.04em] text-[var(--ink-muted)]"
            >
              Estado
            </label>
            <select
              id="fuel-segment-filter-status"
              value={filterStatus}
              onChange={(event) => setFilterStatus(event.target.value as '' | FuelSegmentStatus)}
              className="min-h-[36px] rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2 text-[13px]"
            >
              <option value="">Todos</option>
              <option value="abierto">Abierto</option>
              <option value="cerrado">Cerrado</option>
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label
              htmlFor="fuel-segment-filter-completeness"
              className="text-[11px] font-bold uppercase tracking-[0.04em] text-[var(--ink-muted)]"
            >
              Completitud
            </label>
            <select
              id="fuel-segment-filter-completeness"
              value={filterCompleteness}
              onChange={(event) =>
                setFilterCompleteness(event.target.value as '' | FuelSegmentCompleteness)
              }
              className="min-h-[36px] rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2 text-[13px]"
            >
              <option value="">Todas</option>
              <option value="completo">Completo</option>
              <option value="incompleto">Incompleto</option>
              <option value="sin_calcular">Sin calcular</option>
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label
              htmlFor="fuel-segment-filter-from"
              className="text-[11px] font-bold uppercase tracking-[0.04em] text-[var(--ink-muted)]"
            >
              Desde
            </label>
            <input
              id="fuel-segment-filter-from"
              type="date"
              value={filterFrom}
              onChange={(event) => setFilterFrom(event.target.value)}
              className="tnum min-h-[36px] rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2 font-mono text-[12.5px]"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label
              htmlFor="fuel-segment-filter-to"
              className="text-[11px] font-bold uppercase tracking-[0.04em] text-[var(--ink-muted)]"
            >
              Hasta
            </label>
            <input
              id="fuel-segment-filter-to"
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
          {(appliedActive || filterUnit || filterStatus || filterCompleteness || filterFrom || filterTo) && (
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

        {showEmpty ? (
          <div className="px-4 py-8 text-center">
            <div className="text-[14px] font-bold">
              {showFilterEmpty ? 'Sin resultados con estos filtros.' : 'Sin tramos de consumo todavía.'}
            </div>
            {!showFilterEmpty && (
              <p className="mx-auto mt-1 mb-3 max-w-[62ch] text-[13px] text-[var(--ink-muted)]">
                Un tramo abre con la primera carga marcada como llena y cierra con la siguiente
                llena.
              </p>
            )}
            {showFilterEmpty ? (
              <button
                type="button"
                onClick={clearFilters}
                className="gk-focus min-h-[36px] rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3 text-[12.5px] font-semibold"
              >
                Limpiar filtros
              </button>
            ) : (
              <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => navigate('/combustible/cargas')}
                  className="gk-focus min-h-[36px] rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3 text-[12.5px] font-semibold"
                >
                  Ver cargas
                </button>
                {canWrite && (
                  <button
                    type="button"
                    onClick={() => navigate('/combustible/cargas')}
                    className="gk-focus min-h-[36px] rounded-[8px] border border-[var(--primary)] bg-[var(--primary)] px-3 text-[12.5px] font-semibold text-[var(--primary-fg)]"
                  >
                    ＋ Capturar carga
                  </button>
                )}
              </div>
            )}
          </div>
        ) : showMainTable ? (
          renderTable(mainItems, 'Tramos de consumo')
        ) : null}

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

      {!showEmpty && incompleteItems.length > 0 && (
        <section className="overflow-hidden rounded-[12px] border border-[var(--border)] bg-[var(--card)]">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] px-4 py-2.5">
            <h3 className="m-0 text-[15px] font-bold">
              Tramos incompletos ({incompleteItems.length})
            </h3>
            <span className="text-[12px] text-[var(--ink-muted)]">fuera del promedio de flota</span>
          </div>
          <div className="border-b border-[var(--border)] bg-[var(--warn-bg)] px-4 py-2 text-[12px] text-[var(--warn-fg)]">
            Se calculan, pero no son comparables ni entran al promedio de flota.
          </div>
          {renderTable(incompleteItems, 'Tramos incompletos')}
        </section>
      )}

      {selectedId && !selectedInItems && (
        <section className="overflow-hidden rounded-[12px] border border-[var(--border)] bg-[var(--card)]">
          {detailLoading ? (
            <div className="border-l-4 border-[var(--primary)] bg-[var(--surface)] px-4 py-4 text-[12.5px] text-[var(--ink-muted)]">
              Cargando tramo…
            </div>
          ) : detailError ? (
            <div
              role="alert"
              className="flex items-center justify-between gap-3 border-l-4 border-[var(--danger-fg)] bg-[var(--danger-bg)] px-4 py-4 text-[12.5px] text-[var(--danger-fg)]"
            >
              <span>{detailError}</span>
              {detailError !== 'El tramo ya no está disponible.' && (
                <button
                  type="button"
                  onClick={() => void openDetail(selectedId, true)}
                  className="gk-focus min-h-[36px] cursor-pointer rounded-[8px] border border-[var(--danger-fg)] bg-[var(--card)] px-2.5 text-[12px] font-semibold text-[var(--danger-fg)]"
                >
                  Reintentar
                </button>
              )}
            </div>
          ) : detail && detail.segment.id === selectedId ? (
            <SegmentDetailDrawer detail={detail} />
          ) : null}
        </section>
      )}
    </div>
  );
}
