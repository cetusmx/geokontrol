import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  ERROR_CODES,
  type AdminTrackingSettings,
  type DeviceGatePhase,
} from '@geokontrol/core';
import { ApiError, api } from '../../lib/api.js';
import { APP_TIMEZONE, formatLastChange } from '../../lib/datetime.js';
import type { CatalogStrip } from './CatalogListPanel.js';

type ParamKey =
  | 'corridorWidthM'
  | 'stopRadiusM'
  | 'corralonExpectedArrival'
  | 'corralonToleranceMinutes'
  | 'verdictMinCoverage'
  | 'verdictReconciliationHours'
  | 'deviceCityRadiusKm'
  | 'deviceGatePhase';

type ParamValues = Record<ParamKey, string>;
type ParamErrors = Partial<Record<ParamKey, string>>;

interface ParamCard {
  key: ParamKey;
  title: string;
  /** Sujeto de los mensajes: «El ancho del corredor debe estar entre 100 y 5000». */
  subject: string;
  /** Mensaje del campo vacío: «Ingresa el ancho del corredor.». */
  missing: string;
  /** Rango del `CHECK`, tal como se pinta bajo el título. */
  range: string;
  /** Sufijo del campo; `null` en la hora, que ya trae su formato. */
  unit: string | null;
  /** Efecto del parámetro: qué cambia al guardarlo. */
  hint: string;
  kind: 'int' | 'hour' | 'coverage' | 'gate';
  min?: number;
  max?: number;
}

/**
 * Los seis parámetros de `AD-39`, en el mismo orden en que los nombra el
 * contrato: corredor, parada, hora y tolerancia del corralón, cobertura mínima
 * y ventana de reconciliación. Los rangos son los `CHECK` de la base, que son
 * la autoridad; Zod los repite en la API y aquí solo se adelanta el aviso.
 */
const CARDS: ParamCard[] = [
  {
    key: 'corridorWidthM',
    title: 'Ancho del corredor',
    subject: 'El ancho del corredor',
    missing: 'Ingresa el ancho del corredor.',
    range: 'De 100 a 5000 m',
    unit: 'm',
    hint: 'Distancia a la ruta planeada a partir de la cual un punto queda fuera del corredor.',
    kind: 'int',
    min: 100,
    max: 5000,
  },
  {
    key: 'stopRadiusM',
    title: 'Radio de parada',
    subject: 'El radio de parada',
    missing: 'Ingresa el radio de parada.',
    range: 'De 20 a 1000 m',
    unit: 'm',
    hint: 'Radio del pin de una parada para registrar su evidencia de arribo.',
    kind: 'int',
    min: 20,
    max: 1000,
  },
  {
    key: 'corralonExpectedArrival',
    title: 'Hora de cierre de jornada y hora esperada del corralón',
    subject: 'La hora de cierre de jornada (hora esperada del corralón)',
    missing: 'Ingresa la hora de cierre de jornada.',
    range: 'HH:MM, de 00:00 a 23:59',
    unit: null,
    hint: 'Hora local a la que cierra la jornada y la unidad debería estar de vuelta en el patio.',
    kind: 'hour',
  },
  {
    key: 'corralonToleranceMinutes',
    title: 'Tolerancia del corralón',
    subject: 'La tolerancia del corralón',
    missing: 'Ingresa la tolerancia del corralón.',
    range: 'De 0 a 720 min',
    unit: 'min',
    hint: 'Margen sobre la hora esperada antes de abrir «corralón fuera de hora».',
    kind: 'int',
    min: 0,
    max: 720,
  },
  {
    key: 'verdictMinCoverage',
    title: 'Cobertura mínima del viaje',
    subject: 'La cobertura mínima',
    missing: 'Ingresa la cobertura mínima.',
    range: 'De 0.0001 a 1',
    unit: null,
    hint: 'Celdas de 10 min con telemetría que un viaje necesita para juzgarse completo. Por debajo de 0.0001 la base la guarda como 0.',
    kind: 'coverage',
  },
  {
    key: 'verdictReconciliationHours',
    title: 'Ventana de reconciliación',
    subject: 'La ventana de reconciliación',
    missing: 'Ingresa la ventana de reconciliación.',
    range: 'De 1 a 720 h',
    unit: 'h',
    hint: 'Plazo para recalcular un veredicto con telemetría atrasada antes de congelarlo.',
    kind: 'int',
    min: 1,
    max: 720,
  },
  {
    key: 'deviceCityRadiusKm',
    title: 'Radio de ciudad para verificación',
    subject: 'El radio de ciudad',
    missing: 'Ingresa el radio de ciudad.',
    range: 'De 1 a 1000 km',
    unit: 'km',
    hint: 'Radio configurable alrededor del centro de distribución para el paso 2 de la verificación en sitio. No crea una geocerca de ciudad.',
    kind: 'int',
    min: 1,
    max: 1000,
  },
  {
    key: 'deviceGatePhase',
    title: 'Fase de la puerta',
    subject: 'La fase de la puerta',
    missing: 'Selecciona la fase de la puerta.',
    range: 'Fase 1 o Fase 2+',
    unit: null,
    hint: 'Fase vigente de la puerta entre fases. La Fase 2+ queda deshabilitada hasta cerrar OQ-E07-2.',
    kind: 'gate',
  },
];

