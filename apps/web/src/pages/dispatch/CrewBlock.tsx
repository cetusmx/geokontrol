import React from 'react';
import type { DispatchCatalogs } from '@geokontrol/core';

/** Tope de ayudantes por viaje: el backend lo decide y responde su código. */
export const MAX_TRIP_ASSISTANTS = 5;

export interface CrewBlockProps {
  catalogs: DispatchCatalogs | null;
  unitId: string;
  operatorId: string;
  assistantIds: string[];
  /** Aviso ya compuesto desde `fields` cuando la unidad tiene viaje abierto. */
  unitBusyNotice: string | null;
  /** Aviso ya compuesto desde `fields` cuando el operador ya va en otro viaje. */
  operatorBusyNotice: string | null;
  /** El supervisor debe confirmar antes de guardar con el operador ocupado. */
  confirmingOperatorBusy: boolean;
  disabled?: boolean;
  onUnitChange: (unitId: string) => void;
  onOperatorChange: (operatorId: string) => void;
  onAssistantToggle: (assistantId: string) => void;
  onConfirmOperatorBusy: () => void;
  onCancelOperatorBusy: () => void;
}

/**
 * Bloque de tripulación compacto: una línea con operador, unidad y número de
 * ayudantes, expandible para elegir del catálogo (E02-REQ-36, E02-REQ-37). Los
 * avisos de ocupación viven en una región viva del mismo bloque y la
 * confirmación del operador ocupado es una banda en línea, no un modal (D-8,
 * E02-REQ-38, E02-REQ-40).
 */
