import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ROLE_LABELS, type UnitLive } from '@geokontrol/core';
import { useAuth } from '../auth/AuthContext.js';
import { ThemeToggle } from '../components/ThemeToggle.js';
import { api } from '../lib/api.js';
import { reconcileUnits, useTelemetryStream } from '../lib/telemetry-stream.js';
import { AlertasPanel } from './monitoreo/AlertasPanel.js';
import {
  DailyLineCompactCard,
  EscalationBanner,
  useDeviceBoardSummary,
} from './monitoreo/DeviceBoardPanels.js';
import { JornadaPanel } from './monitoreo/JornadaPanel.js';
import { UnidadesMapa } from './monitoreo/UnidadesMapa.js';
import { UnidadesTabla } from './monitoreo/UnidadesTabla.js';
import { FLEET_RECONCILE_MS } from './monitoreo/constantes.js';
import { useAlertasEnVivo } from './monitoreo/useAlertasEnVivo.js';
import { useJornada } from './monitoreo/useJornada.js';
import { useViajeVivo } from './monitoreo/useViajeVivo.js';

export {
  FLEET_RECONCILE_MS,
  LIVE_MAX_REFRESH_MS,
  LIVE_REFRESH_MS,
} from './monitoreo/constantes.js';

/**
 * Mapa en vivo (`E05-REQ-18`..`E05-REQ-25`).
 *
 * La pantalla no sondea: consume el flujo SSE del backend, conserva la última
 * proyección visible mientras reconecta y declara la fuente de cada posición
 * (`INV-1`). El mapa reutiliza `PlanMap` y la clave de Google Maps de E01; la
 * tabla y el mapa guardan la proporción 40 % / 60 % de `DESIGN.md`.
 *
 * Sobre el flujo va una reconciliación lenta con `GET /telemetry/units`: es la
 * única forma de ver un alta, una baja o el paso a `mudo`, que el contrato del
 * flujo no tiene (`E05-REQ-19`).
 */
