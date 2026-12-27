import type { FormEvent } from 'react';
import {
  formatTripFolio,
  type CreateMobileDeviceResponse,
  type TripSummary,
} from '@geokontrol/core';
import { APP_TIMEZONE, formatDateTime } from '../../../lib/datetime.js';
import { QrCode } from '../QrCode.js';
import { tripOptionLabel, type PanelMode } from './shared.js';

export interface PairingPanelProps {
  issued: CreateMobileDeviceResponse | null;
  panelMode: PanelMode;
  targetAlias: string;
  alias: string;
  tripId: string;
  fieldErrors: Record<string, string>;
  tripsLoaded: boolean;
  eligibleTrips: TripSummary[];
  busy: boolean;
  onAliasChange: (value: string) => void;
  onTripChange: (value: string) => void;
  onPairingSubmit: (event: FormEvent) => void | Promise<void>;
  onReissueCurrent: () => void | Promise<void>;
  onCancelIssued: () => void;
  onCancelForm: () => void;
}

export function PairingPanel({
  issued,
  panelMode,
  targetAlias,
  alias,
  tripId,
  fieldErrors,
  tripsLoaded,
  eligibleTrips,
  busy,
  onAliasChange,
  onTripChange,
  onPairingSubmit,
  onReissueCurrent,
  onCancelIssued,
  onCancelForm,
}: PairingPanelProps) {
  return (
    <section
      aria-label="Emparejar teléfono y publicar viaje"
      className="rounded-[12px] border border-[var(--border)] border-l-4 border-l-[var(--accent)] bg-[var(--surface)] p-3"
    >
      {issued ? (
        <div aria-label="Código generado" className="flex flex-col gap-3">
          <div>
            <h2 className="m-0 text-[14px] font-bold">Código de emparejamiento generado</h2>
            <p className="mt-1 text-[12px] text-[var(--ink-muted)]">
              Alias: <strong>{issued.device.alias}</strong> · Viaje:{' '}
              <strong>
                {formatTripFolio(issued.pairingCode.tripNumber)} ·{' '}
                {issued.pairingCode.tripId}
              </strong>
              . El teléfono solo verá la hoja de ruta de ese viaje.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-4 rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-3">
            <QrCode
              value={issued.pairingCode.pairingUri}
              label={`Código QR de emparejamiento para ${formatTripFolio(issued.pairingCode.tripNumber)}`}
            />
            <div className="flex flex-col gap-1.5">
              <span className="text-[11px] font-bold uppercase tracking-wide text-[var(--ink-muted)]">
                Código de emparejamiento
              </span>
              <div className="font-mono text-[22px] font-bold tracking-[0.08em]">
                {issued.pairingCode.code}
              </div>
              <div className="flex flex-wrap gap-1.5 text-[11px] font-bold">
                <span className="rounded-full bg-[var(--warn-bg)] px-2.5 py-0.5 text-[var(--warn-fg)]">
                  pendiente de canje
                </span>
                <span className="rounded-full border border-dashed border-[var(--border)] px-2.5 py-0.5">
                  un solo uso
                </span>
                <span className="rounded-full border border-dashed border-[var(--border)] px-2.5 py-0.5">
                  vigencia corta
                </span>
              </div>
              <p className="m-0 text-[12px] text-[var(--ink-muted)]">
                <strong>
                  Vigente hasta {formatDateTime(issued.pairingCode.expiresAt)} ({APP_TIMEZONE}).
                </strong>{' '}
                Código temporal de un solo uso, de vigencia corta. Se invalida al canjearlo o al
                expirar. Un solo código activo por viaje/dispositivo. El teléfono lo captura
                escaneando el QR o escribiendo el código; no hay cuenta ni contraseña de operador.
              </p>
              <p className="m-0 text-[11.5px] text-[var(--ink-muted)]">
                El QR se acompaña siempre del código en texto para captura manual.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void onReissueCurrent()}
              className="gk-focus h-9 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3 text-[12.5px] font-semibold"
            >
              Generar código nuevo
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={onCancelIssued}
              className="gk-focus h-9 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3 text-[12.5px] font-semibold"
            >
              Cancelar
            </button>
            <span className="text-[11.5px] text-[var(--ink-muted)]">
              Al generar uno nuevo, el código anterior deja de servir. Reemitir es acción del
              supervisor.
            </span>
          </div>
        </div>
      ) : (
        <form onSubmit={(event) => void onPairingSubmit(event)} className="flex flex-col gap-3">
          <div>
            <h2 className="m-0 text-[14px] font-bold">
              {panelMode === 'reissue'
                ? targetAlias
                  ? `Publicar o re-vincular · ${targetAlias}`
                  : 'Publicar otro viaje'
                : 'Emparejar teléfono y publicar viaje'}
            </h2>
            <p className="mt-1 text-[12px] text-[var(--ink-muted)]">
              {panelMode === 'create'
                ? 'El código se emite para un solo viaje publicado (asignado o en curso). El teléfono solo verá la hoja de ruta de ese viaje; no hay cuenta ni contraseña de operador.'
                : 'Al canjear el nuevo código, la hoja visible se reemplaza sin borrar la cola local.'}
            </p>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            {panelMode === 'create' && (
              <label className="flex flex-col gap-1 text-[12.5px]">
                <span className="text-[11.5px] font-bold">
                  Alias del teléfono <span className="text-[var(--danger-fg)]">*</span>
                </span>
                <input
                  value={alias}
                  onChange={(event) => {
                    onAliasChange(event.target.value);
                  }}
                  maxLength={60}
                  aria-invalid={Boolean(fieldErrors.alias)}
                  aria-describedby={fieldErrors.alias ? 'alias-error' : 'alias-hint'}
                  className="h-9 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 text-[13px]"
                />
                <span id="alias-hint" className="text-[11px] text-[var(--ink-muted)]">
                  Etiqueta operativa editable con valor sugerido; no identifica al operador. La
                  identidad del operador sale del viaje y su corrección.
                </span>
                {fieldErrors.alias && (
                  <span id="alias-error" className="text-[11.5px] font-bold text-[var(--danger-fg)]">
                    {fieldErrors.alias}
                  </span>
                )}
              </label>
            )}
            <label className={`flex flex-col gap-1 text-[12.5px] ${panelMode === 'create' ? '' : 'md:col-span-2'}`}>
              <span className="text-[11.5px] font-bold">
                Viaje publicado <span className="text-[var(--danger-fg)]">*</span>
              </span>
              <select
                value={tripId}
                onChange={(event) => onTripChange(event.target.value)}
                disabled={tripsLoaded && eligibleTrips.length === 0}
                aria-invalid={Boolean(fieldErrors.tripId)}
                aria-describedby={fieldErrors.tripId ? 'trip-error' : 'trip-hint'}
                className="h-9 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 text-[13px]"
              >
                <option value="">
                  {tripsLoaded && eligibleTrips.length === 0
                    ? 'Sin viajes publicados (asignados o en curso).'
                    : 'Selecciona un viaje'}
                </option>
                {eligibleTrips.map((trip) => (
                  <option key={trip.id} value={trip.id}>
                    {tripOptionLabel(trip)}
                  </option>
                ))}
              </select>
              <span id="trip-hint" className="text-[11px] text-[var(--ink-muted)]">
                Solo viajes asignados o en curso. El código temporal es de un solo uso, de
                vigencia corta, y se invalida al canjear o expirar; un solo código activo por
                viaje/dispositivo.
              </span>
              {fieldErrors.tripId && (
                <span id="trip-error" className="text-[11.5px] font-bold text-[var(--danger-fg)]">
                  {fieldErrors.tripId}
                </span>
              )}
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="submit"
              disabled={busy || (tripsLoaded && eligibleTrips.length === 0)}
              className="gk-focus h-9 rounded-[8px] border border-[var(--primary)] bg-[var(--primary)] px-3 text-[12.5px] font-semibold text-[var(--primary-fg)] disabled:opacity-55"
            >
              {busy ? 'Generando…' : 'Generar código de emparejamiento'}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={onCancelForm}
              className="gk-focus h-9 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3 text-[12.5px] font-semibold"
            >
              Cancelar
            </button>
            {tripsLoaded && eligibleTrips.length === 0 && (
              <span className="text-[11.5px] text-[var(--ink-muted)]">
                Sin viajes publicados. Programa o arma un viaje en Despacho y vuelve a intentar.
              </span>
            )}
          </div>
        </form>
      )}
    </section>
  );
}
