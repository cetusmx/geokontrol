import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  formatTripFolio,
  type CatalogOperator,
  type DispatchCatalogs,
  type DispatchBoardPendingNotice,
  type ResolvableOrder,
  type TripDetail,
  type TripListResponse,
  type TripSummary,
} from '@geokontrol/core';
import { ApiError, api, formatApiError } from '../../lib/api.js';

export interface TripsPanelProps {
  trips: TripListResponse | null;
  loading: boolean;
  error: string | null;
  selectedTripId: string | null;
  /** Cambia con cada sondeo: relee el detalle abierto sin esperar a otra acción. */
  refreshKey?: number;
  onSelect: (tripId: string | null) => void;
  onReload: () => void;
  onEditStops: (detail: TripDetail) => void;
  onChanged: (detail: TripDetail) => void;
  /** El detalle visible manda el mapa de la pestaña (AD-23, E05 dibuja lo real). */
  onDetail?: (detail: TripDetail | null) => void;
  /** Vuelve a pedir los catálogos: sin ellos no hay operadores activos que elegir. */
  onReloadCatalogs?: () => void;
  readOnly: boolean;
  pendingCancellations: DispatchBoardPendingNotice[];
  catalogs: DispatchCatalogs | null;
  timeZone: string;
  /**
   * Hora del backend en la última lectura del tablero: la píldora de «pasó la
   * hora» se decide con ella y no con el reloj del navegador (E02-REQ-54).
   */
  serverTime?: string | null;
}

type ConfirmKind =
  | 'cancel'
  | 'depart'
  | 'conclude'
  | 'close'
  | 'exclude'
  | 'resolve'
  | null;

/** Ayudante que la corrección de tripulación puede ofrecer (BUG-01). */
interface CrewAssistantOption {
  id: string;
  fullName: string;
  isActive: boolean;
}

function clock(value: string | null, timeZone: string): string {
  if (!value) return '—';
  return new Intl.DateTimeFormat('es-MX', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone,
  }).format(new Date(value));
}

function statusLabel(trip: TripSummary, now: number): { text: string; tone: string } {
  if (trip.status === 'asignado') {
    const late = new Date(trip.plannedDepartureAt).getTime() < now;
    return { text: late ? 'sin arrancar · pasó la hora' : 'sin arrancar', tone: late ? 'warn' : 'neutral' };
  }
  if (trip.status === 'en_curso') return { text: 'en curso', tone: 'warn' };
  if (trip.status === 'cerrado') return { text: 'cerrado', tone: 'ok' };
  return { text: 'cancelado', tone: 'neutral' };
}

function pillClass(tone: string): string {
  if (tone === 'warn') return 'bg-[var(--warn-bg)] text-[var(--warn-fg)]';
  if (tone === 'ok') return 'bg-[var(--ok-bg)] text-[var(--ok-fg)]';
  return 'bg-[var(--muted)] text-[var(--ink-muted)]';
}

/**
 * Pestaña `Viajes`: listado del día con su detalle bajo la fila y las acciones
 * que cada estado permite (E02-REQ-23..30, E02-REQ-43..46). La confirmación de
 * anular y de concluir una cancelación vive en la misma banda, sin modal (D-8).
 */
