import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ROLE_LABELS,
  addCalendarDays,
  computeAnalysisRetention,
  getTodayInTimezone,
  isValidCalendarDate,
  type AnalysisSummaryPayload,
  type AnalysisTripDetail,
  type AnalysisTripListItem,
  type AnalysisTripListResponse,
  type FuelUnitOption,
  type TripTrack,
} from '@geokontrol/core';
import { useAuth } from '../../auth/AuthContext.js';
import { ThemeToggle } from '../../components/ThemeToggle.js';
import { ApiError, api } from '../../lib/api.js';
import {
  APP_TIMEZONE,
  formatDateOnly,
  formatDateTime,
  formatShortDate,
  tripFolio,
} from './format.js';
import { TripDetailDrawer } from './TripDetailDrawer.js';
import { TripTrackMap } from './TripTrackMap.js';

type Mode = 'lista' | 'jornada';

interface FilterError {
  message: string;
  fields: Partial<Record<'unitId' | 'from' | 'to' | 'date', string>>;
}

const TABS: Array<{ id: Mode; label: string }> = [
  { id: 'lista', label: 'Lista de viajes' },
  { id: 'jornada', label: 'Por jornada' },
];

function defaultDates(): { today: string; from: string } {
  const today = getTodayInTimezone(APP_TIMEZONE);
  return { today, from: addCalendarDays(today, -6) };
}

function unitLabel(unit: FuelUnitOption): string {
  return `${unit.code}${unit.plate ? ` · ${unit.plate}` : ''}${unit.isActive ? '' : ' · inactiva'}`;
}

