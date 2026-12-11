import React, { useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext.js';
import { ThemeToggle } from './ThemeToggle.js';

export function AdminLayout({ children }: { children: React.ReactNode }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(true);

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  return (
    <div className="flex min-h-screen flex-col bg-[var(--surface)] text-[var(--ink)]">
      <header className="flex h-[52px] shrink-0 items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--card)] px-4">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setSidebarOpen((prev) => !prev)}
            aria-label="Alternar barra lateral"
            aria-expanded={sidebarOpen}
            className="gk-focus inline-flex h-8 min-w-8 cursor-pointer items-center justify-center rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 text-xs font-semibold text-[var(--ink)]"
          >
            ☰
          </button>
          <div className="grid h-[26px] w-[26px] place-items-center rounded-[8px] bg-[var(--primary)] text-[13px] font-extrabold text-[var(--primary-fg)]">
            G
          </div>
          <span className="text-[15px] font-bold tracking-[-0.01em]">Geokontrol</span>
          <span className="rounded-full bg-[var(--muted)] px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-[0.04em] text-[var(--ink)]">
            Administrador
          </span>
        </div>

        <div className="flex items-center gap-3 text-[12.5px] text-[var(--ink-muted)]">
          <ThemeToggle />
          <span>
            admin: <strong className="font-mono text-[var(--ink)]">{user?.username}</strong>
          </span>
          <button
            type="button"
            onClick={handleLogout}
            className="gk-focus h-8 cursor-pointer rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 text-[12.5px] font-semibold text-[var(--ink)]"
          >
            Cerrar sesión
          </button>
        </div>
      </header>

      <div className="flex flex-1 flex-col md:flex-row">
        <aside
          aria-label="Menú de administración"
          data-collapsed={!sidebarOpen}
          style={{ width: sidebarOpen ? '205px' : '0px' }}
          className={`shrink-0 border-b border-[var(--border)] bg-[var(--card)] transition-all duration-150 md:border-b-0 md:border-r ${
            sidebarOpen
              ? 'flex flex-col gap-1 px-2.5 py-3.5'
              : 'hidden md:block md:overflow-hidden md:border-r-0 md:p-0'
          }`}
        >
          <div className="px-2.5 pb-1 pt-1.5 text-[11px] font-bold uppercase tracking-[0.04em] text-[var(--ink-muted)]">
            Administración
          </div>
          <NavLink
            to="/admin/cuentas"
            className={({ isActive }) =>
              `gk-focus flex w-full items-center justify-between rounded-[8px] px-2.5 py-2 text-[13.5px] font-semibold ${
                isActive
                  ? 'bg-[var(--muted)] text-[var(--primary)] shadow-[inset_3px_0_0_var(--primary)]'
                  : 'text-[var(--ink)] hover:bg-[var(--surface)]'
              }`
            }
          >
            <span>Cuentas y roles</span>
          </NavLink>
          <NavLink
            to="/admin/empresa"
            className={({ isActive }) =>
              `gk-focus flex w-full items-center justify-between rounded-[8px] px-2.5 py-2 text-[13.5px] font-semibold ${
                isActive
                  ? 'bg-[var(--muted)] text-[var(--primary)] shadow-[inset_3px_0_0_var(--primary)]'
                  : 'text-[var(--ink)] hover:bg-[var(--surface)]'
              }`
            }
          >
            <span>Empresa y centro</span>
          </NavLink>
          <NavLink
            to="/admin/catalogos"
            className={({ isActive }) =>
              `gk-focus flex w-full items-center justify-between rounded-[8px] px-2.5 py-2 text-[13.5px] font-semibold ${
                isActive
                  ? 'bg-[var(--muted)] text-[var(--primary)] shadow-[inset_3px_0_0_var(--primary)]'
                  : 'text-[var(--ink)] hover:bg-[var(--surface)]'
              }`
            }
          >
            <span>Catálogos operativos</span>
          </NavLink>
          <div className="mt-auto rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-2.5 text-[11.5px] text-[var(--ink-muted)]">
            Sin permisos operativos ni de auditoría de viajes (<code>AD-14</code>).
          </div>
        </aside>

        <main className="min-w-0 flex-1 p-5 md:px-6 md:py-5">{children}</main>
      </div>
    </div>
  );
}
