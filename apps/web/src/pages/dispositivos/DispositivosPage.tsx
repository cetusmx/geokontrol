import type { KeyboardEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import { ROLE_LABELS } from '@geokontrol/core';
import { useAuth } from '../../auth/AuthContext.js';
import { ThemeToggle } from '../../components/ThemeToggle.js';
import { InventoryPanel } from './InventoryPanel.js';

const TABS = [
  { id: 'inventario', label: 'Inventario', path: '/dispositivos' },
  { id: 'linea-diaria', label: 'Línea diaria', path: '/dispositivos/linea-diaria' },
  { id: 'puerta-fase-1', label: 'Puerta Fase 1', path: '/dispositivos/puerta-fase-1' },
] as const;

type DevicesTab = (typeof TABS)[number]['id'];

export function DispositivosPage() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const params = useParams<{ deviceId?: string }>();
  const role = user?.role;
  const isOwner = role === 'dueno';
  const canWrite = role === 'supervisor';

  const isVerification = location.pathname.startsWith('/dispositivos/verificacion/');
  const activeTab: DevicesTab = location.pathname.startsWith('/dispositivos/linea-diaria')
    ? 'linea-diaria'
    : location.pathname.startsWith('/dispositivos/puerta-fase-1')
      ? 'puerta-fase-1'
      : 'inventario';

  if (!isVerification && location.pathname === '/dispositivos/') {
    return <Navigate to="/dispositivos" replace />;
  }

  const subtitle = isOwner
    ? 'Consulta en solo lectura los localizadores, su verificación, la línea diaria y la puerta Fase 1.'
    : 'Administra localizadores, verifica su instalación en sitio, vigila su salud, la línea diaria y la puerta Fase 1.';

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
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
    navigate(target.path);
    setTimeout(() => document.getElementById(`devices-tab-${target.id}`)?.focus(), 0);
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
            {role ? `${ROLE_LABELS[role]} · Dispositivos` : 'Dispositivos'}
          </span>
        </div>

        <div className="flex items-center gap-3 text-[12.5px] text-[var(--ink-muted)]">
          <Link
            to="/despacho"
            className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 font-semibold text-[var(--ink)]"
          >
            Ir al despacho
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
            to="/analisis"
            className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 font-semibold text-[var(--ink)]"
          >
            Análisis
          </Link>
          <Link
            to="/dispositivos"
            aria-current="page"
            className="gk-focus rounded-[8px] border border-[var(--primary)] bg-[var(--muted)] px-2.5 py-1 font-semibold text-[var(--ink)]"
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

      <main className="mx-auto flex w-full max-w-[1380px] flex-1 flex-col gap-3 px-4 py-5">
        {isVerification ? (
          <>
            <Link
              to="/dispositivos"
              className="gk-focus w-fit text-[12.5px] font-semibold text-[var(--primary)] underline"
            >
              Volver a Inventario
            </Link>
            <div>
              <p className="m-0 text-[11px] font-bold uppercase tracking-wide text-[var(--ink-muted)]">
                Dispositivos · Verificación en sitio
              </p>
              <h1 className="m-0 text-[22px] font-bold tracking-[-0.02em]">
                Verificación en sitio ·{' '}
                <span className="font-mono text-[19px]">{params.deviceId ?? ''}</span>
              </h1>
              <p className="mt-1 mb-0 max-w-[82ch] text-[13px] text-[var(--ink-muted)]">
                Cinco comprobaciones en orden, dos fotos obligatorias de montaje y fusible y
                revisión del mismo día por una segunda persona.
              </p>
            </div>
            <section className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-4 text-[13px] text-[var(--ink-muted)]">
              La verificación en sitio se habilita en una historia posterior de Dispositivos.
            </section>
          </>
        ) : (
          <>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="m-0 text-[11px] font-bold uppercase tracking-wide text-[var(--ink-muted)]">
                  Dispositivos
                </p>
                <h1 className="m-0 text-[22px] font-bold tracking-[-0.02em]">Dispositivos</h1>
                <p className="mt-1 mb-0 max-w-[82ch] text-[13px] text-[var(--ink-muted)]">
                  {subtitle}
                </p>
              </div>
              {isOwner && (
                <span className="rounded-full bg-[var(--muted)] px-2.5 py-1 text-[11.5px] font-bold text-[var(--ink)]">
                  solo lectura
                </span>
              )}
            </div>

            <div
              role="tablist"
              aria-label="Dispositivos"
              className="flex flex-wrap gap-0.5 border-b border-[var(--border)]"
            >
              {TABS.map((entry, index) => {
                const selected = entry.id === activeTab;
                return (
                  <button
                    key={entry.id}
                    type="button"
                    role="tab"
                    id={`devices-tab-${entry.id}`}
                    aria-selected={selected}
                    tabIndex={selected ? 0 : -1}
                    onClick={() => navigate(entry.path)}
                    onKeyDown={(event) => handleTabKeyDown(event, index)}
                    className={`gk-focus -mb-px cursor-pointer rounded-t-[8px] border border-transparent px-3.5 py-2 text-[13px] font-semibold ${
                      selected
                        ? 'border-[var(--border)] border-b-[var(--card)] bg-[var(--card)] font-bold text-[var(--ink)]'
                        : 'text-[var(--ink-muted)]'
                    }`}
                  >
                    {entry.label}
                  </button>
                );
              })}
            </div>

            <div
              role="tabpanel"
              id={`devices-panel-${activeTab}`}
              aria-labelledby={`devices-tab-${activeTab}`}
            >
              {activeTab === 'inventario' && <InventoryPanel canWrite={canWrite} />}
              {activeTab === 'linea-diaria' && (
                <section className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-4 text-[13px] text-[var(--ink-muted)]">
                  <h2 className="m-0 text-[16px] font-bold text-[var(--ink)]">
                    Línea diaria de equipos sin reporte
                  </h2>
                  <p className="mt-1 mb-0">
                    Esta pestaña se habilita en una historia posterior de Dispositivos.
                  </p>
                </section>
              )}
              {activeTab === 'puerta-fase-1' && (
                <section className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-4 text-[13px] text-[var(--ink-muted)]">
                  <h2 className="m-0 text-[16px] font-bold text-[var(--ink)]">Puerta entre fases · Fase 1</h2>
                  <p className="mt-1 mb-0">
                    Esta pestaña se habilita en una historia posterior de Dispositivos.
                  </p>
                </section>
              )}
            </div>
          </>
        )}
      </main>
    </div>
  );
}
