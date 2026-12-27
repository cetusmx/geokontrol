import type {
  DiscardApplyResult,
  LocalQueueDb,
  StorageUsage,
  QueueCounts,
} from '../storage/localDb';
import type { MobileSecureStore } from '../storage/secureStore';
import type { MobileApiClient } from '../api/client';
import type { QueueItemReport, QueueSnapshotInput, RouteSheetResponse } from '@geokontrol/core';
import { MobileApiError, MobileNetworkError } from '../api/client';
import { updateRequiredFromError } from './version';

export interface MobileSessionDeps {
  api: MobileApiClient;
  secureStore: MobileSecureStore;
  db: LocalQueueDb;
  now?: () => Date;
  deviceModel?: string | null;
  osVersion?: string | null;
  /** En S1 no hay sincronización completa (E03-S3); se conserva como costura. */
  attemptSyncEligible?: () => Promise<void>;
}

export interface RedeemResult {
  routeSheet: RouteSheetResponse['routeSheet'];
  sheetRevision: string;
  discardResults: DiscardApplyResult[];
}

export async function redeemAndStore(
  deps: MobileSessionDeps,
  code: string,
): Promise<RedeemResult> {
  const now = (deps.now ?? (() => new Date()))();
  const clientId = await deps.secureStore.getOrCreateClientId();
  const response = await deps.api.redeem({
    code,
    clientId,
    deviceModel: deps.deviceModel ?? 'Android',
    osVersion: deps.osVersion ?? null,
  });
  await deps.secureStore.setCredential(response.credential);
  await deps.secureStore.setClientId(clientId);
  await deps.db.saveRouteSheetCache({
    tripId: response.routeSheet.trip.id,
    unitId: response.routeSheet.trip.unit.id,
    revision: response.sheetRevision,
    routeSheet: response.routeSheet,
    downloadedAt: now.toISOString(),
  });
  await deps.db.deleteMeta('device_revoked');
  let discardResults: DiscardApplyResult[] = [];
  if (response.discardInstructions.length > 0) {
    if (deps.attemptSyncEligible) {
      try {
        await deps.attemptSyncEligible();
      } catch {
        // En S1 no hay envío de cola; la instrucción se aplica a los restantes.
      }
    }
    discardResults = await deps.db.applyDiscardInstructions(response.discardInstructions);
  }
  await reportQueueIfPossible(deps, response.credential);
  return {
    routeSheet: response.routeSheet,
    sheetRevision: response.sheetRevision,
    discardResults,
  };
}

export async function loadRouteSheetAndCache(
  deps: MobileSessionDeps,
  token: string,
): Promise<RouteSheetResponse> {
  const now = (deps.now ?? (() => new Date()))();
  const response = await deps.api.getRouteSheet(token);
  await deps.db.saveRouteSheetCache({
    tripId: response.routeSheet.trip.id,
    unitId: response.routeSheet.trip.unit.id,
    revision: response.sheetRevision,
    routeSheet: response.routeSheet,
    downloadedAt: now.toISOString(),
  });
  return response;
}

export async function markDeviceRevoked(
  deps: Pick<MobileSessionDeps, 'db' | 'secureStore'>,
): Promise<void> {
  await deps.db.setMeta('device_revoked', '1');
  await deps.secureStore.deleteCredential();
}

export function buildQueueSnapshot(
  counts: QueueCounts,
  items?: QueueItemReport[],
): QueueSnapshotInput {
  return {
    total: counts.total,
    pending: counts.pending,
    error: counts.error,
    byType: {
      deliveries: counts.byType.deliveries,
      points: counts.byType.points,
      closeSignals: counts.byType.closeSignals,
    },
    oldestAt: counts.oldestAt,
    ...(items !== undefined ? { items } : {}),
  };
}

export async function reportQueueIfPossible(
  deps: Pick<MobileSessionDeps, 'api' | 'db'>,
  token: string,
): Promise<void> {
  const counts = await deps.db.getQueueCounts();
  const report = await deps.db.buildQueueItemReports();
  try {
    const response = await deps.api.reportQueueStatus(
      token,
      buildQueueSnapshot(counts, report.items),
    );
    const rejected = new Set(
      (response.queueReport?.rejected ?? []).map((entry) => entry.itemId.toLowerCase()),
    );
    await deps.db.markQueueItemReplacementsReported(
      report.replacementsToMark.filter((id) => !rejected.has(id.toLowerCase())),
    );
  } catch {
    // El reporte es de cortesía; no debe tumbar la pantalla sin conexión.
  }
}

