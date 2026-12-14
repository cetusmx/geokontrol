import React from 'react';
import type { DeviceStatus, UnitLive } from '@geokontrol/core';
import { formatClock, APP_TIMEZONE } from '../../lib/datetime.js';

/** Etiqueta operativa del estado de reporte (`E05-REQ-19`). */
const REPORTING_LABELS: Record<DeviceStatus, string> = {
  reportando: 'reportando',
  mudo: 'mudo',
  sin_telemetria: 'sin telemetría',
};

/**
 * Píldora de estado (`status-pill` de `DESIGN.md`): el tono no es la única
 * señal, la etiqueta en texto viaja siempre.
 */
function reportingClass(status: DeviceStatus): string {
  if (status === 'reportando') {
    return 'bg-[var(--ok-bg)] text-[var(--ok-fg)]';
  }
  if (status === 'mudo') {
    return 'bg-[var(--warn-bg)] text-[var(--warn-fg)]';
  }
  return 'bg-[var(--muted)] text-[var(--ink)]';
}

function ageLabel(ageSeconds: number): string {
  if (ageSeconds < 60) return `hace ${ageSeconds} s`;
  const minutes = Math.floor(ageSeconds / 60);
  if (minutes < 60) return `hace ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  return `hace ${hours} h`;
}

function UnitRow({
  unit,
  selected,
  onSelect,
}: {
  unit: UnitLive;
  selected: boolean;
  onSelect: () => void;
}) {
  const position = unit.position;
  return (
    <tr
      data-testid={`unit-row-${unit.code}`}
      aria-selected={selected}
      tabIndex={0}
      onClick={onSelect}
      onKeyDown={(event) => {
        // La fila se abre con clic o con Enter/Espacio (`EXPERIENCE.md`).
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onSelect();
        }
      }}
      className={`gk-focus cursor-pointer border-b border-[var(--border)] last:border-b-0 ${
        selected ? 'bg-[var(--muted)] outline outline-1 outline-[var(--primary)]' : ''
      }`}
    >
      <td className="px-3 py-2 font-mono text-[13px] font-semibold text-[var(--ink)]">
        {unit.code}
      </td>
      <td className="px-3 py-2 text-[12.5px] text-[var(--ink-muted)]">{unit.plate ?? '—'}</td>
      <td className="px-3 py-2 font-mono text-[12px] text-[var(--ink)]">
        {position?.source ?? '—'}
      </td>
      <td className="px-3 py-2 tabular-nums text-[12.5px] text-[var(--ink)]">
        {position ? (
          <span>
            {position.lat.toFixed(5)}, {position.lng.toFixed(5)}
            <span className="ml-2 text-[var(--ink-muted)]">
              {formatClock(position.originTime, APP_TIMEZONE)} · {ageLabel(position.ageSeconds)}
            </span>
          </span>
        ) : (
          <span className="text-[var(--ink-muted)]">Sin posición</span>
        )}
      </td>
      <td className="px-3 py-2">
        <span
          className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold ${reportingClass(
            unit.reporting.status,
          )}`}
        >
          {REPORTING_LABELS[unit.reporting.status]}
        </span>
      </td>
    </tr>
  );
}

export function UnidadesTabla({
  units,
  selectedUnit,
  onSelect,
  activeAlerts,
  onFitFleet,
}: {
  units: UnitLive[];
  selectedUnit: { unitId: string; code: string } | null;
  onSelect: (unit: { unitId: string; code: string }) => void;
  activeAlerts: number;
  onFitFleet: () => void;
}) {
  const reportingCount = units.filter((unit) => unit.reporting.status === 'reportando').length;

  return (
    <>
      <div className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h1 className="m-0 text-[16px] font-bold tracking-[-0.01em]">Flota en vivo</h1>
            <p className="mt-1 text-[12.5px] text-[var(--ink-muted)]">
              <span data-testid="monitoreo-unit-count">{units.length}</span> unidades
              activas · <span data-testid="monitoreo-reporting-count">{reportingCount}</span>{' '}
              reportando · <span data-testid="monitoreo-alert-count">{activeAlerts}</span>{' '}
              alertas activas
            </p>
          </div>
          <button
            type="button"
            data-testid="monitoreo-fit-fleet"
            onClick={onFitFleet}
            className="gk-focus shrink-0 cursor-pointer rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[12px] font-semibold text-[var(--ink)]"
          >
            Centrar flota
          </button>
        </div>
      </div>

      <div className="overflow-x-auto rounded-[12px] border border-[var(--border)] bg-[var(--card)]">
        <table
          data-testid="monitoreo-units-table"
          className="w-full border-collapse text-left"
        >
          <thead>
            <tr className="border-b border-[var(--border)] text-[11px] font-bold uppercase tracking-[0.04em] text-[var(--ink-muted)]">
              <th className="px-3 py-2">Unidad</th>
              <th className="px-3 py-2">Placa</th>
              <th className="px-3 py-2">Fuente</th>
              <th className="px-3 py-2">Posición</th>
              <th className="px-3 py-2">Estado</th>
            </tr>
          </thead>
          <tbody>
            {units.length === 0 ? (
              <tr>
                <td
                  colSpan={5}
                  className="px-3 py-6 text-center text-[12.5px] text-[var(--ink-muted)]"
                >
                  Sin unidades activas todavía.
                </td>
              </tr>
            ) : (
              units.map((unit) => (
                <UnitRow
                  key={unit.unitId}
                  unit={unit}
                  selected={selectedUnit?.unitId === unit.unitId}
                  onSelect={() => onSelect(unit)}
                />
              ))
            )}
          </tbody>
        </table>
      </div>

      <p className="m-0 text-[12px] text-[var(--ink-muted)]">
        Selecciona una unidad para abrir su jornada.
      </p>
    </>
  );
}
