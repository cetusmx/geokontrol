import { Link } from 'react-router-dom';
import type { MonthlyTripRow } from '@geokontrol/core';
import { formatDateOnly, tripFolio } from '../format.js';
import { formatSignedMinutes, tripDeepLink, TRIP_LABEL_DISPLAY } from './helpers.js';
import { Pill } from './ui-primitives.js';

function FuelReparto({ fuel }: { fuel: MonthlyTripRow['fuel'] }) {
  if (fuel.status === 'atribucion_en_calculo') {
    return <span>Atribución en cálculo</span>;
  }
  if (fuel.status === 'tramo_abierto') {
    return <span>Tramo abierto · no comparable</span>;
  }
  if (
    fuel.status !== 'con_atribucion' ||
    fuel.totals === null ||
    fuel.reasons.some((r) => r.code === 'sin_atribucion')
  ) {
    return <span>Sin atribución</span>;
  }
  return (
    <>
      <span className="tnum font-semibold">
        {fuel.totals.liters} L (reparto del tramo)
      </span>
      <span className="block text-[11px] text-[var(--ink-muted)]">
        ${fuel.totals.costMxn} (reparto del tramo)
      </span>
      {!fuel.complete ? (
        <span className="block text-[11px] text-[var(--warn-fg)]">
          Incompleto · no comparable
        </span>
      ) : null}
    </>
  );
}
export function TripsAttributionTable({
  trips,
  unitId,
  comparableCount,
  nonComparableCount,
}: {
  trips: MonthlyTripRow[];
  unitId: string;
  comparableCount: number;
  nonComparableCount: number;
}) {
  return (
    <section className="rounded-[12px] border border-[var(--border)] bg-[var(--card)]">
      <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] px-3 py-2.5">
        <h3 className="m-0 text-[14px] font-bold">Viajes del periodo y reparto del tramo</h3>
        <span className="text-[12px] text-[var(--ink-muted)]">
          {comparableCount} comparables · {nonComparableCount} no comparables
        </span>
      </div>
      <p className="border-b border-[var(--border)] px-3 py-2 text-[12px] text-[var(--ink-muted)]">
        El combustible se muestra como reparto del tramo por viaje (INV-7); el consumo mensual
        es la cifra comparable. Ningún viaje no comparable suma en totales ni promedios.
      </p>
      {trips.length === 0 ? (
        <p className="px-3 py-4 text-[12.5px] text-[var(--ink-muted)]">
          Sin viajes comparables en el periodo.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-[12px]">
            <thead>
              <tr className="bg-[var(--surface)] text-left text-[11px] uppercase text-[var(--ink-muted)]">
                <th scope="col" className="px-2 py-2">Viaje</th>
                <th scope="col" className="px-2 py-2">Estado</th>
                <th scope="col" className="px-2 py-2">Reparto del tramo</th>
                <th scope="col" className="px-2 py-2">Desvío sostenido</th>
                <th scope="col" className="px-2 py-2">Diferencia esperada</th>
                <th scope="col" className="px-2 py-2">Arribo por parada o pedido</th>
                <th scope="col" className="px-2 py-2">Acción</th>
              </tr>
            </thead>
            <tbody>
              {trips.map((trip) => (
                <tr key={trip.tripId} className="border-t border-[var(--border)] align-top">
                  <td className="px-2 py-2">
                    <span className="font-mono font-semibold">{tripFolio(trip.tripNumber)}</span>
                    <span className="block text-[11px] text-[var(--ink-muted)]">
                      {formatDateOnly(trip.operationalDate)}
                    </span>
                    {trip.isLoadOnly ? <Pill variant="neutral">solo carga</Pill> : null}
                  </td>
                  <td className="px-2 py-2">
                    <Pill variant={trip.comparable ? 'ok' : 'warn'}>
                      {TRIP_LABEL_DISPLAY[trip.label] ?? trip.label}
                    </Pill>
                  </td>
                  <td className="px-2 py-2">
                    <FuelReparto fuel={trip.fuel} />
                  </td>
                  <td className="px-2 py-2 tnum">
                    {trip.metrics.corridor.complete !== true ? (
                      <>
                        <Pill variant="warn">incompleto</Pill>
                        <span className="block text-[11px] text-[var(--warn-fg)]">
                          no comparable
                        </span>
                      </>
                    ) : (trip.metrics.corridor.sustainedExits ?? 0) > 0 ? (
                      <>
                        {trip.metrics.corridor.sustainedExits} salida ·{' '}
                        {((trip.metrics.corridor.distanceOutsideM ?? 0) / 1000).toFixed(1)} km ·{' '}
                        {trip.metrics.corridor.timeOutsideMinutes ?? 0} min
                      </>
                    ) : (
                      'Sin desvío sostenido'
                    )}
                  </td>
                  <td className="px-2 py-2 tnum">
                    {trip.metrics.expectedTime.complete !== true ? (
                      <>
                        <Pill variant="warn">incompleto</Pill>
                        <span className="block text-[11px] text-[var(--warn-fg)]">
                          no comparable
                        </span>
                      </>
                    ) : (
                      formatSignedMinutes(trip.metrics.expectedTime.totalDiffMinutes)
                    )}
                  </td>
                  <td className="px-2 py-2 tnum">
                    {trip.isLoadOnly ? (
                      'Sin paradas de entrega'
                    ) : trip.metrics.arrival.complete !== true ? (
                      <>
                        <Pill variant="warn">incompleto</Pill>
                        <span className="block text-[11px] text-[var(--warn-fg)]">
                          {trip.metrics.arrival.measuredStops > 0
                            ? `${formatSignedMinutes(
                                trip.metrics.arrival.arrivalDiffMinutesTotal,
                              )} · ${trip.metrics.arrival.measuredStops} paradas · no comparable`
                            : 'no comparable'}
                        </span>
                      </>
                    ) : trip.metrics.arrival.measuredStops > 0 ? (
                      <>
                        {formatSignedMinutes(trip.metrics.arrival.arrivalDiffMinutesTotal)} ·{' '}
                        {trip.metrics.arrival.measuredStops} paradas
                        {trip.metrics.arrival.measuredOrders > 0
                          ? ` · ${trip.metrics.arrival.measuredOrders} pedidos`
                          : ''}
                      </>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="px-2 py-2">
                    <Link
                      to={tripDeepLink(trip, unitId)}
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
      )}
    </section>
  );
}
