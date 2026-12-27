import type { FormEvent } from 'react';
import type {
  DeliveryChannel,
  FuelUnitOption,
  TripStatus,
} from '@geokontrol/core';
import { CHANNELS, STATUSES } from './shared.js';

export interface EvidenceFiltersProps {
  search: string;
  date: string;
  dateError: string | null;
  unitId: string;
  units: FuelUnitOption[];
  channel: DeliveryChannel | '';
  status: TripStatus | '';
  hasActiveFilters: boolean;
  onSearchChange: (value: string) => void;
  onDateChange: (value: string) => void;
  onDateErrorClear: () => void;
  onUnitIdChange: (value: string) => void;
  onChannelChange: (value: DeliveryChannel | '') => void;
  onStatusChange: (value: TripStatus | '') => void;
  onApply: (event: FormEvent) => void;
  onClear: () => void;
}

export function EvidenceFilters({
  search,
  date,
  dateError,
  unitId,
  units,
  channel,
  status,
  hasActiveFilters,
  onSearchChange,
  onDateChange,
  onDateErrorClear,
  onUnitIdChange,
  onChannelChange,
  onStatusChange,
  onApply,
  onClear,
}: EvidenceFiltersProps) {
  return (
    <form
      onSubmit={onApply}
      aria-label="Filtros de evidencia"
      className="flex flex-wrap items-end gap-2 rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-3"
    >
      <label className="flex flex-col gap-1 text-[12px] font-semibold text-[var(--ink)]">
        Buscar
        <input
          type="search"
          value={search}
          onChange={(event) => onSearchChange(event.target.value)}
          placeholder="Folio ERP, viaje o unidad"
          className="gk-focus h-9 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2 text-[13px] font-normal"
        />
      </label>
      <label className="flex flex-col gap-1 text-[12px] font-semibold text-[var(--ink)]">
        Fecha
        <input
          type="date"
          value={date}
          aria-invalid={dateError ? 'true' : undefined}
          aria-describedby={dateError ? 'evidence-date-error' : undefined}
          onChange={(event) => {
            onDateChange(event.target.value);
            if (dateError) onDateErrorClear();
          }}
          className={`gk-focus h-9 rounded-[8px] border bg-[var(--surface)] px-2 text-[13px] font-normal tabular-nums ${
            dateError ? 'border-[var(--danger-fg)]' : 'border-[var(--border)]'
          }`}
        />
      </label>
      <label className="flex flex-col gap-1 text-[12px] font-semibold text-[var(--ink)]">
        Unidad
        <select
          value={unitId}
          onChange={(event) => onUnitIdChange(event.target.value)}
          className="gk-focus h-9 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2 text-[13px] font-normal"
        >
          <option value="">Todas</option>
          {units.map((unit) => (
            <option key={unit.id} value={unit.id}>
              {`${unit.code}${unit.plate ? ` · ${unit.plate}` : ''}${unit.isActive ? '' : ' · inactiva'}`}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-[12px] font-semibold text-[var(--ink)]">
        Canal
        <select
          value={channel}
          onChange={(event) => onChannelChange(event.target.value as DeliveryChannel | '')}
          className="gk-focus h-9 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2 text-[13px] font-normal"
        >
          <option value="">Todos</option>
          {CHANNELS.map((value) => (
            <option key={value} value={value}>
              {value}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-[12px] font-semibold text-[var(--ink)]">
        Estado
        <select
          value={status}
          onChange={(event) => onStatusChange(event.target.value as TripStatus | '')}
          className="gk-focus h-9 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2 text-[13px] font-normal"
        >
          <option value="">Todos</option>
          {STATUSES.map((value) => (
            <option key={value} value={value}>
              {value}
            </option>
          ))}
        </select>
      </label>
      <button
        type="submit"
        className="gk-focus h-9 rounded-[8px] bg-[var(--primary)] px-3 text-[12.5px] font-bold text-[var(--primary-fg)]"
      >
        Aplicar filtros
      </button>
      <button
        type="button"
        onClick={onClear}
        disabled={!hasActiveFilters}
        className="gk-focus h-9 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3 text-[12.5px] font-semibold text-[var(--ink)] disabled:opacity-50"
      >
        Limpiar filtros
      </button>
      {dateError && (
        <div id="evidence-date-error" className="w-full text-[12px] font-semibold text-[var(--danger-fg)]">
          {dateError}
        </div>
      )}
    </form>
  );
}
