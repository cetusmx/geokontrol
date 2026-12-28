import { useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ROLE_LABELS } from '@geokontrol/core';
import { useAuth } from '../../../auth/AuthContext.js';
import { ThemeToggle } from '../../../components/ThemeToggle.js';
import { Pill } from './components.js';

export type DecisionTab = 'decisiones' | 'trimestral';

const TABS: Array<{ id: DecisionTab; label: string; to: string }> = [
  { id: 'decisiones', label: 'Decisiones de gerencia', to: '/analisis/comparacion-historica/decisiones' },
  { id: 'trimestral', label: 'Vista trimestral', to: '/analisis/comparacion-historica/trimestral' },
];

export function E06DecisionShell({
  activeTab,
  title,
  subtitle,
  headMeta,
  children,
}: {
  activeTab: DecisionTab;
  title: string;
  subtitle: string;
  headMeta?: ReactNode;
  children: ReactNode;
}) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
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
          <ThemeToggle />
          <span>
            usuario:{' '}
            <strong className="font-mono text-[var(--ink)]">{user?.username}</strong>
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
          <Link
            to="/analisis/planeado-contra-real"
            className="gk-focus mb-1 block rounded-[8px] px-2.5 py-2 text-[13.5px] font-semibold text-[var(--ink)]"
          >
            Planeado contra real
          </Link>
          <Link
            to="/analisis/comparacion-historica/informe"
            className="gk-focus mb-1 block rounded-[8px] bg-[var(--muted)] px-2.5 py-2 text-[13.5px] font-semibold text-[var(--primary)] shadow-[inset_3px_0_0_var(--primary)]"
          >
            Comparación histórica
          </Link>
          <div className="mt-2 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-2.5 text-[11.5px] leading-[1.35] text-[var(--ink-muted)]">
            {user?.role === 'dueno'
              ? 'El dueño consulta el informe cerrado y registra decisiones de gerencia. Registrar una decisión no modifica datos operativos ni métricas.'
              : 'Misma vista que el dueño, en solo lectura. Solo el dueño registra, edita borradores y publica decisiones.'}
          </div>
        </aside>

        <main className="min-w-0 flex-1 px-5 py-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="m-0 mb-0.5 text-[11px] font-bold uppercase tracking-[0.05em] text-[var(--ink-muted)]">
                Análisis / Comparación histórica
              </p>
              <h1 className="m-0 text-[22px] font-bold tracking-[-0.02em]">{title}</h1>
              <p className="mt-1 mb-0 max-w-[95ch] text-[13px] text-[var(--ink-muted)]">
                {subtitle}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {user?.role === 'supervisor' ? <Pill variant="neutral">solo lectura</Pill> : null}
              {headMeta}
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

          <div
            role="tablist"
            aria-label="Comparación histórica"
            className="mt-3.5 flex flex-wrap gap-0.5 border-b border-[var(--border)] px-1 pt-2"
          >
            <Link
              role="tab"
              aria-selected="false"
              to="/analisis/comparacion-historica/informe"
              className="gk-focus -mb-px px-3 py-2 text-[13px] font-semibold text-[var(--ink-muted)]"
            >
              Informe mensual
            </Link>
            {TABS.map((tab) => {
              const active = tab.id === activeTab;
              return (
                <Link
                  key={tab.id}
                  role="tab"
                  aria-selected={active ? 'true' : 'false'}
                  to={tab.to}
                  className={
                    active
                      ? 'gk-focus -mb-px rounded-t-[8px] border border-[var(--border)] border-b-[var(--card)] bg-[var(--card)] px-3 py-2 text-[13px] font-bold text-[var(--ink)]'
                      : 'gk-focus -mb-px px-3 py-2 text-[13px] font-semibold text-[var(--ink-muted)]'
                  }
                >
                  {tab.label}
                </Link>
              );
            })}
          </div>

          <div className="mt-3 flex flex-col gap-3">{children}</div>
        </main>
      </div>
    </div>
  );
}
