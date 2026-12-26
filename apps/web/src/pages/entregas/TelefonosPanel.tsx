import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  ERROR_CODES,
  formatTripFolio,
  getTodayInTimezone,
  isPermanentQueueErrorCode,
  type CreateMobileDeviceResponse,
  type DiscardInstruction,
  type MobileDeviceDetail,
  type MobileDeviceListResponse,
  type MobileDeviceStatus,
  type MobileDeviceSummary,
  type QueueItemKind,
  type ReportedQueueItem,
  type TripSummary,
} from '@geokontrol/core';
import { ApiError, api, formatApiError } from '../../lib/api.js';
import { APP_TIMEZONE, formatDateTime } from '../../lib/datetime.js';
import { QrCode } from './QrCode.js';

type ResultStrip = { tone: 'ok' | 'warn' | 'danger'; message: string } | null;
type PanelMode = 'create' | 'reissue';

const STATUS_LABELS: Record<MobileDeviceStatus, string> = {
  pendiente_canje: 'pendiente de canje',
  vinculado: 'vinculado',
  revocado: 'revocado',
};

function statusPillClass(status: MobileDeviceStatus): string {
  if (status === 'vinculado') return 'bg-[var(--ok-bg)] text-[var(--ok-fg)]';
  if (status === 'pendiente_canje') return 'bg-[var(--warn-bg)] text-[var(--warn-fg)]';
  return 'bg-[var(--danger-bg)] text-[var(--danger-fg)]';
}

function tripLabel(device: MobileDeviceSummary): string {
  const trip = device.publishedTrip;
  if (!trip) return 'Sin viaje publicado';
  return `${formatTripFolio(trip.tripNumber)} · ${trip.unit.code} · ${trip.status}`;
}

function tripOptionLabel(trip: TripSummary): string {
  const stops = `${trip.stopCount} parada${trip.stopCount === 1 ? '' : 's'}`;
  const deliveries = `${trip.deliveryCount} pedido${trip.deliveryCount === 1 ? '' : 's'}`;
  return `${formatTripFolio(trip.tripNumber)} · ${trip.unit.code} · ${trip.status} · ${stops} · ${deliveries}`;
}

const QUEUE_KIND_LABELS: Record<QueueItemKind, string> = {
  delivery_event: 'entrega',
  gps_point: 'punto GPS',
  close_signal: 'señal de cierre',
};

const DELIVERY_VIA_LABELS: Record<string, string> = {
  canje: 'canje',
  route_sheet: 'hoja de ruta',
  sync: 'sincronización',
};

function discardStatusLabel(instruction: DiscardInstruction): string {
  if (instruction.status === 'aplicada') return 'aplicada';
  if (instruction.status === 'entregada') return 'entregada, pendiente de acuse';
  return 'instrucción pendiente de entrega al sincronizar o re-vincular';
}

