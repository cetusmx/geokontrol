import { Fragment, useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  FUEL_OVERVIEW_DEFAULT_DAYS,
  getTodayInTimezone,
  type FleetFuelSummary,
  type FleetUnitFuelSummary,
  type FuelUnitOption,
} from '@geokontrol/core';
import { ApiError, api } from '../../lib/api.js';
import { APP_TIMEZONE, formatDateTime } from '../../lib/datetime.js';
import {
  deviationDirection,
  formatKm,
  formatMoney,
  fuelUnitLabel,
} from './format.js';
import { noComparableDetail, segmentReasonsText } from './segmentStatus.js';

interface AppliedFilters {
  unitId?: string;
  from?: string;
  to?: string;
}

function shiftCalendarDate(date: string, days: number): string {
  const [year, month, day] = date.split('-').map(Number);
  const shifted = new Date(Date.UTC(year!, month! - 1, day! + days));
  return [
    String(shifted.getUTCFullYear()).padStart(4, '0'),
    String(shifted.getUTCMonth() + 1).padStart(2, '0'),
    String(shifted.getUTCDate()).padStart(2, '0'),
  ].join('-');
}

function defaultRange(): { from: string; to: string } {
  const today = getTodayInTimezone(APP_TIMEZONE);
  return { from: shiftCalendarDate(today, -(FUEL_OVERVIEW_DEFAULT_DAYS - 1)), to: today };
}

function UnitStatusPill({ unit }: { unit: FleetUnitFuelSummary }) {
  const latest = unit.latestSegment;
  if (!latest) {
    if (unit.closedSegmentCount > 0) {
      return (
        <span className="inline-block whitespace-nowrap rounded-full bg-[var(--muted)] px-2.5 py-0.5 text-[11.5px] font-bold text-[var(--ink)]">
          sin calcular
        </span>
      );
    }
    if (!unit.hasReference) {
      return (
        <span className="inline-block whitespace-nowrap rounded-full bg-[var(--warn-bg)] px-2.5 py-0.5 text-[11.5px] font-bold text-[var(--warn-fg)]">
          sin referencia
        </span>
      );
    }
    return (
      <span className="inline-block whitespace-nowrap rounded-full bg-[var(--muted)] px-2.5 py-0.5 text-[11.5px] font-bold text-[var(--ink)]">
        sin tramos
      </span>
    );
  }
  const comparison = latest.comparison;
  const codes = new Set(comparison.incompleteReasons.map((reason) => reason.code));
  if (!comparison.isComplete && (comparison.referenceKmPerL === null || codes.has('sin_referencia'))) {
    return (
      <span className="inline-block whitespace-nowrap rounded-full bg-[var(--warn-bg)] px-2.5 py-0.5 text-[11.5px] font-bold text-[var(--warn-fg)]">
        sin referencia
      </span>
    );
  }
  return (
    <span
      className={`inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11.5px] font-bold ${
        comparison.isComplete
          ? 'bg-[var(--ok-bg)] text-[var(--ok-fg)]'
          : 'bg-[var(--warn-bg)] text-[var(--warn-fg)]'
      }`}
    >
      {comparison.isComplete ? 'completo' : 'incompleto'}
    </span>
  );
}

