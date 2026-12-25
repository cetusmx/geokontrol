import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import type {
  DeviceDetail,
  DeviceInventoryItem,
  DeviceSimStatus,
  FuelUnitOption,
} from '@geokontrol/core';
import { ApiError, api, formatApiError } from '../../lib/api.js';
import { AuthenticatedPhoto } from './AuthenticatedPhoto.js';
import {
  FMC003_HEALTH_NOTE,
  POSTERIOR_CORRECTIONS_READONLY_NOTE,
  TRACCAR_SYNC_INACTIVE_NOTE,
  TRACCAR_SYNC_NOTE,
  deviceModelValue,
  formatAge,
  photoKindsForModel,
  formatDeviceDate,
  formatDeviceTimestamp,
  formatUnitLabel,
  formatUnitPlain,
  linkEventLabel,
  traccarSyncErrorParts,
  traccarSyncLabel,
  traccarSyncStatus,
  traccarSyncTone,
  verificationLabel,
  verificationTone,
} from './format.js';

type ActionMode = 'link' | 'reassign' | 'replace' | 'unlink' | 'deactivate' | null;

interface DeviceHealthDrawerProps {
  device: DeviceDetail;
  canWrite: boolean;
  units: FuelUnitOption[];
  allDevices: DeviceInventoryItem[];
  serverTime?: string | null;
  refreshing?: boolean;
  onRefresh?: () => void;
  onClose: () => void;
  onMutated: (detail: DeviceDetail, message: string) => void | Promise<void>;
}

interface Banner {
  tone: 'ok' | 'danger' | 'warn';
  text: string;
}

function pillClass(tone: 'ok' | 'warn' | 'danger' | 'neutral'): string {
  if (tone === 'ok') return 'bg-[var(--ok-bg)] text-[var(--ok-fg)]';
  if (tone === 'warn') return 'bg-[var(--warn-bg)] text-[var(--warn-fg)]';
  if (tone === 'danger') return 'bg-[var(--danger-bg)] text-[var(--danger-fg)]';
  return 'bg-[var(--muted)] text-[var(--ink)]';
}

function reportingLabel(status: string): string {
  if (status === 'reportando') return 'reportando';
  if (status === 'mudo') return 'mudo';
  return 'sin telemetría';
}

function reportingTone(status: string): 'ok' | 'warn' | 'neutral' {
  if (status === 'reportando') return 'ok';
  if (status === 'mudo') return 'warn';
  return 'neutral';
}

function simTone(status: DeviceSimStatus): 'ok' | 'warn' | 'danger' {
  if (status === 'activa') return 'ok';
  if (status === 'sin_datos') return 'warn';
  return 'danger';
}

function voltageText(voltageV: number | null): string {
  return voltageV === null ? 'sin dato' : `${voltageV.toFixed(1)} V`;
}

