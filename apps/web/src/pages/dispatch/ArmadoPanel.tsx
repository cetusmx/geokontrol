import React from 'react';
import type { DispatchCatalogs, OrderMode } from '@geokontrol/core';
import { CrewBlock } from './CrewBlock.js';
import { ReservationCountdown } from './ReservationCountdown.js';
import { SequenceList, type SequenceStopView } from './SequenceList.js';
import { formatDuration } from '../../lib/datetime.js';

export interface ArmadoPanelProps {
  pivotTitle: string | null;
  pivotFolio: string | null;
  departureAt: string;
  departureValue: string;
  returnLabel: string | null;
  timeZone: string;
  orderMode: OrderMode;
  stops: SequenceStopView[];
  totals: {
    stops: number;
    durationSeconds: number;
    distanceMeters: number;
  } | null;
  planLoading: boolean;
  planError: string | null;
  saving: boolean;
  saveError: string | null;
  expired: boolean;
  expiresAt: string | null;
  conflictNotice: string | null;
  reorderNotice: string | null;
  catalogs: DispatchCatalogs | null;
  unitId: string;
  operatorId: string;
  assistantIds: string[];
  unitBusyNotice: string | null;
  operatorBusyNotice: string | null;
  confirmingOperatorBusy: boolean;
  /** Ref del botón `Guardar viaje`, para devolverle el foco al cancelar. */
  saveButtonRef: React.RefObject<HTMLButtonElement | null>;
  selectedClientId: string | null;
  onDepartureChange: (value: string) => void;
  onExpire: () => void;
  onRetake: () => void;
  onDiscard: () => void;
  onSave: () => void;
  onAddShipments: () => void;
  onMove: (clientId: string, direction: -1 | 1) => void;
  onReorder: (fromClientId: string, toIndex: number) => void;
  onRemove: (clientId: string) => void;
  onSelectStop: (clientId: string) => void;
  onUnitChange: (unitId: string) => void;
  onOperatorChange: (operatorId: string) => void;
  onAssistantToggle: (assistantId: string) => void;
  onConfirmOperatorBusy: () => void;
  onCancelOperatorBusy: () => void;
}

function formatDistanceLabel(meters: number): string {
  return `${(meters / 1000).toFixed(1)} km`;
}

/**
 * Modo de armado sobre el panel del 40%: secuencia, totales, tripulación y
 * guardado. Todo lo que se muestra viene del plan del backend (INV-11, INV-13).
 */
