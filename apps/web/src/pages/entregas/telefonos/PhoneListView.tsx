import type {
  MobileDeviceListResponse,
  MobileDeviceStatus,
  MobileDeviceSummary,
} from '@geokontrol/core';
import { formatDateTime } from '../../../lib/datetime.js';
import {
  STATUS_LABELS,
  statusPillClass,
  tripLabel,
} from './shared.js';

export interface PhoneListViewProps {
  list: MobileDeviceListResponse | null;
  loading: boolean;
  loadError: string | null;
  selectedId: string | null;
  statusFilter: MobileDeviceStatus | '';
  search: string;
  onStatusFilterChange: (value: MobileDeviceStatus | '') => void;
  onSearchChange: (value: string) => void;
  onRefresh: () => void;
  onSelectDevice: (id: string | null) => void;
  onOpenReissue: (
    device: MobileDeviceSummary,
    mode: 'revalidate' | 'other',
  ) => void;
  onRequestRevoke: (device: MobileDeviceSummary) => void;
  onRequestPublishOther: (device: MobileDeviceSummary) => void;
}

export function PhoneListView({
  list,
  loading,
  loadError,
  selectedId,
  statusFilter,
  search,
  onStatusFilterChange,
  onSearchChange,
  onRefresh,
  onSelectDevice,
  onOpenReissue,
  onRequestRevoke,
  onRequestPublishOther,
}: PhoneListViewProps) {
  return (
    <section
      aria-label="Teléfonos de campo"
      className="overflow-hidden rounded-[12px] border border-[var(--border)] bg-[var(--card)]"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] px-3 py-2.5">
        <div>
          <h2 className="m-0 text-[15px] font-bold">Teléfonos de campo</h2>
          <p className="m-0 mt-1 text-[11.5px] text-[var(--ink-muted)]">
            Los teléfonos de campo no son localizadores de Dispositivos. El alias es una etiqueta
            operativa y no identifica al operador.
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1 text-[11.5px]">
            <span className="font-bold">Estado</span>
            <select
              aria-label="Filtrar por estado"
              value={statusFilter}
              onChange={(event) => onStatusFilterChange(event.target.value as MobileDeviceStatus | '')}
              className="h-9 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2 text-[12.5px]"
            >
              <option value="">Todos</option>
              <option value="vinculado">vinculado</option>
              <option value="pendiente_canje">pendiente de canje</option>
              <option value="revocado">revocado</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 text-[11.5px]">
            <span className="font-bold">Buscar</span>
            <input
              aria-label="Buscar teléfono"
              value={search}
              onChange={(event) => onSearchChange(event.target.value)}
              placeholder="Alias"
              className="h-9 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2 text-[12.5px]"
            />
          </label>
          <button
            type="button"
            onClick={onRefresh}
            className="gk-focus h-9 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3 text-[12.5px] font-semibold"
          >
            Actualizar
          </button>
        </div>
      </div>

      {loading && !list ? (
        <div role="status" className="p-5 text-[13px] text-[var(--ink-muted)]">
          Cargando teléfonos…
        </div>
      ) : loadError ? (
        <div role="alert" className="flex flex-col items-start gap-2 p-5">
          <div className="rounded-[8px] border border-[var(--danger-fg)] bg-[var(--danger-bg)] px-3 py-2 text-[12.5px] text-[var(--danger-fg)]">
            {loadError}
          </div>
          <button
            type="button"
            onClick={onRefresh}
            className="gk-focus h-9 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3 text-[12.5px] font-semibold"
          >
            Reintentar
          </button>
        </div>
      ) : !list || list.items.length === 0 ? (
        <div className="p-7 text-center">
          <div className="text-[14px] font-bold">
            {list && list.counts.total > 0
              ? 'Sin resultados con estos filtros.'
              : 'Sin teléfonos emparejados.'}
          </div>
          <div className="mx-auto mt-1 max-w-[60ch] text-[12.5px] text-[var(--ink-muted)]">
            {list && list.counts.total > 0
              ? 'Limpia los filtros o amplía la búsqueda.'
              : 'Genera un código temporal de un solo uso para vincular el primer teléfono a un viaje publicado.'}
          </div>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table aria-label="Teléfonos de campo emparejados" className="w-full border-collapse">
            <thead>
              <tr className="border-b border-[var(--border)] bg-[var(--surface)] text-left text-[11px] font-bold uppercase tracking-wide text-[var(--ink-muted)]">
                <th scope="col" className="px-3 py-2">Teléfono</th>
                <th scope="col" className="px-3 py-2">Estado</th>
                <th scope="col" className="px-3 py-2">Viaje publicado</th>
                <th scope="col" className="px-3 py-2">Último contacto / sincronización</th>
                <th scope="col" className="px-3 py-2">Cola pendiente · último conteo conocido</th>
                <th scope="col" className="px-3 py-2">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {list.items.map((device) => {
                const selected = device.id === selectedId;
                const revoked = device.status === 'revocado';
                return (
                  <tr
                    key={device.id}
                    className={`border-b border-[var(--border)] align-top text-[12.5px] ${
                      selected ? 'bg-[var(--muted)]' : ''
                    }`}
                  >
                    <td className="px-3 py-2">
                      <button
                        type="button"
                        onClick={() => onSelectDevice(device.id)}
                        className="gk-focus text-left font-bold underline-offset-2 hover:underline"
                      >
                        {device.alias}
                      </button>
                      <span className="block text-[11px] text-[var(--ink-muted)]">
                        {device.deviceModel || 'sin dato'}
                        {device.appVersion ? ` · app ${device.appVersion} (${device.appBuild ?? 0})` : ''}{' '}
                        · alias operativo (no identifica al operador)
                      </span>
                      {device.updateRequired && (
                        <span className="mt-1 inline-block rounded-full bg-[var(--warn-bg)] px-2 py-0.5 text-[10.5px] font-bold text-[var(--warn-fg)]">
                          actualización requerida
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      <span
                        className={`inline-block rounded-full px-2.5 py-0.5 text-[11px] font-bold ${statusPillClass(device.status)}`}
                      >
                        {STATUS_LABELS[device.status]}
                      </span>
                      {device.activeCode && (
                        <span className="mt-1 block text-[11px] text-[var(--ink-muted)]">
                          Código {device.activeCode.expired ? 'expirado' : 'vigente'} hasta{' '}
                          {formatDateTime(device.activeCode.expiresAt)}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      {device.publishedTrip ? (
                        <span className="inline-block rounded-full bg-[var(--muted)] px-2.5 py-0.5 text-[11px] font-bold">
                          {tripLabel(device)}
                        </span>
                      ) : (
                        <span className="text-[var(--ink-muted)]">Sin viaje publicado</span>
                      )}
                    </td>
                    <td className="px-3 py-2 tabular-nums">
                      {formatDateTime(device.lastContactAt)}
                      <span className="block text-[11px] text-[var(--ink-muted)]">
                        Última sincronización: {formatDateTime(device.lastSyncAt)}
                      </span>
                    </td>
                    <td className="px-3 py-2">
                      {device.lastQueue ? (
                        <>
                          <span className="inline-block rounded-full bg-[var(--warn-bg)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--warn-fg)]">
                            {device.lastQueue.total} elementos
                          </span>
                          <span className="mt-1 block text-[11px] text-[var(--ink-muted)]">
                            {' '}
                            Último conteo conocido: {formatDateTime(device.lastQueue.reportedAt)}
                          </span>
                        </>
                      ) : (
                        <span className="text-[var(--ink-muted)]">Sin conteo reportado</span>
                      )}
                      <span className="mt-0.5 block text-[11px] text-[var(--ink-muted)]">
                        Sin conexión no se conoce el estado actual
                      </span>
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => onSelectDevice(device.id)}
                          className="gk-focus h-8 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 text-[11.5px] font-semibold"
                        >
                          Ver detalle
                        </button>
                        {revoked ? (
                          <button
                            type="button"
                            onClick={() => onOpenReissue(device, 'revalidate')}
                            className="gk-focus h-8 rounded-[8px] border border-[var(--primary)] bg-[var(--card)] px-2.5 text-[11.5px] font-semibold"
                          >
                            Re-vincular
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onRequestRevoke(device)}
                            className="gk-focus h-8 rounded-[8px] border border-[var(--danger-fg)] bg-[var(--danger-bg)] px-2.5 text-[11.5px] font-semibold text-[var(--danger-fg)]"
                          >
                            Revocar teléfono
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onRequestPublishOther(device)}
                          className="gk-focus h-8 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 text-[11.5px] font-semibold"
                        >
                          Publicar otro viaje
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
