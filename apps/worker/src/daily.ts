/**
 * Trabajos horarios del seguimiento (`E05-REQ-33`, `E05-REQ-38`, `KR-3.2`).
 *
 * 1. Aviso nocturno de corralón: corre bajo el candado compartido y solo actúa
 *    después de la hora esperada más la tolerancia configuradas en la zona de
 *    la instalación (`AD-39`). Abre **una** alerta por unidad y día: la
 *    llave `corralon:<unitId>:<YYYY-MM-DD>` y el índice parcial de `alerts`
 *    hacen que repetir el chequeo cada hora no duplique nada. Sin corralón
 *    configurado no se evalúa ni se inventa la geocerca (`E05-REQ-39`).
 * 2. Recuperación de arranques pendientes: si la llamada de arranque falló tras
 *    registrar la salida del corralón, el viaje sigue `asignado`; este trabajo
 *    lo arranca por el mismo notificador del barrido (`E05-REQ-38`).
 * 3. Recuperación del aviso mudo: si la alerta de arranque no se pudo escribir
 *    cuando el viaje arrancó, el trabajo la abre después con la hora del
 *    arranque (`E05-REQ-32`).
 */

export type { DailyClient, DailyPool, DailyQueryable } from './jobs/advisory-lock.js';
export {
  DAILY_ADVISORY_LOCK_KEY,
  runCorralonCheck,
} from './jobs/corralon-check.js';
export type {
  CorralonCheckOptions,
  CorralonCheckResult,
} from './jobs/corralon-check.js';
export {
  PENDING_START_ADVISORY_LOCK_KEY,
  runPendingStartCheck,
} from './jobs/pending-start.js';
export type {
  PendingStartOptions,
  PendingStartResult,
} from './jobs/pending-start.js';
export {
  MUTE_START_ADVISORY_LOCK_KEY,
  runMuteStartCheck,
} from './jobs/mute-start.js';
export type { MuteStartOptions, MuteStartResult } from './jobs/mute-start.js';
export {
  PENDING_CLOSE_ADVISORY_LOCK_KEY,
  runPendingCloseCheck,
} from './jobs/pending-close.js';
export type {
  PendingCloseOptions,
  PendingCloseResult,
} from './jobs/pending-close.js';
export {
  UNCLOSED_TRIP_ADVISORY_LOCK_KEY,
  runUnclosedTripCheck,
} from './jobs/unclosed-trip.js';
export type {
  UnclosedTripOptions,
  UnclosedTripResult,
} from './jobs/unclosed-trip.js';
export {
  OPEN_SHIPMENTS_ADVISORY_LOCK_KEY,
  runOpenShipmentsCheck,
} from './jobs/open-shipments.js';
export type {
  OpenShipmentsOptions,
  OpenShipmentsResult,
} from './jobs/open-shipments.js';
export {
  VERDICT_FREEZE_ADVISORY_LOCK_KEY,
  runVerdictFreezeCheck,
} from './jobs/verdict-freeze.js';
export type {
  VerdictFreezeOptions,
  VerdictFreezeResult,
} from './jobs/verdict-freeze.js';
export {
  FUEL_RECONCILE_ADVISORY_LOCK_KEY,
  runFuelReconcileCheck,
} from './jobs/fuel-reconcile.js';
export type {
  FuelReconcileOptions,
  FuelReconcileResult,
} from './jobs/fuel-reconcile.js';
export {
  ANALYSIS_RECONCILE_ADVISORY_LOCK_KEY,
  runAnalysisReconcileCheck,
} from './jobs/analysis-reconcile.js';
export type {
  AnalysisReconcileOptions,
  AnalysisReconcileResult,
} from './jobs/analysis-reconcile.js';
export {
  ANALYSIS_MONTHLY_ADVISORY_LOCK_KEY,
  runAnalysisMonthlyCheck,
} from './jobs/analysis-monthly.js';
export type {
  AnalysisMonthlyOptions,
  AnalysisMonthlyResult,
} from './jobs/analysis-monthly.js';
export {
  DEVICES_DAILY_LINE_ADVISORY_LOCK_KEY,
  runDevicesDailyLine,
} from './jobs/device-daily-line.js';
export type {
  DevicesDailyLineDateResult,
  DevicesDailyLineOptions,
  DevicesDailyLineResult,
} from './jobs/device-daily-line.js';
export {
  DEVICES_TRACCAR_SYNC_ADVISORY_LOCK_KEY,
  runDevicesTraccarSync,
  sanitizeTraccarError,
} from './jobs/devices-traccar-sync.js';
export type {
  DevicesTraccarSyncOptions,
  DevicesTraccarSyncResult,
} from './jobs/devices-traccar-sync.js';
