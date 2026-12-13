import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ROLE_LABELS,
  type AlertType,
  type DeviceStatus,
  type TelemetryAlert,
  type UnitLive,
} from '@geokontrol/core';
import { useAuth } from '../auth/AuthContext.js';
import { ThemeToggle } from '../components/ThemeToggle.js';
import { api, formatApiError } from '../lib/api.js';
import {
  reconcileAlerts,
  reconcileUnits,
  useTelemetryStream,
} from '../lib/telemetry-stream.js';
import { formatClock, APP_TIMEZONE } from '../lib/datetime.js';
import { resolveCssColor } from '../lib/colors.js';
import { getDefaultMapCenter } from '../lib/map.js';
import { PlanMap } from './dispatch/PlanMap.js';

/**
 * Cadencia de la reconciliación de flota (`E05-REQ-19`). El flujo SSE sigue
 * siendo la vía principal; esta lectura lenta cubre lo que el flujo no expresa:
 * altas, bajas, el paso a `mudo` y la edad del dato. `E05-REQ-25` prohíbe el
 * sondeo de 30 s del despacho, no una reconciliación de un minuto del mapa.
 */
export const FLEET_RECONCILE_MS = 60_000;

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

/**
 * Texto operativo de cada tipo de alerta (`EXPERIENCE.md`: español directo,
 * sin exclamaciones). No se inventan tipos nuevos: son los siete del contrato.
 */
const ALERT_LABELS: Record<AlertType, string> = {
  arranque_sin_telemetria: 'Arranque sin telemetría',
  demora: 'Demora',
  salida_de_corredor: 'Salida de corredor',
  corralon_fuera_de_hora: 'Corralón fuera de hora',
  envios_abiertos: 'Envíos abiertos',
  cierre_sugerido: 'Cierre sugerido',
  viaje_sin_cerrar: 'Viaje sin cerrar',
};

/** Semánticos de `DESIGN.md`: desvío en `danger`, demora y avisos en `warn`. */
function alertTone(type: AlertType): string {
  if (type === 'salida_de_corredor') {
    return 'bg-[var(--danger-bg)] text-[var(--danger-fg)]';
  }
  if (
    type === 'demora' ||
    type === 'arranque_sin_telemetria' ||
    type === 'corralon_fuera_de_hora'
  ) {
    return 'bg-[var(--warn-bg)] text-[var(--warn-fg)]';
  }
  return 'bg-[var(--muted)] text-[var(--ink)]';
}

function detailNumber(detail: Record<string, unknown>, key: string): number | null {
  const value = detail[key];
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) {
    return Number(value);
  }
  return null;
}

function detailText(detail: Record<string, unknown>, key: string): string | null {
  const value = detail[key];
  if (typeof value === 'string' && value.trim() !== '') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'boolean') return value ? 'sí' : 'no';
  return null;
}

/** La hora esperada llega de una columna `TIME` como `HH:MM:SS`; se pinta `HH:MM`. */
function expectedArrivalClock(value: string): string {
  // La columna es `TIME` y llega como `HH:MM:SS`; la fila dice la hora del aviso.
  const match = /^(\d{2}:\d{2})/.exec(value);
  return match ? match[1]! : value;
}

/**
 * Detalle que sustenta la decisión del supervisor (`E05-REQ-36`). Sale de
 * `alerts.detail`, que el backend escribe con la hora del hecho: la pantalla no
 * recalcula distancias ni demoras (`INV-13`). Un tipo sin una forma propia no
 * inventa texto.
 */
