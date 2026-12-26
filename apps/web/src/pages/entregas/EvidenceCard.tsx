import { useEffect, useState } from 'react';
import type { DeliveryEventEvidence } from '@geokontrol/core';
import { api } from '../../lib/api.js';
import { formatDateTime } from '../../lib/datetime.js';

function SignatureImage({
  signatureId,
  erpFolio,
}: {
  signatureId: string;
  erpFolio: string;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [seq, setSeq] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setFailed(false);
    setUrl(null);
    void (async () => {
      try {
        const svg = await api.getDeliverySignatureImage(signatureId);
        if (cancelled) return;
        setUrl(`data:image/svg+xml;utf8,${encodeURIComponent(svg)}`);
        setLoading(false);
      } catch {
        if (cancelled) return;
        setFailed(true);
        setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [signatureId, seq]);

  return (
    <div
      data-testid="signature-pad"
      className="rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-2.5"
    >
      {loading && (
        <div role="status" className="text-[12px] text-[var(--ink-muted)]">
          Cargando firma…
        </div>
      )}
      {failed && (
        <div role="alert" className="text-[12px] text-[var(--danger-fg)]">
          No se pudo cargar la firma.{' '}
          <button
            type="button"
            className="gk-focus font-semibold underline"
            onClick={() => setSeq((value) => value + 1)}
          >
            Reintentar
          </button>
        </div>
      )}
      {url && !loading && !failed && (
        <>
          <img
            src={url}
            alt={`Firma de quien recibe de ${erpFolio}`}
            className={`rounded-[6px] border border-[var(--border)] bg-white object-contain ${
              expanded ? 'max-h-[220px] w-full' : 'h-[96px] w-full'
            }`}
          />
          <button
            type="button"
            className="gk-focus mt-1.5 text-[12px] font-semibold text-[var(--primary)] underline"
            onClick={() => setExpanded((value) => !value)}
          >
            {expanded ? 'Cerrar vista' : 'Ver más grande'}
          </button>
        </>
      )}
    </div>
  );
}

function PhotoImage({ photoId, erpFolio }: { photoId: string; erpFolio: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [seq, setSeq] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    setLoading(true);
    setFailed(false);
    setUrl(null);
    void (async () => {
      try {
        const image = await api.getDeliveryPhotoResource(photoId, {
          signal: controller.signal,
        });
        if (cancelled) return;
        setUrl(image.url);
        setLoading(false);
      } catch {
        if (cancelled) return;
        setFailed(true);
        setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
      controller.abort();
      api.releaseDeliveryPhoto(photoId);
    };
  }, [photoId, seq]);

  return (
    <div
      data-testid="photo-pad"
      className="rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-2.5"
    >
      {loading && (
        <div role="status" className="text-[12px] text-[var(--ink-muted)]">
          Cargando fotografía…
        </div>
      )}
      {failed && (
        <div role="alert" className="text-[12px] text-[var(--danger-fg)]">
          No se pudo cargar la fotografía.{' '}
          <button
            type="button"
            className="gk-focus font-semibold underline"
            onClick={() => setSeq((value) => value + 1)}
          >
            Reintentar
          </button>
        </div>
      )}
      {url && !loading && !failed && (
        <>
          <img
            src={url}
            alt={`Fotografía del documento firmado de ${erpFolio}`}
            className={`rounded-[6px] border border-[var(--border)] bg-white object-contain ${
              expanded ? 'max-h-[320px] w-full' : 'h-[120px] w-full'
            }`}
          />
          <button
            type="button"
            className="gk-focus mt-1.5 text-[12px] font-semibold text-[var(--primary)] underline"
            onClick={() => setExpanded((value) => !value)}
          >
            {expanded ? 'Cerrar vista' : 'Ver más grande'}
          </button>
        </>
      )}
      <div className="mt-1 text-[11px] text-[var(--ink-muted)]">
        Fotografía del documento firmado
      </div>
    </div>
  );
}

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
