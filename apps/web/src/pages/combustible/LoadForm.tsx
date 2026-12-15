import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  ERROR_CODES,
  type CatalogUnit,
  type FuelLoadDetail,
  type FuelLoadPhotoMeta,
} from '@geokontrol/core';
import { ApiError, api, formatApiError } from '../../lib/api.js';
import { APP_TIMEZONE, localDateTimeToIso } from '../../lib/datetime.js';
import { validateDecimalField, validatePhotoFile } from './format.js';

export type FuelStrip =
  | { kind: 'ok' | 'warn' | 'danger'; text: string }
  | null;

export interface LoadFormProps {
  units: CatalogUnit[];
  unitsLoading: boolean;
  username: string;
  onCreated: (
    detail: FuelLoadDetail,
    photoFailure: string | null,
    photoMeta: FuelLoadPhotoMeta | null,
  ) => void;
  onClose: () => void;
  onStrip: (strip: FuelStrip) => void;
}

interface FieldErrors {
  unitId?: string;
  occurredAt?: string;
  liters?: string;
  costMxn?: string;
  isFull?: string;
  note?: string;
  photo?: string;
}

export function LoadForm(props: LoadFormProps) {
  const { units, unitsLoading, username, onCreated, onClose, onStrip } = props;
  const [unitId, setUnitId] = useState('');
  const [occurredAt, setOccurredAt] = useState('');
  const [liters, setLiters] = useState('');
  const [costMxn, setCostMxn] = useState('');
  const [isFull, setIsFull] = useState<'' | 'true' | 'false'>('');
  const [note, setNote] = useState('');
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [saving, setSaving] = useState(false);
  const [cancelWarning, setCancelWarning] = useState(false);
  const unitRef = useRef<HTMLSelectElement | null>(null);

  useEffect(() => {
    unitRef.current?.focus();
  }, []);

  const noUnits = !unitsLoading && units.length === 0;
  const dirty =
    unitId !== '' ||
    occurredAt !== '' ||
    liters !== '' ||
    costMxn !== '' ||
    isFull !== '' ||
    note !== '' ||
    photoFile !== null;

  const handlePhotoChange = (file: File | null) => {
    setPhotoFile(file);
    setCancelWarning(false);
    if (!file) {
      setErrors((prev) => ({ ...prev, photo: undefined }));
      return;
    }
    const message = validatePhotoFile(file);
    setErrors((prev) => ({ ...prev, photo: message ?? undefined }));
    if (message) onStrip({ kind: 'danger', text: message });
  };

  const handleCancel = () => {
    if (saving) return;
    if (dirty && !cancelWarning) {
      setCancelWarning(true);
      return;
    }
    onClose();
  };

  const validate = (): FieldErrors => {
    const next: FieldErrors = {};
    if (!unitId) next.unitId = 'Selecciona la unidad.';
    const litersError = validateDecimalField(liters, 'liters');
    if (litersError) next.liters = litersError;
    const costError = validateDecimalField(costMxn, 'cost');
    if (costError) next.costMxn = costError;
    if (isFull === '') next.isFull = 'Marca si el tanque quedó lleno o parcial.';
    if (occurredAt && localDateTimeToIso(occurredAt, APP_TIMEZONE) === null) {
      next.occurredAt = 'La hora de la carga no es válida.';
    }
    if (note.trim().length > 1000) {
      next.note = 'La nota no puede exceder 1000 caracteres.';
    }
    if (photoFile) {
      const photoError = validatePhotoFile(photoFile);
      if (photoError) next.photo = photoError;
    }
    return next;
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    const nextErrors = validate();
    setErrors(nextErrors);
    setCancelWarning(false);
    if (Object.keys(nextErrors).some((key) => nextErrors[key as keyof FieldErrors])) {
      onStrip({ kind: 'danger', text: 'No se guardó la carga: revisa los campos marcados.' });
      return;
    }

    const occurredIso = occurredAt ? localDateTimeToIso(occurredAt, APP_TIMEZONE) : null;
    setSaving(true);
    onStrip(null);
    try {
      const detail = await api.createFuelLoad({
        unitId,
        liters: liters.trim(),
        costMxn: costMxn.trim(),
        isFull: isFull === 'true',
        note: note.trim().length > 0 ? note.trim() : null,
        ...(occurredIso ? { occurredAt: occurredIso } : {}),
      });

      let photoFailure: string | null = null;
      let uploadedPhoto: FuelLoadPhotoMeta | null = null;
      if (photoFile) {
        try {
          uploadedPhoto = await api.uploadFuelLoadPhoto(detail.load.id, photoFile);
        } catch (err) {
          if (err instanceof ApiError) {
            if (err.code === ERROR_CODES.FUEL_PHOTO_TOO_LARGE) {
              photoFailure = 'La foto supera el máximo de 5 MiB.';
            } else if (err.code === ERROR_CODES.FUEL_PHOTO_UNSUPPORTED_TYPE) {
              photoFailure = 'Formato no admitido: usa JPEG, PNG o WebP.';
            } else if (err.code === ERROR_CODES.FUEL_PHOTO_INVALID) {
              photoFailure = 'El archivo no es una imagen válida.';
            } else {
              photoFailure = formatApiError(err, 'No se adjuntó la foto.');
            }
          } else {
            photoFailure = 'el servicio no respondió';
          }
        }
      }
      onCreated(detail, photoFailure, uploadedPhoto);
    } catch (err) {
      setSaving(false);
      if (err instanceof ApiError) {
        if (err.code === ERROR_CODES.FUEL_LOAD_RETROACTIVE) {
          const message = 'La fecha de la carga no puede ser anterior a su captura.';
          setErrors({ occurredAt: message });
          onStrip({
            kind: 'danger',
            text: 'No se guardó la carga: la fecha es anterior a su captura.',
          });
          return;
        }
        if (err.code === ERROR_CODES.FUEL_UNIT_NOT_FOUND) {
          setErrors({ unitId: 'La unidad ya no está disponible.' });
          onStrip({ kind: 'danger', text: 'La unidad ya no está disponible.' });
          return;
        }
        if (err.code === ERROR_CODES.VALIDATION_ERROR && err.fields) {
          const mapped: FieldErrors = {};
          for (const [path, messages] of Object.entries(err.fields)) {
            const key = path.split('.').pop() ?? path;
            const first = messages[0];
            if (!first) continue;
            if (
              key === 'unitId' ||
              key === 'liters' ||
              key === 'costMxn' ||
              key === 'isFull' ||
              key === 'note' ||
              key === 'occurredAt'
            ) {
              mapped[key] = first;
            }
          }
          setErrors(mapped);
          onStrip({
            kind: 'danger',
            text: 'No se guardó la carga: revisa los campos marcados.',
          });
          return;
        }
        onStrip({ kind: 'danger', text: formatApiError(err, 'No se guardó la carga.') });
        return;
      }
      onStrip({ kind: 'danger', text: 'No se guardó la carga: el servicio no respondió.' });
    }
  };

  const fieldError = (key: keyof FieldErrors) =>
    errors[key] ? (
      <div id={`fuel-error-${key}`} className="pl-2 text-[12px] font-semibold text-[var(--danger-fg)] border-l-[3px] border-[var(--danger-fg)]">
        {errors[key]}
      </div>
    ) : null;

  return (
    <form
      onSubmit={(event) => void handleSubmit(event)}
      noValidate
      aria-label="Nueva carga de combustible"
      className="border-b border-l-4 border-[var(--border)] border-l-[var(--primary)] bg-[var(--surface)] px-4 py-4"
    >
      <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h4 className="m-0 text-[16px] font-bold">Nueva carga de combustible</h4>
          <p className="mt-1 mb-0 text-[12px] text-[var(--ink-muted)]">
            La captura no exige un viaje previo. No hay campo de kilometraje.
          </p>
        </div>
        <span className="text-[12px] text-[var(--ink-muted)]">
          se guardará como <b className="font-mono text-[var(--ink)]">{username}</b> · hora de captura del servidor
        </span>
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="fuel-unit" className="text-[12px] font-semibold">
            Unidad *
          </label>
          <select
            id="fuel-unit"
            ref={unitRef}
            value={unitId}
            disabled={noUnits || saving}
            aria-invalid={errors.unitId ? 'true' : 'false'}
            aria-describedby={errors.unitId ? 'fuel-error-unitId' : undefined}
            onChange={(event) => {
              setUnitId(event.target.value);
              setCancelWarning(false);
              setErrors((prev) => ({ ...prev, unitId: undefined }));
            }}
            className={`min-h-[36px] rounded-[8px] border bg-[var(--card)] px-2.5 text-[13.5px] text-[var(--ink)] ${
              errors.unitId ? 'border-2 border-[var(--danger-fg)] bg-[var(--danger-bg)]' : 'border-[var(--border)]'
            }`}
          >
            <option value="">
              {unitsLoading
                ? 'Cargando unidades…'
                : noUnits
                  ? 'Sin unidades activas en el catálogo.'
                  : 'Selecciona una unidad'}
            </option>
            {units.map((unit) => (
              <option key={unit.id} value={unit.id}>
                {unit.code}{unit.plate ? ` · ${unit.plate}` : ''}
              </option>
            ))}
          </select>
          {noUnits ? (
            <div className="text-[12px] text-[var(--danger-fg)]">Sin unidades activas en el catálogo.</div>
          ) : (
            <div className="text-[12px] text-[var(--ink-muted)]">Unidades activas del catálogo.</div>
          )}
          {fieldError('unitId')}
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="fuel-occurred" className="text-[12px] font-semibold">
            Hora de la carga <span className="font-normal text-[var(--ink-muted)]">(opcional)</span>
          </label>
          <input
            id="fuel-occurred"
            type="datetime-local"
            value={occurredAt}
            disabled={saving}
            aria-invalid={errors.occurredAt ? 'true' : 'false'}
            aria-describedby={errors.occurredAt ? 'fuel-error-occurredAt' : undefined}
            onChange={(event) => {
              setOccurredAt(event.target.value);
              setCancelWarning(false);
              setErrors((prev) => ({ ...prev, occurredAt: undefined }));
            }}
            className={`tnum min-h-[36px] rounded-[8px] border bg-[var(--card)] px-2.5 font-mono text-[13px] text-[var(--ink)] ${
              errors.occurredAt ? 'border-2 border-[var(--danger-fg)] bg-[var(--danger-bg)]' : 'border-[var(--border)]'
            }`}
          />
          {errors.occurredAt ? null : (
            <div className="text-[12px] text-[var(--ink-muted)]">
              No puede ser anterior a la hora de captura. Ahora = hora de captura del servidor.
            </div>
          )}
          {fieldError('occurredAt')}
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="fuel-liters" className="text-[12px] font-semibold">
            Litros *
          </label>
          <div className="flex items-center gap-2">
            <input
              id="fuel-liters"
              inputMode="decimal"
              value={liters}
              disabled={saving}
              aria-invalid={errors.liters ? 'true' : 'false'}
              aria-describedby={errors.liters ? 'fuel-error-liters' : undefined}
              onChange={(event) => {
                setLiters(event.target.value);
                setCancelWarning(false);
                setErrors((prev) => ({ ...prev, liters: undefined }));
              }}
              className={`tnum min-h-[36px] w-full rounded-[8px] border bg-[var(--card)] px-2.5 font-mono text-[13px] text-[var(--ink)] ${
                errors.liters ? 'border-2 border-[var(--danger-fg)] bg-[var(--danger-bg)]' : 'border-[var(--border)]'
              }`}
            />
            <span className="rounded-[8px] border border-[var(--border)] px-2 py-1.5 text-[11.5px] font-semibold text-[var(--ink-muted)]">
              L
            </span>
          </div>
          {fieldError('liters')}
          {errors.liters ? null : (
            <div className="text-[12px] text-[var(--ink-muted)]">Mayor que 0 · hasta dos decimales.</div>
          )}
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="fuel-cost" className="text-[12px] font-semibold">
            Costo *
          </label>
          <div className="flex items-center gap-2">
            <span className="rounded-[8px] border border-[var(--border)] px-2 py-1.5 text-[11.5px] font-semibold text-[var(--ink-muted)]">
              $
            </span>
            <input
              id="fuel-cost"
              inputMode="decimal"
              value={costMxn}
              disabled={saving}
              aria-invalid={errors.costMxn ? 'true' : 'false'}
              aria-describedby={errors.costMxn ? 'fuel-error-costMxn' : undefined}
              onChange={(event) => {
                setCostMxn(event.target.value);
                setCancelWarning(false);
                setErrors((prev) => ({ ...prev, costMxn: undefined }));
              }}
              className={`tnum min-h-[36px] w-full rounded-[8px] border bg-[var(--card)] px-2.5 font-mono text-[13px] text-[var(--ink)] ${
                errors.costMxn ? 'border-2 border-[var(--danger-fg)] bg-[var(--danger-bg)]' : 'border-[var(--border)]'
              }`}
            />
            <span className="rounded-[8px] border border-[var(--border)] px-2 py-1.5 text-[11.5px] font-semibold text-[var(--ink-muted)]">
              MXN
            </span>
          </div>
          {fieldError('costMxn')}
          {errors.costMxn ? null : (
            <div className="text-[12px] text-[var(--ink-muted)]">Mayor que 0 en MXN · hasta dos decimales.</div>
          )}
        </div>

        <div className="flex flex-col gap-1.5 md:col-span-2">
          <span id="fuel-full-label" className="text-[12px] font-semibold">
            Tanque lleno *
          </span>
          <div
            role="radiogroup"
            aria-labelledby="fuel-full-label"
            aria-describedby={errors.isFull ? 'fuel-error-isFull' : undefined}
            className="flex flex-wrap gap-2"
          >
            <label
              className={`inline-flex min-h-[36px] cursor-pointer items-center gap-2 rounded-[8px] border px-3 text-[13px] font-semibold ${
                isFull === 'true'
                  ? 'border-[var(--primary)] bg-[var(--muted)]'
                  : 'border-[var(--border)] bg-[var(--card)]'
              } ${errors.isFull ? 'border-[var(--danger-fg)]' : ''}`}
            >
              <input
                type="radio"
                name="fuel-is-full"
                value="true"
                checked={isFull === 'true'}
                disabled={saving}
                onChange={() => {
                  setIsFull('true');
                  setCancelWarning(false);
                  setErrors((prev) => ({ ...prev, isFull: undefined }));
                }}
              />
              Lleno
            </label>
            <label
              className={`inline-flex min-h-[36px] cursor-pointer items-center gap-2 rounded-[8px] border px-3 text-[13px] font-semibold ${
                isFull === 'false'
                  ? 'border-[var(--primary)] bg-[var(--muted)]'
                  : 'border-[var(--border)] bg-[var(--card)]'
              } ${errors.isFull ? 'border-[var(--danger-fg)]' : ''}`}
            >
              <input
                type="radio"
                name="fuel-is-full"
                value="false"
                checked={isFull === 'false'}
                disabled={saving}
                onChange={() => {
                  setIsFull('false');
                  setCancelWarning(false);
                  setErrors((prev) => ({ ...prev, isFull: undefined }));
                }}
              />
              Parcial
            </label>
          </div>
          {fieldError('isFull')}
          {errors.isFull ? null : (
            <div className="text-[12px] text-[var(--ink-muted)]">
              Marca si el tanque quedó lleno. No hay opción por defecto: una llena abre o cierra un tramo; una parcial se acumula en el tramo abierto.
            </div>
          )}
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="fuel-note" className="text-[12px] font-semibold">
            Nota <span className="font-normal text-[var(--ink-muted)]">(opcional)</span>
          </label>
          <textarea
            id="fuel-note"
            rows={3}
            maxLength={1000}
            value={note}
            disabled={saving}
            aria-invalid={errors.note ? 'true' : 'false'}
            onChange={(event) => {
              setNote(event.target.value);
              setCancelWarning(false);
              setErrors((prev) => ({ ...prev, note: undefined }));
            }}
            className="min-h-[68px] rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-2 text-[13.5px] text-[var(--ink)]"
          />
          <div className="text-[12px] text-[var(--ink-muted)]">
            Opcional · hasta 1000 caracteres. {note.length} / 1000
          </div>
          {fieldError('note')}
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="fuel-photo" className="text-[12px] font-semibold">
            Fotografía del comprobante <span className="font-normal text-[var(--ink-muted)]">(opcional)</span>
          </label>
          <input
            id="fuel-photo"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            disabled={saving}
            aria-invalid={errors.photo ? 'true' : 'false'}
            aria-describedby={errors.photo ? 'fuel-error-photo' : undefined}
            onChange={(event) => handlePhotoChange(event.target.files?.[0] ?? null)}
            className="min-h-[36px] rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2 py-1.5 text-[12.5px]"
          />
          <div className="text-[12px] text-[var(--ink-muted)]">
            {photoFile
              ? `${photoFile.name} · ${(photoFile.size / (1024 * 1024)).toFixed(1)} MiB`
              : 'Ningún archivo seleccionado'}
          </div>
          {fieldError('photo')}
          {errors.photo ? null : (
            <div className="text-[12px] text-[var(--ink-muted)]">
              Opcional · JPEG, PNG o WebP · máximo 5 MiB · se adjunta después de guardar la carga. Si la foto falla, la carga se conserva.
            </div>
          )}
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[var(--border)] pt-3">
        <span className="mr-auto text-[12px] text-[var(--ink-muted)]">
          La hora de captura, el autor y la unidad quedan registrados. La carga no exige un viaje previo.
        </span>
        {cancelWarning && (
          <span role="status" className="text-[12px] font-semibold text-[var(--warn-fg)]">
            Cambios sin guardar. Pulsa otra vez Cancelar para descartarlos.
          </span>
        )}
        <button
          type="button"
          onClick={handleCancel}
          disabled={saving}
          className="gk-focus min-h-[36px] rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3 text-[13px] font-semibold text-[var(--ink)]"
        >
          Cancelar
        </button>
        <button
          type="submit"
          disabled={saving || noUnits}
          className="gk-focus min-h-[36px] rounded-[8px] border border-[var(--primary)] bg-[var(--primary)] px-3 text-[13px] font-semibold text-[var(--primary-fg)] disabled:opacity-55"
        >
          {saving
            ? photoFile
              ? 'Guardando carga y foto…'
              : 'Guardando…'
            : 'Guardar carga'}
        </button>
      </div>
    </form>
  );
}
