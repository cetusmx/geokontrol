import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  getTodayInTimezone,
  isValidCalendarDate,
  type DeviceDailyLine,
  type DeviceEscalation,
} from '@geokontrol/core';
import { api } from '../../lib/api.js';
import { APP_TIMEZONE } from '../../lib/datetime.js';
import {
  formatCloseDateLong,
  formatDeviceDate,
  formatEscalationSpan,
  formatLineAge,
  formatUnitPlain,
} from './format.js';

interface DailyLinePanelProps {
  canWrite: boolean;
}

function pillClass(tone: 'ok' | 'warn' | 'neutral'): string {
  if (tone === 'ok') return 'bg-[var(--ok-bg)] text-[var(--ok-fg)]';
  if (tone === 'warn') return 'bg-[var(--warn-bg)] text-[var(--warn-fg)]';
  return 'bg-[var(--muted)] text-[var(--ink)]';
}

function escalationLines(escalation: DeviceEscalation): string {
  return `Escalado en las líneas del ${formatEscalationSpan(
    escalation.previousCloseDate,
    escalation.closeDate,
  )}.`;
}

function noGeneratedMessage(line: DeviceDailyLine): { title: string; detail: string | null } {
  const dateLabel = formatCloseDateLong(line.closeDate);
  const closeMeta = `${line.closeTime} (${line.timezone})`;
  const scheduledAt = Date.parse(line.scheduledCloseAt);
  const pendingClose = Number.isFinite(scheduledAt) && scheduledAt > Date.now();
  const scheduleTitle = `La línea del ${dateLabel} se genera con el cierre de jornada a las ${line.closeTime} (${line.timezone}).`;
  if (!line.hasAnyLine) {
    return {
      title: pendingClose ? scheduleTitle : `No hay línea diaria para el ${dateLabel}.`,
      detail: `Aún no hay líneas diarias generadas. La primera se emite en el próximo cierre de jornada (${line.closeTime} ${line.timezone}). La línea es una fotografía por fecha y no se recalcula al abrirla.`,
    };
  }
  if (
    pendingClose &&
    (!line.latestCloseDate || line.closeDate > line.latestCloseDate)
  ) {
    return { title: scheduleTitle, detail: null };
  }
  return {
    title: `No hay línea diaria para el ${dateLabel}.`,
    detail: `La fotografía de esa fecha no existe; no se calcula al vuelo (${closeMeta}).`,
  };
}

