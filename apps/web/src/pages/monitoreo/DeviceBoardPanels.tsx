import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { DeviceBoardSummary, DeviceEscalation } from '@geokontrol/core';
import { api } from '../../lib/api.js';
import {
  formatCloseDateLong,
  formatDeviceDate,
  formatEscalationSpan,
  formatLineAge,
} from '../dispositivos/format.js';
import { DEVICES_BOARD_REFRESH_MS } from './constantes.js';

function pageVisible(): boolean {
  if (typeof document === 'undefined') return true;
  return !document.hidden && document.visibilityState !== 'hidden';
}

export function useDeviceBoardSummary() {
  const [summary, setSummary] = useState<DeviceBoardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const seqRef = useRef(0);

  const load = useCallback(async () => {
    const seq = seqRef.current + 1;
    seqRef.current = seq;
    try {
      const response = await api.getDeviceBoardSummary();
      if (seq !== seqRef.current) return;
      setSummary(response);
      setError(false);
      setLoading(false);
    } catch {
      if (seq !== seqRef.current) return;
      setError(true);
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | null = null;
    const stop = () => {
      if (timer !== null) {
        clearInterval(timer);
        timer = null;
      }
    };
    const start = () => {
      if (timer !== null || !pageVisible()) return;
      timer = setInterval(() => {
        if (pageVisible()) void load();
      }, DEVICES_BOARD_REFRESH_MS);
    };

    void load();
    start();

    const onFocus = () => {
      if (pageVisible()) void load();
    };
    const onVisibilityChange = () => {
      if (pageVisible()) {
        start();
        void load();
      } else {
        stop();
      }
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      stop();
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [load]);

  const applyAcknowledged = useCallback((updated: DeviceEscalation) => {
    // Invalida cualquier lectura en vuelo iniciada antes del acuse para que no
    // vuelva a pintar el aviso como pendiente.
    seqRef.current += 1;
    setSummary((current) =>
      current
        ? {
            ...current,
            pendingEscalations: current.pendingEscalations.filter(
              (entry) => entry.id !== updated.id,
            ),
          }
        : current,
    );
  }, []);

  return { summary, loading, error, reload: load, applyAcknowledged };
}

interface EscalationBannerProps {
  escalations: DeviceEscalation[];
  canWrite: boolean;
  onAcknowledged: (updated: DeviceEscalation) => void;
}

export function EscalationBanner({
  escalations,
  canWrite,
  onAcknowledged,
}: EscalationBannerProps) {
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [ackingId, setAckingId] = useState<string | null>(null);
  const [errorId, setErrorId] = useState<string | null>(null);

  if (escalations.length === 0) return null;

  const acknowledge = async (id: string) => {
    setAckingId(id);
    setErrorId(null);
    try {
      const updated = await api.acknowledgeDeviceEscalation(id);
      setAckingId(null);
      setConfirmId(null);
      onAcknowledged(updated);
    } catch {
      setAckingId(null);
      setErrorId(id);
    }
  };

  return (
    <div
      role="region"
      aria-label="Aviso de escalamiento"
      data-testid="devices-escalation-banner"
      className="flex flex-wrap items-start gap-3 border-b border-[var(--border)] bg-[var(--warn-bg)] px-4 py-2.5 text-[12.5px] text-[var(--warn-fg)]"
    >
      <span className="mt-0.5 rounded-[4px] border border-current px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide">
        Aviso de escalamiento
      </span>
      <div className="min-w-[220px] flex-1">
        <b>Equipos sin reporte dos días consecutivos</b>
        {escalations.map((escalation) => {
          const confirming = confirmId === escalation.id;
          const acking = ackingId === escalation.id;
          return (
            <div
              key={escalation.id}
              className="mt-1 flex flex-wrap items-center gap-2"
              data-testid={`devices-escalation-${escalation.id}`}
            >
              <span>
                <span className="font-mono font-semibold">{escalation.unit.code}</span> · IMEI{' '}
                <span className="font-mono font-semibold">{escalation.imei}</span> · líneas del{' '}
                {formatEscalationSpan(
                  escalation.previousCloseDate,
                  escalation.closeDate,
                )}{' '}
                ·{' '}
                <span className="inline-block rounded-full bg-[var(--warn-bg)] px-2 py-0.5 text-[11px] font-bold text-[var(--warn-fg)]">
                  pendiente de acuse
                </span>
              </span>
              {!canWrite ? (
                <span className="text-[11.5px]">
                  Solo el supervisor marca el aviso como atendido.
                </span>
              ) : !confirming ? (
                <button
                  type="button"
                  className="gk-focus rounded-[8px] bg-[var(--primary)] px-2.5 py-1 text-[12px] font-semibold text-[var(--primary-fg)]"
                  onClick={() => setConfirmId(escalation.id)}
                >
                  Marcar como atendido
                </button>
              ) : null}
              {canWrite && confirming && (
                <div className="w-full rounded-[8px] border border-[var(--border)] bg-[var(--card)] p-2 text-[12px] text-[var(--ink)]">
                  <p className="m-0 font-semibold">
                    ¿Marcar el aviso como atendido? Se guardarán tu usuario y la hora del acuse.
                  </p>
                  <div className="mt-1.5 flex flex-wrap gap-2">
                    <button
                      type="button"
                      className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[12px] font-semibold"
                      onClick={() => setConfirmId(null)}
                      disabled={acking}
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      className="gk-focus rounded-[8px] bg-[var(--primary)] px-2.5 py-1 text-[12px] font-semibold text-[var(--primary-fg)] disabled:opacity-60"
                      onClick={() => void acknowledge(escalation.id)}
                      disabled={acking}
                    >
                      {acking ? 'Guardando acuse…' : 'Confirmar acuse'}
                    </button>
                  </div>
                </div>
              )}
              {errorId === escalation.id && (
                <div
                  role="alert"
                  className="flex w-full flex-wrap items-center gap-2 rounded-[8px] border border-[var(--border)] bg-[var(--danger-bg)] px-2 py-1 text-[12px] text-[var(--danger-fg)]"
                >
                  <span>No se pudo marcar el aviso como atendido.</span>
                  <button
                    type="button"
                    className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2 py-0.5 text-[11.5px] font-semibold text-[var(--ink)]"
                    onClick={() => void acknowledge(escalation.id)}
                  >
                    Reintentar
                  </button>
                </div>
              )}
            </div>
          );
        })}
        <div className="mt-1 text-[11.5px]">
          Aviso solo en tablero (D-8). Sin SMS, correo ni push.
        </div>
      </div>
    </div>
  );
}

interface DailyLineCompactCardProps {
  summary: DeviceBoardSummary | null;
  loading: boolean;
  error: boolean;
  onRetry: () => void;
}

export function DailyLineCompactCard({
  summary,
  loading,
  error,
  onRetry,
}: DailyLineCompactCardProps) {
  if (!summary && loading) {
    return (
      <div
        className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-3 text-[12.5px]"
        aria-label="Línea diaria de equipos sin reporte"
        data-testid="devices-daily-line-card"
      >
        <h3 className="m-0 text-[14px] font-bold">Línea diaria de equipos sin reporte</h3>
        <p className="mt-1 mb-0 text-[var(--ink-muted)]">Cargando línea diaria…</p>
      </div>
    );
  }

  if (!summary) {
    return (
      <div
        className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-3 text-[12.5px]"
        aria-label="Línea diaria de equipos sin reporte"
        data-testid="devices-daily-line-card"
      >
        <h3 className="m-0 text-[14px] font-bold">Línea diaria de equipos sin reporte</h3>
        <div
          role="alert"
          className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-[var(--border)] bg-[var(--danger-bg)] px-2.5 py-2 text-[12px] text-[var(--danger-fg)]"
        >
          <span>No se pudo cargar la línea diaria.</span>
          <button
            type="button"
            className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2 py-0.5 text-[11.5px] font-semibold text-[var(--ink)]"
            onClick={onRetry}
          >
            Reintentar
          </button>
        </div>
      </div>
    );
  }

  const line = summary.dailyLine;
  const dateLabel = formatCloseDateLong(line.closeDate);
  const link = `/dispositivos/linea-diaria?date=${line.closeDate}`;

  return (
    <div
      className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-3 text-[12.5px]"
      aria-label="Línea diaria de equipos sin reporte"
      data-testid="devices-daily-line-card"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="m-0 text-[14px] font-bold">Línea diaria de equipos sin reporte</h3>
          <p className="mt-0.5 mb-0 text-[12px] text-[var(--ink-muted)]">
            {dateLabel} · Cierre {line.closeTime} · {line.timezone} ·{' '}
            {line.state === 'generada' ? `${line.itemCount} equipos` : 'sin línea'}
          </p>
        </div>
        {line.state === 'generada' && (
          <span className="inline-block rounded-full bg-[var(--muted)] px-2 py-0.5 text-[11px] font-bold text-[var(--ink)]">
            {line.itemCount}
          </span>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-[var(--border)] bg-[var(--danger-bg)] px-2.5 py-2 text-[12px] text-[var(--danger-fg)]"
        >
          <span>No se pudo cargar la línea diaria.</span>
          <button
            type="button"
            className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2 py-0.5 text-[11.5px] font-semibold text-[var(--ink)]"
            onClick={onRetry}
          >
            Reintentar
          </button>
        </div>
      )}

      {line.state === 'no_generada' ? (
        <p className="mt-2 mb-0 text-[12px] text-[var(--ink-muted)]">
          La línea de hoy se genera con el cierre de jornada a las {line.closeTime} ({line.timezone}).
        </p>
      ) : line.empty ? (
        <p className="mt-2 mb-0 text-[12px] text-[var(--ink-muted)]">
          Sin equipos sin reporte al cierre del {dateLabel}.
        </p>
      ) : (
        <div className="mt-2 flex flex-col gap-1.5">
          {line.items.slice(0, 5).map((item) => (
            <div
              key={item.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 text-[11.5px]"
              data-testid={`monitor-daily-line-row-${item.deviceId}`}
            >
              <span>
                <span className="font-mono font-semibold">{item.unit.code}</span> ·{' '}
                <span className="font-mono">{item.imei}</span> ·{' '}
                {item.neverReported || !item.lastSeenAt
                  ? 'Nunca reportó · Sin conexión previa'
                  : `${formatDeviceDate(item.lastSeenAt, summary.timezone)} · ${formatLineAge(item.lastSeenAgeSeconds)}`}
              </span>
              {item.escalated && (
                <span className="inline-block rounded-full bg-[var(--warn-bg)] px-2 py-0.5 text-[10.5px] font-bold text-[var(--warn-fg)]">
                  escalado
                </span>
              )}
            </div>
          ))}
          {line.items.length > 5 && (
            <Link
              to={link}
              className="gk-focus text-[11.5px] font-semibold text-[var(--primary)] underline"
            >
              Ver todos ({line.itemCount})
            </Link>
          )}
        </div>
      )}

      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11.5px] text-[var(--ink-muted)]">
          Fotografía del cierre · no se recalcula al abrir.
        </span>
        <Link
          to={link}
          className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[12px] font-semibold text-[var(--ink)]"
        >
          Ver línea completa
        </Link>
      </div>
    </div>
  );
}
