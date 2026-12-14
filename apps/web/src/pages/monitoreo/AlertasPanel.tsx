import React from 'react';
import type { TelemetryAlert } from '@geokontrol/core';
import { formatClock, APP_TIMEZONE } from '../../lib/datetime.js';
import { ALERT_LABELS, alertDetail, alertTone } from './alertas-detalle.js';

export function AlertasPanel({
  alerts,
  badgeAlertCount,
  alertError,
  isSupervisor,
  alertNotes,
  resolvingAlertId,
  onNoteChange,
  onResolve,
}: {
  alerts: TelemetryAlert[];
  badgeAlertCount: number;
  alertError: string | null;
  isSupervisor: boolean;
  alertNotes: Record<string, string>;
  resolvingAlertId: string | null;
  onNoteChange: (alertId: string, value: string) => void;
  onResolve: (
    alert: TelemetryAlert,
    resolution: 'atendido' | 'falso_positivo',
  ) => Promise<void> | void;
}) {
  return (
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
                {isSupervisor ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      aria-label={`Nota para ${ALERT_LABELS[alert.type]} de ${alert.unitCode}`}
                      data-testid={`alert-note-${alert.id}`}
                      value={alertNotes[alert.id] ?? ''}
                      onChange={(event) => onNoteChange(alert.id, event.target.value)}
                      placeholder="Nota (opcional)"
                      maxLength={500}
                      className="gk-focus h-8 min-w-[160px] flex-1 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2 text-[12.5px] text-[var(--ink)]"
                    />
                    <button
                      type="button"
                      data-testid={`alert-atendido-${alert.id}`}
                      onClick={() => void onResolve(alert, 'atendido')}
                      disabled={resolvingAlertId === alert.id}
                      className="gk-focus h-8 cursor-pointer rounded-[8px] bg-[var(--primary)] px-2.5 text-[12.5px] font-semibold text-[var(--primary-fg)] disabled:cursor-default disabled:opacity-60"
                    >
                      Atender
                    </button>
                    <button
                      type="button"
                      data-testid={`alert-falso-${alert.id}`}
                      onClick={() => void onResolve(alert, 'falso_positivo')}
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
  );
}
