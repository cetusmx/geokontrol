import React from 'react';
import type { DispatchCatalogs } from '@geokontrol/core';

export interface CrewBlockProps {
  catalogs: DispatchCatalogs | null;
  unitId: string;
  operatorId: string;
  disabled?: boolean;
  onUnitChange: (unitId: string) => void;
  onOperatorChange: (operatorId: string) => void;
}

/**
 * Bloque de tripulación compacto: una línea con el operador y la unidad,
 * expandible para elegir del catálogo (E02-REQ-36). Los ayudantes llegan con
 * una historia posterior.
 */
export function CrewBlock(props: CrewBlockProps) {
  const unit = props.catalogs?.units.find((candidate) => candidate.id === props.unitId) ?? null;
  const operator =
    props.catalogs?.operators.find((candidate) => candidate.id === props.operatorId) ?? null;

  return (
    <section
      data-testid="crew-block"
      aria-label="Tripulación del viaje"
      className="rounded-[8px] border border-[var(--border)] bg-[var(--card)] p-2"
    >
      <p className="m-0 text-[10.5px] font-bold uppercase tracking-[0.04em] text-[var(--ink-muted)]">
        Tripulación
      </p>

      <p data-testid="crew-summary" className="m-0 mt-1 text-[12.5px]">
        <strong>{operator?.fullName ?? 'Sin operador'}</strong>
        {' · '}
        <span>{unit ? `Unidad ${unit.code}` : 'Sin unidad'}</span>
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
    </section>
  );
}
