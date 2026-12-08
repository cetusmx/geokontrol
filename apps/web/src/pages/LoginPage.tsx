import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { ApiError } from '../lib/api.js';
import { useAuth } from '../auth/AuthContext.js';
import { ThemeToggle } from '../components/ThemeToggle.js';

export function LoginPage() {
  const { login, sessionExpired, clearSessionExpired } = useAuth();
  const navigate = useNavigate();

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setErrorMessage(null);
    clearSessionExpired();
    setSubmitting(true);

    try {
      const res = await login(username.trim(), password);
      navigate(res.redirectTo, { replace: true });
    } catch (err) {
      setPassword('');
      if (err instanceof ApiError) {
        setErrorMessage(err.message);
      } else {
        setErrorMessage('No se pudo conectar con el servidor. Intenta nuevamente.');
      }
    } finally {
      setSubmitting(false);
    }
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
          <h1 className="m-0 text-[20px] font-bold tracking-[-0.02em]">Iniciar sesión</h1>
          <p className="mt-0.5 text-[13px] text-[var(--ink-muted)]">
            Ingresa con el usuario asignado por tu administrador.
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

        {!errorMessage && sessionExpired && (
          <div
            role="status"
            className="rounded-[8px] border border-[var(--border)] bg-[var(--warn-bg)] px-3 py-2.5 text-[12.5px] text-[var(--warn-fg)]"
          >
            Tu sesión cerró por inactividad o cambio administrativo. Vuelve a iniciar sesión para continuar.
          </div>
        )}

        <div className="flex flex-col gap-1.5">
          <label htmlFor="login-username" className="text-[12.5px] font-semibold">
            Usuario
          </label>
          <input
            id="login-username"
            name="username"
            type="text"
            autoComplete="username"
            required
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            className="gk-focus min-h-[38px] w-full rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3 py-2 font-mono text-[14px] text-[var(--ink)]"
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="login-password" className="text-[12.5px] font-semibold">
            Contraseña
          </label>
          <div className="relative flex items-center">
            <input
              id="login-password"
              name="password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="gk-focus min-h-[38px] w-full rounded-[8px] border border-[var(--border)] bg-[var(--card)] py-2 pl-3 pr-20 text-[14px] text-[var(--ink)]"
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              className="gk-focus absolute right-2 cursor-pointer border-0 bg-transparent px-1.5 py-1 text-xs font-semibold text-[var(--ink-muted)]"
            >
              {showPassword ? 'Ocultar' : 'Mostrar'}
            </button>
          </div>
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="gk-focus min-h-[40px] w-full cursor-pointer rounded-[8px] border-0 bg-[var(--primary)] text-[14px] font-semibold text-[var(--primary-fg)] disabled:opacity-60"
        >
          {submitting ? 'Ingresando...' : 'Entrar'}
        </button>

        <div className="border-t border-[var(--border)] pt-3 text-center text-xs text-[var(--ink-muted)]">
          ¿Olvidaste tu contraseña? Solicita un restablecimiento temporal al administrador de la empresa.
        </div>
      </form>
    </div>
  );
}
