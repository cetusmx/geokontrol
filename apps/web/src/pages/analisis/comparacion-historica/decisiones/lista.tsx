import type { FormEvent } from 'react';
import type { DecisionListResponse, FuelUnitOption } from '@geokontrol/core';
import { formatDateTime } from '../../format.js';
import { Pill } from '../ui-primitives.js';
import {
  decisionStateLabel,
  decisionStateVariant,
  formatDecisionPeriod,
  formatEffectSummary,
  formatMeasurementValue,
  formatNextSummary,
} from '../decision-helpers.js';
import { unitLabel } from './modelo.js';

export function DecisionFilters({
  draftPeriodo,
  draftUnidad,
  draftMetrica,
  draftEstado,
  setDraftPeriodo,
  setDraftUnidad,
  setDraftMetrica,
  setDraftEstado,
  units,
  metricChoices,
  applyFilters,
  clearFilters,
}: {
  draftPeriodo: string;
  draftUnidad: string;
  draftMetrica: string;
  draftEstado: string;
  setDraftPeriodo: (value: string) => void;
  setDraftUnidad: (value: string) => void;
  setDraftMetrica: (value: string) => void;
  setDraftEstado: (value: string) => void;
  units: FuelUnitOption[];
  metricChoices: Array<{ value: string; label: string }>;
  applyFilters: (event?: FormEvent) => void;
  clearFilters: () => void;
}) {
  return (
      <form
        onSubmit={applyFilters}
        className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-3"
        aria-label="Filtros de decisiones de gerencia"
      >
        <div className="flex flex-wrap items-end gap-2.5">
          <div className="flex min-w-[140px] flex-col gap-1">
            <label
              htmlFor="decision-filter-period"
              className="text-[11px] font-bold uppercase text-[var(--ink-muted)]"
            >
              Periodo de efecto
            </label>
            <input
              id="decision-filter-period"
              type="month"
              value={draftPeriodo}
              onChange={(event) => setDraftPeriodo(event.target.value)}
              className="min-h-[36px] rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 text-[13px]"
            />
          </div>
          <div className="flex min-w-[190px] flex-col gap-1">
            <label
              htmlFor="decision-filter-unit"
              className="text-[11px] font-bold uppercase text-[var(--ink-muted)]"
            >
              Unidad
            </label>
            <select
              id="decision-filter-unit"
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
          <div className="flex min-w-[190px] flex-col gap-1">
            <label
              htmlFor="decision-filter-metric"
              className="text-[11px] font-bold uppercase text-[var(--ink-muted)]"
            >
              Métrica
            </label>
            <select
              id="decision-filter-metric"
              value={draftMetrica}
              onChange={(event) => setDraftMetrica(event.target.value)}
              className="min-h-[36px] rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 text-[13px]"
            >
              <option value="">Todas</option>
              {metricChoices.map((choice) => (
                <option key={choice.value} value={choice.value}>
                  {choice.label}
                </option>
              ))}
            </select>
          </div>
          <div className="flex min-w-[150px] flex-col gap-1">
            <label
              htmlFor="decision-filter-state"
              className="text-[11px] font-bold uppercase text-[var(--ink-muted)]"
            >
              Estado
            </label>
            <select
              id="decision-filter-state"
              value={draftEstado}
              onChange={(event) => setDraftEstado(event.target.value)}
              className="min-h-[36px] rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 text-[13px]"
            >
              <option value="">Todos</option>
              <option value="borrador">borrador</option>
              <option value="en_seguimiento">en seguimiento</option>
              <option value="medido">medido</option>
              <option value="no_medible">no medible</option>
            </select>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="submit"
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
          </div>
        </div>
        <p className="m-0 mt-2 text-[11.5px] text-[var(--ink-muted)]">
          Filtros por periodo de efecto, unidad, métrica y estado · disponibles para dueño y
          supervisor en solo lectura.
        </p>
      </form>

  );
}

