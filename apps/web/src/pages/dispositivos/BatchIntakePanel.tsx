import { Fragment, useMemo, useRef, useState, type FormEvent } from 'react';
import type {
  DeviceCaptureSource,
  DeviceIntakeRowResult,
  DeviceIntakeRowRequest,
  DeviceSimStatus,
  FuelUnitOption,
} from '@geokontrol/core';
import { ApiError, api, formatApiError } from '../../lib/api.js';
import { DEVICE_INTAKE_PHASE_NOTE, TRACCAR_SYNC_BATCH_NOTE } from './format.js';

interface BatchIntakePanelProps {
  units: FuelUnitOption[];
  onClose: () => void;
  onCompleted: () => void | Promise<void>;
}

interface IntakeDraft {
  key: number;
  imei: string;
  iccid: string;
  imeiSource: DeviceCaptureSource;
  iccidSource: DeviceCaptureSource;
  manualConfirmed: boolean;
  model: '' | 'FMC130' | 'FMC003';
  variantConfirmed: '' | 'MCIB0' | 'otra';
  labelConfirmed: boolean;
  firmware: string;
  simStatus: '' | DeviceSimStatus;
  unitId: string;
  result: DeviceIntakeRowResult | null;
}

interface Banner {
  tone: 'ok' | 'warn' | 'danger';
  text: string;
}

let draftKeySeed = 1;

function emptyDraft(): IntakeDraft {
  const key = draftKeySeed++;
  return {
    key,
    imei: '',
    iccid: '',
    imeiSource: 'escaneo',
    iccidSource: 'escaneo',
    manualConfirmed: false,
    model: '',
    variantConfirmed: '',
    labelConfirmed: false,
    firmware: '',
    simStatus: '',
    unitId: '',
    result: null,
  };
}

function resultTone(status: DeviceIntakeRowResult['status']): string {
  if (status === 'aceptada') return 'bg-[var(--ok-bg)] text-[var(--ok-fg)]';
  if (status === 'rechazada') return 'bg-[var(--danger-bg)] text-[var(--danger-fg)]';
  return 'bg-[var(--muted)] text-[var(--ink)]';
}

function manualLabel(
  imeiManual: boolean,
  iccidManual: boolean,
): string {
  if (imeiManual && iccidManual) {
    return 'Confirmo que capturo IMEI e ICCID manualmente porque no se pudo escanear; quedará marcada como excepción auditada.';
  }
  if (iccidManual) {
    return 'Confirmo que capturo ICCID manualmente porque no se pudo escanear; quedará marcada como excepción auditada.';
  }
  return 'Confirmo que capturo IMEI manualmente porque no se pudo escanear; quedará marcada como excepción auditada.';
}

