import React, { useRef } from 'react';
import type { StopType } from '@geokontrol/core';
import { formatClock } from '../../lib/datetime.js';

export interface SequenceStopView {
  clientId: string;
  sequence: number;
  /** Tipo de parada: las especiales se pintan punteadas y sin color de envío. */
  stopType: StopType;
  title: string;
  subtitle: string;
  etaAt: string | null;
  color: string;
  jointDelivery: boolean;
  /** La reserva venció: la fila se conserva atenuada (E02-REQ-53). */
  stale?: boolean;
  /** Envío que otro supervisor tomó al retomar: queda fuera y marcado. */
  ownerNote?: string | null;
}

export interface SequenceListProps {
  stops: SequenceStopView[];
  departureLabel: string;
  returnLabel: string | null;
  timeZone: string;
  selectedClientId: string | null;
  disabled?: boolean;
  onSelect: (clientId: string) => void;
  onMove: (clientId: string, direction: -1 | 1) => void;
  onReorder: (fromClientId: string, toIndex: number) => void;
  onRemove: (clientId: string) => void;
}

/**
 * Secuencia del armado: `Salida · CD` y `Regreso · CD` fijos en los extremos y
 * paradas numeradas con su hora estimada. Se pinta desde el plan del backend;
 * reordenar es arrastrar o usar las flechas (E02-REQ-11, E02-REQ-12).
 */
