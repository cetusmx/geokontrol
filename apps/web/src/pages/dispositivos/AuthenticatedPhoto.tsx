import { useEffect, useState } from 'react';
import type { DevicePhotoKind, DevicePhotoMeta } from '@geokontrol/core';
import { api } from '../../lib/api.js';
import { formatDeviceTimestamp, photoKindLabel } from './format.js';

interface AuthenticatedPhotoProps {
  deviceId: string;
  imei: string;
  kind: DevicePhotoKind;
  meta: DevicePhotoMeta | null;
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('No se pudo leer la foto.'));
    reader.readAsDataURL(blob);
  });
}

async function blobToDisplayUrl(blob: Blob): Promise<{ url: string; revoke: (() => void) | null }> {
  if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    const url = URL.createObjectURL(blob);
    return {
      url,
      revoke: () => URL.revokeObjectURL(url),
    };
  }
  return { url: await blobToDataUrl(blob), revoke: null };
}

export function AuthenticatedPhoto({ deviceId, imei, kind, meta }: AuthenticatedPhotoProps) {
  const [url, setUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [seq, setSeq] = useState(0);
  const label = photoKindLabel(kind);
  const missingText =
    kind === 'conexion_obd' ? 'Sin foto de conexión OBD registrada.' : 'Sin foto registrada.';

  useEffect(() => {
    if (!meta) {
      setUrl(null);
      setFailed(false);
      setLoading(false);
      return;
    }
    let cancelled = false;
    let displayUrl: string | null = null;
    let revoke: (() => void) | null = null;
    setLoading(true);
    setFailed(false);
    void (async () => {
      try {
        const blob = await api.getDevicePhoto(deviceId, kind);
        if (cancelled) return;
        const display = await blobToDisplayUrl(blob);
        if (cancelled) {
          display.revoke?.();
          return;
        }
        displayUrl = display.url;
        revoke = display.revoke;
        setUrl(display.url);
        setLoading(false);
      } catch {
        if (cancelled) return;
        setUrl(null);
        setFailed(true);
        setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
      revoke?.();
      if (displayUrl !== null) setUrl((current) => (current === displayUrl ? null : current));
    };
    // `meta` object identity changes when a photo is replaced; reloading is intended.
  }, [deviceId, kind, meta, seq]);

  if (!meta) {
    return (
      <div className="rounded-[8px] border border-dashed border-[var(--border)] bg-[var(--surface)] p-2.5 text-[12px] text-[var(--ink-muted)]">
        {missingText}
      </div>
    );
  }

  return (
    <div className="rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-2.5">
      <div className="mb-1.5 text-[11.5px] font-semibold uppercase tracking-wide text-[var(--ink-muted)]">
        Foto de {label}
      </div>
      {loading && (
        <div className="text-[12px] text-[var(--ink-muted)]" role="status">
          Cargando foto…
        </div>
      )}
      {failed && (
        <div role="alert" className="text-[12px] text-[var(--danger-fg)]">
          No se pudo cargar la foto.{' '}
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
            alt={`Foto de ${label} del localizador ${imei}`}
            data-photo-kind={kind}
            className={`rounded-[6px] border border-[var(--border)] object-cover ${
              expanded ? 'max-h-[280px] w-full' : 'h-[72px] w-[104px]'
            }`}
          />
          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-[var(--ink-muted)]">
            <span>
              {meta.uploadedByName} · {formatDeviceTimestamp(meta.uploadedAt)}
            </span>
            <button
              type="button"
              className="gk-focus font-semibold text-[var(--primary)] underline"
              onClick={() => setExpanded((value) => !value)}
            >
              {expanded ? 'Cerrar foto' : 'Ver foto'}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
