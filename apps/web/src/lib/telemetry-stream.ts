import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  StreamSessionReason,
  StreamSnapshot,
  TelemetryAlert,
  TripLiveStatus,
  UnitLive,
} from '@geokontrol/core';
import { apiUrl } from './api.js';

/**
 * Flujo en vivo del tablero (`AD-9`, `AD-33`).
 *
 * El servidor emite `snapshot` primero y después deltas por `seq`; el cliente
 * indexa por unidad, alerta y viaje, así que un delta repetido es inofensivo y
 * una reconexión no pierde estado. El hook no sondea: `EventSource` reconecta
 * solo mientras el navegador lo considere recuperable y la pantalla muestra
 * `Reconectando flujo en vivo` mientras tanto.
 */

export type TelemetryStreamStatus =
  | 'conectando'
  | 'en_vivo'
  | 'reconectando'
  | 'no_disponible'
  | 'finalizado';

/** `EventSource.CLOSED`: el navegador ya no reintenta por su cuenta. */
const EVENT_SOURCE_CLOSED = 2;

export interface TelemetryStreamState {
  units: UnitLive[];
  alerts: TelemetryAlert[];
  trips: TripLiveStatus[];
  /** Cursor confirmado por el último `snapshot` o delta. */
  seq: number;
  serverTime: string | null;
  status: TelemetryStreamStatus;
  message: string | null;
}

export interface UseTelemetryStreamResult extends TelemetryStreamState {
  /** Vuelve a conectar tras `no_disponible`; reinicia el tope de reintentos. */
  retry: () => void;
}

export interface UseTelemetryStreamOptions {
  enabled?: boolean;
  /** Reintentos de conexión antes de declarar el flujo no disponible. */
  maxRetries?: number;
  onSessionEnd?: (reason: StreamSessionReason) => void;
}

const INITIAL_STATE: TelemetryStreamState = {
  units: [],
  alerts: [],
  trips: [],
  seq: 0,
  serverTime: null,
  status: 'conectando',
  message: null,
};

function upsert<T>(list: T[], item: T, key: (candidate: T) => string, itemKey: string): T[] {
  const index = list.findIndex((candidate) => key(candidate) === itemKey);
  if (index === -1) return [...list, item];
  const next = list.slice();
  next[index] = item;
  return next;
}

function parse<T>(event: Event): T | null {
  const data = (event as MessageEvent<string>).data;
  if (typeof data !== 'string') return null;
  try {
    return JSON.parse(data) as T;
  } catch {
    return null;
  }
}

function positionSeq(unit: UnitLive): number {
  return unit.position?.seq ?? -1;
}

function lastSeenAt(unit: UnitLive): number {
  if (!unit.reporting.lastSeenAt) return Number.NEGATIVE_INFINITY;
  const parsed = Date.parse(unit.reporting.lastSeenAt);
  return Number.isNaN(parsed) ? Number.NEGATIVE_INFINITY : parsed;
}

/**
 * Mezcla la foto de `GET /telemetry/units` con lo que ya pintó el flujo.
 *
 * La foto manda en el **conjunto**: una unidad dada de baja desaparece y una de
 * alta aparece sin recargar la pantalla. Dentro de cada fila, la posición la
 * gana el `seq` más nuevo —una reconciliación lenta no hace retroceder un pin
 * que el flujo ya movió— y el estado de reporte lo gana el pulso más reciente;
 * en un empate manda la foto, que clasificó el estado en el instante de la
 * lectura (`E05-REQ-19`).
 *
 * `null` significa «no hubo reconciliación» —una lectura fallida—: el flujo se
 * queda como está y no se vacía la tabla por un error de red.
 */
export function reconcileUnits(
  streamUnits: UnitLive[],
  serverUnits: UnitLive[] | null,
): UnitLive[] {
  if (serverUnits === null) return streamUnits;
  return serverUnits.map((server) => {
    const live = streamUnits.find((unit) => unit.unitId === server.unitId);
    if (!live) return server;
    return {
      ...server,
      position: positionSeq(live) > positionSeq(server) ? live.position : server.position,
      reporting: lastSeenAt(live) > lastSeenAt(server) ? live.reporting : server.reporting,
    };
  });
}

/**
 * Lista de alertas activas alimentada por el flujo (`E05-REQ-35`, `E05-REQ-36`).
 *
 * El `snapshot` trae las activas y cada evento `alert` trae una apertura o una
 * resolución. `current` es la base —la foto de `GET /telemetry/alerts` cuando la
 * pantalla la leyó (`E05-REQ-35`), o la lista vacía— y `incoming` es el flujo:
 * una alerta que deja de estar activa desaparece de la lista y descuenta el
 * conteo **una sola vez**, porque el delta repetido de la misma resolución no
 * vuelve a encontrarla. La lista se ordena por hora de origen, igual que la
 * sirve el backend.
 */
export function reconcileAlerts(
  current: TelemetryAlert[],
  incoming: TelemetryAlert[],
): TelemetryAlert[] {
  // La base solo aporta activas: una fila resuelta que quedó en la foto o en el
  // flujo no puede reaparecer por no traer su propio delta de cierre.
  const byId = new Map(
    current.filter((alert) => alert.status === 'activa').map((alert) => [alert.id, alert]),
  );
  for (const alert of incoming) {
    if (alert.status === 'activa') byId.set(alert.id, alert);
    else byId.delete(alert.id);
  }
  return [...byId.values()].sort((left, right) => {
    const delta = Date.parse(left.originTime) - Date.parse(right.originTime);
    return delta === 0 ? left.id.localeCompare(right.id) : delta;
  });
}

