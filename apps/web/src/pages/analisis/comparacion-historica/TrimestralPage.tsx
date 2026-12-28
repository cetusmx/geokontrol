import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { getTodayInTimezone, type QuarterlyDecisionsResponse } from '@geokontrol/core';
import { useAuth } from '../../../auth/AuthContext.js';
import { api } from '../../../lib/api.js';
import { APP_TIMEZONE, formatDateTime } from '../format.js';
import { Pill } from './components.js';
import { E06DecisionShell } from './decision-components.js';
import {
  currentQuarterLocal,
  decisionStateLabel,
  decisionStateVariant,
  formatDecisionPeriod,
  formatEffectSummary,
  formatMeasurementValue,
  formatNextSummary,
  nextResultLabel,
} from './decision-helpers.js';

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
        setError('No se pudo cargar el registro trimestral.');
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
          <section className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-3.5">
            <div className="mb-1 flex items-center justify-between gap-2">
              <h2 className="m-0 text-[15px] font-bold">
                Resumen del trimestre · {response.period}
              </h2>
              <span className="text-[11.5px] text-[var(--ink-muted)]">KR-2.2</span>
            </div>
            <div className="grid gap-2 sm:grid-cols-2 md:grid-cols-4">
              <div className="rounded-[10px] border border-[var(--border)] bg-[var(--surface)] p-2.5">
                <div className="text-[10.5px] font-bold uppercase text-[var(--ink-muted)]">
                  Decisiones publicadas
                </div>
                <div className="tnum text-[18px] font-bold">{summary.publishedCount}</div>
              </div>
              <div className="rounded-[10px] border border-[var(--border)] bg-[var(--surface)] p-2.5">
                <div className="text-[10.5px] font-bold uppercase text-[var(--ink-muted)]">
                  Con efecto medido
                </div>
                <div className="tnum text-[18px] font-bold">{summary.measuredCount}</div>
              </div>
              <div className="rounded-[10px] border border-[var(--border)] bg-[var(--surface)] p-2.5">
                <div className="text-[10.5px] font-bold uppercase text-[var(--ink-muted)]">
                  Efecto sostenido dos periodos
                </div>
                <div className="tnum text-[18px] font-bold">{summary.sustainedCount}</div>
              </div>
              <div className="rounded-[10px] border border-[var(--border)] bg-[var(--surface)] p-2.5">
                <div className="text-[10.5px] font-bold uppercase text-[var(--ink-muted)]">
                  En seguimiento
                </div>
                <div className="tnum text-[18px] font-bold">{summary.inFollowUpCount}</div>
              </div>
            </div>
            <div className="mt-2 text-[12px] text-[var(--ink-muted)]">
              Decisiones publicadas: {summary.publishedCount} · Con efecto medido:{' '}
              {summary.measuredCount} · Efecto sostenido dos periodos: {summary.sustainedCount} ·
              En seguimiento: {summary.inFollowUpCount} · No medibles:{' '}
              {summary.notMeasurableCount}
            </div>
            <div className="mt-1 text-[12px] text-[var(--ink-muted)]">
              <strong>Bandas KR-2.2:</strong> Passable: al menos 1 decisión documentada · Good:
              al menos 3 con efecto medido · Excellent: el efecto se sostiene dos periodos. El
              registro muestra los conteos; la calificación la registra el dueño o el evaluador.
            </div>
          </section>

          {decisions.length === 0 ? (
            <section className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-6 text-center">
              <div className="text-[14px] font-bold">
                Sin decisiones publicadas en Q{response.quarter} {response.year}.
              </div>
              <div className="mt-1 text-[12.5px] text-[var(--ink-muted)]">
                Solo se listan decisiones publicadas; los borradores no forman parte del registro
                trimestral.
              </div>
              <div className="mt-3 flex flex-wrap justify-center gap-2">
                <Link
                  to="/analisis/comparacion-historica/decisiones"
                  className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-[12px] font-semibold"
                >
                  Ir a Decisiones de gerencia
                </Link>
                {user?.role === 'dueno' ? (
                  <Link
                    to="/analisis/comparacion-historica/decisiones?accion=nueva"
                    className="gk-focus rounded-[8px] border border-[var(--primary)] bg-[var(--primary)] px-2.5 py-1 text-[12px] font-semibold text-[var(--primary-fg)]"
                  >
                    ＋ Nueva decisión
                  </Link>
                ) : null}
              </div>
            </section>
          ) : (
            grouped.map(([period, groupDecisions]) => (
              <section
                key={period}
                data-testid={`quarterly-group-${period}`}
                className="rounded-[12px] border border-[var(--border)] bg-[var(--card)]"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-3.5 py-2.5">
                  <h2 className="m-0 text-[14px] font-bold">
                    Decisiones publicadas · {formatDecisionPeriod(period)}
                  </h2>
                  <span className="text-[12px] text-[var(--ink-muted)]">
                    {groupDecisions.length}{' '}
                    {groupDecisions.length === 1 ? 'decisión publicada' : 'decisiones publicadas'}
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-[12px]">
                    <thead>
                      <tr className="bg-[var(--surface)] text-left text-[11px] uppercase text-[var(--ink-muted)]">
                        <th scope="col" className="px-2 py-2">Decisión</th>
                        <th scope="col" className="px-2 py-2">Métrica nombrada</th>
                        <th scope="col" className="px-2 py-2">Alcance</th>
                        <th scope="col" className="px-2 py-2">Periodo de efecto</th>
                        <th scope="col" className="px-2 py-2">Antes</th>
                        <th scope="col" className="px-2 py-2">Después</th>
                        <th scope="col" className="px-2 py-2">Efecto medido</th>
                        <th scope="col" className="px-2 py-2">Periodo siguiente</th>
                        <th scope="col" className="px-2 py-2">Estado del efecto</th>
                        <th scope="col" className="px-2 py-2">Auditoría</th>
                      </tr>
                    </thead>
                    <tbody>
                      {groupDecisions.map((item) => (
                        <tr key={item.id} className="border-t border-[var(--border)] align-top">
                          <td className="px-2 py-2">
                            <span className="font-bold">{item.title}</span>
                            {item.citesDecisionId ? (
                              <span className="mt-0.5 block text-[11px] text-[var(--ink-muted)]">
                                Cita una decisión anterior
                              </span>
                            ) : null}
                            <Link
                              to={`/analisis/comparacion-historica/decisiones?decision=${encodeURIComponent(item.id)}`}
                              className="gk-focus mt-0.5 block text-[11.5px] font-semibold text-[var(--primary)]"
                            >
                              Ver decisión →
                            </Link>
                          </td>
                          <td className="px-2 py-2">{item.metric.label}</td>
                          <td className="px-2 py-2">
                            {item.unit
                              ? `${item.unit.code}${item.unit.plate ? ` · ${item.unit.plate}` : ''}${item.unit.isActive ? '' : ' · inactiva'}`
                              : 'Flota'}
                          </td>
                          <td className="px-2 py-2 tnum">
                            {formatDecisionPeriod(item.effectPeriod)}
                          </td>
                          <td className="px-2 py-2 tnum">
                            {formatMeasurementValue(item.before, item.metric.key)}
                          </td>
                          <td className="px-2 py-2 tnum">
                            {item.after.status === 'pendiente_cierre'
                              ? `Pendiente (cierra ${formatDecisionPeriod(item.effectPeriod)})`
                              : formatMeasurementValue(item.after, item.metric.key)}
                          </td>
                          <td className="px-2 py-2 tnum">
                            {item.effect.state === 'pendiente'
                              ? 'Pendiente'
                              : item.effect.state === 'no_medible'
                                ? `No medible${
                                    item.effect.reasonDetail
                                      ? ` · ${item.effect.reasonDetail}`
                                      : ''
                                  }`
                                : formatEffectSummary(item.effect, item.metric.key)}
                          </td>
                          <td className="px-2 py-2 tnum">
                            {item.state === 'borrador'
                              ? '—'
                              : `${nextResultLabel(item.nextPeriod.result)}${
                                  item.nextPeriod.result === 'sostiene' ||
                                  item.nextPeriod.result === 'no_sostiene'
                                    ? ` (${formatDecisionPeriod(item.nextPeriod.period)})`
                                    : ''
                                }`}
                          </td>
                          <td className="px-2 py-2">
                            <Pill variant={decisionStateVariant(item.state)}>
                              {decisionStateLabel(item.state)}
                            </Pill>
                            {item.nextPeriod.result !== 'pendiente' ? (
                              <span className="mt-0.5 block text-[11px] text-[var(--ink-muted)]">
                                {formatNextSummary(item.nextPeriod, item.metric.key)}
                              </span>
                            ) : null}
                          </td>
                          <td className="px-2 py-2">
                            {item.publishedBy && item.publishedAt ? (
                              <>
                                Publicada por {item.publishedBy.name} ·{' '}
                                {formatDateTime(item.publishedAt)}
                              </>
                            ) : (
                              '—'
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            ))
          )}
        </>
      ) : null}
    </E06DecisionShell>
  );
}