export function SequenceList(props: SequenceListProps) {
  const draggingRef = useRef<string | null>(null);

  return (
    <ol
      data-testid="plan-sequence"
      className="m-0 flex list-none flex-col gap-1 p-0"
      aria-label="Secuencia del viaje en armado"
    >
      <li
        data-testid="plan-departure"
        className="grid grid-cols-[20px_18px_1fr_auto] items-center gap-2 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2 py-1.5"
      >
        <span aria-hidden="true" className="text-[11px] text-[var(--ink-muted)]">
          ▣
        </span>
        <span aria-hidden="true" className="text-[11px] text-[var(--ink-muted)]">
          ·
        </span>
        <span className="min-w-0">
          <span className="block text-[12.5px] font-semibold">
            Salida · Centro de distribución
          </span>
          <span className="block text-[11px] text-[var(--ink-muted)]">
            La duración del viaje empieza aquí
          </span>
        </span>
        <span className="tnum font-mono text-[12px] font-semibold">{props.departureLabel}</span>
      </li>

      {props.stops.map((stop, index) => {
        const selected = stop.clientId === props.selectedClientId;
        // Las paradas especiales llevan borde punteado y número neutro: no son
        // envíos y no tienen color de envío (EXPERIENCE.md, E02-REQ-32).
        const special = stop.stopType !== 'entrega';
        return (
          <li
            key={stop.clientId}
            data-testid={`plan-stop-row-${stop.clientId}`}
            data-sequence={stop.sequence}
            data-stop-type={stop.stopType}
            draggable={!props.disabled}
            onDragStart={(event) => {
              draggingRef.current = stop.clientId;
              event.dataTransfer?.setData('text/plain', stop.clientId);
            }}
            onDragOver={(event) => {
              if (draggingRef.current) event.preventDefault();
            }}
            onDrop={(event) => {
              event.preventDefault();
              const from = draggingRef.current ?? event.dataTransfer?.getData('text/plain') ?? '';
              draggingRef.current = null;
              if (from && from !== stop.clientId) props.onReorder(from, index);
            }}
            onDragEnd={() => {
              draggingRef.current = null;
            }}
            className={`grid grid-cols-[20px_22px_1fr_auto_auto] items-center gap-2 rounded-[8px] border px-2 py-1.5 ${
              selected
                ? 'border-[var(--primary)] bg-[var(--muted)]'
                : special
                  ? 'border-[var(--border)] bg-[var(--surface)]'
                  : 'border-[var(--border)] bg-[var(--card)]'
            } ${special ? 'border-dashed' : ''} ${
              stop.stale || stop.ownerNote ? 'opacity-60' : ''
            }`}
          >
            <span
              aria-hidden="true"
              className="cursor-grab text-[11px] text-[var(--ink-muted)]"
              title="Arrastra para reordenar"
            >
              ⋮⋮
            </span>
            <span
              data-testid={`plan-stop-number-${stop.clientId}`}
              className={`grid h-[22px] w-[22px] place-items-center rounded-full font-mono text-[11px] font-bold ${
                special ? 'border border-dashed border-[var(--border)] bg-[var(--muted)] text-[var(--ink)]' : ''
              }`}
              style={special ? undefined : { backgroundColor: stop.color, color: 'var(--card)' }}
            >
              {stop.sequence}
            </span>
            <button
              type="button"
              onClick={() => props.onSelect(stop.clientId)}
              className="gk-focus min-w-0 cursor-pointer border-0 bg-transparent p-0 text-left"
            >
              <span className="block truncate text-[12.5px] font-semibold">
                {stop.title}
                {stop.jointDelivery && (
                  <span
                    data-testid={`plan-stop-joint-${stop.clientId}`}
                    className="ml-1.5 rounded-full bg-[var(--ok-bg)] px-1.5 py-[1px] text-[10px] font-semibold text-[var(--ok-fg)]"
                  >
                    conjunta
                  </span>
                )}
              </span>
              <span className="block truncate text-[11px] text-[var(--ink-muted)]">
                {stop.ownerNote ? (
                  <span
                    data-testid={`plan-stop-owner-${stop.clientId}`}
                    className="font-semibold text-[var(--warn-fg)]"
                  >
                    {stop.ownerNote}
                  </span>
                ) : (
                  stop.subtitle
                )}
              </span>
            </button>
            <span className="tnum font-mono text-[12px] font-semibold">
              {stop.etaAt ? formatClock(stop.etaAt, props.timeZone) : '—'}
            </span>
            <span className="flex items-center gap-1">
              <button
                type="button"
                aria-label={`Subir parada ${stop.sequence}`}
                onClick={() => props.onMove(stop.clientId, -1)}
                disabled={props.disabled || index === 0}
                className="gk-focus h-6 w-6 cursor-pointer rounded-[4px] border border-[var(--border)] bg-[var(--card)] text-[11px] disabled:cursor-not-allowed disabled:opacity-40"
              >
                ↑
              </button>
              <button
                type="button"
                aria-label={`Bajar parada ${stop.sequence}`}
                onClick={() => props.onMove(stop.clientId, 1)}
                disabled={props.disabled || index === props.stops.length - 1}
                className="gk-focus h-6 w-6 cursor-pointer rounded-[4px] border border-[var(--border)] bg-[var(--card)] text-[11px] disabled:cursor-not-allowed disabled:opacity-40"
              >
                ↓
              </button>
              <button
                type="button"
                aria-label={`Quitar parada ${stop.sequence}`}
                onClick={() => props.onRemove(stop.clientId)}
                disabled={props.disabled}
                className="gk-focus cursor-pointer rounded-[4px] border border-[var(--border)] bg-[var(--card)] px-1.5 py-0.5 text-[10.5px] font-semibold text-[var(--ink-muted)] disabled:cursor-not-allowed disabled:opacity-40"
              >
                quitar
              </button>
            </span>
          </li>
        );
      })}

      <li
        data-testid="plan-return"
        className="grid grid-cols-[20px_18px_1fr_auto] items-center gap-2 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2 py-1.5"
      >
        <span aria-hidden="true" className="text-[11px] text-[var(--ink-muted)]">
          ▣
        </span>
        <span aria-hidden="true" className="text-[11px] text-[var(--ink-muted)]">
          ·
        </span>
        <span className="min-w-0">
          <span className="block text-[12.5px] font-semibold">
            Regreso · Centro de distribución
          </span>
          <span className="block text-[11px] text-[var(--ink-muted)]">
            Cierre de la secuencia
          </span>
        </span>
        <span className="tnum font-mono text-[12px] font-semibold">
          {props.returnLabel ?? '—'}
        </span>
      </li>
    </ol>
  );
}
