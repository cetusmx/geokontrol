import type { AdminCatalogs } from '@geokontrol/core';
import { APP_TIMEZONE, formatLastChange } from '../../lib/datetime.js';

export type DeferredCatalogTab = 'gasolineras' | 'almacenes' | 'parametros';

export interface DeferredCatalogPanelProps {
  tab: DeferredCatalogTab;
  catalogs: AdminCatalogs | null;
  loading: boolean;
  /** La carga inicial falló: no hay datos ni valores que mostrar. */
  failed: boolean;
}

function pinLabel(lat: number, lng: number): string {
  return `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
}

function countLabel(count: number, word: string): string {
  return `${count} ${count === 1 ? word : `${word}s`}`;
}

function StatusPill({ active, feminine }: { active: boolean; feminine: boolean }) {
  return (
    <span
      className={`inline-block rounded-full px-2.5 py-0.5 text-[11.5px] font-bold ${
        active
          ? 'bg-[var(--ok-bg)] text-[var(--ok-fg)]'
          : 'border border-dashed border-[var(--border)] bg-[var(--muted)] text-[var(--ink)]'
      }`}
    >
      {active ? (feminine ? 'Activa' : 'Activo') : feminine ? 'Inactiva' : 'Inactivo'}
    </span>
  );
}

const TH_CLASS =
  'px-4 py-2.5 text-[11px] font-bold uppercase tracking-[0.04em] text-[var(--ink-muted)]';

/**
 * Pestañas diferidas de `9.1`: gasolineras y almacenes se leen con su pin y sus
 * minutos, y los parámetros con su autor y hora. Sin alta, edición ni guardado:
 * eso llega con `9.2` y `9.3` (decisión del dueño, 2026-12-11).
 */
export function DeferredCatalogPanel(props: DeferredCatalogPanelProps) {
  if (props.tab === 'parametros') {
    const settings = props.catalogs?.settings;
    return (
      <div className="rounded-[12px] border border-[var(--border)] bg-[var(--card)]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] px-4 py-2.5">
          <h3 className="m-0 text-[16px] font-bold">Parámetros del despacho</h3>
          <span className="text-[12.5px] text-[var(--ink-muted)]">
            {props.failed
              ? 'Sin datos: no se pudieron cargar.'
              : props.loading
                ? 'Cargando…'
                : 'rigen el próximo viaje que se guarde'}
          </span>
        </div>

        <div className="grid gap-3.5 p-4 sm:grid-cols-2">
          <div className="rounded-[12px] border border-[var(--border)] px-4 py-3.5">
            <h4 className="m-0 text-[15px] font-bold">Tiempo de servicio por parada</h4>
            <p className="tnum mt-0.5 mb-3 text-[12px] text-[var(--ink-muted)]">
              De 1 a 240 minutos
            </p>
            <p className="tnum m-0 font-mono text-[18px] font-semibold text-[var(--ink)]">
              {settings ? `${settings.stopServiceMinutes} min` : '—'}
            </p>
            <p className="mt-2 mb-0 text-[12px] text-[var(--ink-muted)]">
              Se suma a la ruta planeada por cada parada del viaje.
            </p>
          </div>

          <div className="rounded-[12px] border border-[var(--border)] px-4 py-3.5">
            <h4 className="m-0 text-[15px] font-bold">Plazo de la reserva del armado</h4>
            <p className="tnum mt-0.5 mb-3 text-[12px] text-[var(--ink-muted)]">
              De 1 a 240 minutos
            </p>
            <p className="tnum m-0 font-mono text-[18px] font-semibold text-[var(--ink)]">
              {settings ? `${settings.dispatchReservationMinutes} min` : '—'}
            </p>
            <p className="mt-2 mb-0 text-[12px] text-[var(--ink-muted)]">
              Un envío reservado por otro supervisor vuelve a estar libre al vencer.
            </p>
          </div>
        </div>

        <div className="border-t border-[var(--border)] px-4 py-2.5 text-[12px] text-[var(--ink-muted)]">
          Último cambio:{' '}
          {settings ? formatLastChange(settings.updatedByName, settings.updatedAt, APP_TIMEZONE) : '—'}
        </div>
      </div>
    );
  }

  const isFuel = props.tab === 'gasolineras';

  interface DeferredRow {
    id: string;
    name: string;
    lat: number;
    lng: number;
    loadingMinutes: number | null;
    isActive: boolean;
    updatedAt: string;
    updatedByName: string | null;
  }

  const rows: DeferredRow[] = isFuel
    ? (props.catalogs?.fuelStations ?? []).map((station) => ({
        ...station,
        loadingMinutes: null,
      }))
    : (props.catalogs?.warehouses ?? []).map((warehouse) => ({
        ...warehouse,
        loadingMinutes: warehouse.loadingMinutes,
      }));
  const active = rows.filter((row) => row.isActive).length;
  const inactive = rows.length - active;
  const title = isFuel ? 'Gasolineras' : 'Almacenes';
  const emptyText = isFuel ? 'Sin gasolineras en el catálogo.' : 'Sin almacenes en el catálogo.';

  return (
    <div className="rounded-[12px] border border-[var(--border)] bg-[var(--card)]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] px-4 py-2.5">
        <h3 className="m-0 text-[16px] font-bold">{title}</h3>
        <span className="tnum text-[12.5px] text-[var(--ink-muted)]">
          {props.failed
            ? 'Sin datos: no se pudieron cargar.'
            : props.loading
              ? 'Cargando…'
              : rows.length === 0
                ? `${rows.length} ${isFuel ? 'gasolineras' : 'almacenes'}`
                : `${countLabel(active, isFuel ? 'activa' : 'activo')} · ${countLabel(
                    inactive,
                    isFuel ? 'inactiva' : 'inactivo',
                  )}`}
        </span>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-[var(--border)] bg-[var(--surface)]">
              <th className={TH_CLASS}>Nombre</th>
              <th className={TH_CLASS}>Pin</th>
              {!isFuel && <th className={TH_CLASS}>Minutos de carga</th>}
              <th className={TH_CLASS}>Estado</th>
              <th className={TH_CLASS}>Último cambio</th>
            </tr>
          </thead>
          <tbody>
            {!props.loading &&
              !props.failed &&
              rows.map((row) => (
                <tr
                  key={row.id}
                  className={`border-b border-[var(--border)] text-[13px] last:border-b-0 ${
                    row.isActive ? '' : 'bg-[var(--surface)] text-[var(--ink-muted)]'
                  }`}
                >
                  <td className="px-4 py-2.5">{row.name}</td>
                  <td className="tnum px-4 py-2.5 font-mono">{pinLabel(row.lat, row.lng)}</td>
                  {!isFuel && (
                    <td className="tnum px-4 py-2.5 font-mono">{row.loadingMinutes ?? 30}</td>
                  )}
                  <td className="px-4 py-2.5">
                    <StatusPill active={row.isActive} feminine={isFuel} />
                  </td>
                  <td className="tnum px-4 py-2.5 text-[12.5px] text-[var(--ink-muted)]">
                    {formatLastChange(row.updatedByName, row.updatedAt, APP_TIMEZONE)}
                  </td>
                </tr>
              ))}
          </tbody>
        </table>

        {!props.loading && !props.failed && rows.length === 0 && (
          <div className="px-4 py-8 text-center text-[13px] text-[var(--ink-muted)]">
            {emptyText}
          </div>
        )}
      </div>
    </div>
  );
}
