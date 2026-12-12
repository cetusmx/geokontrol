import { useEffect, useRef, useState } from 'react';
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
 * solo y la pantalla muestra `Reconectando flujo en vivo` mientras tanto.
 */

export type TelemetryStreamStatus =
  | 'conectando'
  | 'en_vivo'
  | 'reconectando'
  | 'no_disponible'
  | 'finalizado';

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

export function useTelemetryStream(
  options: UseTelemetryStreamOptions = {},
): TelemetryStreamState {
  const { enabled = true, maxRetries = 5 } = options;
  const [state, setState] = useState<TelemetryStreamState>(INITIAL_STATE);
  const sessionEndRef = useRef(options.onSessionEnd);
  sessionEndRef.current = options.onSessionEnd;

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
        close();
        setState((previous) => ({
          ...previous,
          status: 'finalizado',
          message: 'La sesión terminó: vuelve a iniciar sesión.',
        }));
        sessionEndRef.current?.(payload?.reason ?? 'expired');
      });

      source.addEventListener('error', () => {
        if (closedBySession || disposed) return;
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
  }, [enabled, maxRetries]);

  return state;
}
