import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import type {
  FuelUnitOption,
  MonthlyCoverage,
  MonthlyReportView,
  NonComparableListResponse,
  NonComparableTripRow,
} from '@geokontrol/core';
import { ROLE_LABELS } from '@geokontrol/core';
import { useAuth } from '../../../auth/AuthContext.js';
import { ApiError, api } from '../../../lib/api.js';
import { formatDateTime } from '../format.js';
import {
  IncompleteSegmentsList,
  NonComparablesTable,
  Pill,
} from './components.js';
import { monthLabel, reasonLabel, sortedReasonEntries } from './helpers.js';

function unitLabel(unit: FuelUnitOption): string {
  return `${unit.code}${unit.plate ? ` · ${unit.plate}` : ''}${unit.isActive ? '' : ' · inactiva'}`;
}

export function ComparacionHistoricaNoComparablesPage() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const mesParam = searchParams.get('mes') ?? '';
  const unidadParam = searchParams.get('unidad') ?? '';
  const motivoParam = searchParams.get('motivo') ?? '';

  const [units, setUnits] = useState<FuelUnitOption[]>([]);
  const [draftUnidad, setDraftUnidad] = useState(unidadParam);
  const [response, setResponse] = useState<NonComparableListResponse | null>(null);
  const [report, setReport] = useState<MonthlyReportView | null>(null);
  const [coverage, setCoverage] = useState<MonthlyCoverage | null>(null);
  const [items, setItems] = useState<NonComparableTripRow[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notClosed, setNotClosed] = useState(false);
  const [reloadToken, setReloadToken] = useState(0);
  const seqRef = useRef(0);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    void api
      .listFuelUnits({ signal: controller.signal })
      .then((res) => {
        if (!active) return;
        setUnits(
          [...res.items].sort((a, b) => {
            if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
            return a.code.localeCompare(b.code);
          }),
        );
      })
      .catch(() => undefined);
    return () => {
      active = false;
      controller.abort();
    };
  }, []);

  useEffect(() => {
    setDraftUnidad(unidadParam);
  }, [unidadParam]);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const seq = seqRef.current + 1;
    seqRef.current = seq;
    setLoading(true);
    setError(null);
    setNotClosed(false);
    setResponse(null);
    setReport(null);
    setCoverage(null);
    setItems([]);
    setNextCursor(null);
    const load = async () => {
      try {
        const res = await api.listMonthlyNonComparables(
          {
            month: mesParam || undefined,
            unitId: unidadParam || undefined,
            reason: motivoParam || undefined,
            limit: 50,
          },
          { signal: controller.signal },
        );
        if (!active || seqRef.current !== seq) return;
        setResponse(res);
        setItems(res.items);
        setNextCursor(res.nextCursor);
        try {
          const reportRes = await api.getMonthlyReport(
            {
              month: res.filters.month,
              unitId: unidadParam || undefined,
            },
            { signal: controller.signal },
          );
          if (active && seqRef.current === seq) {
            setReport(reportRes);
            const reportData = reportRes.report;
            if (reportData) {
              setCoverage(
                unidadParam
                  ? reportData.units.find((unit) => unit.unitId === unidadParam)?.coverage ??
                      null
                  : reportData.coverage,
              );
            }
          }
        } catch {
          if (active && seqRef.current === seq) {
            setReport(null);
            setCoverage(null);
            setError('No se pudo cargar la cobertura y los tramos del informe.');
          }
        }
      } catch (err) {
        if (!active || seqRef.current !== seq) return;
        if (err instanceof ApiError && err.status === 409) {
          setNotClosed(true);
          return;
        }
        setError('No se pudieron cargar los viajes no comparables.');
      } finally {
        if (active && seqRef.current === seq) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
      controller.abort();
    };
  }, [mesParam, unidadParam, motivoParam, reloadToken]);

  const effectiveMonth = response?.filters.month ?? mesParam;
  const byReason = useMemo(() => response?.counts.byReason ?? {}, [response]);
  const reasonEntries = useMemo(() => sortedReasonEntries(byReason), [byReason]);
  const totalByReason = useMemo(
    () => Object.values(byReason).reduce((sum, count) => sum + count, 0),
    [byReason],
  );
  const outOfPeriodCount =
    coverage?.outOfPeriodCount ?? byReason.fuera_de_periodo ?? 0;
  const inPeriodNonComparable =
    coverage?.nonComparableTrips ??
    Math.max(0, totalByReason - (byReason.fuera_de_periodo ?? 0));
  const hasActiveFilters = Boolean(motivoParam || unidadParam);

  const buildParams = (update: { motivo?: string | null; unidad?: string | null }) => {
    const next = new URLSearchParams();
    if (effectiveMonth || mesParam) next.set('mes', effectiveMonth || mesParam);
    const nextUnit =
      update.unidad === undefined ? unidadParam : update.unidad ?? '';
    if (nextUnit) next.set('unidad', nextUnit);
    const nextReason =
      update.motivo === undefined ? motivoParam : update.motivo ?? '';
    if (nextReason) next.set('motivo', nextReason);
    return next;
  };

  const selectReason = (reason: string | null) => {
    setSearchParams(buildParams({ motivo: reason }));
  };

  const applyUnit = () => {
    setSearchParams(buildParams({ unidad: draftUnidad || null }));
  };

  const clearFilters = () => {
    setDraftUnidad('');
    const next = new URLSearchParams();
    if (effectiveMonth) next.set('mes', effectiveMonth);
    setSearchParams(next);
  };

  const loadMore = async () => {
    if (!nextCursor || !response) return;
    const seq = seqRef.current;
    setLoadingMore(true);
    try {
      const res = await api.listMonthlyNonComparables({
        month: response.filters.month,
        unitId: unidadParam || undefined,
        reason: motivoParam || undefined,
        limit: 50,
        cursor: nextCursor,
      });
      if (seqRef.current !== seq) return;
      setItems((previous) => [...previous, ...res.items]);
      setNextCursor(res.nextCursor);
    } catch {
      if (seqRef.current === seq) {
        setError('No se pudieron cargar más viajes no comparables.');
      }
    } finally {
      if (seqRef.current === seq) setLoadingMore(false);
    }
  };

  const backLink = `/analisis/comparacion-historica/informe?mes=${encodeURIComponent(
    effectiveMonth || mesParam,
  )}${unidadParam ? `&unidad=${encodeURIComponent(unidadParam)}` : ''}`;

  return (
    <div className="min-h-screen bg-[var(--surface)] px-5 py-4 text-[var(--ink)]">
      <div className="mx-auto max-w-[1200px]">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="m-0 mb-0.5 text-[11px] font-bold uppercase tracking-[0.05em] text-[var(--ink-muted)]">
              Análisis / Comparación histórica · {user ? ROLE_LABELS[user.role] : ''}
            </p>
            <h1 className="m-0 text-[22px] font-bold">Viajes no comparables</h1>
            <p className="mt-1 mb-0 text-[13px] text-[var(--ink-muted)]">
              Ningún viaje no comparable suma en totales, promedios ni comparaciones (INV-9).
              Se listan aparte con su etiqueta y motivo.
            </p>
          </div>
          <Link
            to={backLink}
            className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[12px] font-semibold"
          >
            ← Volver al informe
          </Link>
        </div>

        {loading ? (
          <div className="mt-4 rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-4 text-[13px] text-[var(--ink-muted)]">
            Cargando viajes no comparables…
          </div>
        ) : null}
        {notClosed ? (
          <div
            role="status"
            className="mt-4 rounded-[8px] border border-[var(--warn-fg)] bg-[var(--warn-bg)] px-3 py-2 text-[12.5px] text-[var(--warn-fg)]"
          >
            El periodo aún está en conciliación; el informe definitivo no está disponible.
          </div>
        ) : null}
        {error ? (
          <div
            role="alert"
            className="mt-4 rounded-[8px] border border-[var(--danger-fg)] bg-[var(--danger-bg)] px-3 py-2 text-[12.5px] text-[var(--danger-fg)]"
          >
            <div>{error}</div>
            <button
              type="button"
              onClick={() => setReloadToken((value) => value + 1)}
              className="gk-focus mt-1.5 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[12px] font-semibold text-[var(--ink)]"
            >
              Reintentar
            </button>
          </div>
        ) : null}

        {response ? (
          <>
            <section className="mt-4 rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="m-0 text-[15px] font-bold">
                  Resumen de cobertura · {monthLabel(response.filters.month)}
                </h2>
                <span className="text-[12px] text-[var(--ink-muted)]">
                  {totalByReason} viajes no comparables
                </span>
              </div>
              {coverage ? (
                <div className="tnum mt-1 text-[13px] font-semibold" data-testid="non-comparables-coverage">
                  {coverage.comparableTrips} viajes comparables de {coverage.totalTrips} viajes
                  del periodo · cobertura{' '}
                  {coverage.coverageRatio === null
                    ? '—'
                    : `${(coverage.coverageRatio * 100).toFixed(0)} %`} ·{' '}
                  {coverage.nonComparableTrips} no comparables del periodo · {outOfPeriodCount}{' '}
                  fuera de periodo contados aparte
                </div>
              ) : (
                <div className="tnum mt-1 text-[13px] font-semibold">
                  {inPeriodNonComparable} no comparables del periodo · {outOfPeriodCount} fuera
                  de periodo contados aparte
                </div>
              )}
              <p className="mt-1 text-[12px] text-[var(--ink-muted)]">
                Ningún viaje no comparable suma en totales, promedios ni comparaciones
                (INV-9). Se listan aparte con su etiqueta y motivo.
              </p>
              <div
                role="group"
                aria-label="Filtrar no comparables por motivo"
                className="mt-2 flex flex-wrap gap-1.5"
              >
                <button
                  type="button"
                  aria-pressed={motivoParam === ''}
                  onClick={() => selectReason(null)}
                  className={`gk-focus rounded-full border px-2.5 py-1 text-[11.5px] font-semibold ${
                    motivoParam === ''
                      ? 'border-[var(--primary)] bg-[var(--muted)]'
                      : 'border-[var(--border)] bg-[var(--surface)]'
                  }`}
                >
                  Todos ({totalByReason})
                </button>
                {reasonEntries.map(([reason, count]) => (
                  <button
                    key={reason}
                    type="button"
                    aria-pressed={motivoParam === reason}
                    onClick={() => selectReason(reason)}
                    className={`gk-focus rounded-full border px-2.5 py-1 text-[11.5px] font-semibold ${
                      motivoParam === reason
                        ? 'border-[var(--primary)] bg-[var(--muted)]'
                        : 'border-[var(--border)] bg-[var(--surface)]'
                    }`}
                  >
                    {reasonLabel(reason)} ({count})
                  </button>
                ))}
              </div>
            </section>

            <section className="mt-3 flex flex-wrap items-end gap-2.5 rounded-[12px] border border-[var(--border)] bg-[var(--card)] px-3 py-2.5">
              <div className="flex min-w-[190px] flex-col gap-1">
                <label htmlFor="noncomp-unit" className="text-[11px] font-bold uppercase text-[var(--ink-muted)]">
                  Unidad
                </label>
                <select
                  id="noncomp-unit"
                  value={draftUnidad}
                  onChange={(event) => setDraftUnidad(event.target.value)}
                  className="min-h-[36px] rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 text-[13px]"
                >
                  <option value="">Todas</option>
                  {units.map((unit) => (
                    <option key={unit.id} value={unit.id}>
                      {unitLabel(unit)}
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="button"
                onClick={applyUnit}
                className="gk-focus min-h-[36px] rounded-[8px] border border-[var(--primary)] bg-[var(--primary)] px-2.5 text-[12.5px] font-semibold text-[var(--primary-fg)]"
              >
                Aplicar filtros
              </button>
              <button
                type="button"
                onClick={clearFilters}
                className="gk-focus min-h-[36px] rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2.5 text-[12.5px] font-semibold"
              >
                Limpiar filtros
              </button>
              {response.filters.reason ? (
                <Pill variant="warn">motivo: {reasonLabel(response.filters.reason)}</Pill>
              ) : null}
            </section>

            <section className="mt-3 overflow-hidden rounded-[12px] border border-[var(--border)] bg-[var(--card)]">
              <div className="border-b border-[var(--border)] px-3 py-2 text-[12.5px]">
                <strong>{response.counts.total} viajes no comparables</strong> con los filtros
                efectivos · {monthLabel(response.filters.month)}
              </div>
              {items.length > 0 ? (
                <NonComparablesTable items={items} month={response.filters.month} />
              ) : (
                <div
                  data-testid="non-comparables-empty"
                  className="border-t border-[var(--border)] px-3 py-5 text-center text-[12.5px] text-[var(--ink-muted)]"
                >
                  <div>
                    {hasActiveFilters
                      ? 'Sin viajes no comparables con estos filtros.'
                      : `Sin viajes no comparables en ${monthLabel(response.filters.month)}.`}
                  </div>
                  {hasActiveFilters ? (
                    <button
                      type="button"
                      onClick={clearFilters}
                      className="gk-focus mt-2 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[12px] font-semibold"
                    >
                      Limpiar filtros
                    </button>
                  ) : null}
                </div>
              )}
              {nextCursor !== null ? (
                <div className="border-t border-[var(--border)] px-3 py-2 text-center">
                  <button
                    type="button"
                    disabled={loadingMore}
                    onClick={() => void loadMore()}
                    className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[12px] font-semibold disabled:opacity-55"
                  >
                    {loadingMore ? 'Cargando…' : 'Cargar más'}
                  </button>
                </div>
              ) : null}
            </section>

            {report?.report ? (
              <div className="mt-3">
                <IncompleteSegmentsList segments={report.report.incompleteSegments} />
              </div>
            ) : null}
          </>
        ) : null}

        {response && !loading ? (
          <p className="mt-3 text-[11.5px] text-[var(--ink-muted)]">
            Consultado: {formatDateTime(new Date().toISOString())}
          </p>
        ) : null}
      </div>
    </div>
  );
}
