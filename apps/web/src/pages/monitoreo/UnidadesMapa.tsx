import React, { useEffect, useMemo, useState } from 'react';
import {
  DEVICE_REPORTING_WINDOW_MINUTES,
  type DistributionCenter,
  type UnitJourney,
  type UnitLive,
} from '@geokontrol/core';
import { resolveCssColor } from '../../lib/colors.js';
import { getDefaultMapCenter } from '../../lib/map.js';
import { PlanMap } from '../dispatch/PlanMap.js';

export function UnidadesMapa({
  distributionCenter,
  units,
  journey,
  fitToken,
}: {
  distributionCenter: DistributionCenter | null;
  units: UnitLive[];
  journey: UnitJourney | null;
  fitToken: number;
}) {
  const googleMapsApiKey =
    (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) || '';
  const [mapsFailed, setMapsFailed] = useState(false);
  const [themeVersion, setThemeVersion] = useState(0);

  useEffect(() => {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') {
      return undefined;
    }
    const observer = new MutationObserver(() => setThemeVersion((value) => value + 1));
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class'],
    });
    return () => observer.disconnect();
  }, []);

  const useGoogleMaps = Boolean(googleMapsApiKey && !mapsFailed);
  const mapCenter = distributionCenter ?? getDefaultMapCenter();

  const liveUnitColor = useMemo(
    () => resolveCssColor('--accent', '#0B6E6D'),
    // El color se re-resuelve al cambiar de tema: Google Maps no acepta `var()`.
    [themeVersion],
  );

  const plannedColor = useMemo(
    () => resolveCssColor('--primary', '#0B4F8A'),
    [themeVersion],
  );

  /** Ruta planeada del día: una pierna por viaje con plan vigente. */
  const journeyLegs = useMemo(
    () =>
      (journey?.trips ?? []).flatMap((trip) =>
        trip.plannedRoute && trip.plannedRoute.geometry.length > 1
          ? [{ color: plannedColor, path: trip.plannedRoute.geometry }]
          : [],
      ),
    [journey, plannedColor],
  );

  /**
   * Trayectoria preferida: los puntos efectivos que compuso el backend, cortada
   * donde la distancia de la jornada también corta —un salto de más de quince
   * minutos no es recorrido—. Unir esos puntos dibujaría una línea recta que la
   * unidad no hizo (`INV-9`).
   */
  const journeyTracks = useMemo(() => {
    const points = journey?.points ?? [];
    const gapLimitMs = DEVICE_REPORTING_WINDOW_MINUTES * 60_000;
    const segments: Array<{ color: string; path: Array<{ lat: number; lng: number }> }> = [];
    let current: Array<{ lat: number; lng: number }> = [];
    for (let index = 0; index < points.length; index += 1) {
      const point = points[index]!;
      const previous = index > 0 ? points[index - 1]! : null;
      if (previous !== null && Date.parse(point.at) - Date.parse(previous.at) > gapLimitMs) {
        if (current.length > 1) segments.push({ color: liveUnitColor, path: current });
        current = [];
      }
      current.push({ lat: point.lat, lng: point.lng });
    }
    if (current.length > 1) segments.push({ color: liveUnitColor, path: current });
    return segments;
  }, [journey, liveUnitColor]);

  const liveUnits = useMemo(
    () =>
      units.flatMap((unit) =>
        unit.position
          ? [
              {
                unitId: unit.unitId,
                code: unit.code,
                lat: unit.position.lat,
                lng: unit.position.lng,
                color: liveUnitColor,
                label: `Unidad ${unit.code} · ${unit.position.source}`,
              },
            ]
          : [],
      ),
    [units, liveUnitColor],
  );

  return (
    <section className="min-w-0 bg-[var(--card)] lg:min-h-0">
      <PlanMap
        center={mapCenter}
        stops={[]}
        legs={journeyLegs}
        tracks={journeyTracks}
        candidates={[]}
        selectedClientId={null}
        onSelectStop={() => undefined}
        useGoogleMaps={useGoogleMaps}
        googleMapsApiKey={googleMapsApiKey}
        onMapsError={() => setMapsFailed(true)}
        liveUnits={liveUnits}
        zoom={11}
        fitToken={fitToken}
        fitMode="intent"
      />
    </section>
  );
}
