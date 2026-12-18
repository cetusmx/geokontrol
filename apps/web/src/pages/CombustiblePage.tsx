import type { KeyboardEvent } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { ROLE_LABELS } from '@geokontrol/core';
import { useAuth } from '../auth/AuthContext.js';
import { ThemeToggle } from '../components/ThemeToggle.js';
import { CargasPanel } from './combustible/CargasPanel.js';
import { TramosPanel } from './combustible/TramosPanel.js';
import { VistaGlobalPanel } from './combustible/VistaGlobalPanel.js';

const TABS = [
  { id: 'tramos', label: 'Tramos' },
  { id: 'cargas', label: 'Cargas' },
  { id: 'global', label: 'Vista global' },
] as const;

type FuelTab = (typeof TABS)[number]['id'];

function isFuelTab(value: string | undefined): value is FuelTab {
  return value === 'tramos' || value === 'cargas' || value === 'global';
}

export function CombustiblePage() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const { tab } = useParams<{ tab?: string }>();
  const role = user?.role;
  const isOwner = role === 'dueno';
  const canWrite = role === 'supervisor';
  const defaultTab: FuelTab = isOwner ? 'global' : 'tramos';
  const activeTab: FuelTab = isFuelTab(tab) ? tab : defaultTab;

  if (tab === undefined || !isFuelTab(tab)) {
    return <Navigate to={`/combustible/${defaultTab}`} replace />;
  }

  const subtitle = isOwner
    ? 'Consulta en solo lectura el consumo de cada unidad contra su referencia.'
    : 'Captura cargas y revisa el consumo de cada tramo contra su referencia.';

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
    navigate(`/combustible/${target.id}`);
    setTimeout(() => document.getElementById(`fuel-tab-${target.id}`)?.focus(), 0);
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
            {role ? `${ROLE_LABELS[role]} · Combustible` : 'Combustible'}
          </span>
        </div>

        <div className="flex items-center gap-3 text-[12.5px] text-[var(--ink-muted)]">
          <button
            type="button"
            onClick={() => navigate('/despacho')}
            className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 font-semibold text-[var(--ink)]"
          >
            Ir al despacho
          </button>
          <button
            type="button"
            onClick={() => navigate('/monitoreo')}
            className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 font-semibold text-[var(--ink)]"
          >
            Mapa en vivo
          </button>
          <button
            type="button"
            onClick={() => navigate('/analisis')}
            className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 font-semibold text-[var(--ink)]"
          >
            Análisis
          </button>
          <button
            type="button"
            onClick={() => navigate('/dispositivos')}
            className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 font-semibold text-[var(--ink)]"
          >
            Dispositivos
          </button>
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
        <div>
          <h1 className="m-0 text-[22px] font-bold tracking-[-0.02em]">Combustible</h1>
          <p className="mt-1 mb-0 max-w-[82ch] text-[13px] text-[var(--ink-muted)]">{subtitle}</p>
        </div>

        <div
          role="tablist"
          aria-label="Combustible"
          className="flex flex-wrap gap-0.5 border-b border-[var(--border)]"
        >
          {TABS.map((entry, index) => {
            const selected = entry.id === activeTab;
            return (
              <button
                key={entry.id}
                type="button"
                role="tab"
                id={`fuel-tab-${entry.id}`}
                aria-selected={selected}
                tabIndex={selected ? 0 : -1}
                onClick={() => navigate(`/combustible/${entry.id}`)}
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

        <div role="tabpanel" id={`fuel-panel-${activeTab}`} aria-labelledby={`fuel-tab-${activeTab}`}>
          {activeTab === 'cargas' && (
            <CargasPanel
              canWrite={canWrite}
              username={user?.username ?? ''}
            />
          )}
          {activeTab === 'tramos' && <TramosPanel canWrite={canWrite} />}
          {activeTab === 'global' && <VistaGlobalPanel />}
        </div>
      </main>
    </div>
  );
}
