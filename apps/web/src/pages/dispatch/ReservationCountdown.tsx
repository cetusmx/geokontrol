import React, { useEffect, useRef, useState } from 'react';
import { formatCountdown } from '../../lib/datetime.js';

/** Últimos tres minutos: el contador pasa a aviso sin depender solo del color. */
export const RESERVATION_WARNING_MS = 3 * 60_000;

function remainingMs(expiresAt: string | null): number {
  if (!expiresAt) return 0;
  const target = new Date(expiresAt).getTime();
  if (Number.isNaN(target)) return 0;
  return Math.max(0, target - Date.now());
}

export interface ReservationCountdownProps {
  expiresAt: string | null;
  onExpire: () => void;
  /** Con el armado ya vencido no se vuelve a anunciar. */
  paused?: boolean;
}

/**
 * Contador `mm:ss` de la reserva del armado (E02-REQ-20, E02-REQ-52). El plazo
 * lo fija la empresa en el backend; aquí solo se muestra el vencimiento.
 */
export function ReservationCountdown(props: ReservationCountdownProps) {
  const [remaining, setRemaining] = useState(() => remainingMs(props.expiresAt));
  const firedRef = useRef(false);

  useEffect(() => {
    firedRef.current = false;
    setRemaining(remainingMs(props.expiresAt));
    if (!props.expiresAt) return undefined;
    const timer = setInterval(() => {
      setRemaining(remainingMs(props.expiresAt));
    }, 1000);
    return () => clearInterval(timer);
  }, [props.expiresAt]);

  useEffect(() => {
    if (!props.expiresAt || props.paused) return;
    // Se compara contra el reloj, no contra el estado: el primer render con
    // `expiresAt` nuevo todavía trae `remaining` en cero.
    const current = remainingMs(props.expiresAt);
    if (current > 0) {
      firedRef.current = false;
      return;
    }
    if (firedRef.current) return;
    firedRef.current = true;
    props.onExpire();
  }, [remaining, props.expiresAt, props.paused, props.onExpire]);

  const expired = remaining <= 0;
  const warning = !expired && remaining <= RESERVATION_WARNING_MS;

  return (
    <span
      data-testid="reservation-countdown"
      data-state={expired ? 'expired' : warning ? 'warn' : 'ok'}
      aria-live="polite"
      className={`tnum rounded-full border px-2 py-0.5 font-mono text-[11.5px] font-semibold ${
        expired
          ? 'border-[var(--warn-bg)] bg-[var(--warn-bg)] text-[var(--warn-fg)]'
          : warning
            ? 'border-[var(--warn-bg)] bg-[var(--warn-bg)] text-[var(--warn-fg)]'
            : 'border-[var(--border)] bg-[var(--card)] text-[var(--ink)]'
      }`}
    >
      reserva {formatCountdown(remaining)}
    </span>
  );
}
