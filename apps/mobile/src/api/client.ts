import * as Application from 'expo-application';
import { Platform } from 'react-native';
import {
  MOBILE_HEADER_APP_BUILD,
  MOBILE_HEADER_APP_VERSION,
  type ErrorEnvelope,
  type QueueSnapshotInput,
  type RedeemPairingRequest,
  type RedeemPairingResponse,
  type RouteSheetResponse,
  type QueueStatusResponse,
  type SyncRequest,
  type SyncResponse,
} from '@geokontrol/core';
import {
  DEFAULT_API_BASE_URL,
  MOBILE_APP_BUILD_FALLBACK,
  MOBILE_APP_VERSION_FALLBACK,
} from '../config';

export class MobileApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly fields?: Record<string, string[]>;
  readonly minVersion?: string;
  readonly minBuild?: number;

  constructor(status: number, envelope: ErrorEnvelope) {
    super(envelope.message);
    this.name = 'MobileApiError';
    this.status = status;
    this.code = envelope.code;
    this.fields = envelope.fields;
    this.minVersion = envelope.minVersion;
    this.minBuild = envelope.minBuild;
  }
}

export class MobileNetworkError extends Error {
  constructor(message = 'Sin conexión con el servidor.') {
    super(message);
    this.name = 'MobileNetworkError';
  }
}

export interface MobileAppInfo {
  version: string;
  build: number;
  deviceModel: string | null;
  osVersion: string | null;
}

export function currentMobileAppInfo(): MobileAppInfo {
  const version = Application.nativeApplicationVersion || MOBILE_APP_VERSION_FALLBACK;
  const rawBuild = Application.nativeBuildVersion;
  const parsedBuild = rawBuild ? Number.parseInt(rawBuild, 10) : Number.NaN;
  return {
    version,
    build: Number.isInteger(parsedBuild) && parsedBuild >= 0 ? parsedBuild : MOBILE_APP_BUILD_FALLBACK,
    deviceModel: Platform.OS === 'android' ? 'Android' : Platform.OS,
    osVersion: String(Platform.Version ?? ''),
  };
}

export class MobileApiClient {
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly appInfo: () => MobileAppInfo;
  private readonly timeoutMs: number;

  constructor(options: {
    baseUrl?: string;
    fetchImpl?: typeof fetch;
    appInfo?: () => MobileAppInfo;
    timeoutMs?: number;
  } = {}) {
    this.baseUrl = (options.baseUrl ?? DEFAULT_API_BASE_URL).replace(/\/+$/, '');
    this.fetchImpl = options.fetchImpl ?? ((...args) => fetch(...args));
    this.appInfo = options.appInfo ?? currentMobileAppInfo;
    this.timeoutMs = options.timeoutMs ?? 15_000;
  }

  headers(token?: string): Record<string, string> {
    const info = this.appInfo();
    const headers: Record<string, string> = {
      Accept: 'application/json',
      [MOBILE_HEADER_APP_VERSION]: info.version,
      [MOBILE_HEADER_APP_BUILD]: String(info.build),
    };
    if (token) headers.Authorization = `Bearer ${token}`;
    return headers;
  }

  private async request<T>(
    path: string,
    options: { method?: string; token?: string; body?: unknown } = {},
  ): Promise<T> {
    const headers = this.headers(options.token);
    if (options.body !== undefined) headers['Content-Type'] = 'application/json';
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    let response: Response;
    let payload: unknown = null;
    try {
      response = await this.fetchImpl(`${this.baseUrl}${path}`, {
        method: options.method ?? 'GET',
        headers,
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
        signal: controller.signal,
      });
      const contentType = response.headers?.get?.('content-type') ?? '';
      if (contentType.includes('application/json')) {
        try {
          payload = await response.json();
        } catch {
          payload = null;
        }
      }
    } catch (error) {
      throw new MobileNetworkError(
        error instanceof Error ? error.message : 'Sin conexión con el servidor.',
      );
    } finally {
      clearTimeout(timer);
    }

    if (!response.ok) {
      const envelope: ErrorEnvelope =
        payload && typeof payload === 'object' && 'code' in payload && 'message' in payload
          ? (payload as ErrorEnvelope)
          : { code: 'INTERNAL_ERROR', message: 'No se pudo completar la operación.' };
      throw new MobileApiError(response.status, envelope);
    }
    if (payload === null) {
      throw new MobileApiError(response.status, {
        code: 'INTERNAL_ERROR',
        message: 'Respuesta inválida del servidor.',
      });
    }
    return payload as T;
  }

  redeem(body: RedeemPairingRequest): Promise<RedeemPairingResponse> {
    return this.request<RedeemPairingResponse>('/mobile/pairing/redeem', {
      method: 'POST',
      body,
    });
  }

  getRouteSheet(token: string): Promise<RouteSheetResponse> {
    return this.request<RouteSheetResponse>('/mobile/route-sheet', { token });
  }

  reportQueueStatus(token: string, queue: QueueSnapshotInput): Promise<QueueStatusResponse> {
    return this.request<QueueStatusResponse>('/mobile/queue-status', {
      method: 'POST',
      token,
      body: { queue },
    });
  }

  sync(token: string, body: SyncRequest): Promise<SyncResponse> {
    return this.request<SyncResponse>('/mobile/sync', {
      method: 'POST',
      token,
      body,
    });
  }
}

export function createDefaultMobileApiClient(): MobileApiClient {
  return new MobileApiClient();
}