export function VistaGlobalPanel() {
  const navigate = useNavigate();
  const initialRangeRef = useRef<{ from: string; to: string } | null>(null);
  if (initialRangeRef.current === null) initialRangeRef.current = defaultRange();
  const initialRange = initialRangeRef.current;

  const [units, setUnits] = useState<FuelUnitOption[]>([]);
  const [unitsError, setUnitsError] = useState(false);
  const [unitsRetrying, setUnitsRetrying] = useState(false);
  const unitsSeqRef = useRef(0);
  const [overview, setOverview] = useState<FleetFuelSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [filterError, setFilterError] = useState<string | null>(null);
  const [selectedUnitId, setSelectedUnitId] = useState<string | null>(null);

  const [filterUnit, setFilterUnit] = useState('');
  const [filterFrom, setFilterFrom] = useState(initialRange.from);
  const [filterTo, setFilterTo] = useState(initialRange.to);
  const [appliedFilters, setAppliedFilters] = useState<AppliedFilters>({
    from: initialRange.from,
    to: initialRange.to,
  });
  const seqRef = useRef(0);
  const requestedFiltersRef = useRef<AppliedFilters>(initialRange);

  const loadOverview = useCallback(async (filters: AppliedFilters) => {
    const seq = seqRef.current + 1;
    seqRef.current = seq;
    requestedFiltersRef.current = filters;
    setLoading(true);
    setLoadError(false);
    setFilterError(null);
    try {
      const res = await api.getFuelOverview(filters);
      if (seq !== seqRef.current) return;
      setOverview(res);
      const effectiveUnitId = res.filters.unitId ?? filters.unitId;
      const effectiveFrom = res.filters.from ?? filters.from;
      const effectiveTo = res.filters.to ?? filters.to;
      const effectiveFilters: AppliedFilters = {};
      if (effectiveUnitId) effectiveFilters.unitId = effectiveUnitId;
      if (effectiveFrom) effectiveFilters.from = effectiveFrom;
      if (effectiveTo) effectiveFilters.to = effectiveTo;
      setAppliedFilters(effectiveFilters);
      if (res.filters.from !== null && res.filters.to !== null) {
        setFilterFrom(res.filters.from);
        setFilterTo(res.filters.to);
      }
      setLoadError(false);
    } catch (err) {
      if (seq !== seqRef.current) return;
      if (err instanceof ApiError && err.status === 400) {
        const message =
          err.fields?.from?.[0] ??
          err.fields?.to?.[0] ??
          err.message ??
          'La fecha Desde no puede ser posterior a Hasta.';
        setFilterError(message);
        setLoadError(false);
      } else {
        setLoadError(true);
      }
    } finally {
      if (seq === seqRef.current) setLoading(false);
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

  useEffect(() => {
    void loadUnits();
    void loadOverview(initialRange);
  }, [loadOverview, loadUnits, initialRange]);

  const applyFilters = (event?: FormEvent) => {
    event?.preventDefault();
    if ((filterFrom && !filterTo) || (!filterFrom && filterTo)) {
      setFilterError('Indica Desde y Hasta.');
      return;
    }
    if (filterFrom && filterTo && filterFrom > filterTo) {
      setFilterError('La fecha Desde no puede ser posterior a Hasta.');
      return;
    }
    const next: AppliedFilters = {};
    if (filterUnit) next.unitId = filterUnit;
    if (filterFrom && filterTo) {
      next.from = filterFrom;
      next.to = filterTo;
    } else {
      const range = defaultRange();
      setFilterFrom(range.from);
      setFilterTo(range.to);
      next.from = range.from;
      next.to = range.to;
    }
    setSelectedUnitId(null);
    void loadOverview(next);
  };

  const clearFilters = () => {
    const range = defaultRange();
    setFilterUnit('');
    setFilterFrom(range.from);
    setFilterTo(range.to);
    setFilterError(null);
    setSelectedUnitId(null);
    void loadOverview({ from: range.from, to: range.to });
  };

  const appliedActive =
    appliedFilters.unitId !== undefined ||
    appliedFilters.from !== undefined ||
    appliedFilters.to !== undefined;
  const filterInputsActive =
    filterUnit !== '' || filterFrom !== '' || filterTo !== '';

  return (
    <div className="flex flex-col gap-3">
      {loadError && (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-3 rounded-[8px] border border-[var(--border)] bg-[var(--danger-bg)] px-3.5 py-2.5 text-[13px] text-[var(--danger-fg)]"
        >
          <span className="mr-auto">No se pudo cargar la vista global.</span>
          <button
            type="button"
            onClick={() => void loadOverview(requestedFiltersRef.current)}
            className="gk-focus min-h-[36px] cursor-pointer rounded-[8px] border border-[var(--danger-fg)] bg-[var(--card)] px-2.5 text-[12px] font-semibold text-[var(--danger-fg)]"
          >
            Reintentar
          </button>
        </div>
      )}

      <section className="overflow-hidden rounded-[12px] border border-[var(--border)] bg-[var(--card)]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] px-4 py-2.5">
          <h3 className="m-0 text-[16px] font-bold">Vista global</h3>
          <span className="tnum text-[12.5px] text-[var(--ink-muted)]">
            {loading ? 'Cargando vista global…' : 'Promedio de flota como contexto'}
          </span>
        </div>

        <form
          onSubmit={applyFilters}
          aria-label="Filtros de vista global"
          className="flex flex-wrap items-end gap-2.5 border-b border-[var(--border)] bg-[var(--card)] px-4 py-3"
        >
          <div className="flex flex-col gap-1">
            <label
              htmlFor="fuel-overview-filter-unit"
              className="text-[11px] font-bold uppercase tracking-[0.04em] text-[var(--ink-muted)]"
            >
              Unidad
            </label>
            <select
              id="fuel-overview-filter-unit"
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
              htmlFor="fuel-overview-filter-from"
              className="text-[11px] font-bold uppercase tracking-[0.04em] text-[var(--ink-muted)]"
            >
              Desde
            </label>
            <input
              id="fuel-overview-filter-from"
              type="date"
              value={filterFrom}
              onChange={(event) => setFilterFrom(event.target.value)}
              className="tnum min-h-[36px] rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2 font-mono text-[12.5px]"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label
              htmlFor="fuel-overview-filter-to"
              className="text-[11px] font-bold uppercase tracking-[0.04em] text-[var(--ink-muted)]"
            >
              Hasta
            </label>
            <input
              id="fuel-overview-filter-to"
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
          {(appliedActive || filterInputsActive) && (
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

        {loading && overview === null ? (
          <div className="px-4 py-8 text-center text-[13px] text-[var(--ink-muted)]">
            Cargando vista global…
          </div>
        ) : loadError && overview === null ? (
          <div className="px-4 py-8 text-center text-[13px] text-[var(--ink-muted)]">
            No disponible.
          </div>
        ) : overview === null ? null : overview.units.length === 0 ? (
          <div className="px-4 py-8 text-center">
            <div className="text-[14px] font-bold">
              {appliedActive ? 'Sin resultados con estos filtros.' : 'Sin unidades en el catálogo.'}
            </div>
            {appliedActive && (
              <button
                type="button"
                onClick={clearFilters}
                className="gk-focus mt-3 min-h-[36px] rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3 text-[12.5px] font-semibold"
              >
                Limpiar filtros
              </button>
            )}
          </div>
        ) : (
          <div className="flex flex-col gap-3 p-4">
            <section
              aria-label="Promedio de flota"
              className="rounded-[12px] border border-[var(--border)] bg-[var(--surface)] p-3.5"
            >
              <h4 className="m-0 text-[15px] font-bold">Promedio de flota</h4>
              {overview.fleet.averageKmPerL === null ? (
                <p className="mt-1.5 mb-0 text-[14px] font-bold">
                  Promedio de flota: sin tramos completos todavía
                </p>
              ) : (
                <div className="tnum mt-1 text-[22px] font-bold">
                  {overview.fleet.averageKmPerL} km/L
                </div>
              )}
              <p className="mt-1 mb-2 max-w-[86ch] text-[12.5px] text-[var(--ink-muted)]">
                {overview.filters.unitId
                  ? 'Contexto ponderado por kilómetros de los tramos cerrados completos de la unidad filtrada. No es la vara de comparación: cada unidad se compara contra su referencia.'
                  : 'Contexto ponderado por kilómetros de los tramos cerrados completos. No es la vara de comparación: cada unidad se compara contra su referencia.'}
              </p>
              <dl className="m-0 grid grid-cols-2 gap-2 text-[12px] md:grid-cols-4">
                <div>
                  <dt className="text-[var(--ink-muted)]">Litros</dt>
                  <dd className="tnum m-0 font-semibold">
                    {overview.fleet.segmentCount > 0 ? `${overview.fleet.totalLiters} L` : '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-[var(--ink-muted)]">Distancia</dt>
                  <dd className="tnum m-0 font-semibold">
                    {overview.fleet.segmentCount > 0
                      ? formatKm(overview.fleet.totalDistanceM)
                      : '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-[var(--ink-muted)]">Tramos completos</dt>
                  <dd className="tnum m-0 font-semibold">{overview.fleet.segmentCount}</dd>
                </div>
                <div>
                  <dt className="text-[var(--ink-muted)]">Tramos incompletos</dt>
                  <dd className="tnum m-0 font-semibold">{overview.fleet.incompleteSegmentCount}</dd>
                </div>
              </dl>
            </section>

            <div className="overflow-x-auto rounded-[8px] border border-[var(--border)]">
              <table className="w-full border-collapse">
                <caption className="sr-only">Consumo por unidad</caption>
                <thead>
                  <tr>
                    {[
                      'Unidad',
                      'Referencia',
                      'Último tramo evaluado',
                      'Consumo del último tramo',
                      'Consumo acumulado',
                      'Desviación',
                      'Estado',
                    ].map((header) => (
                      <th
                        key={header}
                        scope="col"
                        className="whitespace-nowrap border-b border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-left text-[11px] font-bold uppercase tracking-[0.04em] text-[var(--ink-muted)]"
                      >
                        {header}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {overview.units.map((unit) => {
                    const selected = selectedUnitId === unit.unitId;
                    const latest = unit.latestSegment;
                    const comparison = latest?.comparison ?? null;
                    const noLatestLabel =
                      unit.closedSegmentCount > 0 ? 'Sin tramo evaluado' : 'Sin tramo cerrado';
                    const laterUnevaluated =
                      latest !== null &&
                      overview.incompleteSegments.some(
                        (segment) =>
                          segment.unitId === unit.unitId &&
                          segment.comparison === null &&
                          segment.closedAt !== null &&
                          new Date(segment.closedAt).getTime() >
                            new Date(latest.closedAt).getTime(),
                      );
                    const comparable =
                      comparison !== null &&
                      comparison.isComplete &&
                      comparison.deviationPct !== null;
                    return (
                      <Fragment key={unit.unitId}>
                        <tr
                          tabIndex={0}
                          aria-selected={selected}
                          data-testid={`fuel-overview-unit-${unit.unitId}`}
                          onClick={() =>
                            setSelectedUnitId(selected ? null : unit.unitId)
                          }
                          onKeyDown={(event) => {
                            if (event.target !== event.currentTarget) return;
                            if (event.key === 'Enter' || event.key === ' ') {
                              event.preventDefault();
                              setSelectedUnitId(selected ? null : unit.unitId);
                            }
                          }}
                          className={`cursor-pointer border-b border-[var(--border)] text-[13px] ${
                            selected
                              ? 'bg-[var(--muted)] shadow-[inset_3px_0_0_var(--primary)]'
                              : 'bg-[var(--card)]'
                          }`}
                        >
                          <td className="px-3 py-2 align-middle">
                            <span className="font-mono text-[13px] font-semibold">
                              {unit.code}
                            </span>
                            {unit.plate && (
                              <span className="block text-[11.5px] text-[var(--ink-muted)]">
                                {unit.plate}
                              </span>
                            )}
                            {!unit.isActive && (
                              <span className="mt-1 inline-block whitespace-nowrap rounded-full bg-[var(--muted)] px-2 py-0.5 text-[10.5px] font-bold text-[var(--ink-muted)]">
                                inactiva
                              </span>
                            )}
                          </td>
                          <td className="tnum px-3 py-2 align-middle">
                            {unit.hasReference && unit.referenceKmPerL ? (
                              `${unit.referenceKmPerL} km/L`
                            ) : (
                              <span className="inline-block whitespace-nowrap rounded-full bg-[var(--warn-bg)] px-2.5 py-0.5 text-[11.5px] font-bold text-[var(--warn-fg)]">
                                sin referencia
                              </span>
                            )}
                          </td>
                          <td className="tnum px-3 py-2 align-middle">
                            {latest ? (
                              <>
                                {formatDateTime(latest.closedAt)}
                                {laterUnevaluated && (
                                  <>
                                    <span className="mt-0.5 block text-[11px] font-semibold text-[var(--warn-fg)]">
                                      Último tramo evaluado
                                    </span>
                                    <span className="block text-[11px] text-[var(--warn-fg)]">
                                      Hay un tramo cerrado posterior sin calcular.
                                    </span>
                                  </>
                                )}
                              </>
                            ) : (
                              noLatestLabel
                            )}
                          </td>
                          <td className="tnum px-3 py-2 align-middle">
                            {latest
                              ? comparison?.consumptionKmPerL
                                ? `${comparison.consumptionKmPerL} km/L`
                                : '—'
                              : noLatestLabel}
                          </td>
                          <td className="tnum px-3 py-2 align-middle">
                            {unit.consumptionKmPerL ? (
                              `${unit.consumptionKmPerL} km/L`
                            ) : (
                              <span className="text-[var(--ink-muted)]">Sin tramos completos</span>
                            )}
                            <span className="mt-0.5 block text-[11px] text-[var(--ink-muted)]">
                              {unit.completeSegmentCount} completos · {unit.incompleteSegmentCount}{' '}
                              incompletos
                            </span>
                          </td>
                          <td className="tnum px-3 py-2 align-middle">
                            {!latest ? (
                              noLatestLabel
                            ) : comparable && comparison ? (
                              <>
                                {`${comparison.deviationPct} %`}
                                <span className="mt-0.5 block text-[11px] text-[var(--ink-muted)]">
                                  {deviationDirection(comparison.deviationPct!)}
                                </span>
                              </>
                            ) : (
                              <>
                                No comparable
                                <span className="mt-0.5 block text-[11px] text-[var(--ink-muted)]">
                                  {noComparableDetail(comparison)}
                                </span>
                              </>
                            )}
                          </td>
                          <td className="px-3 py-2 align-middle">
                            <UnitStatusPill unit={unit} />
                          </td>
                        </tr>
                        {selected && (
                          <tr>
                            <td colSpan={7} className="bg-[var(--surface)] px-4 py-3">
                              <div className="flex flex-wrap items-center justify-between gap-3">
                                <div className="text-[13px]">
                                  <strong>{unit.code}</strong>
                                  {latest ? (
                                    <>
                                      {' '}
                                      ·{' '}
                                      {laterUnevaluated
                                        ? 'Último tramo evaluado'
                                        : 'Último tramo cerrado'}{' '}
                                      <span className="tnum">
                                        {formatDateTime(latest.closedAt)}
                                      </span>
                                      {laterUnevaluated && (
                                        <span className="mt-0.5 block text-[11.5px] text-[var(--warn-fg)]">
                                          Hay un tramo cerrado posterior sin calcular.
                                        </span>
                                      )}
                                    </>
                                  ) : (
                                    ` · ${noLatestLabel}`
                                  )}
                                </div>
                                {latest && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      navigate(
                                        `/combustible/tramos?segment=${encodeURIComponent(
                                          latest.segmentId,
                                        )}`,
                                      )
                                    }
                                    className="gk-focus min-h-[36px] rounded-[8px] border border-[var(--primary)] bg-[var(--primary)] px-3 text-[12.5px] font-semibold text-[var(--primary-fg)]"
                                  >
                                    Abrir tramo
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {overview.incompleteSegments.length > 0 && (
              <section
                aria-label="Tramos incompletos"
                className="overflow-hidden rounded-[8px] border border-[var(--border)] bg-[var(--card)]"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-3 py-2">
                  <h4 className="m-0 text-[14px] font-bold">
                    Tramos incompletos ({overview.incompleteSegments.length})
                  </h4>
                  <span className="text-[11.5px] text-[var(--ink-muted)]">
                    fuera del promedio de flota
                  </span>
                </div>
                <div className="border-b border-[var(--border)] bg-[var(--warn-bg)] px-3 py-2 text-[12px] text-[var(--warn-fg)]">
                  Se calculan, pero no son comparables ni entran al promedio de flota.
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse">
                    <caption className="sr-only">Tramos incompletos</caption>
                    <thead>
                      <tr>
                        {[
                          'Unidad',
                          'Periodo',
                          'Litros',
                          'Costo',
                          'Consumo',
                          'Referencia',
                          'Motivos',
                        ].map((header) => (
                          <th
                            key={header}
                            scope="col"
                            className="whitespace-nowrap border-b border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-left text-[11px] font-bold uppercase tracking-[0.04em] text-[var(--ink-muted)]"
                          >
                            {header}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {overview.incompleteSegments.map((segment) => (
                        <tr
                          key={segment.id}
                          className="border-b border-[var(--border)] text-[12.5px] last:border-b-0"
                        >
                          <td className="px-3 py-2 font-mono font-semibold">
                            {segment.unitCode}
                          </td>
                          <td className="tnum px-3 py-2">
                            {formatDateTime(segment.openedAt)} →{' '}
                            {formatDateTime(segment.closedAt)}
                          </td>
                          <td className="tnum px-3 py-2">{segment.liters} L</td>
                          <td className="tnum px-3 py-2">{formatMoney(segment.costMxn)}</td>
                          <td className="tnum px-3 py-2">
                            {segment.comparison?.consumptionKmPerL
                              ? `${segment.comparison.consumptionKmPerL} km/L`
                              : '—'}
                          </td>
                          <td className="tnum px-3 py-2">
                            {segment.comparison ? (
                              segment.comparison.referenceKmPerL ? (
                                `${segment.comparison.referenceKmPerL} km/L`
                              ) : (
                                'sin referencia'
                              )
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="px-3 py-2 text-[var(--warn-fg)]">
                            {segmentReasonsText(segment) ||
                              (segment.completeness === 'sin_calcular'
                                ? 'Sin calcular'
                                : '—')}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
