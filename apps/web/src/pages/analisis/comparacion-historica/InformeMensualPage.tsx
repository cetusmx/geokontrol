import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ROLE_LABELS,
  computeAnalysisRetention,
  getTodayInTimezone,
  type FuelUnitOption,
  type MonthlyReportView,
  type MonthlyUnitView,
} from '@geokontrol/core';
import { useAuth } from '../../../auth/AuthContext.js';
import { ThemeToggle } from '../../../components/ThemeToggle.js';
import { ApiError, api } from '../../../lib/api.js';
import { APP_TIMEZONE, formatDateTime } from '../format.js';
import {
  CoverageCard,
  FleetContextCard,
  FleetTable,
  IncompleteSegmentsList,
  MethodNote,
  Pill,
  TripsAttributionTable,
  UnitCoverageCard,
  UnitDetailBlocks,
  UnitStatePills,
  stateLabel,
} from './components.js';
import { formatKmPerL, formatSignedPct, monthLabel } from './helpers.js';

function unitLabel(unit: FuelUnitOption): string {
  return `${unit.code}${unit.plate ? ` · ${unit.plate}` : ''}${unit.isActive ? '' : ' · inactiva'}`;
}

export function ComparacionHistoricaInformePage() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const mesParam = searchParams.get('mes') ?? '';
  const unidadParam = searchParams.get('unidad') ?? '';
  const avisoParam = searchParams.get('aviso') ?? '';

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [units, setUnits] = useState<FuelUnitOption[]>([]);
  const [draftMes, setDraftMes] = useState(mesParam);
  const [draftUnidad, setDraftUnidad] = useState(unidadParam);
  const [filterError, setFilterError] = useState<{ message: string; field: 'month' | null } | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [initialized, setInitialized] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<MonthlyReportView | null>(null);
  const [unitView, setUnitView] = useState<MonthlyUnitView | null>(null);
  const [unitFleetReport, setUnitFleetReport] = useState<MonthlyReportView | null>(null);
  const [exportAudit, setExportAudit] = useState<{
    actorName: string;
    at: string;
    scope: string;
  } | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [reloadToken, setReloadToken] = useState(0);
  const seqRef = useRef(0);
  const mesInputRef = useRef<HTMLInputElement | null>(null);

  const currentMonth = useMemo(() => getTodayInTimezone(APP_TIMEZONE).slice(0, 7), []);
  const fallbackRetentionStart = useMemo(
    () => computeAnalysisRetention(new Date(), APP_TIMEZONE).startDate.slice(0, 7),
    [],
  );

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    void api
      .listFuelUnits({ signal: controller.signal })
      .then((response) => {
        if (!active) return;
        const sorted = [...response.items].sort((a, b) => {
          if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
          return a.code.localeCompare(b.code);
        });
        setUnits(sorted);
      })
      .catch(() => {
        if (active) setUnits([]);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, []);

  useEffect(() => {
    setDraftMes(mesParam);
    setDraftUnidad(unidadParam);
    setFilterError(null);
  }, [mesParam, unidadParam]);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const seq = seqRef.current + 1;
    seqRef.current = seq;
    setLoading(true);
    setError(null);
    setExportAudit(null);
    setExportError(null);
    if (mesParam) {
      const trimmed = mesParam.trim();
      let monthMessage: string | null = null;
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(trimmed)) {
        monthMessage = 'El mes no es válido.';
      } else if (trimmed > currentMonth) {
        monthMessage = 'El mes no puede ser futuro.';
      } else if (trimmed < fallbackRetentionStart) {
        monthMessage = `El mes está fuera de la retención de 3 años. Puedes consultar desde ${monthLabel(fallbackRetentionStart)}.`;
      }
      if (monthMessage) {
        setFilterError({ message: monthMessage, field: 'month' });
        setLoading(false);
        setInitialized(true);
        return () => {
          active = false;
          controller.abort();
        };
      }
    }
    const load = async () => {
      try {
        if (unidadParam) {
          const unitResponse = await api.getMonthlyUnitReport(
            unidadParam,
            { month: mesParam || undefined },
            { signal: controller.signal },
          );
          let fleetResponse: MonthlyReportView | null = null;
          try {
            fleetResponse = await api.getMonthlyReport(
              { month: unitResponse.filters.month, unitId: unidadParam },
              { signal: controller.signal },
            );
          } catch {
            fleetResponse = null;
          }
          if (!active || seqRef.current !== seq) return;
          setUnitView(unitResponse);
          setView(null);
          setUnitFleetReport(fleetResponse);
        } else {
          const response = await api.getMonthlyReport(
            { month: mesParam || undefined },
            { signal: controller.signal },
          );
          if (!active || seqRef.current !== seq) return;
          setView(response);
          setUnitView(null);
          setUnitFleetReport(null);
        }
      } catch (err) {
        if (!active || seqRef.current !== seq) return;
        if (err instanceof ApiError && err.status === 400 && err.fields?.month?.length) {
          setFilterError({ message: err.fields.month[0]!, field: 'month' });
          setError(null);
          return;
        }
        setError('No se pudo cargar el informe mensual.');
      } finally {
        if (active && seqRef.current === seq) {
          setLoading(false);
          setInitialized(true);
        }
      }
    };
    void load();
    return () => {
      active = false;
      controller.abort();
    };
  }, [mesParam, unidadParam, reloadToken, currentMonth, fallbackRetentionStart]);

  const meta = unidadParam ? unitView?.period ?? null : view?.period ?? null;
  const effectiveMonth =
    (unidadParam ? unitView?.filters.month : view?.filters.month) ?? mesParam;
  const fleetReport = unidadParam
    ? null
    : view?.report ?? null;
  const unitReport = unidadParam ? unitView?.unitReport ?? null : null;
  const unitFleetContext = unidadParam ? unitFleetReport?.report ?? null : null;

  useEffect(() => {
    if (meta && !mesParam) setDraftMes(meta.month);
    if (!unidadParam) setDraftUnidad('');
  }, [meta, mesParam, unidadParam]);

  const retentionStartMonth = meta?.retentionStartMonth ?? fallbackRetentionStart;

  const applyFilters = (event?: FormEvent) => {
    event?.preventDefault();
    const monthValue = draftMes.trim();
    const fields: { message: string; field: 'month' | null } | null = (() => {
      if (!monthValue) {
        return { message: 'Indica el mes a consultar.', field: 'month' };
      }
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(monthValue)) {
        return { message: 'El mes no es válido.', field: 'month' };
      }
      if (monthValue > currentMonth) {
        return { message: 'El mes no puede ser futuro.', field: 'month' };
      }
      if (monthValue < retentionStartMonth) {
        return {
          message: `El mes está fuera de la retención de 3 años. Puedes consultar desde ${monthLabel(retentionStartMonth)}.`,
          field: 'month',
        };
      }
      return null;
    })();
    if (fields) {
      setFilterError(fields);
      return;
    }
    setFilterError(null);
    const next = new URLSearchParams();
    next.set('mes', monthValue);
    if (draftUnidad) next.set('unidad', draftUnidad);
    setSearchParams(next);
    setReloadToken((value) => value + 1);
  };

  const clearFilters = () => {
    setFilterError(null);
    setDraftMes('');
    setDraftUnidad('');
    setSearchParams(new URLSearchParams());
    setReloadToken((value) => value + 1);
  };

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  const handleExport = useCallback(async () => {
    if (!effectiveMonth || (unidadParam ? !unitReport : !fleetReport)) return;
    setExporting(true);
    setExportError(null);
    setExportAudit(null);
    try {
      const result = await api.exportMonthlyReport({
        month: effectiveMonth,
        unitId: unidadParam || undefined,
      });
      setExportAudit({
        actorName: user?.fullName ?? user?.username ?? 'usuario',
        at: result.auditAt,
        scope: unidadParam
          ? `${unitReport?.code ?? 'unidad'}`
          : 'Flota completa',
      });
      try {
        if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
          const blob = new Blob([result.content], { type: 'text/csv;charset=utf-8' });
          const url = URL.createObjectURL(blob);
          const anchor = document.createElement('a');
          anchor.href = url;
          anchor.download = result.filename;
          document.body.appendChild(anchor);
          anchor.click();
          anchor.remove();
          URL.revokeObjectURL(url);
        }
      } catch {
        // La descarga local es una comodidad; la exportación y su auditoría ya quedaron registradas.
      }
    } catch {
      setExportError('No se pudo exportar el informe. No se registró exportación; reintenta.');
    } finally {
      setExporting(false);
    }
  }, [effectiveMonth, unidadParam, unitReport, fleetReport, user]);

  const printLink = `/analisis/comparacion-historica/imprimir?mes=${encodeURIComponent(
    effectiveMonth || '',
  )}${unidadParam ? `&unidad=${encodeURIComponent(unidadParam)}` : ''}`;

  const periodOpen = meta?.status === 'en_conciliacion';
  const isEmpty = !periodOpen && (unidadParam ? false : fleetReport?.empty === true);
  const canExportOrPrint = Boolean(
    meta &&
      meta.status === 'cerrado' &&
      !isEmpty &&
      (unidadParam ? unitReport !== null : fleetReport !== null),
  );

  return (
    <div className="flex min-h-screen flex-col bg-[var(--surface)] text-[var(--ink)]">
      <header className="flex h-[52px] shrink-0 items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--card)] px-4">
        <div className="flex items-center gap-2.5">
          <div className="grid h-[26px] w-[26px] place-items-center rounded-[8px] bg-[var(--primary)] text-[13px] font-extrabold text-[var(--primary-fg)]">
            G
          </div>
          <span className="text-[15px] font-bold tracking-[-0.01em]">Geokontrol</span>
          <span className="rounded-full bg-[var(--muted)] px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-[0.04em] text-[var(--ink)]">
            {user ? `${ROLE_LABELS[user.role]} · Análisis` : 'Análisis'}
          </span>
        </div>
        <div className="flex items-center gap-3 text-[12.5px] text-[var(--ink-muted)]">
          <Link
            to="/despacho"
            className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 font-semibold text-[var(--ink)]"
          >
            Despacho
          </Link>
          <Link
            to="/monitoreo"
            className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 font-semibold text-[var(--ink)]"
          >
            Mapa en vivo
          </Link>
          <Link
            to="/combustible"
            className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 font-semibold text-[var(--ink)]"
          >
            Combustible
          </Link>
          <ThemeToggle />
          <span>
            usuario:{' '}
            <strong className="font-mono text-[var(--ink)]">{user?.username}</strong>
          </span>
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="gk-focus h-8 cursor-pointer rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 text-[12.5px] font-semibold text-[var(--ink)]"
          >
            Cerrar sesión
          </button>
        </div>
      </header>

      <div className="flex flex-1">
        <aside
          aria-label="Navegación de Análisis"
          style={{ width: sidebarCollapsed ? '0px' : '205px' }}
          className={`shrink-0 overflow-hidden border-r border-[var(--border)] bg-[var(--card)] transition-[width] ${
            sidebarCollapsed ? 'border-r-0 p-0' : 'p-2.5'
          }`}
        >
          <button
            type="button"
            onClick={() => setSidebarCollapsed((value) => !value)}
            className="gk-focus mb-2 w-full rounded-[8px] border border-[var(--border)] px-2 py-1 text-left text-[12px] font-semibold"
          >
            {sidebarCollapsed ? 'Mostrar menú' : 'Ocultar menú'}
          </button>
          <h2 className="mt-2 mb-1.5 ml-2.5 text-[11px] font-bold uppercase tracking-[0.04em] text-[var(--ink-muted)]">
            Análisis
          </h2>
          <Link
            to="/analisis/planeado-contra-real"
            className="gk-focus mb-1 block rounded-[8px] px-2.5 py-2 text-[13.5px] font-semibold text-[var(--ink)]"
          >
            Planeado contra real
          </Link>
          <div className="rounded-[8px] bg-[var(--muted)] px-2.5 py-2 text-[13.5px] font-semibold text-[var(--primary)] shadow-[inset_3px_0_0_var(--primary)]">
            Comparación histórica
          </div>
        </aside>

        <main className="min-w-0 flex-1 px-5 py-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="m-0 mb-0.5 text-[11px] font-bold uppercase tracking-[0.05em] text-[var(--ink-muted)]">
                Análisis / Comparación histórica
              </p>
              <h1 className="m-0 text-[22px] font-bold tracking-[-0.02em]">Informe mensual</h1>
              <p className="mt-1 mb-0 max-w-[90ch] text-[13px] text-[var(--ink-muted)]">
                Compara el consumo, el desvío sostenido y los tiempos de cada unidad contra su
                referencia conservada y su historial. El informe se genera solo al cerrar el
                mes; esta vista lee el informe cerrado sin recalcular (AD-6).
              </p>
            </div>
            <div className="flex items-center gap-2">
              {user?.role === 'supervisor' ? (
                <Pill variant="neutral">solo lectura</Pill>
              ) : null}
              <button
                type="button"
                onClick={() => setSidebarCollapsed((value) => !value)}
                className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2 py-1 text-[12px] font-semibold"
                aria-label="Alternar barra lateral"
              >
                ☰
              </button>
            </div>
          </div>

          <div
            role="tablist"
            aria-label="Comparación histórica"
            className="mt-3.5 flex flex-wrap gap-0.5 border-b border-[var(--border)] px-1 pt-2"
          >
            <button
              type="button"
              role="tab"
              aria-selected="true"
              className="-mb-px cursor-pointer rounded-t-[8px] border border-[var(--border)] border-b-[var(--card)] bg-[var(--card)] px-3 py-2 text-[13px] font-bold text-[var(--ink)]"
            >
              Informe mensual
            </button>
            <Link
              role="tab"
              aria-selected="false"
              to="/analisis/comparacion-historica/decisiones"
              className="gk-focus -mb-px px-3 py-2 text-[13px] font-semibold text-[var(--ink-muted)]"
            >
              Decisiones de gerencia
            </Link>
            <Link
              role="tab"
              aria-selected="false"
              to="/analisis/comparacion-historica/trimestral"
              className="gk-focus -mb-px px-3 py-2 text-[13px] font-semibold text-[var(--ink-muted)]"
            >
              Vista trimestral
            </Link>
          </div>

          <form
            onSubmit={applyFilters}
            className="mt-3 flex flex-wrap items-end gap-2.5 rounded-[12px] border border-[var(--border)] bg-[var(--card)] px-3 py-2.5"
          >
            <div className="flex min-w-[128px] flex-col gap-1">
              <label htmlFor="monthly-month" className="text-[11px] font-bold uppercase text-[var(--ink-muted)]">
                Mes *
              </label>
              <input
                ref={mesInputRef}
                id="monthly-month"
                type="month"
                value={draftMes}
                aria-invalid={filterError?.field === 'month' ? 'true' : undefined}
                onChange={(event) => setDraftMes(event.target.value)}
                className="min-h-[36px] rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 text-[13px]"
              />
            </div>
            <div className="flex min-w-[190px] flex-col gap-1">
              <label htmlFor="monthly-unit" className="text-[11px] font-bold uppercase text-[var(--ink-muted)]">
                Unidad{unidadParam ? ' *' : ''}
              </label>
              <select
                id="monthly-unit"
                value={draftUnidad}
                onChange={(event) => setDraftUnidad(event.target.value)}
                className="min-h-[36px] rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 text-[13px]"
              >
                <option value="">{unidadParam ? 'Selecciona una unidad' : 'Todas'}</option>
                {units.map((unit) => (
                  <option key={unit.id} value={unit.id}>
                    {unitLabel(unit)}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="submit"
                className="gk-focus min-h-[36px] rounded-[8px] border border-[var(--primary)] bg-[var(--primary)] px-2.5 text-[12.5px] font-semibold text-[var(--primary-fg)]"
              >
                Consultar mes
              </button>
              <button
                type="button"
                onClick={clearFilters}
                className="gk-focus min-h-[36px] rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2.5 text-[12.5px] font-semibold"
              >
                Limpiar filtros
              </button>
            </div>
            <p className="m-0 w-full text-[11.5px] text-[var(--ink-muted)]">
              Mes calendario en America/Mexico_City; cada viaje pertenece por su fecha operativa
              (operational_date). Retención mínima: 3 años.
            </p>
          </form>

          {filterError ? (
            <div
              role="alert"
              className="mt-3 rounded-[8px] border border-[var(--danger-fg)] bg-[var(--danger-bg)] px-3 py-2 text-[12.5px] font-semibold text-[var(--danger-fg)]"
            >
              {filterError.message}
            </div>
          ) : null}

          {avisoParam === 'conciliacion' ? (
            <div
              role="status"
              className="mt-3 rounded-[8px] border border-[var(--warn-fg)] bg-[var(--warn-bg)] px-3 py-2 text-[12.5px] text-[var(--warn-fg)]"
            >
              El periodo está en conciliación; la vista imprimible no está disponible.
            </div>
          ) : null}
          {avisoParam === 'vacio' ? (
            <div
              role="status"
              className="mt-3 rounded-[8px] border border-[var(--warn-fg)] bg-[var(--warn-bg)] px-3 py-2 text-[12.5px] text-[var(--warn-fg)]"
            >
              El mes no tiene viajes; no hay informe imprimible.
            </div>
          ) : null}

          {exportAudit ? (
            <div
              role="status"
              className="mt-3 rounded-[8px] border border-[var(--ok-fg)] bg-[var(--ok-bg)] px-3 py-2 text-[12.5px] text-[var(--ok-fg)]"
            >
              <strong>Exportación registrada:</strong> Informe mensual{' '}
              {monthLabel(effectiveMonth)} · {exportAudit.scope} · CSV ·{' '}
              {exportAudit.actorName} · {formatDateTime(exportAudit.at)}. Se registraron autor,
              hora y filtros efectivos.
            </div>
          ) : null}
          {exportError ? (
            <div
              role="alert"
              className="mt-3 rounded-[8px] border border-[var(--danger-fg)] bg-[var(--danger-bg)] px-3 py-2 text-[12.5px] text-[var(--danger-fg)]"
            >
              {exportError}
            </div>
          ) : null}

          {loading && !initialized ? (
            <div className="mt-4 rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-4 text-[13px] text-[var(--ink-muted)]">
              Cargando informe mensual…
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

          {meta && periodOpen ? (
            <section className="mt-4 rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <h2 className="m-0 text-[18px] font-bold">{monthLabel(meta.month)}</h2>
                  <Pill variant="warn">en conciliación</Pill>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setReloadToken((value) => value + 1)}
                    className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-[12px] font-semibold"
                  >
                    Actualizar
                  </button>
                  {canExportOrPrint ? (
                    <>
                      <button
                        type="button"
                        disabled={exporting}
                        onClick={() => void handleExport()}
                        className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[12px] font-semibold disabled:opacity-55"
                      >
                        Exportar CSV
                      </button>
                      <Link
                        to={printLink}
                        className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[12px] font-semibold"
                      >
                        Imprimir
                      </Link>
                    </>
                  ) : null}
                </div>
              </div>
              <div
                role="status"
                className="mt-3 rounded-[8px] border border-[var(--warn-fg)] bg-[var(--warn-bg)] p-3 text-[12.5px] text-[var(--warn-fg)]"
              >
                <div className="text-[15px] font-bold">Periodo en conciliación</div>
                <p className="mt-1 mb-0">
                  {monthLabel(meta.month)} aún no cierra o sus viajes no están listos y
                  congelados. El informe definitivo se emite automáticamente al terminar el mes
                  cuando los viajes queden congelados o venza la ventana de reconciliación (
                  {meta.reconciliationHours} h por defecto).
                </p>
              </div>
            </section>
          ) : null}

          {meta && !periodOpen && isEmpty && fleetReport ? (
            <section
              data-testid="monthly-empty"
              className="mt-4 rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-5"
            >
              <div className="flex items-center gap-2">
                <h2 className="m-0 text-[18px] font-bold">{monthLabel(meta.month)}</h2>
                <Pill variant="neutral">cerrado</Pill>
              </div>
              <p className="mt-2 text-[15px] font-bold">
                Sin viajes en {monthLabel(meta.month)}.
              </p>
              <p className="mt-1 text-[12.5px] text-[var(--ink-muted)]">
                Ningún viaje tiene fecha operativa en ese mes (America/Mexico_City). Elige otro
                mes.
              </p>
              {fleetReport.outOfPeriod.count > 0 ? (
                <p className="mt-1 text-[12.5px]">
                  {fleetReport.outOfPeriod.count} viajes fuera de periodo se cuentan aparte.{' '}
                  <Link
                    to={`/analisis/comparacion-historica/no-comparables?mes=${encodeURIComponent(
                      fleetReport.month,
                    )}&motivo=fuera_de_periodo`}
                    className="gk-focus font-semibold text-[var(--primary)]"
                  >
                    Ver viajes fuera de periodo
                  </Link>
                </p>
              ) : null}
              <button
                type="button"
                onClick={() => mesInputRef.current?.focus()}
                className="gk-focus mt-2 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-[12px] font-semibold"
              >
                Elegir otro mes
              </button>
            </section>
          ) : null}

          {meta &&
          !periodOpen &&
          !isEmpty &&
          ((unidadParam === '' && fleetReport !== null) ||
            (unidadParam !== '' && unitView !== null)) ? (
            <>
              <section className="mt-4 rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-3.5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="m-0 text-[18px] font-bold">
                        {unidadParam && unitView
                          ? `${unitView.unit.code}${unitView.unit.plate ? ` · ${unitView.unit.plate}` : ''}`
                          : monthLabel(meta.month)}
                      </h2>
                      <Pill variant="ok">cerrado</Pill>
                      {unidadParam && unitView?.unitReport ? (
                        <>
                          <UnitStatePills state={unitView.unitReport.comparabilityState} />
                          {!unitView.unit.isActive ? <Pill variant="neutral">inactiva</Pill> : null}
                        </>
                      ) : null}
                    </div>
                    <div className="mt-1 text-[12.5px] font-semibold">
                      Generado automáticamente el {formatDateTime(meta.generatedAt)}
                    </div>
                    <div className="text-[11.5px] text-[var(--ink-muted)]">
                      Mes calendario en {meta.timezone} · pertenencia por operational_date
                    </div>
                    <div className="text-[11.5px] text-[var(--ink-muted)]">
                      Informe firme: sus cifras y referencias usadas se conservan y no se
                      recalculan.
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {unidadParam ? (
                      <Link
                        to={`/analisis/comparacion-historica/informe?mes=${encodeURIComponent(effectiveMonth)}`}
                        className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-[12px] font-semibold"
                      >
                        ← Volver a flota
                      </Link>
                    ) : null}
                    {canExportOrPrint ? (
                      <>
                        <button
                          type="button"
                          disabled={exporting}
                          onClick={() => void handleExport()}
                          className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[12px] font-semibold disabled:opacity-55"
                        >
                          {exporting ? 'Exportando…' : 'Exportar CSV'}
                        </button>
                        <Link
                          to={printLink}
                          className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[12px] font-semibold"
                        >
                          Imprimir
                        </Link>
                      </>
                    ) : null}
                  </div>
                </div>
              </section>

              {unidadParam && unitView && !unitReport ? (
                <div className="mt-3 rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-4 text-[13px]">
                  Sin datos suficientes: la unidad no está incluida con datos en este informe.
                </div>
              ) : null}

              {unidadParam && unitReport ? (
                <>
                  <div className="mt-3">
                    <UnitDetailBlocks unitReport={unitReport} month={meta.month} />
                  </div>
                  {unitFleetContext ? (
                    <div className="mt-3">
                      <FleetContextCard context={unitFleetContext.fleetContext} />
                    </div>
                  ) : null}
                  <div className="mt-3 flex flex-col gap-3">
                    <CoverageCard
                      coverage={unitReport.coverage}
                      incompleteCount={unitReport.incompleteSegments.length}
                      month={effectiveMonth}
                      unitId={unitReport.unitId}
                    />
                    <TripsAttributionTable
                      trips={unitReport.trips}
                      unitId={unitReport.unitId}
                      comparableCount={unitReport.sample.comparableTrips}
                      nonComparableCount={unitReport.nonComparableTrips.length}
                    />
                    <div className="flex justify-end">
                      <Link
                        to={`/analisis/comparacion-historica/no-comparables?mes=${encodeURIComponent(
                          effectiveMonth,
                        )}&unidad=${encodeURIComponent(unitReport.unitId)}`}
                        className="gk-focus text-[12.5px] font-semibold text-[var(--primary)]"
                      >
                        Ver {unitReport.nonComparableTrips.length} viajes no comparables de{' '}
                        {unitReport.code}
                      </Link>
                    </div>
                    <IncompleteSegmentsList segments={unitReport.incompleteSegments} />
                  </div>
                </>
              ) : null}

              {!unidadParam && fleetReport ? (
                <div className="mt-3 flex flex-col gap-3">
                  <CoverageCard
                    coverage={fleetReport.coverage}
                    incompleteCount={fleetReport.incompleteSegments.length}
                    month={fleetReport.month}
                  />
                  <UnitCoverageCard
                    unitCoverage={fleetReport.unitCoverage}
                    meta={meta}
                  />
                  <FleetContextCard context={fleetReport.fleetContext} />
                  <MethodNote note={fleetReport.methodNote} />
                  <FleetTable units={fleetReport.units} month={fleetReport.month} />
                  <IncompleteSegmentsList segments={fleetReport.incompleteSegments} />
                </div>
              ) : null}
            </>
          ) : null}

          {unidadParam && unitView && unitView.history.length > 0 ? (
            <section className="mt-4 rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-3.5">
              <h2 className="m-0 text-[14px] font-bold">Historial de la unidad</h2>
              <p className="mt-1 text-[11.5px] text-[var(--ink-muted)]">
                Meses cerrados dentro de la retención de al menos tres años.
              </p>
              <div className="mt-2 overflow-x-auto">
                <table className="w-full border-collapse text-[12px]">
                  <thead>
                    <tr className="bg-[var(--surface)] text-left text-[11px] uppercase text-[var(--ink-muted)]">
                      <th scope="col" className="px-2 py-1.5">Mes</th>
                      <th scope="col" className="px-2 py-1.5">Estado</th>
                      <th scope="col" className="px-2 py-1.5">Consumo (km/L)</th>
                      <th scope="col" className="px-2 py-1.5">Referencia usada</th>
                      <th scope="col" className="px-2 py-1.5">Desviación</th>
                    </tr>
                  </thead>
                  <tbody>
                    {unitView.history.map((item) => (
                      <tr key={item.month} className="border-t border-[var(--border)]">
                        <td className="px-2 py-1.5">
                          <Link
                            to={`/analisis/comparacion-historica/informe?mes=${encodeURIComponent(
                              item.month,
                            )}&unidad=${encodeURIComponent(unidadParam)}`}
                            className="gk-focus font-semibold text-[var(--primary)]"
                          >
                            {monthLabel(item.month)}
                          </Link>
                        </td>
                        <td className="px-2 py-1.5">
                          {item.comparabilityState ? (
                            stateLabel(item.comparabilityState)
                          ) : (
                            item.status
                          )}
                        </td>
                        <td className="px-2 py-1.5 tnum">{formatKmPerL(item.consumptionKmPerL)}</td>
                        <td className="px-2 py-1.5 tnum">{formatKmPerL(item.referenceKmPerL)}</td>
                        <td className="px-2 py-1.5 tnum">
                          {item.deviationPct ? formatSignedPct(item.deviationPct) : 'No comparable'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ) : null}
        </main>
      </div>
    </div>
  );
}
