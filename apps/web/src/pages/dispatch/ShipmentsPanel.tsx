import React from 'react';
import {
  type DispatchShipment,
  type ListDispatchShipmentsResponse,
  type ShipmentOrderRef,
  type SuggestedShipmentPair,
} from '@geokontrol/core';
import { formatClock } from '../../lib/datetime.js';
import { formatDateLabel, formatDistanceKm, shortAddress } from './format.js';

export interface ShipmentsPanelProps {
  mode: 'list' | 'add';
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  data: ListDispatchShipmentsResponse | null;
  hasItems: boolean;
  activePair: SuggestedShipmentPair | null;
  pairShipments: DispatchShipment[];
  pairDistanceLabel: string;
  mergingPairKey: string | null;
  mergeError: string | null;
  onMergePair: (pair: SuggestedShipmentPair) => void;
  onDismissPair: (pair: SuggestedShipmentPair) => void;
  isSupervisor: boolean;
  allShipments: DispatchShipment[];
  localStops: Array<{ shipmentId: string | null }>;
  colorFor: (shipmentId: string) => string;
  onAddShipment: (shipment: DispatchShipment) => void;
  onBackToArmado: () => void;
  selectedId: string | null;
  onSelect: (shipmentId: string) => void;
  nearbyShipmentIds: Set<string>;
  todayShipments: DispatchShipment[];
  upcomingShipments: DispatchShipment[];
  overdueOpen: boolean;
  onToggleOverdue: () => void;
  onOpenOverdue: () => void;
  timeZone: string;
}

function ShipmentRow({
  shipment,
  selected,
  color,
  isNearby,
  showDeliveryDate,
  onSelect,
}: {
  shipment: DispatchShipment;
  selected: boolean;
  color: string;
  isNearby: boolean;
  showDeliveryDate?: boolean;
  onSelect: () => void;
}) {
  const primaryOrder = shipment.orders[0];
  const folios = shipment.orders.map((order) => order.erpFolio).join(' · ');
  const customerLabel =
    shipment.customerCount > 1 && primaryOrder
      ? `${primaryOrder.customerNameSnapshot} +${shipment.customerCount - 1}`
      : (primaryOrder?.customerNameSnapshot ?? 'Envío');

  return (
    <button
      type="button"
      data-testid={`shipment-row-${shipment.id}`}
      aria-pressed={selected}
      onClick={onSelect}
      className={`grid w-full grid-cols-[14px_1fr_auto] items-start gap-2.5 rounded-[8px] border p-2 text-left ${
        selected
          ? 'border-[var(--primary)] bg-[var(--muted)] outline outline-2 outline-[var(--primary)] outline-offset-[-2px]'
          : 'border-[var(--border)] bg-[var(--card)] hover:border-[var(--primary)]'
      } gk-focus cursor-pointer`}
    >
      <span
        aria-hidden="true"
        data-testid={`shipment-color-${shipment.id}`}
        className="mt-1 h-[11px] w-[11px] rounded-full"
        style={{ backgroundColor: color }}
      />
      <span className="min-w-0">
        <span className="flex flex-wrap items-baseline gap-1.5">
          <span className="text-[13px] font-bold">{customerLabel}</span>
          <span className="font-mono text-[12px] font-semibold text-[var(--ink-muted)]">
            {folios}
          </span>
        </span>
        <span className="mt-0.5 block text-[11.5px] text-[var(--ink-muted)]">
          {primaryOrder ? shortAddress(primaryOrder.deliveryAddressSnapshot) : ''} ·{' '}
          <span className="tnum">{formatDistanceKm(shipment.distanceMeters)}</span>
          {showDeliveryDate && (
            <> · entrega del {formatDateLabel(shipment.earliestDeliveryDate)}</>
          )}
        </span>
      </span>
      <span className="flex max-w-[190px] flex-wrap justify-end gap-1">
        <span className="rounded-full border border-[var(--border)] bg-[var(--card)] px-2 py-[1px] text-[10.5px] font-semibold text-[var(--ink-muted)]">
          {shipment.orderCount} {shipment.orderCount === 1 ? 'pedido' : 'pedidos'}
        </span>
        {shipment.jointDelivery && (
          <span className="rounded-full bg-[var(--ok-bg)] px-2 py-[1px] text-[10.5px] font-semibold text-[var(--ok-fg)]">
            conjunta
          </span>
        )}
        {isNearby && (
          <span className="rounded-full bg-[var(--warn-bg)] px-2 py-[1px] text-[10.5px] font-semibold text-[var(--warn-fg)]">
            30 m
          </span>
        )}
        {shipment.reservation && (
          <span className="rounded-full border border-[var(--border)] px-2 py-[1px] text-[10.5px] font-semibold text-[var(--ink-muted)]">
            reservado
          </span>
        )}
        {shipment.activeTrip && (
          <span className="rounded-full bg-[var(--primary)] px-2 py-[1px] text-[10.5px] font-semibold text-[var(--primary-fg)]">
            en el viaje
          </span>
        )}
      </span>
    </button>
  );
}

