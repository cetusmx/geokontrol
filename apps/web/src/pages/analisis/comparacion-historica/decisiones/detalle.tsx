import type { DecisionDetail } from '@geokontrol/core';
import { formatDateTime } from '../../format.js';
import { Pill } from '../components.js';
import {
  decisionStateLabel,
  decisionStateVariant,
  formatDecisionPeriod,
  formatEffectSummary,
  formatMeasurementValue,
  formatNextSummary,
  formatSignedNumber,
  measurementReasonText,
  nextResultLabel,
} from '../decision-helpers.js';
import { DrawerPublishConfirm, ImmutableNotice } from './publicacion.js';

export function DecisionDetailDrawer({
  decisionParam,
  detailLoading,
  detailError,
  detail,
  isOwner,
  detailBusy,
  detailConfirmPublish,
  actionError,
  openEditForm,
  openCorrectionForm,
  setDetailConfirmPublish,
  publishFromDrawer,
  selectDecision,
}: {
  decisionParam: string;
  detailLoading: boolean;
  detailError: string | null;
  detail: DecisionDetail | null;
  isOwner: boolean;
  detailBusy: boolean;
  detailConfirmPublish: boolean;
  actionError: string | null;
  openEditForm: (id: string) => void;
  openCorrectionForm: (id: string) => void;
  setDetailConfirmPublish: (value: boolean) => void;
  publishFromDrawer: (id: string) => unknown;
  selectDecision: (id: string) => void;
}) {
  return (
        <section
          data-testid="decision-detail-drawer"
          className="rounded-[12px] border border-[var(--border)] border-l-4 border-l-[var(--primary)] bg-[var(--surface)] p-3.5"
        >
          {detailLoading ? (
            <div role="status" className="text-[13px] text-[var(--ink-muted)]">
              Cargando detalle de la decisión…
            </div>
          ) : detailError ? (
            <div
              role="alert"
              className="rounded-[8px] border border-[var(--danger-fg)] bg-[var(--danger-bg)] px-3 py-2 text-[12.5px] text-[var(--danger-fg)]"
            >
              {detailError}
            </div>
          ) : detail ? (
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="m-0 text-[15px] font-bold">
                    {detail.title}{' '}
                    <Pill variant={decisionStateVariant(detail.state)}>
                      {decisionStateLabel(detail.state)}
                    </Pill>
                  </h3>
                  <div className="mt-1 text-[12px] text-[var(--ink-muted)]">
                    Creada por {detail.createdBy.name} · {formatDateTime(detail.createdAt)}
                    {detail.publishedBy && detail.publishedAt
                      ? ` · Publicada por ${detail.publishedBy.name} · ${formatDateTime(detail.publishedAt)}`
                      : ' · Borrador sin publicar'}
                  </div>
                </div>
                {isOwner ? (
                  <div className="flex flex-wrap gap-2">
                    {detail.state === 'borrador' ? (
                      <>
                        <button
                          type="button"
                          onClick={() => openEditForm(detail.id)}
                          className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[12px] font-semibold"
                        >
                          Editar borrador
                        </button>
                        <button
                          type="button"
                          disabled={detailBusy}
                          onClick={() => setDetailConfirmPublish(true)}
                          className="gk-focus rounded-[8px] border border-[var(--primary)] bg-[var(--primary)] px-2.5 py-1 text-[12px] font-semibold text-[var(--primary-fg)] disabled:opacity-55"
                        >
                          Publicar decisión
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => openCorrectionForm(detail.id)}
                        className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[12px] font-semibold"
                      >
                        Corregir con una decisión nueva
                      </button>
                    )}
                  </div>
                ) : null}
              </div>

              {actionError ? (
                <div
                  role="alert"
                  className="rounded-[8px] border border-[var(--danger-fg)] bg-[var(--danger-bg)] px-3 py-2 text-[12.5px] text-[var(--danger-fg)]"
                >
                  {actionError}
                </div>
              ) : null}

              {isOwner && detail.state !== 'borrador' ? <ImmutableNotice /> : null}

              {isOwner && detail.state === 'borrador' && detailConfirmPublish ? (
                <DrawerPublishConfirm
                  detailBusy={detailBusy}
                  detailId={detail.id}
                  publishFromDrawer={publishFromDrawer}
                  setDetailConfirmPublish={setDetailConfirmPublish}
                />
              ) : null}


              {!isOwner ? (
                <div className="text-[12px] text-[var(--ink-muted)]">
                  Solo el dueño registra, edita borradores y publica decisiones.
                </div>
              ) : null}

              <div>
                <h4 className="my-1.5 text-[11.5px] font-bold uppercase text-[var(--ink-muted)]">
                  La decisión
                </h4>
                <div className="grid gap-2 sm:grid-cols-2">
                  <div className="rounded-[10px] border border-[var(--border)] bg-[var(--card)] p-2.5 text-[12.5px]">
                    <div className="text-[11px] font-bold uppercase text-[var(--ink-muted)]">
                      Descripción
                    </div>
                    <div className="mt-0.5">{detail.title}</div>
                  </div>
                  <div className="rounded-[10px] border border-[var(--border)] bg-[var(--card)] p-2.5 text-[12.5px]">
                    <div className="text-[11px] font-bold uppercase text-[var(--ink-muted)]">
                      Métrica nombrada
                    </div>
                    <div className="mt-0.5 font-semibold">{detail.metric.label}</div>
                  </div>
                  <div className="rounded-[10px] border border-[var(--border)] bg-[var(--card)] p-2.5 text-[12.5px]">
                    <div className="text-[11px] font-bold uppercase text-[var(--ink-muted)]">
                      Alcance
                    </div>
                    <div className="mt-0.5 font-semibold">
                      {detail.unit
                        ? `${detail.unit.code}${detail.unit.plate ? ` · ${detail.unit.plate}` : ''}${detail.unit.isActive ? '' : ' · inactiva'}`
                        : 'Flota'}
                    </div>
                  </div>
                  <div className="rounded-[10px] border border-[var(--border)] bg-[var(--card)] p-2.5 text-[12.5px]">
                    <div className="text-[11px] font-bold uppercase text-[var(--ink-muted)]">
                      Periodo de efecto
                    </div>
                    <div className="mt-0.5 font-semibold tnum">
                      {formatDecisionPeriod(detail.effectPeriod)}
                    </div>
                  </div>
                </div>
                {detail.citedDecision ? (
                  <div className="mt-2 text-[12.5px]">
                    Cita la decisión:{' '}
                    <button
                      type="button"
                      onClick={() => selectDecision(detail.citedDecision!.id)}
                      className="gk-focus font-semibold text-[var(--primary)] underline"
                    >
                      {detail.citedDecision.title}
                    </button>{' '}
                    · publicada {formatDateTime(detail.citedDecision.publishedAt)}
                  </div>
                ) : null}
                {detail.citedBy.length > 0 ? (
                  <div className="mt-2 text-[12.5px]">
                    Citada por:{' '}
                    {detail.citedBy.map((cit, idx) => (
                      <span key={cit.id}>
                        {idx > 0 ? ' · ' : ''}
                        <button
                          type="button"
                          onClick={() => selectDecision(cit.id)}
                          className="gk-focus font-semibold text-[var(--primary)] underline"
                        >
                          {cit.title}
                        </button>
                      </span>
                    ))}
                  </div>
                ) : null}
              </div>

              <div>
                <h4 className="my-1.5 text-[11.5px] font-bold uppercase text-[var(--ink-muted)]">
                  Medición antes/después
                </h4>
                <div className="grid gap-2 md:grid-cols-4">
                  <div className="rounded-[10px] border border-[var(--border)] bg-[var(--card)] p-2.5 text-[12.5px]">
                    <div className="text-[11px] font-bold uppercase text-[var(--ink-muted)]">
                      Antes <Pill variant="neutral">conservado</Pill>
                    </div>
                    <div className="mt-0.5 text-[14px] font-bold tnum">
                      {formatMeasurementValue(detail.before, detail.metric.key)}
                    </div>
                    <div className="mt-0.5 text-[11.5px] text-[var(--ink-muted)]">
                      {formatDecisionPeriod(detail.before.period)} ·{' '}
                      {detail.before.status === 'pendiente_cierre'
                        ? 'periodo previo sin informe cerrado'
                        : 'periodo previo cerrado'}
                    </div>
                    {measurementReasonText(detail.before) ? (
                      <div className="mt-0.5 text-[11.5px] text-[var(--warn-fg)]">
                        {measurementReasonText(detail.before)}
                      </div>
                    ) : null}
                  </div>
                  <div className="rounded-[10px] border border-[var(--border)] bg-[var(--card)] p-2.5 text-[12.5px]">
                    <div className="text-[11px] font-bold uppercase text-[var(--ink-muted)]">
                      Después
                    </div>
                    <div className="mt-0.5 text-[14px] font-bold tnum">
                      {formatMeasurementValue(detail.after, detail.metric.key)}
                    </div>
                    <div className="mt-0.5 text-[11.5px] text-[var(--ink-muted)]">
                      {detail.after.status === 'pendiente_cierre'
                        ? `Pendiente: se completa al cerrar ${formatDecisionPeriod(detail.effectPeriod)}.`
                        : `${formatDecisionPeriod(detail.after.period)} · ${
                            detail.after.filledAt
                              ? `completado ${formatDateTime(detail.after.filledAt)}`
                              : 'completado automáticamente'
                          }`}
                    </div>
                    {measurementReasonText(detail.after) ? (
                      <div className="mt-0.5 text-[11.5px] text-[var(--warn-fg)]">
                        {measurementReasonText(detail.after)}
                      </div>
                    ) : null}
                  </div>
                  <div className="rounded-[10px] border border-[var(--primary)] bg-[var(--card)] p-2.5 text-[12.5px] shadow-[inset_3px_0_0_var(--primary)]">
                    <div className="text-[11px] font-bold uppercase text-[var(--ink-muted)]">
                      Efecto medido
                    </div>
                    <div className="mt-0.5 text-[14px] font-bold">
                      {detail.effect.state === 'pendiente'
                        ? 'En seguimiento'
                        : formatEffectSummary(detail.effect, detail.metric.key)}
                    </div>
                    <div className="mt-0.5 text-[11.5px] text-[var(--ink-muted)]">
                      {detail.effect.state === 'medido'
                        ? `${formatMeasurementValue(detail.before, detail.metric.key)} → ${formatMeasurementValue(detail.after, detail.metric.key)} · ${detail.effect.direction ?? ''}`
                        : detail.effect.state === 'no_medible'
                          ? detail.effect.reasonDetail ?? 'No medible'
                          : 'El periodo de efecto aún no cierra.'}
                    </div>
                  </div>
                  <div className="rounded-[10px] border border-[var(--border)] bg-[var(--card)] p-2.5 text-[12.5px]">
                    <div className="text-[11px] font-bold uppercase text-[var(--ink-muted)]">
                      Periodo siguiente ({formatDecisionPeriod(detail.nextPeriod.period)})
                    </div>
                    <div className="mt-0.5 text-[14px] font-bold">
                      {nextResultLabel(detail.nextPeriod.result)}
                    </div>
                    <div className="mt-0.5 text-[11.5px] text-[var(--ink-muted)]">
                      {detail.nextPeriod.result === 'sostiene' ||
                      detail.nextPeriod.result === 'no_sostiene'
                        ? `${formatMeasurementValue(detail.nextPeriod.value, detail.metric.key)}${
                            detail.nextPeriod.delta !== null
                              ? ` · Δ ${formatSignedNumber(
                                  detail.nextPeriod.delta,
                                  detail.metric.key === 'consumo' ? 'L/100km' : detail.nextPeriod.deltaUnit ?? '',
                                )}`
                              : ''
                          }`
                        : detail.nextPeriod.reasonDetail ??
                          'Evalúa si el efecto se sostiene dos periodos (E06-REQ-59).'}
                    </div>
                  </div>
                </div>
                <div className="mt-1.5 text-[11.5px] text-[var(--ink-muted)]">
                  Evalúa si el efecto se sostiene dos periodos (E06-REQ-59). Registrar o publicar
                  una decisión no modifica viajes, telemetría, veredictos, combustible ni
                  métricas (E06-REQ-66).
                </div>
              </div>

              <div>
                <h4 className="my-1.5 text-[11.5px] font-bold uppercase text-[var(--ink-muted)]">
                  Auditoría
                </h4>
                <ul className="m-0 grid list-none gap-1.5 p-0">
                  {detail.audit.map((event) => (
                    <li
                      key={event.id}
                      className="border-l-2 border-[var(--border)] pl-2.5 text-[12px] text-[var(--ink-muted)]"
                    >
                      <strong className="text-[var(--ink)]">{event.summary}</strong> ·{' '}
                      {event.actorName} · {formatDateTime(event.occurredAt)}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          ) : null}
        </section>

  );
}
