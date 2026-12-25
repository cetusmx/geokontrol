import type { KeyboardEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { ROLE_LABELS } from '@geokontrol/core';
import { useAuth } from '../../auth/AuthContext.js';
import { ThemeToggle } from '../../components/ThemeToggle.js';
import { TelefonosPanel } from './TelefonosPanel.js';

const TABS = [
  { id: 'evidencia', label: 'Evidencia', path: '/entregas' },
  { id: 'mostrador', label: 'Mostrador sin teléfono', path: '/entregas/mostrador' },
  { id: 'telefonos', label: 'Teléfonos', path: '/entregas/telefonos' },
] as const;

type EntregasTab = (typeof TABS)[number]['id'];

export function EntregasPage() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const role = user?.role;
  const isOwner = role === 'dueno';
  const isSupervisor = role === 'supervisor';

  if (location.pathname === '/entregas/') {
    return <Navigate to="/entregas" replace />;
  }

  const activeTab: EntregasTab = location.pathname.startsWith('/entregas/telefonos')
    ? 'telefonos'
    : location.pathname.startsWith('/entregas/mostrador')
      ? 'mostrador'
      : 'evidencia';

  if (isOwner && activeTab !== 'evidencia') {
    return <Navigate to="/entregas" replace />;
  }
  if (!isOwner && !isSupervisor) {
    return <Navigate to="/mostrador" replace />;
  }

  const visibleTabs = isOwner ? TABS.filter((tab) => tab.id === 'evidencia') : TABS;
  const subtitle = isOwner
    ? 'Consulta en solo lectura la evidencia de entrega, la tripulación vigente y su historial.'
    : 'Evidencia, captura en mostrador, teléfonos de campo y corrección de tripulación.';

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight') nextIndex = (index + 1) % visibleTabs.length;
    else if (event.key === 'ArrowLeft') {
      nextIndex = (index - 1 + visibleTabs.length) % visibleTabs.length;
    } else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = visibleTabs.length - 1;
    if (nextIndex === null) return;
    event.preventDefault();
    const target = visibleTabs[nextIndex]!;
    navigate(target.path);
    setTimeout(() => document.getElementById(`entregas-tab-${target.id}`)?.focus(), 0);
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
            {role ? `${ROLE_LABELS[role]} · Entregas` : 'Entregas'}
          </span>
        </div>

        <div className="flex items-center gap-3 text-[12.5px] text-[var(--ink-muted)]">
          {isSupervisor && (
            <Link
              to="/despacho"
              className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 font-semibold text-[var(--ink)]"
            >
              Despacho
            </Link>
          )}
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
            className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 font-semibold text-[var(--ink)]"
          >
            Dispositivos
          </Link>
          <Link
            to="/entregas"
            aria-current="page"
            className="gk-focus rounded-[8px] border border-[var(--primary)] bg-[var(--muted)] px-2.5 py-1 font-semibold text-[var(--ink)]"
          >
            Entregas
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
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="m-0 text-[11px] font-bold uppercase tracking-wide text-[var(--ink-muted)]">
              Entregas
            </p>
            <h1 className="m-0 text-[22px] font-bold tracking-[-0.02em]">Entrega firmada</h1>
            <p className="mt-1 max-w-[90ch] text-[13px] text-[var(--ink-muted)]">{subtitle}</p>
          </div>
          {isOwner && (
            <span className="rounded-full border border-dashed border-[var(--border)] px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide">
              solo lectura
            </span>
          )}
        </div>

        {!isOwner && (
          <div
            role="tablist"
            aria-label="Secciones de Entregas"
            className="flex flex-wrap gap-0.5 rounded-t-[10px] border border-[var(--border)] bg-[var(--card)] px-3 pt-2.5"
          >
            {visibleTabs.map((tab, index) => {
              const selected = tab.id === activeTab;
              return (
                <button
                  key={tab.id}
                  id={`entregas-tab-${tab.id}`}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  aria-controls={`entregas-panel-${tab.id}`}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => navigate(tab.path)}
                  onKeyDown={(event) => handleTabKeyDown(event, index)}
                  className={`-mb-px cursor-pointer rounded-t-[8px] border border-b-0 px-3 py-2 text-[13px] font-semibold ${
                    selected
                      ? 'border-[var(--border)] bg-[var(--card)] text-[var(--ink)]'
                      : 'border-transparent text-[var(--ink-muted)]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        )}

        <div
          id={`entregas-panel-${activeTab}`}
          role={isOwner ? undefined : 'tabpanel'}
          aria-labelledby={isOwner ? undefined : `entregas-tab-${activeTab}`}
        >
          {activeTab === 'telefonos' && isSupervisor ? (
            <TelefonosPanel />
          ) : activeTab === 'mostrador' && isSupervisor ? (
            <section className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-6">
              <h2 className="m-0 text-[17px] font-bold">Mostrador sin teléfono</h2>
              <p className="mt-2 text-[13px] text-[var(--ink-muted)]">
                La captura en mostrador con fotografía del documento firmado se habilita en
                E03-S4. La ruta, el guard y el shell quedan listos para esa historia.
              </p>
            </section>
          ) : (
            <section className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-6">
              <h2 className="m-0 text-[17px] font-bold">Evidencia de entrega</h2>
              <p className="mt-2 text-[13px] text-[var(--ink-muted)]">
                {isOwner
                  ? 'La consulta en solo lectura de la evidencia sincronizada, tripulación e historial se completa en E03-S4.'
                  : 'La consulta de evidencia sincronizada y la corrección de tripulación se completan en E03-S4 y E03-S5.'}
              </p>
            </section>
          )}
        </div>
      </main>
    </div>
  );
}