const EMPTY_VALUES: ParamValues = {
  corridorWidthM: '',
  stopRadiusM: '',
  corralonExpectedArrival: '',
  corralonToleranceMinutes: '',
  verdictMinCoverage: '',
  verdictReconciliationHours: '',
  deviceCityRadiusKm: '',
  deviceGatePhase: 'fase_1',
};

function valuesFromSettings(settings: AdminTrackingSettings | null): ParamValues {
  if (!settings) return { ...EMPTY_VALUES };
  return {
    corridorWidthM: String(settings.corridorWidthM),
    stopRadiusM: String(settings.stopRadiusM),
    corralonExpectedArrival: settings.corralonExpectedArrival,
    corralonToleranceMinutes: String(settings.corralonToleranceMinutes),
    verdictMinCoverage: String(settings.verdictMinCoverage),
    verdictReconciliationHours: String(settings.verdictReconciliationHours),
    deviceCityRadiusKm: String(settings.deviceCityRadiusKm ?? 100),
    deviceGatePhase: settings.deviceGatePhase ?? 'fase_1',
  };
}

/** `0,95` y `0.95` son el mismo umbral: la cobertura acepta la coma local. */
function parseCoverage(raw: string): number {
  return Number(raw.trim().replace(',', '.'));
}

/** Valida en línea antes de enviar; el `400` del servidor queda de respaldo. */
function fieldError(card: ParamCard, raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed === '') return card.missing;

  if (card.kind === 'hour') {
    return /^([01]\d|2[0-3]):[0-5]\d$/.test(trimmed)
      ? null
      : `${card.subject} debe tener formato HH:MM, de 00:00 a 23:59.`;
  }

  if (card.kind === 'gate') {
    return trimmed === 'fase_1' || trimmed === 'fase_2_plus'
      ? null
      : `${card.subject} debe ser fase_1 o fase_2_plus.`;
  }

  if (card.kind === 'coverage') {
    const value = parseCoverage(trimmed);
    // El mínimo es `0.0001`: por debajo, `NUMERIC(5,4)` la guarda como 0 y el
    // veredicto la lee como 0,80 (`REQ-03`).
    return Number.isFinite(value) && value >= 0.0001 && value <= 1
      ? null
      : `${card.subject} debe estar entre 0.0001 y 1.`;
  }

  if (!/^\d+$/.test(trimmed)) {
    return `${card.subject} debe ser un número entero.`;
  }
  const value = Number(trimmed);
  if (!Number.isInteger(value) || value < (card.min ?? 0) || value > (card.max ?? 0)) {
    return `${card.subject} debe estar entre ${card.min} y ${card.max}.`;
  }
  return null;
}

/**
 * ` 20` y `020` escriben el mismo minuto que `20`: se comparan los números y no
 * el texto, así no hay cambios falsos.
 */
function sameValue(left: string, right: string): boolean {
  const leftTrimmed = left.trim();
  const rightTrimmed = right.trim();
  if (/^\d+$/.test(leftTrimmed) && /^\d+$/.test(rightTrimmed)) {
    return Number(leftTrimmed) === Number(rightTrimmed);
  }
  return leftTrimmed === rightTrimmed;
}

export interface TrackingSettingsPanelProps {
  settings: AdminTrackingSettings | null;
  loading: boolean;
  /** La carga inicial falló: no hay valores vigentes que mostrar ni editar. */
  failed: boolean;
  onStrip: (strip: CatalogStrip | null) => void;
  onSaved: (settings: AdminTrackingSettings) => void;
}

