import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ERROR_CODES, type FuelLoadDetail, type FuelLoadRevision } from '@geokontrol/core';
import { ApiError, api, apiUrl, formatApiError } from '../../lib/api.js';
import {
  APP_TIMEZONE,
  formatDateTime,
  localDateTimeToIso,
  toLocalDateTimeInput,
} from '../../lib/datetime.js';
import {
  CHANGED_FIELD_LABELS,
  REVISION_ACTION_LABELS,
  formatBytes,
  formatMoney,
  validateDecimalField,
  validatePhotoFile,
} from './format.js';
import type { FuelStrip } from './LoadForm.js';

export interface LoadDetailDrawerProps {
  detail: FuelLoadDetail;
  canWrite: boolean;
  requestEdit: boolean;
  onEditConsumed: () => void;
  onDetailChanged: (detail: FuelLoadDetail) => void;
  onStrip: (strip: FuelStrip) => void;
}

interface EditFields {
  occurredAt: string;
  liters: string;
  costMxn: string;
  isFull: 'true' | 'false';
  note: string;
}

interface EditErrors {
  occurredAt?: string;
  liters?: string;
  costMxn?: string;
  note?: string;
  photo?: string;
}

function formatSnapshotValue(field: string, value: unknown): string {
  if (value === null || value === undefined) return '—';
  if (field === 'occurredAt' || field === 'capturedAt' || field === 'correctedAt') {
    return formatDateTime(String(value));
  }
  if (field === 'isFull') return value === true ? 'lleno' : 'parcial';
  if (field === 'photo') {
    if (value === null) return 'sin foto';
    if (typeof value === 'object') {
      const hash = (value as { sha256Hex?: string }).sha256Hex;
      return hash ? `hash ${hash.slice(0, 12)}…` : 'con foto';
    }
    return String(value);
  }
  return String(value);
}

function revisionChanges(revision: FuelLoadRevision) {
  if (revision.changedFields.length === 0) return null;
  const snapshot = revision.snapshot as Record<string, unknown>;
  const previous =
    snapshot.previous !== null && typeof snapshot.previous === 'object'
      ? (snapshot.previous as Record<string, unknown>)
      : null;
  if (revision.action === 'captura') {
    return <span className="text-[var(--ink-muted)]">captura inicial</span>;
  }
  return (
    <span className="text-[var(--ink-muted)]">
      {revision.changedFields.map((field, index) => {
        const label = CHANGED_FIELD_LABELS[field] ?? field;
        const after = snapshot[field];
        const before = previous?.[field];
        const text =
          previous && before !== undefined && JSON.stringify(before) !== JSON.stringify(after)
            ? `${label} ${formatSnapshotValue(field, before)} → ${formatSnapshotValue(field, after)}`
            : `${label} actualizado`;
        return (
          <span key={field}>
            {index > 0 ? ' · ' : ''}
            {text}
          </span>
        );
      })}
    </span>
  );
}

