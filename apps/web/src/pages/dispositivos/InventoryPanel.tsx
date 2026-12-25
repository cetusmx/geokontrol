import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import type {
  DeviceDetail,
  DeviceInventoryItem,
  DeviceListQuery,
  DeviceVerificationStatus,
  FuelUnitOption,
} from '@geokontrol/core';
import { ApiError, api } from '../../lib/api.js';
import { BatchIntakePanel } from './BatchIntakePanel.js';
import { DeviceHealthDrawer } from './DeviceHealthDrawer.js';
import {
  DEVICES_HEALTH_REFRESH_MS,
  deviceModelValue,
  formatAge,
  formatDeviceDate,
  formatDeviceTimestamp,
  formatUnitLabel,
  traccarSyncLabel,
  traccarSyncStatus,
  traccarSyncTone,
  verificationLabel,
  verificationTone,
} from './format.js';

interface InventoryPanelProps {
  canWrite: boolean;
}

interface Banner {
  tone: 'ok' | 'danger' | 'warn';
  text: string;
}

interface FilterDraft {
  search: string;
  unitId: string;
  link: '' | 'con_unidad' | 'refaccion';
  verification: '' | DeviceVerificationStatus;
  status: '' | 'activo' | 'inactivo';
}

const EMPTY_FILTERS: FilterDraft = {
  search: '',
  unitId: '',
  link: '',
  verification: '',
  status: '',
};

function toQuery(filters: FilterDraft): DeviceListQuery {
  const query: DeviceListQuery = {};
  const search = filters.search.trim();
  if (search) query.search = search;
  if (filters.unitId) query.unitId = filters.unitId;
  if (filters.link) query.link = filters.link;
  if (filters.verification) query.verification = filters.verification;
  if (filters.status) query.status = filters.status;
  return query;
}

function pillClass(tone: 'ok' | 'warn' | 'danger' | 'neutral'): string {
  if (tone === 'ok') return 'bg-[var(--ok-bg)] text-[var(--ok-fg)]';
  if (tone === 'warn') return 'bg-[var(--warn-bg)] text-[var(--warn-fg)]';
  if (tone === 'danger') return 'bg-[var(--danger-bg)] text-[var(--danger-fg)]';
  return 'bg-[var(--muted)] text-[var(--ink)]';
}

function simTone(status: string): 'ok' | 'warn' | 'danger' {
  if (status === 'activa') return 'ok';
  if (status === 'sin_datos') return 'warn';
  return 'danger';
}

