import { useEffect, useState } from 'react';

export function ThemeToggle() {
  const [dark, setDark] = useState<boolean>(() =>
    typeof document !== 'undefined' && document.documentElement.classList.contains('dark'),
  );

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
  }, [dark]);

  return (
    <div
      className="inline-flex rounded-[8px] border border-[var(--border)] bg-[var(--muted)] p-[3px]"
      role="group"
      aria-label="Tema visual"
    >
      <button
        type="button"
        onClick={() => setDark(false)}
        aria-pressed={!dark}
        className={`gk-focus cursor-pointer rounded-[6px] px-2.5 py-1 text-xs font-semibold transition-colors ${
          !dark
            ? 'bg-[var(--primary)] text-[var(--primary-fg)]'
            : 'bg-transparent text-[var(--ink-muted)]'
        }`}
      >
        Modo Día
      </button>
      <button
        type="button"
        onClick={() => setDark(true)}
        aria-pressed={dark}
        className={`gk-focus cursor-pointer rounded-[6px] px-2.5 py-1 text-xs font-semibold transition-colors ${
          dark
            ? 'bg-[var(--primary)] text-[var(--primary-fg)]'
            : 'bg-transparent text-[var(--ink-muted)]'
        }`}
      >
        Modo Noche
      </button>
    </div>
  );
}