/**
 * Tarjeta de los seis parámetros del seguimiento (`REQ-03`, `AD-39`), calcada
 * de `DispatchSettingsPanel`: rango, valor vigente, efecto y error por campo.
 *
 * Dos diferencias deliberadas: no hay estado «cambios sin guardar» porque la
 * pantalla de empresa no tiene pestañas, y el pie dice «sin cambios desde la
 * instalación» cuando autor y hora son nulos —una fila sembrada por migración
 * no debe fingir que alguien la firmó—.
 */
export function TrackingSettingsPanel(props: TrackingSettingsPanelProps) {
  const { settings, loading, failed, onStrip } = props;

  const [values, setValues] = useState<ParamValues>(() => valuesFromSettings(settings));
  const [initialValues, setInitialValues] = useState<ParamValues>(() =>
    valuesFromSettings(settings),
  );
  const [fieldErrors, setFieldErrors] = useState<ParamErrors>({});
  const [saving, setSaving] = useState(false);

  // Guarda síncrona: un doble clic no puede mandar dos `PUT`.
  const inFlightRef = useRef(false);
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

  const noData = loading || failed || settings === null;

  const changeValue = (key: ParamKey, value: string) => {
    setValues((prev) => ({ ...prev, [key]: value }));
    // El aviso del guardado anterior ya no describe lo que hay en pantalla.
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
          if (CARDS.some((card) => card.key === key)) {
            next[key as ParamKey] = next[key as ParamKey] ?? first;
          }
        }
        setFieldErrors(next);
        const firstMessage = CARDS.map((card) => next[card.key]).find(Boolean);
        onStrip({
          kind: 'danger',
          text:
            firstMessage ?? 'No se guardaron los parámetros: revisa los campos marcados.',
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

    onStrip(null);

    const nextErrors: ParamErrors = {};
    for (const card of CARDS) {
      const error = fieldError(card, values[card.key]);
      if (error) nextErrors[card.key] = error;
    }
    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      return;
    }

    inFlightRef.current = true;
    setSaving(true);
    setFieldErrors({});

    try {
      const saved = await api.updateTrackingSettings({
        corridorWidthM: Number(values.corridorWidthM.trim()),
        stopRadiusM: Number(values.stopRadiusM.trim()),
        corralonExpectedArrival: values.corralonExpectedArrival.trim(),
        corralonToleranceMinutes: Number(values.corralonToleranceMinutes.trim()),
        verdictMinCoverage: parseCoverage(values.verdictMinCoverage),
        verdictReconciliationHours: Number(values.verdictReconciliationHours.trim()),
        deviceCityRadiusKm: Number(values.deviceCityRadiusKm.trim()),
        deviceGatePhase: values.deviceGatePhase.trim() as DeviceGatePhase,
      });
      if (!mountedRef.current) return;
      props.onSaved(saved);
      onStrip({
        kind: 'ok',
        text: `Parámetros del seguimiento guardados: corredor de ${saved.corridorWidthM} m, corralón ${saved.corralonExpectedArrival} ± ${saved.corralonToleranceMinutes} min y cobertura mínima ${saved.verdictMinCoverage}.`,
      });
    } catch (err) {
      if (!mountedRef.current) return;
      handleWriteError(err);
    } finally {
      inFlightRef.current = false;
      if (mountedRef.current) setSaving(false);
    }
  };

  const dirty = CARDS.some((card) => !sameValue(values[card.key], initialValues[card.key]));

  // Con autor y hora nulos la fila la sembró la instalación: no se inventa un
  // usuario ni una fecha para el pie (`REQ-03`).
  const lastChange =
    settings && (settings.updatedAt !== null || settings.updatedByName !== null)
      ? formatLastChange(settings.updatedByName, settings.updatedAt, APP_TIMEZONE)
      : 'sin cambios desde la instalación';

  return (
    <div className="rounded-[12px] border border-[var(--border)] bg-[var(--card)]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] px-4 py-2.5">
        <h3 className="m-0 text-[16px] font-bold">Parámetros del seguimiento</h3>
        <span className="text-[12.5px] text-[var(--ink-muted)]">
          {failed
            ? 'Sin datos: no se pudieron cargar.'
            : loading
              ? 'Cargando…'
              : 'rigen el próximo cierre y el próximo veredicto'}
        </span>
      </div>

      <form onSubmit={handleSubmit} noValidate>
        <div className="grid gap-3.5 p-4 sm:grid-cols-2 lg:grid-cols-3">
          {CARDS.map((card) => {
            const inputId = `tracking-${card.key}`;
            const rangeId = `${inputId}-range`;
            const hintId = `${inputId}-hint`;
            const errorId = `${inputId}-error`;
            const error = fieldErrors[card.key];
            const current = settings ? `${settings[card.key]}${card.unit ? ` ${card.unit}` : ''}` : '—';
            return (
              <div key={card.key} className="rounded-[12px] border border-[var(--border)] px-4 py-3.5">
                <h4 className="m-0 text-[15px] font-bold">
                  <label htmlFor={inputId}>
                    {card.title}
                    {' *'}
                  </label>
                </h4>
                <p id={rangeId} className="tnum mt-0.5 mb-3 text-[12px] text-[var(--ink-muted)]">
                  {card.range} · vigente {current}
                </p>
                <div className="flex items-center gap-2">
                  {card.kind === 'gate' ? (
                    <select
                      id={inputId}
                      value={values[card.key]}
                      onChange={(event) => changeValue(card.key, event.target.value)}
                      disabled={noData}
                      aria-required
                      aria-invalid={error ? true : undefined}
                      aria-describedby={
                        error ? `${rangeId} ${hintId} ${errorId}` : `${rangeId} ${hintId}`
                      }
                      className={`min-h-[36px] rounded-[8px] border px-2.5 text-[13px] text-[var(--ink)] ${
                        error
                          ? 'border-2 border-[var(--danger-fg)] bg-[var(--danger-bg)]'
                          : 'border-[var(--border)] bg-[var(--card)]'
                      } disabled:opacity-60`}
                    >
                      <option value="fase_1">Fase 1</option>
                      <option value="fase_2_plus" disabled>
                        Fase 2+ (no disponible)
                      </option>
                    </select>
                  ) : (
                    <input
                      id={inputId}
                      type="text"
                      inputMode={card.kind === 'hour' ? 'numeric' : 'decimal'}
                      value={values[card.key]}
                      onChange={(event) => changeValue(card.key, event.target.value)}
                      disabled={noData}
                      readOnly={saving}
                      aria-required
                      aria-invalid={error ? true : undefined}
                      aria-describedby={
                        error ? `${rangeId} ${hintId} ${errorId}` : `${rangeId} ${hintId}`
                      }
                      className={`tnum min-h-[36px] w-28 rounded-[8px] border px-2.5 text-right font-mono text-[13.5px] text-[var(--ink)] ${
                        error
                          ? 'border-2 border-[var(--danger-fg)] bg-[var(--danger-bg)]'
                          : 'border-[var(--border)] bg-[var(--card)]'
                      } disabled:opacity-60`}
                    />
                  )}
                  {card.unit && (
                    <span className="text-[12px] text-[var(--ink-muted)]">{card.unit}</span>
                  )}
                </div>
                <p id={hintId} className="mt-2.5 mb-0 text-[12px] text-[var(--ink-muted)]">
                  {card.hint}
                </p>
                {card.kind === 'gate' && (
                  <p className="mt-1.5 mb-0 rounded-[6px] bg-[var(--warn-bg)] px-2 py-1 text-[11.5px] text-[var(--warn-fg)]">
                    La opción Fase 2+ está deshabilitada con nota visible hasta cerrar OQ-E07-2.
                  </p>
                )}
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

        <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border)] px-4 py-2.5">
          <span className="tnum mr-auto text-[12px] text-[var(--ink-muted)]">
            Último cambio: {lastChange}
          </span>
          <button
            type="button"
            onClick={discard}
            disabled={saving || !dirty}
            className="gk-focus min-h-[34px] cursor-pointer rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3 text-[12.5px] font-semibold text-[var(--ink)] disabled:opacity-60"
          >
            Descartar
          </button>
          <button
            type="submit"
            disabled={noData || saving || !dirty}
            className="gk-focus min-h-[36px] cursor-pointer rounded-[8px] border-0 bg-[var(--primary)] px-3.5 text-[13px] font-semibold text-[var(--primary-fg)] disabled:opacity-60"
          >
            {saving ? 'Guardando…' : 'Guardar parámetros'}
          </button>
        </div>
      </form>
    </div>
  );
}
