import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import type {
  AdminAssistant,
  AdminCatalogs,
  AdminOperator,
  AdminUnit,
} from '@geokontrol/core';
import { AdminLayout } from '../components/AdminLayout.js';
import { api, type AdminCatalogEntry } from '../lib/api.js';
import {
  CatalogListPanel,
  type CatalogListSpec,
  type CatalogRowView,
  type CatalogStrip,
} from './admin/CatalogListPanel.js';
import { DeferredCatalogPanel, type DeferredCatalogTab } from './admin/DeferredCatalogPanel.js';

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

function unitRow(unit: AdminUnit): CatalogRowView {
  return {
    id: unit.id,
    primary: unit.code,
    secondary: unit.plate,
    isActive: unit.isActive,
    updatedAt: unit.updatedAt,
    updatedByName: unit.updatedByName,
  };
}

function operatorRow(operator: AdminOperator): CatalogRowView {
  return {
    id: operator.id,
    primary: operator.fullName,
    secondary: operator.phone,
    isActive: operator.isActive,
    updatedAt: operator.updatedAt,
    updatedByName: operator.updatedByName,
  };
}

function assistantRow(assistant: AdminAssistant): CatalogRowView {
  return {
    id: assistant.id,
    primary: assistant.fullName,
    secondary: null,
    isActive: assistant.isActive,
    updatedAt: assistant.updatedAt,
    updatedByName: assistant.updatedByName,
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
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [strip, setStrip] = useState<CatalogStrip | null>(null);
  const [dirty, setDirty] = useState(false);
  const [pendingTab, setPendingTab] = useState<CatalogTab | null>(null);

  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const next = await api.getAdminCatalogs();
      setCatalogs(next);
      setLoadError(false);
    } catch {
      setLoadError(true);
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
      if (activeTab === 'ayudantes' && !isUnit(entry) && !isOperator(entry)) {
        return {
          ...prev,
          assistants: sortedBy(replaceOrAppend(prev.assistants, entry), (a) => a.fullName),
        };
      }
      return prev;
    });
    // Si la carga inicial falló no hay lista donde insertar la fila: se relee
    // para que el guardado se vea en su lugar y la franja `danger` se apague.
    if (catalogs === null) void load();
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
    ],
    rows: (catalogs ? sortedBy(catalogs.units, (unit) => unit.code) : []).map(unitRow),
    toValues: (row) => ({ code: row.primary, plate: row.secondary ?? '' }),
    createBody: (values) => ({
      code: values.code ?? '',
      plate: (values.plate ?? '').trim() || null,
    }),
    updateBody: (values) => ({
      code: values.code ?? '',
      plate: (values.plate ?? '').trim() || null,
    }),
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
            {activeTab !== 'unidades' &&
              activeTab !== 'operadores' &&
              activeTab !== 'ayudantes' && (
                <DeferredCatalogPanel
                  tab={activeTab as DeferredCatalogTab}
                  catalogs={catalogs}
                  loading={loading}
                  failed={loadFailed}
                />
              )}
          </div>
        </div>
      </div>
    </AdminLayout>
  );
}