export function ArmadoPanel(props: ArmadoPanelProps) {
  const disabled = props.saving || props.planLoading;
  // Sin plan vigente no se guarda: no se estiman tiempos a mano (E02-REQ-22).
  const hasActiveStops = props.stops.some((stop) => !stop.ownerNote);
  const saveDisabled =
    disabled || props.expired || Boolean(props.planError) || !hasActiveStops;

  return (
    <section
      data-testid="armado-panel"
      aria-label="Armado de viaje"
      className="flex min-h-0 flex-1 flex-col overflow-hidden"
    >
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-[var(--border)] bg-[var(--card)] px-3 py-2">
        <span className="text-[13px] font-bold">Armando viaje</span>
        <span className="text-[11px] text-[var(--ink-muted)]">
          {props.expired ? 'sin reserva' : 'sin guardar'}
        </span>
        <ReservationCountdown
          expiresAt={props.expiresAt}
          onExpire={props.onExpire}
          paused={props.expired}
        />
        <span className="flex-1" />
        <button
          type="button"
          onClick={props.onDiscard}
          disabled={props.saving}
          className="gk-focus h-8 cursor-pointer rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 text-[12px] font-semibold disabled:cursor-not-allowed disabled:opacity-50"
        >
          Salir
        </button>
        <button
          type="button"
          ref={props.saveButtonRef}
          onClick={props.onSave}
          disabled={saveDisabled}
          className="gk-focus h-8 cursor-pointer rounded-[8px] border border-[var(--primary)] bg-[var(--primary)] px-2.5 text-[12px] font-semibold text-[var(--primary-fg)] disabled:cursor-not-allowed disabled:opacity-50"
        >
          {props.saving ? 'Guardando…' : 'Guardar viaje'}
        </button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-auto p-3">
        <div
          role="status"
          aria-live="polite"
          data-testid="armado-reorder-notice"
          className="sr-only"
        >
          {props.reorderNotice ?? ''}
        </div>

        {props.expired && (
          <div
            role="status"
            data-testid="armado-expired"
            className="rounded-[8px] border border-[var(--warn-bg)] bg-[var(--warn-bg)] p-2.5 text-[12px] text-[var(--warn-fg)]"
          >
            <b className="block">Reserva liberada</b>
            <p className="m-0 mt-0.5">
              Lo armado sigue aquí, pero ya no está reservado. Al retomar se reservan solo los
              envíos que sigan libres; los que tomó otro supervisor quedan fuera.
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={props.onRetake}
                disabled={props.planLoading}
                className="gk-focus cursor-pointer rounded-[8px] border border-[var(--warn-fg)] bg-[var(--card)] px-2.5 py-1 text-[12px] font-semibold text-[var(--warn-fg)] disabled:cursor-not-allowed disabled:opacity-60"
              >
                Retomar viaje
              </button>
              <button
                type="button"
                onClick={props.onDiscard}
                className="gk-focus cursor-pointer rounded-[8px] border border-[var(--warn-fg)] bg-[var(--card)] px-2.5 py-1 text-[12px] font-semibold text-[var(--warn-fg)]"
              >
                Descartar
              </button>
            </div>
          </div>
        )}

        {props.planLoading && (
          <p data-testid="armado-plan-loading" className="m-0 text-[11.5px] text-[var(--ink-muted)]">
            Calculando ruta…
          </p>
        )}

        {props.planError && (
          <div
            role="alert"
            data-testid="armado-plan-error"
            className="rounded-[8px] border border-[var(--border)] bg-[var(--danger-bg)] p-2.5 text-[12px] text-[var(--danger-fg)]"
          >
            <p className="m-0">{props.planError}</p>
            <p className="m-0 mt-1 text-[11.5px]">
              La secuencia se conserva; no se estiman tiempos a mano.
            </p>
          </div>
        )}

        {props.saveError && (
          <div
            role="alert"
            data-testid="armado-save-error"
            className="rounded-[8px] border border-[var(--border)] bg-[var(--danger-bg)] p-2.5 text-[12px] text-[var(--danger-fg)]"
          >
            {props.saveError}
          </div>
        )}

        {props.conflictNotice && (
          <div
            role="status"
            data-testid="armado-conflict"
            className="rounded-[8px] border border-[var(--warn-bg)] bg-[var(--warn-bg)] p-2.5 text-[12px] text-[var(--warn-fg)]"
          >
            {props.conflictNotice}
          </div>
        )}

        {props.pivotTitle && (
          <div
            data-testid="armado-pivot"
            className="flex items-start gap-2 rounded-[8px] border border-[var(--border)] border-l-4 border-l-[var(--primary)] bg-[var(--card)] p-2 text-[12px]"
          >
            <span className="text-[10.5px] font-bold uppercase tracking-[0.04em] text-[var(--ink-muted)]">
              Pivote
            </span>
            <span className="min-w-0">
              <b className="block truncate">
                {props.pivotTitle}
                {props.pivotFolio ? (
                  <span className="ml-1 font-mono text-[11.5px] font-semibold text-[var(--ink-muted)]">
                    {props.pivotFolio}
                  </span>
                ) : null}
              </b>
              <span className="block text-[11px] text-[var(--ink-muted)]">
                Ordena la secuencia; no fija la primera parada.
              </span>
            </span>
          </div>
        )}

        <label className="flex items-center gap-2 text-[11.5px] text-[var(--ink-muted)]">
          <span className="font-semibold text-[var(--ink)]">Salida planeada</span>
          <input
            type="time"
            aria-label="Salida planeada"
            title={props.departureAt}
            value={props.departureValue}
            disabled={disabled}
            onChange={(event) => props.onDepartureChange(event.target.value)}
            className="gk-focus h-7 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-1.5 font-mono text-[12px] text-[var(--ink)]"
          />
        </label>

        <SequenceList
          stops={props.stops}
          departureLabel={props.departureValue}
          returnLabel={props.returnLabel}
          timeZone={props.timeZone}
          selectedClientId={props.selectedClientId}
          disabled={disabled}
          onSelect={props.onSelectStop}
          onMove={props.onMove}
          onReorder={props.onReorder}
          onRemove={props.onRemove}
        />

        <div className="flex flex-wrap items-center gap-2 text-[12px]">
          <button
            type="button"
            onClick={props.onAddShipments}
            disabled={props.saving}
            className="gk-focus cursor-pointer rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2 py-1 font-semibold disabled:cursor-not-allowed disabled:opacity-50"
          >
            ＋ Agregar envío
          </button>
          <span className="flex-1" />
          <span
            data-testid="armado-order-mode"
            className="rounded-full border border-[var(--border)] bg-[var(--card)] px-2 py-0.5 text-[10.5px] font-semibold text-[var(--ink-muted)]"
          >
            orden: {props.orderMode}
          </span>
        </div>

        <CrewBlock
          catalogs={props.catalogs}
          unitId={props.unitId}
          operatorId={props.operatorId}
          assistantIds={props.assistantIds}
          unitBusyNotice={props.unitBusyNotice}
          operatorBusyNotice={props.operatorBusyNotice}
          confirmingOperatorBusy={props.confirmingOperatorBusy}
          disabled={disabled}
          onUnitChange={props.onUnitChange}
          onOperatorChange={props.onOperatorChange}
          onAssistantToggle={props.onAssistantToggle}
          onConfirmOperatorBusy={props.onConfirmOperatorBusy}
          onCancelOperatorBusy={props.onCancelOperatorBusy}
        />

        <div
          data-testid="armado-totals"
          className="flex flex-wrap items-baseline gap-2 border-t border-[var(--border)] pt-2 text-[12px] text-[var(--ink-muted)]"
        >
          <span className="tnum text-[14px] font-bold text-[var(--ink)]">
            {props.totals ? `${props.totals.stops} ${props.totals.stops === 1 ? 'parada' : 'paradas'}` : '0 paradas'}
          </span>
          {props.totals && (
            <span className="tnum">{formatDuration(props.totals.durationSeconds)}</span>
          )}
          {props.totals && (
            <span className="tnum">{formatDistanceLabel(props.totals.distanceMeters)}</span>
          )}
          <span className="flex-1" />
          <span className="text-[11px]">
            Los tiempos salen del backend (OSRM + servicio por parada).
          </span>
        </div>
      </div>
    </section>
  );
}
