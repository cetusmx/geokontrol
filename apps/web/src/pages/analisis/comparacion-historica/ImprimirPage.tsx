import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import type {
  ExportAuditEvent,
  MonthlyReportView,
  MonthlyUnitView,
  NonComparableListResponse,
  NonComparableTripRow,
} from '@geokontrol/core';
import { useAuth } from '../../../auth/AuthContext.js';
import { ApiError, api } from '../../../lib/api.js';
import { formatDateTime } from '../format.js';
import { PrintDocument } from './components.js';
import { monthLabel } from './helpers.js';

export function ComparacionHistoricaImprimirPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const mesParam = searchParams.get('mes') ?? '';
  const unidadParam = searchParams.get('unidad') ?? '';

  const [view, setView] = useState<MonthlyReportView | null>(null);
  const [unitView, setUnitView] = useState<MonthlyUnitView | null>(null);
  const [nonComparables, setNonComparables] = useState<NonComparableListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [listError, setListError] = useState(false);
  const [audit, setAudit] = useState<ExportAuditEvent | null>(null);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [printing, setPrinting] = useState(false);
  const seqRef = useRef(0);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const seq = seqRef.current + 1;
    seqRef.current = seq;
    setLoading(true);
    setError(null);
    setListError(false);
    setAudit(null);
    setAuditError(null);
    const load = async () => {
      try {
        let month = mesParam || undefined;
        let fleetResponse: MonthlyReportView;
        let unitResponse: MonthlyUnitView | null = null;
        if (unidadParam) {
          unitResponse = await api.getMonthlyUnitReport(
            unidadParam,
            { month },
            { signal: controller.signal },
          );
          month = unitResponse.filters.month;
          fleetResponse = await api.getMonthlyReport(
            { month, unitId: unidadParam },
            { signal: controller.signal },
          );
        } else {
          fleetResponse = await api.getMonthlyReport(
            { month },
            { signal: controller.signal },
          );
          month = fleetResponse.filters.month;
        }
        let listResponse: NonComparableListResponse | null = null;
        let listFailed = false;
        try {
          const allItems: NonComparableTripRow[] = [];
          let first: NonComparableListResponse | null = null;
          let cursor: string | undefined;
          const seenCursors = new Set<string>();
          let pages = 0;
          const maxPages = 5000;
          let complete = false;
          while (pages < maxPages) {
            const page: NonComparableListResponse = await api.listMonthlyNonComparables(
              {
                month,
                unitId: unidadParam || undefined,
                limit: 200,
                cursor,
              },
              { signal: controller.signal },
            );
            if (first === null) first = page;
            allItems.push(...page.items);
            pages += 1;
            if (page.nextCursor === null) {
              complete = true;
              break;
            }
            if (seenCursors.has(page.nextCursor)) {
              // Cursor repetido: no se encadenan peticiones infinitas ni se recorta en silencio.
              break;
            }
            seenCursors.add(page.nextCursor);
            cursor = page.nextCursor;
          }
          if (!complete) {
            // Nunca se muestra un anexo recortado en silencio: el aviso es explícito.
            listFailed = true;
          } else if (first !== null) {
            listResponse = { ...first, items: allItems, nextCursor: null };
          }
        } catch {
          listFailed = true;
        }
        if (!active || seqRef.current !== seq) return;
        setView(fleetResponse);
        setUnitView(unitResponse);
        setNonComparables(listResponse);
        setListError(listFailed);
        if (fleetResponse.period.status === 'en_conciliacion') {
          const params = new URLSearchParams();
          params.set('mes', month ?? '');
          if (unidadParam) params.set('unidad', unidadParam);
          params.set('aviso', 'conciliacion');
          navigate(`/analisis/comparacion-historica/informe?${params.toString()}`, {
            replace: true,
          });
          return;
        }
        if (
          !unidadParam &&
          fleetResponse.report !== null &&
          fleetResponse.report.empty
        ) {
          const params = new URLSearchParams();
          params.set('mes', month ?? '');
          params.set('aviso', 'vacio');
          navigate(`/analisis/comparacion-historica/informe?${params.toString()}`, {
            replace: true,
          });
        }
      } catch (err) {
        if (!active || seqRef.current !== seq) return;
        if (err instanceof ApiError && err.status === 409) {
          const params = new URLSearchParams();
          params.set('mes', mesParam);
          if (unidadParam) params.set('unidad', unidadParam);
          params.set('aviso', 'conciliacion');
          navigate(`/analisis/comparacion-historica/informe?${params.toString()}`, {
            replace: true,
          });
          return;
        }
        setError('No se pudo cargar la vista imprimible.');
      } finally {
        if (active && seqRef.current === seq) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
      controller.abort();
    };
  }, [mesParam, unidadParam, navigate]);

  const meta = view?.period ?? null;
  const fleetReport = view?.report ?? null;
  const unitReport = unidadParam ? unitView?.unitReport ?? null : null;
  const unitMissing = Boolean(unidadParam && meta && !loading && !error && unitReport === null);

  const handlePrint = async () => {
    if (!meta) return;
    setPrinting(true);
    setAuditError(null);
    try {
      const event = await api.printMonthlyAudit({
        month: meta.month,
        unitId: unidadParam || null,
      });
      try {
        flushSync(() => setAudit(event));
      } catch {
        setAudit(event);
      }
      try {
        if (typeof window !== 'undefined' && typeof window.print === 'function') {
          window.print();
        }
      } catch {
        // El navegador de pruebas no implementa la impresión nativa.
      }
    } catch {
      setAuditError('No se pudo registrar la impresión; reintenta.');
    } finally {
      setPrinting(false);
    }
  };

  const backParams = new URLSearchParams();
  if (meta?.month || mesParam) backParams.set('mes', meta?.month ?? mesParam);
  if (unidadParam) backParams.set('unidad', unidadParam);
  const backLink = `/analisis/comparacion-historica/informe?${backParams.toString()}`;

  const auditInfo = audit
    ? {
        actorName: audit.actorName,
        exportedAt: audit.exportedAt,
        scope: audit.scope,
        unitCode: audit.unitCode,
      }
    : null;

  return (
    <div className="min-h-screen bg-[var(--surface)] px-4 py-4 text-[var(--ink)]">
      <style>{`@media print { .print-toolbar { display: none !important; } body { background: white !important; } @page { margin: 12mm 14mm; } .gk-focus { box-shadow: none !important; } }`}</style>
      <div className="print-toolbar mx-auto mb-3 flex max-w-[1100px] flex-wrap items-center justify-between gap-2 rounded-[12px] border border-[var(--border)] bg-[var(--card)] px-3 py-2.5">
        <div>
          <div className="text-[11px] font-bold uppercase tracking-[0.05em] text-[var(--ink-muted)]">
            Vista imprimible
          </div>
          <div className="text-[14px] font-bold">
            Informe mensual · {monthLabel(meta?.month ?? mesParam)}
            {unidadParam
              ? unitReport
                ? ` · ${unitReport.code}${unitReport.plate ? ` · ${unitReport.plate}` : ''}`
                : ' · Unidad no incluida'
              : ' · Flota completa'}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to={backLink}
            className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-[12px] font-semibold"
          >
            Volver al informe
          </Link>
          <button
            type="button"
            disabled={printing || !meta || unitMissing}
            onClick={() => void handlePrint()}
            className="gk-focus rounded-[8px] border border-[var(--primary)] bg-[var(--primary)] px-2.5 py-1 text-[12px] font-semibold text-[var(--primary-fg)] disabled:opacity-55"
          >
            {printing ? 'Registrando…' : 'Imprimir'}
          </button>
        </div>
      </div>

      {audit ? (
        <div
          role="status"
          className="print-toolbar mx-auto mb-3 max-w-[1100px] rounded-[8px] border border-[var(--ok-fg)] bg-[var(--ok-bg)] px-3 py-2 text-[12.5px] text-[var(--ok-fg)]"
        >
          Impresión registrada: {monthLabel(audit.periodMonth)} ·{' '}
          {audit.scope === 'unidad'
            ? `${audit.unitCode ?? 'unidad'}`
            : 'Flota completa'}{' '}
          · {audit.actorName} · {formatDateTime(audit.exportedAt)} · format=impresion.
        </div>
      ) : null}
      {auditError ? (
        <div
          role="alert"
          className="print-toolbar mx-auto mb-3 max-w-[1100px] rounded-[8px] border border-[var(--danger-fg)] bg-[var(--danger-bg)] px-3 py-2 text-[12.5px] text-[var(--danger-fg)]"
        >
          {auditError}
        </div>
      ) : null}

      {loading ? (
        <div className="mx-auto max-w-[1100px] rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-4 text-[13px] text-[var(--ink-muted)]">
          Cargando vista imprimible…
        </div>
      ) : null}
      {error ? (
        <div
          role="alert"
          className="mx-auto max-w-[1100px] rounded-[8px] border border-[var(--danger-fg)] bg-[var(--danger-bg)] px-3 py-2 text-[12.5px] text-[var(--danger-fg)]"
        >
          {error}
        </div>
      ) : null}

      {meta && fleetReport && !loading && !error && !unitMissing ? (
        <PrintDocument
          meta={meta}
          fleetReport={fleetReport}
          unitReport={unitReport}
          nonComparables={nonComparables?.items ?? []}
          nonComparablesError={listError}
          audit={auditInfo}
        />
      ) : null}
      {unitMissing ? (
        <div
          role="alert"
          className="mx-auto max-w-[1100px] rounded-[8px] border border-[var(--danger-fg)] bg-[var(--danger-bg)] px-3 py-2 text-[12.5px] text-[var(--danger-fg)]"
        >
          La unidad no está incluida en este informe.
        </div>
      ) : null}
      {user?.role === 'supervisor' ? (
        <div className="print-toolbar mx-auto mt-2 max-w-[1100px] text-[11.5px] text-[var(--ink-muted)]">
          Vista de solo lectura para supervisor; la impresión registra auditoría.
        </div>
      ) : null}
    </div>
  );
}