export function MonitoreoPage() {
  const { user, distributionCenter, logout } = useAuth();
  const navigate = useNavigate();
  const stream = useTelemetryStream();

  /** Foto de la flota; `null` hasta la primera lectura correcta. */
  const [serverUnits, setServerUnits] = useState<UnitLive[] | null>(null);
  /** Petición explícita de encuadre: el mapa no se mueve solo (`E05-REQ-18`). */
  const [fitToken, setFitToken] = useState(0);
  const fleetSeqRef = useRef(0);

  const requestFit = useCallback(() => {
    setFitToken((value) => value + 1);
  }, []);

  const syncFleet = useCallback(async (signal?: AbortSignal) => {
    // Una lectura lenta no puede pisar a la siguiente: gana la última pedida.
    const seq = fleetSeqRef.current + 1;
    fleetSeqRef.current = seq;
    try {
      const fleet = await api.listTelemetryUnits({ signal });
      if (signal?.aborted || fleetSeqRef.current !== seq) return;
      setServerUnits(fleet.units);
    } catch {
      // El flujo sigue siendo la vía principal: una reconciliación fallida no
      // vacía la tabla ni interrumpe el mapa.
    }
  }, []);

  // Al montar, cada minuto y al recuperar el foco: el estado de reporte y las
  // altas o bajas dejan de congelarse (E05-REQ-19).
  useEffect(() => {
    const controller = new AbortController();
    void syncFleet(controller.signal);
    const timer = setInterval(() => {
      void syncFleet(controller.signal);
    }, FLEET_RECONCILE_MS);
    const onFocus = () => {
      void syncFleet(controller.signal);
    };
    window.addEventListener('focus', onFocus);
    return () => {
      controller.abort();
      clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [syncFleet]);

  const units = useMemo(
    () => reconcileUnits(stream.units, serverUnits),
    [stream.units, serverUnits],
  );

  /**
   * La flota no existe al montar: el primer encuadre ocurre una sola vez,
   * cuando llega la primera flota con posición. Después, solo `Centrar flota`
   * mueve el mapa; un delta de posición no lo reencuadra (`E05-REQ-18`).
   */
  const framedFleetRef = useRef(false);
  const fleetWithPosition = units.some((unit) => unit.position !== null);
  useEffect(() => {
    if (framedFleetRef.current || !fleetWithPosition) return;
    framedFleetRef.current = true;
    setFitToken((value) => value + 1);
  }, [fleetWithPosition]);

  /**
   * Jornada de la unidad (`E05-REQ-40`..`43`). Seleccionar una fila abre su
   * día, con hoy como fecha inicial en la zona de la empresa. El backend la
   * devuelve compuesta y ordenada: la pantalla no une puntos, geocercas ni
   * alertas.
   */
  const [selectedUnit, setSelectedUnit] = useState<{ unitId: string; code: string } | null>(null);

  const selectUnit = useCallback(
    (unit: { unitId: string; code: string }) => {
      setSelectedUnit({ unitId: unit.unitId, code: unit.code });
      // El encuadre solo cambia al elegir unidad o fecha, nunca con un punto.
      requestFit();
    },
    [requestFit],
  );

  const jornada = useJornada({ selectedUnit, onFitRequest: requestFit });
  const viaje = useViajeVivo({
    journey: jornada.journey,
    streamTrips: stream.trips,
    onJourneyChanged: jornada.bumpJourneyVersion,
  });
  const alertas = useAlertasEnVivo({ stream });
  const deviceBoard = useDeviceBoardSummary();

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
          <Link
            to="/combustible"
            className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 font-semibold text-[var(--ink)]"
          >
            Combustible
          </Link>
          <Link
            to="/analisis"
            className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 font-semibold text-[var(--ink)]"
          >
            Análisis
          </Link>
          <Link
            to="/dispositivos"
            className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 font-semibold text-[var(--ink)]"
          >
            Dispositivos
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
          className={`flex items-center gap-3 border-b border-[var(--border)] px-4 py-2 text-[12.5px] ${
            stream.status === 'no_disponible' || stream.status === 'finalizado'
              ? 'bg-[var(--danger-bg)] text-[var(--danger-fg)]'
              : 'bg-[var(--warn-bg)] text-[var(--warn-fg)]'
          }`}
        >
          <span>{stream.message}</span>
          {stream.status === 'no_disponible' && (
            <button
              type="button"
              onClick={stream.retry}
              className="gk-focus cursor-pointer rounded-[8px] border border-current bg-[var(--card)] px-2 py-0.5 text-[11.5px] font-semibold"
            >
              Reintentar flujo
            </button>
          )}
        </div>
      )}

      {deviceBoard.summary && deviceBoard.summary.pendingEscalations.length > 0 && (
        <EscalationBanner
          escalations={deviceBoard.summary.pendingEscalations}
          canWrite={user?.role === 'supervisor'}
          onAcknowledged={deviceBoard.applyAcknowledged}
        />
      )}

      <main className="grid flex-1 grid-cols-1 lg:min-h-0 lg:grid-cols-[40fr_60fr] lg:overflow-hidden">
        <section className="flex min-w-0 flex-col gap-3 border-b border-[var(--border)] bg-[var(--surface)] p-4 lg:min-h-0 lg:overflow-y-auto lg:border-b-0 lg:border-r">
          <UnidadesTabla
            units={units}
            selectedUnit={selectedUnit}
            onSelect={selectUnit}
            activeAlerts={alertas.activeAlerts}
            onFitFleet={requestFit}
          />

          {selectedUnit && (
            <JornadaPanel
              selectedUnit={selectedUnit}
              journey={jornada.journey}
              journeyLoading={jornada.journeyLoading}
              journeyError={jornada.journeyError}
              journeyDate={jornada.journeyDate}
              todayDate={jornada.todayDate}
              onDateChange={jornada.changeJourneyDate}
              liveTrip={viaje.liveTrip}
              liveStatus={viaje.liveStatus}
              liveDetail={viaje.liveDetail}
              liveError={viaje.liveError}
            />
          )}

          <AlertasPanel
            alerts={alertas.alerts}
            badgeAlertCount={alertas.badgeAlertCount}
            alertError={alertas.alertError}
            isSupervisor={user?.role === 'supervisor'}
            alertNotes={alertas.alertNotes}
            resolvingAlertId={alertas.resolvingAlertId}
            onNoteChange={alertas.setAlertNote}
            onResolve={alertas.resolveAlert}
          />

          <DailyLineCompactCard
            summary={deviceBoard.summary}
            loading={deviceBoard.loading}
            error={deviceBoard.error}
            onRetry={() => void deviceBoard.reload()}
          />
        </section>

        <UnidadesMapa
          distributionCenter={distributionCenter}
          units={units}
          journey={jornada.journey}
          fitToken={fitToken}
        />
      </main>
    </div>
  );
}
