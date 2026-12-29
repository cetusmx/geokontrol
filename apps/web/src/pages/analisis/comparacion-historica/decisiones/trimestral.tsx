import { Link } from 'react-router-dom';
import type { QuarterlyDecisionsResponse } from '@geokontrol/core';
import { formatDateTime } from '../../format.js';
import { Pill } from '../components.js';
import {
  decisionStateLabel,
  decisionStateVariant,
  formatDecisionPeriod,
  formatEffectSummary,
  formatMeasurementValue,
  formatNextSummary,
  nextResultLabel,
} from '../decision-helpers.js';

export function QuarterlySummary({
  response,
  summary,
}: {
  response: QuarterlyDecisionsResponse;
  summary: QuarterlyDecisionsResponse['summary'];
}) {
  return (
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
  );
}

export function QuarterlyEmpty({
  response,
  isOwner,
}: {
  response: QuarterlyDecisionsResponse;
  isOwner: boolean;
}) {
  return (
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
                {isOwner ? (
                  <Link
                    to="/analisis/comparacion-historica/decisiones?accion=nueva"
                    className="gk-focus rounded-[8px] border border-[var(--primary)] bg-[var(--primary)] px-2.5 py-1 text-[12px] font-semibold text-[var(--primary-fg)]"
                  >
                    ＋ Nueva decisión
                  </Link>
                ) : null}
              </div>
            </section>
  );
}

export function QuarterlyGroups({
  grouped,
}: {
  grouped: ReadonlyArray<readonly [string, QuarterlyDecisionsResponse['decisions']]>;
}) {
  return (
    <>
      {            grouped.map(([period, groupDecisions]) => (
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
}
    </>
  );
}
