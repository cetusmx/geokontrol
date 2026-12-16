import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import type {
  AdminAssistant,
  AdminCatalogs,
  AdminDispatchSettings,
  AdminFuelStation,
  AdminOperator,
  AdminUnit,
  AdminUnitFuelReference,
  AdminWarehouse,
} from '@geokontrol/core';
import { AdminLayout } from '../components/AdminLayout.js';
import { ApiError, api, formatApiError, type AdminCatalogEntry } from '../lib/api.js';
import { APP_TIMEZONE, formatLastChange } from '../lib/datetime.js';
import {
  CatalogListPanel,
  type CatalogListSpec,
  type CatalogRowView,
  type CatalogStrip,
} from './admin/CatalogListPanel.js';
import { DispatchSettingsPanel } from './admin/DispatchSettingsPanel.js';

const TAB_IDS = [
  'unidades',
  'operadores',
  'ayudantes',
  'gasolineras',
  'almacenes',
  'parametros',
] as const;
type CatalogTab = (typeof TAB_IDS)[number];

const TAB_LABELS: Record<CatalogTab, string> = {
  unidades: 'Unidades',
  operadores: 'Operadores',
  ayudantes: 'Ayudantes',
  gasolineras: 'Gasolineras',
  almacenes: 'Almacenes',
  parametros: 'Parámetros del despacho',
};

function isCatalogTab(value: string | undefined): value is CatalogTab {
  return value !== undefined && (TAB_IDS as readonly string[]).includes(value);
}

function isUnit(entry: AdminCatalogEntry): entry is AdminUnit {
  return 'code' in entry;
}

function isOperator(entry: AdminCatalogEntry): entry is AdminOperator {
  return 'phone' in entry;
}

function isAssistant(entry: AdminCatalogEntry): entry is AdminAssistant {
  return 'fullName' in entry && !('phone' in entry);
}

function isFuelStation(entry: AdminCatalogEntry): entry is AdminFuelStation {
  return 'lat' in entry && !('loadingMinutes' in entry);
}

function isWarehouse(entry: AdminCatalogEntry): entry is AdminWarehouse {
  return 'lat' in entry && 'loadingMinutes' in entry;
}

function compareText(left: string, right: string): number {
  // La lista se ordena como el `ORDER BY` de la API, también con acentos.
  return left.localeCompare(right, 'es');
}

function sortedBy<T>(rows: T[], key: (row: T) => string): T[] {
  return [...rows].sort((left, right) => compareText(key(left), key(right)));
}

function replaceOrAppend<T extends { id: string }>(rows: T[], entry: T): T[] {
  return rows.some((row) => row.id === entry.id)
    ? rows.map((row) => (row.id === entry.id ? entry : row))
    : [...rows, entry];
}