export function TripsPanel(props: TripsPanelProps) {
  const [detail, setDetail] = useState<TripDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<ConfirmKind>(null);
  const [cancelReason, setCancelReason] = useState('');
  /** Motivo del cierre manual: opcional, pero queda en la bitácora. */
  const [closeReason, setCloseReason] = useState('');
  /** Motivo de la exclusión del veredicto: obligatorio (E05-REQ-57). */
  const [excludeReason, setExcludeReason] = useState('');
  /** Motivo opcional de resolver pedidos abiertos de un viaje cerrado (B1). */
  const [resolveReason, setResolveReason] = useState('');
  /** Efecto por pedido devuelto por la última resolución. */
  const [resolvedNotice, setResolvedNotice] = useState<ResolvableOrder[] | null>(null);
  const [concludeOrderId, setConcludeOrderId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const detailSeqRef = useRef(0);
  const [busy, setBusy] = useState(false);
  const [crewEditing, setCrewEditing] = useState(false);
  const [crewOperatorId, setCrewOperatorId] = useState('');
  const [crewAssistantIds, setCrewAssistantIds] = useState<string[]>([]);

  const selectedTrip = props.trips?.items.find((trip) => trip.id === props.selectedTripId) ?? null;

  const loadDetail = useCallback(
    async (tripId: string) => {
      const seq = detailSeqRef.current + 1;
      detailSeqRef.current = seq;
      setDetailLoading(true);
      setDetailError(null);
      try {
        const res = await api.getTrip(tripId);
        // Una respuesta vieja no pisa al viaje seleccionado ahora.
        if (detailSeqRef.current !== seq) return;
        setDetail(res);
        props.onDetail?.(res);
      } catch (err) {
        if (detailSeqRef.current !== seq) return;
        setDetail(null);
        setDetailError(formatApiError(err, 'No se pudo leer el viaje.'));
      } finally {
        if (detailSeqRef.current === seq) setDetailLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    setConfirming(null);
    setCrewEditing(false);
    setActionError(null);
    setResolvedNotice(null);
    setResolveReason('');
    setDetail(null);
    props.onDetail?.(null);
    if (!props.selectedTripId) {
      setDetail(null);
      props.onDetail?.(null);
      return;
    }
    void loadDetail(props.selectedTripId);
  }, [props.selectedTripId, loadDetail]);

  useEffect(() => {
    if (!detail) return;
    setCrewOperatorId(detail.crew.operator.id);
    setCrewAssistantIds(detail.crew.assistants.map((assistant) => assistant.assistantId));
  }, [detail]);

  /**
   * Abrir resiembra desde el detalle (BUG-01). Quitar a un inactivo y cancelar
   * no debe dejar el borrado hecho en memoria: el siguiente guardado borraría
   * al miembro sin que el supervisor lo haya pedido.
   */
  const openCrewEditor = () => {
    if (crewEditing) {
      setCrewEditing(false);
      return;
    }
    if (detail) {
      setCrewOperatorId(detail.crew.operator.id);
      setCrewAssistantIds(detail.crew.assistants.map((assistant) => assistant.assistantId));
    }
    setCrewEditing(true);
  };

  // El sondeo relee el detalle abierto para que un arranque por telemetría no
  // deje la fila y las acciones mintiendo. No interrumpe una corrección en curso.
  const crewEditingRef = useRef(false);
  useEffect(() => {
    crewEditingRef.current = crewEditing;
  }, [crewEditing]);
  useEffect(() => {
    if (!props.refreshKey || !props.selectedTripId || crewEditingRef.current) return;
    void loadDetail(props.selectedTripId);
  }, [props.refreshKey, props.selectedTripId, loadDetail]);

  const pendingForTrip = useMemo(
    () => props.pendingCancellations.filter((notice) => notice.tripId === props.selectedTripId),
    [props.pendingCancellations, props.selectedTripId],
  );

  const run = async (action: () => Promise<TripDetail>) => {
    setBusy(true);
    setActionError(null);
    setResolvedNotice(null);
    try {
      const res = await action();
      setDetail(res);
      props.onDetail?.(res);
      setConfirming(null);
      setCrewEditing(false);
      setCancelReason('');
      setCloseReason('');
      setExcludeReason('');
      setResolveReason('');
      setConcludeOrderId(null);
      props.onChanged(res);
    } catch (err) {
      setActionError(
        err instanceof ApiError && err.code === 'TRIP_CREW_NO_CHANGE'
          ? 'La tripulación no cambió; no hay nada que corregir.'
          : formatApiError(err, 'No se pudo completar la acción.'),
      );
      // Un rechazo por arranque o por estado deja el drawer leyendo la verdad.
      if (props.selectedTripId) void loadDetail(props.selectedTripId);
    } finally {
      setBusy(false);
    }
  };

  const handleCancel = () =>
    run(() => api.cancelTrip(props.selectedTripId!, { reason: cancelReason.trim() }));

  const handleDepart = () => run(() => api.departTrip(props.selectedTripId!));

  /**
   * Cierre manual (`E05-REQ-48`). Sin hora explícita el backend usa la última
   * entrada al corralón posterior al arranque o, si no la hay, su reloj, y
   * valida que no sea anterior a la salida; el viaje solo cierra `en_curso` y
   * el rechazo deja el cajón leyendo la verdad.
   */
  const handleClose = () =>
    run(() =>
      api.closeTrip(props.selectedTripId!, {
        reason: closeReason.trim().length > 0 ? closeReason.trim() : null,
      }),
    );

  /**
   * Resolver pedidos abiertos de un viaje `cerrado` (B1): la respuesta trae el
   * efecto por pedido y el detalle releído con `resolvableOrders` vacío.
   */
  const handleResolve = async () => {
    if (!props.selectedTripId) return;
    setBusy(true);
    setActionError(null);
    setResolvedNotice(null);
    try {
      const res = await api.resolveOpenOrders(props.selectedTripId, {
        reason: resolveReason.trim().length > 0 ? resolveReason.trim() : null,
      });
      setDetail(res.trip);
      props.onDetail?.(res.trip);
      setConfirming(null);
      setResolveReason('');
      setResolvedNotice(res.resolvedOrders);
      props.onChanged(res.trip);
    } catch (err) {
      setActionError(
        formatApiError(err, 'No se pudieron resolver los pedidos abiertos.'),
      );
      void loadDetail(props.selectedTripId);
    } finally {
      setBusy(false);
    }
  };

  /** Exclusión del veredicto de un viaje `cerrado`, con motivo obligatorio. */
  const handleExclude = () =>
    run(() =>
      api.excludeTrip(props.selectedTripId!, { reason: excludeReason.trim() }),
    );

  const handleConclude = (orderId: string) =>
    run(() => api.concludeCancellation(props.selectedTripId!, { orderId, reason: null }));

  const handleCrewSave = () =>
    run(() =>
      api.updateTripCrew(props.selectedTripId!, {
        operatorId: crewOperatorId,
        assistantIds: crewAssistantIds,
      }),
    );

  const toggleAssistant = (id: string) => {
    setCrewAssistantIds((previous) =>
      previous.includes(id) ? previous.filter((current) => current !== id) : [...previous, id],
    );
  };

  /**
   * Quitar un miembro inactivo: sale del payload y la fila desaparece de la
   * edición en curso; no se puede volver a agregar hasta reabrir (BUG-02).
   */
  const removeAssistant = (id: string) => {
    setCrewAssistantIds((previous) => previous.filter((current) => current !== id));
  };

  /**
   * Unión por id: los asignados del detalle (con su `isActive`) más los activos
   * del catálogo que no estén asignados. El detalle manda porque el catálogo es
   * una instantánea y puede no traer una baja o un alta reciente (BUG-01).
   */
  const assistantOptions = useMemo<CrewAssistantOption[]>(() => {
    const assigned = detail?.crew.assistants ?? [];
    const catalog = props.catalogs?.assistants ?? [];
    const options: CrewAssistantOption[] = assigned.map((assistant) => ({
      id: assistant.assistantId,
      fullName: assistant.fullName,
      isActive: assistant.isActive,
    }));
    const seen = new Set(options.map((option) => option.id));
    for (const assistant of catalog) {
      if (!assistant.isActive || seen.has(assistant.id)) continue;
      seen.add(assistant.id);
      options.push({ id: assistant.id, fullName: assistant.fullName, isActive: true });
    }
    return options;
  }, [detail, props.catalogs]);

  /**
   * El operador del detalle manda siempre: la instantánea del catálogo puede
   * decir «activo» de alguien que el viaje ya declara inactivo (STALE_CATALOG).
   * Por eso se quita de la lista activa y se antepone con su marca real.
   */
  const operatorOptions = useMemo<CatalogOperator[]>(() => {
    const assigned = detail?.crew.operator;
    const active = (props.catalogs?.operators ?? []).filter(
      (operator) => operator.isActive && operator.id !== assigned?.id,
    );
    return assigned ? [assigned, ...active] : [...active];
  }, [detail, props.catalogs]);

  const selectedOperator = operatorOptions.find((operator) => operator.id === crewOperatorId) ?? null;
  const crewOperatorInactive = selectedOperator !== null && !selectedOperator.isActive;
  // El reloj del backend manda: un navegador adelantado o atrasado no debe
  // cambiar el estado que se muestra (E02-REQ-54).
  const nowMs = props.serverTime ? new Date(props.serverTime).getTime() : Date.now();
  // Un aviso del tablero puede apuntar a un viaje fuera de la página cargada:
  // el detalle se lee por id y la fila se sintetiza para que `Atender` funcione.
  const baseItems = props.trips?.items ?? [];
  const selectedInList =
    props.selectedTripId !== null && baseItems.some((trip) => trip.id === props.selectedTripId);
  const items =
    !selectedInList && props.selectedTripId && detail && detail.trip.id === props.selectedTripId
      ? [...baseItems, detail.trip]
      : baseItems;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-auto p-3">
      {props.error && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-[8px] border border-[var(--border)] bg-[var(--danger-bg)] p-2 text-[12px] text-[var(--danger-fg)]"
        >
          <span className="flex-1">{props.error}</span>
          <button
            type="button"
            onClick={props.onReload}
            className="gk-focus cursor-pointer rounded-[8px] border border-[var(--danger-fg)] bg-[var(--card)] px-2 py-0.5 font-semibold"
          >
            Reintentar
          </button>
        </div>
      )}

      {props.loading && !props.trips && (
        <div className="flex flex-col gap-2" aria-hidden="true">
          {[0, 1, 2].map((index) => (
            <div key={index} className="h-12 animate-pulse rounded-[8px] bg-[var(--muted)]" />
          ))}
        </div>
      )}

      {!props.loading && items.length === 0 && !props.error && (
        <p data-testid="trips-empty" className="m-0 p-2 text-[12.5px] text-[var(--ink-muted)]">
          <strong className="text-[var(--ink)]">Sin viajes del día.</strong> Arma un viaje desde la
          pestaña <em>Envíos</em>: elige un envío pivote o usa <em>＋ Viaje solo de carga</em>.
        </p>
      )}

      {items.map((trip) => {
        const selected = trip.id === props.selectedTripId;
        const isCancelled = trip.status === 'cancelado';
        const status = statusLabel(trip, nowMs);
        return (
          <div key={trip.id} className="flex flex-col gap-1">
            <button
              type="button"
              data-testid={`trip-row-${trip.tripNumber}`}
              aria-pressed={selected}
              onClick={() => props.onSelect(selected ? null : trip.id)}
              className={`gk-focus grid w-full grid-cols-[auto_1fr_auto] items-center gap-2 rounded-[8px] border bg-[var(--card)] p-2 text-left ${
                selected
                  ? 'border-[var(--primary)] outline outline-2 outline-[var(--primary)]'
                  : 'border-[var(--border)]'
              } ${isCancelled ? 'opacity-60' : ''}`}
            >
              <span className="font-mono text-[12px] font-bold text-[var(--ink)]">
                {formatTripFolio(trip.tripNumber)}
              </span>
              <span className="min-w-0">
                <span className="block truncate text-[12.5px] font-bold text-[var(--ink)]">
                  Unidad {trip.unit.code} · {trip.operator.fullName}
                </span>
                <span className="tnum block text-[11px] text-[var(--ink-muted)]">
                  {isCancelled
                    ? `anulado ${clock(trip.cancelledAt, props.timeZone)} · pedidos devueltos a capturado`
                    : `${trip.stopCount} ${trip.stopCount === 1 ? 'parada' : 'paradas'} · salida ${clock(
                        trip.plannedDepartureAt,
                        props.timeZone,
                      )} · regreso est. ${clock(trip.plannedReturnAt, props.timeZone)}`}
                </span>
              </span>
              <span
                className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${pillClass(status.tone)}`}
              >
                {trip.status === 'cancelado' ? 'cancelado' : status.text}
              </span>
            </button>

            {selected && (
              <div
                data-testid="trip-detail-drawer"
                className="rounded-[8px] border border-[var(--border)] border-l-4 border-l-[var(--primary)] bg-[var(--card)] p-2.5"
              >
                {detailLoading && (
                  <p className="m-0 text-[12px] text-[var(--ink-muted)]">Leyendo el viaje…</p>
                )}
                {detailError && (
                  <p className="m-0 text-[12px] text-[var(--danger-fg)]">{detailError}</p>
                )}
                {detail && detail.trip.id === trip.id && !detailLoading && (
                  <div className="flex flex-col gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <strong className="font-mono text-[12.5px]">{formatTripFolio(trip.tripNumber)}</strong>
                      <span className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${pillClass(status.tone)}`}>
                        {trip.status === 'cancelado' ? 'cancelado' : status.text}
                      </span>
                      <span className="flex-1" />
                      {!props.readOnly && detail.trip.status === 'asignado' && (
                        <>
                          <button
                            type="button"
                            onClick={() => props.onEditStops(detail)}
                            className="gk-focus cursor-pointer rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-[11.5px] font-semibold"
                          >
                            Editar paradas
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirming('depart')}
                            className="gk-focus cursor-pointer rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-[11.5px] font-semibold"
                          >
                            Registrar salida
                          </button>
                        </>
                      )}
                      {!props.readOnly &&
                        (detail.trip.status === 'asignado' || detail.trip.status === 'en_curso') && (
                          <button
                            type="button"
                            onClick={openCrewEditor}
                            className="gk-focus cursor-pointer rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-[11.5px] font-semibold"
                          >
                            Corregir tripulación
                          </button>
                        )}
                      {!props.readOnly && detail.trip.status === 'asignado' && (
                        <button
                          type="button"
                          onClick={() => setConfirming('cancel')}
                          className="gk-focus cursor-pointer rounded-[8px] border border-[var(--danger-fg)] bg-[var(--card)] px-2 py-0.5 text-[11.5px] font-semibold text-[var(--danger-fg)]"
                        >
                          Anular viaje
                        </button>
                      )}
                      {!props.readOnly && detail.trip.status === 'en_curso' && (
                        // El cierre manual existe aunque el regreso automático
                        // no llegue: la unidad volvió fuera del radio o el
                        // supervisor cierra el turno a mano (E05-REQ-48).
                        <button
                          type="button"
                          data-testid="trip-close-open"
                          onClick={() => setConfirming('close')}
                          className="gk-focus cursor-pointer rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-[11.5px] font-semibold"
                        >
                          Cerrar viaje
                        </button>
                      )}
                      {!props.readOnly &&
                        detail.trip.status === 'cerrado' &&
                        (detail.resolvableOrders ?? []).length > 0 && (
                          <button
                            type="button"
                            data-testid="trip-resolve-open"
                            onClick={() => setConfirming('resolve')}
                            className="gk-focus cursor-pointer rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-[11.5px] font-semibold"
                          >
                            Resolver pedidos abiertos
                          </button>
                        )}
                      {!props.readOnly && detail.trip.status === 'cerrado' && (
                        <button
                          type="button"
                          data-testid="trip-exclude-open"
                          onClick={() => setConfirming('exclude')}
                          className="gk-focus cursor-pointer rounded-[8px] border border-[var(--danger-fg)] bg-[var(--card)] px-2 py-0.5 text-[11.5px] font-semibold text-[var(--danger-fg)]"
                        >
                          Excluir del veredicto
                        </button>
                      )}
                      {detail.trip.status === 'en_curso' && (
                        <span className="text-[11px] text-[var(--ink-muted)]">
                          Editable hasta que la unidad arranque; después solo se corrige la
                          tripulación (INV-19).
                        </span>
                      )}
                    </div>

                    <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[11.5px]">
                      <dt className="font-semibold text-[var(--ink-muted)]">Tripulación</dt>
                      <dd className="m-0">
                        {detail.crew.operator.fullName} · Unidad {detail.crew.unit.code}
                        {detail.crew.assistants.length > 0
                          ? ` · ayudantes ${detail.crew.assistants
                              .map((assistant) => assistant.fullName)
                              .join(', ')}`
                          : ''}
                      </dd>
                      <dt className="font-semibold text-[var(--ink-muted)]">Paradas</dt>
                      <dd className="tnum m-0">
                        {detail.stops.length === 0
                          ? 'Sin paradas'
                          : detail.stops
                              .map(
                                (stop) =>
                                  `${stop.sequence} · ${stop.label ?? stop.stopType} ${clock(
                                    stop.etaAt,
                                    props.timeZone,
                                  )}`,
                              )
                              .join('   ')}
                      </dd>
                      <dt className="font-semibold text-[var(--ink-muted)]">Ruta</dt>
                      <dd className="m-0">
                        Planeada guardada aparte de la trayectoria real · salida{' '}
                        {clock(detail.trip.plannedDepartureAt, props.timeZone)} · regreso{' '}
                        {clock(detail.trip.plannedReturnAt, props.timeZone)}
                      </dd>
                    </dl>

                    {detail.trip.status === 'en_curso' && (
                      <p className="m-0 text-[11.5px] text-[var(--ink-muted)]">
                        El viaje ya arrancó: se cierra solo al volver al corralón dentro de la
                        compuerta del regreso, o a mano con <em>Cerrar viaje</em>.
                      </p>
                    )}

                    {crewEditing && (
                      <div className="flex flex-col gap-2 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-2">
                        <label className="flex flex-col gap-1 text-[11.5px] font-semibold">
                          Operador
                          <select
                            value={crewOperatorId}
                            onChange={(event) => setCrewOperatorId(event.target.value)}
                            className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2 py-1 text-[12px] font-normal"
                          >
                            {operatorOptions.map((operator) => (
                              <option key={operator.id} value={operator.id}>
                                {operator.isActive
                                  ? operator.fullName
                                  : `${operator.fullName} (inactivo)`}
                              </option>
                            ))}
                          </select>
                        </label>
                        {crewOperatorInactive && (
                          <div
                            data-testid="crew-inactive-operator-note"
                            className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--warn-fg)]"
                          >
                            <span className="min-w-0 flex-1">
                              El operador asignado está inactivo; elige uno activo para guardar.
                            </span>
                            {props.catalogs === null && props.onReloadCatalogs && (
                              <button
                                type="button"
                                onClick={props.onReloadCatalogs}
                                className="gk-focus cursor-pointer rounded-[8px] border border-[var(--warn-fg)] bg-[var(--card)] px-2 py-0.5 font-semibold"
                              >
                                Reintentar catálogo
                              </button>
                            )}
                          </div>
                        )}
                        <fieldset className="m-0 flex flex-col gap-1 border-0 p-0">
                          <legend className="p-0 text-[11.5px] font-semibold">
                            Ayudantes ({crewAssistantIds.length}/5)
                          </legend>
                          {assistantOptions.map((assistant) => {
                            const selected = crewAssistantIds.includes(assistant.id);
                            if (!assistant.isActive) {
                              // La fila inactiva se queda mientras siga asignada y
                              // desaparece al quitarla, como en el catálogo.
                              if (!selected) return null;
                              return (
                                <div
                                  key={assistant.id}
                                  data-testid={`crew-inactive-assistant-${assistant.id}`}
                                  className="flex flex-wrap items-center gap-2 rounded-[8px] bg-[var(--muted)] px-2 py-1 text-[11.5px] text-[var(--ink-muted)]"
                                >
                                  <span className="min-w-0 flex-1">{assistant.fullName}</span>
                                  <span className="rounded-full border border-dashed border-[var(--border)] px-2 py-0.5 text-[10.5px] font-semibold text-[var(--ink)]">
                                    Inactivo
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => removeAssistant(assistant.id)}
                                    className="gk-focus cursor-pointer rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2 py-0.5 text-[11.5px] font-semibold text-[var(--danger-fg)]"
                                  >
                                    Quitar {assistant.fullName}
                                  </button>
                                </div>
                              );
                            }
                            return (
                              <label
                                key={assistant.id}
                                className="flex items-center gap-2 text-[11.5px]"
                              >
                                <input
                                  type="checkbox"
                                  checked={selected}
                                  disabled={!selected && crewAssistantIds.length >= 5}
                                  onChange={() => toggleAssistant(assistant.id)}
                                />
                                {assistant.fullName}
                              </label>
                            );
                          })}
                        </fieldset>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleCrewSave()}
                            className="gk-focus cursor-pointer rounded-[8px] bg-[var(--primary)] px-2 py-0.5 text-[11.5px] font-semibold text-[var(--primary-fg)] disabled:opacity-60"
                          >
                            Guardar corrección
                          </button>
                          <button
                            type="button"
                            onClick={() => setCrewEditing(false)}
                            className="gk-focus cursor-pointer rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2 py-0.5 text-[11.5px] font-semibold"
                          >
                            Cancelar
                          </button>
                        </div>
                      </div>
                    )}

                    {pendingForTrip.length > 0 && !props.readOnly && (
                      <div
                        data-testid="trip-cancellation-band"
                        className="flex flex-col gap-1 rounded-[8px] border border-[var(--warn-fg)] bg-[var(--warn-bg)] p-2 text-[11.5px] text-[var(--warn-fg)]"
                      >
                        {pendingForTrip.map((notice) => (
                          <div key={notice.id} className="flex flex-wrap items-center gap-2">
                            <span className="min-w-0 flex-1">
                              <strong>Cancelación solicitada</strong> · pedido{' '}
                              {notice.erpFolioSnapshot} · {notice.customerNameSnapshot}
                              {notice.reason ? ` · ${notice.reason}` : ''}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setConfirming('conclude');
                                setConcludeOrderId(notice.orderId);
                              }}
                              className="gk-focus cursor-pointer rounded-[8px] border border-[var(--warn-fg)] bg-[var(--card)] px-2 py-0.5 font-semibold"
                            >
                              Concluir cancelación
                            </button>
                          </div>
                        ))}
                      </div>
                    )}

                    {confirming === 'cancel' && (
                      <div
                        data-testid="trip-cancel-confirm"
                        className="flex flex-col gap-2 rounded-[8px] border border-[var(--danger-fg)] bg-[var(--danger-bg)] p-2 text-[11.5px] text-[var(--danger-fg)]"
                      >
                        <span>
                          Se anula el viaje
                          {pendingForTrip.length > 0
                            ? '; el pedido con cancelación pendiente quedará cancelado y el resto vuelve a capturado'
                            : ' y los pedidos vuelven a capturado'}
                          ; la unidad y el operador quedan libres.
                        </span>
                        <label className="flex flex-col gap-1 font-semibold">
                          Motivo
                          <input
                            value={cancelReason}
                            onChange={(event) => setCancelReason(event.target.value)}
                            className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2 py-1 text-[12px] font-normal text-[var(--ink)]"
                          />
                        </label>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={busy || cancelReason.trim().length === 0}
                            onClick={() => void handleCancel()}
                            className="gk-focus cursor-pointer rounded-[8px] border border-[var(--danger-fg)] bg-[var(--card)] px-2 py-0.5 font-semibold disabled:opacity-60"
                          >
                            Anular viaje
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirming(null)}
                            className="gk-focus cursor-pointer rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2 py-0.5 font-semibold text-[var(--ink)]"
                          >
                            Cancelar
                          </button>
                        </div>
                      </div>
                    )}

                    {confirming === 'depart' && (
                      <div
                        data-testid="trip-depart-confirm"
                        className="flex flex-wrap items-center gap-2 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-2 text-[11.5px]"
                      >
                        <span className="flex-1">
                          Se registra la salida con tu autor y hora; después solo se corrige la
                          tripulación.
                        </span>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleDepart()}
                          className="gk-focus cursor-pointer rounded-[8px] bg-[var(--primary)] px-2 py-0.5 font-semibold text-[var(--primary-fg)] disabled:opacity-60"
                        >
                          Registrar salida
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirming(null)}
                          className="gk-focus cursor-pointer rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2 py-0.5 font-semibold"
                        >
                          Cancelar
                        </button>
                      </div>
                    )}

                    {confirming === 'close' && (
                      <div
                        data-testid="trip-close-confirm"
                        className="flex flex-col gap-2 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-2 text-[11.5px]"
                      >
                        <span>
                          Se cierra el viaje con tu autor y la hora del backend; queda en la
                          bitácora y su veredicto se calcula al cerrar. El motivo es opcional.
                        </span>
                        <label className="flex flex-col gap-1 font-semibold">
                          Motivo
                          <input
                            value={closeReason}
                            data-testid="trip-close-reason"
                            onChange={(event) => setCloseReason(event.target.value)}
                            className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2 py-1 text-[12px] font-normal text-[var(--ink)]"
                          />
                        </label>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleClose()}
                            className="gk-focus cursor-pointer rounded-[8px] bg-[var(--primary)] px-2 py-0.5 font-semibold text-[var(--primary-fg)] disabled:opacity-60"
                          >
                            Cerrar viaje
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirming(null)}
                            className="gk-focus cursor-pointer rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2 py-0.5 font-semibold"
                          >
                            Cancelar
                          </button>
                        </div>
                      </div>
                    )}

                    {confirming === 'resolve' && (
                      <div
                        data-testid="trip-resolve-confirm"
                        className="flex flex-col gap-2 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-2 text-[11.5px]"
                      >
                        <span>
                          Se resuelven los pedidos abiertos sin entrega de este viaje cerrado; la
                          historia del viaje se conserva y cada pedido recibe su efecto:
                        </span>
                        <ul className="m-0 list-disc pl-4">
                          {(detail.resolvableOrders ?? []).map((order) => (
                            <li
                              key={order.orderId}
                              data-testid={`trip-resolve-effect-${order.erpFolio}`}
                            >
                              Pedido <span className="font-mono">{order.erpFolio}</span>:{' '}
                              {order.effect === 'cancelado'
                                ? 'pasa a cancelado y se concluye su solicitud'
                                : 'vuelve a capturado'}
                            </li>
                          ))}
                        </ul>
                        <label className="flex flex-col gap-1 font-semibold">
                          Motivo (opcional)
                          <input
                            value={resolveReason}
                            data-testid="trip-resolve-reason"
                            maxLength={500}
                            onChange={(event) => setResolveReason(event.target.value)}
                            className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2 py-1 text-[12px] font-normal text-[var(--ink)]"
                          />
                        </label>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            data-testid="trip-resolve-confirm-button"
                            disabled={busy}
                            onClick={() => void handleResolve()}
                            className="gk-focus cursor-pointer rounded-[8px] bg-[var(--primary)] px-2 py-0.5 font-semibold text-[var(--primary-fg)] disabled:opacity-60"
                          >
                            Confirmar resolución
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirming(null)}
                            className="gk-focus cursor-pointer rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2 py-0.5 font-semibold"
                          >
                            Cancelar
                          </button>
                        </div>
                      </div>
                    )}

                    {resolvedNotice && (
                      <div
                        data-testid="trip-resolve-result"
                        role="status"
                        className="rounded-[8px] border border-[var(--ok-fg)] bg-[var(--ok-bg)] p-2 text-[11.5px] text-[var(--ok-fg)]"
                      >
                        Pedidos abiertos resueltos:{' '}
                        {resolvedNotice
                          .map((order) => `${order.erpFolio} → ${order.effect}`)
                          .join(', ')}
                        .
                      </div>
                    )}

                    {confirming === 'exclude' && (
                      <div
                        data-testid="trip-exclude-confirm"
                        className="flex flex-col gap-2 rounded-[8px] border border-[var(--danger-fg)] bg-[var(--danger-bg)] p-2 text-[11.5px] text-[var(--danger-fg)]"
                      >
                        <span>
                          El viaje sale del juicio de continuidad, con tu autor y el motivo. No
                          cambia el estado del viaje ni reabre nada; la decisión es definitiva.
                        </span>
                        <label className="flex flex-col gap-1 font-semibold">
                          Motivo
                          <input
                            value={excludeReason}
                            data-testid="trip-exclude-reason"
                            onChange={(event) => setExcludeReason(event.target.value)}
                            className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2 py-1 text-[12px] font-normal text-[var(--ink)]"
                          />
                        </label>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={busy || excludeReason.trim().length === 0}
                            onClick={() => void handleExclude()}
                            className="gk-focus cursor-pointer rounded-[8px] border border-[var(--danger-fg)] bg-[var(--card)] px-2 py-0.5 font-semibold disabled:opacity-60"
                          >
                            Excluir del veredicto
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirming(null)}
                            className="gk-focus cursor-pointer rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2 py-0.5 font-semibold text-[var(--ink)]"
                          >
                            Cancelar
                          </button>
                        </div>
                      </div>
                    )}

                    {confirming === 'conclude' && (
                      <div
                        data-testid="trip-conclude-confirm"
                        className="flex flex-wrap items-center gap-2 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-2 text-[11.5px]"
                      >
                        <span className="flex-1">
                          Se retira el pedido de la parada, se elimina si queda vacía y el pedido
                          pasa a cancelado.
                        </span>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleConclude(concludeOrderId ?? '')}
                          className="gk-focus cursor-pointer rounded-[8px] bg-[var(--primary)] px-2 py-0.5 font-semibold text-[var(--primary-fg)] disabled:opacity-60"
                        >
                          Concluir cancelación
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirming(null)}
                          className="gk-focus cursor-pointer rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2 py-0.5 font-semibold"
                        >
                          Cancelar
                        </button>
                      </div>
                    )}

                    {actionError && (
                      <p role="status" className="m-0 text-[11.5px] text-[var(--danger-fg)]">
                        {actionError}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}

      {selectedTrip && detail && !detailLoading && (
        <span className="text-[10.5px] text-[var(--ink-muted)]">
          Ruta planeada vigente: {detail.plannedRoute.legs.length} tramos ·{' '}
          {Math.round(detail.plannedRoute.totalDurationSeconds / 60)} min
        </span>
      )}
    </div>
  );
}
