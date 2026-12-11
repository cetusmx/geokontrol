import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ERROR_CODES, type AdminDispatchSettings } from '@geokontrol/core';
import { ApiError, api } from '../../lib/api.js';
import { APP_TIMEZONE, formatLastChange } from '../../lib/datetime.js';
import type { CatalogStrip } from './CatalogListPanel.js';

type ParamKey = 'stopServiceMinutes' | 'dispatchReservationMinutes';

type ParamValues = Record<ParamKey, string>;
type ParamErrors = Partial<Record<ParamKey, string>>;

interface ParamCard {
  key: ParamKey;
  title: string;
  /** Sujeto de los mensajes: «El tiempo de servicio debe estar entre 1 y 240». */
  subject: string;
  /** Mensaje del campo vacío: «Ingresa el tiempo de servicio.». */
  missing: string;
  /** Efecto del parámetro en el próximo viaje que se guarde. */
  hint: string;
}

const CARDS: ParamCard[] = [
  {
    key: 'stopServiceMinutes',
    title: 'Tiempo de servicio por parada',
    subject: 'El tiempo de servicio',
    missing: 'Ingresa el tiempo de servicio.',
    hint: 'Se suma a la ruta planeada por cada parada de entrega.',
  },
  {
    key: 'dispatchReservationMinutes',
    title: 'Plazo de la reserva del armado',
    subject: 'El plazo de la reserva',
    missing: 'Ingresa el plazo de la reserva.',
    hint: 'Un envío reservado por otro supervisor vuelve a estar libre al vencer.',
  },
];

const EMPTY_VALUES: ParamValues = {
  stopServiceMinutes: '',
  dispatchReservationMinutes: '',
};

function valuesFromSettings(settings: AdminDispatchSettings | null): ParamValues {
  if (!settings) return { ...EMPTY_VALUES };
  return {
    stopServiceMinutes: String(settings.stopServiceMinutes),
    dispatchReservationMinutes: String(settings.dispatchReservationMinutes),
  };
}

/**
 * Valida en línea antes de enviar: entero entre `1` y `240` (`E09-REQ-19`,
 * `E09-REQ-20`). El `400` del servidor queda como respaldo de otros clientes.
 */
function minutesError(raw: string, subject: string, missing: string): string | null {
  const trimmed = raw.trim();
  if (trimmed === '') return missing;
  if (!/^\d+$/.test(trimmed)) {
    return `${subject} debe ser un número entero.`;
  }
  const value = Number(trimmed);
  if (!Number.isInteger(value) || value < 1 || value > 240) {
    return `${subject} debe estar entre 1 y 240 minutos.`;
  }
  return null;
}

/**
 * ` 20` y `020` escriben el mismo minuto que `20`: con las dos capturas
 * numéricas se comparan los números y no el texto, así no hay cambios falsos.
 */
function sameMinutes(left: string, right: string): boolean {
  const leftTrimmed = left.trim();
  const rightTrimmed = right.trim();
  if (/^\d+$/.test(leftTrimmed) && /^\d+$/.test(rightTrimmed)) {
    return Number(leftTrimmed) === Number(rightTrimmed);
  }
  return leftTrimmed === rightTrimmed;
}

export interface DispatchSettingsPanelProps {
  settings: AdminDispatchSettings | null;
  loading: boolean;
  /** La carga inicial falló: no hay valores vigentes que mostrar ni editar. */
  failed: boolean;
  /** Segundo clic pedido al cambiar de pestaña con cambios sin guardar. */
  unsavedWarning: boolean;
  onDirtyChange: (dirty: boolean) => void;
  onStrip: (strip: CatalogStrip | null) => void;
  onSaved: (settings: AdminDispatchSettings) => void;
}

/**
 * Pestaña `Parámetros del despacho`: dos tarjetas con rango, valor vigente y
 * efecto, guardadas juntas con su autor y hora (`E09-REQ-19`..`21`). Los
 * valores se leen en cada operación del backend, así que aquí solo se capturan.
 */