export function CrewBlock(props: CrewBlockProps) {
  const unit = props.catalogs?.units.find((candidate) => candidate.id === props.unitId) ?? null;
  const operator =
    props.catalogs?.operators.find((candidate) => candidate.id === props.operatorId) ?? null;
  const assistants = props.catalogs?.assistants ?? [];
  const atMax = props.assistantIds.length >= MAX_TRIP_ASSISTANTS;
  const assistantCount = props.assistantIds.length;
  const assistantLabel =
    assistantCount === 0
      ? 'sin ayudantes'
      : `${assistantCount} ${assistantCount === 1 ? 'ayudante' : 'ayudantes'}`;
  const hasNotice = Boolean(props.unitBusyNotice);

  return (
    <section
      data-testid="crew-block"
      aria-label="Tripulación del viaje"
      className="rounded-[8px] border border-[var(--border)] bg-[var(--card)] p-2"
    >
      <p className="m-0 text-[10.5px] font-bold uppercase tracking-[0.04em] text-[var(--ink-muted)]">
        Tripulación
      </p>

      <p
        data-testid="crew-summary"
        aria-live="polite"
        className="m-0 mt-1 text-[12.5px]"
      >
        <strong>{operator?.fullName ?? 'Sin operador'}</strong>
        {' · '}
        <span>{unit ? `Unidad ${unit.code}` : 'Sin unidad'}</span>
        {' · '}
        <span data-testid="crew-assistant-count">{assistantLabel}</span>
        {props.operatorBusyNotice && (
          <>
            {' · '}
            <span
              data-testid="crew-operator-busy"
              className="rounded-[8px] border border-[var(--warn-bg)] bg-[var(--warn-bg)] px-1.5 py-0.5 text-[11.5px] font-semibold text-[var(--warn-fg)]"
            >
              {props.operatorBusyNotice}
            </span>
          </>
        )}
      </p>

      <div className="mt-2 grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-0.5 text-[11px] text-[var(--ink-muted)]">
          <span>Unidad</span>
          <select
            aria-label="Unidad"
            value={props.unitId}
            disabled={props.disabled}
            onChange={(event) => props.onUnitChange(event.target.value)}
            className="gk-focus h-8 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-1.5 text-[12px] text-[var(--ink)]"
          >
            <option value="">
              {(props.catalogs?.units.length ?? 0) === 0
                ? 'Sin unidades configuradas'
                : 'Elige la unidad'}
            </option>
            {(props.catalogs?.units ?? []).map((candidate) => (
              <option key={candidate.id} value={candidate.id}>
                Unidad {candidate.code}
                {candidate.plate ? ` · ${candidate.plate}` : ''}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-0.5 text-[11px] text-[var(--ink-muted)]">
          <span>Operador</span>
          <select
            aria-label="Operador"
            value={props.operatorId}
            disabled={props.disabled}
            onChange={(event) => props.onOperatorChange(event.target.value)}
            className="gk-focus h-8 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-1.5 text-[12px] text-[var(--ink)]"
          >
            <option value="">
              {(props.catalogs?.operators.length ?? 0) === 0
                ? 'Sin operadores configurados'
                : 'Elige el operador'}
            </option>
            {(props.catalogs?.operators ?? []).map((candidate) => (
              <option key={candidate.id} value={candidate.id}>
                {candidate.fullName}
              </option>
            ))}
          </select>
        </label>
      </div>

      <fieldset className="mt-2 border-0 p-0">
        <legend className="p-0 text-[11px] text-[var(--ink-muted)]">
          Ayudantes · {assistantCount} de {MAX_TRIP_ASSISTANTS}
        </legend>
        {assistants.length === 0 ? (
          <p className="m-0 mt-0.5 text-[11.5px] text-[var(--ink-muted)]">
            Sin ayudantes configurados
          </p>
        ) : (
          <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
            {assistants.map((candidate) => {
              const checked = props.assistantIds.includes(candidate.id);
              return (
                <label
                  key={candidate.id}
                  className="flex items-center gap-1 text-[12px] text-[var(--ink)]"
                >
                  <input
                    type="checkbox"
                    aria-label={`Ayudante ${candidate.fullName}`}
                    checked={checked}
                    disabled={props.disabled || (!checked && atMax)}
                    onChange={() => props.onAssistantToggle(candidate.id)}
                    className="gk-focus h-3.5 w-3.5"
                  />
                  {candidate.fullName}
                </label>
              );
            })}
          </div>
        )}
      </fieldset>

      <div
        role="status"
        aria-live="polite"
        data-testid="crew-notices"
        className={hasNotice ? 'mt-2' : 'sr-only'}
      >
        {props.unitBusyNotice && (
          <p
            data-testid="crew-unit-busy"
            className="m-0 rounded-[8px] border border-[var(--warn-bg)] bg-[var(--warn-bg)] px-2 py-1.5 text-[12px] text-[var(--warn-fg)]"
          >
            {props.unitBusyNotice}
          </p>
        )}
      </div>

      {/* La confirmación vive fuera de la región viva: sus botones no son un
          anuncio de estado y el foco vuelve a `Guardar viaje` al cancelar. */}
      {props.confirmingOperatorBusy && props.operatorBusyNotice && (
        <div
          data-testid="crew-busy-confirm"
          className="mt-2 rounded-[8px] border border-[var(--warn-fg)] bg-[var(--card)] p-2 text-[12px] text-[var(--warn-fg)]"
        >
          <p className="m-0">¿Guardar el viaje con este operador de todos modos?</p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={props.onConfirmOperatorBusy}
              disabled={props.disabled}
              className="gk-focus cursor-pointer rounded-[8px] border border-[var(--warn-fg)] bg-[var(--warn-fg)] px-2.5 py-1 text-[12px] font-semibold text-[var(--card)] disabled:cursor-not-allowed disabled:opacity-60"
            >
              Guardar igual
            </button>
            <button
              type="button"
              onClick={props.onCancelOperatorBusy}
              disabled={props.disabled}
              className="gk-focus cursor-pointer rounded-[8px] border border-[var(--warn-fg)] bg-[var(--card)] px-2.5 py-1 text-[12px] font-semibold text-[var(--warn-fg)] disabled:cursor-not-allowed disabled:opacity-60"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