export function DailyLinePanel({ canWrite }: DailyLinePanelProps) {
  const [searchParams, setSearchParams] = useSearchParams();
  const dateParam = searchParams.get('date');
  const [dateInput, setDateInput] = useState(dateParam ?? '');
  const [line, setLine] = useState<DeviceDailyLine | null>(null);
  const [escalations, setEscalations] = useState<DeviceEscalation[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [dateError, setDateError] = useState<string | null>(null);
  const [escalationsLoading, setEscalationsLoading] = useState(true);
  const [escalationsError, setEscalationsError] = useState(false);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [ackingId, setAckingId] = useState<string | null>(null);
  const [ackErrorId, setAckErrorId] = useState<string | null>(null);
  const [ackBanner, setAckBanner] = useState<string | null>(null);
  const loadSeqRef = useRef(0);
  const escalationsSeqRef = useRef(0);
  const lastDateQueryRef = useRef<string | undefined>(dateParam ?? undefined);

  const loadEscalations = useCallback(async () => {
    const seq = escalationsSeqRef.current + 1;
    escalationsSeqRef.current = seq;
    setEscalationsLoading(true);
    try {
      const response = await api.listDeviceEscalations({ status: 'todos' });
      if (seq !== escalationsSeqRef.current) return;
      setEscalations(response.items);
      setEscalationsError(false);
    } catch {
      if (seq !== escalationsSeqRef.current) return;
      setEscalationsError(true);
    } finally {
      if (seq === escalationsSeqRef.current) setEscalationsLoading(false);
    }
  }, []);

  const loadLine = useCallback(async (date?: string) => {
    const seq = loadSeqRef.current + 1;
    loadSeqRef.current = seq;
    lastDateQueryRef.current = date;
    setLoading(true);
    setLoadError(false);
    try {
      const response = await api.getDeviceDailyLine(date ? { date } : {});
      if (seq !== loadSeqRef.current) return;
      setLine(response);
      if (!date) setDateInput(response.closeDate);
      setLoading(false);
    } catch {
      if (seq !== loadSeqRef.current) return;
      setLoadError(true);
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setDateInput(dateParam ?? '');
    setDateError(null);
    setLine(null);
    void loadLine(dateParam ?? undefined);
    void loadEscalations();
  }, [dateParam, loadEscalations, loadLine]);

  const currentTimezone = line?.timezone ?? APP_TIMEZONE;
  const todayForInput = getTodayInTimezone(currentTimezone);

  const handleDateChange = (value: string) => {
    if (value) {
      if (!isValidCalendarDate(value)) {
        setDateError('La fecha seleccionada no es válida.');
        return;
      }
      if (value > todayForInput) {
        setDateError('La fecha de cierre no puede ser futura.');
        return;
      }
    }
    setDateError(null);
    setDateInput(value);
    const next = new URLSearchParams(searchParams);
    if (value) next.set('date', value);
    else next.delete('date');
    setSearchParams(next);
  };

  const confirmAck = async (id: string) => {
    setAckingId(id);
    setAckErrorId(null);
    setAckBanner(null);
    try {
      const updated = await api.acknowledgeDeviceEscalation(id);
      // Invalida una lectura de avisos iniciada antes del acuse.
      escalationsSeqRef.current += 1;
      setEscalationsLoading(false);
      setEscalations((current) =>
        current.map((entry) => (entry.id === id ? updated : entry)),
      );
      setConfirmId(null);
      setAckingId(null);
      const stamp = formatDeviceDate(updated.acknowledgedAt, currentTimezone);
      setAckBanner(
        `Aviso marcado como atendido por ${updated.acknowledgedBy?.fullName ?? ''} · ${stamp}. Si el equipo sigue sin reporte al día siguiente se generará un aviso nuevo.`,
      );
    } catch {
      setAckingId(null);
      setAckErrorId(id);
    }
  };

  const closeTimeMeta = line
    ? `Cierre de jornada: ${line.closeTime} · ${line.timezone}`
    : 'Cierre de jornada: —';
  const pendingCount = escalations.filter((item) => item.status === 'pendiente').length;

  if (loading && !line) {
    return (
      <section
        className="rounded-[12px] border border-[var(--border)] bg-[var(--card)]"
        data-testid="daily-line-panel"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-4 py-3">
          <h2 className="m-0 text-[16px] font-bold">Línea diaria de equipos sin reporte</h2>
          <span className="text-[12.5px] text-[var(--ink-muted)]">—</span>
        </div>
        <div
          role="status"
          aria-label="Cargando línea diaria"
          className="space-y-2 px-4 py-4"
        >
          <div className="h-3 w-2/5 animate-pulse rounded bg-[var(--muted)]" />
          <div className="h-3 animate-pulse rounded bg-[var(--muted)]" />
          <div className="h-3 animate-pulse rounded bg-[var(--muted)]" />
          <div className="h-3 animate-pulse rounded bg-[var(--muted)]" />
          <span className="sr-only">Cargando línea diaria…</span>
        </div>
      </section>
    );
  }

  if (loadError && !line) {
    return (
      <section
        className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] px-4 py-4"
        data-testid="daily-line-panel"
      >
        <h2 className="m-0 text-[16px] font-bold">Línea diaria de equipos sin reporte</h2>
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <label className="flex min-w-[160px] flex-col gap-1 text-[11px] font-bold uppercase tracking-wide text-[var(--ink-muted)]">
            Fecha de cierre
            <input
              type="date"
              aria-label="Fecha de cierre"
              aria-invalid={dateError ? true : undefined}
              max={todayForInput}
              value={dateInput}
              onChange={(event) => handleDateChange(event.target.value)}
              className="gk-focus mono min-h-[34px] rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2 text-[12.5px] text-[var(--ink)]"
            />
          </label>
          {dateError && (
            <span role="alert" className="text-[12px] font-semibold text-[var(--danger-fg)]">
              {dateError}
            </span>
          )}
        </div>
        <div
          role="alert"
          className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-[var(--border)] bg-[var(--danger-bg)] px-3 py-2 text-[13px] text-[var(--danger-fg)]"
        >
          <span>
            <b>No se pudo cargar la línea diaria.</b> Revisa la conexión e inténtalo de nuevo; no
            se recalcula la fotografía.
          </span>
          <button
            type="button"
            className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[12px] font-semibold text-[var(--ink)]"
            onClick={() => void loadLine(lastDateQueryRef.current)}
          >
            Reintentar
          </button>
        </div>
      </section>
    );
  }

  if (!line) return null;

  const generatedEmpty = line.state === 'generada' && line.empty;
  const generatedWithItems = line.state === 'generada' && !line.empty;
  const notGenerated = line.state === 'no_generada';
  const notGeneratedText = notGenerated ? noGeneratedMessage(line) : null;

  return (
    <div className="flex flex-col gap-3">
      <section
        className="rounded-[12px] border border-[var(--border)] bg-[var(--card)]"
        data-testid="daily-line-panel"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-4 py-3">
          <h2 className="m-0 text-[16px] font-bold">Línea diaria de equipos sin reporte</h2>
          <span className="text-[12.5px] tabular-nums text-[var(--ink-muted)]">
            {generatedWithItems
              ? `${line.itemCount} equipos sin reporte`
              : generatedEmpty
                ? '0 equipos sin reporte'
                : '—'}
          </span>
        </div>

        <div className="flex flex-wrap items-end gap-3 border-b border-[var(--border)] px-4 py-3">
          <label className="flex min-w-[160px] flex-col gap-1 text-[11px] font-bold uppercase tracking-wide text-[var(--ink-muted)]">
            Fecha de cierre
            <input
              type="date"
              aria-label="Fecha de cierre"
              aria-invalid={dateError ? true : undefined}
              max={todayForInput}
              value={dateInput}
              onChange={(event) => handleDateChange(event.target.value)}
              className="gk-focus mono min-h-[34px] rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2 text-[12.5px] text-[var(--ink)]"
            />
          </label>
          <span className="text-[12.5px] tabular-nums text-[var(--ink-muted)]">{closeTimeMeta}</span>
          <span className="ml-auto max-w-[52ch] text-[11.5px] leading-snug text-[var(--ink-muted)]">
            Fotografía del cierre · no se recalcula al abrir. Un punto atrasado posterior no
            reescribe esta línea.
          </span>
          {dateError && (
            <span
              role="alert"
              className="w-full text-[12px] font-semibold text-[var(--danger-fg)]"
            >
              {dateError}
            </span>
          )}
        </div>

        {loadError && (
          <div
            role="alert"
            className="mx-4 mt-3 flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-[var(--border)] bg-[var(--danger-bg)] px-3 py-2 text-[13px] text-[var(--danger-fg)]"
          >
            <span>No se pudo cargar la línea diaria.</span>
            <button
              type="button"
              className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[12px] font-semibold text-[var(--ink)]"
              onClick={() => void loadLine(lastDateQueryRef.current)}
            >
              Reintentar
            </button>
          </div>
        )}

        {notGenerated && notGeneratedText && (
          <div className="px-4 py-8 text-center" data-testid="daily-line-not-generated">
            <div className="text-[14px] font-bold">{notGeneratedText.title}</div>
            {notGeneratedText.detail && (
              <div className="mx-auto mt-1 max-w-[68ch] text-[12.5px] text-[var(--ink-muted)]">
                {notGeneratedText.detail}
              </div>
            )}
          </div>
        )}

        {generatedEmpty && (
          <div className="px-4 py-8 text-center" data-testid="daily-line-empty">
            <div className="text-[14px] font-bold">
              Sin equipos sin reporte al cierre del {formatCloseDateLong(line.closeDate)}.
            </div>
            <div className="mx-auto mt-1 max-w-[68ch] text-[12.5px] text-[var(--ink-muted)]">
              La línea está vacía porque todos los localizadores activos de unidades activas
              registraron al menos un punto aceptado en las 24 horas previas al cierre. Una línea
              vacía es información, no ausencia de dato.
            </div>
          </div>
        )}

        {generatedWithItems && (
          <div className="overflow-x-auto">
            <table
              className="w-full border-collapse text-left text-[12.5px]"
              aria-label="Línea diaria de equipos sin reporte"
              data-testid="daily-line-items"
            >
              <thead>
                <tr className="border-b border-[var(--border)] bg-[var(--surface)] text-[10.5px] uppercase tracking-wide text-[var(--ink-muted)]">
                  <th scope="col" className="px-4 py-2">Unidad</th>
                  <th scope="col" className="px-4 py-2">IMEI</th>
                  <th scope="col" className="px-4 py-2">Última conexión</th>
                  <th scope="col" className="px-4 py-2">Antigüedad al cierre</th>
                  <th scope="col" className="px-4 py-2">Escalamiento</th>
                </tr>
              </thead>
              <tbody>
                {line.items.map((item) => (
                  <tr
                    key={item.id}
                    className="border-b border-[var(--border)] last:border-b-0"
                    data-testid={`daily-line-item-${item.deviceId}`}
                  >
                    <td className="px-4 py-2">
                      {item.unit.isActive ? (
                        <span>
                          <span className="font-mono font-semibold">{item.unit.code}</span>
                          {item.unit.plate ? ` · ${item.unit.plate}` : ''}
                        </span>
                      ) : (
                        <span>
                          <span className="text-[var(--ink-muted)]">Unidad inactiva</span>
                          <span className="block text-[10.5px] text-[var(--ink-muted)]">
                            {formatUnitPlain(item.unit)}
                          </span>
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2 font-mono text-[12px] font-semibold">{item.imei}</td>
                    <td className="px-4 py-2 tabular-nums">
                      {item.neverReported || !item.lastSeenAt
                        ? 'Nunca reportó'
                        : formatDeviceDate(item.lastSeenAt, line.timezone)}
                    </td>
                    <td className="px-4 py-2 tabular-nums">
                      {item.neverReported
                        ? 'Sin conexión previa'
                        : formatLineAge(item.lastSeenAgeSeconds)}
                    </td>
                    <td className="px-4 py-2">
                      {item.escalated ? (
                        <span
                          className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-bold ${pillClass('warn')}`}
                        >
                          escalado
                        </span>
                      ) : (
                        <span className="text-[var(--ink-muted)]">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {(generatedWithItems || generatedEmpty) && (
          <div className="border-t border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 text-[12px] leading-snug text-[var(--ink-muted)]">
            Incluye localizadores activos de unidades activas sin punto aceptado en las 24 horas
            previas al cierre; un equipo nunca reportado también aparece. Las refacciones sin
            unidad activa quedan fuera de la línea y de KR-3.1.
          </div>
        )}
      </section>

      <section
        className="rounded-[12px] border border-[var(--border)] bg-[var(--card)]"
        aria-label="Avisos de escalamiento"
        data-testid="escalation-list"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-4 py-3">
          <h3 className="m-0 text-[15px] font-bold">Avisos de escalamiento</h3>
          <span className="text-[12.5px] tabular-nums text-[var(--ink-muted)]">
            {escalationsLoading && escalations.length === 0
              ? 'Cargando avisos…'
              : escalationsError && escalations.length === 0
                ? '—'
                : pendingCount > 0
                  ? `${pendingCount} pendiente${pendingCount === 1 ? '' : 's'} de acuse`
                  : 'Sin escalamientos abiertos'}
          </span>
        </div>

        {escalationsError && (
          <div
            role="alert"
            className="mx-4 mt-3 flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-[var(--border)] bg-[var(--danger-bg)] px-3 py-2 text-[13px] text-[var(--danger-fg)]"
          >
            <span>No se pudieron cargar los avisos de escalamiento.</span>
            <button
              type="button"
              className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[12px] font-semibold text-[var(--ink)]"
              onClick={() => void loadEscalations()}
            >
              Reintentar
            </button>
          </div>
        )}

        {ackBanner && (
          <div
            role="status"
            className="mx-4 mt-3 rounded-[8px] border border-[var(--border)] bg-[var(--ok-bg)] px-3 py-2 text-[12.5px] text-[var(--ok-fg)]"
          >
            {ackBanner}
          </div>
        )}

        {ackErrorId && (
          <div
            role="alert"
            className="mx-4 mt-3 flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-[var(--border)] bg-[var(--danger-bg)] px-3 py-2 text-[13px] text-[var(--danger-fg)]"
          >
            <span>No se pudo marcar el aviso como atendido.</span>
            <button
              type="button"
              className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[12px] font-semibold text-[var(--ink)]"
              onClick={() => void confirmAck(ackErrorId)}
            >
              Reintentar
            </button>
          </div>
        )}

        <div className="px-4 py-3">
          {escalationsLoading && escalations.length === 0 ? (
            <p className="m-0 text-[13px] text-[var(--ink-muted)]">Cargando avisos…</p>
          ) : escalations.length === 0 ? (
            escalationsError ? null : (
              <p className="m-0 text-[13px] text-[var(--ink-muted)]">
                Sin escalamientos abiertos.
              </p>
            )
          ) : (
            <div className="flex flex-col gap-2">
              {escalations.map((escalation) => {
                const pending = escalation.status === 'pendiente';
                const confirming = confirmId === escalation.id;
                const acking = ackingId === escalation.id;
                return (
                  <div
                    key={escalation.id}
                    className={`rounded-[8px] border p-3 text-[12.5px] ${
                      pending
                        ? 'border-[var(--warn-fg)] bg-[var(--warn-bg)] text-[var(--warn-fg)]'
                        : 'border-[var(--ok-fg)] bg-[var(--ok-bg)] text-[var(--ok-fg)]'
                    }`}
                    data-testid={`escalation-item-${escalation.id}`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <b>
                          <span className="font-mono">{escalation.unit.code}</span>
                          {escalation.unit.plate ? ` · ${escalation.unit.plate}` : ''} ·{' '}
                          <span className="font-mono">{escalation.imei}</span>
                        </b>
                        <div>{escalationLines(escalation)}</div>
                        <div className="mt-1 flex flex-wrap items-center gap-2">
                          <span
                            className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-bold ${
                              pending
                                ? pillClass('warn')
                                : pillClass('ok')
                            }`}
                          >
                            {pending ? 'pendiente de acuse' : 'atendido'}
                          </span>
                          {!pending && escalation.acknowledgedBy && (
                            <span>
                              Atendido por {escalation.acknowledgedBy.fullName} ·{' '}
                              {formatDeviceDate(escalation.acknowledgedAt, line.timezone)}
                            </span>
                          )}
                        </div>
                      </div>
                      {!canWrite ? (
                        <span className="max-w-[38ch] text-[11.5px] leading-snug">
                          Solo el supervisor marca el aviso como atendido; el aviso es de solo
                          lectura.
                        </span>
                      ) : pending && !confirming ? (
                        <button
                          type="button"
                          className="gk-focus rounded-[8px] bg-[var(--primary)] px-2.5 py-1 text-[12px] font-semibold text-[var(--primary-fg)]"
                          onClick={() => setConfirmId(escalation.id)}
                        >
                          Marcar como atendido
                        </button>
                      ) : null}
                    </div>

                    {canWrite && pending && confirming && (
                      <div className="mt-2 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-2.5 text-[12px] text-[var(--ink)]">
                        <p className="m-0 font-semibold">
                          ¿Marcar el aviso como atendido? Se guardarán tu usuario y la hora del
                          acuse.
                        </p>
                        <div className="mt-2 flex flex-wrap gap-2">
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
                            onClick={() => void confirmAck(escalation.id)}
                            disabled={acking}
                          >
                            {acking ? 'Guardando acuse…' : 'Confirmar acuse'}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
