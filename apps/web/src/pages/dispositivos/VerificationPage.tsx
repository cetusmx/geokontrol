import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type {
  DevicePhotoKind,
  DevicePhotoMeta,
  DeviceVerification,
  DeviceVerificationStep,
  SignReviewDefectRequest,
} from '@geokontrol/core';
import { useAuth } from '../../auth/AuthContext.js';
import { ApiError, api, formatApiError } from '../../lib/api.js';
import { AuthenticatedPhoto } from './AuthenticatedPhoto.js';
import {
  FMC003_IGNITION_GUIDE,
  FMC003_OBD_WARNING,
  FMC003_PHOTO_HELP,
  POSTERIOR_CORRECTIONS_NOTE,
  deviceModelValue,
  formatAge,
  formatDeviceDate,
  formatDeviceTimestamp,
  formatMissingToken,
  formatUnitLabel,
  photoKindLabel,
  photoKindsForModel,
  traccarSyncLabel,
  traccarSyncStatus,
  traccarSyncTone,
  traccarSyncVerificationNotice,
  verificationLabel,
  verificationTone,
} from './format.js';

interface VerificationPageProps {
  deviceId: string;
  canWrite: boolean;
}

interface Banner {
  tone: 'ok' | 'danger' | 'warn';
  text: string;
}

interface DefectDraft {
  description: string;
  correction: string;
  status: 'corregido' | 'sin_corregir';
}

const STEP_ORDER = [1, 2, 3, 4, 5] as const;

function pillClass(tone: 'ok' | 'warn' | 'danger' | 'neutral'): string {
  if (tone === 'ok') return 'bg-[var(--ok-bg)] text-[var(--ok-fg)]';
  if (tone === 'warn') return 'bg-[var(--warn-bg)] text-[var(--warn-fg)]';
  if (tone === 'danger') return 'bg-[var(--danger-bg)] text-[var(--danger-fg)]';
  return 'bg-[var(--muted)] text-[var(--ink)]';
}

function stepTone(status: DeviceVerificationStep['status']): 'ok' | 'warn' | 'danger' | 'neutral' {
  if (status === 'aprobado') return 'ok';
  if (status === 'fallido') return 'danger';
  return 'neutral';
}

