import { useEffect, useRef, useState } from 'react';
import type { TripDetail, TripLiveStatus, UnitJourney } from '@geokontrol/core';
import { api, formatApiError } from '../../lib/api.js';
import { LIVE_MAX_REFRESH_MS, LIVE_REFRESH_MS } from './constantes.js';

export function useViajeVivo({
  journey,
  streamTrips,
  onJourneyChanged,
}: {
  journey: UnitJourney | null;
  streamTrips: TripLiveStatus[];
  onJourneyChanged: () => void;
}) {
  /** Último estado que el flujo publicó para cada viaje ya visto. */
  const observedTripStatus = useRef(new Map<string, string>());

  // El flujo trae el estado de los viajes: cuando cambia el de un viaje de la
  // jornada (arranque, anulación) se relee, una sola vez por cambio. El cierre
  // no viaja por aquí —el flujo solo publica viajes activos—, así que la
  // transición real la da `/live` y se atiende en su efecto.
  useEffect(() => {
    if (!journey) return;
    let changed = false;
    for (const trip of journey.trips) {
      const live = streamTrips.find((candidate) => candidate.tripId === trip.tripId);
      if (!live) continue;
      const previous = observedTripStatus.current.get(trip.tripId);
      if (previous !== undefined && previous !== live.status) changed = true;
      observedTripStatus.current.set(trip.tripId, live.status);
    }
    if (changed) onJourneyChanged();
  }, [journey, streamTrips, onJourneyChanged]);

  const liveTrip = journey?.trips.find((trip) => trip.status === 'en_curso') ?? null;

  /**
   * La parada viva la mueve el ingestor. La tarjeta se relee cuando esa parada
   * cambia o cada minuto; el `seq` de su propia respuesta no la dispara, porque
   * lo mueve cada cálculo y la relectura entraría en bucle.
   */
  const liveStopKey =
    liveTrip === null
      ? null
      : (streamTrips.find((candidate) => candidate.tripId === liveTrip.tripId)?.nextStopId ??
        null);

  /**
   * Relectura del viaje vivo (`E05-REQ-45`).
   *
   * Arranca al abrir la tarjeta y cuando cambia la parada viva; el `seq` de su
   * propia respuesta no la dispara, porque lo mueve cada cálculo y la relectura
   * entraría en bucle. El sondeo se detiene cuando `/live` deja de decir
   * `en_curso` —el backend ya lo cerró o lo canceló y su ETA no es una
   * proyección vigente—, se pausa con la pestaña oculta y duplica el retardo tras
   * un fallo, con tope. El error se limpia en cuanto una lectura buena vuelve: el
   * panel no sigue diciendo que falla cuando ya leyó.
   */
  const [liveStatus, setLiveStatus] = useState<TripLiveStatus | null>(null);
  const [liveError, setLiveError] = useState<string | null>(null);
  const [liveDetail, setLiveDetail] = useState<TripDetail | null>(null);
  /** Viajes cuyo fin ya obligó a releer la jornada: una relectura por viaje. */
  const endedTrips = useRef(new Set<string>());

  useEffect(() => {
    setLiveStatus(null);
    setLiveError(null);
    if (!liveTrip) return undefined;
    const tripId = liveTrip.tripId;
    const controller = new AbortController();
    let disposed = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    // El estado de `/live` manda: un viaje fuera de curso no se sigue sondeando.
    let polling = true;
    // Una sola cadena de sondeo: la vuelta a la vista no puede abrir otra.
    let inFlight = false;
    let delay = LIVE_REFRESH_MS;

    function schedule(): void {
      if (disposed || !polling) return;
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        void load();
      }, delay);
    }

    async function load(): Promise<void> {
      if (disposed || !polling || inFlight) return;
      // Con la pestaña oculta no se sondea; la vuelta a la vista lee en el acto.
      if (typeof document !== 'undefined' && document.hidden) return;
      inFlight = true;
      try {
        const result = await api.getTripLive(tripId, { signal: controller.signal });
        if (disposed) return;
        setLiveStatus(result);
        setLiveError(null);
        delay = LIVE_REFRESH_MS;
        if (result.status !== 'en_curso') {
          polling = false;
          // El flujo solo publica viajes activos, así que el cierre no llega por
          // ahí: la foto viva es la que avisa y la jornada se relee una vez para
          // dejar de mostrar «en curso».
          if (!endedTrips.current.has(tripId)) {
            endedTrips.current.add(tripId);
            onJourneyChanged();
          }
        }
      } catch (error) {
        if (disposed) return;
        setLiveError(formatApiError(error, 'No se pudo leer el viaje en vivo.'));
        delay = Math.min(delay * 2, LIVE_MAX_REFRESH_MS);
      } finally {
        inFlight = false;
      }
      schedule();
    }

    function onVisibilityChange(): void {
      if (typeof document === 'undefined' || document.hidden || disposed) return;
      if (!polling) return;
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      void load();
    }

    void load();
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibilityChange);
    }
    return () => {
      disposed = true;
      controller.abort();
      if (timer !== null) clearTimeout(timer);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibilityChange);
      }
    };
    // `liveTrip?.tripId` y la parada viva bastan: el resto de la foto no mueve
    // la relectura.
  }, [liveTrip?.tripId, liveStopKey, onJourneyChanged]);

  // La parada viva es un uuid: su nombre y su ETA planeado salen del detalle de
  // E02, que se lee una vez por viaje y no en cada recálculo.
  useEffect(() => {
    setLiveDetail(null);
    if (!liveTrip) return undefined;
    const tripId = liveTrip.tripId;
    const controller = new AbortController();
    api
      .getTrip(tripId, { signal: controller.signal })
      .then((detail) => {
        if (!controller.signal.aborted) setLiveDetail(detail);
      })
      .catch(() => {
        // Sin detalle la tarjeta sigue mostrando ETA y demora.
      });
    return () => controller.abort();
  }, [liveTrip?.tripId]);

  return { liveTrip, liveStatus, liveDetail, liveError };
}