export function BatchIntakePanel({ units, onClose, onCompleted }: BatchIntakePanelProps) {
  const [rows, setRows] = useState<IntakeDraft[]>(() => [emptyDraft()]);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [banner, setBanner] = useState<Banner | null>(null);
  const [cancelWarning, setCancelWarning] = useState(false);
  const firstInputRef = useRef<HTMLInputElement | null>(null);
  const activeUnits = useMemo(() => units.filter((unit) => unit.isActive), [units]);

  const updateRow = (key: number, patch: Partial<IntakeDraft>) => {
    setRows((prev) =>
      prev.map((row) => {
        if (row.key !== key) return row;
        const next = { ...row, ...patch };
        if ('imeiSource' in patch || 'iccidSource' in patch) {
          const stillManual =
            next.imeiSource === 'manual' || next.iccidSource === 'manual';
          if (!stillManual) next.manualConfirmed = false;
        }
        if (row.result?.status === 'rechazada' && !('result' in patch)) {
          next.result = null;
        }
        return next;
      }),
    );
  };

  const addRow = () => {
    if (rows.length >= 100) return;
    const nextRow = emptyDraft();
    setRows((prev) => [...prev, nextRow]);
    setTimeout(() => document.getElementById(`intake-imei-${nextRow.key}`)?.focus(), 0);
  };

  const removeRow = (key: number) => {
    setRows((prev) => prev.filter((row) => row.key !== key));
  };

  const pendingRows = rows.filter(
    (row) => row.result === null || row.result.status === 'rechazada',
  );

  const hasUnsubmittedData = rows.some(
    (row) =>
      (!row.result || row.result.status === 'rechazada') &&
      (row.imei.trim() !== '' ||
        row.iccid.trim() !== '' ||
        row.firmware.trim() !== '' ||
        row.manualConfirmed ||
        row.labelConfirmed ||
        row.model !== '' ||
        row.variantConfirmed !== '' ||
        row.simStatus !== '' ||
        row.unitId !== '' ||
        row.imeiSource === 'manual' ||
        row.iccidSource === 'manual'),
  );

  const handleCancel = () => {
    if (submitting) return;
    if (!hasUnsubmittedData) {
      onClose();
      return;
    }
    if (cancelWarning) {
      onClose();
      return;
    }
    setCancelWarning(true);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (pendingRows.length === 0 || submitting) return;
    const submittedRows = pendingRows;
    setSubmitting(true);
    setSubmitted(true);
    setBanner(null);
    setCancelWarning(false);
    const requestRows: DeviceIntakeRowRequest[] = submittedRows.map((row) => ({
      imei: row.imei,
      iccid: row.iccid,
      imeiCaptureSource: row.imeiSource,
      iccidCaptureSource: row.iccidSource,
      manualConfirmation: row.manualConfirmed,
      model: row.model === '' ? null : row.model,
      variantConfirmed: row.variantConfirmed === '' ? null : row.variantConfirmed,
      labelConfirmed: row.labelConfirmed,
      firmware: row.firmware.trim() === '' ? null : row.firmware,
      simStatus: row.simStatus === '' ? null : row.simStatus,
      unitId: row.unitId === '' ? null : row.unitId,
    }));
    try {
      const response = await api.createDeviceIntakeBatch({ rows: requestRows });
      const resultByIndex = new Map(response.rows.map((row) => [row.rowIndex, row]));
      setRows((prev) =>
        prev.map((row) => {
          const submittedIndex = submittedRows.findIndex(
            (submittedRow) => submittedRow.key === row.key,
          );
          if (submittedIndex === -1) return row;
          const result = resultByIndex.get(submittedIndex) ?? null;
          if (!result) return row;
          return { ...row, result };
        }),
      );
      const { accepted, rejected, existing } = response.counts;
      setBanner({
        tone: rejected > 0 ? 'warn' : 'ok',
        text: `Lote procesado: ${accepted} aceptadas · ${rejected} rechazadas · ${existing} existentes. Las filas válidas quedaron registradas; las rechazadas no habilitan verificación y puedes corregirlas y reenviarlas. ${TRACCAR_SYNC_BATCH_NOTE}`,
      });
      await onCompleted();
    } catch (err) {
      const detail =
        err instanceof ApiError
          ? formatApiError(err, 'No se guardó el lote.')
          : 'el servicio no respondió.';
      setBanner({ tone: 'danger', text: `No se guardó el lote: ${detail}` });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section
      className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-4"
      aria-label="Alta por lote de localizadores"
      data-testid="batch-intake-panel"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="m-0 text-[18px] font-bold">Alta por lote de localizadores</h2>
          <p className="mt-1 mb-0 max-w-[90ch] text-[13px] text-[var(--ink-muted)]">
            Escanea IMEI e ICCID de cada localizador, confirma el modelo (FMC130 o FMC003), la
            variante MCIB0 y la etiqueta por fila y registra firmware y estado de SIM.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3 py-1.5 text-[13px] font-semibold disabled:opacity-50"
            onClick={addRow}
            disabled={submitting || rows.length >= 100}
          >
            Agregar fila
          </button>
          <button
            type="submit"
            form="batch-intake-form"
            className="gk-focus rounded-[8px] bg-[var(--primary)] px-3 py-1.5 text-[13px] font-semibold text-[var(--primary-fg)] disabled:opacity-50"
            disabled={submitting || pendingRows.length === 0}
          >
            {submitting ? 'Registrando lote…' : 'Registrar lote'}
          </button>
          <button
            type="button"
            className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3 py-1.5 text-[13px] font-semibold disabled:opacity-50"
            onClick={handleCancel}
            disabled={submitting}
          >
            Cancelar
          </button>
        </div>
      </div>

      <p className="mt-2 mb-0 text-[11.5px] text-[var(--ink-muted)]">{TRACCAR_SYNC_BATCH_NOTE}</p>
      <p className="mt-1 mb-0 max-w-[110ch] text-[11.5px] text-[var(--ink-muted)]">
        {DEVICE_INTAKE_PHASE_NOTE}
      </p>

      {cancelWarning && (
        <div role="status" className="mt-3 rounded-[8px] border border-[var(--border)] bg-[var(--warn-bg)] px-3 py-2 text-[13px] text-[var(--warn-fg)]">
          Hay filas sin registrar. Pulsa otra vez Cancelar para descartarlas.
        </div>
      )}

      {banner && (
        <div
          role={banner.tone === 'danger' ? 'alert' : 'status'}
          className={`mt-3 rounded-[8px] border border-[var(--border)] px-3 py-2 text-[13px] ${
            banner.tone === 'ok'
              ? 'bg-[var(--ok-bg)] text-[var(--ok-fg)]'
              : banner.tone === 'warn'
                ? 'bg-[var(--warn-bg)] text-[var(--warn-fg)]'
                : 'bg-[var(--danger-bg)] text-[var(--danger-fg)]'
          }`}
        >
          {banner.text}
        </div>
      )}

      <form id="batch-intake-form" onSubmit={(event) => void handleSubmit(event)} className="mt-3 overflow-x-auto">
        {rows.length === 0 ? (
          <p className="text-[13px] text-[var(--ink-muted)]">
            No hay filas. Pulsa Agregar fila para capturar un localizador.
          </p>
        ) : (
          <table className="w-full min-w-[1250px] border-collapse text-left text-[12.5px]">
            <caption className="sr-only">Filas del alta por lote</caption>
            <thead>
              <tr className="border-b border-[var(--border)] text-[var(--ink-muted)]">
                <th scope="col" className="py-2 pr-2">#</th>
                <th scope="col" className="py-2 pr-2">IMEI *</th>
                <th scope="col" className="py-2 pr-2">ICCID *</th>
                <th scope="col" className="py-2 pr-2">Modelo *</th>
                <th scope="col" className="py-2 pr-2">Variante *</th>
                <th scope="col" className="py-2 pr-2">IMEI coincide con la etiqueta *</th>
                <th scope="col" className="py-2 pr-2">Firmware *</th>
                <th scope="col" className="py-2 pr-2">Estado de SIM *</th>
                <th scope="col" className="py-2 pr-2">Unidad (opcional)</th>
                <th scope="col" className="py-2 pr-2">Origen</th>
                <th scope="col" className="py-2 pr-2">Resultado y motivo</th>
                <th scope="col" className="py-2 pr-2"></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, index) => {
                const locked =
                  submitting || (row.result !== null && row.result.status !== 'rechazada');
                const manualCheckedError =
                  submitted &&
                  (row.imeiSource === 'manual' || row.iccidSource === 'manual') &&
                  !row.manualConfirmed;
                const manualErrorId = `intake-manual-error-${row.key}`;
                const imeiId = `intake-imei-${row.key}`;
                const iccidId = `intake-iccid-${row.key}`;
                const modelId = `intake-model-${row.key}`;
                const variantId = `intake-variant-${row.key}`;
                const labelId = `intake-label-${row.key}`;
                const firmwareId = `intake-firmware-${row.key}`;
                const simId = `intake-sim-${row.key}`;
                const unitId = `intake-unit-${row.key}`;
                const manualInputId = `intake-manual-${row.key}`;
                return (
                  <Fragment key={row.key}>
                  <tr className="border-b border-[var(--border)] align-top">
                    <td className="py-2 pr-2 font-mono align-middle">{index + 1}</td>
                    <td className="py-2 pr-2">
                      <label htmlFor={imeiId} className="sr-only">IMEI *</label>
                      <input
                        ref={index === 0 ? firstInputRef : undefined}
                        id={imeiId}
                        aria-label="IMEI *"
                        value={row.imei}
                        onChange={(event) => updateRow(row.key, { imei: event.target.value })}
                        disabled={locked}
                        autoFocus={index === 0}
                        className="gk-focus w-[150px] rounded-[6px] border border-[var(--border)] bg-[var(--surface)] px-2 py-1 font-mono"
                      />
                      <div className="mt-1">
                        <button
                          type="button"
                          aria-pressed={row.imeiSource === 'manual'}
                          className="gk-focus text-[11.5px] font-semibold text-[var(--primary)] underline disabled:opacity-50"
                          disabled={locked}
                          onClick={() =>
                            updateRow(row.key, {
                              imeiSource: row.imeiSource === 'manual' ? 'escaneo' : 'manual',
                            })
                          }
                        >
                          Captura manual
                        </button>
                        <span className="ml-1 text-[11px] text-[var(--ink-muted)]">
                          {row.imeiSource === 'manual' ? 'manual' : 'escaneo'}
                        </span>
                      </div>
                    </td>
                    <td className="py-2 pr-2">
                      <label htmlFor={iccidId} className="sr-only">ICCID *</label>
                      <input
                        id={iccidId}
                        aria-label="ICCID *"
                        value={row.iccid}
                        onChange={(event) => updateRow(row.key, { iccid: event.target.value })}
                        disabled={locked}
                        className="gk-focus w-[180px] rounded-[6px] border border-[var(--border)] bg-[var(--surface)] px-2 py-1 font-mono"
                      />
                      <div className="mt-1">
                        <button
                          type="button"
                          aria-pressed={row.iccidSource === 'manual'}
                          className="gk-focus text-[11.5px] font-semibold text-[var(--primary)] underline disabled:opacity-50"
                          disabled={locked}
                          onClick={() =>
                            updateRow(row.key, {
                              iccidSource: row.iccidSource === 'manual' ? 'escaneo' : 'manual',
                            })
                          }
                        >
                          Captura manual
                        </button>
                        <span className="ml-1 text-[11px] text-[var(--ink-muted)]">
                          {row.iccidSource === 'manual' ? 'manual' : 'escaneo'}
                        </span>
                      </div>
                    </td>
                    <td className="py-2 pr-2">
                      <select
                        id={modelId}
                        aria-label="Modelo *"
                        value={row.model}
                        disabled={locked}
                        onChange={(event) =>
                          updateRow(row.key, {
                            model: event.target.value as IntakeDraft['model'],
                          })
                        }
                        className="gk-focus rounded-[6px] border border-[var(--border)] bg-[var(--surface)] px-2 py-1"
                      >
                        <option value="">Selecciona…</option>
                        <option value="FMC130">FMC130</option>
                        <option value="FMC003">FMC003</option>
                      </select>
                    </td>
                    <td className="py-2 pr-2">
                      <select
                        id={variantId}
                        aria-label="Variante *"
                        value={row.variantConfirmed}
                        disabled={locked}
                        onChange={(event) =>
                          updateRow(row.key, {
                            variantConfirmed: event.target.value as IntakeDraft['variantConfirmed'],
                          })
                        }
                        className="gk-focus rounded-[6px] border border-[var(--border)] bg-[var(--surface)] px-2 py-1"
                      >
                        <option value="">Selecciona…</option>
                        <option value="MCIB0">MCIB0</option>
                        <option value="otra">Otra</option>
                      </select>
                    </td>
                    <td className="py-2 pr-2">
                      <label htmlFor={labelId} className="inline-flex items-center gap-1.5">
                        <input
                          id={labelId}
                          aria-label="IMEI coincide con la etiqueta *"
                          type="checkbox"
                          checked={row.labelConfirmed}
                          disabled={locked}
                          onChange={(event) =>
                            updateRow(row.key, { labelConfirmed: event.target.checked })
                          }
                        />
                        <span>Coincide</span>
                      </label>
                    </td>
                    <td className="py-2 pr-2">
                      <input
                        id={firmwareId}
                        aria-label="Firmware *"
                        value={row.firmware}
                        disabled={locked}
                        onChange={(event) => updateRow(row.key, { firmware: event.target.value })}
                        className="gk-focus w-[130px] rounded-[6px] border border-[var(--border)] bg-[var(--surface)] px-2 py-1 font-mono"
                      />
                    </td>
                    <td className="py-2 pr-2">
                      <select
                        id={simId}
                        aria-label="Estado de SIM *"
                        value={row.simStatus}
                        disabled={locked}
                        onChange={(event) =>
                          updateRow(row.key, {
                            simStatus: event.target.value as IntakeDraft['simStatus'],
                          })
                        }
                        className="gk-focus rounded-[6px] border border-[var(--border)] bg-[var(--surface)] px-2 py-1"
                      >
                        <option value="">Selecciona…</option>
                        <option value="activa">activa</option>
                        <option value="sin_datos">sin_datos</option>
                        <option value="suspendida">suspendida</option>
                      </select>
                    </td>
                    <td className="py-2 pr-2">
                      <select
                        id={unitId}
                        aria-label="Unidad (opcional)"
                        value={row.unitId}
                        disabled={locked || activeUnits.length === 0}
                        onChange={(event) => updateRow(row.key, { unitId: event.target.value })}
                        className="gk-focus rounded-[6px] border border-[var(--border)] bg-[var(--surface)] px-2 py-1"
                      >
                        <option value="">Refacción</option>
                        {activeUnits.map((unit) => (
                          <option key={unit.id} value={unit.id}>
                            {unit.plate ? `${unit.code} · ${unit.plate}` : unit.code}
                          </option>
                        ))}
                      </select>
                      {activeUnits.length === 0 && (
                        <div className="mt-1 text-[11px] text-[var(--ink-muted)]">
                          Sin unidades activas en el catálogo.
                        </div>
                      )}
                    </td>
                    <td className="py-2 pr-2">
                      {row.imeiSource === 'manual' || row.iccidSource === 'manual' ? (
                        <span className="inline-block rounded-full bg-[var(--warn-bg)] px-2 py-0.5 text-[11px] font-bold text-[var(--warn-fg)]">
                          excepción manual
                        </span>
                      ) : (
                        <span className="text-[11.5px] text-[var(--ink-muted)]">escaneo</span>
                      )}
                    </td>
                    <td className="py-2 pr-2">
                      {row.result ? (
                        <div className="space-y-1">
                          <span
                            className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-bold ${resultTone(row.result.status)}`}
                          >
                            {row.result.status}
                          </span>
                          <div
                            className={`text-[11.5px] ${
                              row.result.status === 'rechazada'
                                ? 'text-[var(--danger-fg)]'
                                : 'text-[var(--ink-muted)]'
                            }`}
                          >
                            {row.result.status === 'aceptada'
                              ? `Localizador registrado.${
                                  row.result.manualException
                                    ? ' Origen: excepción manual confirmada.'
                                    : ''
                                }`
                              : row.result.reasonText ?? 'Sin detalle.'}
                          </div>
                          {row.result.status === 'rechazada' && (
                            <div className="text-[11px] text-[var(--ink-muted)]">
                              Sin verificación habilitada
                            </div>
                          )}
                        </div>
                      ) : (
                        <span className="text-[11.5px] text-[var(--ink-muted)]">Pendiente</span>
                      )}
                    </td>
                    <td className="py-2 pr-2">
                      <button
                        type="button"
                        className="gk-focus text-[11.5px] font-semibold text-[var(--danger-fg)] underline disabled:opacity-50"
                        disabled={locked}
                        onClick={() => removeRow(row.key)}
                      >
                        Quitar fila
                      </button>
                    </td>
                  </tr>
                  {(row.imeiSource === 'manual' || row.iccidSource === 'manual') && (
                    <tr>
                      <td colSpan={12} className="pb-3">
                        <label htmlFor={manualInputId} className="inline-flex items-start gap-2 text-[12px]">
                          <input
                            id={manualInputId}
                            type="checkbox"
                            checked={row.manualConfirmed}
                            disabled={locked}
                            aria-invalid={manualCheckedError}
                            aria-describedby={manualCheckedError ? manualErrorId : undefined}
                            onChange={(event) =>
                              updateRow(row.key, { manualConfirmed: event.target.checked })
                            }
                          />
                          <span>
                            {manualLabel(
                              row.imeiSource === 'manual',
                              row.iccidSource === 'manual',
                            )}
                          </span>
                        </label>
                        {manualCheckedError && (
                          <div
                            id={manualErrorId}
                            className="mt-1 text-[11.5px] text-[var(--danger-fg)]"
                          >
                            Marca la confirmación para aceptar la captura manual.
                          </div>
                        )}
                      </td>
                    </tr>
                  )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        )}
      </form>
    </section>
  );
}