function normalizedName(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

function formatVoltage(value: number | null | undefined): string {
  return value === null || value === undefined ? 'sin dato' : `${value.toFixed(1)} V`;
}

function defaultSourceLabel(source: string | null | undefined): string | null {
  if (source === 'reporte') return 'Leído del último reporte';
  if (source === 'sitio') return 'Capturado en sitio';
  return null;
}

function parseVoltageInput(raw: string): number | null | 'invalid' {
  const trimmed = raw.trim().replace(',', '.');
  if (trimmed === '') return null;
  const value = Number(trimmed);
  if (!Number.isFinite(value) || value < 0 || value > 60) return 'invalid';
  return value;
}

function stepByNumber(
  steps: DeviceVerificationStep[],
  step: number,
): DeviceVerificationStep | undefined {
  return steps.find((entry) => entry.step === step);
}

function ignitionTimesFromVerification(
  verification: DeviceVerification | null,
): { onAt: string | null; offAt: string | null; current: boolean | null } {
  if (!verification) return { onAt: null, offAt: null, current: null };
  if (verification.review) {
    const snapshot = verification.review.reviewSnapshot;
    return {
      onAt: snapshot.ignitionOnAt,
      offAt: snapshot.ignitionOffAt,
      current: snapshot.ignitionCurrent,
    };
  }
  const step4 = stepByNumber(verification.steps, 4);
  const measured = (step4?.measured ?? {}) as Record<string, unknown>;
  // La pantalla de revisión muestra el estado vivo del localizador; el
  // `step_evaluation` congelado de la instalación no debe ocultar un cambio
  // posterior recibido antes de la revisión.
  const current = verification.device.health.ignition;
  const currentAt = typeof measured.currentAt === 'string' ? measured.currentAt : null;
  const previous = typeof measured.previous === 'boolean' ? measured.previous : null;
  const previousAt = typeof measured.previousAt === 'string' ? measured.previousAt : null;
  let onAt: string | null = null;
  let offAt: string | null = null;
  if (current === true) onAt = currentAt;
  if (current === false) offAt = currentAt;
  if (previous === true && onAt === null) onAt = previousAt;
  if (previous === false && offAt === null) offAt = previousAt;
  return { onAt, offAt, current };
}

export function VerificationPage({ deviceId, canWrite }: VerificationPageProps) {
  const { user } = useAuth();
  const [verification, setVerification] = useState<DeviceVerification | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [banner, setBanner] = useState<Banner | null>(null);
  const loadSeqRef = useRef(0);

  const [voltageOff, setVoltageOff] = useState('');
  const [voltageOn, setVoltageOn] = useState('');
  const [firmware, setFirmware] = useState('');
  const [voltageOffSource, setVoltageOffSource] = useState<'reporte' | 'sitio' | null>(null);
  const [voltageOnSource, setVoltageOnSource] = useState<'reporte' | 'sitio' | null>(null);
  const [firmwareSource, setFirmwareSource] = useState<'reporte' | 'sitio' | null>(null);
  const [readingErrors, setReadingErrors] = useState<Record<string, string>>({});
  const [savingReadings, setSavingReadings] = useState(false);
  const [starting, setStarting] = useState(false);
  const [signing, setSigning] = useState(false);
  const [uploadingKinds, setUploadingKinds] = useState<
    Partial<Record<DevicePhotoKind, boolean>>
  >({});
  const [photoErrors, setPhotoErrors] = useState<Partial<Record<DevicePhotoKind, string>>>({});
  const [retryFile, setRetryFile] = useState<Partial<Record<DevicePhotoKind, File>>>({});
  const cameraInputRefs = useRef<Partial<Record<DevicePhotoKind, HTMLInputElement | null>>>({});
  const fileInputRefs = useRef<Partial<Record<DevicePhotoKind, HTMLInputElement | null>>>({});

  const [reviewedByName, setReviewedByName] = useState('');
  const [reviewResult, setReviewResult] = useState<'' | 'sin_defectos' | 'con_defectos'>('');
  const [reviewDefects, setReviewDefects] = useState<DefectDraft[]>([]);
  const [savingReview, setSavingReview] = useState(false);
  const [correctionDescription, setCorrectionDescription] = useState('');
  const [correctionText, setCorrectionText] = useState('');
  const [savingCorrection, setSavingCorrection] = useState(false);
  const [correctionFormOpen, setCorrectionFormOpen] = useState(false);

  const loadVerification = useCallback(
    async (mode: 'initial' | 'refresh' = 'initial') => {
      if (!deviceId) return;
      const seq = loadSeqRef.current + 1;
      loadSeqRef.current = seq;
      if (mode === 'initial') {
        setLoading(true);
        setLoadError(null);
      } else {
        setRefreshing(true);
      }
      try {
        const response = await api.getDeviceVerification(deviceId);
        if (seq !== loadSeqRef.current) return;
        setVerification(response);
        setLoadError(null);
      } catch (err) {
        if (seq !== loadSeqRef.current) return;
        if (mode === 'initial' || verification === null) {
          setLoadError(
            err instanceof ApiError && err.status === 404
              ? 'El localizador ya no está disponible.'
              : err instanceof ApiError && err.status === 403
                ? 'Sin permiso para consultar la verificación.'
                : 'No se pudo cargar la verificación.',
          );
        } else {
          setBanner({
            tone: 'danger',
            text: formatApiError(err, 'No se pudo actualizar la verificación.'),
          });
        }
      } finally {
        if (seq === loadSeqRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [deviceId, verification],
  );

  const applyVerification = useCallback((next: DeviceVerification) => {
    // Cualquier mutación invalida una lectura GET en vuelo para que una
    // respuesta vieja no pise las lecturas, fotos o firmas recién guardadas.
    loadSeqRef.current += 1;
    setVerification(next);
    setLoadError(null);
  }, []);

  useEffect(() => {
    setVerification(null);
    setBanner(null);
    setLoadError(null);
    void loadVerification('initial');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deviceId]);

  // Sincroniza los campos de lecturas con el borrador/firma que devuelve el servidor.
  useEffect(() => {
    const draft = verification?.draft;
    const installation = verification?.installation;
    if (installation) {
      setVoltageOff(String(installation.voltageOffV));
      setVoltageOn(String(installation.voltageOnV));
      setFirmware(installation.firmware);
      setVoltageOffSource(installation.voltageOffSource);
      setVoltageOnSource(installation.voltageOnSource);
      setFirmwareSource(null);
      return;
    }
    if (draft) {
      setVoltageOff(draft.voltageOffV === null ? '' : String(draft.voltageOffV));
      setVoltageOn(draft.voltageOnV === null ? '' : String(draft.voltageOnV));
      setFirmware(draft.firmware ?? '');
      setVoltageOffSource(draft.voltageOffSource);
      setVoltageOnSource(draft.voltageOnSource);
      setFirmwareSource(draft.firmwareSource);
    }
    // Si no hay borrador ni firma, se conservan los campos vacíos para capturar.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [verification?.draft?.id, verification?.draft?.readingsRecordedAt, verification?.installation?.id]);

  const startVerification = async () => {
    if (!deviceId || starting) return;
    setStarting(true);
    setBanner(null);
    try {
      const response = await api.startDeviceVerification(deviceId);
      applyVerification(response);
      setBanner({ tone: 'ok', text: 'Verificación en sitio iniciada con la hora del servidor.' });
    } catch (err) {
      setBanner({ tone: 'danger', text: formatApiError(err, 'No se pudo iniciar la verificación.') });
    } finally {
      setStarting(false);
    }
  };

  const readFromLastReport = () => {
    if (!verification) return;
    const last = verification.lastReport;
    const changed: string[] = [];
    if (last.voltageV !== null) {
      if (voltageOff.trim() === '') {
        setVoltageOff(String(last.voltageV));
        setVoltageOffSource('reporte');
        changed.push('voltaje apagado');
      }
      if (voltageOn.trim() === '') {
        setVoltageOn(String(last.voltageV));
        setVoltageOnSource('reporte');
        changed.push('voltaje encendido');
      }
    }
    if (last.firmware) {
      if (firmware.trim() === '') {
        setFirmware(last.firmware);
        setFirmwareSource('reporte');
        changed.push('firmware');
      }
    }
    setReadingErrors({});
    setBanner(
      changed.length > 0
        ? { tone: 'ok', text: `Lecturas del último reporte cargadas: ${changed.join(', ')}.` }
        : { tone: 'warn', text: 'El último reporte no tiene lecturas nuevas disponibles.' },
    );
  };

  const saveReadings = async (event: FormEvent) => {
    event.preventDefault();
    if (!deviceId || savingReadings) return;
    const errors: Record<string, string> = {};
    const off = parseVoltageInput(voltageOff);
    const on = parseVoltageInput(voltageOn);
    if (off === 'invalid') errors.voltageOffV = 'Fuera de rango: usa un valor entre 0 y 60 V.';
    if (on === 'invalid') errors.voltageOnV = 'Fuera de rango: usa un valor entre 0 y 60 V.';
    if (Object.keys(errors).length > 0) {
      setReadingErrors(errors);
      setBanner({ tone: 'danger', text: 'Revisa las lecturas de voltaje capturadas.' });
      return;
    }
    if (off === 'invalid' || on === 'invalid') return;
    setReadingErrors({});
    setSavingReadings(true);
    setBanner(null);
    try {
      const response = await api.saveDeviceVerificationReadings(deviceId, {
        voltageOffV: off,
        voltageOnV: on,
        voltageOffSource: off === null ? null : (voltageOffSource ?? 'sitio'),
        voltageOnSource: on === null ? null : (voltageOnSource ?? 'sitio'),
        firmware: firmware.trim() === '' ? null : firmware.trim(),
        firmwareSource: firmware.trim() === '' ? null : (firmwareSource ?? 'sitio'),
      });
      applyVerification(response);
      setBanner({ tone: 'ok', text: 'Lecturas guardadas con autor y hora del servidor.' });
    } catch (err) {
      setBanner({ tone: 'danger', text: formatApiError(err, 'No se guardaron las lecturas.') });
    } finally {
      setSavingReadings(false);
    }
  };

  const uploadPhoto = async (kind: DevicePhotoKind, file: File) => {
    if (!deviceId || uploadingKinds[kind]) return;
    setUploadingKinds((prev) => ({ ...prev, [kind]: true }));
    setPhotoErrors((prev) => ({ ...prev, [kind]: undefined }));
    setRetryFile((prev) => ({ ...prev, [kind]: file }));
    setBanner(null);
    try {
      const meta = await api.uploadDevicePhoto(deviceId, kind, file);
      loadSeqRef.current += 1;
      setVerification((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          device: {
            ...prev.device,
            photos: { ...prev.device.photos, [kind]: meta },
          },
          installation: prev.installation
            ? {
                ...prev.installation,
                photos: { ...prev.installation.photos, [kind]: meta },
              }
            : null,
        };
      });
      setRetryFile((prev) => ({ ...prev, [kind]: undefined }));
      setBanner({ tone: 'ok', text: `Foto de ${photoKindLabel(kind)} guardada con autor y hora.` });
    } catch (err) {
      setPhotoErrors((prev) => ({
        ...prev,
        [kind]: `No se subió la foto: ${formatApiError(err, 'el servicio no respondió')}.`,
      }));
    } finally {
      setUploadingKinds((prev) => ({ ...prev, [kind]: false }));
    }
  };

  const signInstallation = async () => {
    if (!deviceId || signing) return;
    setSigning(true);
    setBanner(null);
    try {
      const response = await api.signDeviceVerification(deviceId);
      applyVerification(response);
      const installedByName = response.installation?.installedByName ?? user?.fullName ?? '';
      const installedAt = formatDeviceTimestamp(response.installation?.installedAt);
      setBanner({
        tone: 'ok',
        text: `Verificación en sitio firmada por ${installedByName} · ${installedAt}. Queda pendiente la revisión del mismo día por una segunda persona.`,
      });
    } catch (err) {
      const missing =
        err instanceof ApiError && err.code === 'DEVICE_VERIFICATION_INCOMPLETE'
          ? err.fields?.missing
          : null;
      setBanner({
        tone: 'danger',
        text:
          missing && missing.length > 0
            ? `Faltan: ${missing.map(formatMissingToken).join(', ')}.`
            : formatApiError(err, 'No se pudo firmar la verificación en sitio.'),
      });
    } finally {
      setSigning(false);
    }
  };

  const submitReview = async (event: FormEvent) => {
    event.preventDefault();
    if (!deviceId || savingReview) return;
    setSavingReview(true);
    setBanner(null);
    try {
      const defects: SignReviewDefectRequest[] =
        reviewResult === 'sin_defectos'
          ? []
          : reviewDefects.map((defect) => ({
              description: defect.description.trim(),
              correction: defect.correction.trim(),
              status: defect.status,
            }));
      const response = await api.reviewDeviceVerification(deviceId, {
        reviewedByName: reviewedByName.trim(),
        result: reviewResult === 'sin_defectos' ? 'sin_defectos' : 'con_defectos',
        defects,
      });
      applyVerification(response);
      setReviewedByName('');
      setReviewResult('');
      setReviewDefects([]);
      setBanner({
        tone: 'ok',
        text: `Revisión del mismo día firmada por ${response.review?.reviewedByName ?? ''} · ${formatDeviceTimestamp(response.review?.signedAt)}. La unidad queda verificada.`,
      });
    } catch (err) {
      setBanner({ tone: 'danger', text: formatApiError(err, 'No se pudo firmar la revisión.') });
    } finally {
      setSavingReview(false);
    }
  };

  const submitCorrection = async (event: FormEvent) => {
    event.preventDefault();
    if (!deviceId || savingCorrection) return;
    if (correctionDescription.trim() === '' || correctionText.trim() === '') {
      setBanner({ tone: 'danger', text: 'Describe el defecto y su corrección posterior.' });
      return;
    }
    setSavingCorrection(true);
    setBanner(null);
    try {
      const response = await api.createDeviceVerificationCorrection(deviceId, {
        description: correctionDescription.trim(),
        correction: correctionText.trim(),
      });
      applyVerification(response);
      setCorrectionDescription('');
      setCorrectionText('');
      setCorrectionFormOpen(false);
      setBanner({ tone: 'ok', text: 'Corrección posterior registrada como fila nueva con autor y hora.' });
    } catch (err) {
      setBanner({
        tone: 'danger',
        text: formatApiError(err, 'No se registró la corrección posterior.'),
      });
    } finally {
      setSavingCorrection(false);
    }
  };

  const device = verification?.device;
  const installation = verification?.installation ?? null;
  const review = verification?.review ?? null;
  const signed = installation !== null;
  const eligible = verification?.eligible === true;
  const photos: Partial<Record<DevicePhotoKind, DevicePhotoMeta | null>> = useMemo(() => {
    const source = installation?.photos ?? device?.photos;
    return {
      montaje: source?.montaje ?? null,
      fusible: source?.fusible ?? null,
      conexion_obd: source?.conexion_obd ?? null,
    };
  }, [installation?.photos, device?.photos]);

  const missingForSignature = useMemo(() => {
    if (!verification) return [];
    const missing: string[] = [];
    for (const step of verification.steps) {
      if (step.status !== 'aprobado') missing.push(`paso ${step.step}`);
    }
    const firmwareValue = installation?.firmware ?? verification.draft?.firmware;
    if (!firmwareValue || firmwareValue.trim() === '') missing.push('firmware');
    for (const kind of photoKindsForModel(device?.model)) {
      if ((photos[kind] ?? null) === null) missing.push(`foto de ${photoKindLabel(kind)}`);
    }
    return missing;
  }, [verification, installation?.firmware, photos, device?.model]);

  const reviewerSame =
    signed && reviewedByName.trim() !== ''
      ? normalizedName(reviewedByName) === normalizedName(installation.installedByName)
      : false;
  const hasUncorrected = reviewDefects.some((defect) => defect.status === 'sin_corregir');
  const reviewFormComplete =
    signed &&
    reviewedByName.trim() !== '' &&
    reviewResult !== '' &&
    !reviewerSame &&
    !hasUncorrected &&
    (reviewResult === 'sin_defectos'
      ? reviewDefects.length === 0
      : reviewDefects.length > 0 &&
        reviewDefects.every(
          (defect) => defect.description.trim() !== '' && defect.correction.trim() !== '',
        ));

  const canSignReview = canWrite && !review && reviewFormComplete;

  if (loading && !verification) {
    return (
      <div className="flex flex-col gap-3" data-testid="verification-screen">
        <div className="space-y-2 rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-4" role="status" aria-label="Cargando verificación">
          <div className="h-6 w-2/3 animate-pulse rounded-[6px] bg-[var(--muted)]" />
          <div className="h-20 animate-pulse rounded-[6px] bg-[var(--muted)]" />
          <div className="h-20 animate-pulse rounded-[6px] bg-[var(--muted)]" />
          <span className="sr-only">Cargando verificación…</span>
        </div>
      </div>
    );
  }

  if (loadError && !verification) {
    return (
      <div className="flex flex-col gap-3" data-testid="verification-screen">
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-[var(--border)] bg-[var(--danger-bg)] px-3 py-2 text-[13px] text-[var(--danger-fg)]"
        >
          <span>{loadError}</span>
          <button
            type="button"
            className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[12px] font-semibold text-[var(--ink)]"
            onClick={() => void loadVerification('initial')}
          >
            Reintentar
          </button>
        </div>
      </div>
    );
  }

  if (!verification || !device) return null;

  const step4 = stepByNumber(verification.steps, 4);
  const ignitionTimes = ignitionTimesFromVerification(verification);
  const snapshot = review?.reviewSnapshot ?? null;
  const traccarStatus = traccarSyncStatus(device.traccarSync?.status);
  const traccarNotice = traccarSyncVerificationNotice(
    traccarStatus,
    device.traccarSync?.lastError,
  );

  return (
    <div className="flex flex-col gap-3" data-testid="verification-screen">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="m-0 text-[11px] font-bold uppercase tracking-wide text-[var(--ink-muted)]">
            Dispositivos · Verificación en sitio
          </p>
          <h1 className="m-0 text-[22px] font-bold tracking-[-0.02em]">
            Verificación en sitio · <span className="font-mono text-[19px]">{device.imei}</span>
          </h1>
          <p className="mt-1 mb-0 text-[12.5px] text-[var(--ink-muted)]">
            {device.unit ? formatUnitLabel(device.unit) : 'Refacción · sin unidad activa'} ·{' '}
            {device.model === 'FMC003' ? 'conexión OBD' : deviceModelValue(device.model)} ·{' '}
            {device.variant ?? 'MCIB0'} · {verification.settings.timezone}
          </p>
          <p className="mt-1 mb-0 max-w-[82ch] text-[13px] text-[var(--ink-muted)]">
            {device.model === 'FMC003'
              ? 'Cinco comprobaciones en orden, dos fotos obligatorias de montaje y conexión OBD y revisión del mismo día por una segunda persona.'
              : 'Cinco comprobaciones en orden, dos fotos obligatorias de montaje y fusible y revisión del mismo día por una segunda persona.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[11.5px]">
          <span className={`rounded-full px-2 py-0.5 font-bold ${pillClass('neutral')}`}>
            {deviceModelValue(device.model)}
          </span>
          <span className={`rounded-full px-2 py-0.5 font-bold ${pillClass('neutral')}`}>
            {device.variant ?? 'MCIB0'}
          </span>
          <span
            className={`rounded-full px-2 py-0.5 font-bold ${pillClass(
              verificationTone(verification.status),
            )}`}
          >
            {verificationLabel(verification.status)}
          </span>
          {!canWrite && (
            <span className={`rounded-full px-2 py-0.5 font-bold ${pillClass('neutral')}`}>
              solo lectura
            </span>
          )}
        </div>
      </div>

      {device.model === 'FMC003' && (
        <div
          role="status"
          className="rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-[12.5px] text-[var(--ink)]"
          data-testid="fmc003-obd-warning"
        >
          <span
            className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-bold ${pillClass('warn')}`}
          >
            puerto OBD-II no conmutado
          </span>{' '}
          <span>{FMC003_OBD_WARNING}</span>
        </div>
      )}

      {traccarNotice && (
        <div
          role="status"
          className="break-words rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-[12.5px] text-[var(--ink)]"
        >
          <span
            role="group"
            aria-label={`Sincronización con Traccar: ${traccarStatus}`}
            className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-bold ${pillClass(traccarSyncTone(traccarStatus))}`}
          >
            {traccarSyncLabel(traccarStatus)}
          </span>{' '}
          <span>{traccarNotice}</span>
        </div>
      )}

      {banner && (
        <div
          role={banner.tone === 'danger' ? 'alert' : 'status'}
          className={`rounded-[8px] border border-[var(--border)] px-3 py-2 text-[13px] ${
            banner.tone === 'ok'
              ? 'bg-[var(--ok-bg)] text-[var(--ok-fg)]'
              : banner.tone === 'warn'
                ? 'bg-[var(--warn-bg)] text-[var(--warn-fg)]'
                : 'bg-[var(--danger-bg)] text-[var(--danger-fg)]'
          }`}
        >
          {banner.text}
        </div>
      )}

      {!eligible && (
        <div
          role="status"
          className="rounded-[8px] border border-[var(--border)] bg-[var(--warn-bg)] px-3 py-2 text-[13px] text-[var(--warn-fg)]"
        >
          {verification.ineligibleReason ??
            'Vincula el localizador a una unidad activa para verificar en sitio.'}
        </div>
      )}

      {canWrite && eligible && !signed && !verification.draft && (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={starting}
            onClick={() => void startVerification()}
            className="gk-focus rounded-[8px] bg-[var(--primary)] px-3 py-1.5 text-[13px] font-semibold text-[var(--primary-fg)] disabled:opacity-50"
          >
            {starting ? 'Iniciando…' : 'Iniciar verificación en sitio'}
          </button>
        </div>
      )}

      <section className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="m-0 text-[16px] font-bold">Comprobaciones en sitio</h2>
            <p className="tnum mt-0.5 mb-0 text-[11.5px] text-[var(--ink-muted)]">
              Evaluado {formatDeviceTimestamp(verification.serverTime)} · hora del servidor
            </p>
          </div>
          {canWrite && (
            <button
              type="button"
              disabled={refreshing}
              onClick={() => void loadVerification('refresh')}
              className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[12.5px] font-semibold"
            >
              {refreshing ? 'Actualizando…' : 'Actualizar comprobaciones'}
            </button>
          )}
        </div>

        <ol className="mt-3 list-none space-y-2 p-0" data-testid="verification-step-list">
          {STEP_ORDER.map((stepNumber) => {
            const step = verification.steps.find((entry) => entry.step === stepNumber);
            if (!step) return null;
            return (
              <li
                key={step.step}
                className={`rounded-[8px] border px-3 py-2.5 ${
                  step.status === 'fallido'
                    ? 'border-[var(--danger-fg)] bg-[var(--danger-bg)]'
                    : step.status === 'aprobado'
                      ? 'border-[var(--border)] bg-[var(--surface)]'
                      : 'border-[var(--border)] bg-[var(--card)]'
                }`}
                data-step={step.step}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex items-start gap-2">
                    <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-[var(--muted)] text-[11px] font-bold">
                      {step.step}
                    </span>
                    <div>
                      <h3 className="m-0 text-[13.5px] font-bold">{step.title}</h3>
                      <p className="mt-0.5 mb-0 text-[12.5px]">{step.message}</p>
                      {step.step === 4 && device.model === 'FMC003' && (
                        <p className="mt-1 mb-0 text-[12px] text-[var(--ink-muted)]">
                          {FMC003_IGNITION_GUIDE}
                        </p>
                      )}
                      {step.status === 'fallido' && step.probableCause && (
                        <p className="mt-1 mb-0 text-[12px] font-semibold text-[var(--danger-fg)]">
                          Causa probable: {step.probableCause}
                        </p>
                      )}
                    </div>
                  </div>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${pillClass(
                      stepTone(step.status),
                    )}`}
                  >
                    {step.status}
                  </span>
                </div>

                {step.step === 3 && (
                  <div className="mt-2 border-t border-[var(--border)] pt-2">
                    <p className="m-0 max-w-[90ch] text-[12px] text-[var(--ink-muted)]">
                      Rango válido: 11.5–14.5 V (12 V) o 23–28 V (24 V), en ambas lecturas. Las
                      lecturas se guardan en E07 con autor y hora.
                      {device.model === 'FMC003' &&
                        ' En FMC003 la lectura de voltaje llega del puerto OBD-II (sin cableado 12/24 V ni masa a chasis).'}
                    </p>
                    {signed ? (
                      <div className="mt-2 grid gap-1 text-[12.5px] sm:grid-cols-3">
                        <div>Motor apagado: {formatVoltage(installation.voltageOffV)}</div>
                        <div>Motor encendido: {formatVoltage(installation.voltageOnV)}</div>
                        <div>Firmware: <span className="font-mono">{installation.firmware}</span></div>
                      </div>
                    ) : canWrite && eligible ? (
                      <form onSubmit={(event) => void saveReadings(event)} className="mt-2">
                        <div className="grid gap-2 sm:grid-cols-3">
                          <label className="flex flex-col gap-1 text-[12px]">
                            Motor apagado (V) *
                            <input
                              aria-label="Motor apagado (V) *"
                              inputMode="decimal"
                              value={voltageOff}
                              onChange={(event) => {
                                setVoltageOff(event.target.value);
                                setVoltageOffSource('sitio');
                                setReadingErrors((prev) => ({ ...prev, voltageOffV: '' }));
                              }}
                              disabled={savingReadings}
                              aria-invalid={readingErrors.voltageOffV ? true : undefined}
                              aria-describedby={
                                readingErrors.voltageOffV ? 'voltage-off-error' : undefined
                              }
                              className="gk-focus tnum min-h-[36px] rounded-[6px] border border-[var(--border)] bg-[var(--card)] px-2 py-1 font-mono"
                            />
                            {voltageOffSource && (
                              <span className="text-[11px] text-[var(--ink-muted)]">
                                {defaultSourceLabel(voltageOffSource)}
                              </span>
                            )}
                            {readingErrors.voltageOffV && (
                              <span
                                id="voltage-off-error"
                                className="text-[11.5px] font-semibold text-[var(--danger-fg)]"
                              >
                                {readingErrors.voltageOffV}
                              </span>
                            )}
                          </label>
                          <label className="flex flex-col gap-1 text-[12px]">
                            Motor encendido (V) *
                            <input
                              aria-label="Motor encendido (V) *"
                              inputMode="decimal"
                              value={voltageOn}
                              onChange={(event) => {
                                setVoltageOn(event.target.value);
                                setVoltageOnSource('sitio');
                                setReadingErrors((prev) => ({ ...prev, voltageOnV: '' }));
                              }}
                              disabled={savingReadings}
                              aria-invalid={readingErrors.voltageOnV ? true : undefined}
                              aria-describedby={
                                readingErrors.voltageOnV ? 'voltage-on-error' : undefined
                              }
                              className="gk-focus tnum min-h-[36px] rounded-[6px] border border-[var(--border)] bg-[var(--card)] px-2 py-1 font-mono"
                            />
                            {voltageOnSource && (
                              <span className="text-[11px] text-[var(--ink-muted)]">
                                {defaultSourceLabel(voltageOnSource)}
                              </span>
                            )}
                            {readingErrors.voltageOnV && (
                              <span
                                id="voltage-on-error"
                                className="text-[11.5px] font-semibold text-[var(--danger-fg)]"
                              >
                                {readingErrors.voltageOnV}
                              </span>
                            )}
                          </label>
                          <label className="flex flex-col gap-1 text-[12px]">
                            Firmware leído del equipo *
                            <input
                              aria-label="Firmware leído del equipo *"
                              value={firmware}
                              onChange={(event) => {
                                setFirmware(event.target.value);
                                setFirmwareSource('sitio');
                              }}
                              disabled={savingReadings}
                              className="gk-focus min-h-[36px] rounded-[6px] border border-[var(--border)] bg-[var(--card)] px-2 py-1 font-mono"
                            />
                            {firmwareSource && (
                              <span className="text-[11px] text-[var(--ink-muted)]">
                                {defaultSourceLabel(firmwareSource)}
                              </span>
                            )}
                          </label>
                        </div>
                        <div className="mt-2 flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={readFromLastReport}
                            disabled={savingReadings}
                            className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[12.5px] font-semibold"
                          >
                            Leer del último reporte
                          </button>
                          <button
                            type="submit"
                            disabled={savingReadings}
                            className="gk-focus rounded-[8px] bg-[var(--primary)] px-2.5 py-1 text-[12.5px] font-semibold text-[var(--primary-fg)] disabled:opacity-50"
                          >
                            {savingReadings ? 'Guardando lecturas…' : 'Guardar lecturas'}
                          </button>
                          <span className="text-[11.5px] text-[var(--ink-muted)]">
                            Se registra y no se actualiza sin orden; si cambia después, el cambio pide
                            motivo.
                          </span>
                        </div>
                      </form>
                    ) : (
                      <div className="mt-2 grid gap-1 text-[12.5px] sm:grid-cols-3">
                        <div>
                          Motor apagado:{' '}
                          {formatVoltage(
                            verification.draft?.voltageOffV ?? verification.lastReport.voltageV,
                          )}
                        </div>
                        <div>
                          Motor encendido:{' '}
                          {formatVoltage(
                            verification.draft?.voltageOnV ?? verification.lastReport.voltageV,
                          )}
                        </div>
                        <div>
                          Firmware:{' '}
                          <span className="font-mono">
                            {verification.draft?.firmware ??
                              device.health.firmware ??
                              verification.lastReport.firmware ??
                              'sin dato'}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ol>
        {step4 && !canWrite && step4.status === 'fallido' && (
          <p className="mt-2 mb-0 text-[12px] text-[var(--ink-muted)]">
            La verificación en sitio es de solo lectura para el dueño.
          </p>
        )}
      </section>

      <section
        className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-4"
        aria-label="Evidencia fotográfica de instalación"
      >
        <div className="mb-3">
          <h2 className="m-0 text-[16px] font-bold">Evidencia fotográfica de instalación</h2>
          <p className="mt-0.5 mb-0 text-[12px] text-[var(--ink-muted)]">
            Obligatoria para firmar · se guarda vinculada al localizador y a la unidad con autor y
            hora · se sirve por API autenticada, nunca por URL pública.
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {photoKindsForModel(device.model).map((kind) => {
            const meta = photos[kind] ?? null;
            const label = photoKindLabel(kind);
            const uploadDisabled = !canWrite || signed || !eligible;
            return (
              <div
                key={kind}
                className="rounded-[10px] border border-[var(--border)] bg-[var(--surface)] p-3"
                data-testid={`photo-card-${kind}`}
              >
                <h3 className="m-0 text-[14px] font-bold">Foto de {label} *</h3>
                {kind === 'conexion_obd' && (
                  <p className="mt-0.5 mb-0 text-[11.5px] text-[var(--ink-muted)]">
                    {FMC003_PHOTO_HELP}
                  </p>
                )}
                <div className="mt-2">
                  {meta ? (
                    <AuthenticatedPhoto
                      deviceId={device.id}
                      imei={device.imei}
                      kind={kind}
                      meta={meta}
                    />
                  ) : (
                    <div className="rounded-[8px] border border-dashed border-[var(--border)] p-2.5 text-[12px] text-[var(--ink-muted)]">
                      Falta foto de {label}.
                    </div>
                  )}
                </div>
                {uploadingKinds[kind] && (
                  <div className="mt-1.5 text-[12px] text-[var(--ink-muted)]" role="status">
                    Subiendo foto…
                  </div>
                )}
                {photoErrors[kind] && (
                  <div className="mt-1.5 text-[12px] font-semibold text-[var(--danger-fg)]" role="alert">
                    {photoErrors[kind]}{' '}
                    {retryFile[kind] && (
                      <button
                        type="button"
                        className="gk-focus font-semibold underline"
                        onClick={() => void uploadPhoto(kind, retryFile[kind]!)}
                      >
                        Reintentar
                      </button>
                    )}
                  </div>
                )}
                {!uploadDisabled && !meta && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    <input
                      ref={(el) => {
                        cameraInputRefs.current[kind] = el;
                      }}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      capture="environment"
                      aria-label="Tomar foto"
                      className="sr-only"
                      onChange={(event) => {
                        const file = event.target.files?.[0];
                        if (file) void uploadPhoto(kind, file);
                        event.target.value = '';
                      }}
                    />
                    <input
                      ref={(el) => {
                        fileInputRefs.current[kind] = el;
                      }}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      aria-label="Elegir archivo"
                      className="sr-only"
                      onChange={(event) => {
                        const file = event.target.files?.[0];
                        if (file) void uploadPhoto(kind, file);
                        event.target.value = '';
                      }}
                    />
                    <button
                      type="button"
                      disabled={uploadingKinds[kind] === true}
                      className="gk-focus rounded-[8px] bg-[var(--primary)] px-2.5 py-1 text-[12.5px] font-semibold text-[var(--primary-fg)] disabled:opacity-50"
                      onClick={() => cameraInputRefs.current[kind]?.click()}
                    >
                      Tomar foto
                    </button>
                    <button
                      type="button"
                      disabled={uploadingKinds[kind] === true}
                      className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[12.5px] font-semibold disabled:opacity-50"
                      onClick={() => fileInputRefs.current[kind]?.click()}
                    >
                      Elegir archivo
                    </button>
                  </div>
                )}
                {!uploadDisabled && meta && (
                  <div className="mt-2">
                    <input
                      ref={(el) => {
                        cameraInputRefs.current[kind] = el;
                      }}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      aria-label="Elegir archivo"
                      className="sr-only"
                      onChange={(event) => {
                        const file = event.target.files?.[0];
                        if (file) void uploadPhoto(kind, file);
                        event.target.value = '';
                      }}
                    />
                    <button
                      type="button"
                      disabled={uploadingKinds[kind] === true}
                      className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[12.5px] font-semibold disabled:opacity-50"
                      onClick={() => cameraInputRefs.current[kind]?.click()}
                    >
                      Cambiar foto
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      <section
        className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-4"
        aria-label="Instalación y firma"
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <h2 className="m-0 text-[16px] font-bold">Instalación y firma</h2>
          <span
            className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${pillClass(
              signed ? 'ok' : missingForSignature.length > 0 ? 'danger' : 'neutral',
            )}`}
          >
            {signed
              ? 'instalación firmada'
              : missingForSignature.length > 0
                ? 'sin verificar · paso fallido'
                : 'lista para firmar'}
          </span>
        </div>

        <div className="mt-2 grid gap-2 sm:grid-cols-3">
          <div className="rounded-[8px] border border-[var(--border)] p-2.5">
            <div className="text-[11px] uppercase tracking-wide text-[var(--ink-muted)]">Instaló</div>
            <div className="text-[13px] font-semibold">
              {installation?.installedByName ?? user?.fullName ?? 'sin dato'}
            </div>
            <div className="text-[11.5px] text-[var(--ink-muted)]">
              {installation
                ? formatDeviceTimestamp(installation.installedAt)
                : 'se registra con la hora del servidor al firmar'}
            </div>
          </div>
          <div className="rounded-[8px] border border-[var(--border)] p-2.5">
            <div className="text-[11px] uppercase tracking-wide text-[var(--ink-muted)]">
              Condición para firmar
            </div>
            <div className="text-[13px] font-semibold">
              {signed
                ? 'Instalación firmada'
                : missingForSignature.length > 0
                  ? `Faltan: ${missingForSignature.join(', ')}.`
                  : '5 pasos aprobados + 2 fotos + firmware'}
            </div>
            <div className="text-[11.5px] text-[var(--ink-muted)]">
              La firma se habilita solo con todo aprobado.
            </div>
          </div>
          <div className="rounded-[8px] border border-[var(--border)] p-2.5">
            <div className="text-[11px] uppercase tracking-wide text-[var(--ink-muted)]">
              Estado
            </div>
            <div className="text-[13px] font-semibold">
              {verificationLabel(verification.status)}
            </div>
            <div className="text-[11.5px] text-[var(--ink-muted)]">
              {signed ? 'Evidencia y pasos en solo lectura.' : 'Se registran nombre y hora de quien instala.'}
            </div>
          </div>
        </div>

        {signed && (
          <div className="mt-2 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-2.5 text-[12px]">
            Instaló: {installation.installedByName} (sesión) · Hora de instalación:{' '}
            {formatDeviceTimestamp(installation.installedAt)} (hora del servidor). Evidencia y pasos
            en solo lectura.
          </div>
        )}

        {canWrite && eligible && !signed && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!canPlainSign(missingForSignature) || signing}
              onClick={() => void signInstallation()}
              className="gk-focus rounded-[8px] bg-[var(--primary)] px-3 py-1.5 text-[13px] font-semibold text-[var(--primary-fg)] disabled:opacity-50"
            >
              {signing ? 'Firmando…' : 'Firmar verificación en sitio'}
            </button>
            {missingForSignature.length > 0 ? (
              <span className="text-[12px] text-[var(--danger-fg)]">
                No se puede firmar: faltan {missingForSignature.join(', ')}.
              </span>
            ) : (
              <span className="text-[12px] text-[var(--ink-muted)]">
                El dueño también podrá ver la verificación y las fotos en solo lectura.
              </span>
            )}
          </div>
        )}
      </section>

      <section
        className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-4"
        aria-label="Revisión del mismo día"
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <h2 className="m-0 text-[16px] font-bold">Revisión del mismo día</h2>
          {!signed && <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${pillClass('neutral')}`}>se habilita al firmar</span>}
          {signed && !review && <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${pillClass('warn')}`}>pendiente de revisión</span>}
          {review && <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${pillClass('ok')}`}>verificada</span>}
        </div>

        {!signed ? (
          <p className="mt-2 mb-0 text-[12.5px] text-[var(--ink-muted)]">
            La revisión del mismo día se habilita después de firmar la instalación.
          </p>
        ) : (
          <>
            <p className="mt-2 mb-0 max-w-[90ch] text-[12px] text-[var(--ink-muted)]">
              Segunda persona distinta de quien instaló, contra esta pantalla, con el camión
              detenido y antes de que la unidad salga a ruta.
            </p>
            <div className="mt-2 grid gap-2 sm:grid-cols-4" data-testid="review-screen">
              <div className="rounded-[8px] border border-[var(--border)] p-2.5">
                <div className="text-[11px] uppercase tracking-wide text-[var(--ink-muted)]">
                  Última conexión
                </div>
                <div className="text-[13px] font-semibold tnum">
                  {formatDeviceDate(snapshot?.lastSeenAt ?? device.health.lastSeenAt)}
                </div>
                <div className="text-[11.5px] text-[var(--ink-muted)]">
                  {formatAge(snapshot?.lastSeenAgeSeconds ?? device.health.lastSeenAgeSeconds)}
                </div>
              </div>
              <div className="rounded-[8px] border border-[var(--border)] p-2.5">
                <div className="text-[11px] uppercase tracking-wide text-[var(--ink-muted)]">
                  Voltaje del reporte
                </div>
                <div className="text-[13px] font-semibold tnum">
                  {formatVoltage(snapshot?.voltageV ?? verification.lastReport.voltageV ?? device.health.voltageV)}
                </div>
                <div className="text-[11.5px] text-[var(--ink-muted)]">
                  Rango 11.5–14.5 V o 23–28 V
                </div>
              </div>
              <div className="rounded-[8px] border border-[var(--border)] p-2.5">
                <div className="text-[11px] uppercase tracking-wide text-[var(--ink-muted)]">
                  Ignición encendida y apagada
                </div>
                <div className="text-[12.5px] font-semibold">
                  apagada {formatDeviceTimestamp(ignitionTimes.offAt)} · encendida{' '}
                  {formatDeviceTimestamp(ignitionTimes.onAt)}
                </div>
                <div className="text-[11.5px] text-[var(--ink-muted)]">
                  Estado actual:{' '}
                  {ignitionTimes.current === null
                    ? 'sin dato'
                    : ignitionTimes.current
                      ? 'encendida'
                      : 'apagada'}
                </div>
              </div>
              <div className="rounded-[8px] border border-[var(--border)] p-2.5">
                <div className="text-[11px] uppercase tracking-wide text-[var(--ink-muted)]">
                  Velocidad
                </div>
                <div className="text-[13px] font-semibold tnum">
                  {(() => {
                    const speed = snapshot?.speedKmh ?? device.health.speedKmh;
                    return speed === null || speed === undefined ? 'sin dato' : `${speed} km/h`;
                  })()}
                </div>
                <div className="text-[11.5px] text-[var(--ink-muted)]">
                  Un punto en movimiento con velocidad coherente en km/h (el backend ya convirtió de
                  nudos).
                </div>
              </div>
            </div>

            {review ? (
              <div className="mt-3" data-testid="same-day-review-signed">
                <div className="grid gap-2 text-[12.5px] sm:grid-cols-2">
                  <div>
                    Revisó: <strong>{review.reviewedByName}</strong> ·{' '}
                    {formatDeviceTimestamp(review.signedAt)}
                  </div>
                  <div>
                    Registró: {review.recordedBy.fullName} ·{' '}
                    {review.result === 'sin_defectos' ? 'Sin defectos' : 'Con defectos'}
                  </div>
                </div>
                {review.defects.some((defect) => defect.phase === 'revision_dia') && (
                  <ul className="mt-2 list-none space-y-1 p-0 text-[12.5px]" data-testid="review-defects">
                    {review.defects
                      .filter((defect) => defect.phase === 'revision_dia')
                      .map((defect) => (
                      <li key={defect.id} className="rounded-[8px] border border-[var(--border)] p-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${pillClass(defect.status === 'corregido' ? 'ok' : 'danger')}`}>
                            {defect.status}
                          </span>
                          <span className="text-[11px] text-[var(--ink-muted)]">
                            {defect.phase === 'posterior' ? 'corrección posterior' : 'revisión del día'}
                          </span>
                        </div>
                        <div className="mt-1">{defect.description}</div>
                        {defect.correction && (
                          <div className="text-[var(--ink-muted)]">Corrección: {defect.correction}</div>
                        )}
                        <div className="text-[11px] text-[var(--ink-muted)]">
                          Registró {defect.recordedBy.fullName} · {formatDeviceTimestamp(defect.recordedAt)}
                          {defect.correctedAt
                            ? ` · corrigió ${defect.correctedBy?.fullName ?? ''} · ${formatDeviceTimestamp(defect.correctedAt)}`
                            : ''}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
                {review.defects.some((defect) => defect.phase === 'revision_dia' && defect.status === 'corregido') && (
                  <p className="mt-2 mb-0 text-[12px] text-[var(--ink-muted)]">
                    Los defectos corregidos cuentan para la señal de defectos de la puerta Fase 1.
                  </p>
                )}
              </div>
            ) : canWrite ? (
              <form onSubmit={(event) => void submitReview(event)} className="mt-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="flex flex-col gap-1 text-[12px]">
                    Revisó *
                    <input
                      aria-label="Revisó *"
                      value={reviewedByName}
                      onChange={(event) => setReviewedByName(event.target.value)}
                      disabled={savingReview}
                      aria-invalid={reviewerSame ? true : undefined}
                      aria-describedby={reviewerSame ? 'reviewer-same-error' : undefined}
                      className={`gk-focus min-h-[36px] rounded-[6px] border px-2 py-1 ${
                        reviewerSame
                          ? 'border-2 border-[var(--danger-fg)] bg-[var(--danger-bg)]'
                          : 'border-[var(--border)] bg-[var(--card)]'
                      }`}
                    />
                    {reviewerSame && (
                      <span
                        id="reviewer-same-error"
                        className="text-[11.5px] font-semibold text-[var(--danger-fg)]"
                      >
                        El revisor debe ser una persona distinta de quien instaló.
                      </span>
                    )}
                  </label>
                  <label className="flex flex-col gap-1 text-[12px]">
                    Resultado de la revisión *
                    <select
                      aria-label="Resultado de la revisión *"
                      value={reviewResult}
                      onChange={(event) => {
                        const next = event.target.value as '' | 'sin_defectos' | 'con_defectos';
                        setReviewResult(next);
                        if (next === 'sin_defectos') {
                          setReviewDefects([]);
                        } else if (next === 'con_defectos' && reviewDefects.length === 0) {
                          setReviewDefects([{ description: '', correction: '', status: 'corregido' }]);
                        }
                      }}
                      disabled={savingReview}
                      className="gk-focus min-h-[36px] rounded-[6px] border border-[var(--border)] bg-[var(--card)] px-2 py-1"
                    >
                      <option value="">Selecciona…</option>
                      <option value="sin_defectos">Sin defectos</option>
                      <option value="con_defectos">Con defectos</option>
                    </select>
                  </label>
                </div>

                {reviewResult === 'con_defectos' && (
                  <div className="mt-3" data-testid="review-defect-list">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="m-0 text-[13.5px] font-bold">Defectos de la revisión</h3>
                      <button
                        type="button"
                        onClick={() =>
                          setReviewDefects((prev) => [
                            ...prev,
                            { description: '', correction: '', status: 'corregido' },
                          ])
                        }
                        disabled={savingReview}
                        className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[12.5px] font-semibold"
                      >
                        Agregar defecto
                      </button>
                    </div>
                    <ul className="mt-2 list-none space-y-2 p-0">
                      {reviewDefects.map((defect, index) => (
                        <li
                          key={index}
                          className="grid gap-2 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-2.5 sm:grid-cols-3"
                        >
                          <label className="flex flex-col gap-1 text-[12px]">
                            Defecto detectado *
                            <input
                              aria-label="Defecto detectado *"
                              value={defect.description}
                              onChange={(event) =>
                                setReviewDefects((prev) =>
                                  prev.map((entry, i) =>
                                    i === index
                                      ? { ...entry, description: event.target.value }
                                      : entry,
                                  ),
                                )
                              }
                              disabled={savingReview}
                              className="gk-focus min-h-[36px] rounded-[6px] border border-[var(--border)] bg-[var(--card)] px-2 py-1"
                            />
                          </label>
                          <label className="flex flex-col gap-1 text-[12px]">
                            Corrección aplicada *
                            <input
                              aria-label="Corrección aplicada *"
                              value={defect.correction}
                              onChange={(event) =>
                                setReviewDefects((prev) =>
                                  prev.map((entry, i) =>
                                    i === index
                                      ? { ...entry, correction: event.target.value }
                                      : entry,
                                  ),
                                )
                              }
                              disabled={savingReview}
                              className="gk-focus min-h-[36px] rounded-[6px] border border-[var(--border)] bg-[var(--card)] px-2 py-1"
                            />
                          </label>
                          <label className="flex flex-col gap-1 text-[12px]">
                            Estado *
                            <select
                              aria-label="Estado *"
                              value={defect.status}
                              onChange={(event) =>
                                setReviewDefects((prev) =>
                                  prev.map((entry, i) =>
                                    i === index
                                      ? {
                                          ...entry,
                                          status: event.target.value as
                                            | 'corregido'
                                            | 'sin_corregir',
                                        }
                                      : entry,
                                  ),
                                )
                              }
                              disabled={savingReview}
                              className="gk-focus min-h-[36px] rounded-[6px] border border-[var(--border)] bg-[var(--card)] px-2 py-1"
                            >
                              <option value="corregido">corregido</option>
                              <option value="sin_corregir">sin_corregir</option>
                            </select>
                          </label>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {reviewerSame && (
                  <div
                    role="alert"
                    className="mt-2 rounded-[8px] border border-[var(--border)] bg-[var(--danger-bg)] px-3 py-2 text-[12.5px] text-[var(--danger-fg)]"
                  >
                    El revisor debe ser una persona distinta de quien instaló.
                  </div>
                )}
                {hasUncorrected && (
                  <div
                    role="alert"
                    className="mt-2 rounded-[8px] border border-[var(--border)] bg-[var(--danger-bg)] px-3 py-2 text-[12.5px] text-[var(--danger-fg)]"
                  >
                    No se puede firmar la revisión: hay un defecto sin corregir. Corrígelo o registra
                    su corrección.
                  </div>
                )}

                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <button
                    type="submit"
                    disabled={!canSignReview || savingReview}
                    className="gk-focus rounded-[8px] bg-[var(--primary)] px-3 py-1.5 text-[13px] font-semibold text-[var(--primary-fg)] disabled:opacity-50"
                  >
                    {savingReview ? 'Firmando revisión…' : 'Firmar revisión'}
                  </button>
                  {!canSignReview && (
                    <span className="text-[12px] text-[var(--ink-muted)]">
                      {reviewerSame
                        ? 'Corrige el revisor para habilitar la firma.'
                        : hasUncorrected
                          ? 'Corrige el defecto para habilitar la firma.'
                          : 'Completa revisor, resultado y defectos corregidos para firmar.'}
                    </span>
                  )}
                </div>
              </form>
            ) : (
              <p className="mt-3 mb-0 text-[12.5px] text-[var(--ink-muted)]">
                Revisión pendiente por una segunda persona; el dueño consulta en solo lectura.
              </p>
            )}

          </>
        )}
      </section>

      {signed && (
        <section
          className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-4"
          aria-label="Correcciones posteriores"
          data-testid="posterior-corrections"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="m-0 text-[16px] font-bold">Correcciones posteriores</h2>
              <p className="mt-0.5 mb-0 text-[11.5px] text-[var(--ink-muted)]">
                Firma inmutable · no edita lo firmado
              </p>
            </div>
            {canWrite && review && (
              <button
                type="button"
                className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[12.5px] font-semibold"
                onClick={() => setCorrectionFormOpen((open) => !open)}
              >
                Registrar corrección posterior
              </button>
            )}
          </div>
          <p className="mt-2 mb-0 text-[12px] leading-snug text-[var(--ink-muted)]">
            {POSTERIOR_CORRECTIONS_NOTE}
          </p>
          {review && review.defects.some((defect) => defect.phase === 'posterior') ? (
            <ul className="mt-2 list-none space-y-1 p-0 text-[12.5px]">
              {review.defects
                .filter((defect) => defect.phase === 'posterior')
                .map((defect) => (
                  <li key={defect.id} className="rounded-[8px] border border-[var(--border)] p-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${pillClass('ok')}`}>
                        {defect.status}
                      </span>
                      <span className="text-[11px] text-[var(--ink-muted)]">corrección posterior</span>
                    </div>
                    <div className="mt-1">
                      <strong>Defecto:</strong> {defect.description}
                    </div>
                    {defect.correction && (
                      <div>
                        <strong>Corrección:</strong> {defect.correction}
                      </div>
                    )}
                    <div className="text-[11px] text-[var(--ink-muted)]">
                      Registró {defect.recordedBy.fullName} · {formatDeviceTimestamp(defect.recordedAt)}
                    </div>
                  </li>
                ))}
            </ul>
          ) : (
            <p className="mt-2 mb-0 text-[12px] text-[var(--ink-muted)]">
              Sin correcciones posteriores.
            </p>
          )}

          {canWrite && review && correctionFormOpen && (
            <form
              onSubmit={(event) => void submitCorrection(event)}
              className="mt-3 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-3"
            >
              <h3 className="m-0 text-[13.5px] font-bold">Registrar corrección posterior</h3>
              <p className="mt-0.5 mb-2 text-[11.5px] text-[var(--ink-muted)]">
                Se registra como fila nueva con autor y hora; no edita la firma, las fotos ni la
                revisión firmada.
              </p>
              <div className="grid gap-2 sm:grid-cols-2">
                <label className="flex flex-col gap-1 text-[12px]">
                  Defecto detectado *
                  <input
                    aria-label="Defecto posterior detectado *"
                    value={correctionDescription}
                    onChange={(event) => setCorrectionDescription(event.target.value)}
                    className="gk-focus min-h-[36px] rounded-[6px] border border-[var(--border)] bg-[var(--card)] px-2 py-1"
                  />
                </label>
                <label className="flex flex-col gap-1 text-[12px]">
                  Corrección aplicada *
                  <input
                    aria-label="Corrección posterior aplicada *"
                    value={correctionText}
                    onChange={(event) => setCorrectionText(event.target.value)}
                    className="gk-focus min-h-[36px] rounded-[6px] border border-[var(--border)] bg-[var(--card)] px-2 py-1"
                  />
                </label>
              </div>
              <button
                type="submit"
                disabled={savingCorrection}
                className="gk-focus mt-2 rounded-[8px] bg-[var(--primary)] px-2.5 py-1 text-[12.5px] font-semibold text-[var(--primary-fg)] disabled:opacity-50"
              >
                {savingCorrection ? 'Registrando…' : 'Registrar corrección'}
              </button>
            </form>
          )}
        </section>
      )}
    </div>
  );
}

function canPlainSign(missing: string[]): boolean {
  return missing.length === 0;
}
