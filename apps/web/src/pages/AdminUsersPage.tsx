import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  ROLES,
  ROLE_LABELS,
  validatePasswordPolicy,
  type Role,
  type UserSummary,
} from '@geokontrol/core';
import { api, formatApiError } from '../lib/api.js';
import { AdminLayout } from '../components/AdminLayout.js';

function generateTempPassword(): string {
  const bytes = new Uint32Array(2);
  crypto.getRandomValues(bytes);
  const part = (n: number) => String(n % 10000).padStart(4, '0');
  return `GK-${part(bytes[0]!)}-${part(bytes[1]!)}!`;
}

export function AdminUsersPage() {
  const [users, setUsers] = useState<UserSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [okBanner, setOkBanner] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [newUsername, setNewUsername] = useState('');
  const [newFullName, setNewFullName] = useState('');
  const [newRole, setNewRole] = useState<Role>('vendedor');
  const [newTempPassword, setNewTempPassword] = useState('');
  const [createError, setCreateError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const [resetTarget, setResetTarget] = useState<UserSummary | null>(null);
  const [resetPassword, setResetPassword] = useState('');
  const [resetError, setResetError] = useState<string | null>(null);
  const [resetting, setResetting] = useState(false);
  const [copied, setCopied] = useState(false);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.listUsers({ limit: 100 });
      setUsers(res.items);
    } catch (err) {
      setErrorBanner(formatApiError(err, 'No se pudo cargar la lista de cuentas.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  const openCreateModal = () => {
    setResetTarget(null);
    setNewUsername('');
    setNewFullName('');
    setNewRole('vendedor');
    setNewTempPassword(generateTempPassword());
    setCreateError(null);
    setCreateOpen(true);
  };

  const openResetModal = (target: UserSummary) => {
    setCreateOpen(false);
    setResetTarget(target);
    setResetPassword(generateTempPassword());
    setResetError(null);
    setCopied(false);
  };

  const handleCreateSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setCreateError(null);

    const policy = validatePasswordPolicy(newTempPassword);
    if (!policy.valid) {
      setCreateError(policy.violations[0] ?? 'La contraseña temporal no cumple la política mínima.');
      return;
    }

    setCreating(true);
    try {
      const res = await api.createUser({
        username: newUsername.trim().toLowerCase(),
        fullName: newFullName.trim(),
        role: newRole,
        temporaryPassword: newTempPassword,
      });
      setUsers((prev) => [res.user, ...prev]);
      setCreateOpen(false);
      setErrorBanner(null);
      setOkBanner(`Cuenta '${res.user.username}' creada con cambio obligatorio pendiente.`);
    } catch (err) {
      setCreateError(formatApiError(err, 'Error al crear la cuenta.'));
    } finally {
      setCreating(false);
    }
  };

  const handleResetSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!resetTarget) return;
    setResetError(null);

    const policy = validatePasswordPolicy(resetPassword);
    if (!policy.valid) {
      setResetError(policy.violations[0] ?? 'La contraseña temporal no cumple la política mínima.');
      return;
    }

    setResetting(true);
    try {
      const res = await api.resetUserPassword(resetTarget.id, {
        temporaryPassword: resetPassword,
      });
      setUsers((prev) => prev.map((u) => (u.id === res.user.id ? res.user : u)));
      setResetTarget(null);
      setErrorBanner(null);
      setOkBanner(
        `Contraseña temporal emitida para '${res.user.username}'. Sesiones previas revocadas.`,
      );
    } catch (err) {
      setResetError(formatApiError(err, 'No se pudo emitir la contraseña temporal.'));
    } finally {
      setResetting(false);
    }
  };

  const handleToggleStatus = async (target: UserSummary) => {
    setErrorBanner(null);
    setOkBanner(null);
    const nextStatus = target.status === 'active' ? 'inactive' : 'active';
    try {
      const res = await api.updateUser(target.id, { status: nextStatus });
      setUsers((prev) => prev.map((u) => (u.id === res.user.id ? res.user : u)));
      setOkBanner(
        nextStatus === 'inactive'
          ? `Cuenta '${res.user.username}' desactivada y sesiones revocadas.`
          : `Cuenta '${res.user.username}' reactivada.`,
      );
    } catch (err) {
      setErrorBanner(formatApiError(err, 'No se pudo actualizar el estado de la cuenta.'));
    }
  };

  const handleRoleChange = async (target: UserSummary, nextRole: Role) => {
    if (nextRole === target.role) return;
    setErrorBanner(null);
    setOkBanner(null);
    try {
      const res = await api.updateUser(target.id, { role: nextRole });
      setUsers((prev) => prev.map((u) => (u.id === res.user.id ? res.user : u)));
      setOkBanner(
        `Rol de '${res.user.username}' actualizado a ${ROLE_LABELS[nextRole]}. Sesiones previas revocadas.`,
      );
    } catch (err) {
      setErrorBanner(formatApiError(err, 'No se pudo cambiar el rol de la cuenta.'));
    }
  };

  return (
    <AdminLayout>
      <div className="flex flex-col gap-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="m-0 text-[20px] font-bold tracking-[-0.02em]">Cuentas y roles</h1>
            <p className="mt-0.5 text-[13px] text-[var(--ink-muted)]">
              Cuentas individuales con rol fijo. Desactivar, cambiar rol o emitir contraseña temporal revoca sesiones activas al instante.
            </p>
          </div>
          <button
            type="button"
            onClick={openCreateModal}
            className="gk-focus min-h-[36px] cursor-pointer rounded-[8px] border-0 bg-[var(--primary)] px-3.5 text-[13px] font-semibold text-[var(--primary-fg)]"
          >
            + Nueva cuenta
          </button>
        </div>

        {errorBanner && (
          <div
            role="alert"
            className="rounded-[8px] border border-[var(--border)] bg-[var(--danger-bg)] px-3.5 py-2.5 text-[13px] text-[var(--danger-fg)]"
          >
            <strong>Operación rechazada:</strong> {errorBanner}
          </div>
        )}

        {okBanner && (
          <div
            role="status"
            className="rounded-[8px] border border-[var(--border)] bg-[var(--ok-bg)] px-3.5 py-2.5 text-[13px] text-[var(--ok-fg)]"
          >
            {okBanner}
          </div>
        )}

        <div className="overflow-x-auto rounded-[12px] border border-[var(--border)] bg-[var(--card)]">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-[var(--border)] bg-[var(--surface)] text-[11px] font-bold uppercase tracking-[0.04em] text-[var(--ink-muted)]">
                <th className="px-3 py-2.5">Username</th>
                <th className="px-3 py-2.5">Nombre</th>
                <th className="px-3 py-2.5">Rol fijo</th>
                <th className="px-3 py-2.5">Estado</th>
                <th className="px-3 py-2.5">Seguridad</th>
                <th className="px-3 py-2.5">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-3 py-6 text-center text-[13px] text-[var(--ink-muted)]">
                    Cargando cuentas...
                  </td>
                </tr>
              ) : users.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-3 py-6 text-center text-[13px] text-[var(--ink-muted)]">
                    No hay cuentas registradas.
                  </td>
                </tr>
              ) : (
                users.map((u) => (
                  <tr
                    key={u.id}
                    className={`border-b border-[var(--border)] text-[13px] last:border-b-0 ${
                      u.status === 'inactive' ? 'opacity-70' : ''
                    }`}
                  >
                    <td className="px-3 py-2.5 font-mono text-[13px] font-semibold">{u.username}</td>
                    <td className="px-3 py-2.5">{u.fullName}</td>
                    <td className="px-3 py-2.5">
                      <select
                        aria-label={`Rol de ${u.username}`}
                        value={u.role}
                        onChange={(e) => void handleRoleChange(u, e.target.value as Role)}
                        className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-[12px] font-semibold text-[var(--ink)]"
                      >
                        {ROLES.map((r) => (
                          <option key={r} value={r}>
                            {ROLE_LABELS[r]}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`inline-block rounded-full px-2.5 py-0.5 text-[11.5px] font-bold ${
                          u.status === 'active'
                            ? 'bg-[var(--ok-bg)] text-[var(--ok-fg)]'
                            : 'bg-[var(--muted)] text-[var(--ink)]'
                        }`}
                      >
                        {u.status === 'active' ? 'Activo' : 'Inactivo'}
                      </span>
                    </td>
                    <td className="px-3 py-2.5">
                      {u.mustChangePassword ? (
                        <span className="inline-block rounded-full bg-[var(--warn-bg)] px-2.5 py-0.5 text-[11.5px] font-bold text-[var(--warn-fg)]">
                          Cambio obligatorio pendiente
                        </span>
                      ) : u.status === 'inactive' ? (
                        <span className="text-[12.5px] text-[var(--ink-muted)]">
                          Sesiones revocadas
                        </span>
                      ) : (
                        <span className="text-[12.5px] text-[var(--ink-muted)]">
                          Clave definida
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => openResetModal(u)}
                          className="gk-focus min-h-[30px] cursor-pointer rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 text-[12px] font-semibold text-[var(--ink)]"
                        >
                          Clave temporal
                        </button>
                        {u.status === 'active' ? (
                          <button
                            type="button"
                            onClick={() => void handleToggleStatus(u)}
                            className="gk-focus min-h-[30px] cursor-pointer rounded-[8px] border border-[var(--danger-fg)] bg-[var(--danger-bg)] px-2.5 text-[12px] font-semibold text-[var(--danger-fg)]"
                          >
                            Desactivar
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void handleToggleStatus(u)}
                            className="gk-focus min-h-[30px] cursor-pointer rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 text-[12px] font-semibold text-[var(--ink)]"
                          >
                            Reactivar
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {createOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-create-title"
          className="fixed inset-0 z-20 flex items-center justify-center bg-slate-900/55 p-5"
        >
          <form
            onSubmit={handleCreateSubmit}
            className="flex w-full max-w-[460px] flex-col gap-3 rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-5"
          >
            <div className="flex items-center justify-between">
              <h2 id="modal-create-title" className="m-0 text-[16px] font-bold">
                Nueva cuenta de usuario
              </h2>
              <button
                type="button"
                aria-label="Cerrar modal"
                onClick={() => setCreateOpen(false)}
                className="gk-focus min-h-[30px] cursor-pointer rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 text-xs font-semibold text-[var(--ink)]"
              >
                ✕
              </button>
            </div>

            {createError && (
              <div
                role="alert"
                className="rounded-[8px] border border-[var(--border)] bg-[var(--danger-bg)] px-3 py-2 text-[12.5px] text-[var(--danger-fg)]"
              >
                {createError}
              </div>
            )}

            <div className="flex flex-col gap-1">
              <label htmlFor="create-username" className="text-[12px] font-semibold">
                Username único *
              </label>
              <input
                id="create-username"
                required
                value={newUsername}
                onChange={(e) => setNewUsername(e.target.value)}
                placeholder="a.gutierrez"
                className="gk-focus min-h-[36px] rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 font-mono text-[13.5px] text-[var(--ink)]"
              />
            </div>

            <div className="flex flex-col gap-1">
              <label htmlFor="create-fullname" className="text-[12px] font-semibold">
                Nombre completo *
              </label>
              <input
                id="create-fullname"
                required
                value={newFullName}
                onChange={(e) => setNewFullName(e.target.value)}
                placeholder="Andrea Gutiérrez"
                className="gk-focus min-h-[36px] rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 text-[13.5px] text-[var(--ink)]"
              />
            </div>

            <div className="flex flex-col gap-1">
              <label htmlFor="create-role" className="text-[12px] font-semibold">
                Rol fijo *
              </label>
              <select
                id="create-role"
                value={newRole}
                onChange={(e) => setNewRole(e.target.value as Role)}
                className="gk-focus min-h-[36px] rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 text-[13.5px] text-[var(--ink)]"
              >
                {ROLES.map((r) => (
                  <option key={r} value={r}>
                    {ROLE_LABELS[r]}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1">
              <label htmlFor="create-temp-password" className="text-[12px] font-semibold">
                Contraseña temporal inicial * (mínimo 10 caracteres)
              </label>
              <div className="flex gap-2">
                <input
                  id="create-temp-password"
                  required
                  value={newTempPassword}
                  onChange={(e) => setNewTempPassword(e.target.value)}
                  className="gk-focus min-h-[36px] flex-1 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 font-mono text-[13.5px] text-[var(--ink)]"
                />
                <button
                  type="button"
                  onClick={() => setNewTempPassword(generateTempPassword())}
                  className="gk-focus min-h-[36px] cursor-pointer rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2.5 text-[12px] font-semibold text-[var(--ink)]"
                >
                  Generar
                </button>
              </div>
            </div>

            <p className="m-0 text-[12px] text-[var(--ink-muted)]">
              La persona deberá cambiar esta contraseña temporal al iniciar sesión por primera vez.
            </p>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="gk-focus min-h-[34px] cursor-pointer rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3 text-[12.5px] font-semibold text-[var(--ink)]"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={creating}
                className="gk-focus min-h-[36px] cursor-pointer rounded-[8px] border-0 bg-[var(--primary)] px-3.5 text-[13px] font-semibold text-[var(--primary-fg)] disabled:opacity-60"
              >
                {creating ? 'Creando...' : 'Crear cuenta'}
              </button>
            </div>
          </form>
        </div>
      )}

      {resetTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-reset-title"
          className="fixed inset-0 z-20 flex items-center justify-center bg-slate-900/55 p-5"
        >
          <form
            onSubmit={handleResetSubmit}
            className="flex w-full max-w-[460px] flex-col gap-3 rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-5"
          >
            <div className="flex items-center justify-between">
              <h2 id="modal-reset-title" className="m-0 text-[16px] font-bold">
                Emitir contraseña temporal
              </h2>
              <button
                type="button"
                aria-label="Cerrar modal"
                onClick={() => setResetTarget(null)}
                className="gk-focus min-h-[30px] cursor-pointer rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 text-xs font-semibold text-[var(--ink)]"
              >
                ✕
              </button>
            </div>

            <div className="text-[13px] text-[var(--ink-muted)]">
              Cuenta: <span className="font-mono font-semibold text-[var(--ink)]">{resetTarget.username}</span> · {resetTarget.fullName} ({ROLE_LABELS[resetTarget.role]})
            </div>

            <div className="rounded-[8px] border border-[var(--border)] bg-[var(--warn-bg)] px-3 py-2 text-[12.5px] text-[var(--warn-fg)]">
              Al confirmar, el sistema revoca al instante todas las sesiones activas de esta cuenta y exige cambio obligatorio al volver a entrar.
            </div>

            {resetError && (
              <div
                role="alert"
                className="rounded-[8px] border border-[var(--border)] bg-[var(--danger-bg)] px-3 py-2 text-[12.5px] text-[var(--danger-fg)]"
              >
                {resetError}
              </div>
            )}

            <div className="flex flex-col gap-1">
              <label htmlFor="reset-temp-password" className="text-[12px] font-semibold">
                Contraseña temporal generada (mínimo 10 caracteres)
              </label>
              <div className="flex gap-2">
                <input
                  id="reset-temp-password"
                  required
                  value={resetPassword}
                  onChange={(e) => setResetPassword(e.target.value)}
                  className="gk-focus min-h-[36px] flex-1 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 font-mono text-[13.5px] text-[var(--ink)]"
                />
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(resetPassword);
                    setCopied(true);
                  }}
                  className="gk-focus min-h-[36px] cursor-pointer rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 text-[12px] font-semibold text-[var(--ink)]"
                >
                  {copied ? 'Copiado' : 'Copiar'}
                </button>
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                className="gk-focus min-h-[34px] cursor-pointer rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3 text-[12.5px] font-semibold text-[var(--ink)]"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={resetting}
                className="gk-focus min-h-[36px] cursor-pointer rounded-[8px] border-0 bg-[var(--primary)] px-3.5 text-[13px] font-semibold text-[var(--primary-fg)] disabled:opacity-60"
              >
                {resetting ? 'Revocando...' : 'Confirmar y revocar sesiones'}
              </button>
            </div>
          </form>
        </div>
      )}
    </AdminLayout>
  );
}
