import type { AdminCatalogs } from '@geokontrol/core';
import { APP_TIMEZONE, formatLastChange } from '../../lib/datetime.js';

export type DeferredCatalogTab = 'parametros';

export interface DeferredCatalogPanelProps {
  tab: DeferredCatalogTab;
  catalogs: AdminCatalogs | null;
  loading: boolean;
  /** La carga inicial falló: no hay datos ni valores que mostrar. */
  failed: boolean;
}

/**
 * Pestaña de `Parámetros del despacho`, todavía de solo lectura: su edición
 * llega con `9.3`. Gasolineras y almacenes ya son listas editables (`9.2`).
 */
export function DeferredCatalogPanel(props: DeferredCatalogPanelProps) {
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
