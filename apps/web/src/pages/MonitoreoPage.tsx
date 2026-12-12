import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ROLE_LABELS, type DeviceStatus, type UnitLive } from '@geokontrol/core';
import { useAuth } from '../auth/AuthContext.js';
import { ThemeToggle } from '../components/ThemeToggle.js';
import { useTelemetryStream } from '../lib/telemetry-stream.js';
import { formatClock, APP_TIMEZONE } from '../lib/datetime.js';
import { resolveCssColor } from '../lib/colors.js';
import { getDefaultMapCenter } from '../lib/map.js';
import { PlanMap } from './dispatch/PlanMap.js';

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

function UnitRow({ unit }: { unit: UnitLive }) {
  const position = unit.position;
  return (
    <tr
      data-testid={`unit-row-${unit.code}`}
      className="border-b border-[var(--border)] last:border-b-0"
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

/**
 * Mapa en vivo (`E05-REQ-18`..`E05-REQ-25`).
 *
 * La pantalla no sondea: consume el flujo SSE del backend, conserva la última
 * proyección visible mientras reconecta y declara la fuente de cada posición
 * (`INV-1`). El mapa reutiliza `PlanMap` y la clave de Google Maps de E01; la
 * tabla y el mapa guardan la proporción 40 % / 60 % de `DESIGN.md`.
 */
export function MonitoreoPage() {
  const { user, distributionCenter, logout } = useAuth();
  const navigate = useNavigate();
  const stream = useTelemetryStream();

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

  const liveUnits = useMemo(
    () =>
      stream.units.flatMap((unit) =>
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
    [stream.units, liveUnitColor],
  );

  const reportingCount = stream.units.filter(
    (unit) => unit.reporting.status === 'reportando',
  ).length;
  const activeAlerts = stream.alerts.filter((alert) => alert.status === 'activa').length;

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  return (
    <div className="flex min-h-screen flex-col bg-[var(--surface)] text-[var(--ink)] lg:h-[100dvh] lg:min-h-0 lg:overflow-hidden">
      <header className="flex h-[52px] shrink-0 items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--card)] px-4">
        <div className="flex items-center gap-2.5">
          <div className="grid h-[26px] w-[26px] place-items-center rounded-[8px] bg-[var(--primary)] text-[13px] font-extrabold text-[var(--primary-fg)]">
            G
          </div>
          <span className="text-[15px] font-bold tracking-[-0.01em]">Geokontrol</span>
          <span className="rounded-full bg-[var(--muted)] px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-[0.04em] text-[var(--ink)]">
            {user ? `${ROLE_LABELS[user.role]} · Mapa en vivo` : 'Mapa en vivo'}
          </span>
        </div>

        <div className="flex items-center gap-3 text-[12.5px] text-[var(--ink-muted)]">
          <Link
            to="/despacho"
            className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 font-semibold text-[var(--ink)]"
          >
            Ir al despacho
          </Link>
          <ThemeToggle />
          <span>
            usuario: <strong className="font-mono text-[var(--ink)]">{user?.username}</strong>
          </span>
          <button
            type="button"
            onClick={handleLogout}
            className="gk-focus h-8 cursor-pointer rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 text-[12.5px] font-semibold text-[var(--ink)]"
          >
            Cerrar sesión
          </button>
        </div>
      </header>

      {stream.message && (
        <div
          role="status"
          data-testid="monitoreo-stream-status"
          className={`border-b border-[var(--border)] px-4 py-2 text-[12.5px] ${
            stream.status === 'no_disponible' || stream.status === 'finalizado'
              ? 'bg-[var(--danger-bg)] text-[var(--danger-fg)]'
              : 'bg-[var(--warn-bg)] text-[var(--warn-fg)]'
          }`}
        >
          {stream.message}
        </div>
      )}

      <main className="grid flex-1 grid-cols-1 lg:min-h-0 lg:grid-cols-[40fr_60fr] lg:overflow-hidden">
        <section className="flex min-w-0 flex-col gap-3 border-b border-[var(--border)] bg-[var(--surface)] p-4 lg:min-h-0 lg:overflow-y-auto lg:border-b-0 lg:border-r">
          <div className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-4">
            <h1 className="m-0 text-[16px] font-bold tracking-[-0.01em]">Flota en vivo</h1>
            <p className="mt-1 text-[12.5px] text-[var(--ink-muted)]">
              <span data-testid="monitoreo-unit-count">{stream.units.length}</span> unidades
              activas · <span data-testid="monitoreo-reporting-count">{reportingCount}</span>{' '}
              reportando · <span data-testid="monitoreo-alert-count">{activeAlerts}</span>{' '}
              alertas activas
            </p>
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
                {stream.units.length === 0 ? (
                  <tr>
                    <td
                      colSpan={5}
                      className="px-3 py-6 text-center text-[12.5px] text-[var(--ink-muted)]"
                    >
                      Sin unidades activas todavía.
                    </td>
                  </tr>
                ) : (
                  stream.units.map((unit) => <UnitRow key={unit.unitId} unit={unit} />)
                )}
              </tbody>
            </table>
          </div>
        </section>

        <section className="min-w-0 bg-[var(--card)] lg:min-h-0">
          <PlanMap
            center={mapCenter}
            stops={[]}
            legs={[]}
            candidates={[]}
            selectedClientId={null}
            onSelectStop={() => undefined}
            useGoogleMaps={useGoogleMaps}
            googleMapsApiKey={googleMapsApiKey}
            onMapsError={() => setMapsFailed(true)}
            liveUnits={liveUnits}
            zoom={11}
          />
        </section>
      </main>
    </div>
  );
}
