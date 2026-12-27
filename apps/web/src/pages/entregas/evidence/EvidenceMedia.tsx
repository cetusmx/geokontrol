import { useEffect, useState } from 'react';
import { api } from '../../../lib/api.js';

export function SignatureImage({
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

export function PhotoImage({ photoId, erpFolio }: { photoId: string; erpFolio: string }) {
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
