import { Fragment, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { ERROR_CODES } from '@geokontrol/core';
import {
  ApiError,
  api,
  formatApiError,
  type AdminCatalogEntry,
  type AdminCatalogList,
  type CreateCatalogEntryRequest,
  type UpdateCatalogEntryRequest,
} from '../../lib/api.js';
import { APP_TIMEZONE, formatLastChange } from '../../lib/datetime.js';
import { PinCaptureBlock } from './PinCaptureBlock.js';

export interface CatalogRowView {
  id: string;
  /** Código en unidades, nombre en las demás listas. */
  primary: string;
  /** Placa o teléfono; `null` cuando la lista no tiene columna secundaria. */
  secondary: string | null;
  /** Valores de las columnas extra de la lista, por clave. */
  extra: Record<string, string>;
  isActive: boolean;
  updatedAt: string;
  updatedByName: string | null;
  /** Pin guardado; `null` en las listas sin pin. */
  lat: number | null;
  lng: number | null;
  /** Minutos de carga del almacén; `null` en las demás listas. */
  loadingMinutes: number | null;
}

export interface CatalogFormField {
  name:
    | 'code'
    | 'plate'
    | 'fullName'
    | 'phone'
    | 'name'
    | 'loadingMinutes'
    | 'fuelReferenceL100km'
    | 'lat'
    | 'lng';
  label: string;
  required: boolean;
  optional?: boolean;
  hint?: string;
  maxLength: number;
  mono?: boolean;
  placeholder?: string;
  /** `number` captura cifras; `decimal` admite punto decimal; `pin` delega en el bloque de pin. */
  kind?: 'text' | 'number' | 'decimal' | 'pin';
  min?: number;
  max?: number;
}

export interface CatalogExtraColumn {
  key: string;
  header: string;
  mono?: boolean;
  render?: (row: CatalogRowView) => ReactNode;
}

export type CatalogAfterSaveResult =
  | { ok: true; stripText: string }
  | { ok: false; fieldErrors?: Record<string, string>; stripText: string };

export interface CatalogListSpec {
  list: AdminCatalogList;
  title: string;
  singular: string;
  /** 'activa' | 'activo': el conteo concuerda en género con la lista. */
  activeWord: string;
  /** 'unidades', 'operadores'… para el vacío y la barra. */
  countNoun: string;
  primaryColumn: string;
  secondaryColumn: string | null;
  /** Columnas adicionales de la lista, después de la secundaria. */
  extraColumns?: CatalogExtraColumn[];
  primaryMono: boolean;
  secondaryMono: boolean;
  newLabel: string;
  createTitle: string;
  editTitle: string;
  saveLabel: string;
  formHint: string;
  validationMessage: string;
  genericErrorMessage: string;
  /** Franja del bloque de pin: `Pin de la gasolinera` o `Pin del almacén`. */
  pinLabel?: string;
  /** Letra del pin en el mapa de respaldo. */
  pinLetter?: string;
  /** Instrucción del bloque de pin, propia de cada lista. */
  pinHint?: string;
  empty: {
    title: string;
    consequence: string;
    action: string;
  };
  fields: CatalogFormField[];
  rows: CatalogRowView[];
  toValues: (row: CatalogRowView) => Record<string, string>;
  createBody: (values: Record<string, string>) => CreateCatalogEntryRequest;
  updateBody: (values: Record<string, string>) => UpdateCatalogEntryRequest;
  createdMessage: (name: string, entry: AdminCatalogEntry) => string;
  updatedMessage: (name: string, entry: AdminCatalogEntry) => string;
  deactivatedMessage: (name: string) => string;
  reactivatedMessage: (name: string) => string;
  duplicateMessage: (value: string) => string;
  /** Campos que forman el `PATCH` de la lista; vacío/undefined = todos los campos. */
  primaryFields?: CatalogFormField['name'][];
  /** Validación local opcional antes de cualquier escritura (no envía nada si falla). */
  validate?: (values: Record<string, string>) => {
    fieldErrors: Record<string, string>;
    message: string;
  } | null;
  /**
   * Segunda escritura de una lista (por ejemplo, la referencia de E04):
   * recibe la entrada ya guardada y puede dejar el formulario abierto si falla.
   */
  afterSave?: (input: {
    mode: 'create' | 'edit';
    entry: AdminCatalogEntry | null;
    entryId: string;
    values: Record<string, string>;
    initialValues: Record<string, string>;
  }) => Promise<CatalogAfterSaveResult>;
  /** Línea adicional de auditoría en la cabecera del formulario. */
  formHeaderNote?: (mode: 'create' | 'edit', row: CatalogRowView | null) => string | null;
}

export interface CatalogStrip {
  kind: 'ok' | 'danger';
  text: string;
}

export interface CatalogListPanelProps {
  spec: CatalogListSpec;
  loading: boolean;
  /** La carga inicial falló y no hay datos que mostrar. */
  failed: boolean;
  /** Segundo clic pedido al cambiar de pestaña con cambios sin guardar. */
  unsavedWarning: boolean;
  onDirtyChange: (dirty: boolean) => void;
  onStrip: (strip: CatalogStrip | null) => void;
  onEntryCreated: (entry: AdminCatalogEntry) => void;
  onEntryUpdated: (entry: AdminCatalogEntry) => void;
}

type FormMode = 'create' | 'edit';

function entryName(entry: AdminCatalogEntry): string {
  if ('code' in entry) return entry.code;
  if ('fullName' in entry) return entry.fullName;
  return entry.name;
}

function countLabel(count: number, word: string): string {
  return `${count} ${count === 1 ? word : `${word}s`}`;
}

function strippingEmpty(value: string): boolean {
  return value.trim().length === 0;
}

/**
 * Tabla genérica de una lista del catálogo: alta en línea, edición en
 * `detail-drawer`, baja lógica y último cambio (E09-REQ-01..12, 26). La forma
 * de cada lista la parametriza la página para no repetir el formulario.
 */
export function CatalogListPanel(props: CatalogListPanelProps) {
  const { spec, loading, failed, unsavedWarning, onDirtyChange, onStrip } = props;

  const [formMode, setFormMode] = useState<FormMode | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [initialValues, setInitialValues] = useState<Record<string, string>>({});
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [pendingAfterSave, setPendingAfterSave] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const triggerRef = useRef<HTMLElement | null>(null);
  const firstFieldRef = useRef<HTMLInputElement | null>(null);
  // Guarda síncrona: un doble clic no puede crear dos filas (los ayudantes no
  // tienen índice único, así que el botón deshabilitado no basta).
  const inFlightRef = useRef(false);
  // Identifica el formulario abierto: una respuesta de un formulario anterior
  // no puede cerrar el que el usuario tiene delante.
  const formTokenRef = useRef(0);

  const totals = {
    total: spec.rows.length,
    active: spec.rows.filter((row) => row.isActive).length,
    inactive: spec.rows.filter((row) => !row.isActive).length,
  };

  const dirty =
    formMode !== null &&
    (pendingAfterSave ||
      Object.keys(initialValues).some(
        (key) => (values[key] ?? '') !== (initialValues[key] ?? ''),
      ));

  useEffect(() => {
    onDirtyChange(dirty);
  }, [dirty, onDirtyChange]);

  // Al cerrar el formulario el foco vuelve al disparador (Escape incluido).
  useEffect(() => {
    if (formMode === null && triggerRef.current) {
      triggerRef.current.focus();
      triggerRef.current = null;
    }
  }, [formMode]);

  useEffect(() => {
    if (formMode !== null) firstFieldRef.current?.focus();
  }, [formMode, editingId]);

  const openCreate = (trigger: HTMLElement | null) => {
    triggerRef.current = trigger;
    formTokenRef.current += 1;
    setPendingAfterSave(false);
    const blank = Object.fromEntries(spec.fields.map((field) => [field.name, ''])) as Record<
      string,
      string
    >;
    // El bloque de pin captura las dos coordenadas: `lng` no es un campo propio
    // de la rejilla, pero entra a los valores para que la guardia de cambios lo
    // vea igual que la latitud.
    if (spec.fields.some((field) => field.kind === 'pin')) blank.lng = '';
    setValues(blank);
    setInitialValues(blank);
    setFieldErrors({});
    setEditingId(null);
    setFormMode('create');
  };

  const openEdit = (row: CatalogRowView, trigger: HTMLElement | null) => {
    triggerRef.current = trigger;
    formTokenRef.current += 1;
    setPendingAfterSave(false);
    const next = spec.toValues(row);
    setValues(next);
    setInitialValues(next);
    setFieldErrors({});
    setEditingId(row.id);
    setFormMode('edit');
  };

  const closeForm = () => {
    formTokenRef.current += 1;
    setFormMode(null);
    setEditingId(null);
    setFieldErrors({});
    setSaving(false);
    setPendingAfterSave(false);
  };

  const handleWriteError = (err: unknown, options: { markFields?: boolean } = {}) => {
    const markFields = options.markFields !== false;
    if (!(err instanceof ApiError)) {
      onStrip({ kind: 'danger', text: 'No se guardó: el servicio no respondió.' });
      return;
    }

    if (err.code === ERROR_CODES.UNIT_CODE_TAKEN) {
      const message =
        err.fields?.code?.[0] ??
        spec.duplicateMessage((values.code ?? '').trim());
      if (markFields) setFieldErrors({ code: message });
      onStrip({ kind: 'danger', text: message });
      return;
    }

    if (err.code === ERROR_CODES.VALIDATION_ERROR && err.fields) {
      const next: Record<string, string> = {};
      for (const [path, messages] of Object.entries(err.fields)) {
        const key = path.split('.').pop() ?? path;
        const first = messages[0];
        if (!first) continue;
        // `lat`/`lng` no tienen campo propio: el bloque de pin muestra el
        // mensaje de la coordenada bajo el bloque como error del pin.
        const target = key === 'lat' || key === 'lng' ? 'pin' : key;
        next[target] = next[target] ?? first;
      }
      if (markFields) setFieldErrors(next);
      // El pin habla por su propio campo: la franja repite lo que dijo la API
      // (`Falta el pin: marca el punto en el mapa.`) y el formulario sigue
      // abierto con el nombre capturado (E09-REQ-14).
      onStrip({
        kind: 'danger',
        text: next.pin ?? spec.validationMessage,
      });
      return;
    }

    onStrip({ kind: 'danger', text: formatApiError(err, spec.genericErrorMessage) });
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (inFlightRef.current || formMode === null) return;

    if (spec.validate) {
      const validation = spec.validate(values);
      if (validation) {
        setFieldErrors(validation.fieldErrors);
        onStrip({ kind: 'danger', text: validation.message });
        return;
      }
    }

    const token = formTokenRef.current;
    inFlightRef.current = true;
    setSaving(true);
    setFieldErrors({});
    onStrip(null);

    try {
      let savedEntry: AdminCatalogEntry | null = null;
      let stripText = '';
      const editingRow =
        formMode === 'edit' && editingId
          ? (spec.rows.find((row) => row.id === editingId) ?? null)
          : null;
      if (formMode === 'create') {
        const entry = await api.createCatalogEntry(spec.list, spec.createBody(values));
        savedEntry = entry;
        props.onEntryCreated(entry);
        stripText = spec.createdMessage(entryName(entry), entry);
      } else if (editingId) {
        const primaryChanged =
          spec.primaryFields === undefined ||
          spec.primaryFields.some(
            (name) => (values[name] ?? '') !== (initialValues[name] ?? ''),
          );
        if (primaryChanged) {
          const entry = await api.updateCatalogEntry(
            spec.list,
            editingId,
            spec.updateBody(values),
          );
          savedEntry = entry;
          props.onEntryUpdated(entry);
          stripText = spec.updatedMessage(entryName(entry), entry);
          if (spec.primaryFields) {
            setInitialValues((previous) => {
              const next = { ...previous };
              for (const name of spec.primaryFields ?? []) {
                next[name] = values[name] ?? '';
              }
              return next;
            });
          }
        }
      }

      if (spec.afterSave) {
        const entryId = savedEntry?.id ?? editingId;
        if (entryId) {
          const result = await spec.afterSave({
            mode: formMode,
            entry: savedEntry,
            entryId,
            values,
            initialValues,
          });
          if (!result.ok) {
            if (formTokenRef.current === token) {
              // En alta la unidad ya quedó guardada: el formulario sigue abierto
              // sobre ella para reintentar sólo la escritura que falló.
              if (formMode === 'create' && savedEntry) {
                setFormMode('edit');
                setEditingId(savedEntry.id);
                setInitialValues({ ...values });
              }
              setPendingAfterSave(true);
              setFieldErrors(result.fieldErrors ?? {});
              onStrip({ kind: 'danger', text: result.stripText });
            }
            return;
          }
          setPendingAfterSave(false);
          stripText = result.stripText || stripText;
        }
      }

      if (!savedEntry && formMode === 'edit' && strippingEmpty(stripText)) {
        stripText = spec.updatedMessage(
          editingRow?.primary ?? values.code ?? '',
          editingRow as unknown as AdminCatalogEntry,
        );
      }

      onStrip({ kind: 'ok', text: stripText });
      // Si el formulario cambió mientras la petición volaba (Escape, otra fila),
      // no se cierra el que el usuario tiene abierto ahora.
      if (formTokenRef.current === token) {
        setFormMode(null);
        setEditingId(null);
        setPendingAfterSave(false);
      }
    } catch (err) {
      if (formTokenRef.current === token) {
        handleWriteError(err);
      } else {
        handleWriteError(err, { markFields: false });
      }
    } finally {
      inFlightRef.current = false;
      setSaving(false);
    }
  };

  const handleToggleActive = async (row: CatalogRowView) => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setBusyId(row.id);
    setFieldErrors({});
    onStrip(null);
    try {
      const entry = await api.updateCatalogEntry(spec.list, row.id, {
        isActive: !row.isActive,
      });
      props.onEntryUpdated(entry);
      onStrip({
        kind: 'ok',
        text: row.isActive
          ? spec.deactivatedMessage(row.primary)
          : spec.reactivatedMessage(row.primary),
      });
    } catch (err) {
      // El toggle no tiene campos en pantalla: el error va sólo a la franja.
      handleWriteError(err, { markFields: false });
    } finally {
      inFlightRef.current = false;
      setBusyId(null);
    }
  };

  /**
   * Capturar el pin (clic en el mapa o teclado) limpia el error `fields.pin`:
   * el bloque ya no puede seguir marcado como inválido cuando el punto llegó.
   */
  const changePinCoordinate = (key: 'lat' | 'lng', value: string) => {
    setValues((prev) => ({ ...prev, [key]: value }));
    setFieldErrors((prev) => {
      if (!prev.pin) return prev;
      const next = { ...prev };
      delete next.pin;
      return next;
    });
  };

  const columnCount =
    4 + (spec.secondaryColumn ? 1 : 0) + (spec.extraColumns?.length ?? 0);
  const inputFields = spec.fields.filter((field) => field.kind !== 'pin');
  const pinField = spec.fields.find((field) => field.kind === 'pin') ?? null;
  const formColumns =
    inputFields.length <= 1
      ? 'sm:grid-cols-1'
      : inputFields.length === 2
        ? 'sm:grid-cols-2'
        : 'sm:grid-cols-3';

  const renderForm = (mode: FormMode, row: CatalogRowView | null) => {
    const inputPrefix = `${spec.list}-${mode}`;
    return (
      <div
        className="border-b border-[var(--border)] border-l-4 border-l-[var(--primary)] bg-[var(--surface)] px-4 py-3"
        onKeyDown={(event) => {
          // A mitad del guardado el formulario no se cierra: la respuesta
          // tardía escribiría sus errores en un formulario que ya no existe.
          if (event.key === 'Escape' && !saving) {
            event.preventDefault();
            closeForm();
          }
        }}
      >
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h4 className="m-0 text-[16px] font-bold">
            {mode === 'create' ? spec.createTitle : spec.editTitle}
            {mode === 'edit' && row ? (
              <span className="ml-2 font-mono text-[15px]">{row.primary}</span>
            ) : null}
          </h4>
          <div className="flex flex-col items-end text-right">
            <span className="text-[12px] text-[var(--ink-muted)]">
              {mode === 'edit' && row
                ? `último cambio: ${formatLastChange(row.updatedByName, row.updatedAt, APP_TIMEZONE)}`
                : 'se guardará a tu nombre'}
            </span>
            {spec.formHeaderNote?.(mode, row) && (
              <span className="text-[12px] text-[var(--ink-muted)]">
                {spec.formHeaderNote(mode, row)}
              </span>
            )}
          </div>
        </div>

        <form onSubmit={handleSubmit} noValidate>
          <div className={`grid gap-3 ${formColumns}`}>
            {inputFields.map((field, index) => {
              const inputId = `${inputPrefix}-${field.name}`;
              const error = fieldErrors[field.name];
              const hintId = `${inputId}-hint`;
              const errorId = `${inputId}-error`;
              return (
                <div key={field.name} className="flex flex-col gap-1">
                  <label htmlFor={inputId} className="text-[12px] font-semibold text-[var(--ink)]">
                    {field.label}
                    {field.required ? ' *' : ''}
                    {field.optional ? (
                      <span className="font-normal text-[var(--ink-muted)]"> (opcional)</span>
                    ) : null}
                  </label>
                  <input
                    id={inputId}
                    ref={index === 0 ? firstFieldRef : undefined}
                    type={field.kind === 'number' ? 'number' : 'text'}
                    inputMode={field.kind === 'decimal' ? 'decimal' : undefined}
                    step={field.kind === 'number' ? 1 : undefined}
                    min={field.min}
                    max={field.max}
                    value={values[field.name] ?? ''}
                    onChange={(event) =>
                      setValues((prev) => ({ ...prev, [field.name]: event.target.value }))
                    }
                    readOnly={saving}
                    aria-required={field.required || undefined}
                    aria-invalid={error ? true : undefined}
                    aria-describedby={error ? errorId : field.hint ? hintId : undefined}
                    maxLength={field.kind === 'number' ? undefined : field.maxLength}
                    placeholder={field.placeholder}
                    className={`min-h-[36px] rounded-[8px] border px-2.5 text-[13.5px] text-[var(--ink)] ${
                      field.mono ? 'font-mono' : ''
                    } ${field.kind === 'number' || field.kind === 'decimal' ? 'tnum' : ''} ${
                      error
                        ? 'border-2 border-[var(--danger-fg)] bg-[var(--danger-bg)]'
                        : 'border-[var(--border)] bg-[var(--card)]'
                    }`}
                  />
                  {field.hint && (
                    <p id={hintId} className="m-0 text-[12px] text-[var(--ink-muted)]">
                      {field.hint}
                    </p>
                  )}
                  {error && (
                    <p
                      id={errorId}
                      className="m-0 border-l-[3px] border-[var(--danger-fg)] pl-2 text-[12px] font-semibold text-[var(--danger-fg)]"
                    >
                      {error}
                    </p>
                  )}
                </div>
              );
            })}
          </div>

          {pinField && (
            <div className="mt-3">
              <PinCaptureBlock
                key={`${inputPrefix}-${editingId ?? 'new'}`}
                idPrefix={`${inputPrefix}-pin`}
                pinLabel={spec.pinLabel ?? 'Pin'}
                pinHint={spec.pinHint}
                name={(values.name ?? values.fullName ?? '').trim()}
                letter={spec.pinLetter}
                latValue={values.lat ?? ''}
                lngValue={values.lng ?? ''}
                onLatChange={(value) => changePinCoordinate('lat', value)}
                onLngChange={(value) => changePinCoordinate('lng', value)}
                error={fieldErrors.pin}
                readOnly={saving}
              />
            </div>
          )}

          {unsavedWarning && (
            <div
              role="status"
              className="mt-3 rounded-[8px] border border-[var(--border)] bg-[var(--warn-bg)] px-3 py-2 text-[12.5px] text-[var(--warn-fg)]"
            >
              Cambios sin guardar. Pulsa otra vez la pestaña para descartarlos.
            </div>
          )}

          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[var(--border)] pt-3">
            <span className="mr-auto text-[12px] text-[var(--ink-muted)]">{spec.formHint}</span>
            <button
              type="button"
              onClick={closeForm}
              disabled={saving}
              className="gk-focus min-h-[34px] cursor-pointer rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3 text-[12.5px] font-semibold text-[var(--ink)] disabled:opacity-60"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="gk-focus min-h-[36px] cursor-pointer rounded-[8px] border-0 bg-[var(--primary)] px-3.5 text-[13px] font-semibold text-[var(--primary-fg)] disabled:opacity-60"
            >
              {saving ? 'Guardando…' : spec.saveLabel}
            </button>
          </div>
        </form>
      </div>
    );
  };

  return (
    <div className="rounded-[12px] border border-[var(--border)] bg-[var(--card)]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] px-4 py-2.5">
        <h3 className="m-0 text-[16px] font-bold">{spec.title}</h3>
        <div className="flex flex-wrap items-center gap-3">
          <span className="tnum text-[12.5px] text-[var(--ink-muted)]">
            {failed
              ? 'Sin datos: no se pudieron cargar.'
              : loading
                ? 'Cargando…'
                : totals.total === 0
                  ? `${totals.total} ${spec.countNoun}`
                  : `${countLabel(totals.active, spec.activeWord)} · ${countLabel(
                      totals.inactive,
                      spec.activeWord === 'activa' ? 'inactiva' : 'inactivo',
                    )}`}
          </span>
          <button
            type="button"
            disabled={loading || failed}
            onClick={(event) => openCreate(event.currentTarget)}
            className="gk-focus min-h-[36px] cursor-pointer rounded-[8px] border-0 bg-[var(--primary)] px-3.5 text-[13px] font-semibold text-[var(--primary-fg)] disabled:opacity-60"
          >
            {spec.newLabel}
          </button>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-[var(--border)] bg-[var(--surface)] text-[11px] font-bold uppercase tracking-[0.04em] text-[var(--ink-muted)]">
              <th className="px-4 py-2.5">{spec.primaryColumn}</th>
              {spec.secondaryColumn && <th className="px-4 py-2.5">{spec.secondaryColumn}</th>}
              {(spec.extraColumns ?? []).map((column) => (
                <th key={column.key} className="px-4 py-2.5">
                  {column.header}
                </th>
              ))}
              <th className="px-4 py-2.5">Estado</th>
              <th className="px-4 py-2.5">Último cambio</th>
              <th className="px-4 py-2.5">Acciones</th>
            </tr>
          </thead>
          <tbody>
            {formMode === 'create' && (
              <tr>
                <td colSpan={columnCount} className="p-0">
                  {renderForm('create', null)}
                </td>
              </tr>
            )}

            {!loading &&
              !failed &&
              spec.rows.map((row) => {
                const editing = formMode === 'edit' && editingId === row.id;
                return (
                  <Fragment key={row.id}>
                    <tr
                      tabIndex={0}
                      data-testid={`catalog-row-${row.id}`}
                      onKeyDown={(event) => {
                        // Solo la fila enfocada abre la edición: `Enter` en un
                        // botón de la fila debe activar el botón, no la fila.
                        if (event.key === 'Enter' && event.target === event.currentTarget) {
                          event.preventDefault();
                          openEdit(row, event.currentTarget);
                        }
                      }}
                      className={`border-b border-[var(--border)] text-[13px] last:border-b-0 ${
                        editing
                          ? 'bg-[var(--muted)] shadow-[inset_3px_0_0_var(--primary)]'
                          : row.isActive
                            ? ''
                            : 'bg-[var(--surface)] text-[var(--ink-muted)]'
                      }`}
                    >
                      <td
                        className={`px-4 py-2.5 ${spec.primaryMono ? 'font-mono font-semibold' : ''}`}
                      >
                        {row.primary}
                      </td>
                      {spec.secondaryColumn && (
                        <td
                          className={`px-4 py-2.5 ${spec.secondaryMono ? 'font-mono' : ''} ${
                            row.secondary ? '' : 'text-[var(--ink-muted)]'
                          }`}
                        >
                          {row.secondary ?? '—'}
                        </td>
                      )}
                      {(spec.extraColumns ?? []).map((column) => {
                        const value = row.extra[column.key];
                        return (
                          <td
                            key={column.key}
                            className={`px-4 py-2.5 ${column.mono ? 'tnum font-mono' : ''} ${
                              !column.render && !value ? 'text-[var(--ink-muted)]' : ''
                            }`}
                          >
                            {column.render ? column.render(row) : (value ?? '—')}
                          </td>
                        );
                      })}
                      <td className="px-4 py-2.5">
                        <span
                          className={`inline-block rounded-full px-2.5 py-0.5 text-[11.5px] font-bold ${
                            row.isActive
                              ? 'bg-[var(--ok-bg)] text-[var(--ok-fg)]'
                              : 'border border-dashed border-[var(--border)] bg-[var(--muted)] text-[var(--ink)]'
                          }`}
                        >
                          {row.isActive
                            ? spec.activeWord === 'activa'
                              ? 'Activa'
                              : 'Activo'
                            : spec.activeWord === 'activa'
                              ? 'Inactiva'
                              : 'Inactivo'}
                        </span>
                      </td>
                      <td className="tnum px-4 py-2.5 text-[12.5px] text-[var(--ink-muted)]">
                        {formatLastChange(row.updatedByName, row.updatedAt, APP_TIMEZONE)}
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            onClick={(event) => openEdit(row, event.currentTarget)}
                            className="gk-focus min-h-[30px] cursor-pointer rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 text-[12px] font-semibold text-[var(--ink)]"
                          >
                            Editar
                          </button>
                          {row.isActive ? (
                            <button
                              type="button"
                              disabled={busyId === row.id}
                              onClick={() => void handleToggleActive(row)}
                              className="gk-focus min-h-[30px] cursor-pointer rounded-[8px] border border-[var(--danger-fg)] bg-[var(--danger-bg)] px-2.5 text-[12px] font-semibold text-[var(--danger-fg)] disabled:opacity-60"
                            >
                              Desactivar
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={busyId === row.id}
                              onClick={() => void handleToggleActive(row)}
                              className="gk-focus min-h-[30px] cursor-pointer rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 text-[12px] font-semibold text-[var(--ink)] disabled:opacity-60"
                            >
                              Reactivar
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                    {editing && (
                      <tr key={`${row.id}-form`}>
                        <td colSpan={columnCount} className="p-0">
                          {renderForm('edit', row)}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
          </tbody>
        </table>

        {!loading && !failed && totals.total === 0 && (
          <div className="px-4 py-8 text-center">
            <p className="m-0 text-[14px] font-bold">{spec.empty.title}</p>
            <p className="mt-1 mb-0 text-[13px] text-[var(--ink-muted)]">
              {spec.empty.consequence}
            </p>
            <button
              type="button"
              onClick={(event) => openCreate(event.currentTarget)}
              className="gk-focus mt-3.5 min-h-[36px] cursor-pointer rounded-[8px] border-0 bg-[var(--primary)] px-3.5 text-[13px] font-semibold text-[var(--primary-fg)]"
            >
              {spec.empty.action}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