export function DeviceHealthDrawer({
  device,
  canWrite,
  units,
  allDevices,
  serverTime,
  refreshing = false,
  onRefresh,
  onClose,
  onMutated,
}: DeviceHealthDrawerProps) {
  const [actionMode, setActionMode] = useState<ActionMode>(null);
  const [linkUnitId, setLinkUnitId] = useState('');
  const [linkForceConfirm, setLinkForceConfirm] = useState(false);
  const [replaceId, setReplaceId] = useState('');
  const [firmwareOpen, setFirmwareOpen] = useState(false);
  const [firmwareValue, setFirmwareValue] = useState('');
  const [firmwareReason, setFirmwareReason] = useState('');
  const [simOpen, setSimOpen] = useState(false);
  const [simValue, setSimValue] = useState<'' | DeviceSimStatus>('');
  const [submitting, setSubmitting] = useState(false);
  const [banner, setBanner] = useState<Banner | null>(null);

  const activeUnits = units.filter((unit) => unit.isActive);
  const replacementOptions = allDevices.filter(
    (item) => item.id !== device.id && item.isActive && item.unit === null,
  );
  const currentUnit = device.unit ?? device.link?.unit ?? null;
  const selectedLinkUnit = activeUnits.find((unit) => unit.id === linkUnitId);
  const targetOccupant = allDevices.find(
    (item) => item.id !== device.id && item.link?.unit.id === linkUnitId,
  );
  const needsLinkConfirm =
    actionMode === 'reassign' || linkForceConfirm || targetOccupant !== undefined;
  const selectedReplacement = replacementOptions.find((item) => item.id === replaceId);
  const canLinkActive = device.isActive && activeUnits.length > 0;

  const closeAction = () => {
    setActionMode(null);
    setLinkUnitId('');
    setLinkForceConfirm(false);
    setReplaceId('');
  };

  const handleApiError = (err: unknown, fallback: string, field?: string) => {
    if (err instanceof ApiError && err.code === 'DEVICE_CONFIRMATION_REQUIRED') {
      setLinkForceConfirm(true);
    }
    const text =
      err instanceof ApiError
        ? formatApiError(err, fallback)
        : `${fallback} El servicio no respondió.`;
    setBanner({ tone: 'danger', text });
    if (field) {
      // El mensaje de la franja ya resume el campo; no se pierde lo capturado.
      setBanner({ tone: 'danger', text });
    }
  };

  const submitLink = async (event: FormEvent) => {
    event.preventDefault();
    if (!linkUnitId || submitting) return;
    setSubmitting(true);
    setBanner(null);
    const confirm = actionMode === 'reassign' || needsLinkConfirm;
    try {
      const updated = await api.linkDevice(device.id, { unitId: linkUnitId, confirm });
      const unitLabel = selectedLinkUnit
        ? selectedLinkUnit.plate
          ? `${selectedLinkUnit.code} · ${selectedLinkUnit.plate}`
          : selectedLinkUnit.code
        : '';
      const message = confirm
        ? `Reasignación confirmada: localizador ${device.imei} activo en ${unitLabel}. El vínculo anterior se cerró con autor y hora.`
        : `Localizador vinculado a ${unitLabel}. Se registraron autor y hora.`;
      setBanner(null);
      closeAction();
      await onMutated(updated, message);
    } catch (err) {
      handleApiError(err, 'No se pudo vincular el localizador.');
      if (err instanceof ApiError && err.code === 'DEVICE_CONFIRMATION_REQUIRED') {
        setActionMode('reassign');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const submitReplace = async (event: FormEvent) => {
    event.preventDefault();
    if (!replaceId || submitting) return;
    setSubmitting(true);
    setBanner(null);
    try {
      const oldImei = device.imei;
      const unitLabel = currentUnit ? formatUnitPlain(currentUnit) : '';
      const replacementImei = selectedReplacement?.imei ?? '';
      const oldDetail = await api.replaceDevice(device.id, {
        replacementDeviceId: replaceId,
        confirm: true,
      });
      let updated = oldDetail;
      try {
        updated = await api.getDevice(replaceId);
      } catch {
        // La mutación ya quedó confirmada; el refresco del inventario conserva
        // el resultado aunque falle la lectura de la ficha nueva.
      }
      const message = `Repuesto en ${unitLabel}: localizador ${replacementImei} activo; vínculo anterior ${oldImei} cerrado con autor y hora. Se registraron unidad, localizador anterior, localizador nuevo, autor y hora.`;
      setBanner(null);
      closeAction();
      await onMutated(updated, message);
    } catch (err) {
      handleApiError(err, 'No se pudo reemplazar el localizador por repuesto.');
    } finally {
      setSubmitting(false);
    }
  };

  const submitUnlink = async () => {
    if (submitting) return;
    setSubmitting(true);
    setBanner(null);
    try {
      const updated = await api.unlinkDevice(device.id, { confirm: true });
      const message = `Vínculo dado de baja: ${device.imei} queda como refacción activa. Se registraron autor y hora.`;
      setBanner(null);
      closeAction();
      await onMutated(updated, message);
    } catch (err) {
      handleApiError(err, 'No se pudo dar de baja el vínculo.');
    } finally {
      setSubmitting(false);
    }
  };

  const submitDeactivate = async () => {
    if (submitting) return;
    setSubmitting(true);
    setBanner(null);
    try {
      const updated = await api.deactivateDevice(device.id, { confirm: true });
      const message = `Localizador ${device.imei} dado de baja. Se registraron autor y hora; su historial se conserva.`;
      setBanner(null);
      closeAction();
      await onMutated(updated, message);
    } catch (err) {
      handleApiError(err, 'No se pudo dar de baja el localizador.');
    } finally {
      setSubmitting(false);
    }
  };

  const submitFirmware = async (event: FormEvent) => {
    event.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setBanner(null);
    try {
      const updated = await api.updateDeviceFirmware(device.id, {
        firmware: firmwareValue.trim(),
        reason: firmwareReason.trim(),
      });
      const message = `Firmware actualizado a ${updated.health.firmware ?? firmwareValue.trim()}. Se registraron autor, hora y motivo.`;
      setBanner(null);
      setFirmwareOpen(false);
      setFirmwareValue('');
      setFirmwareReason('');
      await onMutated(updated, message);
    } catch (err) {
      handleApiError(err, 'No se pudo cambiar el firmware.');
    } finally {
      setSubmitting(false);
    }
  };

  const submitSim = async (event: FormEvent) => {
    event.preventDefault();
    if (!simValue || submitting) return;
    setSubmitting(true);
    setBanner(null);
    try {
      const updated = await api.updateDeviceSim(device.id, { simStatus: simValue });
      const message = `Estado de SIM actualizado a ${simValue}. Se registraron autor y hora.`;
      setBanner(null);
      setSimOpen(false);
      setSimValue('');
      await onMutated(updated, message);
    } catch (err) {
      handleApiError(err, 'No se pudo cambiar el estado de SIM.');
    } finally {
      setSubmitting(false);
    }
  };

  const activeLink = device.link;
  const activeUnit = device.unit;
  const traccarSync = device.traccarSync;
  const traccarStatus = traccarSyncStatus(traccarSync?.status);
  const traccarError =
    traccarSync && traccarSync.lastError
      ? traccarSyncErrorParts(traccarSync.lastError)
      : null;
  const traccarAttempts =
    traccarSync === undefined || traccarSync === null
      ? 'sin dato'
      : traccarSync.attempts === 0 && traccarSync.lastAttemptAt === null
        ? '0 · sin intentos todavía'
        : String(traccarSync.attempts);

  return (
    <section
      className="rounded-[12px] border border-l-4 border-[var(--border)] border-l-[var(--primary)] bg-[var(--card)] p-4"
      aria-label={`Ficha de salud del localizador ${device.imei}`}
      data-testid="device-health-drawer"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="m-0 text-[18px] font-bold">
            Localizador <span className="font-mono">{device.imei}</span>
          </h2>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-[12px]">
            <span className={`rounded-full px-2 py-0.5 font-bold ${pillClass('neutral')}`}>
              {deviceModelValue(device.model)}
            </span>
            {device.variant && (
              <span className={`rounded-full px-2 py-0.5 font-bold ${pillClass('neutral')}`}>
                {device.variant}
              </span>
            )}
            <span
              className={`rounded-full px-2 py-0.5 font-bold ${
                device.isActive ? pillClass('neutral') : 'bg-[var(--muted)] text-[var(--ink-muted)]'
              }`}
            >
              {device.isActive ? 'activo' : 'inactivo'}
            </span>
            <span className={`rounded-full px-2 py-0.5 font-bold ${pillClass(verificationTone(device.verificationStatus))}`}>
              {verificationLabel(device.verificationStatus)}
            </span>
            {device.capture.manualException && (
              <span className={`rounded-full px-2 py-0.5 font-bold ${pillClass('warn')}`}>
                excepción manual
              </span>
            )}
            {activeUnit ? (
              <span className="text-[var(--ink-muted)]">
                Unidad <strong className="text-[var(--ink)]">{formatUnitLabel(activeUnit)}</strong>
              </span>
            ) : (
              <span className="text-[var(--ink-muted)]">Refacción · sin unidad activa</span>
            )}
            {!canWrite && (
              <span className={`rounded-full px-2 py-0.5 font-bold ${pillClass('neutral')}`}>
                solo lectura
              </span>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {onRefresh && (
            <button
              type="button"
              className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[12.5px] font-semibold"
              onClick={onRefresh}
            >
              Actualizar ahora
            </button>
          )}
          <button
            type="button"
            className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[12.5px] font-semibold"
            onClick={onClose}
          >
            Cerrar
          </button>
        </div>
      </div>

      {serverTime && (
        <p className="tnum mt-1 mb-0 text-[11.5px] text-[var(--ink-muted)]">
          Actualizado {formatDeviceTimestamp(serverTime)} · refresco cada 45 s mientras la pestaña está visible
          {refreshing ? ' · Actualizando salud…' : ''}
        </p>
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

      <div className="mt-4 grid gap-4">
        <section aria-label="Salud del localizador">
          <h3 className="m-0 text-[15px] font-bold">Salud del localizador</h3>
          <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            <div className="rounded-[8px] border border-[var(--border)] p-2.5">
              <div className="text-[11px] uppercase tracking-wide text-[var(--ink-muted)]">Última conexión</div>
              <div className="text-[13px] font-semibold tnum">{formatDeviceDate(device.health.lastSeenAt)}</div>
              <div className="text-[11.5px] text-[var(--ink-muted)]">
                {device.health.lastSeenAt ? formatAge(device.health.lastSeenAgeSeconds) : 'Sin conexión registrada.'}
              </div>
            </div>
            <div className="rounded-[8px] border border-[var(--border)] p-2.5">
              <div className="text-[11px] uppercase tracking-wide text-[var(--ink-muted)]">Último fix válido</div>
              <div className="text-[13px] font-semibold tnum">{formatDeviceDate(device.health.lastFixAt)}</div>
              <div className="text-[11.5px] text-[var(--ink-muted)]">
                {device.health.lastFixAt ? formatAge(device.health.lastFixAgeSeconds) : 'Sin fix registrado.'}
              </div>
            </div>
            <div className="rounded-[8px] border border-[var(--border)] p-2.5">
              <div className="text-[11px] uppercase tracking-wide text-[var(--ink-muted)]">Voltaje</div>
              <div className="text-[13px] font-semibold tnum">{voltageText(device.health.voltageV)}</div>
              <div className="text-[11.5px] text-[var(--ink-muted)]">
                Rango esperado: 11.5–14.5 V (12 V) o 23–28 V (24 V)
              </div>
              {device.health.voltageInRange === false && (
                <div className="text-[11.5px] font-semibold text-[var(--warn-fg)]">fuera de rango</div>
              )}
            </div>
            <div className="rounded-[8px] border border-[var(--border)] p-2.5">
              <div className="text-[11px] uppercase tracking-wide text-[var(--ink-muted)]">Ignición</div>
              <div className="text-[13px] font-semibold">
                {device.health.ignition === null
                  ? 'sin dato'
                  : device.health.ignition
                    ? 'encendida'
                    : 'apagada'}
              </div>
            </div>
            <div className="rounded-[8px] border border-[var(--border)] p-2.5">
              <div className="text-[11px] uppercase tracking-wide text-[var(--ink-muted)]">Velocidad</div>
              <div className="text-[13px] font-semibold tnum">
                {device.health.speedKmh === null ? 'sin dato' : `${device.health.speedKmh} km/h`}
              </div>
            </div>
            <div className="rounded-[8px] border border-[var(--border)] p-2.5">
              <div className="text-[11px] uppercase tracking-wide text-[var(--ink-muted)]">Firmware</div>
              <div className="font-mono text-[13px] font-semibold">
                {device.health.firmware ?? 'sin dato'}
              </div>
              {device.health.firmwareRecordedByName && (
                <div className="text-[11.5px] text-[var(--ink-muted)]">
                  Registrado por {device.health.firmwareRecordedByName} ·{' '}
                  {formatDeviceTimestamp(device.health.firmwareRecordedAt)}
                </div>
              )}
              {device.health.lastReportedFirmware && (
                <div className="text-[11.5px] text-[var(--ink-muted)]">
                  Último reportado: <span className="font-mono">{device.health.lastReportedFirmware}</span>
                </div>
              )}
            </div>
            <div className="rounded-[8px] border border-[var(--border)] p-2.5">
              <div className="text-[11px] uppercase tracking-wide text-[var(--ink-muted)]">SIM · ICCID</div>
              <div className="font-mono text-[13px] font-semibold">{device.iccid ?? 'sin dato'}</div>
              {device.health.simStatus ? (
                <span className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-bold ${pillClass(simTone(device.health.simStatus))}`}>
                  {device.health.simStatus}
                </span>
              ) : (
                <span className="text-[11.5px] text-[var(--ink-muted)]">sin dato</span>
              )}
              {device.health.simStatusUpdatedByName && (
                <div className="text-[11.5px] text-[var(--ink-muted)]">
                  Estado registrado por {device.health.simStatusUpdatedByName} ·{' '}
                  {formatDeviceTimestamp(device.health.simStatusUpdatedAt)}
                </div>
              )}
            </div>
          </div>
          {device.model === 'FMC003' && (
            <p className="mt-2 text-[11.5px] text-[var(--ink-muted)]">{FMC003_HEALTH_NOTE}</p>
          )}
          <p className="mt-2 text-[11.5px] text-[var(--ink-muted)]">
            No se consulta saldo, recarga ni estado con el operador; el estado de la SIM lo registra el
            supervisor.
          </p>

          {canWrite && device.isActive && (
            <div className="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[12.5px] font-semibold"
                onClick={() => {
                  setFirmwareOpen((open) => !open);
                  setSimOpen(false);
                  setFirmwareValue('');
                  setFirmwareReason('');
                }}
              >
                Cambiar firmware
              </button>
              <button
                type="button"
                className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[12.5px] font-semibold"
                onClick={() => {
                  setSimOpen((open) => !open);
                  setFirmwareOpen(false);
                  setSimValue('');
                }}
              >
                Cambiar estado de SIM
              </button>
            </div>
          )}

          {firmwareOpen && canWrite && (
            <form onSubmit={(event) => void submitFirmware(event)} className="mt-2 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-3">
              <div className="grid gap-2 sm:grid-cols-2">
                <label className="flex flex-col gap-1 text-[12px]">
                  Nueva versión *
                  <input
                    aria-label="Nueva versión *"
                    value={firmwareValue}
                    onChange={(event) => setFirmwareValue(event.target.value)}
                    disabled={submitting}
                    className="gk-focus rounded-[6px] border border-[var(--border)] bg-[var(--card)] px-2 py-1 font-mono"
                  />
                </label>
                <label className="flex flex-col gap-1 text-[12px]">
                  Motivo del cambio *
                  <input
                    aria-label="Motivo del cambio *"
                    value={firmwareReason}
                    onChange={(event) => setFirmwareReason(event.target.value)}
                    disabled={submitting}
                    className="gk-focus rounded-[6px] border border-[var(--border)] bg-[var(--card)] px-2 py-1"
                  />
                </label>
              </div>
              <div className="mt-2 flex gap-2">
                <button
                  type="submit"
                  disabled={submitting}
                  className="gk-focus rounded-[8px] bg-[var(--primary)] px-2.5 py-1 text-[12.5px] font-semibold text-[var(--primary-fg)] disabled:opacity-50"
                >
                  Guardar firmware
                </button>
                <button
                  type="button"
                  className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[12.5px] font-semibold"
                  onClick={() => setFirmwareOpen(false)}
                >
                  Cancelar
                </button>
              </div>
            </form>
          )}

          {simOpen && canWrite && (
            <form onSubmit={(event) => void submitSim(event)} className="mt-2 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-3">
              <label className="flex flex-col gap-1 text-[12px]">
                Estado de SIM *
                <select
                  aria-label="Estado de SIM *"
                  value={simValue}
                  onChange={(event) => setSimValue(event.target.value as '' | DeviceSimStatus)}
                  disabled={submitting}
                  className="gk-focus max-w-[220px] rounded-[6px] border border-[var(--border)] bg-[var(--card)] px-2 py-1"
                >
                  <option value="">Selecciona…</option>
                  <option value="activa">activa</option>
                  <option value="sin_datos">sin_datos</option>
                  <option value="suspendida">suspendida</option>
                </select>
              </label>
              <div className="mt-2 flex gap-2">
                <button
                  type="submit"
                  disabled={submitting || simValue === ''}
                  className="gk-focus rounded-[8px] bg-[var(--primary)] px-2.5 py-1 text-[12.5px] font-semibold text-[var(--primary-fg)] disabled:opacity-50"
                >
                  Guardar estado de SIM
                </button>
                <button
                  type="button"
                  className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[12.5px] font-semibold"
                  onClick={() => setSimOpen(false)}
                >
                  Cancelar
                </button>
              </div>
            </form>
          )}

          {device.firmwareChanges.length > 0 && (
            <div className="mt-2 text-[11.5px] text-[var(--ink-muted)]">
              <strong className="text-[var(--ink)]">Cambios de firmware:</strong>
              <ul className="m-0 mt-1 list-none p-0">
                {device.firmwareChanges.map((change) => (
                  <li key={change.id}>
                    <span className="font-mono">{change.previousFirmware ?? '—'}</span> →{' '}
                    <span className="font-mono">{change.newFirmware}</span> · {change.reason} ·{' '}
                    {change.actor.fullName} · {formatDeviceTimestamp(change.changedAt)}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {device.simChanges.length > 0 && (
            <div className="mt-2 text-[11.5px] text-[var(--ink-muted)]">
              <strong className="text-[var(--ink)]">Cambios de SIM:</strong>
              <ul className="m-0 mt-1 list-none p-0">
                {device.simChanges.map((change) => (
                  <li key={change.id}>
                    {change.previousSimStatus ?? '—'} → {change.newSimStatus} ·{' '}
                    {change.actor.fullName} · {formatDeviceTimestamp(change.changedAt)}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>

        <section aria-label="Sincronización con Traccar">
          <h3 className="m-0 text-[15px] font-bold">Sincronización con Traccar</h3>
          <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-[8px] border border-[var(--border)] p-2.5">
              <div className="text-[11px] uppercase tracking-wide text-[var(--ink-muted)]">Estado</div>
              <div className="mt-1">
                {traccarStatus ? (
                  <span
                    role="group"
                    aria-label={`Sincronización con Traccar: ${traccarStatus}`}
                    className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-bold ${pillClass(traccarSyncTone(traccarStatus))}`}
                  >
                    {traccarSyncLabel(traccarStatus)}
                  </span>
                ) : (
                  <span className="text-[12px] text-[var(--ink-muted)]">sin dato</span>
                )}
              </div>
              <div className="text-[11.5px] text-[var(--ink-muted)]">
                Leído de traccarSync; no se deriva de la salud.
              </div>
            </div>
            <div className="rounded-[8px] border border-[var(--border)] p-2.5">
              <div className="text-[11px] uppercase tracking-wide text-[var(--ink-muted)]">Intentos</div>
              <div className="tnum text-[13px] font-semibold">{traccarAttempts}</div>
              <div className="text-[11.5px] text-[var(--ink-muted)]">
                {device.isActive ? 'Reintento automático cada 60 s' : 'Sin reintento mientras esté inactivo'}
              </div>
            </div>
            <div className="rounded-[8px] border border-[var(--border)] p-2.5">
              <div className="text-[11px] uppercase tracking-wide text-[var(--ink-muted)]">
                Último intento
              </div>
              <div className="tnum text-[13px] font-semibold">
                {formatDeviceTimestamp(traccarSync?.lastAttemptAt)}
              </div>
              <div className="text-[11.5px] text-[var(--ink-muted)]">
                Hora local de America/Mexico_City
              </div>
            </div>
            <div className="rounded-[8px] border border-[var(--border)] p-2.5">
              <div className="text-[11px] uppercase tracking-wide text-[var(--ink-muted)]">
                Última sincronización
              </div>
              <div className="tnum text-[13px] font-semibold">
                {formatDeviceTimestamp(traccarSync?.lastSyncedAt)}
              </div>
              <div className="text-[11.5px] text-[var(--ink-muted)]">
                {traccarStatus === 'registrado'
                  ? 'IMEI reconocido en Traccar'
                  : 'Se registra al confirmarse'}
              </div>
            </div>
          </div>
          {traccarError && (
            <div
              role="status"
              className="mt-2 break-words rounded-[8px] border border-[var(--border)] bg-[var(--danger-bg)] px-3 py-2 text-[12.5px] text-[var(--danger-fg)]"
            >
              <strong>Error de sincronización:</strong> {traccarError.readable}
              {traccarError.raw && (
                <div className="mt-1 break-all font-mono text-[11px] whitespace-pre-wrap">
                  {traccarError.raw}
                </div>
              )}
            </div>
          )}
          <p className="mt-2 text-[11.5px] text-[var(--ink-muted)]">{TRACCAR_SYNC_NOTE}</p>
          {!device.isActive && (
            <p className="mt-1 text-[11.5px] text-[var(--ink-muted)]">{TRACCAR_SYNC_INACTIVE_NOTE}</p>
          )}
        </section>

        <section aria-label="Estado de reporte de la unidad (E05)">
          <h3 className="m-0 text-[15px] font-bold">Estado de reporte de la unidad (E05)</h3>
          {device.unitReporting ? (
            <div className="mt-1 flex flex-wrap items-center gap-2 text-[12.5px]">
              <span className={`rounded-full px-2 py-0.5 text-[11.5px] font-bold ${pillClass(reportingTone(device.unitReporting.status))}`}>
                {reportingLabel(device.unitReporting.status)}
              </span>
              <span className="text-[var(--ink-muted)]">
                Última conexión: {formatDeviceDate(device.unitReporting.lastSeenAt)}
              </span>
            </div>
          ) : (
            <div className="mt-1 text-[12.5px] text-[var(--ink-muted)]">sin dato</div>
          )}
          <p className="mt-1 text-[11.5px] text-[var(--ink-muted)]">
            Leído de unit_reporting de E05; no se deriva de la salud del localizador.
          </p>
        </section>

        <section aria-label="Instalación y evidencia">
          <h3 className="m-0 text-[15px] font-bold">Instalación y evidencia</h3>
          <div className="mt-1 grid gap-1 text-[12.5px]">
            <div>Modelo: {deviceModelValue(device.model)}</div>
            <div>Variante: {device.variant ?? 'sin dato'}</div>
            <div>
              Unidad vinculada: {activeUnit ? formatUnitLabel(activeUnit) : 'Refacción · sin unidad activa'}
            </div>
            {device.installation ? (
              <>
                <div>
                  Instaló: {device.installation.installedByName} ·{' '}
                  {formatDeviceTimestamp(device.installation.installedAt)}
                </div>
                <div>
                  Revisó: {device.installation.reviewedByName ?? 'pendiente'} ·{' '}
                  {device.installation.reviewedAt
                    ? formatDeviceTimestamp(device.installation.reviewedAt)
                    : 'sin revisión'}
                </div>
                <div>
                  Instalación: {formatDeviceTimestamp(device.installation.installedAt)}
                  {device.installation.reviewedAt
                    ? ` · Revisión: ${formatDeviceTimestamp(device.installation.reviewedAt)}`
                    : ''}
                </div>
              </>
            ) : (
              <div>Sin instalación firmada.</div>
            )}
            <div className="mt-1 grid gap-2 sm:grid-cols-2" aria-label="Fotos de instalación">
              {photoKindsForModel(device.model).map((kind) => (
                <AuthenticatedPhoto
                  key={kind}
                  deviceId={device.id}
                  imei={device.imei}
                  kind={kind}
                  meta={device.photos?.[kind] ?? null}
                />
              ))}
            </div>
            <section aria-label="Correcciones posteriores" className="mt-2">
              <h4 className="m-0 text-[13px] font-bold">Correcciones posteriores</h4>
              {(device.posteriorCorrections ?? []).length === 0 ? (
                <p className="mt-1 mb-0 text-[12px] text-[var(--ink-muted)]">
                  Sin correcciones posteriores.
                </p>
              ) : (
                <ul className="m-0 mt-1 list-none space-y-1 p-0">
                  {(device.posteriorCorrections ?? []).map((defect) => (
                    <li key={defect.id} className="rounded-[8px] border border-[var(--border)] p-2">
                      <div>
                        <strong>Defecto:</strong> {defect.description}
                      </div>
                      {defect.correction && (
                        <div>
                          <strong>Corrección:</strong> {defect.correction}
                        </div>
                      )}
                      <div className="text-[11px] text-[var(--ink-muted)]">
                        Estado {defect.status} · Registró {defect.recordedBy.fullName} ·{' '}
                        {formatDeviceTimestamp(defect.recordedAt)}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              <p className="mt-1 mb-0 text-[11.5px] text-[var(--ink-muted)]">
                {POSTERIOR_CORRECTIONS_READONLY_NOTE}
              </p>
            </section>
            {activeUnit && activeUnit.isActive && device.isActive ? (
              <Link
                to={`/dispositivos/verificacion/${device.id}`}
                className="gk-focus w-fit font-semibold text-[var(--primary)] underline"
              >
                Ver verificación
              </Link>
            ) : (
              <div className="text-[var(--ink-muted)]">
                Vincula el localizador a una unidad activa para verificar en sitio.
              </div>
            )}
            {!activeUnit && (
              <div className="text-[11.5px] text-[var(--ink-muted)]">
                Mientras no tenga unidad activa queda fuera de la línea diaria y del conteo de KR-3.1.
              </div>
            )}
          </div>
        </section>

        <section aria-label="Vínculo vigente e historial">
          <h3 className="m-0 text-[15px] font-bold">Vínculo vigente e historial</h3>
          <div className="mt-1 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-2.5 text-[12.5px]">
            {activeLink ? (
              <>
                Vínculo vigente: <strong>{formatUnitLabel(activeLink.unit)}</strong> · localizador{' '}
                <span className="font-mono">{device.imei}</span> · alta por{' '}
                {activeLink.linkedBy.fullName} · {formatDeviceTimestamp(activeLink.linkedAt)}. Una
                unidad tiene un solo localizador vigente.
              </>
            ) : (
              <>Sin vínculo vigente · Refacción.</>
            )}
          </div>
          <div className="mt-2 text-[12.5px]">
            <h4 className="m-0 text-[13px] font-bold">Historial de vínculos</h4>
            {device.linksHistory.length === 0 ? (
              <p className="mt-1 mb-0 text-[var(--ink-muted)]">Sin historial de vínculos.</p>
            ) : (
              <ul className="m-0 mt-1 list-none space-y-1 p-0" data-testid="device-links-history">
                {device.linksHistory.map((link) => (
                  <li key={link.id} className="border-b border-[var(--border)] pb-1">
                    <span className="font-semibold">{linkEventLabel(link.eventType)}</span> ·{' '}
                    {formatUnitLabel(link.unit)} · alta {link.linkedBy.fullName} ·{' '}
                    {formatDeviceTimestamp(link.linkedAt)}
                    {link.unlinkedAt && (
                      <>
                        {' '}· cierre {link.unlinkedBy?.fullName ?? '—'} ·{' '}
                        {formatDeviceTimestamp(link.unlinkedAt)} · motivo {link.closeReason ?? '—'}
                      </>
                    )}
                    {link.replacedDeviceId && (
                      <> · anterior <span className="font-mono">{link.replacedDeviceId}</span></>
                    )}
                    {link.replacedByDeviceId && (
                      <> · nuevo <span className="font-mono">{link.replacedByDeviceId}</span></>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
          <p className="mt-2 text-[11.5px] text-[var(--ink-muted)]">
            Los puntos y viajes ya guardados de la unidad no se editan ni se borran; cada punto
            conserva su localizador de procedencia (AD-2, INV-17).
          </p>
        </section>

        <section aria-label="Acciones de supervisor">
          <h3 className="m-0 text-[15px] font-bold">Acciones de supervisor</h3>
          {!canWrite ? (
            <p className="mt-1 text-[12.5px] text-[var(--ink-muted)]">
              Solo lectura: no hay acciones de alta, vínculo, reasignación, verificación, firmware,
              SIM ni baja.
            </p>
          ) : !device.isActive ? (
            <p className="mt-1 text-[12.5px] text-[var(--ink-muted)]">
              Localizador inactivo: no se puede vincular, reasignar, reemplazar, cambiar firmware/SIM
              ni verificar. Su historial sigue consultable.
            </p>
          ) : (
            <>
              <div className="mt-2 flex flex-wrap gap-2">
                {!activeLink && (
                  <button
                    type="button"
                    disabled={!canLinkActive}
                    className="gk-focus rounded-[8px] bg-[var(--primary)] px-2.5 py-1 text-[12.5px] font-semibold text-[var(--primary-fg)] disabled:opacity-50"
                    onClick={() => {
                      setActionMode('link');
                      setLinkUnitId('');
                      setLinkForceConfirm(false);
                    }}
                  >
                    Vincular a unidad
                  </button>
                )}
                {activeLink && (
                  <button
                    type="button"
                    disabled={!canLinkActive}
                    className="gk-focus rounded-[8px] bg-[var(--primary)] px-2.5 py-1 text-[12.5px] font-semibold text-[var(--primary-fg)] disabled:opacity-50"
                    onClick={() => {
                      setActionMode('reassign');
                      setLinkUnitId('');
                      setLinkForceConfirm(false);
                    }}
                  >
                    Reasignar a otra unidad
                  </button>
                )}
                {activeLink && (
                  <button
                    type="button"
                    className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[12.5px] font-semibold"
                    onClick={() => {
                      setActionMode('replace');
                      setReplaceId(replacementOptions[0]?.id ?? '');
                    }}
                  >
                    Reemplazar por repuesto
                  </button>
                )}
                {activeLink && (
                  <button
                    type="button"
                    className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[12.5px] font-semibold"
                    onClick={() => setActionMode('unlink')}
                  >
                    Dar de baja vínculo
                  </button>
                )}
                <button
                  type="button"
                  className="gk-focus rounded-[8px] border border-[var(--danger-fg)] bg-[var(--danger-bg)] px-2.5 py-1 text-[12.5px] font-semibold text-[var(--danger-fg)]"
                  onClick={() => setActionMode('deactivate')}
                >
                  Dar de baja localizador
                </button>
              </div>

              {(actionMode === 'link' || actionMode === 'reassign') && (
                <form
                  onSubmit={(event) => void submitLink(event)}
                  className="mt-2 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-3"
                >
                  <h4 className="m-0 text-[13.5px] font-bold">
                    {needsLinkConfirm ? 'Confirmar reasignación' : 'Vincular a unidad'}
                  </h4>
                  <label className="mt-2 flex max-w-[320px] flex-col gap-1 text-[12px]">
                    Unidad destino *
                    <select
                      aria-label="Unidad destino *"
                      value={linkUnitId}
                      onChange={(event) => {
                        setLinkUnitId(event.target.value);
                        setLinkForceConfirm(false);
                      }}
                      disabled={submitting || activeUnits.length === 0}
                      className="gk-focus rounded-[6px] border border-[var(--border)] bg-[var(--card)] px-2 py-1"
                    >
                      <option value="">Selecciona…</option>
                      {activeUnits.map((unit) => (
                        <option key={unit.id} value={unit.id}>
                          {unit.plate ? `${unit.code} · ${unit.plate}` : unit.code}
                        </option>
                      ))}
                    </select>
                  </label>
                  {activeUnits.length === 0 && (
                    <div className="mt-1 text-[11.5px] text-[var(--ink-muted)]">
                      Sin unidades activas en el catálogo.
                    </div>
                  )}
                  {needsLinkConfirm && selectedLinkUnit && (
                    <div className="mt-2 space-y-1 text-[12px]">
                      <p className="m-0">
                        <strong>Localizador:</strong> <span className="font-mono">{device.imei}</span>{' '}
                        (MCIB0)
                        {activeLink && (
                          <>
                            {' '}— vínculo vigente en {formatUnitPlain(activeLink.unit)}.
                          </>
                        )}
                      </p>
                      <p className="m-0">
                        <strong>Unidad destino:</strong>{' '}
                        {selectedLinkUnit.plate
                          ? `${selectedLinkUnit.code} · ${selectedLinkUnit.plate}`
                          : selectedLinkUnit.code}
                        .
                      </p>
                      {activeLink && (
                        <p className="m-0">
                          Al confirmar se cerrará el vínculo con {formatUnitPlain(activeLink.unit)} con
                          autor y hora y se activará en{' '}
                          {selectedLinkUnit.plate
                            ? `${selectedLinkUnit.code} · ${selectedLinkUnit.plate}`
                            : selectedLinkUnit.code}
                          .
                        </p>
                      )}
                      {targetOccupant && (
                        <p className="m-0">
                          La unidad destino ya tiene el localizador{' '}
                          <span className="font-mono">{targetOccupant.imei}</span>; se cerrará su
                          vínculo con autor y hora.
                        </p>
                      )}
                      <p className="m-0 rounded-[6px] bg-[var(--warn-bg)] px-2 py-1 text-[11.5px] text-[var(--warn-fg)]">
                        Los puntos y viajes ya guardados de ambas unidades no se modifican ni se
                        dividen; cada punto conserva su localizador de procedencia.
                      </p>
                    </div>
                  )}
                  <div className="mt-2 flex gap-2">
                    <button
                      type="submit"
                      disabled={submitting || !linkUnitId}
                      className="gk-focus rounded-[8px] bg-[var(--primary)] px-2.5 py-1 text-[12.5px] font-semibold text-[var(--primary-fg)] disabled:opacity-50"
                    >
                      {needsLinkConfirm ? 'Confirmar reasignación' : 'Vincular'}
                    </button>
                    <button
                      type="button"
                      className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[12.5px] font-semibold"
                      onClick={closeAction}
                    >
                      Cancelar
                    </button>
                  </div>
                </form>
              )}

              {actionMode === 'replace' && activeLink && (
                <form
                  onSubmit={(event) => void submitReplace(event)}
                  className="mt-2 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-3"
                >
                  <h4 className="m-0 text-[13.5px] font-bold">
                    Reemplazar por repuesto en {formatUnitPlain(activeLink.unit)}
                  </h4>
                  <label className="mt-2 flex max-w-[380px] flex-col gap-1 text-[12px]">
                    Localizador de repuesto *
                    <select
                      aria-label="Localizador de repuesto *"
                      value={replaceId}
                      onChange={(event) => setReplaceId(event.target.value)}
                      disabled={submitting || replacementOptions.length === 0}
                      className="gk-focus rounded-[6px] border border-[var(--border)] bg-[var(--card)] px-2 py-1"
                    >
                      <option value="">Selecciona…</option>
                      {replacementOptions.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.imei} · {item.variant ?? 'MCIB0'} · Refacción
                        </option>
                      ))}
                    </select>
                  </label>
                  {replacementOptions.length === 0 && (
                    <div className="mt-1 text-[11.5px] text-[var(--ink-muted)]">
                      No hay localizadores de repuesto disponibles en inventario.
                    </div>
                  )}
                  <div className="mt-2 space-y-1 text-[12px]">
                    <p className="m-0">
                      Se cerrará el vínculo vigente del localizador{' '}
                      <span className="font-mono">{device.imei}</span> y se activará{' '}
                      <span className="font-mono">{selectedReplacement?.imei ?? 'el repuesto'}</span>{' '}
                      en {formatUnitPlain(activeLink.unit)}.
                    </p>
                    <p className="m-0">
                      Se registrarán unidad, localizador anterior, localizador nuevo, autor y hora.
                    </p>
                    <p className="m-0 rounded-[6px] bg-[var(--muted)] px-2 py-1 text-[11.5px]">
                      Los puntos y viajes ya guardados de la unidad no se editan ni se borran; cada
                      punto conserva su localizador de procedencia.
                    </p>
                  </div>
                  <div className="mt-2 flex gap-2">
                    <button
                      type="submit"
                      disabled={submitting || !replaceId || replacementOptions.length === 0}
                      className="gk-focus rounded-[8px] bg-[var(--primary)] px-2.5 py-1 text-[12.5px] font-semibold text-[var(--primary-fg)] disabled:opacity-50"
                    >
                      Confirmar repuesto
                    </button>
                    <button
                      type="button"
                      className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[12.5px] font-semibold"
                      onClick={closeAction}
                    >
                      Cancelar
                    </button>
                  </div>
                </form>
              )}

              {actionMode === 'unlink' && activeLink && (
                <div className="mt-2 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-3">
                  <p className="m-0 text-[12.5px]">
                    ¿Dar de baja el vínculo de <span className="font-mono">{device.imei}</span> con{' '}
                    {formatUnitLabel(activeLink.unit)}? La unidad quedará sin localizador vigente. Se
                    guardarán autor y hora; los puntos y viajes ya guardados no cambian.
                  </p>
                  <div className="mt-2 flex gap-2">
                    <button
                      type="button"
                      disabled={submitting}
                      className="gk-focus rounded-[8px] bg-[var(--primary)] px-2.5 py-1 text-[12.5px] font-semibold text-[var(--primary-fg)] disabled:opacity-50"
                      onClick={() => void submitUnlink()}
                    >
                      Confirmar baja de vínculo
                    </button>
                    <button
                      type="button"
                      className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[12.5px] font-semibold"
                      onClick={closeAction}
                    >
                      Cancelar
                    </button>
                  </div>
                </div>
              )}

              {actionMode === 'deactivate' && (
                <div className="mt-2 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-3">
                  <p className="m-0 text-[12.5px]">
                    ¿Dar de baja el localizador <span className="font-mono">{device.imei}</span>?
                    Quedará inactivo y no aparecerá en la línea diaria ni en KR-3.1; sus fotos,
                    verificación e historial se conservan para auditoría. Se guardarán autor y hora.
                  </p>
                  <div className="mt-2 flex gap-2">
                    <button
                      type="button"
                      disabled={submitting}
                      className="gk-focus rounded-[8px] bg-[var(--danger-fg)] px-2.5 py-1 text-[12.5px] font-semibold text-[var(--card)] disabled:opacity-50"
                      onClick={() => void submitDeactivate()}
                    >
                      Confirmar baja
                    </button>
                    <button
                      type="button"
                      className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[12.5px] font-semibold"
                      onClick={closeAction}
                    >
                      Cancelar
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </section>
      </div>
    </section>
  );
}
