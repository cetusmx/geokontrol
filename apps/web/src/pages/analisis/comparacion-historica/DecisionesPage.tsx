import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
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
import { E06DecisionShell } from './decision-components.js';
import { formatDecisionPeriod, metricOptions } from './decision-helpers.js';
import { DecisionDetailDrawer } from './decisiones/detalle.js';
import { DecisionForm } from './decisiones/formulario.js';
import { DecisionFilters, DecisionList } from './decisiones/lista.js';
import { EMPTY_FIELDS, validateForm, type FormFields } from './decisiones/modelo.js';
import { DecisionNotice } from './decisiones/publicacion.js';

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
      <DecisionNotice notice={notice} />

      {showForm ? (
        <DecisionForm
          corrigeParam={corrigeParam}
          formCitesDecisionId={formCitesDecisionId}
          formError={formError}
          formCitedTitle={formCitedTitle}
          formCitedMeta={formCitedMeta}
          fields={fields}
          fieldErrors={fieldErrors}
          saving={saving}
          metricChoices={metricChoices}
          units={units}
          formMeasurement={formMeasurement}
          confirmPublish={confirmPublish}
          cancelArmed={cancelArmed}
          updateFields={updateFields}
          publishFromForm={publishFromForm}
          setConfirmPublish={setConfirmPublish}
          requestCancel={requestCancel}
          saveDraft={saveDraft}
          correctionNotReady={correctionNotReady}
          setFormError={setFormError}
          setFieldErrors={setFieldErrors}
        />
      ) : null}

      <DecisionFilters
        draftPeriodo={draftPeriodo}
        draftUnidad={draftUnidad}
        draftMetrica={draftMetrica}
        draftEstado={draftEstado}
        setDraftPeriodo={setDraftPeriodo}
        setDraftUnidad={setDraftUnidad}
        setDraftMetrica={setDraftMetrica}
        setDraftEstado={setDraftEstado}
        units={units}
        metricChoices={metricChoices}
        applyFilters={applyFilters}
        clearFilters={clearFilters}
      />

      <DecisionList
        error={error}
        loading={loading}
        response={response}
        items={items}
        hasActiveFilters={hasActiveFilters}
        isOwner={isOwner}
        decisionParam={decisionParam}
        loadMoreError={loadMoreError}
        loadingMore={loadingMore}
        onRetry={() => setReloadToken((v) => v + 1)}
        clearFilters={clearFilters}
        openNewForm={openNewForm}
        selectDecision={selectDecision}
        loadMore={loadMore}
      />

      {decisionParam ? (
        <DecisionDetailDrawer
          decisionParam={decisionParam}
          detailLoading={detailLoading}
          detailError={detailError}
          detail={detail}
          isOwner={isOwner}
          detailBusy={detailBusy}
          detailConfirmPublish={detailConfirmPublish}
          actionError={actionError}
          openEditForm={openEditForm}
          openCorrectionForm={openCorrectionForm}
          setDetailConfirmPublish={setDetailConfirmPublish}
          publishFromDrawer={publishFromDrawer}
          selectDecision={selectDecision}
        />
      ) : null}

    </E06DecisionShell>
  );
}
