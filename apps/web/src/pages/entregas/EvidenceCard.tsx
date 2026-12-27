import type { DeliveryEventEvidence } from '@geokontrol/core';
import { formatDateTime } from '../../lib/datetime.js';
import { PhotoImage, SignatureImage } from './evidence/EvidenceMedia.js';

export function EvidenceCard({
  event,
  erpFolio,
}: {
  event: DeliveryEventEvidence;
  erpFolio: string;
}) {
  const isField = event.channel === 'campo';
  const notCaptured = 'No capturado por separado · ver documento firmado';
  return (
    <div
      data-testid="evidence-card"
      className="flex flex-col gap-2 rounded-[10px] border border-[var(--border)] bg-[var(--card)] p-3"
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="rounded-full bg-[var(--muted)] px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-[var(--ink)]">
          {event.channel}
        </span>
        <span className="rounded-full bg-[var(--muted)] px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-[var(--ink)]">
          {event.evidenceType}
        </span>
      </div>

      {event.evidence.type === 'firma' ? (
        <SignatureImage signatureId={event.evidence.signatureId} erpFolio={erpFolio} />
      ) : (
        <PhotoImage photoId={event.evidence.photoId} erpFolio={erpFolio} />
      )}

      <dl className="grid grid-cols-1 gap-x-4 gap-y-1.5 sm:grid-cols-2">
        <Field label="Hora de captura" value={formatDateTime(event.occurredAt)} />
        <Field label="Sincronizado" value={formatDateTime(event.receivedAt)} />
        <Field label="Operador (tripulación vigente)" value={event.operator.fullName} />
        <Field
          label="Nombre de quien recibe"
          value={isField ? event.recipientName ?? 'sin dato' : notCaptured}
        />
        <Field
          label="Rol o parentesco"
          value={isField ? event.recipientRole ?? 'sin dato' : notCaptured}
        />
        <Field
          label="Nota"
          value={isField ? event.recipientNote ?? 'sin dato' : notCaptured}
        />
        <Field
          label="Nota de faltantes"
          value={
            isField
              ? event.missingItemsNote ?? 'Sin nota de faltantes'
              : notCaptured
          }
        />
        {!isField && (
          <>
            <Field label="Observación" value={event.counterObservation ?? 'Sin observación'} />
            <Field
              label="Autor"
              value={
                event.recordedByUser
                  ? `${event.recordedByUser.username} · ${event.recordedByUser.role}`
                  : 'sin dato'
              }
            />
          </>
        )}
        <Field
          label="Canal y tipo de evidencia"
          value={`Canal: ${event.channel} · Tipo de evidencia: ${event.evidenceType}`}
        />
      </dl>

      {!isField && (
        <p className="m-0 text-[11.5px] text-[var(--ink-muted)]">
          El documento firmado contiene los datos de recepción; no se capturaron por separado.
          La foto se sirve por API autenticada; nunca por URL pública.
        </p>
      )}
      <p className="m-0 text-[11.5px] text-[var(--ink-muted)]">
        Evidencia de solo lectura: no se edita ni se borra (INV-16).
      </p>
    </div>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col">
      <dt className="text-[11px] font-semibold uppercase tracking-wide text-[var(--ink-muted)]">
        {label}
      </dt>
      <dd className="m-0 text-[12.5px] tabular-nums text-[var(--ink)]">{value}</dd>
    </div>
  );
}
