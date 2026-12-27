import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  ERROR_CODES,
  getTodayInTimezone,
  type CreateMobileDeviceResponse,
  type MobileDeviceDetail,
  type MobileDeviceListResponse,
  type MobileDeviceStatus,
  type MobileDeviceSummary,
  type ReportedQueueItem,
  type TripSummary,
} from '@geokontrol/core';
import { ApiError, api, formatApiError } from '../../lib/api.js';
import { APP_TIMEZONE } from '../../lib/datetime.js';
import { PairingPanel } from './telefonos/PairingPanel.js';
import { PhoneDetailPanel } from './telefonos/PhoneDetailPanel.js';
import { PhoneListView } from './telefonos/PhoneListView.js';
import { QUEUE_KIND_LABELS, type PanelMode, type ResultStrip } from './telefonos/shared.js';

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

  const requestRevokeFromList = (device: MobileDeviceSummary) => {
    if (device.id === selectedId) {
      setRefreshKey((key) => key + 1);
    } else {
      setSelectedId(device.id);
      setDetail(null);
    }
    setConfirmRevoke(true);
  };

  const requestPublishOtherFromList = (device: MobileDeviceSummary) => {
    if (device.id === selectedId) {
      setRefreshKey((key) => key + 1);
    } else {
      setSelectedId(device.id);
      setDetail(null);
    }
    setPublishOtherOpen(true);
    setPublishTripId('');
  };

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

      <PairingPanel
        issued={issued}
        panelMode={panelMode}
        targetAlias={targetAlias}
        alias={alias}
        tripId={tripId}
        fieldErrors={fieldErrors}
        tripsLoaded={tripsLoaded}
        eligibleTrips={eligibleTrips}
        busy={busy}
        onAliasChange={(value) => {
          setAliasTouched(true);
          setAlias(value);
        }}
        onTripChange={setTripId}
        onPairingSubmit={handlePairingSubmit}
        onReissueCurrent={handleReissueCurrent}
        onCancelIssued={() => {
          setIssued(null);
          openCreatePanel();
        }}
        onCancelForm={() => {
          if (panelMode === 'reissue') {
            openCreatePanel();
            setResult(null);
          } else {
            setAlias(`Teléfono ${String((list?.counts.total ?? 0) + 1).padStart(2, '0')}`);
            setTripId('');
            setFieldErrors({});
          }
        }}
      />

      <PhoneListView
        list={list}
        loading={loading}
        loadError={loadError}
        selectedId={selectedId}
        statusFilter={statusFilter}
        search={search}
        onStatusFilterChange={setStatusFilter}
        onSearchChange={setSearch}
        onRefresh={() => setRefreshKey((key) => key + 1)}
        onSelectDevice={selectDevice}
        onOpenReissue={openReissuePanel}
        onRequestRevoke={requestRevokeFromList}
        onRequestPublishOther={requestPublishOtherFromList}
      />

      {selectedId && (
        <PhoneDetailPanel
          selectedId={selectedId}
          detailLoading={detailLoading}
          detailError={detailError}
          detail={detail}
          busy={busy}
          aliasDraft={aliasDraft}
          confirmRevoke={confirmRevoke}
          publishOtherOpen={publishOtherOpen}
          publishTripId={publishTripId}
          eligibleTrips={eligibleTrips}
          reportedQueueItems={reportedQueueItems}
          activeElementIds={activeElementIds}
          elementTarget={elementTarget}
          elementReason={elementReason}
          elementError={elementError}
          confirmDiscard={confirmDiscard}
          discardQuantity={discardQuantity}
          discardBalance={discardBalance}
          onClose={() => selectDevice(null)}
          onOpenReissue={openReissuePanel}
          onRequestRevoke={() => setConfirmRevoke(true)}
          onCancelRevoke={() => setConfirmRevoke(false)}
          onRevoke={handleRevoke}
          onOpenPublishOther={() => {
            setPublishOtherOpen(true);
            setPublishTripId('');
          }}
          onCancelPublishOther={() => setPublishOtherOpen(false)}
          onPublishTripIdChange={setPublishTripId}
          onPublishOther={handlePublishOther}
          onAliasDraftChange={setAliasDraft}
          onSaveAlias={handleSaveAlias}
          onSelectElement={(item) => {
            setElementTarget(item);
            setElementReason('');
            setElementError(null);
          }}
          onCancelElement={() => {
            setElementTarget(null);
            setElementReason('');
            setElementError(null);
          }}
          onElementReasonChange={(value) => {
            setElementReason(value);
            if (elementError) setElementError(null);
          }}
          onElementDiscard={handleElementDiscard}
          onOpenDiscardConfirm={() => {
            setConfirmDiscard(true);
            setDiscardQuantity(String(Math.min(1, discardBalance)));
          }}
          onCancelDiscardConfirm={() => setConfirmDiscard(false)}
          onDiscardQuantityChange={setDiscardQuantity}
          onDiscard={handleDiscard}
        />
      )}
    </div>
  );
}