export function AnalisisPage() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const defaults = useMemo(() => defaultDates(), []);

  const mode: Mode = searchParams.get('modo') === 'jornada' ? 'jornada' : 'lista';
  const selectedTripId = searchParams.get('trip');

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [units, setUnits] = useState<FuelUnitOption[]>([]);
  const [items, setItems] = useState<AnalysisTripListItem[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [responseFilters, setResponseFilters] = useState<AnalysisTripListResponse['filters'] | null>(
    null,
  );
  const [retention, setRetention] = useState<AnalysisTripListResponse['retention'] | null>(null);
  const [today, setToday] = useState(defaults.today);
  const [countsTotal, setCountsTotal] = useState<number | null>(null);
  const [listLoading, setListLoading] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [listInitialized, setListInitialized] = useState(false);

  const [draftUnitId, setDraftUnitId] = useState('');
  const [draftFrom, setDraftFrom] = useState(defaults.from);
  const [draftTo, setDraftTo] = useState(defaults.today);
  const [draftDate, setDraftDate] = useState(defaults.today);
  const [filterError, setFilterError] = useState<FilterError | null>(null);
  const fromInputRef = useRef<HTMLInputElement | null>(null);

  const [detail, setDetail] = useState<AnalysisTripDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [detailNotFound, setDetailNotFound] = useState<'not_found' | 'not_past' | null>(null);

  const [track, setTrack] = useState<TripTrack | null>(null);
  const [trackLoading, setTrackLoading] = useState(false);
  const [trackError, setTrackError] = useState<string | null>(null);

  const detailSeqRef = useRef(0);
  const listSeqRef = useRef(0);
  const trackSeqRef = useRef(0);

  const activeUnitId = searchParams.get('unitId') ?? '';
  const activeFrom = searchParams.get('from') ?? defaults.from;
  const activeTo = searchParams.get('to') ?? defaults.today;
  const activeDate = searchParams.get('date') ?? defaults.today;
  const queryKey =
    mode === 'jornada'
      ? `jornada|${activeUnitId}|${activeDate}`
      : `lista|${activeUnitId}|${activeFrom}|${activeTo}`;

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    void api
      .listFuelUnits({ signal: controller.signal })
      .then((response) => {
        if (!active) return;
        const sorted = [...response.items].sort((a, b) => {
          if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
          return a.code.localeCompare(b.code);
        });
        setUnits(sorted);
      })
      .catch(() => {
        if (active) setUnits([]);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, []);

  // Sincroniza los campos editables con la URL (enlaces profundos y cambios de modo).
  useEffect(() => {
    if (mode === 'jornada') {
      setDraftUnitId(activeUnitId);
      setDraftDate(activeDate);
    } else {
      setDraftUnitId(activeUnitId);
      setDraftFrom(activeFrom);
      setDraftTo(activeTo);
    }
    setFilterError(null);
  }, [mode, activeUnitId, activeFrom, activeTo, activeDate]);

  const loadList = useCallback(
    async (
      options: {
        reset?: boolean;
        cursor?: string;
        modeArg?: Mode;
        unitIdArg?: string;
        fromArg?: string;
        toArg?: string;
        dateArg?: string;
      } = {},
    ) => {
      const reset = options.reset ?? true;
      const useMode = options.modeArg ?? mode;
      const seq = listSeqRef.current + 1;
      listSeqRef.current = seq;
      if (reset) {
        setListLoading(true);
        setListError(null);
      } else {
        setLoadingMore(true);
      }
      try {
        const response = await api.listAnalysisTrips({
          unitId: options.unitIdArg ?? (activeUnitId || undefined),
          from:
            useMode === 'lista' ? (options.fromArg ?? activeFrom) : undefined,
          to: useMode === 'lista' ? (options.toArg ?? activeTo) : undefined,
          date: useMode === 'jornada' ? (options.dateArg ?? activeDate) : undefined,
          cursor: options.cursor,
          includeCount: reset,
        });
        if (listSeqRef.current !== seq) return;
        const fallbackDate = useMode === 'jornada' ? (options.dateArg ?? activeDate) : null;
        const fallbackFrom =
          useMode === 'lista'
            ? (options.fromArg ?? activeFrom)
            : (fallbackDate ?? defaults.today);
        const fallbackTo =
          useMode === 'lista'
            ? (options.toArg ?? activeTo)
            : (fallbackDate ?? defaults.today);
        const responseToday = response.today ?? defaults.today;
        const responseRetention = response.retention ?? {
          months: 36,
          startDate: computeAnalysisRetention(new Date(), APP_TIMEZONE).startDate,
          timezone: APP_TIMEZONE,
        };
        const responseFilters =
          response.filters ?? {
            mode: useMode,
            unitId: (options.unitIdArg ?? activeUnitId) || null,
            from: fallbackFrom,
            to: fallbackTo,
            date: fallbackDate,
          };
        setItems((previous) => (reset ? response.items : [...previous, ...response.items]));
        setNextCursor(response.nextCursor ?? null);
        setResponseFilters(responseFilters);
        setRetention(responseRetention);
        setToday(responseToday);
        if (reset) {
          setCountsTotal(response.counts?.total ?? null);
        } else if (response.counts) {
          setCountsTotal(response.counts.total);
        }
        setListError(null);
      } catch (error) {
        if (listSeqRef.current !== seq) return;
        if (error instanceof ApiError && error.status === 400 && error.fields) {
          const dateFields: FilterError['fields'] = {};
          for (const key of ['unitId', 'from', 'to', 'date'] as const) {
            const values = error.fields[key];
            if (values && values.length > 0) dateFields[key] = values[0]!;
          }
          const firstMessage = Object.values(dateFields)[0];
          if (firstMessage) {
            setFilterError({ message: firstMessage, fields: dateFields });
            setListError(null);
            return;
          }
        }
        setListError('No se pudieron cargar los viajes.');
      } finally {
        if (listSeqRef.current === seq) {
          setListLoading(false);
          setLoadingMore(false);
          setListInitialized(true);
        }
      }
    },
    [mode, activeUnitId, activeFrom, activeTo, activeDate],
  );

  useEffect(() => {
    setNextCursor(null);
    setCountsTotal(null);
    setFilterError(null);
    void loadList({ reset: true });
  }, [queryKey, loadList]);

  const replaceParams = useCallback(
    (updater: (params: URLSearchParams) => void) => {
      const next = new URLSearchParams(searchParams);
      updater(next);
      setSearchParams(next);
    },
    [searchParams, setSearchParams],
  );

  const activeUnit = units.find((unit) => unit.id === activeUnitId) ?? null;
  const retentionStartDate =
    retention?.startDate ?? computeAnalysisRetention(new Date(), APP_TIMEZONE).startDate;
  const retentionMonths = retention?.months ?? 36;
  const retentionPeriodLabel =
    retentionMonths === 36 ? '3 años' : `${retentionMonths} meses`;
  const retentionMessage = `La fecha está fuera de la retención de ${retentionPeriodLabel}. Puedes consultar desde el ${retentionStartDate}.`;

  const validateDates = (
    fromValue: string,
    toValue: string,
  ): FilterError | null => {
    if (!fromValue && !toValue) return null;
    if (!fromValue || !toValue) {
      const message = 'Indica Desde y Hasta.';
      return {
        message,
        fields: { ...(fromValue ? {} : { from: message }), ...(toValue ? {} : { to: message }) },
      };
    }
    if (!isValidCalendarDate(fromValue) || !isValidCalendarDate(toValue)) {
      const message = 'La fecha no es válida.';
      return {
        message,
        fields: {
          ...(!isValidCalendarDate(fromValue) ? { from: message } : {}),
          ...(!isValidCalendarDate(toValue) ? { to: message } : {}),
        },
      };
    }
    if (fromValue > today || toValue > today) {
      const message = 'La fecha no puede ser futura.';
      return {
        message,
        fields: {
          ...(fromValue > today ? { from: message } : {}),
          ...(toValue > today ? { to: message } : {}),
        },
      };
    }
    if (fromValue > toValue) {
      const message = 'La fecha Desde no puede ser posterior a Hasta.';
      return { message, fields: { from: message, to: message } };
    }
    if (fromValue < retentionStartDate || toValue < retentionStartDate) {
      return {
        message: retentionMessage,
        fields: {
          ...(fromValue < retentionStartDate ? { from: retentionMessage } : {}),
          ...(toValue < retentionStartDate ? { to: retentionMessage } : {}),
        },
      };
    }
    return null;
  };

  const applyFilters = (event?: FormEvent) => {
    event?.preventDefault();
    let error: FilterError | null = null;
    const nextParams = new URLSearchParams();
    nextParams.set('modo', mode);

    if (mode === 'lista') {
      const fromValue = draftFrom.trim();
      const toValue = draftTo.trim();
      if (!fromValue && !toValue) {
        setDraftFrom(defaults.from);
        setDraftTo(defaults.today);
        if (draftUnitId) nextParams.set('unitId', draftUnitId);
        nextParams.set('from', defaults.from);
        nextParams.set('to', defaults.today);
        setFilterError(null);
        setSearchParams(nextParams);
        return;
      }
      error = validateDates(fromValue, toValue);
      if (!error) {
        if (draftUnitId) nextParams.set('unitId', draftUnitId);
        nextParams.set('from', fromValue);
        nextParams.set('to', toValue);
      }
    } else {
      const dateValue = draftDate.trim();
      const fields: FilterError['fields'] = {};
      let message = '';
      if (!draftUnitId) {
        fields.unitId = 'Selecciona la unidad de la jornada.';
        message = fields.unitId;
      } else if (!dateValue) {
        fields.date = 'Indica la fecha de la jornada.';
        message = fields.date;
      } else if (!isValidCalendarDate(dateValue)) {
        fields.date = 'La fecha no es válida.';
        message = fields.date;
      } else if (dateValue > today) {
        fields.date = 'La fecha no puede ser futura.';
        message = fields.date;
      } else if (dateValue < retentionStartDate) {
        fields.date = retentionMessage;
        message = fields.date;
      }
      if (message) error = { message, fields };
      if (!error) {
        nextParams.set('unitId', draftUnitId);
        nextParams.set('date', dateValue);
      }
    }

    if (error) {
      setFilterError(error);
      return;
    }
    setFilterError(null);
    setSearchParams(nextParams);
  };

  const clearFilters = () => {
    setFilterError(null);
    const nextParams = new URLSearchParams();
    nextParams.set('modo', mode);
    if (mode === 'lista') {
      setDraftUnitId('');
      setDraftFrom(defaults.from);
      setDraftTo(defaults.today);
      nextParams.set('from', defaults.from);
      nextParams.set('to', defaults.today);
    } else {
      setDraftUnitId('');
      setDraftDate(defaults.today);
      nextParams.set('date', defaults.today);
    }
    setSearchParams(nextParams);
  };

  const switchMode = (nextMode: Mode) => {
    if (nextMode === mode) return;
    const preservedUnit = activeUnitId;
    const nextParams = new URLSearchParams();
    nextParams.set('modo', nextMode);
    if (preservedUnit) nextParams.set('unitId', preservedUnit);
    if (nextMode === 'lista') {
      nextParams.set('from', defaults.from);
      nextParams.set('to', defaults.today);
    } else {
      nextParams.set('date', defaults.today);
    }
    setFilterError(null);
    setSearchParams(nextParams);
  };

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight') nextIndex = (index + 1) % TABS.length;
    else if (event.key === 'ArrowLeft') nextIndex = (index - 1 + TABS.length) % TABS.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = TABS.length - 1;
    if (nextIndex === null) return;
    event.preventDefault();
    const target = TABS[nextIndex]!;
    document.getElementById(`analysis-tab-${target.id}`)?.focus();
  };

  const loadDetail = useCallback(
    async (tripId: string, options: { silent?: boolean } = {}) => {
      const seq = detailSeqRef.current + 1;
      detailSeqRef.current = seq;
      if (!options.silent) {
        setDetailLoading(true);
        setDetail(null);
      }
      setDetailError(null);
      setDetailNotFound(null);
      try {
        const response = await api.getAnalysisTrip(tripId);
        if (detailSeqRef.current !== seq) return;
        setDetail(response);
      } catch (error) {
        if (detailSeqRef.current !== seq) return;
        if (error instanceof ApiError && error.status === 404) {
          setDetail(null);
          setDetailNotFound('not_found');
        } else if (error instanceof ApiError && error.status === 409) {
          setDetail(null);
          setDetailNotFound('not_past');
        } else {
          setDetailError('No se pudo cargar el resumen del viaje.');
        }
      } finally {
        if (detailSeqRef.current === seq) setDetailLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (selectedTripId === null) {
      detailSeqRef.current += 1;
      setDetail(null);
      setDetailLoading(false);
      setDetailError(null);
      setDetailNotFound(null);
      setTrack(null);
      setTrackError(null);
      setTrackLoading(false);
      return;
    }
    void loadDetail(selectedTripId);
  }, [selectedTripId, loadDetail]);

  // Relee el resumen cada 10 s mientras esté en cálculo y la pestaña visible,
  // sin disparar cálculo en la API (AD-59).
  useEffect(() => {
    if (selectedTripId === null || detail?.summaryStatus !== 'en_calculo') return;
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadDetail(selectedTripId, { silent: true });
      }
    }, 10_000);
    return () => clearInterval(timer);
  }, [selectedTripId, detail?.summaryStatus, loadDetail]);

  const detailNormalReady =
    detail !== null &&
    detail.summaryStatus === 'listo' &&
    detail.status !== 'cancelado' &&
    detail.summary !== null &&
    !('cancelled' in detail.summary);

  const loadTrack = useCallback(async (tripId: string) => {
    const seq = trackSeqRef.current + 1;
    trackSeqRef.current = seq;
    setTrackLoading(true);
    setTrackError(null);
    try {
      const response = await api.getTripTrack(tripId);
      if (trackSeqRef.current !== seq || response.tripId !== tripId) return;
      setTrack(response);
    } catch {
      if (trackSeqRef.current !== seq) return;
      setTrack(null);
      setTrackError('No se pudo cargar la trayectoria del viaje.');
    } finally {
      if (trackSeqRef.current === seq) setTrackLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!detailNormalReady || detail === null) {
      trackSeqRef.current += 1;
      setTrack(null);
      setTrackError(null);
      setTrackLoading(false);
      return;
    }
    if (track?.tripId === detail.id) return;
    void loadTrack(detail.id);
  }, [detailNormalReady, detail, track?.tripId, loadTrack]);

  const selectTrip = (item: AnalysisTripListItem) => {
    const next = new URLSearchParams(searchParams);
    if (selectedTripId === item.id) {
      next.delete('trip');
    } else {
      next.set('trip', item.id);
    }
    setSearchParams(next);
  };

  const closeDetail = useCallback(() => {
    const next = new URLSearchParams(searchParams);
    next.delete('trip');
    setSearchParams(next);
  }, [searchParams, setSearchParams]);

  useEffect(() => {
    if (selectedTripId === null) return;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') closeDetail();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedTripId, closeDetail]);

  const selectedTrip =
    detail ?? items.find((item) => item.id === selectedTripId) ?? null;
  const selectedMapTrip = selectedTrip;
  const isDefaultListView =
    mode === 'lista' &&
    !activeUnitId &&
    activeFrom === defaults.from &&
    activeTo === defaults.today &&
    responseFilters?.mode === 'lista' &&
    responseFilters.unitId === null &&
    responseFilters.from === defaults.from &&
    responseFilters.to === defaults.today;
  const hasActiveFilter =
    activeUnitId !== '' ||
    (mode === 'lista' && (activeFrom !== defaults.from || activeTo !== defaults.today));

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  return (
    <div className="flex min-h-screen flex-col bg-[var(--surface)] text-[var(--ink)]">
      <header className="flex h-[52px] shrink-0 items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--card)] px-4">
        <div className="flex items-center gap-2.5">
          <div className="grid h-[26px] w-[26px] place-items-center rounded-[8px] bg-[var(--primary)] text-[13px] font-extrabold text-[var(--primary-fg)]">
            G
          </div>
          <span className="text-[15px] font-bold tracking-[-0.01em]">Geokontrol</span>
          <span className="rounded-full bg-[var(--muted)] px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-[0.04em] text-[var(--ink)]">
            {user ? `${ROLE_LABELS[user.role]} · Análisis` : 'Análisis'}
          </span>
        </div>
        <div className="flex items-center gap-3 text-[12.5px] text-[var(--ink-muted)]">
          <Link
            to="/despacho"
            className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 font-semibold text-[var(--ink)]"
          >
            Despacho
          </Link>
          <Link
            to="/monitoreo"
            className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 font-semibold text-[var(--ink)]"
          >
            Mapa en vivo
          </Link>
          <Link
            to="/combustible"
            className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 font-semibold text-[var(--ink)]"
          >
            Combustible
          </Link>
          <Link
            to="/dispositivos"
            className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 font-semibold text-[var(--ink)]"
          >
            Dispositivos
          </Link>
          <ThemeToggle />
          <span>
            usuario: <strong className="font-mono text-[var(--ink)]">{user?.username}</strong>
          </span>
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="gk-focus h-8 cursor-pointer rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 text-[12.5px] font-semibold text-[var(--ink)]"
          >
            Cerrar sesión
          </button>
        </div>
      </header>

      <div className="flex flex-1">
        <aside
          aria-label="Navegación de Análisis"
          style={{ width: sidebarCollapsed ? '0px' : '205px' }}
          className={`shrink-0 overflow-hidden border-r border-[var(--border)] bg-[var(--card)] transition-[width] ${
            sidebarCollapsed ? 'border-r-0 p-0' : 'p-2.5'
          }`}
        >
          <button
            type="button"
            onClick={() => setSidebarCollapsed((value) => !value)}
            className="gk-focus mb-2 w-full rounded-[8px] border border-[var(--border)] px-2 py-1 text-left text-[12px] font-semibold"
          >
            {sidebarCollapsed ? 'Mostrar menú' : 'Ocultar menú'}
          </button>
          <h2 className="mt-2 mb-1.5 ml-2.5 text-[11px] font-bold uppercase tracking-[0.04em] text-[var(--ink-muted)]">
            Análisis
          </h2>
          <div className="rounded-[8px] bg-[var(--muted)] px-2.5 py-2 text-[13.5px] font-semibold text-[var(--primary)] shadow-[inset_3px_0_0_var(--primary)]">
            Planeado contra real
          </div>
        </aside>

        <main className="min-w-0 flex-1 px-5 py-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="m-0 mb-0.5 text-[11px] font-bold uppercase tracking-[0.05em] text-[var(--ink-muted)]">
                Análisis
              </p>
              <h1 className="m-0 text-[22px] font-bold tracking-[-0.02em]">Planeado contra real</h1>
              <p className="mt-1 mb-0 max-w-[88ch] text-[13px] text-[var(--ink-muted)]">
                Consulta un viaje pasado cerrado en solo lectura: tiempo planeado contra real, desvío del corredor y combustible atribuido como reparto del tramo. La vista lee el resumen materializado sin recalcular la historia.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <span className="rounded-full border border-dashed border-[var(--border)] bg-[var(--muted)] px-2.5 py-0.5 text-[11px] font-bold uppercase">
                solo lectura
              </span>
              <button
                type="button"
                onClick={() => setSidebarCollapsed((value) => !value)}
                className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2 py-1 text-[12px] font-semibold"
                aria-label="Alternar barra lateral"
              >
                ☰
              </button>
            </div>
          </div>

          <div className="mt-3.5 grid items-start gap-3.5 lg:grid-cols-[40%_60%]">
            <div className="flex min-w-0 flex-col gap-3">
              <section className="overflow-hidden rounded-[12px] border border-[var(--border)] bg-[var(--card)]">
                <div
                  role="tablist"
                  aria-label="Planeado contra real"
                  className="flex flex-wrap gap-0.5 border-b border-[var(--border)] bg-[var(--card)] px-3 pt-2.5"
                >
                  {TABS.map((entry, index) => {
                    const selected = entry.id === mode;
                    return (
                      <button
                        key={entry.id}
                        type="button"
                        role="tab"
                        id={`analysis-tab-${entry.id}`}
                        aria-selected={selected}
                        tabIndex={selected ? 0 : -1}
                        onClick={() => switchMode(entry.id)}
                        onKeyDown={(event) => handleTabKeyDown(event, index)}
                        className={`gk-focus -mb-px cursor-pointer rounded-t-[8px] border px-3 py-2 text-[13px] font-semibold ${
                          selected
                            ? 'border-[var(--border)] border-b-[var(--card)] bg-[var(--card)] font-bold text-[var(--ink)]'
                            : 'border-transparent text-[var(--ink-muted)]'
                        }`}
                      >
                        {entry.label}
                      </button>
                    );
                  })}
                </div>

                <form
                  onSubmit={applyFilters}
                  className="flex flex-wrap items-end gap-2.5 border-b border-[var(--border)] bg-[var(--card)] px-3 py-2.5"
                >
                  <div className="flex min-w-[110px] flex-col gap-1">
                    <label htmlFor="analysis-unit" className="text-[11px] font-bold uppercase text-[var(--ink-muted)]">
                      Unidad{mode === 'jornada' ? ' *' : ''}
                    </label>
                    <select
                      id="analysis-unit"
                      aria-label="Unidad"
                      value={draftUnitId}
                      onChange={(event) => setDraftUnitId(event.target.value)}
                      className="min-h-[36px] rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 text-[13px]"
                    >
                      {mode === 'lista' ? <option value="">Todas</option> : <option value="">Selecciona una unidad</option>}
                      {units.map((unit) => (
                        <option key={unit.id} value={unit.id}>
                          {unitLabel(unit)}
                        </option>
                      ))}
                    </select>
                  </div>

                  {mode === 'lista' ? (
                    <>
                      <div className="flex min-w-[118px] flex-col gap-1">
                        <label htmlFor="analysis-from" className="text-[11px] font-bold uppercase text-[var(--ink-muted)]">
                          Desde
                        </label>
                        <input
                          ref={fromInputRef}
                          id="analysis-from"
                          type="date"
                          value={draftFrom}
                          aria-invalid={filterError?.fields.from ? 'true' : undefined}
                          onChange={(event) => setDraftFrom(event.target.value)}
                          className="min-h-[36px] rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 text-[13px]"
                        />
                      </div>
                      <div className="flex min-w-[118px] flex-col gap-1">
                        <label htmlFor="analysis-to" className="text-[11px] font-bold uppercase text-[var(--ink-muted)]">
                          Hasta
                        </label>
                        <input
                          id="analysis-to"
                          type="date"
                          value={draftTo}
                          aria-invalid={filterError?.fields.to ? 'true' : undefined}
                          onChange={(event) => setDraftTo(event.target.value)}
                          className="min-h-[36px] rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 text-[13px]"
                        />
                      </div>
                    </>
                  ) : (
                    <div className="flex min-w-[128px] flex-col gap-1">
                      <label htmlFor="analysis-date" className="text-[11px] font-bold uppercase text-[var(--ink-muted)]">
                        Fecha *
                      </label>
                      <input
                        id="analysis-date"
                        type="date"
                        value={draftDate}
                        aria-invalid={filterError?.fields.date ? 'true' : undefined}
                        onChange={(event) => setDraftDate(event.target.value)}
                        className="min-h-[36px] rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 text-[13px]"
                      />
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="submit"
                      className="gk-focus min-h-[34px] rounded-[8px] border border-[var(--primary)] bg-[var(--primary)] px-2.5 text-[12.5px] font-semibold text-[var(--primary-fg)]"
                    >
                      {mode === 'jornada' ? 'Consultar jornada' : 'Aplicar filtros'}
                    </button>
                    <button
                      type="button"
                      onClick={clearFilters}
                      className="gk-focus min-h-[34px] rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2.5 text-[12.5px] font-semibold"
                    >
                      Limpiar filtros
                    </button>
                  </div>
                </form>

                <div className="border-b border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-[11.5px] text-[var(--ink-muted)]">
                  {mode === 'lista'
                    ? `Ventana inicial: últimos 7 días calendario en America/Mexico_City (${formatShortDate(defaults.from)}–${formatShortDate(defaults.today)}). Puedes ampliar hasta 3 años atrás; fecha operativa del viaje.`
                    : `Fecha operativa de la jornada en America/Mexico_City (hoy: ${formatShortDate(today)}).`}
                </div>

                {filterError ? (
                  <div
                    role="alert"
                    className="border-b border-[var(--danger-fg)] bg-[var(--danger-bg)] px-3 py-2 text-[12px] font-semibold text-[var(--danger-fg)]"
                  >
                    {filterError.message}
                    <div className="mt-1 flex flex-wrap gap-2 text-[11.5px] font-normal">
                      {Object.entries(filterError.fields).map(([field, message]) => (
                        <span key={field}>
                          {field}: {message}
                        </span>
                      ))}
                    </div>
                  </div>
                ) : null}

                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-3 py-2">
                  <h3 className="m-0 text-[15px] font-bold">Viajes cerrados</h3>
                  <span className="tnum text-[12.5px] text-[var(--ink-muted)]">
                    {listLoading && !listInitialized
                      ? '—'
                      : countsTotal !== null
                        ? `${countsTotal} viajes`
                        : `Mostrando ${items.length} viajes`}
                  </span>
                </div>

                {listLoading && !listInitialized ? (
                  <div className="px-3 py-3 text-[12.5px] text-[var(--ink-muted)]">Cargando viajes…</div>
                ) : null}

                {listError ? (
                  <div
                    role="alert"
                    className="border-b border-[var(--danger-fg)] bg-[var(--danger-bg)] px-3 py-2 text-[12.5px] text-[var(--danger-fg)]"
                  >
                    <div>{listError}</div>
                    <button
                      type="button"
                      onClick={() => void loadList({ reset: true })}
                      className="gk-focus mt-1.5 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[12px] font-semibold text-[var(--ink)]"
                    >
                      Reintentar
                    </button>
                  </div>
                ) : null}

                {!listLoading && !listError && listInitialized && items.length === 0 ? (
                  <div data-testid="analysis-empty" className="px-4 py-7 text-center">
                    {mode === 'lista' && isDefaultListView ? (
                      <>
                        <div className="text-[14px] font-bold">Sin viajes cerrados en los últimos 7 días.</div>
                        <div className="mt-1 text-[12.5px] text-[var(--ink-muted)]">
                          Ventana: {formatShortDate(responseFilters?.from ?? defaults.from)}–
                          {formatShortDate(responseFilters?.to ?? defaults.today)} (America/Mexico_City).
                        </div>
                        <div className="mt-3 flex flex-wrap justify-center gap-2">
                          <button
                            type="button"
                            onClick={() => fromInputRef.current?.focus()}
                            className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[12px] font-semibold"
                          >
                            Ampliar rango de fechas
                          </button>
                          <button
                            type="button"
                            onClick={() => switchMode('jornada')}
                            className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[12px] font-semibold"
                          >
                            Consultar por jornada
                          </button>
                        </div>
                      </>
                    ) : mode === 'jornada' ? (
                      <>
                        <div className="text-[14px] font-bold">
                          Sin viajes cerrados para{' '}
                          {activeUnit?.code ?? activeUnitId ?? 'la unidad'} el{' '}
                          {formatShortDate(activeDate)}.
                        </div>
                        <div className="mt-1 text-[12.5px] text-[var(--ink-muted)]">
                          La unidad no tiene viajes cerrados en esa fecha operativa. Revisa otra fecha o consulta la Lista de viajes.
                        </div>
                        <div className="mt-3 flex flex-wrap justify-center gap-2">
                          <button
                            type="button"
                            onClick={() => document.getElementById('analysis-date')?.focus()}
                            className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[12px] font-semibold"
                          >
                            Cambiar fecha
                          </button>
                          <button
                            type="button"
                            onClick={() => switchMode('lista')}
                            className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[12px] font-semibold"
                          >
                            Ver Lista de viajes
                          </button>
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="text-[14px] font-bold">Sin resultados con estos filtros.</div>
                        <div className="mt-1 text-[12.5px] text-[var(--ink-muted)]">
                          Limpia los filtros o amplía el rango para ver viajes cerrados.
                        </div>
                        <button
                          type="button"
                          onClick={clearFilters}
                          className="gk-focus mt-3 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[12px] font-semibold"
                        >
                          Limpiar filtros
                        </button>
                      </>
                    )}
                  </div>
                ) : null}

                <div className="overflow-x-auto">
                  <table
                    data-testid="trips-analysis-table"
                    className="w-full border-collapse text-[12.5px]"
                  >
                    <thead>
                      <tr className="bg-[var(--surface)] text-left text-[11px] uppercase text-[var(--ink-muted)]">
                        <th className="px-3 py-2">Viaje</th>
                        <th className="px-3 py-2">Unidad</th>
                        <th className="px-3 py-2">Tipo</th>
                        <th className="px-3 py-2">Estado</th>
                        <th className="px-3 py-2">Resumen</th>
                        <th className="px-3 py-2">Motivo</th>
                      </tr>
                    </thead>
                    <tbody>
                      {items.map((item) => {
                        const selected = item.id === selectedTripId;
                        const cancelReason = item.cancelReason
                          ? `Cancelado: ${item.cancelReason}`
                          : item.status === 'cancelado'
                            ? 'Cancelado'
                            : null;
                        const excludedReason =
                          item.verdict === 'excluido'
                            ? `Excluido: ${item.exclusionReason ?? 'Sin motivo registrado'}`
                            : null;
                        return (
                          <Fragment key={item.id}>
                            <tr
                              tabIndex={0}
                              aria-selected={selected}
                              data-testid={`trip-row-${item.id}`}
                              onClick={() => selectTrip(item)}
                              onKeyDown={(event) => {
                                if (event.key === 'Enter') {
                                  event.preventDefault();
                                  selectTrip(item);
                                }
                              }}
                              className={`cursor-pointer border-t border-[var(--border)] ${
                                selected ? 'bg-[var(--muted)] shadow-[inset_3px_0_0_var(--primary)]' : ''
                              }`}
                            >
                              <td className="px-3 py-2">
                                <span className="font-mono font-semibold">{tripFolio(item.tripNumber)}</span>
                                <span className="block text-[11px] text-[var(--ink-muted)]">
                                  {formatDateOnly(item.operationalDate)}
                                </span>
                              </td>
                              <td className="px-3 py-2">
                                <span className="font-mono font-semibold">{item.unit.code}</span>
                                {item.unit.plate ? (
                                  <span className="block text-[11px] text-[var(--ink-muted)]">
                                    {item.unit.plate}
                                  </span>
                                ) : null}
                              </td>
                              <td className="px-3 py-2">
                                {item.isLoadOnly ? (
                                  <span className="rounded-full border border-dashed border-[var(--border)] bg-[var(--muted)] px-2 py-0.5 text-[11px] font-bold">
                                    solo carga
                                  </span>
                                ) : (
                                  'Entrega'
                                )}
                              </td>
                              <td className="px-3 py-2">
                                <span className="flex flex-wrap gap-1">
                                  {item.status === 'cancelado' ? (
                                    <>
                                      <span className="rounded-full bg-[var(--muted)] px-2 py-0.5 text-[11px] font-bold">
                                        cancelado
                                      </span>
                                      <span className="rounded-full bg-[var(--warn-bg)] px-2 py-0.5 text-[11px] font-bold text-[var(--warn-fg)]">
                                        no comparable
                                      </span>
                                    </>
                                  ) : item.verdict === 'completo' ? (
                                    <span className="rounded-full bg-[var(--ok-bg)] px-2 py-0.5 text-[11px] font-bold text-[var(--ok-fg)]">
                                      completo
                                    </span>
                                  ) : item.verdict === 'incompleto' ? (
                                    <>
                                      <span className="rounded-full bg-[var(--warn-bg)] px-2 py-0.5 text-[11px] font-bold text-[var(--warn-fg)]">
                                        incompleto
                                      </span>
                                      <span className="rounded-full bg-[var(--warn-bg)] px-2 py-0.5 text-[11px] font-bold text-[var(--warn-fg)]">
                                        no comparable
                                      </span>
                                    </>
                                  ) : item.verdict === 'excluido' ? (
                                    <>
                                      <span className="rounded-full bg-[var(--warn-bg)] px-2 py-0.5 text-[11px] font-bold text-[var(--warn-fg)]">
                                        excluido
                                      </span>
                                      <span className="rounded-full bg-[var(--warn-bg)] px-2 py-0.5 text-[11px] font-bold text-[var(--warn-fg)]">
                                        no comparable
                                      </span>
                                    </>
                                  ) : (
                                    <>
                                      <span className="rounded-full bg-[var(--warn-bg)] px-2 py-0.5 text-[11px] font-bold text-[var(--warn-fg)]">
                                        Sin veredicto (pendiente)
                                      </span>
                                      <span className="rounded-full bg-[var(--warn-bg)] px-2 py-0.5 text-[11px] font-bold text-[var(--warn-fg)]">
                                        no comparable
                                      </span>
                                    </>
                                  )}
                                </span>
                              </td>
                              <td className="px-3 py-2">
                                {item.summaryStatus === 'pendiente' ? (
                                  <span className="rounded-full bg-[var(--muted)] px-2 py-0.5 text-[11px] font-bold">
                                    pendiente
                                  </span>
                                ) : item.summaryStatus === 'en_calculo' ? (
                                  <span className="rounded-full bg-[var(--warn-bg)] px-2 py-0.5 text-[11px] font-bold text-[var(--warn-fg)]">
                                    en cálculo
                                  </span>
                                ) : (
                                  <span className="text-[11.5px] text-[var(--ink-muted)]">listo</span>
                                )}
                              </td>
                              <td className="px-3 py-2 text-[11.5px] text-[var(--ink-muted)]">
                                {cancelReason ?? excludedReason ?? item.nonComparableReason ?? '—'}
                              </td>
                            </tr>
                            {selected ? (
                              <tr>
                                <td colSpan={6} className="p-0">
                                  <TripDetailDrawer
                                    trip={selectedTrip}
                                    detail={detail}
                                    loading={detailLoading}
                                    error={detailError}
                                    notFound={detailNotFound}
                                    onReload={() => {
                                      if (selectedTripId) void loadDetail(selectedTripId, { silent: true });
                                    }}
                                    onBackToList={closeDetail}
                                  />
                                </td>
                              </tr>
                            ) : null}
                          </Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {selectedTripId && !selectedTrip ? (
                  <TripDetailDrawer
                    trip={null}
                    detail={null}
                    loading={detailLoading}
                    error={detailError}
                    notFound={detailNotFound}
                    onReload={() => {
                      if (selectedTripId) void loadDetail(selectedTripId, { silent: true });
                    }}
                    onBackToList={closeDetail}
                  />
                ) : null}

                {nextCursor !== null ? (
                  <div className="border-t border-[var(--border)] px-3 py-2 text-center">
                    <button
                      type="button"
                      disabled={loadingMore}
                      onClick={() =>
                        void loadList({
                          reset: false,
                          cursor: nextCursor,
                        })
                      }
                      className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[12px] font-semibold disabled:opacity-55"
                    >
                      {loadingMore ? 'Cargando…' : 'Cargar más'}
                    </button>
                  </div>
                ) : null}
              </section>
            </div>

            <TripTrackMap
              selectedTrip={selectedMapTrip}
              detail={detail}
              detailLoading={detailLoading}
              detailError={detailError}
              detailNotFound={detailNotFound}
              track={track}
              trackLoading={trackLoading}
              trackError={trackError}
              onRetryTrack={() => {
                if (detailError || !detail) {
                  if (selectedTripId) void loadDetail(selectedTripId);
                } else {
                  void loadTrack(detail.id);
                }
              }}
            />
          </div>
        </main>
      </div>
    </div>
  );
}


