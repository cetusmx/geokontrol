import { Link } from 'react-router-dom';
import type { NonComparableTripRow } from '@geokontrol/core';
import { formatDateOnly, tripFolio } from '../format.js';
import {
  nonComparableDetail,
  nonComparableMetricsText,
  tripDeepLink,
  TRIP_LABEL_DISPLAY,
} from './helpers.js';
import { Pill } from './ui-primitives.js';

export function NonComparablesTable({
  items,
  month,
}: {
  items: NonComparableTripRow[];
  month: string;
}) {
  if (items.length === 0) {
    return (
      <p className="px-3 py-5 text-center text-[12.5px] text-[var(--ink-muted)]">
        Sin viajes no comparables con estos filtros.
      </p>
    );
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-[12px]" data-testid="non-comparables-table">
        <thead>
          <tr className="bg-[var(--surface)] text-left text-[11px] uppercase text-[var(--ink-muted)]">
            <th scope="col" className="px-2 py-2">Viaje</th>
            <th scope="col" className="px-2 py-2">Unidad</th>
            <th scope="col" className="px-2 py-2">Etiqueta</th>
            <th scope="col" className="px-2 py-2">Motivo y detalle</th>
            <th scope="col" className="px-2 py-2">Métricas</th>
            <th scope="col" className="px-2 py-2">Acción</th>
          </tr>
        </thead>
        <tbody>
          {items.map((trip) => (
            <tr key={trip.tripId} className="border-t border-[var(--border)] align-top">
              <td className="px-2 py-2">
                <span className="font-mono font-semibold">{tripFolio(trip.tripNumber)}</span>
                <span className="block text-[11px] text-[var(--ink-muted)]">
                  {formatDateOnly(trip.operationalDateOriginal)}
                </span>
              </td>
              <td className="px-2 py-2">
                <span className="font-mono font-semibold">{trip.unitCode}</span>
                {trip.unitPlate ? (
                  <span className="block text-[11px] text-[var(--ink-muted)]">
                    {trip.unitPlate}
                  </span>
                ) : null}
              </td>
              <td className="px-2 py-2">
                <span className="flex flex-wrap gap-1">
                  <Pill variant={trip.reasonCode === 'cancelado' ? 'neutral' : 'warn'}>
                    {TRIP_LABEL_DISPLAY[trip.label] ?? trip.label}
                  </Pill>
                  <Pill variant="warn">no comparable</Pill>
                </span>
              </td>
              <td className="px-2 py-2">{nonComparableDetail(trip, month)}</td>
              <td className="px-2 py-2 text-[11.5px] text-[var(--ink-muted)]">
                {nonComparableMetricsText(trip.reasonCode)}
              </td>
              <td className="px-2 py-2">
                <Link
                  to={tripDeepLink(trip, trip.unitId)}
                  className="gk-focus font-semibold text-[var(--primary)]"
                >
                  Abrir viaje
                </Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
