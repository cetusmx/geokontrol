import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  DECISION_METRICS,
  DECISION_SCOPES,
  isValidDecisionPeriod,
  type CreateDecisionRequest,
  type DecisionDetail,
  type DecisionListResponse,
  type DecisionMeasurement,
  type DecisionMetric,
  type DecisionScope,
  type FuelUnitOption,
  type UpdateDecisionRequest,
} from '@geokontrol/core';
import { useAuth } from '../../../auth/AuthContext.js';
import { ApiError, api } from '../../../lib/api.js';
import { formatDateTime } from '../format.js';
import { Pill } from './components.js';
import { E06DecisionShell } from './decision-components.js';
import {
  decisionStateLabel,
  decisionStateVariant,
  formatDecisionPeriod,
  formatEffectSummary,
  formatMeasurementValue,
  formatNextSummary,
  formatSignedNumber,
  measurementReasonText,
  metricOptions,
  nextResultLabel,
} from './decision-helpers.js';

interface FormFields {
  title: string;
  metric: string;
  scope: string;
  unitId: string;
  effectPeriod: string;
}

const EMPTY_FIELDS: FormFields = {
  title: '',
  metric: '',
  scope: '',
  unitId: '',
  effectPeriod: '',
};

function unitLabel(unit: FuelUnitOption): string {
  return `${unit.code}${unit.plate ? ` · ${unit.plate}` : ''}${unit.isActive ? '' : ' · inactiva'}`;
}

function validateForm(fields: FormFields): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!fields.title.trim()) {
    errors.title = 'Captura el título o descripción de la decisión.';
  } else if (fields.title.trim().length > 500) {
    errors.title = 'El título no puede exceder 500 caracteres.';
  }
  if (!DECISION_METRICS.includes(fields.metric as DecisionMetric)) {
    errors.metric = 'Selecciona una métrica de la matriz.';
  }
  if (!DECISION_SCOPES.includes(fields.scope as DecisionScope)) {
    errors.scope = 'Selecciona el alcance de la decisión.';
  }
  if (fields.scope === 'unidad' && !fields.unitId) {
    errors.unitId = 'Selecciona la unidad del alcance.';
  }
  if (!fields.effectPeriod.trim()) {
    errors.effectPeriod = 'Indica el periodo de efecto.';
  } else if (!isValidDecisionPeriod(fields.effectPeriod.trim())) {
    errors.effectPeriod = 'El periodo de efecto no es válido.';
  }
  return errors;
}

