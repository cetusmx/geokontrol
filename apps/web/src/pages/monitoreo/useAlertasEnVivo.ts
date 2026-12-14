import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { TelemetryAlert } from '@geokontrol/core';
import { api, formatApiError } from '../../lib/api.js';
import {
  reconcileAlerts,
  type TelemetryStreamState,
} from '../../lib/telemetry-stream.js';

export function useAlertasEnVivo({
  stream,
}: {
  stream: Pick<TelemetryStreamState, 'alerts' | 'status'>;
}) {
  const streamAlerts = stream.alerts;
  const streamStatus = stream.status;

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
  const previousStreamStatus = useRef(streamStatus);
  useEffect(() => {
    const previous = previousStreamStatus.current;
    previousStreamStatus.current = streamStatus;
    const dropped =
      streamStatus === 'reconectando' || streamStatus === 'no_disponible';
    const recovered =
      streamStatus === 'en_vivo' &&
      (previous === 'reconectando' || previous === 'no_disponible');
    if (dropped || recovered) {
      void syncAlerts();
    }
  }, [streamStatus, syncAlerts]);

  /**
   * Un delta de **resolución** —otro supervisor atendió la alerta— obliga a
   * releer el conteo del backend: la foto que tiene esta pantalla es vieja y el
   * badge bajaría solo al reconectar. `seq` es creciente, así que la misma
   * resolución no dispara dos lecturas.
   */
  const lastResolutionSeq = useRef(0);
  useEffect(() => {
    const resolutions = streamAlerts.filter(
      (alert) => alert.status !== 'activa' && alert.seq > lastResolutionSeq.current,
    );
    if (resolutions.length === 0) return;
    lastResolutionSeq.current = Math.max(...resolutions.map((alert) => alert.seq));
    void syncAlerts();
  }, [streamAlerts, syncAlerts]);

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
    const live = new Map(streamAlerts.map((alert) => [alert.id, alert]));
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
  }, [streamAlerts, resolvedAlerts, serverAlerts]);

  const alerts = useMemo(() => {
    const overlay = (alert: TelemetryAlert) => resolvedAlerts[alert.id] ?? alert;
    return reconcileAlerts(
      (serverAlerts ?? []).map(overlay),
      streamAlerts.map(overlay),
    );
  }, [streamAlerts, resolvedAlerts, serverAlerts]);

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

  const setAlertNote = useCallback((alertId: string, value: string) => {
    setAlertNotes((previous) => ({
      ...previous,
      [alertId]: value,
    }));
  }, []);

  const activeAlerts = alerts.length;
  /**
   * El badge es el conteo del backend (`counts.activa`, que cuenta todas las
   * activas y no una página de 500) sin quedar por debajo de lo que el tablero
   * ya muestra: un delta recién llegado todavía no está en la última lectura.
   * Solo una lectura correcta lo reemplaza: si una relectura falla, el número
   * anterior sigue publicado y nunca baja a `0` sin foto (`E05-REQ-35`).
   */
  const badgeAlertCount = Math.max(alertCount ?? 0, activeAlerts);

  return {
    alerts,
    activeAlerts,
    badgeAlertCount,
    alertError,
    alertNotes,
    resolvingAlertId,
    setAlertNote,
    resolveAlert,
  };
}
