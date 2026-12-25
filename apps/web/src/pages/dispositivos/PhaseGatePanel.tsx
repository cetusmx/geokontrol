import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  DeviceEligibleTrip,
  DeviceFixtureExport,
  DeviceGateResponse,
  DeviceGateSignalStatus,
} from '@geokontrol/core';
import { ApiError, api, formatApiError } from '../../lib/api.js';
import { PHASE_GATE_MODEL_NOTE } from './format.js';
import { formatCloseDateLong, formatDeviceDate } from './format.js';

interface PhaseGatePanelProps {
  canWrite: boolean;
}

function pillClass(tone: 'ok' | 'warn' | 'danger' | 'neutral'): string {
  if (tone === 'ok') return 'bg-[var(--ok-bg)] text-[var(--ok-fg)]';
  if (tone === 'warn') return 'bg-[var(--warn-bg)] text-[var(--warn-fg)]';
  if (tone === 'danger') return 'bg-[var(--danger-bg)] text-[var(--danger-fg)]';
  return 'bg-[var(--muted)] text-[var(--ink)]';
}

function statusPillText(status: DeviceGateSignalStatus): string {
  return status === 'verde' ? 'en verde' : 'en rojo';
}

function formatPercent(ratio: number | null): string {
  if (ratio === null || !Number.isFinite(ratio)) return 'sin dato';
  const pct = ratio * 100;
  return `${Number.isInteger(pct) ? pct.toFixed(0) : pct.toFixed(1)} %`;
}

function displayThreshold(label: string): string {
  return label.replace(/^<=/, '≤');
}

function sourceText(source: string): string {
  if (source === 'unit_reporting') {
    return 'Leído de unit_reporting de E05 en las últimas 24 h; no se recalcula.';
  }
  if (source === 'trip_verdicts') {
    return 'Leído de trip_verdicts de E05; E07 solo cuenta y muestra, sin recalcular.';
  }
  if (source === 'device_reviews') {
    return 'Revisión del mismo día de E07.';
  }
  return source;
}

function tripLabelFromFilename(filename: string): string {
  const match = /^traza-real-V(\d+)-/i.exec(filename);
  return match ? `V-${match[1]}` : filename;
}