export function useTelemetryStream(
  options: UseTelemetryStreamOptions = {},
): UseTelemetryStreamResult {
  const { enabled = true, maxRetries = 5 } = options;
  const [state, setState] = useState<TelemetryStreamState>(INITIAL_STATE);
  // Cada `retry()` vuelve a montar el efecto: una conexión nueva con el tope de
  // reintentos en cero.
  const [attempt, setAttempt] = useState(0);
  const sessionEndRef = useRef(options.onSessionEnd);
  sessionEndRef.current = options.onSessionEnd;

  const retry = useCallback(() => {
    setState((previous) => ({
      ...previous,
      status: 'conectando',
      message: null,
    }));
    setAttempt((value) => value + 1);
  }, []);

  useEffect(() => {
    if (!enabled) return undefined;

    const EventSourceCtor = globalThis.EventSource as typeof EventSource | undefined;
    if (typeof EventSourceCtor !== 'function') {
      // un navegador sin `EventSource` no puede pintar el flujo: la pantalla lo
      // dice en vez de quedarse cargando para siempre.
      setState((previous) => ({
        ...previous,
        status: 'no_disponible',
        message: 'Flujo no disponible',
      }));
      return undefined;
    }

    let source: EventSource | null = null;
    let closedBySession = false;
    let retries = 0;
    let disposed = false;
    // El mensaje del cierre por sesión prevalece: si el navegador emite un
    // `error` tardío después de un `session`, la pantalla no puede decir «no
    // disponible» y perder la razón real (`E05-REQ-24`).
    let sessionMessage: string | null = null;

    const close = () => {
      if (source) {
        source.close();
        source = null;
      }
    };

    const connect = () => {
      if (disposed) return;
      source = new EventSourceCtor(apiUrl('/telemetry/stream'), {
        withCredentials: true,
      });

      source.addEventListener('open', () => {
        retries = 0;
      });

      source.addEventListener('snapshot', (event) => {
        const snapshot = parse<StreamSnapshot>(event);
        if (!snapshot) return;
        retries = 0;
        setState({
          units: snapshot.units,
          alerts: snapshot.alerts,
          trips: snapshot.trips,
          seq: snapshot.seq,
          serverTime: snapshot.serverTime,
          status: 'en_vivo',
          message: null,
        });
      });

      source.addEventListener('position', (event) => {
        const unit = parse<UnitLive>(event);
        if (!unit) return;
        setState((previous) => ({
          ...previous,
          units: upsert(previous.units, unit, (candidate) => candidate.unitId, unit.unitId),
          seq: Math.max(previous.seq, unit.position?.seq ?? previous.seq),
          status: 'en_vivo',
          message: null,
        }));
      });

      source.addEventListener('alert', (event) => {
        const alert = parse<TelemetryAlert>(event);
        if (!alert) return;
        setState((previous) => ({
          ...previous,
          alerts: upsert(previous.alerts, alert, (candidate) => candidate.id, alert.id),
          seq: Math.max(previous.seq, alert.seq),
          status: 'en_vivo',
          message: null,
        }));
      });

      source.addEventListener('trip', (event) => {
        const trip = parse<TripLiveStatus>(event);
        if (!trip) return;
        setState((previous) => ({
          ...previous,
          trips: upsert(previous.trips, trip, (candidate) => candidate.tripId, trip.tripId),
          seq: Math.max(previous.seq, trip.seq),
          status: 'en_vivo',
          message: null,
        }));
      });

      source.addEventListener('session', (event) => {
        const payload = parse<{ reason?: StreamSessionReason }>(event);
        closedBySession = true;
        sessionMessage = 'La sesión terminó: vuelve a iniciar sesión.';
        close();
        setState((previous) => ({
          ...previous,
          status: 'finalizado',
          message: sessionMessage,
        }));
        sessionEndRef.current?.(payload?.reason ?? 'expired');
      });

      source.addEventListener('error', () => {
        if (closedBySession || disposed) return;

        // `CLOSED`: el navegador no va a reintentar —una respuesta 401, 403 o
        // 503, o el cierre del servidor—. Contar reintentos aquí sería esperar
        // para siempre y dejar la pantalla «reconectando» sin fin.
        if (!source || source.readyState === EVENT_SOURCE_CLOSED) {
          close();
          setState((previous) => ({
            ...previous,
            status: 'no_disponible',
            message: sessionMessage ?? 'Flujo no disponible',
          }));
          return;
        }

        retries += 1;
        if (retries > maxRetries) {
          close();
          setState((previous) => ({
            ...previous,
            status: 'no_disponible',
            message: 'Flujo no disponible',
          }));
          return;
        }
        // Se conserva la última proyección visible mientras se reintenta.
        setState((previous) => ({
          ...previous,
          status: 'reconectando',
          message: 'Reconectando flujo en vivo',
        }));
      });
    };

    connect();
    return () => {
      disposed = true;
      close();
    };
  }, [enabled, maxRetries, attempt]);

  return { ...state, retry };
}