function ShipmentCustomerDetail({ shipment }: { shipment: DispatchShipment }) {
  return (
    <div
      data-testid="shipment-customers"
      className="rounded-[8px] border border-[var(--border)] border-l-4 border-l-[var(--primary)] bg-[var(--card)] p-2.5 text-[11.5px]"
    >
      <p className="m-0 text-[10.5px] font-bold uppercase tracking-[0.04em] text-[var(--ink-muted)]">
        Clientes en esta parada
      </p>
      <ul className="m-0 mt-1 list-none space-y-1 p-0">
        {shipment.orders.map((order: ShipmentOrderRef, index: number) => (
          <li key={order.id} className="flex flex-wrap items-baseline gap-1.5">
            <span className="font-mono text-[11.5px] font-semibold">{order.erpFolio}</span>
            <span className="font-semibold">{order.customerNameSnapshot}</span>
            <span className="text-[var(--ink-muted)]">
              {index === 0 ? 'toma el color de la parada' : 'se lista aparte'}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Panel de envíos: listado del día, atrasados, modo agregar y sugerencia de unión. */
export function ShipmentsPanel(props: ShipmentsPanelProps) {
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-auto p-3">
      {props.mode === 'add' && (
        <div className="flex items-center gap-2 rounded-[8px] border border-[var(--border)] bg-[var(--card)] p-2 text-[11.5px] text-[var(--ink-muted)]">
          <span className="flex-1">
            Cada alta reserva el envío a tu nombre hasta guardar, salir o vencer el plazo.
          </span>
          <button
            type="button"
            onClick={props.onBackToArmado}
            className="gk-focus cursor-pointer rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 font-semibold text-[var(--ink)]"
          >
            Volver al armado
          </button>
        </div>
      )}

      {props.mode === 'add' ? (
        <section data-testid="add-shipments" aria-label="Envíos disponibles" className="flex flex-col gap-1.5">
          {props.allShipments.map((shipment) => {
            const inTrip = props.localStops.some((stop) => stop.shipmentId === shipment.id);
            const reservedByOther =
              shipment.reservation && !shipment.reservation.mine
                ? shipment.reservation
                : null;
            const label = shipment.orders[0]?.customerNameSnapshot ?? 'Envío';
            return (
              <button
                key={shipment.id}
                type="button"
                data-testid={`add-shipment-${shipment.id}`}
                disabled={inTrip || Boolean(reservedByOther)}
                onClick={() => props.onAddShipment(shipment)}
                className={`grid w-full grid-cols-[14px_1fr_auto] items-center gap-2.5 rounded-[8px] border p-2 text-left ${
                  reservedByOther
                    ? 'border-[var(--border)] bg-[var(--muted)] opacity-60'
                    : 'border-[var(--border)] bg-[var(--card)] hover:border-[var(--primary)]'
                } gk-focus cursor-pointer disabled:cursor-not-allowed`}
              >
                <span
                  className="h-[11px] w-[11px] rounded-full"
                  style={{ backgroundColor: props.colorFor(shipment.id) }}
                />
                <span className="min-w-0">
                  <span className="block truncate text-[12.5px] font-semibold">
                    {label}{' '}
                    <span className="font-mono text-[11.5px] text-[var(--ink-muted)]">
                      {shipment.orders.map((order) => order.erpFolio).join(' · ')}
                    </span>
                  </span>
                  <span className="block truncate text-[11px] text-[var(--ink-muted)]">
                    {reservedByOther
                      ? `Reservado por ${reservedByOther.supervisorName} desde ${formatClock(
                          reservedByOther.reservedAt,
                          props.timeZone,
                        )}`
                      : `${formatDistanceKm(shipment.distanceMeters)} · ${
                          shipment.orderCount
                        } ${shipment.orderCount === 1 ? 'pedido' : 'pedidos'}`}
                  </span>
                </span>
                <span className="rounded-full border border-[var(--border)] px-2 py-[1px] text-[10.5px] font-semibold text-[var(--ink-muted)]">
                  {inTrip ? 'en el viaje' : reservedByOther ? 'reservado' : '＋ agregar'}
                </span>
              </button>
            );
          })}
        </section>
      ) : (
        <>
          {props.loading && (
            <div data-testid="dispatch-loading" className="flex flex-col gap-2">
              {[0, 1, 2].map((key) => (
                <div
                  key={key}
                  className="h-[52px] animate-pulse rounded-[8px] border border-[var(--border)] bg-[var(--muted)]"
                />
              ))}
            </div>
          )}

          {!props.loading && props.error && (
            <div
              role="alert"
              className="rounded-[8px] border border-[var(--border)] bg-[var(--danger-bg)] p-3 text-[12.5px] text-[var(--danger-fg)]"
            >
              <p className="m-0">{props.error}</p>
              <button
                type="button"
                onClick={props.onRetry}
                className="gk-focus mt-2 cursor-pointer rounded-[8px] border border-[var(--danger-fg)] bg-[var(--card)] px-2.5 py-1 text-[12px] font-semibold text-[var(--danger-fg)]"
              >
                Reintentar
              </button>
            </div>
          )}

          {!props.loading && !props.error && props.activePair && (
            <div
              role="group"
              aria-label="Sugerencia de unión"
              data-testid="merge-suggestion"
              className="rounded-[8px] border border-[var(--warn-bg)] bg-[var(--warn-bg)] p-2.5 text-[var(--warn-fg)]"
            >
              <b className="block text-[12.5px]">
                {props.pairShipments.length === 2 ? '2 pines a' : 'Pines a'}{' '}
                {props.pairDistanceLabel}
              </b>
              <p className="m-0 mt-0.5 text-[11.5px]">
                {props.pairShipments
                  .map((shipment) => shipment.orders[0]?.deliveryAddressSnapshot)
                  .filter(Boolean)
                  .join(' y ')}{' '}
                · mismo acceso, distinto cliente. No se agrupan sin tu confirmación.
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {props.isSupervisor && (
                  <button
                    type="button"
                    onClick={() => props.onMergePair(props.activePair!)}
                    disabled={props.mergingPairKey !== null}
                    className="gk-focus cursor-pointer rounded-[8px] border border-[var(--warn-fg)] bg-[var(--card)] px-2.5 py-1 text-[12px] font-semibold text-[var(--warn-fg)] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {props.mergingPairKey !== null ? 'Uniendo…' : 'Unir en una parada'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => props.onDismissPair(props.activePair!)}
                  className="gk-focus cursor-pointer rounded-[8px] border border-[var(--warn-fg)] bg-[var(--card)] px-2.5 py-1 text-[12px] font-semibold text-[var(--warn-fg)]"
                >
                  Mantener separados
                </button>
              </div>
              {props.mergeError && (
                <p role="alert" className="m-0 mt-1.5 text-[11.5px] font-semibold">
                  {props.mergeError}
                </p>
              )}
            </div>
          )}

          {!props.loading && !props.error && !props.hasItems && (
            <div
              data-testid="dispatch-empty"
              className="rounded-[8px] border border-[var(--border)] bg-[var(--card)] p-3 text-[12.5px] text-[var(--ink-muted)]"
            >
              <p className="m-0">
                No hay pedidos capturados pendientes de despacho para hoy.
              </p>
              {(props.data?.counts.overdue ?? 0) > 0 && (
                <button
                  type="button"
                  onClick={props.onOpenOverdue}
                  className="gk-focus mt-2 cursor-pointer rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[12px] font-semibold text-[var(--primary)]"
                >
                  Ver atrasados
                </button>
              )}
            </div>
          )}

          {!props.loading && !props.error && props.todayShipments.length > 0 && (
            <section aria-label="Envíos de hoy" className="flex flex-col gap-1.5">
              <h2 className="m-0 text-[10.5px] font-bold uppercase tracking-[0.04em] text-[var(--ink-muted)]">
                Hoy
              </h2>
              {props.todayShipments.map((shipment) => (
                <React.Fragment key={shipment.id}>
                  <ShipmentRow
                    shipment={shipment}
                    selected={shipment.id === props.selectedId}
                    color={props.colorFor(shipment.id)}
                    isNearby={props.nearbyShipmentIds.has(shipment.id)}
                    onSelect={() => props.onSelect(shipment.id)}
                  />
                  {shipment.id === props.selectedId && shipment.customerCount > 1 && (
                    <ShipmentCustomerDetail shipment={shipment} />
                  )}
                </React.Fragment>
              ))}
            </section>
          )}

          {!props.loading && !props.error && props.upcomingShipments.length > 0 && (
            <section aria-label="Envíos próximos" className="flex flex-col gap-1.5">
              <h2 className="m-0 text-[10.5px] font-bold uppercase tracking-[0.04em] text-[var(--ink-muted)]">
                Próximos
              </h2>
              {props.upcomingShipments.map((shipment) => (
                <React.Fragment key={shipment.id}>
                  <ShipmentRow
                    shipment={shipment}
                    selected={shipment.id === props.selectedId}
                    color={props.colorFor(shipment.id)}
                    isNearby={props.nearbyShipmentIds.has(shipment.id)}
                    showDeliveryDate
                    onSelect={() => props.onSelect(shipment.id)}
                  />
                  {shipment.id === props.selectedId && shipment.customerCount > 1 && (
                    <ShipmentCustomerDetail shipment={shipment} />
                  )}
                </React.Fragment>
              ))}
              <p className="m-0 text-[11px] text-[var(--ink-muted)]">
                Puedes adelantar los envíos de fechas futuras.
              </p>
            </section>
          )}

          {!props.loading && !props.error && (props.data?.counts.overdue ?? 0) > 0 && (
            <section aria-label="Envíos atrasados" className="mt-1">
              <button
                type="button"
                aria-expanded={props.overdueOpen}
                onClick={props.onToggleOverdue}
                className="gk-focus flex w-full cursor-pointer items-center justify-between rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1.5 text-[12px] font-semibold text-[var(--ink)]"
              >
                <span>Atrasados</span>
                <span className="tnum rounded-full bg-[var(--warn-bg)] px-2 py-0.5 text-[11px] font-bold text-[var(--warn-fg)]">
                  {props.data?.counts.overdue ?? 0}
                </span>
              </button>
              {props.overdueOpen && (
                <div data-testid="overdue-list" className="mt-1.5 flex flex-col gap-1.5">
                  {(props.data?.overdue ?? []).map((shipment) => (
                    <React.Fragment key={shipment.id}>
                      <ShipmentRow
                        shipment={shipment}
                        selected={shipment.id === props.selectedId}
                        color={props.colorFor(shipment.id)}
                        isNearby={props.nearbyShipmentIds.has(shipment.id)}
                        showDeliveryDate
                        onSelect={() => props.onSelect(shipment.id)}
                      />
                      {shipment.id === props.selectedId && shipment.customerCount > 1 && (
                        <ShipmentCustomerDetail shipment={shipment} />
                      )}
                    </React.Fragment>
                  ))}
                </div>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
}
