import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { DispatchCatalogs, EvidenceTripDetail } from '@geokontrol/core';
import { ApiError, api, formatApiError } from '../../lib/api.js';

function correctionErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === 'TRIP_UNIT_IMMUTABLE') {
      return 'La unidad no cambia: solo se corrige la persona (INV-19).';
    }
    if (error.code === 'TRIP_VERDICT_FROZEN') {
      return 'El veredicto ya está congelado; la corrección de tripulación no está disponible.';
    }
    if (error.code === 'TRIP_NOT_EDITABLE_IN_STATUS') {
      return 'Un viaje cancelado no admite corrección de tripulación.';
    }
    if (error.code === 'TRIP_CREW_NO_CHANGE') {
      return 'La tripulación no cambió; no hay nada que corregir.';
    }
    return `No se guardó la corrección: ${error.message}.`;
  }
  return `No se guardó la corrección: ${formatApiError(error, 'error de conexión')}.`;
}

export function CrewCorrectionForm({
  detail,
  onCancel,
  onSaved,
}: {
  detail: EvidenceTripDetail;
  onCancel: () => void;
  onSaved: (nextOperatorFullName: string) => Promise<void> | void;
}) {
  const [catalogs, setCatalogs] = useState<DispatchCatalogs | null>(null);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [operatorId, setOperatorId] = useState(detail.crew.operator.id);
  const [assistantIds, setAssistantIds] = useState<string[]>(
    detail.crew.assistants.map((assistant) => assistant.assistantId),
  );
  const [reason, setReason] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const loadCatalogs = useCallback(async (signal?: AbortSignal) => {
    setCatalogLoading(true);
    setCatalogError(null);
    try {
      const response = await api.getDispatchCatalogs({ signal });
      setCatalogs(response);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setCatalogError(
        formatApiError(err, 'No se pudo cargar el catálogo de tripulación.'),
      );
    } finally {
      setCatalogLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadCatalogs(controller.signal);
    return () => controller.abort();
  }, [loadCatalogs]);

  const activeOperators = catalogs?.operators ?? [];
  const operatorOptions = [...activeOperators];
  if (!operatorOptions.some((operator) => operator.id === detail.crew.operator.id)) {
    operatorOptions.unshift({
      id: detail.crew.operator.id,
      fullName: `${detail.crew.operator.fullName}${detail.crew.operator.isActive ? '' : ' · inactivo'}`,
      phone: null,
      isActive: detail.crew.operator.isActive,
    });
  }

  const assistantOptions = [...(catalogs?.assistants ?? [])];
  for (const assistant of detail.crew.assistants) {
    if (!assistantOptions.some((option) => option.id === assistant.assistantId)) {
      assistantOptions.unshift({
        id: assistant.assistantId,
        fullName: `${assistant.fullName}${assistant.isActive ? '' : ' · inactivo'}`,
        isActive: assistant.isActive,
      });
    }
  }

  const toggleAssistant = (assistantId: string) => {
    setAssistantIds((prev) => {
      if (prev.includes(assistantId)) {
        return prev.filter((id) => id !== assistantId);
      }
      if (prev.length >= 5) return prev;
      return [...prev, assistantId];
    });
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    setError(null);
    if (!operatorId) {
      setFieldError('Selecciona el operador.');
      return;
    }
    if (assistantIds.length > 5) {
      setFieldError('Hasta cinco ayudantes del catálogo, como en E02.');
      return;
    }
    setFieldError(null);
    setSaving(true);
    try {
      await api.updateTripCrew(detail.trip.tripId, {
        operatorId,
        assistantIds,
        unitId: detail.crew.unit.id,
        reason: reason.trim() || null,
      });
      const nextOperator =
        operatorOptions.find((operator) => operator.id === operatorId)?.fullName ??
        'operador seleccionado';
      await onSaved(nextOperator);
    } catch (err) {
      setError(correctionErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const unitLabel = `${detail.crew.unit.code}${detail.crew.unit.plate ? ` · ${detail.crew.unit.plate}` : ''}`;

  return (
    <form
      data-testid="crew-correction-form"
      aria-label="Corregir tripulación"
      onSubmit={(event) => void handleSubmit(event)}
      className="flex flex-col gap-3 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-3 text-[12.5px]"
    >
      <div>
        <div className="font-semibold">Corregir tripulación de un viaje ya ocurrido</div>
        <div className="text-[11.5px] text-[var(--ink-muted)]">
          Solo supervisor · viaje cerrado con veredicto sin congelar · motivo opcional · historial
          append-only.
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-[6px] border border-[var(--danger-fg)] bg-[var(--danger-bg)] p-2 text-[12px] text-[var(--ink)]"
        >
          {error}
        </div>
      )}

      {catalogLoading && (
        <div role="status" className="text-[12px] text-[var(--ink-muted)]">
          Cargando catálogo de tripulación…
        </div>
      )}
      {catalogError && (
        <div
          role="alert"
          className="rounded-[6px] border border-[var(--danger-fg)] bg-[var(--danger-bg)] p-2 text-[12px]"
        >
          {catalogError}{' '}
          <button
            type="button"
            className="gk-focus font-semibold underline"
            onClick={() => void loadCatalogs()}
          >
            Reintentar
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1">
          <span className="text-[12px] font-semibold">Unidad</span>
          <div
            aria-label="Unidad bloqueada"
            className="flex min-h-9 items-center gap-2 rounded-[8px] border border-[var(--border)] bg-[var(--muted)] px-2 text-[12.5px] font-semibold"
          >
            <span aria-hidden="true">🔒</span>
            <span>{unitLabel}</span>
            <span className="font-normal text-[var(--ink-muted)]">· no editable</span>
          </div>
          <span className="text-[11.5px] text-[var(--ink-muted)]">
            La unidad no cambia: solo se corrige la persona (INV-19).
          </span>
        </div>

        <label className="flex flex-col gap-1 text-[12px] font-semibold">
          Operador *
          <select
            aria-label="Operador *"
            aria-invalid={fieldError ? 'true' : undefined}
            aria-describedby={fieldError ? 'crew-operator-error' : undefined}
            value={operatorId}
            onChange={(event) => {
              setOperatorId(event.target.value);
              if (fieldError) setFieldError(null);
            }}
            className="gk-focus h-9 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2 text-[12.5px] font-normal"
          >
            <option value="">Sin operador</option>
            {operatorOptions.map((operator) => (
              <option key={operator.id} value={operator.id}>
                {operator.fullName}
              </option>
            ))}
          </select>
          {fieldError && (
            <span id="crew-operator-error" className="text-[11.5px] font-normal text-[var(--danger-fg)]">
              {fieldError}
            </span>
          )}
        </label>

        <fieldset className="flex flex-col gap-1 sm:col-span-2">
          <legend className="text-[12px] font-semibold">Ayudantes</legend>
          <div className="flex flex-col gap-1">
            {assistantOptions.length === 0 && (
              <span className="text-[12px] text-[var(--ink-muted)]">Sin ayudantes en el catálogo.</span>
            )}
            {assistantOptions.map((assistant) => {
              const checked = assistantIds.includes(assistant.id);
              const disabled = !checked && assistantIds.length >= 5;
              return (
                <label
                  key={assistant.id}
                  className="flex min-h-8 items-center gap-2 rounded-[6px] px-1 text-[12.5px]"
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={disabled}
                    onChange={() => toggleAssistant(assistant.id)}
                  />
                  <span>{assistant.fullName}</span>
                  {detail.crew.assistants.some((item) => item.assistantId === assistant.id) && (
                    <span className="text-[11px] text-[var(--ink-muted)]">
                      Actualmente asignado en el viaje
                    </span>
                  )}
                </label>
              );
            })}
          </div>
          <span className="text-[11.5px] text-[var(--ink-muted)]">
            Hasta cinco ayudantes del catálogo, como en E02.
          </span>
        </fieldset>

        <label className="flex flex-col gap-1 text-[12px] font-semibold sm:col-span-2">
          Motivo (opcional)
          <textarea
            aria-label="Motivo (opcional)"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            maxLength={500}
            rows={2}
            className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2 py-1.5 text-[12.5px] font-normal"
          />
        </label>
      </div>

      <div className="rounded-[6px] border border-[var(--border)] bg-[var(--card)] p-2 text-[11.5px] text-[var(--ink-muted)]">
        Se registrarán autor (tu usuario de sesión), hora del servidor, valores anteriores y nuevos.
        La evidencia de entrega no se reescribe y la identidad del operador se lee de la tripulación
        corregida vigente. No cambian paradas, pedidos, ruta, horas ni veredicto.
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onCancel}
          disabled={saving}
          className="gk-focus h-9 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3 text-[12.5px] font-semibold text-[var(--ink)] disabled:opacity-50"
        >
          Cancelar
        </button>
        <button
          type="submit"
          disabled={saving}
          className="gk-focus h-9 rounded-[8px] bg-[var(--primary)] px-3 text-[12.5px] font-bold text-[var(--primary-fg)] disabled:opacity-60"
        >
          {saving ? 'Guardando…' : 'Guardar corrección'}
        </button>
      </div>
    </form>
  );
}