export interface RefreshOutcome {
  routeSheet: RouteSheetResponse['routeSheet'] | null;
  sheetRevision: string | null;
  pendingDiscardInstructions: RouteSheetResponse['pendingDiscardInstructions'];
  revoked: boolean;
  updateRequired: { minVersion: string; minBuild: number } | null;
  noTrip: boolean;
  offline: boolean;
  errorMessage: string | null;
}

export async function refreshMobileSession(
  deps: MobileSessionDeps,
  options: { online: boolean; token?: string | null },
): Promise<RefreshOutcome> {
  const cached = await deps.db.getRouteSheetCache();
  const token = options.token ?? (await deps.secureStore.getCredential());
  if (!options.online) {
    return {
      routeSheet: cached?.routeSheet ?? null,
      sheetRevision: cached?.revision ?? null,
      pendingDiscardInstructions: [],
      revoked: false,
      updateRequired: null,
      noTrip: false,
      offline: true,
      errorMessage: null,
    };
  }
  if (!token) {
    return {
      routeSheet: cached?.routeSheet ?? null,
      sheetRevision: cached?.revision ?? null,
      pendingDiscardInstructions: [],
      revoked: (await deps.db.getMeta('device_revoked')) === '1',
      updateRequired: null,
      noTrip: false,
      offline: false,
      errorMessage: null,
    };
  }
  try {
    const response = await loadRouteSheetAndCache(deps, token);
    if (response.pendingDiscardInstructions.length > 0) {
      if (deps.attemptSyncEligible) {
        try {
          await deps.attemptSyncEligible();
        } catch {
          // Si la sincronización falla, la instrucción se aplica a lo restante.
        }
      }
      await deps.db.applyDiscardInstructions(response.pendingDiscardInstructions);
    }
    await reportQueueIfPossible(deps, token);
    return {
      routeSheet: response.routeSheet,
      sheetRevision: response.sheetRevision,
      pendingDiscardInstructions: response.pendingDiscardInstructions,
      revoked: false,
      updateRequired: null,
      noTrip: false,
      offline: false,
      errorMessage: null,
    };
  } catch (error) {
    if (error instanceof MobileNetworkError) {
      return {
        routeSheet: cached?.routeSheet ?? null,
        sheetRevision: cached?.revision ?? null,
        pendingDiscardInstructions: [],
        revoked: false,
        updateRequired: null,
        noTrip: false,
        offline: true,
        errorMessage: null,
      };
    }
    if (error instanceof MobileApiError) {
      if (error.code === 'MOBILE_DEVICE_REVOKED') {
        await markDeviceRevoked(deps);
        return {
          routeSheet: cached?.routeSheet ?? null,
          sheetRevision: cached?.revision ?? null,
          pendingDiscardInstructions: [],
          revoked: true,
          updateRequired: null,
          noTrip: false,
          offline: false,
          errorMessage: null,
        };
      }
      if (error.code === 'APP_UPDATE_REQUIRED' || error.status === 426) {
        const info = updateRequiredFromError(error);
        return {
          routeSheet: cached?.routeSheet ?? null,
          sheetRevision: cached?.revision ?? null,
          pendingDiscardInstructions: [],
          revoked: false,
          updateRequired: info,
          noTrip: false,
          offline: false,
          errorMessage: null,
        };
      }
      if (error.code === 'MOBILE_TRIP_NOT_PUBLISHED' || error.status === 404) {
        return {
          routeSheet: null,
          sheetRevision: null,
          pendingDiscardInstructions: [],
          revoked: false,
          updateRequired: null,
          noTrip: true,
          offline: false,
          errorMessage: null,
        };
      }
      return {
        routeSheet: cached?.routeSheet ?? null,
        sheetRevision: cached?.revision ?? null,
        pendingDiscardInstructions: [],
        revoked: false,
        updateRequired: null,
        noTrip: false,
        offline: false,
        errorMessage: error.message,
      };
    }
    return {
      routeSheet: cached?.routeSheet ?? null,
      sheetRevision: cached?.revision ?? null,
      pendingDiscardInstructions: [],
      revoked: false,
      updateRequired: null,
      noTrip: false,
      offline: false,
      errorMessage: error instanceof Error ? error.message : 'No se pudo actualizar la hoja.',
    };
  }
}

export type { StorageUsage };