export function ComparacionHistoricaDecisionesPage() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const isOwner = user?.role === 'dueno';

  const periodoParam = searchParams.get('periodo') ?? '';
  const unidadParam = searchParams.get('unidad') ?? '';
  const metricaParam = searchParams.get('metrica') ?? '';
  const estadoParam = searchParams.get('estado') ?? '';
  const decisionParam = searchParams.get('decision') ?? '';
  const accionParam = searchParams.get('accion') ?? '';
  const corrigeParam = searchParams.get('corrige') ?? '';

  const [units, setUnits] = useState<FuelUnitOption[]>([]);
  const [draftPeriodo, setDraftPeriodo] = useState(periodoParam);
  const [draftUnidad, setDraftUnidad] = useState(unidadParam);
  const [draftMetrica, setDraftMetrica] = useState(metricaParam);
  const [draftEstado, setDraftEstado] = useState(estadoParam);

  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [response, setResponse] = useState<DecisionListResponse | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const seqRef = useRef(0);

  const [detail, setDetail] = useState<DecisionDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [detailConfirmPublish, setDetailConfirmPublish] = useState(false);
  const [detailBusy, setDetailBusy] = useState(false);

  const [notice, setNotice] = useState<{ variant: 'ok' | 'danger'; text: string } | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [fields, setFields] = useState<FormFields>(EMPTY_FIELDS);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [formDecisionId, setFormDecisionId] = useState<string | null>(null);
  const [formCitesDecisionId, setFormCitesDecisionId] = useState<string | null>(null);
  const [formCitedTitle, setFormCitedTitle] = useState<string | null>(null);
  const [formCitedMeta, setFormCitedMeta] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmPublish, setConfirmPublish] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [cancelArmed, setCancelArmed] = useState(false);
  const [formCitedLoading, setFormCitedLoading] = useState(false);
  const [formMeasurement, setFormMeasurement] = useState<{
    before: DecisionMeasurement;
    after: DecisionMeasurement;
  } | null>(null);
  const formInitKeyRef = useRef<string>('');

  const metricChoices = useMemo(() => metricOptions(), []);
  const showForm =
    isOwner && (accionParam === 'nueva' || accionParam === 'editar' || Boolean(corrigeParam));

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
      .catch(() => {
        if (active) setUnits([]);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, []);

  useEffect(() => {
    setDraftPeriodo(periodoParam);
    setDraftUnidad(unidadParam);
    setDraftMetrica(metricaParam);
    setDraftEstado(estadoParam);
  }, [periodoParam, unidadParam, metricaParam, estadoParam]);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const seq = seqRef.current + 1;
    seqRef.current = seq;
    setLoading(true);
    setError(null);
    setLoadMoreError(null);
    const load = async () => {
      try {
        const res = await api.listDecisions(
          {
            effectPeriod: periodoParam || undefined,
            unitId: unidadParam || undefined,
            metric: metricaParam || undefined,
            state: estadoParam || undefined,
            limit: 50,
          },
          { signal: controller.signal },
        );
        if (!active || seqRef.current !== seq) return;
        setResponse(res);
      } catch (err) {
        if (!active || seqRef.current !== seq) return;
        if (err instanceof ApiError && err.fields) {
          const extra = Object.values(err.fields).flat().join(' ');
          setError(extra || err.message);
        } else {
          setError('No se pudieron cargar las decisiones.');
        }
      } finally {
        if (active && seqRef.current === seq) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
      controller.abort();
    };
  }, [periodoParam, unidadParam, metricaParam, estadoParam, reloadToken]);

  useEffect(() => {
    if (!decisionParam) {
      setDetail(null);
      setDetailError(null);
      setDetailConfirmPublish(false);
      return;
    }
    let active = true;
    const controller = new AbortController();
    setDetailLoading(true);
    setDetailError(null);
    void api
      .getDecision(decisionParam, { signal: controller.signal })
      .then((res) => {
        if (!active) return;
        setDetail(res);
      })
      .catch((err) => {
        if (!active) return;
        setDetail(null);
        setDetailError(
          err instanceof ApiError && err.code === 'DECISION_NOT_FOUND'
            ? 'Decisión no encontrada.'
            : 'No se pudo cargar la decisión.',
        );
      })
      .finally(() => {
        if (active) setDetailLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [decisionParam, reloadToken]);

  const buildFilterParams = useCallback(
    (values: {
      periodo?: string;
      unidad?: string;
      metrica?: string;
      estado?: string;
    }) => {
      const params = new URLSearchParams();
      if (values.periodo) params.set('periodo', values.periodo);
      if (values.unidad) params.set('unidad', values.unidad);
      if (values.metrica) params.set('metrica', values.metrica);
      if (values.estado) params.set('estado', values.estado);
      return params;
    },
    [],
  );

  const applyFilters = (event?: FormEvent) => {
    event?.preventDefault();
    setNotice(null);
    setSearchParams(
      buildFilterParams({
        periodo: draftPeriodo,
        unidad: draftUnidad,
        metrica: draftMetrica,
        estado: draftEstado,
      }),
    );
    setReloadToken((v) => v + 1);
  };

  const clearFilters = () => {
    setDraftPeriodo('');
    setDraftUnidad('');
    setDraftMetrica('');
    setDraftEstado('');
    setSearchParams(new URLSearchParams());
    setReloadToken((v) => v + 1);
  };

  const keepFilters = () => {
    return buildFilterParams({
      periodo: periodoParam,
      unidad: unidadParam,
      metrica: metricaParam,
      estado: estadoParam,
    });
  };

  const openNewForm = () => {
    const params = keepFilters();
    params.set('accion', 'nueva');
    setSearchParams(params);
    setActionError(null);
  };

  const openEditForm = (id: string) => {
    const params = keepFilters();
    params.set('accion', 'editar');
    params.set('decision', id);
    setSearchParams(params);
    setDetailConfirmPublish(false);
  };

  const openCorrectionForm = (id: string) => {
    const params = keepFilters();
    params.set('corrige', id);
    setSearchParams(params);
    setDetailConfirmPublish(false);
  };

  const closeForm = () => {
    const params = keepFilters();
    if (decisionParam) params.set('decision', decisionParam);
    setSearchParams(params);
    setConfirmPublish(false);
    setFormError(null);
    setFieldErrors({});
    setDirty(false);
    setCancelArmed(false);
  };

  const requestCancel = () => {
    if (dirty && !cancelArmed) {
      setCancelArmed(true);
      return;
    }
    closeForm();
  };

  const updateFields = (patch: Partial<FormFields>) => {
    setFields((prev) => ({ ...prev, ...patch }));
    setDirty(true);
    setCancelArmed(false);
  };

  const loadMore = async () => {
    if (!response?.nextCursor || loadingMore) return;
    setLoadingMore(true);
    setLoadMoreError(null);
    try {
      const res = await api.listDecisions({
        effectPeriod: periodoParam || undefined,
        unitId: unidadParam || undefined,
        metric: metricaParam || undefined,
        state: estadoParam || undefined,
        limit: 50,
        cursor: response.nextCursor,
      });
      setResponse((prev) =>
        prev
          ? {
              ...res,
              items: [...prev.items, ...res.items],
            }
          : res,
      );
    } catch {
      setLoadMoreError('No se pudieron cargar más decisiones.');
    } finally {
      setLoadingMore(false);
    }
  };

  const selectDecision = (id: string) => {
    const params = keepFilters();
    if (decisionParam !== id) params.set('decision', id);
    setSearchParams(params);
    setActionError(null);
  };

  // Carga inicial del formulario según modo (nueva, editar borrador o corrección).
  useEffect(() => {
    if (!isOwner || !showForm) {
      formInitKeyRef.current = '';
      return;
    }
    const key = `${accionParam}|${corrigeParam}|${accionParam === 'editar' ? decisionParam : ''}`;
    if (formInitKeyRef.current === key) return;
    formInitKeyRef.current = key;
    setFieldErrors({});
    setFormError(null);
    setConfirmPublish(false);
    setFormCitedTitle(null);
    setFormCitedMeta(null);
    setFormCitesDecisionId(null);
    setFormCitedLoading(false);
    setFormMeasurement(null);
    setDirty(false);
    setCancelArmed(false);
    if (corrigeParam) {
      setFormDecisionId(null);
      setFields(EMPTY_FIELDS);
      setFormCitedLoading(true);
      let active = true;
      void api
        .getDecision(corrigeParam)
        .then((cited) => {
          if (!active) return;
          setFormCitesDecisionId(cited.id);
          setFormCitedTitle(cited.title);
          setFormCitedMeta(
            `${cited.metric.label} · ${cited.unit ? `${cited.unit.code} · ${cited.unit.plate ?? ''}` : 'Flota'}`,
          );
          setFields({
            title: `Corrección de: ${cited.title}`.slice(0, 500),
            metric: cited.metric.key,
            scope: cited.scope,
            unitId: cited.unit?.id ?? '',
            effectPeriod: cited.effectPeriod,
          });
        })
        .catch(() => {
          if (active) setFormError('No se pudo cargar la decisión a corregir.');
        })
        .finally(() => {
          if (active) setFormCitedLoading(false);
        });
      return () => {
        active = false;
      };
    }
    if (accionParam === 'editar' && decisionParam) {
      setFormDecisionId(decisionParam);
      setFields(EMPTY_FIELDS);
      let active = true;
      void api
        .getDecision(decisionParam)
        .then((current) => {
          if (!active) return;
          if (current.state !== 'borrador') {
            setFormError(
              'La decisión publicada es inmutable; para corregirla crea una decisión nueva que la cite.',
            );
          }
          setFormCitesDecisionId(current.citesDecisionId);
          setFormCitedTitle(current.citedDecision?.title ?? null);
          setFormCitedMeta(
            current.citedDecision
              ? `${current.metric.label} · ${current.unit ? `${current.unit.code} · ${current.unit.plate ?? ''}` : 'Flota'}`
              : null,
          );
          setFormMeasurement({ before: current.before, after: current.after });
          setFields({
            title: current.title,
            metric: current.metric.key,
            scope: current.scope,
            unitId: current.unit?.id ?? '',
            effectPeriod: current.effectPeriod,
          });
        })
        .catch(() => {
          if (active) setFormError('No se pudo cargar el borrador.');
        });
      return () => {
        active = false;
      };
    }
    setFormDecisionId(null);
    setFields(EMPTY_FIELDS);
  }, [isOwner, showForm, accionParam, decisionParam, corrigeParam]);

  const handleFormError = (err: unknown) => {
    if (err instanceof ApiError) {
      if (err.fields) {
        const mapped: Record<string, string> = {};
        for (const [key, list] of Object.entries(err.fields)) {
          if (list && list.length > 0) mapped[key] = list[0]!;
        }
        setFieldErrors(mapped);
        setFormError('No se guardó la decisión: revisa los campos marcados.');
        return;
      }
      if (err.code === 'DECISION_WRITE_FORBIDDEN') {
        setFormError('Solo el dueño puede registrar o publicar decisiones de gerencia.');
        return;
      }
      setFormError(err.message);
      return;
    }
    setFormError('No se guardó la decisión: el servicio no respondió.');
  };

  const buildPayload = (): CreateDecisionRequest => ({
    title: fields.title.trim(),
    metric: fields.metric as DecisionMetric,
    scope: fields.scope as DecisionScope,
    unitId: fields.scope === 'unidad' ? fields.unitId || null : null,
    effectPeriod: fields.effectPeriod.trim(),
    ...(formCitesDecisionId && !formDecisionId
      ? { citesDecisionId: formCitesDecisionId }
      : {}),
  });

  const correctionNotReady = () =>
    Boolean(corrigeParam) && (formCitedLoading || !formCitesDecisionId);

  const saveDraft = async (): Promise<DecisionDetail | null> => {
    if (correctionNotReady()) {
      setFormError('Cargando la decisión a corregir…');
      return null;
    }
    const errors = validateForm(fields);
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      setFormError('No se guardó la decisión: revisa los campos marcados.');
      return null;
    }
    setFormError(null);
    setSaving(true);
    try {
      const payload = buildPayload();
      const saved = formDecisionId
        ? await api.updateDecision(formDecisionId, payload as UpdateDecisionRequest)
        : await api.createDecision(payload);
      setFormDecisionId(saved.id);
      setFormMeasurement({ before: saved.before, after: saved.after });
      setDirty(false);
      setCancelArmed(false);
      setNotice({
        variant: 'ok',
        text: `Borrador guardado: ${saved.title}. Solo el dueño puede editarlo; al publicar queda inmutable.`,
      });
      const params = keepFilters();
      params.set('accion', 'editar');
      params.set('decision', saved.id);
      formInitKeyRef.current = `editar||${saved.id}`;
      setSearchParams(params);
      setReloadToken((v) => v + 1);
      return saved;
    } catch (err) {
      handleFormError(err);
      return null;
    } finally {
      setSaving(false);
    }
  };

  const publishFromForm = async () => {
    if (correctionNotReady()) {
      setFormError('Cargando la decisión a corregir…');
      setConfirmPublish(false);
      return;
    }
    const errors = validateForm(fields);
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      setFormError('No se guardó la decisión: revisa los campos marcados.');
      setConfirmPublish(false);
      return;
    }
    setFormError(null);
    setSaving(true);
    try {
      const payload = buildPayload();
      let id = formDecisionId;
      if (id) {
        await api.updateDecision(id, payload as UpdateDecisionRequest);
      } else {
        const created = await api.createDecision(payload);
        id = created.id;
        setFormDecisionId(id);
      }
      const published = await api.publishDecision(id);
      setConfirmPublish(false);
      setDirty(false);
      setCancelArmed(false);
      setNotice({
        variant: 'ok',
        text: `Decisión publicada: ${published.title} · ${published.metric.label} · ${
          published.unit
            ? `${published.unit.code}${published.unit.plate ? ` · ${published.unit.plate}` : ''}`
            : 'Flota'
        } · efecto ${formatDecisionPeriod(published.effectPeriod)}. Queda inmutable con historial de auditoría.`,
      });
      const params = keepFilters();
      params.set('decision', published.id);
      setSearchParams(params);
      formInitKeyRef.current = '';
      setReloadToken((v) => v + 1);
    } catch (err) {
      handleFormError(err);
    } finally {
      setSaving(false);
    }
  };

  const publishFromDrawer = async (id: string) => {
    setDetailBusy(true);
    setDetailError(null);
    setActionError(null);
    try {
      const published = await api.publishDecision(id);
      setNotice({
        variant: 'ok',
        text: `Decisión publicada: ${published.title}. Queda inmutable con historial de auditoría.`,
      });
      setDetailConfirmPublish(false);
      setDetail(published);
      setReloadToken((v) => v + 1);
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.message : 'No se pudo publicar la decisión.',
      );
    } finally {
      setDetailBusy(false);
    }
  };

  const items = response?.items ?? [];
  const hasActiveFilters = Boolean(periodoParam || unidadParam || metricaParam || estadoParam);

  return (
    <E06DecisionShell
      activeTab="decisiones"
      title="Decisiones de gerencia"
      subtitle="Registra y consulta las decisiones tomadas a partir de la comparación, con su efecto antes/después en el periodo siguiente. Solo el dueño escribe; el supervisor consulta en solo lectura."
      headMeta={
        isOwner ? (
          <button
            type="button"
            onClick={openNewForm}
            className="gk-focus rounded-[8px] border border-[var(--primary)] bg-[var(--primary)] px-2.5 py-1 text-[12.5px] font-semibold text-[var(--primary-fg)]"
          >
            ＋ Nueva decisión
          </button>
        ) : null
      }
    >
      {notice ? (
        <div
          role={notice.variant === 'ok' ? 'status' : 'alert'}
          className={`rounded-[8px] border px-3 py-2 text-[12.5px] ${
            notice.variant === 'ok'
              ? 'border-[var(--ok-fg)] bg-[var(--ok-bg)] text-[var(--ok-fg)]'
              : 'border-[var(--danger-fg)] bg-[var(--danger-bg)] text-[var(--danger-fg)]'
          }`}
        >
          {notice.text}
        </div>
      ) : null}

      {showForm ? (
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

            {formCitedTitle ? (
              <div className="rounded-[10px] border border-[var(--border)] bg-[var(--surface)] p-2.5 text-[12.5px]">
                <strong>Esta decisión corrige a:</strong> {formCitedTitle}
                {formCitedMeta ? ` · ${formCitedMeta}` : ''}. La decisión anterior no se edita
                ni se borra; la nueva la cita y queda con su propio historial.
              </div>
            ) : null}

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
              <div
                role="status"
                className="rounded-[8px] border border-[var(--warn-fg)] bg-[var(--warn-bg)] px-3 py-2 text-[12.5px] text-[var(--warn-fg)]"
              >
                <strong>
                  Al publicar, la decisión queda inmutable: no se edita ni se borra.
                </strong>{' '}
                Una corrección posterior exige una decisión nueva que cite esta.
                <div className="mt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void publishFromForm()}
                    className="gk-focus rounded-[8px] border border-[var(--primary)] bg-[var(--primary)] px-2.5 py-1 text-[12px] font-semibold text-[var(--primary-fg)] disabled:opacity-55"
                  >
                    {saving ? 'Publicando…' : 'Confirmar publicación'}
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => setConfirmPublish(false)}
                    className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[12px] font-semibold"
                  >
                    Volver
                  </button>
                </div>
              </div>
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
      ) : null}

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

      {decisionParam ? (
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

              {isOwner && detail.state !== 'borrador' ? (
                <div className="rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3 py-2 text-[12px]">
                  Una decisión publicada es inmutable: no se edita ni se borra; una corrección
                  exige una decisión nueva que cite la anterior.
                </div>
              ) : null}

              {isOwner && detail.state === 'borrador' && detailConfirmPublish ? (
                <div
                  role="status"
                  className="rounded-[8px] border border-[var(--warn-fg)] bg-[var(--warn-bg)] px-3 py-2 text-[12.5px] text-[var(--warn-fg)]"
                >
                  <strong>
                    Al publicar, la decisión queda inmutable: no se edita ni se borra.
                  </strong>{' '}
                  Una corrección posterior exige una decisión nueva que cite esta.
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={detailBusy}
                      onClick={() => void publishFromDrawer(detail.id)}
                      className="gk-focus rounded-[8px] border border-[var(--primary)] bg-[var(--primary)] px-2.5 py-1 text-[12px] font-semibold text-[var(--primary-fg)] disabled:opacity-55"
                    >
                      {detailBusy ? 'Publicando…' : 'Confirmar publicación'}
                    </button>
                    <button
                      type="button"
                      disabled={detailBusy}
                      onClick={() => setDetailConfirmPublish(false)}
                      className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[12px] font-semibold"
                    >
                      Volver
                    </button>
                  </div>
                </div>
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
      ) : null}

    </E06DecisionShell>
  );
}
