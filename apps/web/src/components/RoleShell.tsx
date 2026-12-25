import { Link, useNavigate } from 'react-router-dom';
import { ROLE_LABELS, type Role } from '@geokontrol/core';
import { useAuth } from '../auth/AuthContext.js';
import { ThemeToggle } from './ThemeToggle.js';

interface RoleShellProps {
  expectedRole: Exclude<Role, 'administrador'>;
  title: string;
  subtitle: string;
}

export function RoleShell({ expectedRole, title, subtitle }: RoleShellProps) {
  const { user, companyConfigured, logout } = useAuth();
  const navigate = useNavigate();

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
            {ROLE_LABELS[expectedRole]}
          </span>
        </div>

        <div className="flex items-center gap-3 text-[12.5px] text-[var(--ink-muted)]">
          {(expectedRole === 'supervisor' || expectedRole === 'dueno') && (
            <>
              <Link
                to="/entregas"
                className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 font-semibold text-[var(--ink)]"
              >
                Entregas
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
            </>
          )}
          <ThemeToggle />
          <span>
            usuario: <strong className="font-mono text-[var(--ink)]">{user?.username}</strong>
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

      <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-4 p-6">
        {!companyConfigured && expectedRole === 'vendedor' && (
          <div
            role="status"
            className="rounded-[8px] border border-[var(--border)] bg-[var(--danger-bg)] px-4 py-3 text-[13px] text-[var(--danger-fg)]"
          >
            <strong>Centro de distribución sin configurar:</strong> solicita al administrador fijar el pin del centro en <code>/admin/empresa</code> antes de validar pedidos.
          </div>
        )}

        <section className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-6">
          <h1 className="m-0 text-[22px] font-bold tracking-[-0.02em]">{title}</h1>
          <p className="mt-2 text-[14px] text-[var(--ink-muted)]">{subtitle}</p>
        </section>
      </main>
    </div>
  );
}
