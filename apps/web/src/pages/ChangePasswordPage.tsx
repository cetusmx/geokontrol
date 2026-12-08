import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { PASSWORD_MIN_LENGTH, validatePasswordPolicy } from '@geokontrol/core';
import { formatApiError } from '../lib/api.js';
import { useAuth } from '../auth/AuthContext.js';
import { ThemeToggle } from '../components/ThemeToggle.js';

export function ChangePasswordPage() {
  const { user, changePassword, logout } = useAuth();
  const navigate = useNavigate();

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const lengthMet = newPassword.length >= PASSWORD_MIN_LENGTH && newPassword.trim().length > 0;
  const distinctMet = newPassword.length > 0 && currentPassword.length > 0 && newPassword !== currentPassword;
  const matchMet = newPassword.length > 0 && newPassword === confirmPassword;

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setErrorMessage(null);

    if (newPassword !== confirmPassword) {
      setErrorMessage('La confirmación no coincide con la nueva contraseña.');
      return;
    }

    const policy = validatePasswordPolicy(newPassword, currentPassword);
    if (!policy.valid) {
      setErrorMessage(policy.violations[0] ?? 'La nueva contraseña no cumple la política mínima.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await changePassword(currentPassword, newPassword);
      navigate(res.redirectTo, { replace: true });
    } catch (err) {
      setErrorMessage(
        formatApiError(err, 'No se pudo actualizar la contraseña. Intenta nuevamente.'),
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleBackToLogin = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[var(--surface)] px-4 py-8 text-[var(--ink)]">
      <div className="mb-4 flex w-full max-w-[410px] justify-end">
        <ThemeToggle />
      </div>

      <form
        onSubmit={handleSubmit}
        className="flex w-full max-w-[410px] flex-col gap-3.5 rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-6"
      >
        <div className="flex items-center gap-2.5">
          <div className="grid h-[26px] w-[26px] place-items-center rounded-[8px] bg-[var(--primary)] text-[13px] font-extrabold text-[var(--primary-fg)]">
            G
          </div>
          <span className="text-[16px] font-bold tracking-[-0.01em]">Geokontrol</span>
        </div>

        <div>
          <h1 className="m-0 text-[20px] font-bold tracking-[-0.02em]">
            Define tu nueva contraseña
          </h1>
          <p className="mt-1 text-[13px] text-[var(--ink-muted)]">
            Tu cuenta (<span className="font-mono font-semibold">{user?.username}</span>) ingresó con una contraseña temporal. Cámbiala para entrar al sistema.
          </p>
        </div>

        {errorMessage && (
          <div
            role="alert"
            className="rounded-[8px] border border-[var(--border)] bg-[var(--danger-bg)] px-3 py-2.5 text-[12.5px] text-[var(--danger-fg)]"
          >
            {errorMessage}
          </div>
        )}

        <div className="flex flex-col gap-1.5">
          <label htmlFor="cp-current" className="text-[12.5px] font-semibold">
            Contraseña temporal / actual
          </label>
          <div className="relative flex items-center">
            <input
              id="cp-current"
              type={showCurrent ? 'text' : 'password'}
              autoComplete="current-password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="gk-focus min-h-[38px] w-full rounded-[8px] border border-[var(--border)] bg-[var(--card)] py-2 pl-3 pr-20 text-[14px] text-[var(--ink)]"
            />
            <button
              type="button"
              onClick={() => setShowCurrent((p) => !p)}
              className="gk-focus absolute right-2 cursor-pointer border-0 bg-transparent px-1.5 py-1 text-xs font-semibold text-[var(--ink-muted)]"
            >
              {showCurrent ? 'Ocultar' : 'Mostrar'}
            </button>
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="cp-new" className="text-[12.5px] font-semibold">
            Nueva contraseña
          </label>
          <div className="relative flex items-center">
            <input
              id="cp-new"
              type={showNew ? 'text' : 'password'}
              autoComplete="new-password"
              required
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="gk-focus min-h-[38px] w-full rounded-[8px] border border-[var(--border)] bg-[var(--card)] py-2 pl-3 pr-20 text-[14px] text-[var(--ink)]"
            />
            <button
              type="button"
              onClick={() => setShowNew((p) => !p)}
              className="gk-focus absolute right-2 cursor-pointer border-0 bg-transparent px-1.5 py-1 text-xs font-semibold text-[var(--ink-muted)]"
            >
              {showNew ? 'Ocultar' : 'Mostrar'}
            </button>
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="cp-confirm" className="text-[12.5px] font-semibold">
            Confirmar nueva contraseña
          </label>
          <div className="relative flex items-center">
            <input
              id="cp-confirm"
              type={showConfirm ? 'text' : 'password'}
              autoComplete="new-password"
              required
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className={`gk-focus min-h-[38px] w-full rounded-[8px] border bg-[var(--card)] py-2 pl-3 pr-20 text-[14px] text-[var(--ink)] ${
                confirmPassword && !matchMet ? 'border-[var(--danger-fg)]' : 'border-[var(--border)]'
              }`}
            />
            <button
              type="button"
              onClick={() => setShowConfirm((p) => !p)}
              className="gk-focus absolute right-2 cursor-pointer border-0 bg-transparent px-1.5 py-1 text-xs font-semibold text-[var(--ink-muted)]"
            >
              {showConfirm ? 'Ocultar' : 'Mostrar'}
            </button>
          </div>
        </div>

        <ul className="m-0 flex flex-col gap-1 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] py-2.5 pl-7 pr-3 text-[12.5px] text-[var(--ink-muted)]">
          <li className={lengthMet ? 'font-semibold text-[var(--ok-fg)]' : ''}>
            Mínimo 10 caracteres
          </li>
          <li className={distinctMet ? 'font-semibold text-[var(--ok-fg)]' : ''}>
            Distinta a la contraseña temporal
          </li>
          <li className={matchMet ? 'font-semibold text-[var(--ok-fg)]' : ''}>
            Las dos contraseñas coinciden
          </li>
        </ul>

        <button
          type="submit"
          disabled={submitting}
          className="gk-focus min-h-[40px] w-full cursor-pointer rounded-[8px] border-0 bg-[var(--primary)] text-[14px] font-semibold text-[var(--primary-fg)] disabled:opacity-60"
        >
          {submitting ? 'Guardando...' : 'Guardar contraseña y continuar'}
        </button>

        <button
          type="button"
          onClick={handleBackToLogin}
          className="gk-focus min-h-[36px] w-full cursor-pointer rounded-[8px] border border-[var(--border)] bg-[var(--surface)] text-[13px] font-semibold text-[var(--ink)]"
        >
          Volver al inicio de sesión
        </button>
      </form>
    </div>
  );
}
