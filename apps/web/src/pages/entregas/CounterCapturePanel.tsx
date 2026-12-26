import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  ERROR_CODES,
  formatTripFolio,
  type CounterCaptureResponse,
  type CounterEligibleOrder,
  type CounterEligibleTrip,
  type CounterEligibleTripsResponse,
} from '@geokontrol/core';
import { useAuth } from '../../auth/AuthContext.js';
import { ApiError, api, formatApiError } from '../../lib/api.js';
import { formatDateTime } from '../../lib/datetime.js';

const ACCEPTED_PHOTO_TYPES = 'image/jpeg,image/png,image/webp';

function newRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (char) => {
    const random = Math.floor(Math.random() * 16);
    const value = char === 'x' ? random : (random & 0x3) | 0x8;
    return value.toString(16);
  });
}

function isTimeoutError(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'name' in err &&
    (err as { name?: unknown }).name === 'TimeoutError'
  );
}

function tripOptionLabel(item: CounterEligibleTrip): string {
  const { trip } = item;
  const verdictText =
    trip.verdict && !trip.verdict.frozen
      ? 'veredicto en conciliación'
      : 'sin veredicto / en conciliación';
  return `${formatTripFolio(trip.tripNumber)} · ${trip.unit.code} · ${trip.status} · ${verdictText}`;
}

function orderReasonText(order: CounterEligibleOrder): string | null {
  if (order.reason === 'cancelado') return 'Pedido cancelado: no admite evento de entrega.';
  if (order.reason === 'ya_tiene_evento') return 'Ya tiene evento de entrega.';
  return null;
}

function specificRejection(reason: string | null | undefined): string {
  if (reason === 'cancelado') return 'Un viaje cancelado no admite captura en mostrador.';
  if (reason === 'veredicto_congelado') {
    return 'El veredicto ya está congelado; la captura en mostrador no está disponible.';
  }
  return 'La captura en mostrador solo está disponible para viajes en curso o cerrados con el veredicto de E05 sin congelar.';
}