export function TelefonosPanel() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialPhone = searchParams.get('phone');
  const initialTrip = searchParams.get('trip');

  const [list, setList] = useState<MobileDeviceListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [statusFilter, setStatusFilter] = useState<MobileDeviceStatus | ''>('');
  const [search, setSearch] = useState('');

  const [trips, setTrips] = useState<TripSummary[]>([]);
  const [tripsLoaded, setTripsLoaded] = useState(false);

  const [selectedId, setSelectedId] = useState<string | null>(initialPhone);
  const [detail, setDetail] = useState<MobileDeviceDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const [panelMode, setPanelMode] = useState<PanelMode>('create');
  const [targetDeviceId, setTargetDeviceId] = useState<string | null>(null);
  const [targetAlias, setTargetAlias] = useState<string>('');
  const [alias, setAlias] = useState('Teléfono 01');
  const [aliasTouched, setAliasTouched] = useState(false);
  const [tripId, setTripId] = useState(initialTrip ?? '');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [issued, setIssued] = useState<CreateMobileDeviceResponse | null>(null);
  const [result, setResult] = useState<ResultStrip>(
    initialTrip
      ? { tone: 'warn', message: 'Selecciona el viaje y genera el código de emparejamiento.' }
      : null,
  );
  const [busy, setBusy] = useState(false);

  const [aliasDraft, setAliasDraft] = useState('');
  const [confirmRevoke, setConfirmRevoke] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [discardQuantity, setDiscardQuantity] = useState('');
  const [elementTarget, setElementTarget] = useState<ReportedQueueItem | null>(null);
  const [elementReason, setElementReason] = useState('');
  const [elementError, setElementError] = useState<string | null>(null);
  const [publishOtherOpen, setPublishOtherOpen] = useState(false);
  const [publishTripId, setPublishTripId] = useState('');

  const loadList = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setLoadError(null);
      setForbidden(false);
      try {
        const response = await api.listMobileDevices(
          {
            status: statusFilter || undefined,
            search: search.trim() || undefined,
          },
          { signal },
        );
        setList(response);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        if (err instanceof ApiError && (err.status === 403 || err.code === ERROR_CODES.FORBIDDEN)) {
          setForbidden(true);
        } else {
          setLoadError(formatApiError(err, 'No se pudieron cargar los teléfonos.'));
        }
      } finally {
        setLoading(false);
      }
    },
    [statusFilter, search],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadList(controller.signal);
    return () => controller.abort();
  }, [loadList, refreshKey]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const response = await api.listTrips({
          date: getTodayInTimezone(APP_TIMEZONE),
          limit: 200,
        });
        if (!active) return;
        setTrips(
          response.items.filter(
            (trip) => trip.status === 'asignado' || trip.status === 'en_curso',
          ),
        );
      } catch {
        if (active) setTrips([]);
      } finally {
        if (active) setTripsLoaded(true);
      }
    })();
    return () => {
      active = false;
    };
  }, [refreshKey]);

  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      return;
    }
    const controller = new AbortController();
    setDetailLoading(true);
    setDetailError(null);
    api
      .getMobileDevice(selectedId, { signal: controller.signal })
      .then((response) => {
        setDetail(response);
        setAliasDraft(response.alias);
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setDetailError(formatApiError(err, 'No se pudo cargar el detalle del teléfono.'));
      })
      .finally(() => setDetailLoading(false));
    return () => controller.abort();
  }, [selectedId, refreshKey]);

  const eligibleTrips = trips;

  useEffect(() => {
    if (!tripsLoaded || !tripId) return;
    if (!trips.some((trip) => trip.id === tripId)) {
      setTripId('');
    }
  }, [tripsLoaded, trips, tripId]);

  useEffect(() => {
    if (panelMode !== 'create' || issued || aliasTouched || !list) return;
    const nextNumber = list.counts.total + 1;
    setAlias(`Teléfono ${String(nextNumber).padStart(2, '0')}`);
  }, [list, panelMode, issued, aliasTouched]);

  const selectDevice = (id: string | null) => {
    if (id !== selectedId) setDetail(null);
    setSelectedId(id);
    setConfirmRevoke(false);
    setConfirmDiscard(false);
    setPublishOtherOpen(false);
    setDiscardQuantity('');
    setElementTarget(null);
    setElementReason('');
    setElementError(null);
    setDetailError(null);
    const next = new URLSearchParams(searchParams);
    if (id) next.set('phone', id);
    else next.delete('phone');
    setSearchParams(next, { replace: true });
  };

  const openCreatePanel = () => {
    setPanelMode('create');
    setTargetDeviceId(null);
    setTargetAlias('');
    setIssued(null);
    setFieldErrors({});
    setAliasTouched(false);
    const nextNumber = (list?.counts.total ?? 0) + 1;
    setAlias(`Teléfono ${String(nextNumber).padStart(2, '0')}`);
    setTripId('');
  };

  const openReissuePanel = (
    device: MobileDeviceSummary,
    mode: 'revalidate' | 'other',
  ) => {
    setPanelMode('reissue');
    setTargetDeviceId(device.id);
    setTargetAlias(device.alias);
    setIssued(null);
    setFieldErrors({});
    setPublishOtherOpen(false);
    setTripId(mode === 'revalidate' ? (device.publishedTrip?.tripId ?? '') : '');
    setResult({
      tone: 'warn',
      message:
        mode === 'revalidate'
          ? 'Genera un código nuevo para re-vincular este teléfono. La cola local se conserva.'
          : 'Al canjear el nuevo código, la hoja visible se reemplaza sin borrar la cola local.',
    });
  };

  const handlePairingSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setResult(null);
    const errors: Record<string, string> = {};
    if (panelMode === 'create') {
      if (!alias.trim()) errors.alias = 'Ingresa el alias operativo del teléfono.';
      if (alias.trim().length > 60) errors.alias = 'El alias no puede exceder 60 caracteres.';
    }
    if (!tripId) errors.tripId = 'Selecciona el viaje publicado.';
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setBusy(true);
    try {
      const response =
        panelMode === 'create'
          ? await api.createMobileDevice({ alias: alias.trim(), tripId })
          : await api.createMobilePairingCode(targetDeviceId!, { tripId });
      setIssued(response);
      setResult({
        tone: 'ok',
        message:
          panelMode === 'create'
            ? 'Código de emparejamiento generado. El teléfono queda pendiente de canje.'
            : 'Código de emparejamiento reemitido. El código anterior no usado queda invalidado.',
      });
      setSelectedId(response.device.id);
      setRefreshKey((key) => key + 1);
    } catch (err) {
      if (err instanceof ApiError && err.code === ERROR_CODES.MOBILE_TRIP_ALREADY_PAIRED) {
        setResult({
          tone: 'danger',
          message:
            err.message ||
            'El viaje ya tiene otro teléfono activo o un código pendiente de canje.',
        });
        setFieldErrors({ tripId: err.message });
      } else if (err instanceof ApiError && err.code === ERROR_CODES.PAIRING_TRIP_NOT_ELIGIBLE) {
        setResult({
          tone: 'danger',
          message: 'El viaje debe estar asignado o en curso para publicar un teléfono.',
        });
      } else {
        setResult({
          tone: 'danger',
          message: formatApiError(err, 'No se pudo generar el código de emparejamiento.'),
        });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleReissueCurrent = async () => {
    if (!issued) return;
    setBusy(true);
    setResult(null);
    try {
      const response = await api.createMobilePairingCode(issued.device.id, {
        tripId: issued.pairingCode.tripId,
      });
      setIssued(response);
      setResult({
        tone: 'ok',
        message: 'Código reemitido. El código anterior no usado queda invalidado.',
      });
      setRefreshKey((key) => key + 1);
    } catch (err) {
      setResult({
        tone: 'danger',
        message: formatApiError(err, 'No se pudo reemitir el código.'),
      });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveAlias = async () => {
    if (!detail) return;
    setBusy(true);
    setResult(null);
    try {
      const updated = await api.updateMobileDevice(detail.id, { alias: aliasDraft.trim() });
      setDetail(updated);
      setAliasDraft(updated.alias);
      setResult({ tone: 'ok', message: 'Alias operativo actualizado.' });
      setRefreshKey((key) => key + 1);
    } catch (err) {
      setResult({
        tone: 'danger',
        message: formatApiError(err, 'No se pudo actualizar el alias.'),
      });
    } finally {
      setBusy(false);
    }
  };

  const handleRevoke = async () => {
    if (!detail) return;
    setBusy(true);
    setResult(null);
    try {
      const updated = await api.revokeMobileDevice(detail.id);
      setDetail(updated);
      setConfirmRevoke(false);
      setResult({
        tone: 'ok',
        message:
          'Teléfono revocado. El acceso se cortó al instante y la cola local se conserva en el teléfono.',
      });
      setRefreshKey((key) => key + 1);
    } catch (err) {
      setResult({
        tone: 'danger',
        message: formatApiError(err, 'No se pudo revocar el teléfono.'),
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDiscard = async () => {
    if (!detail) return;
    const quantity = Number(discardQuantity);
    setBusy(true);
    setResult(null);
    try {
      const instruction = await api.createMobileDiscardInstruction(detail.id, { quantity });
      setConfirmDiscard(false);
      setDiscardQuantity('');
      setResult({
        tone: 'ok',
        message: `Instrucción registrada: descartar hasta ${instruction.quantity} elemento${instruction.quantity === 1 ? '' : 's'} al re-vincular.`,
      });
      setRefreshKey((key) => key + 1);
    } catch (err) {
      setResult({
        tone: 'danger',
        message: formatApiError(err, 'No se pudo registrar la instrucción de descarte.'),
      });
    } finally {
      setBusy(false);
    }
  };

  const handleElementDiscard = async () => {
    if (!detail || !elementTarget) return;
    const reason = elementReason.trim();
    if (!reason) {
      setElementError('El motivo es obligatorio para instruir el descarte por elemento.');
      return;
    }
    if (reason.length > 500) {
      setElementError('El motivo no puede exceder 500 caracteres.');
      return;
    }
    setElementError(null);
    setBusy(true);
    setResult(null);
    try {
      const instruction = await api.createMobileDiscardInstruction(detail.id, {
        itemId: elementTarget.id,
        itemKind: elementTarget.kind,
        ...(elementTarget.errorCode ? { itemErrorCode: elementTarget.errorCode } : {}),
        reason,
      });
      setElementTarget(null);
      setElementReason('');
      setResult({
        tone: 'ok',
        message: `Instrucción por elemento registrada: ${QUEUE_KIND_LABELS[instruction.itemKind ?? elementTarget.kind]} ${elementTarget.id.slice(0, 8)}… con motivo obligatorio, autor y hora del servidor. Se entregará al sincronizar, abrir la hoja o re-vincular.`,
      });
      setRefreshKey((key) => key + 1);
    } catch (err) {
      setResult({
        tone: 'danger',
        message: formatApiError(err, 'No se pudo registrar la instrucción de descarte por elemento.'),
      });
    } finally {
      setBusy(false);
    }
  };

  const handlePublishOther = async (event: FormEvent) => {
    event.preventDefault();
    if (!detail) return;
    if (!publishTripId) {
      setResult({ tone: 'danger', message: 'Selecciona el viaje publicado.' });
      return;
    }
    setBusy(true);
    setResult(null);
    try {
      const response = await api.createMobilePairingCode(detail.id, {
        tripId: publishTripId,
      });
      setIssued(response);
      setPublishOtherOpen(false);
      setPublishTripId('');
      setResult({
        tone: 'ok',
        message:
          'Código generado para publicar otro viaje. Al canjearlo se reemplaza la hoja visible sin borrar la cola local.',
      });
      setRefreshKey((key) => key + 1);
    } catch (err) {
      if (err instanceof ApiError && err.code === ERROR_CODES.MOBILE_TRIP_ALREADY_PAIRED) {
        setResult({ tone: 'danger', message: err.message });
      } else {
        setResult({
          tone: 'danger',
          message: formatApiError(err, 'No se pudo generar el código para otro viaje.'),
        });
      }
    } finally {
      setBusy(false);
    }
  };

  const knownQueue = detail?.lastQueue?.total ?? 0;
  const alreadyInstructed =
    detail?.discardInstructions
      .filter((instruction) => instruction.status !== 'aplicada')
      .reduce((sum, instruction) => sum + instruction.quantity, 0) ?? 0;
  const discardBalance = Math.max(0, knownQueue - alreadyInstructed);
  const reportedQueueItems = detail?.queueItems ?? [];
  const activeElementIds = new Set(
    (detail?.discardInstructions ?? [])
      .filter(
        (instruction) =>
          instruction.scope === 'elemento' &&
          instruction.status !== 'aplicada' &&
          instruction.itemId,
      )
      .map((instruction) => instruction.itemId!),
  );

  if (forbidden) {
    return (
      <section
        role="region"
        aria-label="Sin permiso"
        className="rounded-[12px] border border-[var(--danger-fg)] bg-[var(--danger-bg)] p-6 text-[var(--danger-fg)]"
      >
        <h2 className="m-0 text-[18px] font-bold">Sin permiso</h2>
        <p className="mt-2 text-[13px]">
          Solo el supervisor puede administrar los teléfonos de campo.
        </p>
      </section>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {result && (
        <div
          role={result.tone === 'danger' ? 'alert' : 'status'}
          className={`rounded-[8px] border px-3 py-2 text-[12.5px] ${
            result.tone === 'ok'
              ? 'border-[var(--ok-fg)] bg-[var(--ok-bg)] text-[var(--ok-fg)]'
              : result.tone === 'warn'
                ? 'border-[var(--warn-fg)] bg-[var(--warn-bg)] text-[var(--warn-fg)]'
                : 'border-[var(--danger-fg)] bg-[var(--danger-bg)] text-[var(--danger-fg)]'
          }`}
        >
          {result.message}
        </div>
      )}

      <section
        aria-label="Emparejar teléfono y publicar viaje"
        className="rounded-[12px] border border-[var(--border)] border-l-4 border-l-[var(--accent)] bg-[var(--surface)] p-3"
      >
        {issued ? (
          <div aria-label="Código generado" className="flex flex-col gap-3">
            <div>
              <h2 className="m-0 text-[14px] font-bold">Código de emparejamiento generado</h2>
              <p className="mt-1 text-[12px] text-[var(--ink-muted)]">
                Alias: <strong>{issued.device.alias}</strong> · Viaje:{' '}
                <strong>
                  {formatTripFolio(issued.pairingCode.tripNumber)} ·{' '}
                  {issued.pairingCode.tripId}
                </strong>
                . El teléfono solo verá la hoja de ruta de ese viaje.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-4 rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-3">
              <QrCode
                value={issued.pairingCode.pairingUri}
                label={`Código QR de emparejamiento para ${formatTripFolio(issued.pairingCode.tripNumber)}`}
              />
              <div className="flex flex-col gap-1.5">
                <span className="text-[11px] font-bold uppercase tracking-wide text-[var(--ink-muted)]">
                  Código de emparejamiento
                </span>
                <div className="font-mono text-[22px] font-bold tracking-[0.08em]">
                  {issued.pairingCode.code}
                </div>
                <div className="flex flex-wrap gap-1.5 text-[11px] font-bold">
                  <span className="rounded-full bg-[var(--warn-bg)] px-2.5 py-0.5 text-[var(--warn-fg)]">
                    pendiente de canje
                  </span>
                  <span className="rounded-full border border-dashed border-[var(--border)] px-2.5 py-0.5">
                    un solo uso
                  </span>
                  <span className="rounded-full border border-dashed border-[var(--border)] px-2.5 py-0.5">
                    vigencia corta
                  </span>
                </div>
                <p className="m-0 text-[12px] text-[var(--ink-muted)]">
                  <strong>
                    Vigente hasta {formatDateTime(issued.pairingCode.expiresAt)} ({APP_TIMEZONE}).
                  </strong>{' '}
                  Código temporal de un solo uso, de vigencia corta. Se invalida al canjearlo o al
                  expirar. Un solo código activo por viaje/dispositivo. El teléfono lo captura
                  escaneando el QR o escribiendo el código; no hay cuenta ni contraseña de operador.
                </p>
                <p className="m-0 text-[11.5px] text-[var(--ink-muted)]">
                  El QR se acompaña siempre del código en texto para captura manual.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleReissueCurrent()}
                className="gk-focus h-9 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3 text-[12.5px] font-semibold"
              >
                Generar código nuevo
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setIssued(null);
                  openCreatePanel();
                }}
                className="gk-focus h-9 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3 text-[12.5px] font-semibold"
              >
                Cancelar
              </button>
              <span className="text-[11.5px] text-[var(--ink-muted)]">
                Al generar uno nuevo, el código anterior deja de servir. Reemitir es acción del
                supervisor.
              </span>
            </div>
          </div>
        ) : (
          <form onSubmit={(event) => void handlePairingSubmit(event)} className="flex flex-col gap-3">
            <div>
              <h2 className="m-0 text-[14px] font-bold">
                {panelMode === 'reissue'
                  ? targetAlias
                    ? `Publicar o re-vincular · ${targetAlias}`
                    : 'Publicar otro viaje'
                  : 'Emparejar teléfono y publicar viaje'}
              </h2>
              <p className="mt-1 text-[12px] text-[var(--ink-muted)]">
                {panelMode === 'create'
                  ? 'El código se emite para un solo viaje publicado (asignado o en curso). El teléfono solo verá la hoja de ruta de ese viaje; no hay cuenta ni contraseña de operador.'
                  : 'Al canjear el nuevo código, la hoja visible se reemplaza sin borrar la cola local.'}
              </p>
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              {panelMode === 'create' && (
                <label className="flex flex-col gap-1 text-[12.5px]">
                  <span className="text-[11.5px] font-bold">
                    Alias del teléfono <span className="text-[var(--danger-fg)]">*</span>
                  </span>
                  <input
                    value={alias}
                    onChange={(event) => {
                      setAliasTouched(true);
                      setAlias(event.target.value);
                    }}
                    maxLength={60}
                    aria-invalid={Boolean(fieldErrors.alias)}
                    aria-describedby={fieldErrors.alias ? 'alias-error' : 'alias-hint'}
                    className="h-9 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 text-[13px]"
                  />
                  <span id="alias-hint" className="text-[11px] text-[var(--ink-muted)]">
                    Etiqueta operativa editable con valor sugerido; no identifica al operador. La
                    identidad del operador sale del viaje y su corrección.
                  </span>
                  {fieldErrors.alias && (
                    <span id="alias-error" className="text-[11.5px] font-bold text-[var(--danger-fg)]">
                      {fieldErrors.alias}
                    </span>
                  )}
                </label>
              )}
              <label className={`flex flex-col gap-1 text-[12.5px] ${panelMode === 'create' ? '' : 'md:col-span-2'}`}>
                <span className="text-[11.5px] font-bold">
                  Viaje publicado <span className="text-[var(--danger-fg)]">*</span>
                </span>
                <select
                  value={tripId}
                  onChange={(event) => setTripId(event.target.value)}
                  disabled={tripsLoaded && eligibleTrips.length === 0}
                  aria-invalid={Boolean(fieldErrors.tripId)}
                  aria-describedby={fieldErrors.tripId ? 'trip-error' : 'trip-hint'}
                  className="h-9 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 text-[13px]"
                >
                  <option value="">
                    {tripsLoaded && eligibleTrips.length === 0
                      ? 'Sin viajes publicados (asignados o en curso).'
                      : 'Selecciona un viaje'}
                  </option>
                  {eligibleTrips.map((trip) => (
                    <option key={trip.id} value={trip.id}>
                      {tripOptionLabel(trip)}
                    </option>
                  ))}
                </select>
                <span id="trip-hint" className="text-[11px] text-[var(--ink-muted)]">
                  Solo viajes asignados o en curso. El código temporal es de un solo uso, de
                  vigencia corta, y se invalida al canjear o expirar; un solo código activo por
                  viaje/dispositivo.
                </span>
                {fieldErrors.tripId && (
                  <span id="trip-error" className="text-[11.5px] font-bold text-[var(--danger-fg)]">
                    {fieldErrors.tripId}
                  </span>
                )}
              </label>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="submit"
                disabled={busy || (tripsLoaded && eligibleTrips.length === 0)}
                className="gk-focus h-9 rounded-[8px] border border-[var(--primary)] bg-[var(--primary)] px-3 text-[12.5px] font-semibold text-[var(--primary-fg)] disabled:opacity-55"
              >
                {busy ? 'Generando…' : 'Generar código de emparejamiento'}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  if (panelMode === 'reissue') {
                    openCreatePanel();
                    setResult(null);
                  } else {
                    setAlias(`Teléfono ${String((list?.counts.total ?? 0) + 1).padStart(2, '0')}`);
                    setTripId('');
                    setFieldErrors({});
                  }
                }}
                className="gk-focus h-9 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3 text-[12.5px] font-semibold"
              >
                Cancelar
              </button>
              {tripsLoaded && eligibleTrips.length === 0 && (
                <span className="text-[11.5px] text-[var(--ink-muted)]">
                  Sin viajes publicados. Programa o arma un viaje en Despacho y vuelve a intentar.
                </span>
              )}
            </div>
          </form>
        )}
      </section>

      <section
        aria-label="Teléfonos de campo"
        className="overflow-hidden rounded-[12px] border border-[var(--border)] bg-[var(--card)]"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] px-3 py-2.5">
          <div>
            <h2 className="m-0 text-[15px] font-bold">Teléfonos de campo</h2>
            <p className="m-0 mt-1 text-[11.5px] text-[var(--ink-muted)]">
              Los teléfonos de campo no son localizadores de Dispositivos. El alias es una etiqueta
              operativa y no identifica al operador.
            </p>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <label className="flex flex-col gap-1 text-[11.5px]">
              <span className="font-bold">Estado</span>
              <select
                aria-label="Filtrar por estado"
                value={statusFilter}
                onChange={(event) => setStatusFilter(event.target.value as MobileDeviceStatus | '')}
                className="h-9 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2 text-[12.5px]"
              >
                <option value="">Todos</option>
                <option value="vinculado">vinculado</option>
                <option value="pendiente_canje">pendiente de canje</option>
                <option value="revocado">revocado</option>
              </select>
            </label>
            <label className="flex flex-col gap-1 text-[11.5px]">
              <span className="font-bold">Buscar</span>
              <input
                aria-label="Buscar teléfono"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Alias"
                className="h-9 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2 text-[12.5px]"
              />
            </label>
            <button
              type="button"
              onClick={() => setRefreshKey((key) => key + 1)}
              className="gk-focus h-9 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3 text-[12.5px] font-semibold"
            >
              Actualizar
            </button>
          </div>
        </div>

        {loading && !list ? (
          <div role="status" className="p-5 text-[13px] text-[var(--ink-muted)]">
            Cargando teléfonos…
          </div>
        ) : loadError ? (
          <div role="alert" className="flex flex-col items-start gap-2 p-5">
            <div className="rounded-[8px] border border-[var(--danger-fg)] bg-[var(--danger-bg)] px-3 py-2 text-[12.5px] text-[var(--danger-fg)]">
              {loadError}
            </div>
            <button
              type="button"
              onClick={() => setRefreshKey((key) => key + 1)}
              className="gk-focus h-9 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3 text-[12.5px] font-semibold"
            >
              Reintentar
            </button>
          </div>
        ) : !list || list.items.length === 0 ? (
          <div className="p-7 text-center">
            <div className="text-[14px] font-bold">
              {list && list.counts.total > 0
                ? 'Sin resultados con estos filtros.'
                : 'Sin teléfonos emparejados.'}
            </div>
            <div className="mx-auto mt-1 max-w-[60ch] text-[12.5px] text-[var(--ink-muted)]">
              {list && list.counts.total > 0
                ? 'Limpia los filtros o amplía la búsqueda.'
                : 'Genera un código temporal de un solo uso para vincular el primer teléfono a un viaje publicado.'}
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table aria-label="Teléfonos de campo emparejados" className="w-full border-collapse">
              <thead>
                <tr className="border-b border-[var(--border)] bg-[var(--surface)] text-left text-[11px] font-bold uppercase tracking-wide text-[var(--ink-muted)]">
                  <th scope="col" className="px-3 py-2">Teléfono</th>
                  <th scope="col" className="px-3 py-2">Estado</th>
                  <th scope="col" className="px-3 py-2">Viaje publicado</th>
                  <th scope="col" className="px-3 py-2">Último contacto / sincronización</th>
                  <th scope="col" className="px-3 py-2">Cola pendiente · último conteo conocido</th>
                  <th scope="col" className="px-3 py-2">Acciones</th>
                </tr>
              </thead>
              <tbody>
                {list.items.map((device) => {
                  const selected = device.id === selectedId;
                  const revoked = device.status === 'revocado';
                  return (
                    <tr
                      key={device.id}
                      className={`border-b border-[var(--border)] align-top text-[12.5px] ${
                        selected ? 'bg-[var(--muted)]' : ''
                      }`}
                    >
                      <td className="px-3 py-2">
                        <button
                          type="button"
                          onClick={() => selectDevice(device.id)}
                          className="gk-focus text-left font-bold underline-offset-2 hover:underline"
                        >
                          {device.alias}
                        </button>
                        <span className="block text-[11px] text-[var(--ink-muted)]">
                          {device.deviceModel || 'sin dato'}
                          {device.appVersion ? ` · app ${device.appVersion} (${device.appBuild ?? 0})` : ''}{' '}
                          · alias operativo (no identifica al operador)
                        </span>
                        {device.updateRequired && (
                          <span className="mt-1 inline-block rounded-full bg-[var(--warn-bg)] px-2 py-0.5 text-[10.5px] font-bold text-[var(--warn-fg)]">
                            actualización requerida
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        <span
                          className={`inline-block rounded-full px-2.5 py-0.5 text-[11px] font-bold ${statusPillClass(device.status)}`}
                        >
                          {STATUS_LABELS[device.status]}
                        </span>
                        {device.activeCode && (
                          <span className="mt-1 block text-[11px] text-[var(--ink-muted)]">
                            Código {device.activeCode.expired ? 'expirado' : 'vigente'} hasta{' '}
                            {formatDateTime(device.activeCode.expiresAt)}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        {device.publishedTrip ? (
                          <span className="inline-block rounded-full bg-[var(--muted)] px-2.5 py-0.5 text-[11px] font-bold">
                            {tripLabel(device)}
                          </span>
                        ) : (
                          <span className="text-[var(--ink-muted)]">Sin viaje publicado</span>
                        )}
                      </td>
                      <td className="px-3 py-2 tabular-nums">
                        {formatDateTime(device.lastContactAt)}
                        <span className="block text-[11px] text-[var(--ink-muted)]">
                          Última sincronización: {formatDateTime(device.lastSyncAt)}
                        </span>
                      </td>
                      <td className="px-3 py-2">
                        {device.lastQueue ? (
                          <>
                            <span className="inline-block rounded-full bg-[var(--warn-bg)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--warn-fg)]">
                              {device.lastQueue.total} elementos
                            </span>
                            <span className="mt-1 block text-[11px] text-[var(--ink-muted)]">
                              {' '}
                              Último conteo conocido: {formatDateTime(device.lastQueue.reportedAt)}
                            </span>
                          </>
                        ) : (
                          <span className="text-[var(--ink-muted)]">Sin conteo reportado</span>
                        )}
                        <span className="mt-0.5 block text-[11px] text-[var(--ink-muted)]">
                          Sin conexión no se conoce el estado actual
                        </span>
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            onClick={() => selectDevice(device.id)}
                            className="gk-focus h-8 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 text-[11.5px] font-semibold"
                          >
                            Ver detalle
                          </button>
                          {revoked ? (
                            <button
                              type="button"
                              onClick={() => openReissuePanel(device, 'revalidate')}
                              className="gk-focus h-8 rounded-[8px] border border-[var(--primary)] bg-[var(--card)] px-2.5 text-[11.5px] font-semibold"
                            >
                              Re-vincular
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                if (device.id === selectedId) {
                                  setRefreshKey((key) => key + 1);
                                } else {
                                  setSelectedId(device.id);
                                  setDetail(null);
                                }
                                setConfirmRevoke(true);
                              }}
                              className="gk-focus h-8 rounded-[8px] border border-[var(--danger-fg)] bg-[var(--danger-bg)] px-2.5 text-[11.5px] font-semibold text-[var(--danger-fg)]"
                            >
                              Revocar teléfono
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              if (device.id === selectedId) {
                                setRefreshKey((key) => key + 1);
                              } else {
                                setSelectedId(device.id);
                                setDetail(null);
                              }
                              setPublishOtherOpen(true);
                              setPublishTripId('');
                            }}
                            className="gk-focus h-8 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 text-[11.5px] font-semibold"
                          >
                            Publicar otro viaje
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {selectedId && (
        <section
          id="phone-drawer"
          aria-label="Ficha del teléfono"
          className="rounded-[10px] border border-t border-[var(--border)] border-l-4 border-l-[var(--primary)] bg-[var(--surface)] p-4"
        >
          {detailLoading && !detail ? (
            <div role="status" className="text-[13px] text-[var(--ink-muted)]">
              Cargando detalle del teléfono…
            </div>
          ) : detailError ? (
            <div role="alert" className="flex flex-col items-start gap-2">
              <div className="rounded-[8px] border border-[var(--danger-fg)] bg-[var(--danger-bg)] px-3 py-2 text-[12.5px] text-[var(--danger-fg)]">
                {detailError}
              </div>
              <button
                type="button"
                onClick={() => selectDevice(null)}
                className="gk-focus h-9 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3 text-[12.5px] font-semibold"
              >
                Cerrar
              </button>
            </div>
          ) : detail ? (
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="m-0 text-[16px] font-bold">Teléfono · {detail.alias}</h3>
                  <div className="mt-1.5 flex flex-wrap gap-1.5 text-[11px] font-bold">
                    <span
                      className={`rounded-full px-2.5 py-0.5 ${statusPillClass(detail.status)}`}
                    >
                      {STATUS_LABELS[detail.status]}
                    </span>
                    {detail.publishedTrip && (
                      <span className="rounded-full bg-[var(--muted)] px-2.5 py-0.5">
                        {tripLabel(detail)}
                      </span>
                    )}
                    {detail.lastQueue && (
                      <span className="rounded-full bg-[var(--warn-bg)] px-2.5 py-0.5 text-[var(--warn-fg)]">
                        cola pendiente (último conteo conocido) {detail.lastQueue.total} elementos
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {detail.status === 'revocado' ? (
                    <button
                      type="button"
                      onClick={() => openReissuePanel(detail, 'revalidate')}
                      className="gk-focus h-9 rounded-[8px] border border-[var(--primary)] bg-[var(--primary)] px-3 text-[12.5px] font-semibold text-[var(--primary-fg)]"
                    >
                      Generar código para re-vincular
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmRevoke(true)}
                      className="gk-focus h-9 rounded-[8px] border border-[var(--danger-fg)] bg-[var(--danger-bg)] px-3 text-[12.5px] font-semibold text-[var(--danger-fg)]"
                    >
                      Revocar teléfono
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setPublishOtherOpen(true);
                      setPublishTripId('');
                    }}
                    className="gk-focus h-9 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3 text-[12.5px] font-semibold"
                  >
                    Publicar otro viaje
                  </button>
                  <button
                    type="button"
                    onClick={() => selectDevice(null)}
                    className="gk-focus h-9 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3 text-[12.5px] font-semibold"
                  >
                    Cerrar
                  </button>
                </div>
              </div>

              {confirmRevoke && (
                <div
                  role="alertdialog"
                  aria-label="Confirmar revocación"
                  className="rounded-[10px] border border-[var(--danger-fg)] bg-[var(--card)] p-3"
                >
                  <div className="text-[13.5px] font-bold">¿Revocar este teléfono?</div>
                  <p className="mt-1 text-[12.5px]">
                    El acceso se corta al instante: toda lectura y sincronización se rechaza. La
                    cola local (último conteo conocido:{' '}
                    <strong>
                      {detail.lastQueue
                        ? `${detail.lastQueue.total} elementos al ${formatDateTime(detail.lastQueue.reportedAt)}`
                        : 'sin conteo reportado'}
                    </strong>
                    ) se conserva en el teléfono y no se borra. Sin conexión no se conoce el estado
                    actual; el descarte es una instrucción que se aplica al re-vincular y sin
                    contacto no hay borrado remoto. Para usarlo de nuevo, genera un código y
                    re-vincúlalo.
                  </p>
                  <div className="mt-2 flex gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setConfirmRevoke(false)}
                      className="gk-focus h-9 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3 text-[12.5px] font-semibold"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleRevoke()}
                      className="gk-focus h-9 rounded-[8px] border border-[var(--danger-fg)] bg-[var(--danger-bg)] px-3 text-[12.5px] font-semibold text-[var(--danger-fg)]"
                    >
                      {busy ? 'Revocando…' : 'Revocar teléfono'}
                    </button>
                  </div>
                </div>
              )}

              {publishOtherOpen && (
                <form
                  onSubmit={(event) => void handlePublishOther(event)}
                  className="rounded-[10px] border border-[var(--accent)] bg-[var(--card)] p-3"
                >
                  <div className="text-[13.5px] font-bold">Publicar otro viaje a este teléfono</div>
                  <p className="mt-1 text-[12.5px]">
                    Al canjear el nuevo código, este teléfono mostrará únicamente la hoja de ruta
                    del viaje nuevo (reemplaza la hoja visible), pero <strong>no borra la cola local</strong>:
                    los pendientes del viaje anterior siguen visibles con su estado hasta
                    sincronizarse o descartarse.
                  </p>
                  <label className="mt-2 flex max-w-[380px] flex-col gap-1 text-[12.5px]">
                    <span className="text-[11.5px] font-bold">
                      Viaje publicado <span className="text-[var(--danger-fg)]">*</span>
                    </span>
                    <select
                      value={publishTripId}
                      onChange={(event) => setPublishTripId(event.target.value)}
                      className="h-9 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 text-[13px]"
                    >
                      <option value="">Selecciona un viaje</option>
                      {eligibleTrips.map((trip) => (
                        <option key={trip.id} value={trip.id}>
                          {tripOptionLabel(trip)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="mt-2 flex gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setPublishOtherOpen(false)}
                      className="gk-focus h-9 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3 text-[12.5px] font-semibold"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      disabled={busy}
                      className="gk-focus h-9 rounded-[8px] border border-[var(--accent)] bg-[var(--accent)] px-3 text-[12.5px] font-semibold text-[var(--accent-fg)]"
                    >
                      {busy ? 'Generando…' : 'Generar código de emparejamiento'}
                    </button>
                  </div>
                </form>
              )}

              <section aria-label="Alias y datos" className="grid gap-3 md:grid-cols-2">
                <div className="rounded-[10px] border border-[var(--border)] bg-[var(--card)] p-3">
                  <h4 className="m-0 text-[11px] font-bold uppercase tracking-wide text-[var(--ink-muted)]">
                    Alias operativo
                  </h4>
                  <form
                    onSubmit={(event) => {
                      event.preventDefault();
                      void handleSaveAlias();
                    }}
                    className="mt-2 flex items-end gap-2"
                  >
                    <label className="flex flex-1 flex-col gap-1 text-[12px]">
                      <span className="font-bold">Alias</span>
                      <input
                        value={aliasDraft}
                        onChange={(event) => setAliasDraft(event.target.value)}
                        maxLength={60}
                        className="h-9 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 text-[13px]"
                      />
                    </label>
                    <button
                      type="submit"
                      disabled={busy || aliasDraft.trim() === ''}
                      className="gk-focus h-9 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3 text-[12.5px] font-semibold"
                    >
                      Guardar alias
                    </button>
                  </form>
                  <p className="mt-1.5 text-[11px] text-[var(--ink-muted)]">
                    Etiqueta operativa editable; no identifica al operador. La identidad del
                    operador sale del viaje y su corrección.
                  </p>
                </div>
                <div className="rounded-[10px] border border-[var(--border)] bg-[var(--card)] p-3 text-[12px]">
                  <h4 className="m-0 text-[11px] font-bold uppercase tracking-wide text-[var(--ink-muted)]">
                    Contacto y publicación
                  </h4>
                  <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
                    <dt className="text-[var(--ink-muted)]">Viaje publicado</dt>
                    <dd className="m-0 font-semibold">{tripLabel(detail)}</dd>
                    <dt className="text-[var(--ink-muted)]">Último contacto</dt>
                    <dd className="m-0 tabular-nums">{formatDateTime(detail.lastContactAt)}</dd>
                    <dt className="text-[var(--ink-muted)]">Última sincronización</dt>
                    <dd className="m-0 tabular-nums">{formatDateTime(detail.lastSyncAt)}</dd>
                    <dt className="text-[var(--ink-muted)]">App</dt>
                    <dd className="m-0">
                      {detail.appVersion
                        ? `${detail.appVersion} (${detail.appBuild ?? 0})`
                        : 'sin dato'}
                    </dd>
                    <dt className="text-[var(--ink-muted)]">Modelo / sistema</dt>
                    <dd className="m-0">
                      {[detail.deviceModel, detail.osVersion].filter(Boolean).join(' · ') || 'sin dato'}
                    </dd>
                  </dl>
                </div>
              </section>

              <section
                aria-label="Cola pendiente"
                className="rounded-[10px] border border-[var(--border)] bg-[var(--card)] p-3"
              >
                <h4 className="m-0 text-[11px] font-bold uppercase tracking-wide text-[var(--ink-muted)]">
                  Cola pendiente · último conteo conocido
                </h4>
                {detail.lastQueue ? (
                  <>
                    <div className="mt-2 grid grid-cols-2 gap-2 md:grid-cols-4">
                      <div className="rounded-[8px] border border-[var(--border)] p-2">
                        <span className="block text-[10.5px] font-bold uppercase text-[var(--ink-muted)]">
                          Total
                        </span>
                        <span className="text-[17px] font-bold tabular-nums">
                          {detail.lastQueue.total}
                        </span>
                      </div>
                      <div className="rounded-[8px] border border-[var(--border)] p-2">
                        <span className="block text-[10.5px] font-bold uppercase text-[var(--ink-muted)]">
                          Pendientes
                        </span>
                        <span className="text-[17px] font-bold tabular-nums">
                          {detail.lastQueue.pending}
                        </span>
                      </div>
                      <div className="rounded-[8px] border border-[var(--border)] p-2">
                        <span className="block text-[10.5px] font-bold uppercase text-[var(--ink-muted)]">
                          Errores
                        </span>
                        <span className="text-[17px] font-bold tabular-nums">
                          {detail.lastQueue.error}
                        </span>
                      </div>
                      <div className="rounded-[8px] border border-[var(--border)] p-2">
                        <span className="block text-[10.5px] font-bold uppercase text-[var(--ink-muted)]">
                          Reportado
                        </span>
                        <span className="text-[12px] font-semibold tabular-nums">
                          {formatDateTime(detail.lastQueue.reportedAt)}
                        </span>
                      </div>
                    </div>
                    <p className="mt-2 text-[11.5px] text-[var(--ink-muted)]">
                      Último conteo conocido con su hora. Sin conexión no se conoce el estado actual
                      del teléfono.
                    </p>
                  </>
                ) : (
                  <p className="mt-2 text-[12.5px] text-[var(--ink-muted)]">
                    Sin conteo reportado. Sin conexión no se conoce el estado actual de la cola.
                  </p>
                )}

                <div className="mt-4">
                  <h4 className="m-0 text-[11px] font-bold uppercase tracking-wide text-[var(--ink-muted)]">
                    Inventario reportado por el teléfono
                  </h4>
                  <p className="mt-1 text-[11.5px] text-[var(--ink-muted)]">
                    Último inventario reportado en queue-status/sync. Es una caché de lectura: sin
                    conexión no se conoce el estado actual del teléfono y el servidor no borra la
                    cola local.
                  </p>
                  {reportedQueueItems.length === 0 ? (
                    <p className="mt-2 text-[12px] text-[var(--ink-muted)]">
                      Sin elementos reportados por el teléfono.
                    </p>
                  ) : (
                    <ul className="mt-2 flex list-none flex-col gap-1.5 p-0">
                      {reportedQueueItems.map((item) => {
                        const permanent =
                          item.status === 'error' &&
                          Boolean(item.errorCode) &&
                          isPermanentQueueErrorCode(item.errorCode);
                        const selecting = elementTarget?.id === item.id;
                        return (
                          <li
                            key={item.id}
                            className="rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2.5 py-2 text-[12px]"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-semibold">
                                {QUEUE_KIND_LABELS[item.kind]} · {item.id}
                              </span>
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10.5px] font-bold ${
                                  item.status === 'error'
                                    ? 'bg-[var(--danger-bg)] text-[var(--danger-fg)]'
                                    : 'bg-[var(--warn-bg)] text-[var(--warn-fg)]'
                                }`}
                              >
                                {item.status === 'error'
                                  ? permanent
                                    ? 'error permanente'
                                    : 'error transitorio'
                                  : 'pendiente'}
                              </span>
                            </div>
                            <div className="mt-1 text-[11.5px] text-[var(--ink-muted)]">
                              {item.errorCode
                                ? `Error: ${item.errorCode}${item.errorMessage ? ` · ${item.errorMessage}` : ''}`
                                : 'Sin error reportado'}
                            </div>
                            <div className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
                              Viaje {item.tripId ?? 'sin dato'} · unidad {item.unitId ?? 'sin dato'} ·
                              capturado {formatDateTime(item.capturedAt)} · reportado{' '}
                              {formatDateTime(item.reportedAt)}
                            </div>
                            {permanent && !activeElementIds.has(item.id) && (
                              <div className="mt-2">
                                {!selecting ? (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => {
                                      setElementTarget(item);
                                      setElementReason('');
                                      setElementError(null);
                                    }}
                                    className="gk-focus h-9 rounded-[8px] border border-[var(--danger-fg)] bg-[var(--danger-bg)] px-3 text-[12px] font-semibold text-[var(--danger-fg)] disabled:opacity-55"
                                  >
                                    Instruir descarte por elemento…
                                  </button>
                                ) : (
                                  <div className="rounded-[10px] border border-[var(--danger-fg)] bg-[var(--danger-bg)] p-3 text-[var(--danger-fg)]">
                                    <div className="text-[12.5px] font-bold">
                                      Instrucción explícita por elemento
                                    </div>
                                    <p className="mt-1 text-[11.5px]">
                                      Se registrará autor, hora del servidor, id, tipo, error y motivo
                                      obligatorio. La app solo retirará este elemento exacto al
                                      recibir la instrucción; no hay descarte silencioso.
                                    </p>
                                    <label className="mt-2 flex flex-col gap-1 text-[12px]">
                                      <span className="font-bold">
                                        Motivo obligatorio (1..500)
                                      </span>
                                      <textarea
                                        aria-label="Motivo del descarte por elemento"
                                        value={elementReason}
                                        maxLength={500}
                                        onChange={(event) => {
                                          setElementReason(event.target.value);
                                          if (elementError) setElementError(null);
                                        }}
                                        rows={2}
                                        className="rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1.5 text-[13px] text-[var(--ink)]"
                                      />
                                    </label>
                                    {elementError && (
                                      <div
                                        role="alert"
                                        className="mt-1 text-[11.5px] font-bold text-[var(--danger-fg)]"
                                      >
                                        {elementError}
                                      </div>
                                    )}
                                    <div className="mt-2 flex flex-wrap gap-2">
                                      <button
                                        type="button"
                                        disabled={busy}
                                        onClick={() => {
                                          setElementTarget(null);
                                          setElementReason('');
                                          setElementError(null);
                                        }}
                                        className="gk-focus h-9 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3 text-[12px] font-semibold text-[var(--ink)]"
                                      >
                                        Cancelar
                                      </button>
                                      <button
                                        type="button"
                                        disabled={busy || elementReason.trim().length === 0}
                                        onClick={() => void handleElementDiscard()}
                                        className="gk-focus h-9 rounded-[8px] border border-[var(--danger-fg)] bg-[var(--danger-fg)] px-3 text-[12px] font-semibold text-[var(--card)] disabled:opacity-55"
                                      >
                                        {busy ? 'Registrando…' : 'Confirmar descarte por elemento'}
                                      </button>
                                    </div>
                                  </div>
                                )}
                              </div>
                            )}
                            {permanent && activeElementIds.has(item.id) && (
                              <div className="mt-1.5 text-[11.5px] font-semibold text-[var(--ink-muted)]">
                                Ya existe una instrucción activa para este elemento.
                              </div>
                            )}
                            {!permanent && (
                              <div className="mt-1.5 text-[11.5px] text-[var(--ink-muted)]">
                                No elegible para descarte por elemento: está pendiente o su error
                                es transitorio y mantiene el reintento.
                              </div>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>

                {detail.lastQueue && detail.lastQueue.total > 0 && (
                  <div className="mt-3">
                    {!confirmDiscard ? (
                      <button
                        type="button"
                        disabled={discardBalance <= 0}
                        onClick={() => {
                          setConfirmDiscard(true);
                          setDiscardQuantity(String(Math.min(1, discardBalance)));
                        }}
                        className="gk-focus h-9 rounded-[8px] border border-[var(--border)] bg-[var(--warn-bg)] px-3 text-[12px] font-semibold text-[var(--warn-fg)] disabled:opacity-55"
                      >
                        Descartar pendientes…
                      </button>
                    ) : (
                      <div className="rounded-[10px] border border-[var(--warn-fg)] bg-[var(--warn-bg)] p-3 text-[var(--warn-fg)]">
                        <div className="text-[13px] font-bold">Confirmar descarte explícito</div>
                        <p className="mt-1 text-[12px]">
                          Se registrará la instrucción de descartar hasta la cantidad indicada de
                          pendientes no sincronizables del teléfono de{' '}
                          <strong>
                            {detail.publishedTrip
                              ? formatTripFolio(detail.publishedTrip.tripNumber)
                              : 'sin viaje publicado'}
                          </strong>
                          , con autor ({'usuario de sesión'}), hora del servidor y cantidad. La
                          instrucción se aplicará cuando el teléfono se re-vinculé; sin contacto no
                          hay borrado remoto. Los elementos descartados no se sincronizarán. Esta
                          acción no se puede deshacer.
                        </p>
                        <label className="mt-2 flex max-w-[220px] flex-col gap-1 text-[12px]">
                          <span className="font-bold">Cantidad a descartar (máx. {discardBalance})</span>
                          <input
                            type="number"
                            min={1}
                            max={discardBalance}
                            value={discardQuantity}
                            onChange={(event) => setDiscardQuantity(event.target.value)}
                            className="h-9 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 text-[13px] text-[var(--ink)]"
                          />
                        </label>
                        <div className="mt-2 flex gap-2">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setConfirmDiscard(false)}
                            className="gk-focus h-9 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3 text-[12.5px] font-semibold text-[var(--ink)]"
                          >
                            Cancelar
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleDiscard()}
                            className="gk-focus h-9 rounded-[8px] border border-[var(--primary)] bg-[var(--primary)] px-3 text-[12.5px] font-semibold text-[var(--primary-fg)]"
                          >
                            {busy ? 'Registrando…' : 'Confirmar descarte'}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                <h4 className="mt-4 text-[11px] font-bold uppercase tracking-wide text-[var(--ink-muted)]">
                  Descartes registrados <span className="font-semibold normal-case">· solo lectura</span>
                </h4>
                {detail.discardInstructions.length === 0 ? (
                  <p className="mt-1.5 text-[12px] text-[var(--ink-muted)]">
                    Sin descartes registrados.
                  </p>
                ) : (
                  <ul className="mt-2 flex list-none flex-col gap-1.5 p-0">
                    {detail.discardInstructions.map((instruction) => (
                      <li
                        key={instruction.id}
                        className="flex flex-col gap-1 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2.5 py-2 text-[12px]"
                      >
                        <div className="flex flex-wrap justify-between gap-2">
                          <span>
                            <strong>{formatDateTime(instruction.requestedAt)}</strong> ·{' '}
                            {instruction.scope === 'elemento'
                              ? `elemento ${instruction.itemKind ?? 'sin tipo'} ${instruction.itemId ?? 'sin id'} · error ${instruction.itemErrorCode ?? 'sin código'}`
                              : `${instruction.quantity} elemento${instruction.quantity === 1 ? '' : 's'} (cantidad)`}{' '}
                            · autor {instruction.requestedBy.fullName}
                          </span>
                          <span>{discardStatusLabel(instruction)}</span>
                        </div>
                        {instruction.reason && (
                          <span className="text-[11.5px] text-[var(--ink-muted)]">
                            Motivo: {instruction.reason}
                          </span>
                        )}
                        {instruction.deliveredAt && (
                          <span className="text-[11.5px] text-[var(--ink-muted)]">
                            Entregada {formatDateTime(instruction.deliveredAt)}
                            {instruction.deliveredVia
                              ? ` vía ${DELIVERY_VIA_LABELS[instruction.deliveredVia] ?? instruction.deliveredVia}`
                              : ''}
                          </span>
                        )}
                        {instruction.appliedAt && (
                          <span className="text-[11.5px] text-[var(--ink-muted)]">
                            Aplicada {formatDateTime(instruction.appliedAt)}
                            {instruction.appliedVia ? ` vía ${instruction.appliedVia}` : ''} · aplicó{' '}
                            {instruction.appliedCount ?? 0}, quedaron{' '}
                            {instruction.appliedRemainingCount ?? 0}
                          </span>
                        )}
                        {instruction.ackItemId && (
                          <span className="text-[11.5px] text-[var(--ink-muted)]">
                            Acuse: {instruction.ackItemKind ?? 'elemento'} {instruction.ackItemId}
                          </span>
                        )}
                        {instruction.replacement && (
                          <span className="text-[11.5px] text-[var(--ink-muted)]">
                            Reemplazo auditado UUIDv7: {instruction.replacement.replacementItemKind}{' '}
                            {instruction.replacement.replacementItemId} · original{' '}
                            {instruction.replacement.originalItemKind}{' '}
                            {instruction.replacement.originalItemId} · reportado{' '}
                            {formatDateTime(instruction.replacement.reportedAt)}
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          ) : null}
        </section>
      )}
    </div>
  );
}
