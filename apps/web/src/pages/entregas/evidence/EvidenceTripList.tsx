import { formatTripFolio, type EvidenceTripListResponse } from '@geokontrol/core';
import { statusPillClass, verdictLabel } from './shared.js';

export interface EvidenceTripListProps {
  loading: boolean;
  error: string | null;
  list: EvidenceTripListResponse | null;
  hasActiveAppliedFilters: boolean;
  appliedDate: string | undefined;
  selectedTripId: string | null;
  loadingMore: boolean;
  onClear: () => void;
  onOpenTrip: (tripId: string) => void;
  onLoadMore: () => void | Promise<void>;
  onRetry: () => void | Promise<void>;
}

export function EvidenceTripList({
  loading,
  error,
  list,
  hasActiveAppliedFilters,
  appliedDate,
  selectedTripId,
  loadingMore,
  onClear,
  onOpenTrip,
  onLoadMore,
  onRetry,
}: EvidenceTripListProps) {
  return (
    <>
      {loading && (
        <div role="status" className="rounded-[10px] border border-[var(--border)] bg-[var(--card)] p-4 text-[13px] text-[var(--ink-muted)]">
          Cargando evidencia…
        </div>
      )}
      {error && (
        <div role="alert" className="rounded-[10px] border border-[var(--danger-fg)] bg-[var(--danger-bg)] p-4 text-[13px] text-[var(--ink)]">
          {error}{' '}
          <button
            type="button"
            className="gk-focus font-semibold underline"
            onClick={() => void onRetry()}
          >
            Reintentar
          </button>
        </div>
      )}

      {!loading && !error && list && (
        <section className="overflow-hidden rounded-[12px] border border-[var(--border)] bg-[var(--card)]">
          {list.items.length === 0 ? (
            <div className="p-4 text-[13px] text-[var(--ink-muted)]">
              {hasActiveAppliedFilters ? (
                <>
                  <div className="font-semibold text-[var(--ink)]">Sin resultados con estos filtros.</div>
                  <div>Limpia los filtros o amplía la búsqueda.</div>
                  <button
                    type="button"
                    onClick={onClear}
                    className="gk-focus mt-2 h-8 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 text-[12px] font-semibold text-[var(--ink)]"
                  >
                    Limpiar filtros
                  </button>
                </>
              ) : (
                `Sin viajes con paradas de entrega para ${appliedDate ?? 'la fecha'}.`
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-[12.5px]">
                <caption className="sr-only">Viajes con paradas de entrega</caption>
                <thead>
                  <tr className="border-b border-[var(--border)] bg-[var(--surface)]">
                    <th scope="col" className="px-3 py-2 font-semibold">Viaje</th>
                    <th scope="col" className="px-3 py-2 font-semibold">Unidad</th>
                    <th scope="col" className="px-3 py-2 font-semibold">Estado</th>
                    <th scope="col" className="px-3 py-2 font-semibold">Veredicto</th>
                    <th scope="col" className="px-3 py-2 font-semibold">Pedidos con evidencia</th>
                    <th scope="col" className="px-3 py-2 font-semibold">Canales</th>
                  </tr>
                </thead>
                <tbody>
                  {list.items.map((trip) => {
                    const selected = trip.tripId === selectedTripId;
                    return (
                      <tr
                        key={trip.tripId}
                        data-testid={`evidence-trip-row-${trip.tripId}`}
                        data-selected={selected ? 'true' : undefined}
                        tabIndex={0}
                        onClick={() => onOpenTrip(trip.tripId)}
                        onKeyDown={(event) => {
                          if (event.target !== event.currentTarget) return;
                          if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault();
                            onOpenTrip(trip.tripId);
                          }
                        }}
                        className={`cursor-pointer border-b border-[var(--border)] ${
                          selected ? 'bg-[var(--muted)]' : ''
                        }`}
                      >
                        <td className="px-3 py-2 font-mono font-semibold">
                          <button
                            type="button"
                            aria-expanded={selected}
                            className="gk-focus cursor-pointer text-left font-mono font-semibold text-[var(--ink)] underline-offset-2 hover:underline"
                            onClick={(event) => {
                              event.stopPropagation();
                              onOpenTrip(trip.tripId);
                            }}
                          >
                            {formatTripFolio(trip.tripNumber)}
                          </button>
                          <div className="text-[11px] font-normal text-[var(--ink-muted)]">
                            {trip.operationalDate}
                          </div>
                        </td>
                        <td className="px-3 py-2">
                          {trip.unit.code}
                          {trip.unit.plate ? ` · ${trip.unit.plate}` : ''}
                        </td>
                        <td className="px-3 py-2">
                          <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${statusPillClass(trip.status)}`}>
                            {trip.status}
                          </span>
                        </td>
                        <td className="px-3 py-2">
                          <div>{verdictLabel(trip)}</div>
                          {trip.verdict && (
                            <div className="text-[11px] text-[var(--ink-muted)]">
                              {trip.verdict.frozen ? 'congelado' : 'en conciliación'}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2 tabular-nums">
                          {trip.ordersWithEvidenceCount > 0 ? (
                            `${trip.ordersWithEvidenceCount} de ${trip.deliveryOrderCount}`
                          ) : (
                            <>
                              <div>{`0 de ${trip.deliveryOrderCount}`}</div>
                              <div className="text-[11px] text-[var(--ink-muted)]">
                                Sin eventos sincronizados
                              </div>
                            </>
                          )}
                        </td>
                        <td className="px-3 py-2">
                          {trip.channels.length > 0 ? (
                            <span className="flex flex-wrap gap-1">
                              {trip.channels.map((value) => (
                                <span
                                  key={value}
                                  className="rounded-full bg-[var(--muted)] px-2 py-0.5 text-[11px] font-bold text-[var(--ink)]"
                                >
                                  {value}
                                </span>
                              ))}
                            </span>
                          ) : (
                            <span aria-label="Sin canales">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {list.nextCursor && (
            <div className="flex justify-center border-t border-[var(--border)] p-2.5">
              <button
                type="button"
                disabled={loadingMore}
                onClick={() => void onLoadMore()}
                className="gk-focus h-9 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3 text-[12.5px] font-semibold text-[var(--ink)] disabled:opacity-50"
              >
                {loadingMore ? 'Cargando más…' : 'Cargar más viajes'}
              </button>
            </div>
          )}
        </section>
      )}
    </>
  );
}
