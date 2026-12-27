import type { DiscardInstruction } from '@geokontrol/core';
import { formatDateTime } from '../../../lib/datetime.js';
import {
  DELIVERY_VIA_LABELS,
  discardStatusLabel,
} from './shared.js';

export function DiscardAuditList({
  instructions,
}: {
  instructions: DiscardInstruction[];
}) {
  return (
    <>
      <h4 className="mt-4 text-[11px] font-bold uppercase tracking-wide text-[var(--ink-muted)]">
        Descartes registrados <span className="font-semibold normal-case">· solo lectura</span>
      </h4>
      {instructions.length === 0 ? (
        <p className="mt-1.5 text-[12px] text-[var(--ink-muted)]">
          Sin descartes registrados.
        </p>
      ) : (
        <ul className="mt-2 flex list-none flex-col gap-1.5 p-0">
          {instructions.map((instruction) => (
            <li
              key={instruction.id}
              className="flex flex-col gap-1 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2.5 py-2 text-[12px]"
            >
              <div className="flex flex-wrap justify-between gap-2">
                <span>
                  <strong>{formatDateTime(instruction.requestedAt)}</strong> ·{' '}
                  {instruction.scope === 'elemento'
                    ? `elemento ${instruction.itemKind ?? 'sin tipo'} ${instruction.itemId ?? 'sin id'} · error ${instruction.itemErrorCode ?? 'sin código'}`
                    : `${instruction.quantity} elemento${instruction.quantity === 1 ? '' : 's'} (cantidad)`}{' '}
                  · autor {instruction.requestedBy.fullName}
                </span>
                <span>{discardStatusLabel(instruction)}</span>
              </div>
              {instruction.reason && (
                <span className="text-[11.5px] text-[var(--ink-muted)]">
                  Motivo: {instruction.reason}
                </span>
              )}
              {instruction.deliveredAt && (
                <span className="text-[11.5px] text-[var(--ink-muted)]">
                  Entregada {formatDateTime(instruction.deliveredAt)}
                  {instruction.deliveredVia
                    ? ` vía ${DELIVERY_VIA_LABELS[instruction.deliveredVia] ?? instruction.deliveredVia}`
                    : ''}
                </span>
              )}
              {instruction.appliedAt && (
                <span className="text-[11.5px] text-[var(--ink-muted)]">
                  Aplicada {formatDateTime(instruction.appliedAt)}
                  {instruction.appliedVia ? ` vía ${instruction.appliedVia}` : ''} · aplicó{' '}
                  {instruction.appliedCount ?? 0}, quedaron{' '}
                  {instruction.appliedRemainingCount ?? 0}
                </span>
              )}
              {instruction.ackItemId && (
                <span className="text-[11.5px] text-[var(--ink-muted)]">
                  Acuse: {instruction.ackItemKind ?? 'elemento'} {instruction.ackItemId}
                </span>
              )}
              {instruction.replacement && (
                <span className="text-[11.5px] text-[var(--ink-muted)]">
                  Reemplazo auditado UUIDv7: {instruction.replacement.replacementItemKind}{' '}
                  {instruction.replacement.replacementItemId} · original{' '}
                  {instruction.replacement.originalItemKind}{' '}
                  {instruction.replacement.originalItemId} · reportado{' '}
                  {formatDateTime(instruction.replacement.reportedAt)}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