export function alertDetail(alert: TelemetryAlert): string | null {
  const detail = alert.detail ?? {};
  if (alert.type === 'salida_de_corredor') {
    const distance = detailNumber(detail, 'distanceM');
    const width = detailNumber(detail, 'corridorWidthM');
    if (distance === null || width === null) return null;
    // La versión de la ruta es vocabulario interno: el supervisor decide con la
    // distancia y el ancho, no con el número de versión.
    return `a ${Math.round(distance)} m del corredor de ${Math.round(width)} m`;
  }

  if (alert.type === 'demora') {
    const etaAt = detailText(detail, 'etaAt');
    const minutes = detailNumber(detail, 'delayMinutes');
    const parts: string[] = [];
    if (etaAt !== null) parts.push(`ETA ${formatClock(etaAt, APP_TIMEZONE)}`);
    if (minutes !== null) parts.push(`${Math.round(minutes)} min de retraso`);
    return parts.length > 0 ? parts.join(' · ') : null;
  }

  if (alert.type === 'corralon_fuera_de_hora') {
    const expected = detailText(detail, 'expectedArrival');
    const tolerance = detailNumber(detail, 'toleranceMinutes');
    // El plazo lo calcula el backend con la zona de la instalación y llega en
    // `detail`: la pantalla no lo re-deriva (`INV-13`).
    const deadline = detailText(detail, 'deadlineAt');
    if (expected === null) return null;
    const parts = [`sin entrada al corralón desde las ${expectedArrivalClock(expected)}`];
    if (tolerance !== null) parts.push(`${Math.round(tolerance)} min de tolerancia`);
    if (deadline !== null) parts.push(`plazo ${formatClock(deadline, APP_TIMEZONE)}`);
    return parts.join(' · ');
  }

  if (alert.type === 'arranque_sin_telemetria') {
    const startedAt = detailText(detail, 'startedAt');
    const windowMinutes = detailNumber(detail, 'windowMinutes');
    if (startedAt === null) return null;
    const window = windowMinutes === null ? '' : ` en los ${Math.round(windowMinutes)} min previos`;
    return `arrancó ${formatClock(startedAt, APP_TIMEZONE)} sin punto válido${window}`;
  }

  return null;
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

  const liveUnitColor = useMemo(
    () => resolveCssColor('--accent', '#0B6E6D'),
    // El color se re-resuelve al cambiar de tema: Google Maps no acepta `var()`.
    [themeVersion],
  );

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

  const reportingCount = units.filter((unit) => unit.reporting.status === 'reportando').length;

  /**
   * Lista de alertas activas (`E05-REQ-35`, `E05-REQ-36`). El flujo trae las
   * activas en el `snapshot` y cada delta trae una apertura o una resolución; la
   * decisión tomada en esta pantalla se guarda como override para que la alerta
   * desaparezca en el acto. La lista se reconcilia con `GET /telemetry/alerts`
   * al montar y al reconectar, y el conteo sale de la lista reconciliada.
   */
  const [resolvedAlerts, setResolvedAlerts] = useState<Record<string, TelemetryAlert>>({});
  const [alertNotes, setAlertNotes] = useState<Record<string, string>>({});
  const [resolvingAlertId, setResolvingAlertId] = useState<string | null>(null);
  const [alertError, setAlertError] = useState<string | null>(null);
  /** Foto de `GET /telemetry/alerts`; `null` hasta la primera lectura correcta. */
  const [serverAlerts, setServerAlerts] = useState<TelemetryAlert[] | null>(null);
  /**
   * Conteo que publica el backend (`counts.activa`), no el tamaño de la página.
   * Se descuenta con la resolución que esta pantalla toma y cualquier lectura
   * nueva lo reemplaza.
   */
  const [alertCount, setAlertCount] = useState<number | null>(null);
  const alertsSeqRef = useRef(0);

  const syncAlerts = useCallback(async (signal?: AbortSignal) => {
    // Igual que la flota: una lectura lenta no pisa a la siguiente.
    const seq = alertsSeqRef.current + 1;
    alertsSeqRef.current = seq;
    try {
      const list = await api.listTelemetryAlerts({ status: 'activa', limit: 500 }, { signal });
      if (signal?.aborted || alertsSeqRef.current !== seq) return;
      setServerAlerts(list.items);
      setAlertCount(list.counts.activa);
    } catch {
      // Una relectura fallida conserva la foto y el conteo anteriores: la lista
      // no se vacía y el badge no publica `0` sin foto por un error de red
      // (`E05-REQ-35`).
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void syncAlerts(controller.signal);
    return () => controller.abort();
  }, [syncAlerts]);

  /**
   * Al reconectar, los deltas que el flujo perdió se recuperan con la lectura
   * del backend: un delta perdido no deja una alerta abierta fuera de la lista
   * ni un conteo que no coincide (`E05-REQ-35`). Se relee cuando el flujo se
   * cae y cuando vuelve, que es justo la ventana en la que se pierde un evento.
   */
  const previousStreamStatus = useRef(stream.status);
  useEffect(() => {
    const previous = previousStreamStatus.current;
    previousStreamStatus.current = stream.status;
    const dropped =
      stream.status === 'reconectando' || stream.status === 'no_disponible';
    const recovered =
      stream.status === 'en_vivo' &&
      (previous === 'reconectando' || previous === 'no_disponible');
    if (dropped || recovered) {
      void syncAlerts();
    }
  }, [stream.status, syncAlerts]);

  /**
   * Un delta de **resolución** —otro supervisor atendió la alerta— obliga a
   * releer el conteo del backend: la foto que tiene esta pantalla es vieja y el
   * badge bajaría solo al reconectar. `seq` es creciente, así que la misma
   * resolución no dispara dos lecturas.
   */
  const lastResolutionSeq = useRef(0);
  useEffect(() => {
    const resolutions = stream.alerts.filter(
      (alert) => alert.status !== 'activa' && alert.seq > lastResolutionSeq.current,
    );
    if (resolutions.length === 0) return;
    lastResolutionSeq.current = Math.max(...resolutions.map((alert) => alert.seq));
    void syncAlerts();
  }, [stream.alerts, syncAlerts]);

  /**
   * El override de una resolución vale mientras alguna de las dos lecturas
   * siga mostrando la alerta activa: si no está en el flujo, la foto del
   * backend todavía puede traerla, y el override es lo que la esconde. Se
   * purga cuando el flujo la trae resuelta o la foto deja de devolverla
   * (`E05-REQ-36`).
   */
  useEffect(() => {
    if (Object.keys(resolvedAlerts).length === 0) return;
    const photoIds = serverAlerts === null ? null : new Set(serverAlerts.map((alert) => alert.id));
    const live = new Map(stream.alerts.map((alert) => [alert.id, alert]));
    setResolvedAlerts((previous) => {
      let changed = false;
      const next: Record<string, TelemetryAlert> = {};
      for (const [id, alert] of Object.entries(previous)) {
        const liveAlert = live.get(id);
        const activeInStream = liveAlert !== undefined && liveAlert.status === 'activa';
        const activeInPhoto = photoIds !== null && photoIds.has(id);
        if (activeInStream || activeInPhoto) {
          next[id] = alert;
        } else {
          changed = true;
        }
      }
      return changed ? next : previous;
    });
  }, [stream.alerts, resolvedAlerts, serverAlerts]);

  const alerts = useMemo(() => {
    const overlay = (alert: TelemetryAlert) => resolvedAlerts[alert.id] ?? alert;
    return reconcileAlerts(
      (serverAlerts ?? []).map(overlay),
      stream.alerts.map(overlay),
    );
  }, [stream.alerts, resolvedAlerts, serverAlerts]);

  const resolveAlert = useCallback(
    async (alert: TelemetryAlert, resolution: 'atendido' | 'falso_positivo') => {
      setResolvingAlertId(alert.id);
      setAlertError(null);
      try {
        const note = alertNotes[alert.id]?.trim() ?? '';
        const updated = await api.resolveTelemetryAlert(alert.id, {
          resolution,
          note: note.length > 0 ? note : null,
        });
        setResolvedAlerts((previous) => ({ ...previous, [alert.id]: updated }));
        // La foto local deja de devolver la alerta y el conteo del backend baja
        // con la decisión tomada aquí; la próxima lectura confirma ambos.
        setServerAlerts((previous) =>
          previous === null ? previous : previous.filter((row) => row.id !== alert.id),
        );
        setAlertCount((previous) =>
          previous === null ? previous : Math.max(0, previous - 1),
        );
        setAlertNotes((previous) => {
          const next = { ...previous };
          delete next[alert.id];
          return next;
        });
      } catch (error) {
        setAlertError(formatApiError(error, 'No se pudo resolver la alerta.'));
      } finally {
        setResolvingAlertId(null);
      }
    },
    [alertNotes],
  );

  const activeAlerts = alerts.length;
  /**
   * El badge es el conteo del backend (`counts.activa`, que cuenta todas las
   * activas y no una página de 500) sin quedar por debajo de lo que el tablero
   * ya muestra: un delta recién llegado todavía no está en la última lectura.
   * Solo una lectura correcta lo reemplaza: si una relectura falla, el número
   * anterior sigue publicado y nunca baja a `0` sin foto (`E05-REQ-35`).
   */
  const badgeAlertCount = Math.max(alertCount ?? 0, activeAlerts);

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

      <main className="grid flex-1 grid-cols-1 lg:min-h-0 lg:grid-cols-[40fr_60fr] lg:overflow-hidden">
        <section className="flex min-w-0 flex-col gap-3 border-b border-[var(--border)] bg-[var(--surface)] p-4 lg:min-h-0 lg:overflow-y-auto lg:border-b-0 lg:border-r">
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
                onClick={() => setFitToken((value) => value + 1)}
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
                  units.map((unit) => <UnitRow key={unit.unitId} unit={unit} />)
                )}
              </tbody>
            </table>
          </div>

          <section
            data-testid="monitoreo-alerts"
            className="rounded-[12px] border border-[var(--border)] bg-[var(--card)]"
          >
            <div className="flex items-center justify-between gap-3 border-b border-[var(--border)] px-4 py-3">
              <h2 className="m-0 text-[16px] font-bold tracking-[-0.01em]">Alertas activas</h2>
              <span
                data-testid="monitoreo-alerts-count"
                className="rounded-full bg-[var(--muted)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--ink)]"
              >
                {badgeAlertCount}
              </span>
            </div>

            {alertError && (
              <p
                role="alert"
                className="m-0 border-b border-[var(--border)] bg-[var(--danger-bg)] px-4 py-2 text-[12.5px] text-[var(--danger-fg)]"
              >
                {alertError}
              </p>
            )}

            {alerts.length === 0 ? (
              <p className="m-0 px-4 py-4 text-[12.5px] text-[var(--ink-muted)]">
                Sin alertas activas.
              </p>
            ) : (
              <ul data-testid="monitoreo-alerts-list" className="m-0 list-none p-0">
                {alerts.map((alert) => {
                  const detail = alertDetail(alert);
                  return (
                    <li
                      key={alert.id}
                      data-testid={`alert-row-${alert.id}`}
                      className="flex flex-col gap-2 border-b border-[var(--border)] px-4 py-3 last:border-b-0"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold ${alertTone(
                            alert.type,
                          )}`}
                        >
                          {ALERT_LABELS[alert.type]}
                        </span>
                        <span className="font-mono text-[12px] font-semibold text-[var(--ink)]">
                          {alert.unitCode}
                        </span>
                        <span className="tabular-nums text-[12px] text-[var(--ink-muted)]">
                          {formatClock(alert.originTime, APP_TIMEZONE)}
                        </span>
                      </div>
                      {detail !== null && (
                        <p
                          data-testid={`alert-detail-${alert.id}`}
                          className="m-0 text-[12.5px] text-[var(--ink-muted)]"
                        >
                          {detail}
                        </p>
                      )}
                      {user?.role === 'supervisor' ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="text"
                            aria-label={`Nota para ${ALERT_LABELS[alert.type]} de ${alert.unitCode}`}
                            data-testid={`alert-note-${alert.id}`}
                            value={alertNotes[alert.id] ?? ''}
                            onChange={(event) =>
                              setAlertNotes((previous) => ({
                                ...previous,
                                [alert.id]: event.target.value,
                              }))
                            }
                            placeholder="Nota (opcional)"
                            maxLength={500}
                            className="gk-focus h-8 min-w-[160px] flex-1 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2 text-[12.5px] text-[var(--ink)]"
                          />
                          <button
                            type="button"
                            data-testid={`alert-atendido-${alert.id}`}
                            onClick={() => void resolveAlert(alert, 'atendido')}
                            disabled={resolvingAlertId === alert.id}
                            className="gk-focus h-8 cursor-pointer rounded-[8px] bg-[var(--primary)] px-2.5 text-[12.5px] font-semibold text-[var(--primary-fg)] disabled:cursor-default disabled:opacity-60"
                          >
                            Atender
                          </button>
                          <button
                            type="button"
                            data-testid={`alert-falso-${alert.id}`}
                            onClick={() => void resolveAlert(alert, 'falso_positivo')}
                            disabled={resolvingAlertId === alert.id}
                            className="gk-focus h-8 cursor-pointer rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 text-[12.5px] font-semibold text-[var(--ink)] disabled:cursor-default disabled:opacity-60"
                          >
                            Falso positivo
                          </button>
                        </div>
                      ) : (
                        // El dueño lee el tablero; resolver es del supervisor.
                        <p className="m-0 text-[12px] text-[var(--ink-muted)]">
                          Solo el supervisor resuelve las alertas.
                        </p>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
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
            fitToken={fitToken}
          />
        </section>
      </main>
    </div>
  );
}