export function LoadDetailDrawer(props: LoadDetailDrawerProps) {
  const { detail, canWrite, requestEdit, onEditConsumed, onDetailChanged, onStrip } = props;
  const load = detail.load;

  const editSeqRef = useRef(0);
  const segmentCheckAbortRef = useRef<AbortController | null>(null);
  const [editing, setEditing] = useState(false);
  const [fields, setFields] = useState<EditFields>({
    occurredAt: '',
    liters: '',
    costMxn: '',
    isFull: 'true',
    note: '',
  });
  const [initial, setInitial] = useState<EditFields>(fields);
  const [errors, setErrors] = useState<EditErrors>({});
  const [saving, setSaving] = useState(false);
  const [frozenLocked, setFrozenLocked] = useState(false);
  const [segmentCheckPending, setSegmentCheckPending] = useState(false);
  const [cancelWarning, setCancelWarning] = useState(false);

  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);

  const cancelSegmentCheck = () => {
    segmentCheckAbortRef.current?.abort();
    segmentCheckAbortRef.current = null;
  };

  const startEditing = () => {
    cancelSegmentCheck();
    const seq = editSeqRef.current + 1;
    editSeqRef.current = seq;
    const next: EditFields = {
      occurredAt: toLocalDateTimeInput(load.occurredAt, APP_TIMEZONE),
      liters: load.liters,
      costMxn: load.costMxn,
      isFull: load.isFull ? 'true' : 'false',
      note: load.note ?? '',
    };
    setFields(next);
    setInitial(next);
    setErrors({});
    setFrozenLocked(false);
    setCancelWarning(false);
    setEditing(true);
    const segmentId = load.segmentId ?? detail.segment?.id ?? null;
    if (segmentId) {
      const controller = new AbortController();
      segmentCheckAbortRef.current = controller;
      const timeoutId = setTimeout(() => controller.abort(), 5000);
      setSegmentCheckPending(true);
      void api
        .getFuelSegment(segmentId, { signal: controller.signal })
        .then((res) => {
          if (editSeqRef.current !== seq) return;
          if (res.segment.isFrozen) setFrozenLocked(true);
        })
        .catch(() => {
          // Si la consulta preventiva falla o expira, el 409 FUEL_SEGMENT_FROZEN sigue siendo la autoridad.
        })
        .finally(() => {
          clearTimeout(timeoutId);
          if (segmentCheckAbortRef.current === controller) {
            segmentCheckAbortRef.current = null;
          }
          if (editSeqRef.current === seq) setSegmentCheckPending(false);
        });
    } else {
      setSegmentCheckPending(false);
    }
  };

  useEffect(
    () => () => {
      editSeqRef.current += 1;
      segmentCheckAbortRef.current?.abort();
    },
    [],
  );

  useEffect(() => {
    if (requestEdit && canWrite) {
      startEditing();
      onEditConsumed();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestEdit, canWrite]);

  const dirty =
    editing &&
    (frozenLocked
      ? fields.note !== initial.note
      : fields.occurredAt !== initial.occurredAt ||
        fields.liters !== initial.liters ||
        fields.costMxn !== initial.costMxn ||
        fields.isFull !== initial.isFull ||
        fields.note !== initial.note);

  const cancelEditing = () => {
    if (saving) return;
    if (dirty && !cancelWarning) {
      setCancelWarning(true);
      return;
    }
    editSeqRef.current += 1;
    cancelSegmentCheck();
    setEditing(false);
    setErrors({});
    setCancelWarning(false);
    setFrozenLocked(false);
    setSegmentCheckPending(false);
  };

  const handleCorrection = async (event: FormEvent) => {
    event.preventDefault();
    if (saving || !dirty || segmentCheckPending) return;
    const nextErrors: EditErrors = {};
    const patch: {
      occurredAt?: string;
      liters?: string;
      costMxn?: string;
      isFull?: boolean;
      note?: string | null;
    } = {};

    if (!frozenLocked) {
      if (fields.occurredAt !== initial.occurredAt) {
        const iso = localDateTimeToIso(fields.occurredAt, APP_TIMEZONE);
        if (!iso) nextErrors.occurredAt = 'La hora de la carga no es válida.';
        else patch.occurredAt = iso;
      }
      if (fields.liters !== initial.liters) {
        const message = validateDecimalField(fields.liters, 'liters');
        if (message) nextErrors.liters = message;
        else patch.liters = fields.liters.trim();
      }
      if (fields.costMxn !== initial.costMxn) {
        const message = validateDecimalField(fields.costMxn, 'cost');
        if (message) nextErrors.costMxn = message;
        else patch.costMxn = fields.costMxn.trim();
      }
      if (fields.isFull !== initial.isFull) {
        patch.isFull = fields.isFull === 'true';
      }
    }
    if (fields.note.trim() !== initial.note.trim()) {
      const trimmed = fields.note.trim();
      patch.note = trimmed.length > 0 ? trimmed : null;
    }

    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      onStrip({ kind: 'danger', text: 'No se guardó la corrección: revisa los campos marcados.' });
      return;
    }
    if (Object.keys(patch).length === 0) return;

    setSaving(true);
    setCancelWarning(false);
    onStrip(null);
    try {
      const updated = await api.updateFuelLoad(load.id, patch);
      editSeqRef.current += 1;
      cancelSegmentCheck();
      setSaving(false);
      onDetailChanged(updated);
      setEditing(false);
      setFrozenLocked(false);
      setSegmentCheckPending(false);
      onStrip({
        kind: 'ok',
        text: 'Carga corregida: se registraron autor y hora; el tramo afectado se recalculó.',
      });
    } catch (err) {
      setSaving(false);
      if (err instanceof ApiError) {
        if (err.code === ERROR_CODES.FUEL_SEGMENT_FROZEN) {
          setFrozenLocked(true);
          setEditing(true);
          onStrip({
            kind: 'danger',
            text: 'No se guardó la corrección: el tramo al que afecta esta carga ya quedó firme. Los litros, el costo, la marca de tanque y la hora no se pueden cambiar; la nota y la foto sí.',
          });
          return;
        }
        if (err.code === ERROR_CODES.FUEL_LOAD_RETROACTIVE) {
          setErrors({ occurredAt: 'La fecha de la carga no puede ser anterior a su captura.' });
          onStrip({
            kind: 'danger',
            text: 'No se guardó la corrección: la fecha es anterior a su captura.',
          });
          return;
        }
        if (err.code === ERROR_CODES.VALIDATION_ERROR && err.fields) {
          const mapped: EditErrors = {};
          for (const [path, messages] of Object.entries(err.fields)) {
            const key = path.split('.').pop() ?? path;
            const first = messages[0];
            if (!first) continue;
            if (
              key === 'occurredAt' ||
              key === 'liters' ||
              key === 'costMxn' ||
              key === 'note'
            ) {
              mapped[key] = first;
            }
          }
          setErrors(mapped);
          onStrip({
            kind: 'danger',
            text: 'No se guardó la corrección: revisa los campos marcados.',
          });
          return;
        }
        onStrip({ kind: 'danger', text: formatApiError(err, 'No se guardó la corrección.') });
        return;
      }
      onStrip({ kind: 'danger', text: 'No se guardó la corrección: el servicio no respondió.' });
    }
  };

  const refreshDetail = async (fallback: FuelLoadDetail) => {
    try {
      const fresh = await api.getFuelLoad(load.id);
      onDetailChanged(fresh);
    } catch {
      onDetailChanged(fallback);
    }
  };

  const handlePhotoUpload = async (file: File | null) => {
    if (!file || photoBusy) return;
    const validation = validatePhotoFile(file);
    if (validation) {
      setPhotoError(validation);
      onStrip({ kind: 'danger', text: validation });
      return;
    }
    setPhotoError(null);
    setPhotoBusy(true);
    onStrip(null);
    const hadPhoto = detail.photo !== null;
    try {
      const meta = await api.uploadFuelLoadPhoto(load.id, file);
      const fallback: FuelLoadDetail = {
        ...detail,
        load: { ...detail.load, hasPhoto: true, version: detail.load.version + 1 },
        photo: meta,
      };
      await refreshDetail(fallback);
      onStrip({
        kind: 'ok',
        text: hadPhoto ? 'Foto del comprobante reemplazada.' : 'Foto del comprobante adjunta a la carga.',
      });
    } catch (err) {
      let message = 'No se adjuntó la foto: el servicio no respondió.';
      if (err instanceof ApiError) {
        if (err.code === ERROR_CODES.FUEL_PHOTO_TOO_LARGE) {
          message = 'La foto supera el máximo de 5 MiB.';
        } else if (err.code === ERROR_CODES.FUEL_PHOTO_UNSUPPORTED_TYPE) {
          message = 'Formato no admitido: usa JPEG, PNG o WebP.';
        } else if (err.code === ERROR_CODES.FUEL_PHOTO_INVALID) {
          message = 'El archivo no es una imagen válida.';
        } else {
          message = formatApiError(err, 'No se adjuntó la foto.');
        }
      }
      setPhotoError(message);
      onStrip({ kind: 'danger', text: message });
    } finally {
      setPhotoBusy(false);
    }
  };

  const handlePhotoRemove = async () => {
    if (photoBusy) return;
    setPhotoBusy(true);
    setPhotoError(null);
    onStrip(null);
    try {
      await api.deleteFuelLoadPhoto(load.id);
      const fallback: FuelLoadDetail = {
        ...detail,
        load: { ...detail.load, hasPhoto: false, version: detail.load.version + 1 },
        photo: null,
      };
      await refreshDetail(fallback);
      setConfirmRemove(false);
      onStrip({
        kind: 'ok',
        text: 'Foto del comprobante retirada; la carga se conserva.',
      });
    } catch (err) {
      setPhotoError(
        err instanceof ApiError
          ? formatApiError(err, 'No se retiró la foto.')
          : 'No se retiró la foto: el servicio no respondió.',
      );
      onStrip({
        kind: 'danger',
        text:
          err instanceof ApiError
            ? formatApiError(err, 'No se retiró la foto.')
            : 'No se retiró la foto: el servicio no respondió.',
      });
    } finally {
      setPhotoBusy(false);
    }
  };

  const segmentLabel = (() => {
    if (detail.segment) {
      const status = detail.segment.status === 'abierto' ? 'abierto' : 'cerrado';
      const range = detail.segment.closedAt
        ? `${formatDateTime(detail.segment.openedAt)} → ${formatDateTime(detail.segment.closedAt)}`
        : `desde ${formatDateTime(detail.segment.openedAt)}`;
      return `Tramo ${status} ${range}`;
    }
    if (load.outsideSegment) return 'Fuera de tramo';
    return '—';
  })();

  const editFieldError = (key: keyof EditErrors) =>
    errors[key] ? (
      <div
        id={`fuel-edit-error-${key}`}
        className="border-l-[3px] border-[var(--danger-fg)] pl-2 text-[12px] font-semibold text-[var(--danger-fg)]"
      >
        {errors[key]}
      </div>
    ) : null;

  return (
    <div
      data-testid="fuel-load-detail"
      className="border-l-4 border-[var(--primary)] bg-[var(--surface)] px-4 py-4"
    >
      <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h4 className="m-0 text-[16px] font-bold">
            {editing ? 'Corregir carga' : 'Carga de combustible'}{' '}
            <span className="font-mono text-[13px]">
              {load.unitCode}
              {load.unitPlate ? ` · ${load.unitPlate}` : ''}
            </span>
          </h4>
          <div className="text-[12px] text-[var(--ink-muted)]">
            Carga del {formatDateTime(load.occurredAt)} · versión {load.version}
          </div>
        </div>
        <div className="flex flex-wrap gap-1">
          <span
            className={`rounded-full px-2.5 py-0.5 text-[11.5px] font-bold ${
              load.isFull
                ? 'bg-[var(--ok-bg)] text-[var(--ok-fg)]'
                : 'border border-dashed border-[var(--border)] bg-[var(--muted)] text-[var(--ink)]'
            }`}
          >
            {load.isFull ? 'lleno' : 'parcial'}
          </span>
          <span className="rounded-full border border-dashed border-[var(--border)] bg-[var(--muted)] px-2.5 py-0.5 text-[11.5px] font-bold text-[var(--ink)]">
            {detail.segment ? 'en tramo' : load.outsideSegment ? 'fuera de tramo' : '—'}
          </span>
        </div>
      </div>

      {editing ? (
        <form onSubmit={(event) => void handleCorrection(event)} noValidate aria-label="Corregir carga">
          {segmentCheckPending && (
            <div
              role="status"
              className="mb-3 rounded-[8px] border border-[var(--border)] bg-[var(--muted)] px-3 py-2 text-[12.5px] text-[var(--ink-muted)]"
            >
              Verificando si el tramo está firme…
            </div>
          )}
          {frozenLocked && (
            <div
              role="status"
              className="mb-3 rounded-[8px] border border-[var(--warn-fg)] bg-[var(--warn-bg)] px-3 py-2 text-[12.5px] text-[var(--warn-fg)]"
            >
              El tramo de esta carga ya quedó firme: los litros, el costo, el tanque lleno y la hora no se pueden cambiar. La nota y la foto sí.
            </div>
          )}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <div className="flex flex-col gap-1.5">
              <span className="text-[12px] font-semibold">Unidad</span>
              <div className="min-h-[36px] rounded-[8px] border border-dashed border-[var(--border)] bg-[var(--muted)] px-2.5 py-2 font-mono text-[13px] text-[var(--ink-muted)]">
                {load.unitCode}{load.unitPlate ? ` · ${load.unitPlate}` : ''}
              </div>
              <div className="text-[12px] text-[var(--ink-muted)]">La unidad de una carga no se corrige.</div>
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="fuel-edit-occurred" className="text-[12px] font-semibold">
                Hora de la carga
              </label>
              <input
                id="fuel-edit-occurred"
                type="datetime-local"
                value={fields.occurredAt}
                disabled={frozenLocked || saving || segmentCheckPending}
                aria-invalid={errors.occurredAt ? 'true' : 'false'}
                aria-describedby={errors.occurredAt ? 'fuel-edit-error-occurredAt' : undefined}
                onChange={(event) => {
                  setFields((prev) => ({ ...prev, occurredAt: event.target.value }));
                  setCancelWarning(false);
                  setErrors((prev) => ({ ...prev, occurredAt: undefined }));
                }}
                className="tnum min-h-[36px] rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 font-mono text-[13px] disabled:border-dashed disabled:bg-[var(--muted)]"
              />
              {editFieldError('occurredAt')}
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="fuel-edit-liters" className="text-[12px] font-semibold">
                Litros *
              </label>
              <input
                id="fuel-edit-liters"
                inputMode="decimal"
                value={fields.liters}
                disabled={frozenLocked || saving || segmentCheckPending}
                aria-invalid={errors.liters ? 'true' : 'false'}
                aria-describedby={errors.liters ? 'fuel-edit-error-liters' : undefined}
                onChange={(event) => {
                  setFields((prev) => ({ ...prev, liters: event.target.value }));
                  setCancelWarning(false);
                  setErrors((prev) => ({ ...prev, liters: undefined }));
                }}
                className="tnum min-h-[36px] rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 font-mono text-[13px] disabled:border-dashed disabled:bg-[var(--muted)]"
              />
              {editFieldError('liters')}
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="fuel-edit-cost" className="text-[12px] font-semibold">
                Costo *
              </label>
              <input
                id="fuel-edit-cost"
                inputMode="decimal"
                value={fields.costMxn}
                disabled={frozenLocked || saving || segmentCheckPending}
                aria-invalid={errors.costMxn ? 'true' : 'false'}
                aria-describedby={errors.costMxn ? 'fuel-edit-error-costMxn' : undefined}
                onChange={(event) => {
                  setFields((prev) => ({ ...prev, costMxn: event.target.value }));
                  setCancelWarning(false);
                  setErrors((prev) => ({ ...prev, costMxn: undefined }));
                }}
                className="tnum min-h-[36px] rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 font-mono text-[13px] disabled:border-dashed disabled:bg-[var(--muted)]"
              />
              {editFieldError('costMxn')}
            </div>
            <div className="flex flex-col gap-1.5">
              <span id="fuel-edit-full-label" className="text-[12px] font-semibold">
                Tanque lleno *
              </span>
              <div role="radiogroup" aria-labelledby="fuel-edit-full-label" className="flex flex-wrap gap-2">
                <label className="inline-flex min-h-[36px] items-center gap-2 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3 text-[13px] font-semibold">
                  <input
                    type="radio"
                    name="fuel-edit-is-full"
                    value="true"
                    checked={fields.isFull === 'true'}
                    disabled={frozenLocked || saving || segmentCheckPending}
                    onChange={() => {
                      setFields((prev) => ({ ...prev, isFull: 'true' }));
                      setCancelWarning(false);
                    }}
                  />
                  Lleno
                </label>
                <label className="inline-flex min-h-[36px] items-center gap-2 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3 text-[13px] font-semibold">
                  <input
                    type="radio"
                    name="fuel-edit-is-full"
                    value="false"
                    checked={fields.isFull === 'false'}
                    disabled={frozenLocked || saving || segmentCheckPending}
                    onChange={() => {
                      setFields((prev) => ({ ...prev, isFull: 'false' }));
                      setCancelWarning(false);
                    }}
                  />
                  Parcial
                </label>
              </div>
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="fuel-edit-note" className="text-[12px] font-semibold">
                Nota <span className="font-normal text-[var(--ink-muted)]">(opcional)</span>
              </label>
              <input
                id="fuel-edit-note"
                value={fields.note}
                disabled={saving}
                onChange={(event) => {
                  setFields((prev) => ({ ...prev, note: event.target.value }));
                  setCancelWarning(false);
                  setErrors((prev) => ({ ...prev, note: undefined }));
                }}
                className="min-h-[36px] rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 text-[13.5px]"
              />
              {editFieldError('note')}
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[var(--border)] pt-3">
            <span className="mr-auto text-[12px] text-[var(--ink-muted)]">
              {dirty ? 'Solo se envían los campos cambiados.' : 'Sin cambios.'}
              {frozenLocked ? ' Tramo firme: solo nota y foto siguen editables. La carga no se elimina.' : ''}
            </span>
            {cancelWarning && (
              <span role="status" className="text-[12px] font-semibold text-[var(--warn-fg)]">
                Cambios sin guardar. Pulsa otra vez Cancelar para descartarlos.
              </span>
            )}
            <button
              type="button"
              onClick={cancelEditing}
              disabled={saving}
              className="gk-focus min-h-[36px] rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3 text-[13px] font-semibold"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving || !dirty || segmentCheckPending}
              className="gk-focus min-h-[36px] rounded-[8px] border border-[var(--primary)] bg-[var(--primary)] px-3 text-[13px] font-semibold text-[var(--primary-fg)] disabled:opacity-55"
            >
              {saving ? 'Guardando…' : 'Guardar corrección'}
            </button>
          </div>
        </form>
      ) : (
        <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
          <div className="rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3 py-2">
            <div className="text-[10.5px] font-bold uppercase tracking-[0.04em] text-[var(--ink-muted)]">Hora de la carga</div>
            <div className="tnum mt-1 text-[13px]">{formatDateTime(load.occurredAt)}</div>
          </div>
          <div className="rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3 py-2">
            <div className="text-[10.5px] font-bold uppercase tracking-[0.04em] text-[var(--ink-muted)]">Capturada por</div>
            <div className="mt-1 text-[13px]">
              {load.capturedByName} · <span className="tnum">{formatDateTime(load.capturedAt)}</span>
            </div>
          </div>
          <div className="rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3 py-2">
            <div className="text-[10.5px] font-bold uppercase tracking-[0.04em] text-[var(--ink-muted)]">Litros</div>
            <div className="tnum mt-1 text-[16px] font-bold">{load.liters} L</div>
          </div>
          <div className="rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3 py-2">
            <div className="text-[10.5px] font-bold uppercase tracking-[0.04em] text-[var(--ink-muted)]">Costo</div>
            <div className="tnum mt-1 text-[16px] font-bold">{formatMoney(load.costMxn)}</div>
          </div>
          <div className="rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3 py-2">
            <div className="text-[10.5px] font-bold uppercase tracking-[0.04em] text-[var(--ink-muted)]">Tramo</div>
            <div className="mt-1 text-[13px]">
              {segmentLabel}
              {load.outsideSegment && (
                <span className="block text-[11.5px] text-[var(--ink-muted)]">
                  parcial antes de la primera carga llena
                </span>
              )}
            </div>
          </div>
          <div className="rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3 py-2 md:col-span-2">
            <div className="text-[10.5px] font-bold uppercase tracking-[0.04em] text-[var(--ink-muted)]">Nota</div>
            <div className="mt-1 text-[13px]">{load.note ?? '—'}</div>
          </div>
          {canWrite && (
            <div className="flex items-end justify-end">
              <button
                type="button"
                onClick={startEditing}
                className="gk-focus min-h-[36px] rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3 text-[13px] font-semibold"
              >
                Corregir carga
              </button>
            </div>
          )}
        </div>
      )}

      <h5 className="mt-4 mb-2 text-[12px] font-bold uppercase tracking-[0.04em] text-[var(--ink-muted)]">
        Fotografía del comprobante (opcional)
      </h5>
      <div className="rounded-[10px] border border-[var(--border)] bg-[var(--card)] p-3">
        {detail.photo ? (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-[180px_1fr]">
            <a
              href={apiUrl(`/fuel/loads/${load.id}/photo`)}
              target="_blank"
              rel="noreferrer"
              className="grid h-[112px] place-items-center rounded-[8px] border border-dashed border-[var(--border)] bg-[var(--surface)] text-[11.5px] text-[var(--ink-muted)]"
            >
              <img
                key={detail.photo.sha256Hex}
                src={apiUrl(`/fuel/loads/${load.id}/photo?v=${detail.photo.sha256Hex}`)}
                alt="Comprobante de la carga"
                className="max-h-[108px] max-w-full object-contain"
              />
            </a>
            <div className="text-[12px] text-[var(--ink-muted)]">
              <div>
                Adjunta por <b className="text-[var(--ink)]">{detail.photo.uploadedByName}</b> ·{' '}
                <span className="tnum">{formatDateTime(detail.photo.uploadedAt)}</span>
              </div>
              <div className="mt-1">
                {detail.photo.mediaType} · {formatBytes(detail.photo.byteSize)} · una sola foto por carga · se sirve con sesión, sin URL pública.
              </div>
              <div className="mt-1">
                <a
                  href={apiUrl(`/fuel/loads/${load.id}/photo`)}
                  target="_blank"
                  rel="noreferrer"
                  className="font-semibold text-[var(--primary)] underline"
                >
                  Ver comprobante
                </a>
              </div>
              {canWrite && (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  {photoBusy ? (
                    <span className="text-[12px] font-semibold">Subiendo foto…</span>
                  ) : confirmRemove ? (
                    <>
                      <span role="status" className="text-[12px] font-semibold text-[var(--warn-fg)]">
                        ¿Retirar la foto? La carga se conserva.
                      </span>
                      <button
                        type="button"
                        onClick={() => void handlePhotoRemove()}
                        className="gk-focus min-h-[36px] rounded-[8px] border border-[var(--danger-fg)] bg-[var(--danger-bg)] px-3 text-[12.5px] font-semibold text-[var(--danger-fg)]"
                      >
                        Retirar
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmRemove(false)}
                        className="gk-focus min-h-[36px] rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3 text-[12.5px] font-semibold"
                      >
                        Cancelar
                      </button>
                    </>
                  ) : (
                    <>
                      <label htmlFor={`fuel-detail-photo-${load.id}`} className="sr-only">
                        Reemplazar foto
                      </label>
                      <input
                        id={`fuel-detail-photo-${load.id}`}
                        aria-label="Reemplazar foto"
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        disabled={photoBusy}
                        onChange={(event) => {
                          const file = event.target.files?.[0] ?? null;
                          event.target.value = '';
                          void handlePhotoUpload(file);
                        }}
                        className="max-w-[220px] text-[12px]"
                      />
                      <button
                        type="button"
                        onClick={() => setConfirmRemove(true)}
                        className="gk-focus min-h-[36px] rounded-[8px] border border-[var(--danger-fg)] bg-[var(--danger-bg)] px-3 text-[12.5px] font-semibold text-[var(--danger-fg)]"
                      >
                        Retirar foto
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-[12.5px] text-[var(--ink-muted)]">Sin foto del comprobante (opcional).</span>
            {canWrite && (
              <>
                <label htmlFor={`fuel-detail-photo-${load.id}`} className="sr-only">
                  Adjuntar foto
                </label>
                <input
                  id={`fuel-detail-photo-${load.id}`}
                  aria-label="Adjuntar foto"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  disabled={photoBusy}
                  onChange={(event) => {
                    const file = event.target.files?.[0] ?? null;
                    event.target.value = '';
                    void handlePhotoUpload(file);
                  }}
                  className="max-w-[220px] text-[12px]"
                />
                {photoBusy && <span className="text-[12px] font-semibold">Subiendo foto…</span>}
              </>
            )}
          </div>
        )}
        {photoError && (
          <div
            role="alert"
            className="mt-2 border-l-[3px] border-[var(--danger-fg)] pl-2 text-[12px] font-semibold text-[var(--danger-fg)]"
          >
            {photoError}
          </div>
        )}
      </div>

      <h5 className="mt-4 mb-2 text-[12px] font-bold uppercase tracking-[0.04em] text-[var(--ink-muted)]">
        Revisiones
      </h5>
      <ul className="grid gap-1.5">
        {detail.revisions.map((revision) => (
          <li
            key={revision.id}
            data-testid={`fuel-revision-${revision.revision}`}
            className="flex flex-wrap items-baseline gap-2 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3 py-2 text-[12.5px]"
          >
            <span className="font-mono text-[11.5px] font-bold text-[var(--ink-muted)]">v{revision.revision}</span>
            <span className="text-[11px] font-bold uppercase tracking-[0.04em]">
              {REVISION_ACTION_LABELS[revision.action] ?? revision.action}
            </span>
            <span>
              {revision.actorName} · <span className="tnum">{formatDateTime(revision.recordedAt)}</span>
            </span>
            {revisionChanges(revision)}
          </li>
        ))}
      </ul>
    </div>
  );
}