function triggerBrowserDownload(filename: string, content: string): void {
  const canUseObjectUrl = typeof URL.createObjectURL === 'function';
  const url = canUseObjectUrl
    ? URL.createObjectURL(new Blob([content], { type: 'application/json' }))
    : `data:application/json;charset=utf-8,${encodeURIComponent(content)}`;
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  if (canUseObjectUrl && typeof URL.revokeObjectURL === 'function') {
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}

function eligibleTripLabel(trip: DeviceEligibleTrip): string {
  return `V-${trip.tripNumber} · ${trip.unit.code} · ${formatCloseDateLong(trip.operationalDate)} · veredicto completo`;
}

function ExportRecord({
  lastExport,
  timezone,
}: {
  lastExport: DeviceFixtureExport;
  timezone: string;
}) {
  return (
    <div className="mt-2 rounded-[10px] border border-[var(--border)] bg-[var(--surface)] p-3 text-[12.5px]">
      <b>Registro de exportación</b>
      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
        <span>
          Viaje <span className="font-mono font-semibold">{tripLabelFromFilename(lastExport.filename)}</span>
        </span>
        <span>·</span>
        <span>
          Autor <b>{lastExport.exportedBy.fullName}</b>
        </span>
        <span>·</span>
        <span>
          Hora <b className="tabular-nums">{formatDeviceDate(lastExport.exportedAt, timezone)}</b>
        </span>
        <span>·</span>
        <span>
          Huella <span className="font-mono break-all">{lastExport.sha256Hex}</span>
        </span>
        <span>·</span>
        <span>
          Archivo <span className="font-mono">{lastExport.filename}</span>
        </span>
      </div>
      <div className="mt-1 text-[11.5px] leading-snug text-[var(--ink-muted)]">
        La exportación no modifica telemetría, ruta planeada ni veredicto (INV-10, INV-17).
      </div>
    </div>
  );
}

export function PhaseGatePanel({ canWrite }: PhaseGatePanelProps) {
  const [gate, setGate] = useState<DeviceGateResponse | null>(null);
  const [eligible, setEligible] = useState<DeviceEligibleTrip[]>([]);
  const [eligibleLoading, setEligibleLoading] = useState(canWrite);
  const [eligibleError, setEligibleError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<'load' | 'forbidden' | null>(null);
  const [selectedTripId, setSelectedTripId] = useState('');
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportedFilename, setExportedFilename] = useState<string | null>(null);
  const [refreshError, setRefreshError] = useState(false);
  const loadSeqRef = useRef(0);
  const eligibleSeqRef = useRef(0);

  const loadEligible = useCallback(async () => {
    if (!canWrite) {
      setEligible([]);
      setEligibleLoading(false);
      setEligibleError(false);
      return;
    }
    const seq = eligibleSeqRef.current + 1;
    eligibleSeqRef.current = seq;
    setEligibleLoading(true);
    setEligibleError(false);
    try {
      const response = await api.listEligibleDeviceTrips({ limit: 50 });
      if (seq !== eligibleSeqRef.current) return;
      setEligible(response.items);
      setEligibleLoading(false);
      setSelectedTripId((current) =>
        current && response.items.some((item) => item.tripId === current)
          ? current
          : (response.items[0]?.tripId ?? ''),
      );
    } catch {
      if (seq !== eligibleSeqRef.current) return;
      setEligible([]);
      setEligibleError(true);
      setEligibleLoading(false);
    }
  }, [canWrite]);

  const loadGate = useCallback(async () => {
    const seq = loadSeqRef.current + 1;
    loadSeqRef.current = seq;
    setLoading(true);
    setLoadError(null);
    try {
      const response = await api.getDeviceGate();
      if (seq !== loadSeqRef.current) return;
      setGate(response);
      setLoading(false);
    } catch (error) {
      if (seq !== loadSeqRef.current) return;
      setLoading(false);
      setLoadError(error instanceof ApiError && error.status === 403 ? 'forbidden' : 'load');
    }
  }, []);

  useEffect(() => {
    void loadGate();
    void loadEligible();
  }, [loadGate, loadEligible]);

  const refreshAfterExport = useCallback(async () => {
    try {
      const [nextGate, nextEligible] = await Promise.all([
        api.getDeviceGate(),
        api.listEligibleDeviceTrips({ limit: 50 }),
      ]);
      setGate(nextGate);
      setEligible(nextEligible.items);
      setEligibleLoading(false);
      setEligibleError(false);
      setSelectedTripId((current) =>
        current && nextEligible.items.some((item) => item.tripId === current)
          ? current
          : (nextEligible.items[0]?.tripId ?? ''),
      );
      setRefreshError(false);
    } catch {
      setRefreshError(true);
    }
  }, []);

  const handleExport = async () => {
    if (!canWrite || !selectedTripId || exporting) return;
    const tripIdToExport = selectedTripId;
    setExporting(true);
    setExportError(null);
    setExportedFilename(null);
    setRefreshError(false);
    try {
      const downloaded = await api.exportDeviceFixture(tripIdToExport);
      triggerBrowserDownload(downloaded.filename, downloaded.content);
      setExportedFilename(downloaded.filename);
      const optimisticExportedAt = new Date().toISOString();
      setGate((current) =>
        current
          ? {
              ...current,
              capture: {
                ...current.capture,
                status: 'exportada',
                exportCount: current.capture.exportCount + 1,
              },
            }
          : current,
      );
      setEligible((current) =>
        current.map((item) =>
          item.tripId === tripIdToExport
            ? {
                ...item,
                exported: true,
                exportCount: item.exportCount + 1,
                lastExportedAt: optimisticExportedAt,
              }
            : item,
        ),
      );
      await refreshAfterExport();
    } catch (error) {
      const message = formatApiError(error, 'el servicio no respondió').replace(/\.+$/, '');
      setExportError(message);
    } finally {
      setExporting(false);
    }
  };

  if (loading && !gate) {
    return (
      <section
        className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-4"
        data-testid="phase-gate-panel"
      >
        <p className="m-0 text-[11px] font-bold uppercase tracking-wide text-[var(--ink-muted)]">
          Dispositivos
        </p>
        <h2 className="m-0 text-[17px] font-bold">Puerta entre fases</h2>
        <div role="status" aria-label="Cargando puerta Fase 1" className="mt-3 space-y-2">
          <div className="h-3 w-2/5 animate-pulse rounded bg-[var(--muted)]" />
          <div className="h-16 animate-pulse rounded bg-[var(--muted)]" />
          <div className="grid gap-2 md:grid-cols-3">
            <div className="h-24 animate-pulse rounded bg-[var(--muted)]" />
            <div className="h-24 animate-pulse rounded bg-[var(--muted)]" />
            <div className="h-24 animate-pulse rounded bg-[var(--muted)]" />
          </div>
          <span className="sr-only">Cargando puerta Fase 1…</span>
        </div>
      </section>
    );
  }

  if (loadError === 'forbidden') {
    return (
      <section
        className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-4"
        data-testid="phase-gate-panel"
      >
        <h2 className="m-0 text-[16px] font-bold">Puerta entre fases</h2>
        <div
          role="alert"
          className="mt-3 rounded-[8px] border border-[var(--warn-fg)] bg-[var(--warn-bg)] px-3 py-2 text-[13px] text-[var(--warn-fg)]"
        >
          <b>Sin permiso para Dispositivos.</b> La puerta Fase 1 no está disponible para tu rol;
          solo supervisor y dueño la consultan.
        </div>
      </section>
    );
  }

  if (loadError === 'load' && !gate) {
    return (
      <section
        className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-4"
        data-testid="phase-gate-panel"
      >
        <p className="m-0 text-[11px] font-bold uppercase tracking-wide text-[var(--ink-muted)]">
          Puerta entre fases · Fase 1
        </p>
        <h2 className="m-0 text-[16px] font-bold">Puerta Fase 1</h2>
        <div
          role="alert"
          className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-[var(--border)] bg-[var(--danger-bg)] px-3 py-2 text-[13px] text-[var(--danger-fg)]"
        >
          <span>No se pudo cargar la puerta Fase 1.</span>
          <button
            type="button"
            className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[12px] font-semibold text-[var(--ink)]"
            onClick={() => void loadGate()}
          >
            Reintentar
          </button>
        </div>
      </section>
    );
  }

  if (!gate) return null;

  const reporting = gate.signals.reportingUnits;
  const continuity = gate.signals.continuity;
  const defects = gate.signals.installationDefects;
  const timezone = gate.settings.timezone;
  const pendingSignals: string[] = [];
  if (reporting.status === 'rojo') {
    pendingSignals.push(
      reporting.denominator > 0
        ? `unidades reportando (${reporting.reportingUnits} de ${reporting.denominator})`
        : `unidades reportando (${reporting.detail})`,
    );
  }
  if (continuity.status === 'rojo') {
    pendingSignals.push(
      continuity.nonExcludedTrips > 0
        ? `veredicto de continuidad (${continuity.completeTrips} de ${continuity.nonExcludedTrips})`
        : 'veredicto de continuidad (sin viajes no excluidos)',
    );
  }
  if (defects.status === 'rojo') {
    pendingSignals.push(
      defects.reviewedUnits > 0
        ? `defectos de instalación (${defects.correctedUnits} de ${defects.reviewedUnits})`
        : 'defectos de instalación (sin revisiones firmadas)',
    );
  }
  const unitThresholdText =
    gate.phase === 'fase_1' ? '10 de 10 unidades' : '≥ 95 % de la tanda';
  const lastExport = gate.capture.lastExport;
  const selectedTrip = eligible.find((item) => item.tripId === selectedTripId);

  return (
    <div className="flex flex-col gap-3" data-testid="phase-gate-panel">
      <section className="rounded-[12px] border border-[var(--border)] bg-[var(--card)]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-4 py-3">
          <div>
            <p className="m-0 text-[11px] font-bold uppercase tracking-wide text-[var(--ink-muted)]">
              Puerta entre fases · {gate.phaseLabel}
            </p>
            <h2 className="m-0 text-[17px] font-bold">Puerta {gate.phaseLabel}</h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-block rounded-full px-2.5 py-0.5 text-[11px] font-bold ${pillClass(
                gate.gateOpen ? 'ok' : 'warn',
              )}`}
            >
              {gate.gateOpen ? 'abierta' : 'cerrada'}
            </span>
            <span
              className={`inline-block rounded-full px-2.5 py-0.5 text-[11px] font-bold ${pillClass('neutral')}`}
            >
              solo lectura
            </span>
          </div>
        </div>
        <div className="px-4 py-3">
          <p className="m-0 text-[13px] font-semibold">
            {gate.gateOpen
              ? 'Abierta: las tres señales están en verde.'
              : 'Cerrada: falta que las tres señales estén en verde.'}
          </p>
          {!gate.gateOpen && pendingSignals.length > 0 && (
            <p className="mt-1 mb-0 text-[12.5px] text-[var(--ink-muted)]">
              Pendiente: {pendingSignals.join(', ')}.
            </p>
          )}
          <p className="mt-2 mb-0 text-[12px] leading-snug text-[var(--ink-muted)]">
            Semáforo de solo lectura con las tres señales de la hoja de instalación. La puerta abre
            solo con las tres en verde; no modifica umbrales ni datos de E05.
          </p>
          <p className="mt-1 mb-0 text-[12px] leading-snug text-[var(--ink-muted)]">
            {PHASE_GATE_MODEL_NOTE}
          </p>
          <p className="mt-1 mb-0 text-[12px] text-[var(--ink-muted)]">
            Fase vigente: {gate.phaseLabel} · Umbral de unidades: {unitThresholdText} · Defectos:{' '}
            {defects.thresholdLabel} · Lectura: {formatDeviceDate(gate.readAt, timezone)}
          </p>
        </div>
      </section>

      <div className="grid gap-3 md:grid-cols-3" data-testid="gate-signals">
        <article
          className="flex flex-col gap-1.5 rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-3.5 shadow-[var(--shadow)]"
          style={{
            borderTopWidth: 4,
            borderTopColor: reporting.status === 'verde' ? 'var(--ok-fg)' : 'var(--danger-fg)',
          }}
          data-testid="gate-signal-reporting"
        >
          <div className="flex items-start justify-between gap-2">
            <h3 className="m-0 text-[13px] font-bold">Unidades reportando (KR-3.1)</h3>
            <span
              className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-bold ${pillClass(
                reporting.status === 'verde' ? 'ok' : 'danger',
              )}`}
            >
              {statusPillText(reporting.status)}
            </span>
          </div>
          <div className="text-[20px] font-bold tracking-[-0.01em] tabular-nums">
            {reporting.denominator > 0
              ? `${reporting.reportingUnits} de ${reporting.denominator}`
              : `${reporting.reportingUnits} unidades`}
          </div>
          <div className="text-[12px] leading-snug text-[var(--ink-muted)]">
            {reporting.ratio !== null && (
              <>
                <b className="text-[var(--ink)]">{formatPercent(reporting.ratio)}</b> ·{' '}
              </>
            )}
            {reporting.detail}
            <br />
            <span>Umbral: </span>
            <span>{reporting.thresholdLabel}</span>
          </div>
          <div className="mt-auto border-t border-[var(--border)] pt-1.5 text-[11.5px] leading-snug text-[var(--ink-muted)]">
            <span>Fuente: {reporting.source} · </span>
            <span>{sourceText(reporting.source)}</span>
          </div>
        </article>

        <article
          className="flex flex-col gap-1.5 rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-3.5 shadow-[var(--shadow)]"
          style={{
            borderTopWidth: 4,
            borderTopColor: continuity.status === 'verde' ? 'var(--ok-fg)' : 'var(--danger-fg)',
          }}
          data-testid="gate-signal-continuity"
        >
          <div className="flex items-start justify-between gap-2">
            <h3 className="m-0 text-[13px] font-bold">Veredicto de continuidad</h3>
            <span
              className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-bold ${pillClass(
                continuity.status === 'verde' ? 'ok' : 'danger',
              )}`}
            >
              {statusPillText(continuity.status)}
            </span>
          </div>
          <div className="text-[20px] font-bold tracking-[-0.01em] tabular-nums">
            {continuity.completeTrips} de {continuity.nonExcludedTrips} viajes
          </div>
          <div className="text-[12px] leading-snug text-[var(--ink-muted)]">
            <b className="text-[var(--ink)]">{formatPercent(continuity.ratio)}</b> con veredicto
            completo · {continuity.detail}
            <br />
            <span>Umbral: </span>
            <span>{continuity.thresholdLabel}</span>
          </div>
          <div className="mt-auto border-t border-[var(--border)] pt-1.5 text-[11.5px] leading-snug text-[var(--ink-muted)]">
            <span>Fuente: {continuity.source} · </span>
            <span>{sourceText(continuity.source)}</span>
          </div>
        </article>

        <article
          className="flex flex-col gap-1.5 rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-3.5 shadow-[var(--shadow)]"
          style={{
            borderTopWidth: 4,
            borderTopColor: defects.status === 'verde' ? 'var(--ok-fg)' : 'var(--danger-fg)',
          }}
          data-testid="gate-signal-defects"
        >
          <div className="flex items-start justify-between gap-2">
            <h3 className="m-0 text-[13px] font-bold">Defectos de instalación corregidos</h3>
            <span
              className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-bold ${pillClass(
                defects.status === 'verde' ? 'ok' : 'danger',
              )}`}
            >
              {statusPillText(defects.status)}
            </span>
          </div>
          <div className="text-[20px] font-bold tracking-[-0.01em] tabular-nums">
            {defects.correctedUnits} de {defects.reviewedUnits} unidades corregidas
          </div>
          <div className="text-[12px] leading-snug text-[var(--ink-muted)]">
            <b className="text-[var(--ink)]">{formatPercent(defects.ratio)}</b> de unidades
            corregidas · {defects.detail}
            <br />
            <span>Umbral: </span>
            <span>{displayThreshold(defects.thresholdLabel)}</span>
            {displayThreshold(defects.thresholdLabel) !== defects.thresholdLabel && (
              <span className="sr-only"> {defects.thresholdLabel}</span>
            )}
          </div>
          <div className="mt-auto border-t border-[var(--border)] pt-1.5 text-[11.5px] leading-snug text-[var(--ink-muted)]">
            <span>Fuente: {defects.source} · </span>
            <span>{sourceText(defects.source)}</span>
          </div>
        </article>
      </div>

      <section
        className="rounded-[12px] border border-[var(--border)] bg-[var(--card)]"
        aria-label="Captura de traza real para E08"
        data-testid="gate-export-card"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-4 py-3">
          <div>
            <h3 className="m-0 text-[15px] font-bold">Captura de traza real para E08</h3>
            <div className="text-[12.5px] text-[var(--ink-muted)]">
              Estado de compuerta E08: {gate.capture.status === 'exportada' ? 'exportada' : 'pendiente'}
            </div>
          </div>
          <span
            className={`inline-block rounded-full px-2.5 py-0.5 text-[11px] font-bold ${pillClass(
              gate.capture.status === 'exportada' ? 'ok' : 'warn',
            )}`}
          >
            {gate.capture.status === 'exportada' ? 'exportada' : 'captura pendiente'}
          </span>
        </div>
        <div className="px-4 py-3">
          <p className="mt-0 text-[11.5px] leading-snug text-[var(--ink-muted)]">
            El fixture JSON versionado de un viaje cerrado con veredicto completo incluye puntos del
            localizador, eventos de geocerca, versión de ruta vigente y metadatos del viaje; no
            incluye sobres crudos de Traccar. Es el entregable de E07 que desbloquea el cierre de
            E08-S1 y de E08.
          </p>

          {exportedFilename && (
            <div
              role="status"
              className="mt-2 rounded-[8px] border border-[var(--ok-fg)] bg-[var(--ok-bg)] px-3 py-2 text-[12.5px] text-[var(--ok-fg)]"
            >
              <b>Fixture exportado:</b> archivo{' '}
              <span className="font-mono">{exportedFilename}</span> descargado. Se registraron viaje,
              autor, hora y huella; es el entregable de E07 que desbloquea E08-S1 y E08.
            </div>
          )}

          {exportError && (
            <div
              role="alert"
              className="mt-2 rounded-[8px] border border-[var(--danger-fg)] bg-[var(--danger-bg)] px-3 py-2 text-[12.5px] text-[var(--danger-fg)]"
            >
              No se exportó el fixture: {exportError}.
            </div>
          )}

          {refreshError && (
            <div
              role="alert"
              className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-[var(--warn-fg)] bg-[var(--warn-bg)] px-3 py-2 text-[12.5px] text-[var(--warn-fg)]"
            >
              <span>
                La exportación se registró, pero no se pudo actualizar la puerta y el registro.
              </span>
              <button
                type="button"
                className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[12px] font-semibold text-[var(--ink)]"
                onClick={() => void refreshAfterExport()}
              >
                Reintentar
              </button>
            </div>
          )}

          {lastExport && <ExportRecord lastExport={lastExport} timezone={timezone} />}

          {canWrite ? (
            <div className="mt-3">
              <div className="form-grid grid gap-3 md:grid-cols-3">
                <div className="md:col-span-2">
                  <label className="flex flex-col gap-1 text-[11px] font-bold uppercase tracking-wide text-[var(--ink-muted)]">
                    Viaje elegible *
                    <select
                      aria-label="Viaje elegible"
                      value={selectedTripId}
                      disabled={eligibleLoading || eligible.length === 0 || exporting}
                      onChange={(event) => setSelectedTripId(event.target.value)}
                      className="gk-focus mono min-h-[34px] w-full rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2 text-[12px] text-[var(--ink)]"
                    >
                      {eligible.length === 0 ? (
                        <option value="">Sin viajes elegibles</option>
                      ) : (
                        eligible.map((trip) => (
                          <option key={trip.tripId} value={trip.tripId}>
                            {eligibleTripLabel(trip)}
                          </option>
                        ))
                      )}
                    </select>
                    <span className="text-[11.5px] font-normal normal-case tracking-normal text-[var(--ink-muted)]">
                      Solo se puede exportar un viaje cerrado con veredicto completo.
                    </span>
                  </label>
                </div>
                <div className="flex flex-col justify-end">
                  <button
                    type="button"
                    onClick={() => void handleExport()}
                    disabled={
                      exporting ||
                      !selectedTripId ||
                      eligibleLoading ||
                      eligible.length === 0
                    }
                    className="gk-focus inline-flex min-h-[34px] w-full items-center justify-center rounded-[8px] border border-[var(--primary)] bg-[var(--primary)] px-3 text-[12.5px] font-semibold text-[var(--primary-fg)] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {exporting ? 'Exportando…' : 'Exportar fixture'}
                  </button>
                </div>
              </div>
              {selectedTrip && eligibleLoading === false && (
                <p className="mt-1.5 mb-0 text-[11.5px] text-[var(--ink-muted)]">
                  Seleccionado: {eligibleTripLabel(selectedTrip)}
                  {selectedTrip.exported
                    ? ` · ${selectedTrip.exportCount} ${selectedTrip.exportCount === 1 ? 'exportación' : 'exportaciones'}`
                    : ''}
                </p>
              )}
              {eligibleLoading && (
                <p className="mt-1.5 mb-0 text-[11.5px] text-[var(--ink-muted)]">
                  Cargando viajes elegibles…
                </p>
              )}
              {!eligibleLoading && eligibleError && (
                <p role="alert" className="mt-1.5 mb-0 text-[12px] font-semibold text-[var(--danger-fg)]">
                  No se pudieron cargar los viajes elegibles.{' '}
                  <button
                    type="button"
                    className="gk-focus underline"
                    onClick={() => void loadEligible()}
                  >
                    Reintentar
                  </button>
                </p>
              )}
              {!eligibleLoading && !eligibleError && eligible.length === 0 && (
                <p className="mt-1.5 mb-0 text-[12.5px] text-[var(--ink-muted)]">
                  Sin viajes cerrados con veredicto completo disponibles.
                </p>
              )}
            </div>
          ) : (
            <div className="mt-2 rounded-[10px] border border-[var(--border)] bg-[var(--surface)] p-2.5 text-[12px] text-[var(--ink-muted)]">
              Solo el supervisor exporta el fixture. El estado y el registro son de solo lectura
              para el dueño.
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