export function DecisionList({
  error,
  loading,
  response,
  items,
  hasActiveFilters,
  isOwner,
  decisionParam,
  loadMoreError,
  loadingMore,
  onRetry,
  clearFilters,
  openNewForm,
  selectDecision,
  loadMore,
}: {
  error: string | null;
  loading: boolean;
  response: DecisionListResponse | null;
  items: DecisionListResponse['items'];
  hasActiveFilters: boolean;
  isOwner: boolean;
  decisionParam: string;
  loadMoreError: string | null;
  loadingMore: boolean;
  onRetry: () => void;
  clearFilters: () => void;
  openNewForm: () => void;
  selectDecision: (id: string) => void;
  loadMore: () => Promise<void>;
}) {
  return (
    <>
      {error ? (
        <div
          role="alert"
          className="rounded-[8px] border border-[var(--danger-fg)] bg-[var(--danger-bg)] px-3 py-2 text-[12.5px] text-[var(--danger-fg)]"
        >
          <div>{error}</div>
          <button
            type="button"
            onClick={onRetry}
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
          Cargando decisiones…
        </div>
      ) : null}

      {!loading && !error && response ? (
        <section className="rounded-[12px] border border-[var(--border)] bg-[var(--card)]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-3.5 py-2.5">
            <h2 className="m-0 text-[15px] font-bold">Decisiones</h2>
            <span className="text-[12px] text-[var(--ink-muted)]">
              {response.counts.total} {response.counts.total === 1 ? 'decisión' : 'decisiones'}
            </span>
          </div>
          <p className="border-b border-[var(--border)] px-3.5 py-2 text-[12px] text-[var(--ink-muted)]">
            {isOwner
              ? 'Solo el dueño registra, edita borradores y publica decisiones. Una decisión publicada queda inmutable con historial de auditoría; una corrección exige una decisión nueva que cite la anterior.'
              : 'Solo lectura: el supervisor consulta la misma lista y el mismo detalle, sin botones de alta, edición ni publicación.'}
          </p>

          {items.length === 0 ? (
            <div className="p-6 text-center">
              <div className="text-[14px] font-bold">
                {hasActiveFilters
                  ? 'Sin decisiones con estos filtros.'
                  : 'Sin decisiones de gerencia registradas.'}
              </div>
              {hasActiveFilters ? (
                <button
                  type="button"
                  onClick={clearFilters}
                  className="gk-focus mt-2 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-[12px] font-semibold"
                >
                  Limpiar filtros
                </button>
              ) : isOwner ? (
                <button
                  type="button"
                  onClick={openNewForm}
                  className="gk-focus mt-2 rounded-[8px] border border-[var(--primary)] bg-[var(--primary)] px-2.5 py-1 text-[12px] font-semibold text-[var(--primary-fg)]"
                >
                  ＋ Nueva decisión
                </button>
              ) : null}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-[12px]" data-testid="decisions-table">
                <thead>
                  <tr className="bg-[var(--surface)] text-left text-[11px] uppercase text-[var(--ink-muted)]">
                    <th scope="col" className="px-2 py-2">Decisión</th>
                    <th scope="col" className="px-2 py-2">Métrica nombrada</th>
                    <th scope="col" className="px-2 py-2">Alcance</th>
                    <th scope="col" className="px-2 py-2">Periodo de efecto</th>
                    <th scope="col" className="px-2 py-2">Estado</th>
                    <th scope="col" className="px-2 py-2">Antes → después</th>
                    <th scope="col" className="px-2 py-2">Periodo siguiente</th>
                    <th scope="col" className="px-2 py-2">Publicada</th>
                    <th scope="col" className="px-2 py-2">Acción</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item) => {
                    const selected = item.id === decisionParam;
                    const unitText = item.unit
                      ? `${item.unit.code}${item.unit.plate ? ` · ${item.unit.plate}` : ''}${item.unit.isActive ? '' : ' · inactiva'}`
                      : 'Flota';
                    const beforeText = formatMeasurementValue(item.before, item.metric.key);
                    const afterText =
                      item.after.status === 'pendiente_cierre'
                        ? 'Pendiente'
                        : formatMeasurementValue(item.after, item.metric.key);
                    return (
                      <tr
                        key={item.id}
                        tabIndex={0}
                        onClick={() => selectDecision(item.id)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault();
                            selectDecision(item.id);
                          }
                        }}
                        className={`cursor-pointer border-t border-[var(--border)] align-top focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--primary)] ${
                          selected ? 'bg-[var(--muted)]' : ''
                        }`}
                      >
                        <td className="px-2 py-2">
                          <span className="font-bold">{item.title}</span>
                          <span className="mt-0.5 block text-[11px] text-[var(--ink-muted)]">
                            Creada por {item.createdBy.name} · {formatDateTime(item.createdAt)}
                          </span>
                          {item.citesDecisionId ? (
                            <span className="mt-0.5 block text-[11px] text-[var(--primary)]">
                              Cita a: decisión publicada anterior
                            </span>
                          ) : null}
                        </td>
                        <td className="px-2 py-2">{item.metric.label}</td>
                        <td className="px-2 py-2">{unitText}</td>
                        <td className="px-2 py-2 tnum">{formatDecisionPeriod(item.effectPeriod)}</td>
                        <td className="px-2 py-2">
                          <Pill variant={decisionStateVariant(item.state)}>
                            {decisionStateLabel(item.state)}
                          </Pill>
                        </td>
                        <td className="px-2 py-2 tnum">
                          <span className="block font-semibold">
                            {beforeText} → {afterText}
                          </span>
                          {item.effect.state === 'medido' ? (
                            <span className="block text-[11px] text-[var(--ok-fg)]">
                              {formatEffectSummary(item.effect, item.metric.key)}
                            </span>
                          ) : item.effect.state === 'no_medible' ? (
                            <span className="block text-[11px] text-[var(--warn-fg)]">
                              No medible{item.effect.reasonDetail ? `: ${item.effect.reasonDetail}` : ''}
                            </span>
                          ) : (
                            <span className="block text-[11px] text-[var(--ink-muted)]">
                              Pendiente de cierre
                            </span>
                          )}
                        </td>
                        <td className="px-2 py-2 tnum">
                          {item.state === 'borrador'
                            ? '—'
                            : formatNextSummary(item.nextPeriod, item.metric.key)}
                        </td>
                        <td className="px-2 py-2">
                          {item.publishedBy && item.publishedAt ? (
                            <>
                              Publicada por {item.publishedBy.name} ·{' '}
                              {formatDateTime(item.publishedAt)}
                            </>
                          ) : (
                            'No publicada (borrador)'
                          )}
                        </td>
                        <td className="px-2 py-2">
                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              selectDecision(item.id);
                            }}
                            className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-[11.5px] font-semibold"
                          >
                            Ver detalle
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}

      {!loading && !error && response && (response.nextCursor || loadMoreError) ? (
        <div className="flex flex-col items-end gap-2">
          {loadMoreError ? (
            <div
              role="alert"
              className="w-full rounded-[8px] border border-[var(--danger-fg)] bg-[var(--danger-bg)] px-3 py-2 text-[12.5px] text-[var(--danger-fg)]"
            >
              {loadMoreError}
            </div>
          ) : null}
          {response.nextCursor ? (
            <button
              type="button"
              disabled={loadingMore}
              onClick={() => void loadMore()}
              className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[12px] font-semibold disabled:opacity-55"
            >
              {loadingMore ? 'Cargando más…' : 'Cargar más'}
            </button>
          ) : null}
        </div>
      ) : null}
    </>
  );
}