export function DispatchSettingsPanel(props: DispatchSettingsPanelProps) {
  const { settings, loading, failed, unsavedWarning, onDirtyChange, onStrip } = props;

  const [values, setValues] = useState<ParamValues>(() => valuesFromSettings(settings));
  const [initialValues, setInitialValues] = useState<ParamValues>(() =>
    valuesFromSettings(settings),
  );
  const [fieldErrors, setFieldErrors] = useState<ParamErrors>({});
  const [saving, setSaving] = useState(false);

  // Guarda síncrona: un doble clic no puede mandar dos `PUT`.
  const inFlightRef = useRef(false);
  // Una respuesta que llega después de cambiar de pestaña no escribe la franja
  // de la pestaña que el usuario tiene ahora delante.
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // La respuesta del guardado y la recarga de la página reemplazan el objeto de
  // los parámetros: el formulario vuelve a partir de los valores vigentes.
  useEffect(() => {
    const next = valuesFromSettings(settings);
    setValues(next);
    setInitialValues(next);
    setFieldErrors({});
  }, [settings]);

  const dirty =
    !sameMinutes(values.stopServiceMinutes, initialValues.stopServiceMinutes) ||
    !sameMinutes(values.dispatchReservationMinutes, initialValues.dispatchReservationMinutes);

  useEffect(() => {
    onDirtyChange(dirty);
  }, [dirty, onDirtyChange]);

  const noData = loading || failed || settings === null;

  const changeValue = (key: ParamKey, value: string) => {
    setValues((prev) => ({ ...prev, [key]: value }));
    // La franja del guardado anterior ya no describe lo que hay en pantalla.
    onStrip(null);
    // Teclear limpia la marca del campo: el aviso ya no aplica al valor nuevo.
    setFieldErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const discard = () => {
    setValues(initialValues);
    setFieldErrors({});
    // Descartar deja el formulario como recién cargado; la franja anterior
    // hablaba de otro estado.
    onStrip(null);
  };

  /** El `400` del servidor se lee campo por campo, como en las listas. */
  const handleWriteError = (err: unknown) => {
    if (err instanceof ApiError) {
      if (err.code === ERROR_CODES.VALIDATION_ERROR && err.fields) {
        const next: ParamErrors = {};
        for (const [path, messages] of Object.entries(err.fields)) {
          const key = path.split('.').pop() ?? path;
          const first = messages[0];
          if (!first) continue;
          if (key === 'stopServiceMinutes' || key === 'dispatchReservationMinutes') {
            next[key] = next[key] ?? first;
          }
        }
        setFieldErrors(next);
        const firstMessage = CARDS.map((card) => next[card.key]).find(Boolean);
        onStrip({
          kind: 'danger',
          text: firstMessage ?? 'No se guardaron los parámetros: revisa los campos marcados.',
        });
        return;
      }
      onStrip({ kind: 'danger', text: err.message });
      return;
    }
    onStrip({ kind: 'danger', text: 'No se guardó: el servicio no respondió.' });
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (inFlightRef.current || noData || saving) return;

    // La franja anterior no sobrevive al envío: tampoco cuando la validación en
    // línea lo detiene antes de salir a la red.
    onStrip(null);

    const nextErrors: ParamErrors = {};
    for (const card of CARDS) {
      const error = minutesError(values[card.key], card.subject, card.missing);
      if (error) nextErrors[card.key] = error;
    }
    if (Object.keys(nextErrors).length > 0) {
      // Un valor fuera de rango o no entero no se envía: se marca bajo el campo.
      setFieldErrors(nextErrors);
      return;
    }

    inFlightRef.current = true;
    setSaving(true);
    setFieldErrors({});

    try {
      const saved = await api.updateDispatchSettings({
        stopServiceMinutes: Number(values.stopServiceMinutes.trim()),
        dispatchReservationMinutes: Number(values.dispatchReservationMinutes.trim()),
      });
      // Cambiar de pestaña a mitad del guardado desmonta el formulario: la
      // respuesta tardía no puede escribir la franja de otra pestaña.
      if (!mountedRef.current) return;
      props.onSaved(saved);
      onStrip({
        kind: 'ok',
        text: `Parámetros del despacho guardados: ${saved.stopServiceMinutes} minutos de servicio por parada y ${saved.dispatchReservationMinutes} de reserva.`,
      });
    } catch (err) {
      if (!mountedRef.current) return;
      handleWriteError(err);
    } finally {
      inFlightRef.current = false;
      if (mountedRef.current) setSaving(false);
    }
  };

  return (
    <div className="rounded-[12px] border border-[var(--border)] bg-[var(--card)]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] px-4 py-2.5">
        <h3 className="m-0 text-[16px] font-bold">Parámetros del despacho</h3>
        <span className="text-[12.5px] text-[var(--ink-muted)]">
          {failed
            ? 'Sin datos: no se pudieron cargar.'
            : loading
              ? 'Cargando…'
              : 'rigen el próximo viaje que se guarde'}
        </span>
      </div>

      <form onSubmit={handleSubmit} noValidate>
        <div className="grid gap-3.5 p-4 sm:grid-cols-2">
          {CARDS.map((card) => {
            const inputId = `params-${card.key}`;
            const rangeId = `${inputId}-range`;
            const hintId = `${inputId}-hint`;
            const errorId = `${inputId}-error`;
            const error = fieldErrors[card.key];
            const current = settings ? `${settings[card.key]} min` : '—';
            return (
              <div
                key={card.key}
                className="rounded-[12px] border border-[var(--border)] px-4 py-3.5"
              >
                <h4 className="m-0 text-[15px] font-bold">
                  <label htmlFor={inputId}>
                    {card.title}
                    {' *'}
                  </label>
                </h4>
                <p
                  id={rangeId}
                  className="tnum mt-0.5 mb-3 text-[12px] text-[var(--ink-muted)]"
                >
                  De 1 a 240 minutos · vigente {current}
                </p>
                <div className="flex items-center gap-2">
                  <input
                    id={inputId}
                    type="text"
                    inputMode="numeric"
                    value={values[card.key]}
                    onChange={(event) => changeValue(card.key, event.target.value)}
                    disabled={noData}
                    readOnly={saving}
                    aria-required
                    aria-invalid={error ? true : undefined}
                    aria-describedby={
                      error ? `${rangeId} ${hintId} ${errorId}` : `${rangeId} ${hintId}`
                    }
                    className={`tnum min-h-[36px] w-24 rounded-[8px] border px-2.5 text-right font-mono text-[13.5px] text-[var(--ink)] ${
                      error
                        ? 'border-2 border-[var(--danger-fg)] bg-[var(--danger-bg)]'
                        : 'border-[var(--border)] bg-[var(--card)]'
                    } disabled:opacity-60`}
                  />
                  <span className="text-[12px] text-[var(--ink-muted)]">min</span>
                </div>
                <p id={hintId} className="mt-2.5 mb-0 text-[12px] text-[var(--ink-muted)]">
                  {card.hint}
                </p>
                {error && (
                  <p
                    id={errorId}
                    role="alert"
                    className="mt-2 mb-0 border-l-[3px] border-[var(--danger-fg)] pl-2 text-[12px] font-semibold text-[var(--danger-fg)]"
                  >
                    {error}
                  </p>
                )}
              </div>
            );
          })}
        </div>

        {unsavedWarning && (
          <div
            role="status"
            className="mx-4 mb-3 rounded-[8px] border border-[var(--border)] bg-[var(--warn-bg)] px-3 py-2 text-[12.5px] text-[var(--warn-fg)]"
          >
            Cambios sin guardar. Pulsa otra vez la pestaña para descartarlos.
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border)] px-4 py-2.5">
          <span className="tnum mr-auto text-[12px] text-[var(--ink-muted)]">
            Último cambio:{' '}
            {settings
              ? formatLastChange(settings.updatedByName, settings.updatedAt, APP_TIMEZONE)
              : '—'}
          </span>
          <button
            type="button"
            onClick={discard}
            disabled={saving}
            className="gk-focus min-h-[34px] cursor-pointer rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3 text-[12.5px] font-semibold text-[var(--ink)] disabled:opacity-60"
          >
            Descartar
          </button>
          <button
            type="submit"
            disabled={noData || saving}
            className="gk-focus min-h-[36px] cursor-pointer rounded-[8px] border-0 bg-[var(--primary)] px-3.5 text-[13px] font-semibold text-[var(--primary-fg)] disabled:opacity-60"
          >
            {saving ? 'Guardando…' : 'Guardar parámetros'}
          </button>
        </div>
      </form>
    </div>
  );
}
