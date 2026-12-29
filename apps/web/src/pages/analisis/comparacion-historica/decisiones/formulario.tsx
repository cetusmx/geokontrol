import type {
  DecisionDetail,
  DecisionMeasurement,
  DecisionMetric,
  FuelUnitOption,
} from '@geokontrol/core';
import {
  formatDecisionPeriod,
  formatMeasurementValue,
  measurementReasonText,
} from '../decision-helpers.js';
import { unitLabel, validateForm, type FormFields } from './modelo.js';
import { CorrectionCitationBox, FormPublishConfirm } from './publicacion.js';

export function DecisionForm({
  corrigeParam,
  formCitesDecisionId,
  formError,
  formCitedTitle,
  formCitedMeta,
  fields,
  fieldErrors,
  saving,
  metricChoices,
  units,
  formMeasurement,
  confirmPublish,
  cancelArmed,
  updateFields,
  publishFromForm,
  setConfirmPublish,
  requestCancel,
  saveDraft,
  correctionNotReady,
  setFormError,
  setFieldErrors,
}: {
  corrigeParam: string;
  formCitesDecisionId: string | null;
  formError: string | null;
  formCitedTitle: string | null;
  formCitedMeta: string | null;
  fields: FormFields;
  fieldErrors: Record<string, string>;
  saving: boolean;
  metricChoices: Array<{ value: string; label: string }>;
  units: FuelUnitOption[];
  formMeasurement: { before: DecisionMeasurement; after: DecisionMeasurement } | null;
  confirmPublish: boolean;
  cancelArmed: boolean;
  updateFields: (patch: Partial<FormFields>) => void;
  publishFromForm: () => Promise<void>;
  setConfirmPublish: (value: boolean) => void;
  requestCancel: () => void;
  saveDraft: () => Promise<DecisionDetail | null>;
  correctionNotReady: () => boolean;
  setFormError: (value: string | null) => void;
  setFieldErrors: (errors: Record<string, string>) => void;
}) {
  return (
        <section
          data-testid="decision-form"
          className="rounded-[12px] border border-[var(--border)] bg-[var(--card)]"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-3.5 py-2.5">
            <h2 className="m-0 text-[15px] font-bold">
              {corrigeParam || formCitesDecisionId
                ? 'Corrección de una decisión publicada'
                : 'Nueva decisión'}
            </h2>
            <span className="text-[12px] text-[var(--ink-muted)]">
              Panel en línea · solo dueño
            </span>
          </div>
          <form
            className="flex flex-col gap-3 p-3.5"
            onSubmit={(event) => {
              event.preventDefault();
              void saveDraft();
            }}
          >
            {formError ? (
              <div
                role="alert"
                className="rounded-[8px] border border-[var(--danger-fg)] bg-[var(--danger-bg)] px-3 py-2 text-[12.5px] text-[var(--danger-fg)]"
              >
                {formError}
              </div>
            ) : null}

            <CorrectionCitationBox formCitedTitle={formCitedTitle} formCitedMeta={formCitedMeta} />


            <div className="grid gap-3 md:grid-cols-2">
              <div className="flex flex-col gap-1 md:col-span-2">
                <label
                  htmlFor="decision-title"
                  className="text-[11px] font-bold uppercase text-[var(--ink-muted)]"
                >
                  Título o descripción *
                </label>
                <textarea
                  id="decision-title"
                  value={fields.title}
                  disabled={saving}
                  aria-invalid={Boolean(fieldErrors.title)}
                  aria-describedby={fieldErrors.title ? 'decision-title-err' : undefined}
                  onChange={(event) => updateFields({ title: event.target.value })}
                  className="min-h-[62px] rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1.5 text-[13px] disabled:opacity-60"
                />
                {fieldErrors.title ? (
                  <span id="decision-title-err" className="text-[12px] font-semibold text-[var(--danger-fg)]">
                    {fieldErrors.title}
                  </span>
                ) : null}
              </div>

              <div className="flex flex-col gap-1">
                <label
                  htmlFor="decision-metric"
                  className="text-[11px] font-bold uppercase text-[var(--ink-muted)]"
                >
                  Métrica nombrada *
                </label>
                <select
                  id="decision-metric"
                  value={fields.metric}
                  disabled={saving}
                  aria-invalid={Boolean(fieldErrors.metric)}
                  onChange={(event) => updateFields({ metric: event.target.value })}
                  className="min-h-[36px] rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 text-[13px] disabled:opacity-60"
                >
                  <option value="">Selecciona una métrica…</option>
                  {metricChoices.map((choice) => (
                    <option key={choice.value} value={choice.value}>
                      {choice.label}
                    </option>
                  ))}
                </select>
                {fieldErrors.metric ? (
                  <span className="text-[12px] font-semibold text-[var(--danger-fg)]">
                    {fieldErrors.metric}
                  </span>
                ) : (
                  <span className="text-[11.5px] text-[var(--ink-muted)]">
                    Una sola métrica de la matriz.
                  </span>
                )}
              </div>

              <fieldset className="flex flex-col gap-1">
                <legend className="text-[11px] font-bold uppercase text-[var(--ink-muted)]">
                  Alcance *
                </legend>
                <div className="flex min-h-[36px] flex-wrap items-center gap-4 text-[13px]">
                  <label className="inline-flex items-center gap-1.5 font-semibold">
                    <input
                      type="radio"
                      name="decision-scope"
                      value="unidad"
                      disabled={saving}
                      checked={fields.scope === 'unidad'}
                      onChange={() => updateFields({ scope: 'unidad' })}
                    />
                    Unidad
                  </label>
                  <label className="inline-flex items-center gap-1.5 font-semibold">
                    <input
                      type="radio"
                      name="decision-scope"
                      value="flota"
                      disabled={saving}
                      checked={fields.scope === 'flota'}
                      onChange={() => updateFields({ scope: 'flota', unitId: '' })}
                    />
                    Flota
                  </label>
                </div>
                {fieldErrors.scope ? (
                  <span className="text-[12px] font-semibold text-[var(--danger-fg)]">
                    {fieldErrors.scope}
                  </span>
                ) : null}
              </fieldset>

              <div className="flex flex-col gap-1">
                <label
                  htmlFor="decision-unit"
                  className="text-[11px] font-bold uppercase text-[var(--ink-muted)]"
                >
                  Unidad {fields.scope === 'unidad' ? '*' : ''}
                </label>
                <select
                  id="decision-unit"
                  value={fields.unitId}
                  disabled={saving || fields.scope === 'flota'}
                  aria-invalid={Boolean(fieldErrors.unitId)}
                  onChange={(event) => updateFields({ unitId: event.target.value })}
                  className="min-h-[36px] rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 text-[13px] disabled:opacity-60"
                >
                  <option value="">
                    {fields.scope === 'flota' ? 'No aplica para flota' : 'Selecciona una unidad…'}
                  </option>
                  {units.map((unit) => (
                    <option key={unit.id} value={unit.id}>
                      {unitLabel(unit)}
                    </option>
                  ))}
                </select>
                {fieldErrors.unitId ? (
                  <span className="text-[12px] font-semibold text-[var(--danger-fg)]">
                    {fieldErrors.unitId}
                  </span>
                ) : (
                  <span className="text-[11.5px] text-[var(--ink-muted)]">
                    Obligatoria cuando el alcance es Unidad; incluye inactivas.
                  </span>
                )}
              </div>

              <div className="flex flex-col gap-1">
                <label
                  htmlFor="decision-period"
                  className="text-[11px] font-bold uppercase text-[var(--ink-muted)]"
                >
                  Periodo de efecto *
                </label>
                <input
                  id="decision-period"
                  type="month"
                  value={fields.effectPeriod}
                  disabled={saving}
                  aria-invalid={Boolean(fieldErrors.effectPeriod)}
                  onChange={(event) => updateFields({ effectPeriod: event.target.value })}
                  className="min-h-[36px] rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 text-[13px] disabled:opacity-60"
                />
                {fieldErrors.effectPeriod ? (
                  <span className="text-[12px] font-semibold text-[var(--danger-fg)]">
                    {fieldErrors.effectPeriod}
                  </span>
                ) : (
                  <span className="text-[11.5px] text-[var(--ink-muted)]">
                    Mes calendario YYYY-MM en America/Mexico_City en que aplicará la decisión.
                  </span>
                )}
              </div>
            </div>

            <div>
              <h3 className="my-1.5 text-[11.5px] font-bold uppercase text-[var(--ink-muted)]">
                Medición automática (solo lectura)
              </h3>
              <div className="grid gap-2 md:grid-cols-2">
                <div className="rounded-[10px] border border-[var(--border)] bg-[var(--card)] p-2.5 text-[12.5px]">
                  <div className="text-[11px] font-bold uppercase text-[var(--ink-muted)]">
                    Valor antes
                  </div>
                  {formMeasurement ? (
                    <>
                      <div className="mt-0.5 font-semibold tnum">
                        {formatMeasurementValue(
                          formMeasurement.before,
                          (fields.metric || formMeasurement.before.metric) as DecisionMetric,
                        )}{' '}
                        · {formatDecisionPeriod(formMeasurement.before.period)}
                      </div>
                      {measurementReasonText(formMeasurement.before) ? (
                        <div className="mt-1 text-[11.5px] text-[var(--warn-fg)]">
                          {measurementReasonText(formMeasurement.before)}
                        </div>
                      ) : null}
                    </>
                  ) : (
                    <div className="mt-0.5 font-semibold">
                      Se calcula del periodo previo cerrado al guardar
                    </div>
                  )}
                  <div className="mt-1 text-[11.5px] text-[var(--ink-muted)]">
                    Se conserva como instantánea; si no es comparable quedará «No comparable» y
                    el efecto será «No medible» con motivo.
                  </div>
                </div>
                <div className="rounded-[10px] border border-[var(--border)] bg-[var(--card)] p-2.5 text-[12.5px]">
                  <div className="text-[11px] font-bold uppercase text-[var(--ink-muted)]">
                    Valor después
                  </div>
                  {formMeasurement ? (
                    <div className="mt-0.5 font-semibold tnum">
                      {formMeasurement.after.status === 'pendiente_cierre'
                        ? `Pendiente: se completa al cerrar ${formatDecisionPeriod(formMeasurement.after.period)}.`
                        : `${formatMeasurementValue(
                            formMeasurement.after,
                            (fields.metric || formMeasurement.after.metric) as DecisionMetric,
                          )} · ${formatDecisionPeriod(formMeasurement.after.period)}`}
                    </div>
                  ) : (
                    <div className="mt-0.5 font-semibold">Pendiente</div>
                  )}
                  <div className="mt-1 text-[11.5px] text-[var(--ink-muted)]">
                    Se completa automáticamente al cerrar el periodo de efecto desde el informe
                    cerrado; la vista no lo escribe ni lo recalcula.
                  </div>
                </div>
              </div>
            </div>

            {confirmPublish ? (
              <FormPublishConfirm
                saving={saving}
                publishFromForm={publishFromForm}
                setConfirmPublish={setConfirmPublish}
              />
            ) : null}


            {cancelArmed ? (
              <div
                role="status"
                className="rounded-[8px] border border-[var(--warn-fg)] bg-[var(--warn-bg)] px-3 py-2 text-[12.5px] font-semibold text-[var(--warn-fg)]"
              >
                Cambios sin guardar. Pulsa otra vez Cancelar para descartarlos.
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-2.5">
              <span className="text-[11.5px] text-[var(--ink-muted)]">
                La decisión no modifica viajes, telemetría, veredictos, combustible ni métricas
                (E06-REQ-66).
              </span>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={requestCancel}
                  className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-[12px] font-semibold disabled:opacity-55"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving || correctionNotReady()}
                  className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[12px] font-semibold disabled:opacity-55"
                >
                  {saving ? 'Guardando…' : 'Guardar borrador'}
                </button>
                <button
                  type="button"
                  disabled={saving || correctionNotReady()}
                  onClick={() => {
                    if (correctionNotReady()) {
                      setFormError('Cargando la decisión a corregir…');
                      return;
                    }
                    const errors = validateForm(fields);
                    setFieldErrors(errors);
                    if (Object.keys(errors).length > 0) {
                      setFormError('No se guardó la decisión: revisa los campos marcados.');
                      return;
                    }
                    setFormError(null);
                    setConfirmPublish(true);
                  }}
                  className="gk-focus rounded-[8px] border border-[var(--primary)] bg-[var(--primary)] px-2.5 py-1 text-[12px] font-semibold text-[var(--primary-fg)] disabled:opacity-55"
                >
                  Publicar decisión
                </button>
              </div>
            </div>
          </form>
        </section>

  );
}
