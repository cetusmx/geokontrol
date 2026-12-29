import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { getTodayInTimezone, type QuarterlyDecisionsResponse } from '@geokontrol/core';
import { useAuth } from '../../../auth/AuthContext.js';
import { api } from '../../../lib/api.js';
import { APP_TIMEZONE } from '../format.js';
import { E06DecisionShell } from './decision-components.js';
import { currentQuarterLocal } from './decision-helpers.js';
import { QuarterlyEmpty, QuarterlyGroups, QuarterlySummary } from './decisiones/trimestral.js';

function parseYear(raw: string | null, fallback: number): number {
  const value = Number(raw);
  return Number.isInteger(value) && value >= 2000 && value <= 2100 ? value : fallback;
}

function parseQuarter(raw: string | null, fallback: number): number {
  const value = Number(raw);
  return Number.isInteger(value) && value >= 1 && value <= 4 ? value : fallback;
}

export function ComparacionHistoricaTrimestralPage() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const today = useMemo(() => getTodayInTimezone(APP_TIMEZONE), []);
  const defaultQuarter = useMemo(() => currentQuarterLocal(today), [today]);

  const year = parseYear(searchParams.get('anio'), defaultQuarter.year);
  const quarter = parseQuarter(searchParams.get('trimestre'), defaultQuarter.quarter);
  const [draftYear, setDraftYear] = useState(String(year));
  const [draftQuarter, setDraftQuarter] = useState(String(quarter));
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [response, setResponse] = useState<QuarterlyDecisionsResponse | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const seqRef = useRef(0);

  useEffect(() => {
    setDraftYear(String(year));
    setDraftQuarter(String(quarter));
  }, [year, quarter]);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const seq = seqRef.current + 1;
    seqRef.current = seq;
    setLoading(true);
    setError(null);
    void api
      .getQuarterlyDecisions({ year, quarter }, { signal: controller.signal })
      .then((res) => {
        if (!active || seqRef.current !== seq) return;
        setResponse(res);
      })
      .catch(() => {
        if (!active || seqRef.current !== seq) return;
        setError('No se pudo cargar la vista trimestral.');
      })
      .finally(() => {
        if (active && seqRef.current === seq) setLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [year, quarter, reloadToken]);

  const applyFilters = (event?: FormEvent) => {
    event?.preventDefault();
    const parsedYear = parseYear(draftYear, defaultQuarter.year);
    const parsedQuarter = parseQuarter(draftQuarter, defaultQuarter.quarter);
    const params = new URLSearchParams();
    params.set('anio', String(parsedYear));
    params.set('trimestre', String(parsedQuarter));
    setSearchParams(params);
    setReloadToken((v) => v + 1);
  };

  const clearFilters = () => {
    setSearchParams(new URLSearchParams());
    setReloadToken((v) => v + 1);
  };

  const decisions = response?.decisions ?? [];
  const grouped = useMemo(() => {
    const map = new Map<string, typeof decisions>();
    for (const decision of decisions) {
      const list = map.get(decision.effectPeriod) ?? [];
      list.push(decision);
      map.set(decision.effectPeriod, list);
    }
    return [...map.entries()].sort(([a], [b]) => b.localeCompare(a));
  }, [decisions]);

  const summary = response?.summary;

  return (
    <E06DecisionShell
      activeTab="trimestral"
      title="Vista trimestral"
      subtitle="Registro trimestral de decisiones publicadas con su métrica nombrada, valores antes/después y estado del efecto. Permite calificar KR-2.2."
    >
      <form
        onSubmit={applyFilters}
        className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-3"
        aria-label="Filtros del registro trimestral"
      >
        <div className="flex flex-wrap items-end gap-2.5">
          <div className="flex min-w-[120px] flex-col gap-1">
            <label
              htmlFor="quarterly-year"
              className="text-[11px] font-bold uppercase text-[var(--ink-muted)]"
            >
              Año
            </label>
            <input
              id="quarterly-year"
              type="number"
              min={2000}
              max={2100}
              value={draftYear}
              onChange={(event) => setDraftYear(event.target.value)}
              className="tnum min-h-[36px] w-[110px] rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 text-[13px]"
            />
          </div>
          <div className="flex min-w-[210px] flex-col gap-1">
            <label
              htmlFor="quarterly-quarter"
              className="text-[11px] font-bold uppercase text-[var(--ink-muted)]"
            >
              Trimestre
            </label>
            <select
              id="quarterly-quarter"
              value={draftQuarter}
              onChange={(event) => setDraftQuarter(event.target.value)}
              className="min-h-[36px] rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 text-[13px]"
            >
              <option value="1">Q1 ene–mar</option>
              <option value="2">Q2 abr–jun</option>
              <option value="3">Q3 jul–sep</option>
              <option value="4">Q4 oct–dic</option>
            </select>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="submit"
              className="gk-focus min-h-[36px] rounded-[8px] border border-[var(--primary)] bg-[var(--primary)] px-2.5 text-[12.5px] font-semibold text-[var(--primary-fg)]"
            >
              Consultar trimestre
            </button>
            <button
              type="button"
              onClick={clearFilters}
              className="gk-focus min-h-[36px] rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2.5 text-[12.5px] font-semibold"
            >
              Limpiar filtros
            </button>
          </div>
        </div>
        <p className="m-0 mt-2 text-[11.5px] text-[var(--ink-muted)]">
          Trimestre agrupado por periodo de efecto en America/Mexico_City. Solo decisiones
          publicadas; los borradores no entran al registro.
        </p>
      </form>

      {error ? (
        <div
          role="alert"
          className="rounded-[8px] border border-[var(--danger-fg)] bg-[var(--danger-bg)] px-3 py-2 text-[12.5px] text-[var(--danger-fg)]"
        >
          <div>{error}</div>
          <button
            type="button"
            onClick={() => setReloadToken((v) => v + 1)}
            className="gk-focus mt-1.5 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[12px] font-semibold text-[var(--ink)]"
          >
            Reintentar
          </button>
        </div>
      ) : null}

      {loading ? (
        <div
          role="status"
          className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-4 text-[13px] text-[var(--ink-muted)]"
        >
          Cargando registro trimestral…
        </div>
      ) : null}
      {!loading && response && summary ? (
        <>
          <QuarterlySummary response={response} summary={summary} />
          {decisions.length === 0 ? (
            <QuarterlyEmpty response={response} isOwner={user?.role === 'dueno'} />
          ) : (
            <QuarterlyGroups grouped={grouped} />
          )}
        </>
      ) : null}
    </E06DecisionShell>
  );
}