export function CounterCapturePanel() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTripId = searchParams.get('trip')?.toLowerCase() ?? null;

  const [eligible, setEligible] = useState<CounterEligibleTripsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [ineligibleReason, setIneligibleReason] = useState<string | null>(null);
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [appliedWindow, setAppliedWindow] = useState<{ from?: string; to?: string }>({});

  const [selectedTripId, setSelectedTripId] = useState('');
  const [selectedOrderIds, setSelectedOrderIds] = useState<string[]>([]);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [uploadedPhotoId, setUploadedPhotoId] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [photoInputKey, setPhotoInputKey] = useState(0);
  const [observation, setObservation] = useState('');
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [okMessage, setOkMessage] = useState<string | null>(null);

  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const eligibleRequestIdRef = useRef(0);
  const checkedRequestedRef = useRef<string | null>(null);
  const fileReadTokenRef = useRef(0);
  const saveInFlightRef = useRef(false);
  const captureRequestIdRef = useRef<string | null>(null);
  const selectedTripIdRef = useRef(selectedTripId);
  selectedTripIdRef.current = selectedTripId;

  const loadEligible = useCallback(
    async (signal?: AbortSignal, options?: { append?: boolean; cursor?: string }) => {
      const requestId = ++eligibleRequestIdRef.current;
      if (options?.append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
        setLoadError(null);
        setForbidden(false);
      }
      try {
        const response = await api.listCounterEligibleTrips(
          {
            from: appliedWindow.from,
            to: appliedWindow.to,
            cursor: options?.cursor,
          },
          { signal },
        );
        if (requestId !== eligibleRequestIdRef.current) return;
        if (options?.append) {
          setEligible((previous) =>
            previous
              ? {
                  items: [...previous.items, ...response.items],
                  counts: response.counts,
                  nextCursor: response.nextCursor,
                  serverTime: response.serverTime,
                }
              : response,
          );
        } else {
          setEligible(response);
          const currentTripId = selectedTripIdRef.current;
          if (currentTripId) {
            const currentTrip = response.items.find(
              (item) => item.trip.tripId === currentTripId,
            );
            if (currentTrip) {
              const eligibleIds = new Set(
                currentTrip.orders.filter((order) => order.eligible).map((order) => order.orderId),
              );
              setSelectedOrderIds((previous) =>
                previous.filter((orderId) => eligibleIds.has(orderId)),
              );
            } else {
              setSelectedOrderIds([]);
            }
          }
          setSelectedTripId((current) =>
            current && response.items.some((item) => item.trip.tripId === current) ? current : '',
          );
        }
      } catch (err) {
        if (requestId !== eligibleRequestIdRef.current) return;
        if (err instanceof DOMException && err.name === 'AbortError') return;
        if (isTimeoutError(err)) {
          setLoadError('La carga de viajes elegibles excedió el tiempo límite.');
          return;
        }
        if (err instanceof ApiError && (err.status === 403 || err.code === ERROR_CODES.FORBIDDEN)) {
          setForbidden(true);
        } else {
          setLoadError(
            formatApiError(err, 'No se pudieron cargar los viajes elegibles para mostrador.'),
          );
        }
      } finally {
        if (requestId === eligibleRequestIdRef.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [appliedWindow],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadEligible(controller.signal);
    return () => controller.abort();
  }, [loadEligible, refreshKey]);

  useEffect(() => {
    if (!eligible) return;
    if (!requestedTripId) {
      checkedRequestedRef.current = null;
      setIneligibleReason(null);
      return;
    }
    const requested = eligible.items.find((item) => item.trip.tripId === requestedTripId);
    if (requested) {
      checkedRequestedRef.current = requestedTripId;
      setSelectedTripId(requestedTripId);
      setIneligibleReason(null);
      return;
    }
    if (checkedRequestedRef.current === requestedTripId) return;
    checkedRequestedRef.current = requestedTripId;
    setSelectedTripId('');
    const controller = new AbortController();
    void (async () => {
      try {
        const detail = await api.getEvidenceTripDetail(requestedTripId, {
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        setIneligibleReason(specificRejection(detail.eligibility.counterBlockReason));
      } catch (err) {
        if (controller.signal.aborted) return;
        if (err instanceof DOMException && err.name === 'AbortError') return;
        if (err instanceof ApiError && err.status === 400) {
          setIneligibleReason(
            'La captura en mostrador solo está disponible para viajes en curso o cerrados con el veredicto de E05 sin congelar.',
          );
          return;
        }
        if (err instanceof ApiError && err.status === 404) {
          setIneligibleReason(
            'La captura en mostrador solo está disponible para viajes en curso o cerrados con el veredicto de E05 sin congelar.',
          );
          return;
        }
        checkedRequestedRef.current = null;
        setLoadError(formatApiError(err, 'No se pudo cargar el viaje.'));
      }
    })();
    return () => controller.abort();
  }, [eligible, requestedTripId]);

  const selectedTrip = eligible?.items.find(
    (item) => item.trip.tripId === selectedTripId,
  ) ?? null;

  const groupedOrders = (() => {
    if (!selectedTrip) return [];
    const groups = new Map<
      string,
      {
        tripStopId: string;
        sequence: number;
        label: string | null;
        orders: CounterEligibleOrder[];
      }
    >();
    for (const order of selectedTrip.orders) {
      let group = groups.get(order.tripStopId);
      if (!group) {
        group = {
          tripStopId: order.tripStopId,
          sequence: order.stopSequence,
          label: order.stopLabel,
          orders: [],
        };
        groups.set(order.tripStopId, group);
      }
      group.orders.push(order);
    }
    return [...groups.values()].sort(
      (left, right) =>
        left.sequence - right.sequence || left.tripStopId.localeCompare(right.tripStopId),
    );
  })();

  const applyWindow = () => {
    setAppliedWindow({
      from: fromDate.trim() || undefined,
      to: toDate.trim() || undefined,
    });
  };

  const clearTripParam = () => {
    setSelectedTripId('');
    setIneligibleReason(null);
    checkedRequestedRef.current = null;
    const next = new URLSearchParams(searchParams);
    next.delete('trip');
    setSearchParams(next, { replace: true });
  };

  const handleTripChange = (nextTripId: string) => {
    captureRequestIdRef.current = null;
    setSelectedTripId(nextTripId);
    setIneligibleReason(null);
    const next = new URLSearchParams(searchParams);
    if (nextTripId) next.set('trip', nextTripId);
    else next.delete('trip');
    setSearchParams(next, { replace: true });
    setSelectedOrderIds([]);
    setPhotoFile(null);
    setPreviewUrl(null);
    setUploadedPhotoId(null);
    setPhotoError(null);
    setPhotoInputKey((value) => value + 1);
    setObservation('');
    setSaveError(null);
    setOkMessage(null);
  };

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    if (!file) return;
    captureRequestIdRef.current = null;
    fileReadTokenRef.current += 1;
    const token = fileReadTokenRef.current;
    setPhotoFile(file);
    setUploadedPhotoId(null);
    setPhotoError(null);
    setSaveError(null);
    setOkMessage(null);
    setPreviewUrl(null);
    if (typeof FileReader !== 'undefined') {
      const reader = new FileReader();
      reader.onload = () => {
        if (token !== fileReadTokenRef.current) return;
        if (typeof reader.result === 'string') setPreviewUrl(reader.result);
      };
      reader.onerror = () => {
        if (token !== fileReadTokenRef.current) return;
        setPhotoError('No se pudo leer la fotografía seleccionada.');
      };
      reader.readAsDataURL(file);
    } else if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      setPreviewUrl(URL.createObjectURL(file));
    }
  };

  const toggleOrder = (orderId: string) => {
    captureRequestIdRef.current = null;
    setSelectedOrderIds((current) =>
      current.includes(orderId)
        ? current.filter((id) => id !== orderId)
        : [...current, orderId],
    );
    setSaveError(null);
    setOkMessage(null);
  };

  const missingParts: string[] = [];
  if (!selectedTripId) missingParts.push('viaje');
  if (selectedOrderIds.length === 0) missingParts.push('pedidos cubiertos');
  if (!photoFile && !uploadedPhotoId) missingParts.push('fotografía del documento firmado');
  const hasMissing = missingParts.length > 0;

  const handleSave = async () => {
    if (saveInFlightRef.current || busy || uploading || hasMissing || !selectedTripId) return;
    saveInFlightRef.current = true;
    try {
      setSaveError(null);
      setOkMessage(null);
      setPhotoError(null);
      let photoId = uploadedPhotoId;
      if (!photoId) {
        if (!photoFile) return;
        setUploading(true);
        try {
          const meta = await api.uploadDeliveryPhoto(photoFile);
          photoId = meta.id;
          setUploadedPhotoId(meta.id);
        } catch (err) {
          if (err instanceof ApiError && err.status === 403) {
            setForbidden(true);
            return;
          }
          const detail = isTimeoutError(err)
            ? 'el tiempo de espera se agotó; revisa la conexión y reintenta.'
            : formatApiError(err, 'no se pudo subir la fotografía.');
          setPhotoError(`No se subió la foto: ${detail}`);
          return;
        } finally {
          setUploading(false);
        }
      }
      setBusy(true);
      try {
        if (!captureRequestIdRef.current) captureRequestIdRef.current = newRequestId();
        const response: CounterCaptureResponse = await api.createCounterCapture({
          requestId: captureRequestIdRef.current,
          tripId: selectedTripId,
          orderIds: selectedOrderIds,
          photoId,
          observation: observation.trim() ? observation.trim() : null,
        });
        const folios = response.events
          .map((event) => {
            const order = selectedTrip?.orders.find((item) => item.orderId === event.orderId);
            return order?.erpFolio ?? event.orderId;
          })
          .join(', ');
        const occurredAt = response.events[0]?.occurredAt ?? response.photo.uploadedAt;
        setOkMessage(
          `Entrega en mostrador registrada para ${response.events.length} pedidos: ${folios} · canal mostrador · tipo foto_documento · autor ${user?.username ?? 'supervisor'} · ${formatDateTime(occurredAt)}. El evento quedó inmutable y no cambió el estado de los pedidos ni la ruta.`,
        );
        captureRequestIdRef.current = null;
        setSelectedOrderIds([]);
        setPhotoFile(null);
        setPreviewUrl(null);
        setUploadedPhotoId(null);
        setPhotoError(null);
        setObservation('');
        setPhotoInputKey((value) => value + 1);
        setRefreshKey((value) => value + 1);
      } catch (err) {
        if (err instanceof ApiError && err.status === 403) {
          setForbidden(true);
          return;
        }
        const photoAlreadyUsed =
          err instanceof ApiError && err.code === ERROR_CODES.DELIVERY_PHOTO_ALREADY_USED;
        if (
          err instanceof ApiError &&
          (err.code === ERROR_CODES.DELIVERY_PHOTO_NOT_FOUND ||
            err.code === ERROR_CODES.DELIVERY_PHOTO_EXPIRED)
        ) {
          setUploadedPhotoId(null);
        }
        if (photoAlreadyUsed) {
          captureRequestIdRef.current = null;
          setUploadedPhotoId(null);
          setPhotoFile(null);
          setPreviewUrl(null);
          setPhotoError(null);
          setPhotoInputKey((value) => value + 1);
        }
        if (err instanceof ApiError && err.status === 409) {
          setRefreshKey((value) => value + 1);
        }
        const detail = isTimeoutError(err)
          ? 'el tiempo de espera se agotó; revisa la conexión y reintenta.'
          : formatApiError(err, 'intenta de nuevo.');
        setSaveError(
          photoAlreadyUsed
            ? `No se guardó la entrega en mostrador: ${detail} Elige otra fotografía.`
            : `No se guardó la entrega en mostrador: ${detail}`,
        );
      } finally {
        setBusy(false);
      }
    } finally {
      saveInFlightRef.current = false;
    }
  };

  if (forbidden) {
    return (
      <section className="rounded-[12px] border border-[var(--danger-fg)] bg-[var(--danger-bg)] p-6">
        <h2 className="m-0 text-[17px] font-bold">Sin permiso</h2>
        <p className="mt-2 text-[13px] text-[var(--ink)]">
          Solo el supervisor captura en mostrador. El dueño consulta la evidencia en solo
          lectura.
        </p>
      </section>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <section className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="m-0 text-[17px] font-bold">Mostrador sin teléfono</h2>
            <p className="mt-1 max-w-[95ch] text-[13px] text-[var(--ink-muted)]">
              Captura la entrega cuando no hubo teléfono o el teléfono falló, se apagó, quedó sin
              batería o impidió la firma en campo.
            </p>
          </div>
          <span className="rounded-full border border-dashed border-[var(--border)] px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide">
            Solo supervisor
          </span>
        </div>
        <div className="mt-3 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-3 text-[12.5px] text-[var(--ink)]">
          La evidencia queda con canal mostrador y tipo foto_documento, con tu usuario de sesión y
          la hora del servidor. Un evento por pedido cubierto; la misma foto puede respaldar varios
          pedidos de la captura. No se piden por separado nombre, rol/nota ni nota de faltantes: ya
          están en el documento firmado. No se acepta fecha retroactiva y el evento guardado es
          inmutable.
        </div>
        <div className="mt-3 flex flex-wrap items-end gap-2 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-3">
          <label
            htmlFor="counter-window-from"
            className="flex flex-col gap-1 text-[12px] font-semibold text-[var(--ink)]"
          >
            Ventana desde
            <input
              id="counter-window-from"
              type="date"
              value={fromDate}
              disabled={loading}
              onChange={(event) => setFromDate(event.target.value)}
              className="gk-focus h-8 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2 text-[12.5px] font-normal tabular-nums"
            />
          </label>
          <label
            htmlFor="counter-window-to"
            className="flex flex-col gap-1 text-[12px] font-semibold text-[var(--ink)]"
          >
            Ventana hasta
            <input
              id="counter-window-to"
              type="date"
              value={toDate}
              disabled={loading}
              onChange={(event) => setToDate(event.target.value)}
              className="gk-focus h-8 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2 text-[12.5px] font-normal tabular-nums"
            />
          </label>
          <button
            type="button"
            disabled={loading}
            onClick={applyWindow}
            className="gk-focus h-8 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3 text-[12px] font-semibold text-[var(--ink)] disabled:opacity-50"
          >
            Aplicar ventana
          </button>
          <span className="text-[11.5px] text-[var(--ink-muted)]">
            {eligible
              ? `${eligible.counts.total} viajes elegibles en la ventana`
              : 'Últimos 7 días si dejas la ventana vacía; máximo 31 días.'}
          </span>
        </div>
      </section>

      {loading && (
        <div role="status" className="rounded-[10px] border border-[var(--border)] bg-[var(--card)] p-4 text-[13px] text-[var(--ink-muted)]">
          Cargando viajes elegibles…
        </div>
      )}
      {loadError && (
        <div role="alert" className="rounded-[10px] border border-[var(--danger-fg)] bg-[var(--danger-bg)] p-4 text-[13px] text-[var(--ink)]">
          {loadError}{' '}
          <button
            type="button"
            className="gk-focus font-semibold underline"
            onClick={() => setRefreshKey((value) => value + 1)}
          >
            Reintentar
          </button>
        </div>
      )}

      {!loading && !loadError && ineligibleReason && (
        <div
          role="alert"
          className="rounded-[10px] border border-[var(--danger-fg)] bg-[var(--danger-bg)] p-4 text-[13px] text-[var(--ink)]"
        >
          <div>{ineligibleReason}</div>
          <button
            type="button"
            onClick={clearTripParam}
            className="gk-focus mt-2 h-8 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 text-[12px] font-semibold text-[var(--ink)]"
          >
            Ver viajes elegibles
          </button>
        </div>
      )}

      {!loading && !loadError && !ineligibleReason && eligible && (
        <>
          {eligible.items.length === 0 ? (
            <section className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-4">
              <div className="text-[13px] text-[var(--ink-muted)]">
                No hay viajes en curso o cerrados con veredicto sin congelar para capturar en
                mostrador.
              </div>
              <button
                type="button"
                disabled
                className="gk-focus mt-3 h-9 rounded-[8px] bg-[var(--primary)] px-3 text-[12.5px] font-bold text-[var(--primary-fg)] opacity-50"
              >
                Sin viajes elegibles.
              </button>
            </section>
          ) : (
            <section className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h3 className="m-0 text-[15px] font-bold">Captura en mostrador</h3>
                <span className="text-[12px] text-[var(--ink-muted)]">
                  {selectedTrip ? tripOptionLabel(selectedTrip) : 'Selecciona un viaje elegible'}
                </span>
              </div>

              {okMessage && (
                <div
                  role="status"
                  className="mb-3 rounded-[8px] border border-[var(--ok-fg)] bg-[var(--ok-bg)] p-3 text-[12.5px] text-[var(--ok-fg)]"
                >
                  {okMessage}{' '}
                  <div className="mt-1 text-[11.5px]">
                    Los eventos de mostrador no se editan ni se borran (INV-16).
                  </div>
                </div>
              )}
              {saveError && (
                <div
                  role="alert"
                  className="mb-3 rounded-[8px] border border-[var(--danger-fg)] bg-[var(--danger-bg)] p-3 text-[12.5px] text-[var(--ink)]"
                >
                  {saveError}
                </div>
              )}

              <div className="flex flex-col gap-4">
                <div className="flex flex-col gap-1">
                  <label
                    htmlFor="counter-trip-id"
                    className="text-[12px] font-semibold text-[var(--ink)]"
                  >
                    Viaje *
                  </label>
                  <select
                    id="counter-trip-id"
                    value={selectedTripId}
                    disabled={busy || uploading}
                    onChange={(event) => handleTripChange(event.target.value)}
                    className="gk-focus h-9 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2 text-[13px] font-normal"
                  >
                    <option value="">
                      Elige un viaje en curso o cerrado con veredicto sin congelar.
                    </option>
                    {eligible.items.map((item) => (
                      <option key={item.trip.tripId} value={item.trip.tripId}>
                        {tripOptionLabel(item)}
                      </option>
                    ))}
                  </select>
                  <span className="text-[11.5px] font-normal text-[var(--ink-muted)]">
                    Solo viajes en curso o cerrados con el veredicto de E05 sin congelar. Si el
                    veredicto se congela o el viaje se cancela, la captura se rechaza con error
                    explícito.
                  </span>
                  {eligible.nextCursor && (
                    <button
                      type="button"
                      disabled={loadingMore}
                      onClick={() =>
                        void loadEligible(undefined, {
                          append: true,
                          cursor: eligible.nextCursor ?? undefined,
                        })
                      }
                      className="gk-focus h-8 self-start rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 text-[12px] font-semibold text-[var(--ink)] disabled:opacity-50"
                    >
                      {loadingMore ? 'Cargando más viajes…' : 'Cargar más viajes'}
                    </button>
                  )}
                </div>

                {selectedTrip && (
                  <div className="rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-3 text-[12.5px]">
                    <div className="font-semibold">Ventana de conciliación abierta</div>
                    <div className="text-[var(--ink-muted)]">
                      El veredicto de E05 aún no está congelado. Se puede capturar en mostrador.
                    </div>
                  </div>
                )}

                <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
                  <legend className="mb-1 p-0 text-[12px] font-semibold text-[var(--ink)]">
                    Pedidos cubiertos *
                  </legend>
                  {!selectedTrip ? (
                    <div className="text-[12.5px] text-[var(--ink-muted)]">
                      Elige un viaje en curso o cerrado con veredicto sin congelar.
                    </div>
                  ) : selectedTrip.orders.length === 0 ? (
                    <div className="text-[12.5px] text-[var(--ink-muted)]">
                      Este viaje no tiene pedidos en paradas de entrega.
                    </div>
                  ) : (
                    <div className="flex flex-col gap-2">
                      {groupedOrders.map((group) => (
                        <div
                          key={group.tripStopId}
                          data-testid={`counter-stop-${group.tripStopId}`}
                          className="flex flex-col gap-1.5 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-2"
                        >
                          <div className="text-[12px] font-bold text-[var(--ink)]">
                            {`Parada ${group.sequence}${group.label ? ` · ${group.label}` : ''}`}
                          </div>
                          {group.orders.map((order) => {
                            const reason = orderReasonText(order);
                            const disabled = !order.eligible || busy || uploading;
                            return (
                              <label
                                key={order.orderId}
                                data-testid={`counter-order-${order.orderId}`}
                                className={`flex items-start gap-2 rounded-[6px] border border-[var(--border)] bg-[var(--card)] p-2 ${
                                  disabled ? 'opacity-70' : ''
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  checked={selectedOrderIds.includes(order.orderId)}
                                  disabled={disabled}
                                  onChange={() => toggleOrder(order.orderId)}
                                  className="gk-focus mt-0.5"
                                />
                                <span className="flex flex-col text-[12.5px]">
                                  <span>
                                    {`${order.customerName} · `}
                                    <span className="font-mono font-semibold">{order.erpFolio}</span>
                                    {` · estado actual: ${order.orderStatus}`}
                                  </span>
                                  {reason && (
                                    <span className="text-[11.5px] text-[var(--danger-fg)]">
                                      {reason}
                                    </span>
                                  )}
                                </span>
                              </label>
                            );
                          })}
                        </div>
                      ))}
                    </div>
                  )}
                  <span className="text-[11.5px] text-[var(--ink-muted)]">
                    Se registrará un evento por cada pedido seleccionado; los pedidos no
                    seleccionados no reciben evento y su estado no cambia.
                  </span>
                </fieldset>

                <div className="flex flex-col gap-1.5">
                  <span className="text-[12px] font-semibold text-[var(--ink)]">
                    Foto del documento firmado *
                  </span>
                  <div
                    aria-busy={uploading}
                    className="rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-3"
                  >
                    {previewUrl ? (
                      <div className="mb-2 flex flex-col gap-1">
                        <img
                          src={previewUrl}
                          alt="Vista previa de la fotografía del documento firmado"
                          className="max-h-[220px] w-full rounded-[6px] border border-[var(--border)] bg-white object-contain"
                        />
                        <span className="text-[11.5px] text-[var(--ink-muted)]">
                          Vista previa local · Fotografía del documento firmado
                        </span>
                      </div>
                    ) : (
                      <div className="mb-2 text-[12.5px] text-[var(--ink-muted)]">
                        Falta la fotografía del documento firmado. Adjunta una foto del documento
                        firmado por el cliente.
                      </div>
                    )}
                    {uploading && (
                      <div role="status" className="mb-2 text-[12px] text-[var(--ink-muted)]">
                        Subiendo foto…
                      </div>
                    )}
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="gk-focus inline-flex h-9 cursor-pointer items-center rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3 text-[12.5px] font-semibold text-[var(--ink)]">
                        Elegir archivo
                        <input
                          key={photoInputKey}
                          type="file"
                          accept={ACCEPTED_PHOTO_TYPES}
                          aria-label="Elegir archivo"
                          disabled={busy || uploading}
                          onChange={handleFileChange}
                          className="sr-only"
                        />
                      </label>
                      <button
                        type="button"
                        disabled={busy || uploading}
                        onClick={() => cameraInputRef.current?.click()}
                        className="gk-focus h-9 rounded-[8px] bg-[var(--primary)] px-3 text-[12.5px] font-bold text-[var(--primary-fg)] disabled:opacity-50"
                      >
                        Tomar foto
                      </button>
                      <input
                        key={`camera-${photoInputKey}`}
                        ref={cameraInputRef}
                        type="file"
                        accept={ACCEPTED_PHOTO_TYPES}
                        capture="environment"
                        aria-label="Tomar foto"
                        disabled={busy || uploading}
                        onChange={handleFileChange}
                        className="sr-only"
                      />
                      {photoError && (photoFile || uploadedPhotoId) && (
                        <button
                          type="button"
                          onClick={() => {
                            setPhotoError(null);
                            void handleSave();
                          }}
                          className="gk-focus h-9 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3 text-[12.5px] font-semibold text-[var(--ink)]"
                        >
                          Reintentar
                        </button>
                      )}
                    </div>
                    {photoError && (
                      <div role="alert" className="mt-2 text-[12px] font-semibold text-[var(--danger-fg)]">
                        {photoError}
                      </div>
                    )}
                    <div className="mt-2 text-[11.5px] text-[var(--ink-muted)]">
                      Obligatoria. Fotografía del documento firmado por el cliente; se guarda
                      vinculada a los pedidos cubiertos y se sirve por API autenticada, nunca por
                      URL pública.
                    </div>
                  </div>
                </div>

                <div className="flex flex-col gap-1">
                  <label
                    htmlFor="counter-observation"
                    className="text-[12px] font-semibold text-[var(--ink)]"
                  >
                    Observación o motivo de contingencia (opcional)
                  </label>
                  <textarea
                    id="counter-observation"
                    value={observation}
                    disabled={busy || uploading}
                    maxLength={500}
                    onChange={(event) => {
                      captureRequestIdRef.current = null;
                      setObservation(event.target.value);
                    }}
                    className="gk-focus min-h-[72px] rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 text-[13px] font-normal"
                  />
                  <span className="text-[11.5px] font-normal text-[var(--ink-muted)]">
                    Opcional: observación o motivo de la contingencia (por ejemplo, sin teléfono o
                    teléfono falló). Texto libre, sin catálogo ni obligatoriedad; no bloquea la
                    captura si la dejas vacía.
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-x-4 gap-y-1 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-3 text-[12.5px] sm:grid-cols-2">
                  <div>
                    <span className="block text-[11px] font-semibold uppercase tracking-wide text-[var(--ink-muted)]">
                      Canal
                    </span>
                    <span>Canal: mostrador</span>
                  </div>
                  <div>
                    <span className="block text-[11px] font-semibold uppercase tracking-wide text-[var(--ink-muted)]">
                      Tipo de evidencia
                    </span>
                    <span>Tipo de evidencia: foto_documento</span>
                  </div>
                  <div>
                    <span className="block text-[11px] font-semibold uppercase tracking-wide text-[var(--ink-muted)]">
                      Autor
                    </span>
                    <span>{`Autor: ${user?.username ?? 'supervisor'} (sesión web)`}</span>
                  </div>
                  <div>
                    <span className="block text-[11px] font-semibold uppercase tracking-wide text-[var(--ink-muted)]">
                      Hora de captura
                    </span>
                    <span>
                      Hora de captura: Hora del servidor al guardar (no se acepta fecha retroactiva)
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={hasMissing || busy || uploading}
                    onClick={() => void handleSave()}
                    className="gk-focus h-9 rounded-[8px] bg-[var(--primary)] px-3 text-[12.5px] font-bold text-[var(--primary-fg)] disabled:opacity-50"
                  >
                    {busy || uploading ? 'Guardando entrega en mostrador…' : 'Guardar entrega en mostrador'}
                  </button>
                  {hasMissing && (
                    <span className="text-[12px] font-semibold text-[var(--danger-fg)]">
                      {`Faltan: ${missingParts.join(', ')}.`}
                    </span>
                  )}
                </div>
                <div className="text-[11.5px] text-[var(--ink-muted)]">
                  Los eventos de mostrador no se editan ni se borran (INV-16). No existe campo de
                  fecha/hora editable.
                </div>
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