export function InventoryPanel({ canWrite }: InventoryPanelProps) {
  const [searchParams, setSearchParams] = useSearchParams();
  const [items, setItems] = useState<DeviceInventoryItem[] | null>(null);
  const [allItems, setAllItems] = useState<DeviceInventoryItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [units, setUnits] = useState<FuelUnitOption[]>([]);
  const [filters, setFilters] = useState<FilterDraft>(EMPTY_FILTERS);
  const [appliedFilters, setAppliedFilters] = useState<FilterDraft>(EMPTY_FILTERS);
  const [batchOpen, setBatchOpen] = useState(false);
  const [banner, setBanner] = useState<Banner | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(
    () => searchParams.get('device'),
  );
  const [detail, setDetail] = useState<DeviceDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const loadSeqRef = useRef(0);
  const detailSeqRef = useRef(0);
  const refreshInFlightRef = useRef(false);
  const selectedIdRef = useRef<string | null>(selectedId);
  const appliedFiltersRef = useRef<FilterDraft>(appliedFilters);
  const lastUpdatedAtRef = useRef<string | null>(lastUpdatedAt);

  useEffect(() => {
    selectedIdRef.current = selectedId;
  }, [selectedId]);
  useEffect(() => {
    appliedFiltersRef.current = appliedFilters;
  }, [appliedFilters]);
  useEffect(() => {
    lastUpdatedAtRef.current = lastUpdatedAt;
  }, [lastUpdatedAt]);

  const loadInventory = useCallback(async (nextFilters: FilterDraft) => {
    const seq = loadSeqRef.current + 1;
    loadSeqRef.current = seq;
    setLoading(true);
    setRefreshing(false);
    setLoadError(false);
    setRefreshError(null);
    try {
      const query = toQuery(nextFilters);
      const filtered = Object.keys(query).length > 0;
      const [response, allResponse] = await Promise.all([
        api.listDevices(query),
        filtered ? api.listDevices({}) : Promise.resolve(null),
      ]);
      if (seq !== loadSeqRef.current) return;
      setItems(response.items);
      setTotal(response.total);
      if (allResponse) {
        setAllItems(allResponse.items);
      } else {
        setAllItems(response.items);
      }
      setLastUpdatedAt(response.serverTime);
      lastUpdatedAtRef.current = response.serverTime;
      setLoadError(false);
      setRefreshError(null);
    } catch {
      if (seq !== loadSeqRef.current) return;
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  const refreshHealth = useCallback(async () => {
    if (refreshInFlightRef.current) return;
    refreshInFlightRef.current = true;
    const seq = loadSeqRef.current + 1;
    loadSeqRef.current = seq;
    setRefreshing(true);
    try {
      const query = toQuery(appliedFiltersRef.current);
      const filtered = Object.keys(query).length > 0;
      const [response, allResponse] = await Promise.all([
        api.listDevices(query),
        filtered ? api.listDevices({}) : Promise.resolve(null),
      ]);
      if (seq !== loadSeqRef.current) return;
      setItems(response.items);
      setTotal(response.total);
      if (allResponse) {
        setAllItems(allResponse.items);
      } else {
        setAllItems(response.items);
      }
      setLastUpdatedAt(response.serverTime);
      lastUpdatedAtRef.current = response.serverTime;
      setLoadError(false);
      setRefreshError(null);
      setLoading(false);

      const detailId = selectedIdRef.current;
      if (detailId) {
        const detailSeq = detailSeqRef.current + 1;
        detailSeqRef.current = detailSeq;
        try {
          const nextDetail = await api.getDevice(detailId);
          if (detailSeq === detailSeqRef.current && selectedIdRef.current === detailId) {
            setDetail(nextDetail);
            setDetailError(null);
          }
        } catch (err) {
          if (detailSeq !== detailSeqRef.current) return;
          if (err instanceof ApiError && err.status === 404) {
            setDetail(null);
            setDetailError('El localizador ya no está disponible.');
          } else {
            const stamp = formatDeviceTimestamp(lastUpdatedAtRef.current);
            setRefreshError(
              `No se pudo actualizar la salud; se muestra la última lectura de las ${stamp}.`,
            );
          }
        }
      }
    } catch {
      if (seq !== loadSeqRef.current) return;
      const stamp = formatDeviceTimestamp(lastUpdatedAtRef.current);
      setRefreshError(
        `No se pudo actualizar la salud; se muestra la última lectura de las ${stamp}.`,
      );
    } finally {
      refreshInFlightRef.current = false;
      setRefreshing(false);
    }
  }, []);

  // Refresco de 45 s sólo con la pestaña visible; al ocultarse pausa y al
  // volver a visible relee de inmediato. No crea un SSE nuevo (AD-80).
  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | null = null;
    const stop = () => {
      if (timer !== null) {
        clearInterval(timer);
        timer = null;
      }
    };
    const start = () => {
      stop();
      if (document.visibilityState === 'visible') {
        timer = setInterval(() => {
          if (document.visibilityState === 'visible') void refreshHealth();
        }, DEVICES_HEALTH_REFRESH_MS);
      }
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        start();
        void refreshHealth();
      } else {
        stop();
      }
    };
    start();
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      stop();
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [refreshHealth]);

  const loadUnits = useCallback(async () => {
    try {
      const res = await api.listFuelUnits();
      setUnits(res.items);
    } catch {
      setUnits([]);
    }
  }, []);

  useEffect(() => {
    void loadUnits();
    void loadInventory(EMPTY_FILTERS);
  }, [loadInventory, loadUnits]);

  const loadDetail = useCallback(async (id: string) => {
    const seq = detailSeqRef.current + 1;
    detailSeqRef.current = seq;
    setDetail(null);
    setDetailLoading(true);
    setDetailError(null);
    try {
      const response = await api.getDevice(id);
      if (seq !== detailSeqRef.current) return;
      setDetail(response);
    } catch (err) {
      if (seq !== detailSeqRef.current) return;
      setDetail(null);
      if (err instanceof ApiError && err.status === 404) {
        setDetailError('El localizador ya no está disponible.');
      } else {
        setDetailError('No se pudo cargar la salud del localizador.');
      }
    } finally {
      if (seq === detailSeqRef.current) setDetailLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      setDetailError(null);
      setDetailLoading(false);
      return;
    }
    void loadDetail(selectedId);
  }, [loadDetail, selectedId]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (selectedId) {
        setSelectedId(null);
        const next = new URLSearchParams(searchParams);
        next.delete('device');
        setSearchParams(next, { replace: true });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [searchParams, selectedId, setSearchParams]);

  const selectDevice = (id: string) => {
    setBanner(null);
    setSelectedId(id);
    const next = new URLSearchParams(searchParams);
    next.set('device', id);
    setSearchParams(next, { replace: true });
  };

  const clearSelection = () => {
    setSelectedId(null);
    setDetail(null);
    setDetailError(null);
    const next = new URLSearchParams(searchParams);
    next.delete('device');
    setSearchParams(next, { replace: true });
  };

  const applyFilters = (event?: FormEvent) => {
    event?.preventDefault();
    setAppliedFilters(filters);
    setBanner(null);
    void loadInventory(filters);
  };

  const clearFilters = () => {
    setFilters(EMPTY_FILTERS);
    setAppliedFilters(EMPTY_FILTERS);
    setBanner(null);
    void loadInventory(EMPTY_FILTERS);
  };

  const hasActiveFilters =
    Object.values(appliedFilters).some((value) => value !== '') ||
    Object.values(filters).some((value) => value !== '');
  const hasAppliedFilters = Object.values(appliedFilters).some((value) => value !== '');

  const handleMutated = async (updated: DeviceDetail, message: string) => {
    setSelectedId(updated.id);
    setDetail(updated);
    setDetailError(null);
    const next = new URLSearchParams(searchParams);
    next.set('device', updated.id);
    setSearchParams(next, { replace: true });
    setBanner({ tone: 'ok', text: message });
    await loadInventory(appliedFilters);
  };

  const handleDetailRetry = () => {
    if (selectedId) void loadDetail(selectedId);
  };

  const unitOptions = useMemo(
    () =>
      units.map((unit) => ({
        ...unit,
        label: unit.isActive
          ? unit.plate
            ? `${unit.code} · ${unit.plate}`
            : unit.code
          : `${unit.plate ? `${unit.code} · ${unit.plate}` : unit.code} · inactiva`,
      })),
    [units],
  );

  return (
    <div className="flex flex-col gap-3">
      {banner && (
        <div
          role={banner.tone === 'danger' ? 'alert' : 'status'}
          className={`rounded-[8px] border border-[var(--border)] px-3 py-2 text-[13px] ${
            banner.tone === 'ok'
              ? 'bg-[var(--ok-bg)] text-[var(--ok-fg)]'
              : banner.tone === 'warn'
                ? 'bg-[var(--warn-bg)] text-[var(--warn-fg)]'
                : 'bg-[var(--danger-bg)] text-[var(--danger-fg)]'
          }`}
        >
          {banner.text}
        </div>
      )}

      {batchOpen && canWrite && (
        <BatchIntakePanel
          units={units}
          onClose={() => setBatchOpen(false)}
          onCompleted={async () => {
            await loadInventory(appliedFilters);
          }}
        />
      )}

      <section
        className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-4"
        aria-label="Inventario de localizadores"
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="m-0 text-[17px] font-bold">Localizadores</h2>
            <p className="mt-0.5 mb-0 text-[12.5px] text-[var(--ink-muted)]">
              {items === null ? 'Cargando localizadores…' : `${total} ${total === 1 ? 'localizador' : 'localizadores'}`}
            </p>
            {lastUpdatedAt && (
              <p className="tnum mt-0.5 mb-0 text-[11.5px] text-[var(--ink-muted)]">
                Actualizado {formatDeviceTimestamp(lastUpdatedAt)} · refresco cada 45 s mientras la pestaña está visible
                {refreshing ? ' · Actualizando salud…' : ''}
              </p>
            )}
          </div>
          {canWrite && (items === null || items.length > 0) && (
            <button
              type="button"
              className="gk-focus rounded-[8px] bg-[var(--primary)] px-3 py-1.5 text-[13px] font-semibold text-[var(--primary-fg)]"
              onClick={() => {
                setBanner(null);
                setBatchOpen(true);
              }}
            >
              ＋ Alta por lote
            </button>
          )}
        </div>

        <form
          onSubmit={applyFilters}
          className="mt-3 grid gap-2 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-3 sm:grid-cols-2 lg:grid-cols-6"
          role="group"
          aria-label="Filtros de Inventario"
        >
          <label className="flex flex-col gap-1 text-[11.5px] text-[var(--ink-muted)]">
            Buscar
            <input
              aria-label="Buscar"
              value={filters.search}
              onChange={(event) => setFilters({ ...filters, search: event.target.value })}
              placeholder="IMEI o ICCID"
              className="gk-focus rounded-[6px] border border-[var(--border)] bg-[var(--card)] px-2 py-1 text-[12.5px] text-[var(--ink)]"
            />
          </label>
          <label className="flex flex-col gap-1 text-[11.5px] text-[var(--ink-muted)]">
            Unidad
            <select
              aria-label="Unidad"
              value={filters.unitId}
              onChange={(event) => setFilters({ ...filters, unitId: event.target.value })}
              className="gk-focus rounded-[6px] border border-[var(--border)] bg-[var(--card)] px-2 py-1 text-[12.5px] text-[var(--ink)]"
            >
              <option value="">Todas</option>
              {unitOptions.map((unit) => (
                <option key={unit.id} value={unit.id}>
                  {unit.label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-[11.5px] text-[var(--ink-muted)]">
            Vínculo
            <select
              aria-label="Vínculo"
              value={filters.link}
              onChange={(event) =>
                setFilters({ ...filters, link: event.target.value as FilterDraft['link'] })
              }
              className="gk-focus rounded-[6px] border border-[var(--border)] bg-[var(--card)] px-2 py-1 text-[12.5px] text-[var(--ink)]"
            >
              <option value="">Todas</option>
              <option value="con_unidad">Con unidad</option>
              <option value="refaccion">Refacción</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 text-[11.5px] text-[var(--ink-muted)]">
            Verificación
            <select
              aria-label="Verificación"
              value={filters.verification}
              onChange={(event) =>
                setFilters({
                  ...filters,
                  verification: event.target.value as FilterDraft['verification'],
                })
              }
              className="gk-focus rounded-[6px] border border-[var(--border)] bg-[var(--card)] px-2 py-1 text-[12.5px] text-[var(--ink)]"
            >
              <option value="">Todas</option>
              <option value="sin_verificar">Sin verificar</option>
              <option value="pendiente_revision">Pendiente de revisión</option>
              <option value="verificada">Verificada</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 text-[11.5px] text-[var(--ink-muted)]">
            Estado
            <select
              aria-label="Estado"
              value={filters.status}
              onChange={(event) =>
                setFilters({ ...filters, status: event.target.value as FilterDraft['status'] })
              }
              className="gk-focus rounded-[6px] border border-[var(--border)] bg-[var(--card)] px-2 py-1 text-[12.5px] text-[var(--ink)]"
            >
              <option value="">Todos</option>
              <option value="activo">Activo</option>
              <option value="inactivo">Inactivo</option>
            </select>
          </label>
          <div className="flex items-end gap-2">
            <button
              type="submit"
              className="gk-focus rounded-[8px] bg-[var(--primary)] px-2.5 py-1 text-[12.5px] font-semibold text-[var(--primary-fg)]"
            >
              Aplicar filtros
            </button>
            {hasActiveFilters && (
              <button
                type="button"
                className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[12.5px] font-semibold"
                onClick={clearFilters}
              >
                Limpiar filtros
              </button>
            )}
          </div>
        </form>

        {loadError && (
          <div
            role="alert"
            className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-[var(--border)] bg-[var(--danger-bg)] px-3 py-2 text-[13px] text-[var(--danger-fg)]"
          >
            <span>No se pudieron cargar los localizadores.</span>
            <button
              type="button"
              className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[12px] font-semibold text-[var(--ink)]"
              onClick={() => void loadInventory(appliedFilters)}
            >
              Reintentar
            </button>
          </div>
        )}

        {refreshError && (
          <div
            role="status"
            className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-[var(--border)] bg-[var(--warn-bg)] px-3 py-2 text-[13px] text-[var(--warn-fg)]"
          >
            <span>{refreshError}</span>
            <button
              type="button"
              className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[12px] font-semibold text-[var(--ink)]"
              onClick={() => void refreshHealth()}
            >
              Reintentar
            </button>
          </div>
        )}

        {loading && items === null ? (
          <div className="mt-3 space-y-2" role="status" aria-label="Cargando localizadores">
            {[0, 1, 2, 3].map((row) => (
              <div key={row} className="h-7 animate-pulse rounded-[6px] bg-[var(--muted)]" />
            ))}
            <span className="sr-only">Cargando localizadores…</span>
          </div>
        ) : items && items.length === 0 ? (
          <div className="mt-3 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-4">
            {hasAppliedFilters ? (
              <>
                <h3 className="m-0 text-[15px] font-bold">Sin resultados con estos filtros.</h3>
                <p className="mt-1 mb-2 text-[13px] text-[var(--ink-muted)]">
                  Limpia los filtros o amplía la búsqueda.
                </p>
                <button
                  type="button"
                  className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[12.5px] font-semibold"
                  onClick={clearFilters}
                >
                  Limpiar filtros
                </button>
              </>
            ) : (
              <>
                <h3 className="m-0 text-[15px] font-bold">Sin localizadores registrados.</h3>
                <p className="mt-1 mb-2 text-[13px] text-[var(--ink-muted)]">
                  Registra el primer lote de localizadores FMC130 o FMC003 MCIB0 escaneando IMEI e
                  ICCID; confirma el modelo, la variante MCIB0 y la etiqueta por fila.
                </p>
                {canWrite && (
                  <button
                    type="button"
                    className="gk-focus rounded-[8px] bg-[var(--primary)] px-3 py-1.5 text-[13px] font-semibold text-[var(--primary-fg)]"
                    onClick={() => {
                      setBanner(null);
                      setBatchOpen(true);
                    }}
                  >
                    ＋ Alta por lote
                  </button>
                )}
              </>
            )}
          </div>
        ) : items ? (
          <div className="mt-3 overflow-x-auto">
            <table
              className="w-full min-w-[1200px] border-collapse text-left text-[12px]"
              data-testid="devices-inventory-table"
              aria-label="Inventario de localizadores"
            >
              <caption className="sr-only">Localizadores registrados</caption>
              <thead>
                <tr className="border-b border-[var(--border)] text-[var(--ink-muted)]">
                  <th scope="col" className="py-2 pr-2">Localizador</th>
                  <th scope="col" className="py-2 pr-2">Traccar</th>
                  <th scope="col" className="py-2 pr-2">Unidad</th>
                  <th scope="col" className="py-2 pr-2">Última conexión</th>
                  <th scope="col" className="py-2 pr-2">Último fix válido</th>
                  <th scope="col" className="py-2 pr-2">Voltaje</th>
                  <th scope="col" className="py-2 pr-2">Ignición</th>
                  <th scope="col" className="py-2 pr-2">Velocidad</th>
                  <th scope="col" className="py-2 pr-2">Firmware</th>
                  <th scope="col" className="py-2 pr-2">SIM</th>
                  <th scope="col" className="py-2 pr-2">Verificación</th>
                  <th scope="col" className="py-2 pr-2">Estado</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => {
                  const selected = selectedId === item.id;
                  const traccarStatus = traccarSyncStatus(item.traccarSync?.status);
                  return (
                    <tr
                      key={item.id}
                      tabIndex={0}
                      aria-selected={selected}
                      data-device-id={item.id}
                      onClick={() => selectDevice(item.id)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault();
                          selectDevice(item.id);
                        }
                      }}
                      className={`cursor-pointer border-b border-[var(--border)] align-top ${
                        selected ? 'bg-[var(--muted)] outline outline-1 outline-[var(--primary)]' : ''
                      }`}
                    >
                      <td className="py-2 pr-2">
                        <div className="font-mono font-semibold">{item.imei}</div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[11px] text-[var(--ink-muted)]">
                          <span>
                            {deviceModelValue(item.model)} · {item.variant ?? 'MCIB0'}
                          </span>
                          {!item.isActive && <span>inactivo</span>}
                          {item.capture.manualException && (
                            <span className={`rounded-full px-1.5 py-0.5 font-bold ${pillClass('warn')}`}>
                              excepción manual
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-2 pr-2">
                        {traccarStatus ? (
                          <span
                            role="group"
                            aria-label={`Sincronización con Traccar: ${traccarStatus}`}
                            className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-bold ${pillClass(traccarSyncTone(traccarStatus))}`}
                          >
                            {traccarSyncLabel(traccarStatus)}
                          </span>
                        ) : (
                          <span className="text-[11px] text-[var(--ink-muted)]">sin dato</span>
                        )}
                      </td>
                      <td className="py-2 pr-2">
                        {item.unit ? (
                          <>
                            <div>{formatUnitLabel(item.unit)}</div>
                            {!item.unit.isActive && (
                              <div className="text-[11px] text-[var(--ink-muted)]">Unidad inactiva</div>
                            )}
                          </>
                        ) : (
                          <>
                            <div className="text-[var(--ink-muted)]">Refacción</div>
                            <div className="text-[11px] text-[var(--ink-muted)]">Sin unidad activa</div>
                          </>
                        )}
                      </td>
                      <td className="py-2 pr-2">
                        <div className="tnum">{formatDeviceDate(item.health.lastSeenAt)}</div>
                        {item.health.lastSeenAt && (
                          <div className="text-[11px] text-[var(--ink-muted)]">
                            {formatAge(item.health.lastSeenAgeSeconds)}
                          </div>
                        )}
                      </td>
                      <td className="py-2 pr-2">
                        <div className="tnum">{formatDeviceDate(item.health.lastFixAt)}</div>
                        {item.health.lastFixAt && (
                          <div className="text-[11px] text-[var(--ink-muted)]">
                            {formatAge(item.health.lastFixAgeSeconds)}
                          </div>
                        )}
                      </td>
                      <td className="py-2 pr-2">
                        <div className="tnum">
                          {item.health.voltageV === null
                            ? 'sin dato'
                            : `${item.health.voltageV.toFixed(1)} V`}
                        </div>
                        <div className="text-[11px] text-[var(--ink-muted)]">
                          Rango 11.5–14.5 V / 23–28 V
                        </div>
                        {item.health.voltageInRange === false && (
                          <div className="text-[11px] font-semibold text-[var(--warn-fg)]">fuera de rango</div>
                        )}
                      </td>
                      <td className="py-2 pr-2">
                        {item.health.ignition === null
                          ? 'sin dato'
                          : item.health.ignition
                            ? 'encendida'
                            : 'apagada'}
                      </td>
                      <td className="py-2 pr-2 tnum">
                        {item.health.speedKmh === null ? 'sin dato' : `${item.health.speedKmh} km/h`}
                      </td>
                      <td className="py-2 pr-2 font-mono">
                        {item.health.firmware ?? 'sin dato'}
                      </td>
                      <td className="py-2 pr-2">
                        <div className="font-mono">{item.iccid ?? 'sin dato'}</div>
                        {item.health.simStatus ? (
                          <span className={`inline-block rounded-full px-1.5 py-0.5 text-[11px] font-bold ${pillClass(simTone(item.health.simStatus))}`}>
                            {item.health.simStatus}
                          </span>
                        ) : (
                          <span className="text-[11px] text-[var(--ink-muted)]">sin dato</span>
                        )}
                      </td>
                      <td className="py-2 pr-2">
                        <span className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-bold ${pillClass(verificationTone(item.verificationStatus))}`}>
                          {verificationLabel(item.verificationStatus)}
                        </span>
                      </td>
                      <td className="py-2 pr-2">
                        <span className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-bold ${pillClass('neutral')}`}>
                          {item.isActive ? 'activo' : 'inactivo'}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : null}

        {detailError && (
          <div
            role="alert"
            className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-[var(--border)] bg-[var(--danger-bg)] px-3 py-2 text-[13px] text-[var(--danger-fg)]"
          >
            <span>{detailError}</span>
            <button
              type="button"
              className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[12px] font-semibold text-[var(--ink)]"
              onClick={handleDetailRetry}
            >
              Reintentar
            </button>
          </div>
        )}

        {detailLoading && !detail && (
          <div className="mt-3 space-y-2" role="status" aria-label="Cargando salud del localizador">
            <div className="h-6 animate-pulse rounded-[6px] bg-[var(--muted)]" />
            <div className="h-20 animate-pulse rounded-[6px] bg-[var(--muted)]" />
            <span className="sr-only">Cargando ficha del localizador…</span>
          </div>
        )}

        {detail && detail.id === selectedId && (
          <div className="mt-3">
            <DeviceHealthDrawer
              key={detail.id}
              device={detail}
              canWrite={canWrite}
              units={units}
              allDevices={allItems}
              serverTime={lastUpdatedAt}
              refreshing={refreshing}
              onRefresh={() => void refreshHealth()}
              onClose={clearSelection}
              onMutated={handleMutated}
            />
          </div>
        )}
      </section>
    </div>
  );
}