/** Pin legible de la tabla: seis decimales, como lo captura el bloque. */
function pinLabel(lat: number, lng: number): string {
  return `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
}

/** Campo numérico vacío viaja como `null`, nunca como `0`. */
function numberOrNull(value: string | undefined): number | null {
  const trimmed = (value ?? '').trim();
  if (trimmed === '') return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Minutos que la API guardó de verdad. La franja los lee de la fila devuelta y
 * no de lo tecleado: un campo vacío conserva los minutos anteriores y `045`
 * vuelve como `45`.
 */
function savedLoadingMinutes(entry: AdminCatalogEntry): number {
  return 'loadingMinutes' in entry ? entry.loadingMinutes : 30;
}

const FUEL_REFERENCE_RANGE_MESSAGE = 'Captura un valor entre 0.01 y 100.00 L/100 km.';
const FUEL_REFERENCE_DECIMALS_MESSAGE = 'Usa hasta dos decimales.';

/**
 * La referencia se captura en L/100 km y la valida la pantalla antes de
 * escribir: vacío = `null` (sin referencia), hasta dos decimales y rango
 * `0.01..100.00`. Devuelve el valor normalizado a dos decimales.
 */
function normalizeFuelReference(raw: string): { value: string | null; error: string | null } {
  const trimmed = raw.trim();
  if (trimmed === '') return { value: null, error: null };
  if (!/^[+-]?\d+(?:\.\d+)?$/.test(trimmed)) {
    return { value: null, error: FUEL_REFERENCE_RANGE_MESSAGE };
  }
  const fraction = trimmed.split('.')[1];
  if (fraction !== undefined && fraction.length > 2) {
    return { value: null, error: FUEL_REFERENCE_DECIMALS_MESSAGE };
  }
  if (trimmed.startsWith('-')) {
    return { value: null, error: FUEL_REFERENCE_RANGE_MESSAGE };
  }
  const match = /^\+?(\d+)(?:\.(\d{1,2}))?$/.exec(trimmed);
  if (!match) return { value: null, error: FUEL_REFERENCE_RANGE_MESSAGE };
  const cents = BigInt(match[1]!) * 100n + BigInt((match[2] ?? '').padEnd(2, '0'));
  if (cents < 1n || cents > 10_000n) {
    return { value: null, error: FUEL_REFERENCE_RANGE_MESSAGE };
  }
  return {
    value: `${cents / 100n}.${(cents % 100n).toString().padStart(2, '0')}`,
    error: null,
  };
}

function unitRow(unit: AdminUnit): CatalogRowView {
  return {
    id: unit.id,
    primary: unit.code,
    secondary: unit.plate,
    extra: {},
    isActive: unit.isActive,
    updatedAt: unit.updatedAt,
    updatedByName: unit.updatedByName,
    lat: null,
    lng: null,
    loadingMinutes: null,
  };
}

function operatorRow(operator: AdminOperator): CatalogRowView {
  return {
    id: operator.id,
    primary: operator.fullName,
    secondary: operator.phone,
    extra: {},
    isActive: operator.isActive,
    updatedAt: operator.updatedAt,
    updatedByName: operator.updatedByName,
    lat: null,
    lng: null,
    loadingMinutes: null,
  };
}

function assistantRow(assistant: AdminAssistant): CatalogRowView {
  return {
    id: assistant.id,
    primary: assistant.fullName,
    secondary: null,
    extra: {},
    isActive: assistant.isActive,
    updatedAt: assistant.updatedAt,
    updatedByName: assistant.updatedByName,
    lat: null,
    lng: null,
    loadingMinutes: null,
  };
}

function fuelStationRow(station: AdminFuelStation): CatalogRowView {
  return {
    id: station.id,
    primary: station.name,
    secondary: pinLabel(station.lat, station.lng),
    extra: {},
    isActive: station.isActive,
    updatedAt: station.updatedAt,
    updatedByName: station.updatedByName,
    lat: station.lat,
    lng: station.lng,
    loadingMinutes: null,
  };
}

function warehouseRow(warehouse: AdminWarehouse): CatalogRowView {
  return {
    id: warehouse.id,
    primary: warehouse.name,
    secondary: pinLabel(warehouse.lat, warehouse.lng),
    extra: { loadingMinutes: String(warehouse.loadingMinutes) },
    isActive: warehouse.isActive,
    updatedAt: warehouse.updatedAt,
    updatedByName: warehouse.updatedByName,
    lat: warehouse.lat,
    lng: warehouse.lng,
    loadingMinutes: warehouse.loadingMinutes,
  };
}

/**
 * Pantalla `/admin/catalogos`: una sola carga alimenta las pestañas y el panel,
 * las pestañas son rutas y cada guardado actualiza el conteo y la fila en su
 * lugar (E09-REQ-01, `E09-REQ-02`).
 */
export function AdminCatalogosPage() {
  const { tab } = useParams<{ tab: string }>();
  const navigate = useNavigate();
  const activeTab: CatalogTab = isCatalogTab(tab) ? tab : 'unidades';

  const [catalogs, setCatalogs] = useState<AdminCatalogs | null>(null);
  const [references, setReferences] = useState<Record<string, AdminUnitFuelReference>>({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [referenceError, setReferenceError] = useState(false);
  const [strip, setStrip] = useState<CatalogStrip | null>(null);
  const [dirty, setDirty] = useState(false);
  const [pendingTab, setPendingTab] = useState<CatalogTab | null>(null);

  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [catalogResult, referenceResult] = await Promise.allSettled([
        api.getAdminCatalogs(),
        api.getAdminFuelReferences(),
      ]);
      if (catalogResult.status === 'fulfilled') {
        setCatalogs(catalogResult.value);
        setLoadError(false);
      } else {
        setLoadError(true);
      }
      if (referenceResult.status === 'fulfilled') {
        setReferences(
          Object.fromEntries(referenceResult.value.items.map((item) => [item.unitId, item])),
        );
        setReferenceError(false);
      } else {
        setReferenceError(true);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Cambiar de ruta descarta el estado de guardia y la franja de la pestaña anterior.
  useEffect(() => {
    setPendingTab(null);
    setDirty(false);
    setStrip(null);
  }, [activeTab]);

  // Un formulario que volvió a estar limpio ya no tiene cambios que perder.
  useEffect(() => {
    if (!dirty) setPendingTab(null);
  }, [dirty]);

  const handleDirtyChange = useCallback((next: boolean) => setDirty(next), []);

  const applyEntry = (entry: AdminCatalogEntry) => {
    setLoadError(false);
    setCatalogs((prev) => {
      if (!prev) return prev;
      if (activeTab === 'unidades' && isUnit(entry)) {
        return { ...prev, units: sortedBy(replaceOrAppend(prev.units, entry), (u) => u.code) };
      }
      if (activeTab === 'operadores' && isOperator(entry)) {
        return {
          ...prev,
          operators: sortedBy(replaceOrAppend(prev.operators, entry), (o) => o.fullName),
        };
      }
      if (activeTab === 'ayudantes' && isAssistant(entry)) {
        return {
          ...prev,
          assistants: sortedBy(replaceOrAppend(prev.assistants, entry), (a) => a.fullName),
        };
      }
      if (activeTab === 'gasolineras' && isFuelStation(entry)) {
        return {
          ...prev,
          fuelStations: sortedBy(replaceOrAppend(prev.fuelStations, entry), (s) => s.name),
        };
      }
      if (activeTab === 'almacenes' && isWarehouse(entry)) {
        return {
          ...prev,
          warehouses: sortedBy(replaceOrAppend(prev.warehouses, entry), (w) => w.name),
        };
      }
      return prev;
    });
    // Si la carga inicial falló no hay lista donde insertar la fila: se relee
    // para que el guardado se vea en su lugar y la franja `danger` se apague.
    if (catalogs === null) void load();
  };

  /**
   * La respuesta del `PUT` de parámetros es la fila vigente: reemplaza los dos
   * valores y el autor sin volver a leer la pantalla (`E09-REQ-21`).
   */
  const applySettings = (settings: AdminDispatchSettings) => {
    setLoadError(false);
    setCatalogs((prev) => (prev ? { ...prev, settings } : prev));
  };

  const requestTab = (target: CatalogTab) => {
    if (target === activeTab) return;
    if (dirty && pendingTab !== target) {
      // Primer clic: no navega; el formulario muestra el aviso y el segundo
      // clic descarta los cambios (estado «cambios sin guardar»).
      setPendingTab(target);
      return;
    }
    setPendingTab(null);
    setDirty(false);
    navigate(`/admin/catalogos/${target}`);
  };

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      event.preventDefault();
      const delta = event.key === 'ArrowRight' ? 1 : -1;
      const next = TAB_IDS[(index + delta + TAB_IDS.length) % TAB_IDS.length]!;
      tabRefs.current[next]?.focus();
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      requestTab(TAB_IDS[index]!);
    }
  };

  const counts: Record<CatalogTab, number | null> = {
    unidades: catalogs ? catalogs.units.length : null,
    operadores: catalogs ? catalogs.operators.length : null,
    ayudantes: catalogs ? catalogs.assistants.length : null,
    gasolineras: catalogs ? catalogs.fuelStations.length : null,
    almacenes: catalogs ? catalogs.warehouses.length : null,
    parametros: null,
  };

  // Sin catálogos cargados no existe una lista vacía legítima: el panel no
  // pinta el vacío que ofrece dar de alta el primer registro, y una carga
  // fallida se distingue de una carga en curso.
  const loadFailed = loadError && catalogs === null;

  const unitSpec: CatalogListSpec = {
    list: 'unidades',
    title: 'Unidades',
    singular: 'unidad',
    activeWord: 'activa',
    countNoun: 'unidades',
    primaryColumn: 'Código',
    secondaryColumn: 'Placa',
    primaryMono: true,
    secondaryMono: true,
    extraColumns: [
      {
        key: 'fuelReference',
        header: 'Referencia (L/100 km)',
        render: (row) => {
          if (referenceError) {
            return (
              <div>
                <span className="text-[var(--ink-muted)]">—</span>
                <span className="mt-0.5 block text-[11.5px] text-[var(--ink-muted)]">
                  No disponible
                </span>
              </div>
            );
          }
          const reference = references[row.id] ?? null;
          const value = reference?.fuelReferenceL100km ?? null;
          return (
            <div>
              {value ? (
                <span className="tnum font-mono font-semibold">{value} L/100 km</span>
              ) : (
                <span className="inline-block whitespace-nowrap rounded-full bg-[var(--warn-bg)] px-2.5 py-0.5 text-[11.5px] font-bold text-[var(--warn-fg)]">
                  sin referencia
                </span>
              )}
              <span className="mt-0.5 block text-[11.5px] text-[var(--ink-muted)]">
                {reference?.updatedAt
                  ? formatLastChange(reference.updatedByName, reference.updatedAt, APP_TIMEZONE)
                  : 'Sin captura'}
              </span>
            </div>
          );
        },
      },
    ],
    newLabel: '+ Nueva unidad',
    createTitle: 'Nueva unidad',
    editTitle: 'Editar unidad',
    saveLabel: 'Guardar unidad',
    formHint: 'El código no se puede repetir. La placa puede quedar vacía.',
    validationMessage: 'No se guardó la unidad: revisa los campos marcados.',
    genericErrorMessage: 'No se guardó la unidad.',
    empty: {
      title: 'Sin unidades en el catálogo.',
      consequence: 'El despacho no puede armar un viaje hasta que exista al menos una unidad.',
      action: '+ Dar de alta la primera unidad',
    },
    fields: [
      {
        name: 'code',
        label: 'Código',
        required: true,
        maxLength: 50,
        mono: true,
        placeholder: 'U-05',
      },
      {
        name: 'plate',
        label: 'Placa',
        required: false,
        optional: true,
        maxLength: 30,
        mono: true,
        placeholder: 'JHM-3350-D',
      },
      ...(referenceError
        ? []
        : [
            {
              name: 'fuelReferenceL100km' as const,
              label: 'Rendimiento de referencia (L/100 km)',
              required: false,
              optional: true,
              maxLength: 10,
              kind: 'decimal' as const,
              placeholder: '8.20',
              hint: 'De 0.01 a 100.00 L/100 km · hasta dos decimales. Vacío = sin referencia: la comparación de sus tramos quedará incompleta.',
            },
          ]),
    ],
    rows: (catalogs ? sortedBy(catalogs.units, (unit) => unit.code) : []).map(unitRow),
    toValues: (row) => ({
      code: row.primary,
      plate: row.secondary ?? '',
      fuelReferenceL100km: references[row.id]?.fuelReferenceL100km ?? '',
    }),
    primaryFields: ['code', 'plate'],
    createBody: (values) => ({
      code: values.code ?? '',
      plate: (values.plate ?? '').trim() || null,
    }),
    updateBody: (values) => ({
      code: values.code ?? '',
      plate: (values.plate ?? '').trim() || null,
    }),
    validate: (values) => {
      if (referenceError) return null;
      const parsed = normalizeFuelReference(values.fuelReferenceL100km ?? '');
      if (!parsed.error) return null;
      const code = (values.code ?? '').trim() || 'la unidad';
      return {
        fieldErrors: { fuelReferenceL100km: parsed.error },
        message: `No se guardó la referencia de ${code}: revisa el campo.`,
      };
    },
    afterSave: async ({ entryId, values }) => {
      if (referenceError) return { ok: true, stripText: '' };
      const target = normalizeFuelReference(values.fuelReferenceL100km ?? '');
      if (target.error) {
        return {
          ok: false,
          fieldErrors: { fuelReferenceL100km: target.error },
          stripText: target.error,
        };
      }
      const current = references[entryId]?.fuelReferenceL100km ?? null;
      if (target.value === current) return { ok: true, stripText: '' };
      try {
        const updated = await api.updateUnitFuelReference(entryId, {
          fuelReferenceL100km: target.value,
        });
        setReferences((previous) => ({ ...previous, [updated.unitId]: updated }));
        setCatalogs((previous) => {
          if (!previous) return previous;
          const currentUnit = previous.units.find((unit) => unit.id === entryId);
          if (!currentUnit) return previous;
          const nextUnit = {
            ...currentUnit,
            updatedAt: updated.updatedAt ?? currentUnit.updatedAt,
            updatedByName: updated.updatedByName ?? currentUnit.updatedByName,
          };
          return {
            ...previous,
            units: sortedBy(replaceOrAppend(previous.units, nextUnit), (unit) => unit.code),
          };
        });
        const savedValue = updated.fuelReferenceL100km;
        return {
          ok: true,
          stripText:
            savedValue === null
              ? `Referencia de ${updated.code} retirada: la unidad queda sin referencia y sus comparaciones de tramo serán incompletas hasta fijar una nueva.`
              : `Referencia de ${updated.code} actualizada: ${savedValue} L/100 km. Las comparaciones nuevas usarán esta referencia; los tramos ya cerrados conservan la suya.`,
        };
      } catch (err) {
        if (err instanceof ApiError) {
          const message =
            err.fields?.fuelReferenceL100km?.[0] ??
            formatApiError(err, 'No se guardó la referencia.');
          return {
            ok: false,
            fieldErrors: { fuelReferenceL100km: message },
            stripText: message,
          };
        }
        return {
          ok: false,
          fieldErrors: {
            fuelReferenceL100km: 'No se guardó la referencia: el servicio no respondió.',
          },
          stripText: 'No se guardó la referencia: el servicio no respondió.',
        };
      }
    },
    formHeaderNote: (mode, row) => {
      if (mode === 'create') return null;
      if (referenceError) return 'Último cambio de referencia: No disponible';
      const reference = row ? (references[row.id] ?? null) : null;
      return `Último cambio de referencia: ${
        reference?.updatedAt
          ? formatLastChange(reference.updatedByName, reference.updatedAt, APP_TIMEZONE)
          : 'Sin captura'
      }`;
    },
    createdMessage: (name) => `Unidad ${name} creada.`,
    updatedMessage: (name) => `Unidad ${name} actualizada.`,
    deactivatedMessage: (name) =>
      `Unidad ${name} desactivada: el armado deja de ofrecerla. Un viaje abierto que la usa sigue cerrable.`,
    reactivatedMessage: (name) => `Unidad ${name} reactivada: vuelve al armado.`,
    duplicateMessage: (value) => `El código ${value} ya existe en otra unidad.`,
  };

  const operatorSpec: CatalogListSpec = {
    list: 'operadores',
    title: 'Operadores',
    singular: 'operador',
    activeWord: 'activo',
    countNoun: 'operadores',
    primaryColumn: 'Nombre',
    secondaryColumn: 'Teléfono',
    primaryMono: false,
    secondaryMono: true,
    newLabel: '+ Nuevo operador',
    createTitle: 'Nuevo operador',
    editTitle: 'Editar operador',
    saveLabel: 'Guardar operador',
    formHint: 'El teléfono puede quedar vacío; el nombre no.',
    validationMessage: 'No se guardó el operador: revisa los campos marcados.',
    genericErrorMessage: 'No se guardó el operador.',
    empty: {
      title: 'Sin operadores en el catálogo.',
      consequence: 'El despacho no puede armar un viaje hasta que exista al menos un operador.',
      action: '+ Dar de alta el primer operador',
    },
    fields: [
      {
        name: 'fullName',
        label: 'Nombre completo',
        required: true,
        maxLength: 150,
        placeholder: 'Luis Ramírez',
      },
      {
        name: 'phone',
        label: 'Teléfono',
        required: false,
        optional: true,
        maxLength: 30,
        mono: true,
        placeholder: '477 123 4567',
      },
    ],
    rows: (catalogs ? sortedBy(catalogs.operators, (operator) => operator.fullName) : []).map(
      operatorRow,
    ),
    toValues: (row) => ({ fullName: row.primary, phone: row.secondary ?? '' }),
    createBody: (values) => ({
      fullName: values.fullName ?? '',
      phone: (values.phone ?? '').trim() || null,
    }),
    updateBody: (values) => ({
      fullName: values.fullName ?? '',
      phone: (values.phone ?? '').trim() || null,
    }),
    createdMessage: (name) => `Operador ${name} creado.`,
    updatedMessage: (name) => `Operador ${name} actualizado.`,
    deactivatedMessage: (name) =>
      `Operador ${name} desactivado: el armado deja de ofrecerlo. Un viaje abierto que lo usa sigue cerrable.`,
    reactivatedMessage: (name) => `Operador ${name} reactivado: vuelve al armado.`,
    duplicateMessage: (value) => `El nombre ${value} ya existe en otro operador.`,
  };

  const assistantSpec: CatalogListSpec = {
    list: 'ayudantes',
    title: 'Ayudantes',
    singular: 'ayudante',
    activeWord: 'activo',
    countNoun: 'ayudantes',
    primaryColumn: 'Nombre',
    secondaryColumn: null,
    primaryMono: false,
    secondaryMono: false,
    newLabel: '+ Nuevo ayudante',
    createTitle: 'Nuevo ayudante',
    editTitle: 'Editar ayudante',
    saveLabel: 'Guardar ayudante',
    formHint: 'Solo el nombre: el ayudante no tiene cuenta ni teléfono.',
    validationMessage: 'No se guardó el ayudante: revisa el campo marcado.',
    genericErrorMessage: 'No se guardó el ayudante.',
    empty: {
      title: 'Sin ayudantes en el catálogo.',
      consequence:
        'El supervisor no puede sumar ayudantes a un viaje hasta que exista al menos uno.',
      action: '+ Dar de alta el primer ayudante',
    },
    fields: [
      {
        name: 'fullName',
        label: 'Nombre completo',
        required: true,
        maxLength: 150,
        placeholder: 'Jorge Salas',
      },
    ],
    rows: (catalogs ? sortedBy(catalogs.assistants, (assistant) => assistant.fullName) : []).map(
      assistantRow,
    ),
    toValues: (row) => ({ fullName: row.primary }),
    createBody: (values) => ({ fullName: values.fullName ?? '' }),
    updateBody: (values) => ({ fullName: values.fullName ?? '' }),
    createdMessage: (name) => `Ayudante ${name} creado.`,
    updatedMessage: (name) => `Ayudante ${name} actualizado.`,
    deactivatedMessage: (name) =>
      `Ayudante ${name} desactivado: el armado deja de ofrecerlo. Un viaje abierto que lo usa sigue cerrable.`,
    reactivatedMessage: (name) => `Ayudante ${name} reactivado: vuelve al armado.`,
    duplicateMessage: (value) => `El nombre ${value} ya existe en otro ayudante.`,
  };

  const fuelStationSpec: CatalogListSpec = {
    list: 'gasolineras',
    title: 'Gasolineras',
    singular: 'gasolinera',
    activeWord: 'activa',
    countNoun: 'gasolineras',
    primaryColumn: 'Nombre',
    secondaryColumn: 'Pin',
    primaryMono: false,
    secondaryMono: true,
    newLabel: '+ Nueva gasolinera',
    createTitle: 'Nueva gasolinera',
    editTitle: 'Editar gasolinera',
    saveLabel: 'Guardar gasolinera',
    formHint: 'El pin se guarda una sola vez y el despacho lo reutiliza.',
    validationMessage: 'No se guardó la gasolinera: revisa los campos marcados.',
    genericErrorMessage: 'No se guardó la gasolinera.',
    pinLabel: 'Pin de la gasolinera',
    pinLetter: 'G',
    pinHint:
      'Haz clic en el mapa para marcar el punto exacto de carga, o escribe las coordenadas. El pin que se guarda es el que queda en el mapa.',
    empty: {
      title: 'Sin gasolineras en el catálogo.',
      consequence:
        'El supervisor no puede sumar una parada de combustible a un viaje hasta que exista al menos una gasolinera.',
      action: '+ Dar de alta la primera gasolinera',
    },
    fields: [
      {
        name: 'name',
        label: 'Nombre',
        required: true,
        maxLength: 150,
        placeholder: 'Pemex Blvd. Aeropuerto',
      },
      { name: 'lat', label: 'Latitud', required: true, maxLength: 14, kind: 'pin' },
    ],
    rows: (catalogs ? sortedBy(catalogs.fuelStations, (station) => station.name) : []).map(
      fuelStationRow,
    ),
    toValues: (row) => ({
      name: row.primary,
      lat: row.lat === null ? '' : row.lat.toFixed(6),
      lng: row.lng === null ? '' : row.lng.toFixed(6),
    }),
    createBody: (values) => ({
      name: (values.name ?? '').trim(),
      lat: numberOrNull(values.lat),
      lng: numberOrNull(values.lng),
    }),
    updateBody: (values) => ({
      name: (values.name ?? '').trim(),
      lat: numberOrNull(values.lat),
      lng: numberOrNull(values.lng),
    }),
    createdMessage: (name) => `Gasolinera ${name} creada.`,
    updatedMessage: (name) => `Gasolinera ${name} actualizada.`,
    deactivatedMessage: (name) =>
      `Gasolinera ${name} desactivada: el armado deja de ofrecerla como parada de combustible. Un viaje abierto que la usa sigue cerrable.`,
    reactivatedMessage: (name) => `Gasolinera ${name} reactivada: vuelve al armado.`,
    duplicateMessage: (value) => `El nombre ${value} ya existe en otra gasolinera.`,
  };

  const warehouseSpec: CatalogListSpec = {
    list: 'almacenes',
    title: 'Almacenes',
    singular: 'almacén',
    activeWord: 'activo',
    countNoun: 'almacenes',
    primaryColumn: 'Nombre',
    secondaryColumn: 'Pin',
    extraColumns: [{ key: 'loadingMinutes', header: 'Minutos de carga', mono: true }],
    primaryMono: false,
    secondaryMono: true,
    newLabel: '+ Nuevo almacén',
    createTitle: 'Nuevo almacén',
    editTitle: 'Editar almacén',
    saveLabel: 'Guardar almacén',
    formHint:
      'Cambiar los minutos o el pin no toca las paradas de los viajes ya guardados.',
    validationMessage: 'No se guardó el almacén: revisa los campos marcados.',
    genericErrorMessage: 'No se guardó el almacén.',
    pinLabel: 'Pin del almacén',
    pinLetter: 'A',
    pinHint:
      'Haz clic en el mapa para marcar el punto de carga, o escribe las coordenadas. El pin que se guarda es el que queda en el mapa.',
    empty: {
      title: 'Sin almacenes en el catálogo.',
      consequence:
        'El supervisor no puede sumar una parada de almacén a un viaje hasta que exista al menos uno.',
      action: '+ Dar de alta el primer almacén',
    },
    fields: [
      {
        name: 'name',
        label: 'Nombre',
        required: true,
        maxLength: 150,
        placeholder: 'Bodega Norte',
      },
      {
        name: 'loadingMinutes',
        label: 'Minutos de carga',
        required: false,
        optional: true,
        hint: 'De 1 a 480. Sin captura, el alta guarda 30 minutos y la edición conserva los actuales.',
        maxLength: 3,
        kind: 'number',
        min: 1,
        max: 480,
        placeholder: '30',
      },
      { name: 'lat', label: 'Latitud', required: true, maxLength: 14, kind: 'pin' },
    ],
    rows: (catalogs ? sortedBy(catalogs.warehouses, (warehouse) => warehouse.name) : []).map(
      warehouseRow,
    ),
    toValues: (row) => ({
      name: row.primary,
      loadingMinutes: row.loadingMinutes === null ? '' : String(row.loadingMinutes),
      lat: row.lat === null ? '' : row.lat.toFixed(6),
      lng: row.lng === null ? '' : row.lng.toFixed(6),
    }),
    createBody: (values) => {
      const minutes = numberOrNull(values.loadingMinutes);
      return {
        name: (values.name ?? '').trim(),
        lat: numberOrNull(values.lat),
        lng: numberOrNull(values.lng),
        // Sin minutos se omite la columna y la base aplica 30 (E09-REQ-16).
        ...(minutes === null ? {} : { loadingMinutes: minutes }),
      };
    },
    updateBody: (values) => {
      const minutes = numberOrNull(values.loadingMinutes);
      return {
        name: (values.name ?? '').trim(),
        lat: numberOrNull(values.lat),
        lng: numberOrNull(values.lng),
        ...(minutes === null ? {} : { loadingMinutes: minutes }),
      };
    },
    createdMessage: (name, entry) =>
      `Almacén ${name} creado: ${savedLoadingMinutes(entry)} minutos de carga.`,
    updatedMessage: (name, entry) =>
      `Almacén ${name} actualizado: ${savedLoadingMinutes(entry)} minutos de carga.`,
    deactivatedMessage: (name) =>
      `Almacén ${name} desactivado: el armado deja de ofrecerlo como parada. Un viaje abierto que lo usa sigue cerrable.`,
    reactivatedMessage: (name) => `Almacén ${name} reactivado: vuelve al armado.`,
    duplicateMessage: (value) => `El nombre ${value} ya existe en otro almacén.`,
  };

  if (tab !== undefined && !isCatalogTab(tab)) {
    // Ruta desconocida → `unidades` (E09-REQ-01).
    return <Navigate to="/admin/catalogos/unidades" replace />;
  }

  return (
    <AdminLayout>
      <div className="flex flex-col">
        <div>
          <h1 className="m-0 text-[22px] font-bold tracking-[-0.02em]">Catálogos operativos</h1>
          <p className="mt-1 mb-0 max-w-[74ch] text-[13px] text-[var(--ink-muted)]">
            Lo que el despacho puede armar. Desactivar una fila la retira del armado sin borrarla;
            los viajes abiertos que la usan siguen cerrables.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Catálogos operativos"
          className="mt-4 flex flex-wrap gap-0.5 border-b border-[var(--border)]"
        >
          {TAB_IDS.map((id, index) => {
            const selected = id === activeTab;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                id={`catalog-tab-${id}`}
                aria-selected={selected}
                aria-controls={selected ? `catalog-panel-${id}` : undefined}
                tabIndex={selected ? 0 : -1}
                ref={(element) => {
                  tabRefs.current[id] = element;
                }}
                onClick={() => requestTab(id)}
                onKeyDown={(event) => handleTabKeyDown(event, index)}
                className={`gk-focus -mb-px cursor-pointer rounded-t-[8px] border border-transparent px-3.5 py-2 text-[13px] font-semibold ${
                  selected
                    ? 'border-[var(--border)] border-b-[var(--card)] bg-[var(--card)] font-bold text-[var(--ink)]'
                    : 'text-[var(--ink-muted)]'
                }`}
              >
                {TAB_LABELS[id]}
                {id !== 'parametros' && (
                  <span className="tnum ml-1.5 text-[var(--ink-muted)]">
                    {counts[id] ?? '—'}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="mt-3.5 flex flex-col gap-3.5">
          {loadError && (
            <div
              role="alert"
              className="flex flex-wrap items-center gap-3 rounded-[8px] border border-[var(--border)] bg-[var(--danger-bg)] px-3.5 py-2.5 text-[13px] text-[var(--danger-fg)]"
            >
              <span className="mr-auto">No se pudieron cargar los catálogos.</span>
              <button
                type="button"
                onClick={() => void load()}
                className="gk-focus min-h-[30px] cursor-pointer rounded-[8px] border border-[var(--danger-fg)] bg-[var(--card)] px-2.5 text-[12px] font-semibold text-[var(--danger-fg)]"
              >
                Reintentar
              </button>
            </div>
          )}

          {activeTab === 'unidades' && referenceError && (
            <div
              role="alert"
              className="flex flex-wrap items-center gap-3 rounded-[8px] border border-[var(--border)] bg-[var(--danger-bg)] px-3.5 py-2.5 text-[13px] text-[var(--danger-fg)]"
            >
              <span className="mr-auto">No se pudieron cargar las referencias de combustible.</span>
              <button
                type="button"
                onClick={() => void load()}
                className="gk-focus min-h-[30px] cursor-pointer rounded-[8px] border border-[var(--danger-fg)] bg-[var(--card)] px-2.5 text-[12px] font-semibold text-[var(--danger-fg)]"
              >
                Reintentar
              </button>
            </div>
          )}

          {strip && (
            <div
              role={strip.kind === 'ok' ? 'status' : 'alert'}
              className={`flex flex-wrap items-start gap-2.5 rounded-[8px] border px-3.5 py-2.5 text-[13px] ${
                strip.kind === 'ok'
                  ? 'border-[var(--ok-fg)] bg-[var(--ok-bg)] text-[var(--ok-fg)]'
                  : 'border-[var(--danger-fg)] bg-[var(--danger-bg)] text-[var(--danger-fg)]'
              }`}
            >
              <span className="mt-px rounded-[4px] border border-current px-1.5 text-[10px] font-extrabold uppercase tracking-[0.06em]">
                {strip.kind === 'ok' ? 'Guardado' : 'Error'}
              </span>
              <span>{strip.text}</span>
            </div>
          )}

          <div
            role="tabpanel"
            id={`catalog-panel-${activeTab}`}
            aria-labelledby={`catalog-tab-${activeTab}`}
          >
            {activeTab === 'unidades' && (
              <CatalogListPanel
                key="unidades"
                spec={unitSpec}
                loading={loading}
                failed={loadFailed}
                unsavedWarning={pendingTab !== null}
                onDirtyChange={handleDirtyChange}
                onStrip={setStrip}
                onEntryCreated={applyEntry}
                onEntryUpdated={applyEntry}
              />
            )}
            {activeTab === 'operadores' && (
              <CatalogListPanel
                key="operadores"
                spec={operatorSpec}
                loading={loading}
                failed={loadFailed}
                unsavedWarning={pendingTab !== null}
                onDirtyChange={handleDirtyChange}
                onStrip={setStrip}
                onEntryCreated={applyEntry}
                onEntryUpdated={applyEntry}
              />
            )}
            {activeTab === 'ayudantes' && (
              <CatalogListPanel
                key="ayudantes"
                spec={assistantSpec}
                loading={loading}
                failed={loadFailed}
                unsavedWarning={pendingTab !== null}
                onDirtyChange={handleDirtyChange}
                onStrip={setStrip}
                onEntryCreated={applyEntry}
                onEntryUpdated={applyEntry}
              />
            )}
            {activeTab === 'gasolineras' && (
              <CatalogListPanel
                key="gasolineras"
                spec={fuelStationSpec}
                loading={loading}
                failed={loadFailed}
                unsavedWarning={pendingTab !== null}
                onDirtyChange={handleDirtyChange}
                onStrip={setStrip}
                onEntryCreated={applyEntry}
                onEntryUpdated={applyEntry}
              />
            )}
            {activeTab === 'almacenes' && (
              <CatalogListPanel
                key="almacenes"
                spec={warehouseSpec}
                loading={loading}
                failed={loadFailed}
                unsavedWarning={pendingTab !== null}
                onDirtyChange={handleDirtyChange}
                onStrip={setStrip}
                onEntryCreated={applyEntry}
                onEntryUpdated={applyEntry}
              />
            )}
            {activeTab === 'parametros' && (
              <DispatchSettingsPanel
                settings={catalogs?.settings ?? null}
                loading={loading}
                failed={loadFailed}
                unsavedWarning={pendingTab !== null}
                onDirtyChange={handleDirtyChange}
                onStrip={setStrip}
                onSaved={applySettings}
              />
            )}
          </div>
        </div>
      </div>
    </AdminLayout>
  );
}
