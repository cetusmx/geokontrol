import {
  ERROR_CODES,
  type AdminAssistant,
  type AdminCatalogs,
  type AdminCorralon,
  type AdminDispatchSettings,
  type AdminFuelStation,
  type AdminOperator,
  type AdminTracking,
  type AdminTrackingSettings,
  type AdminUnit,
  type AdminUnitFuelReference,
  type AdminUnitFuelReferenceListResponse,
  type AdminWarehouse,
  type AlertList,
  type AnalysisTripDetail,
  type AnalysisTripListResponse,
  type CreateDecisionRequest,
  type DecisionDetail,
  type DecisionListResponse,
  type ExportAuditEvent,
  type MonthlyReportView,
  type MonthlyUnitView,
  type NonComparableListResponse,
  type QuarterlyDecisionsResponse,
  type UpdateDecisionRequest,
  type AuthMeResponse,
  type CancelOrderResponse,
  type CompanySettings,
  type CounterCaptureResponse,
  type CounterEligibleTripsResponse,
  type CreateCatalogAssistantRequest,
  type CreateCatalogFuelStationRequest,
  type CreateCatalogOperatorRequest,
  type CreateCatalogUnitRequest,
  type CreateCatalogWarehouseRequest,
  COUNTER_CAPTURE_TIMEOUT_MS,
  COUNTER_PHOTO_UPLOAD_TIMEOUT_MS,
  type CounterPhotoUploadResponse,
  type CreateCounterCaptureRequest,
  type CreateOrderRequest,
  type CreateOrderResponse,
  type CreateFuelLoadRequest,
  type CreateUserRequest,
  type CrewAvailability,
  type CustomerSearchResponse,
  type CreateCorrectionRequest,
  type DeviceBoardSummary,
  type DeviceConfirmRequest,
  type DeviceDailyLine,
  type DeviceDetail,
  type DeviceEligibleTripsResponse,
  type DeviceEscalation,
  type DeviceEscalationList,
  type DeviceEscalationStatus,
  type DeviceGateResponse,
  type DeviceIntakeBatchResult,
  type DeviceIntakeRequest,
  type DeviceInventoryResponse,
  type DeviceLinkRequest,
  type DeviceListQuery,
  type DevicePhotoKind,
  type DevicePhotoMeta,
  type DeviceReplaceRequest,
  type DeviceSettings,
  type DeviceVerification,
  type SaveReadingsRequest,
  type SignReviewRequest,
  type UpdateFirmwareRequest,
  type UpdateSimRequest,
  type DispatchBoard,
  type DispatchShipmentRouteResponse,
  type DispatchCatalogs,
  type ErrorEnvelope,
  type FleetFuelSummary,
  type FuelLoadDetail,
  type FuelLoadListResponse,
  type FuelLoadPhotoMeta,
  type FuelSegmentDetail,
  type FuelSegmentListResponse,
  type FuelSegmentStatus,
  type FuelSegmentCompleteness,
  type FuelUnitListResponse,
  type TripFuelAttribution,
  type GetOrderDetailResponse,
  type ListDispatchShipmentsResponse,
  type ListOrdersResponse,
  type ListUsersResponse,
  type LoginRequest,
  type LoginResponse,
  type MergeDispatchShipmentResponse,
  type MobileDeviceDetail,
  type MobileDeviceListQuery,
  type MobileDeviceListResponse,
  type CreateMobileDeviceRequest,
  type CreateMobileDeviceResponse,
  type CreatePairingCodeRequest,
  type DiscardInstruction,
  type DiscardInstructionRequest,
  type EvidenceTripDetail,
  type EvidenceTripListQuery,
  type EvidenceTripListResponse,
  type UpdateMobileDeviceRequest,
  type OrderMode,
  type OrderStatus,
  type PatchOrderRequest,
  type PatchOrderResponse,
  type PlanStopInput,
  type ReserveShipmentsResponse,
  type ResetPasswordRequest,
  type ResolveAlertRequest,
  type ResolveOpenOrdersResponse,
  type SaveTripRequest,
  type TelemetryAlert,
  type TripDetail,
  type TripListResponse,
  type TripLiveStatus,
  type TripPlan,
  type TripSummary,
  type TripTrack,
  type UnitJourney,
  type UpdateCatalogAssistantRequest,
  type UpdateCatalogFuelStationRequest,
  type UpdateCatalogOperatorRequest,
  type UpdateCatalogUnitRequest,
  type UpdateCatalogWarehouseRequest,
  type UpdateCompanyRequest,
  type UpdateCorralonRequest,
  type UpdateDispatchSettingsRequest,
  type UpdateFuelLoadRequest,
  type UpdateTrackingSettingsRequest,
  type UpdateUnitFuelReferenceRequest,
  type UpdateUserRequest,
  type UnitList,
  type UserSummary,
  type ValidatePinRequest,
  type ValidatePinResponse,
} from '@geokontrol/core';

/** Las cinco listas con escritura de `E09` (`9.1` y `9.2`). */
export type AdminCatalogList =
  | 'unidades'
  | 'operadores'
  | 'ayudantes'
  | 'gasolineras'
  | 'almacenes';

export type AdminCatalogEntry =
  | AdminUnit
  | AdminOperator
  | AdminAssistant
  | AdminFuelStation
  | AdminWarehouse;

export type CreateCatalogEntryRequest =
  | CreateCatalogUnitRequest
  | CreateCatalogOperatorRequest
  | CreateCatalogAssistantRequest
  | CreateCatalogFuelStationRequest
  | CreateCatalogWarehouseRequest;

export type UpdateCatalogEntryRequest =
  | UpdateCatalogUnitRequest
  | UpdateCatalogOperatorRequest
  | UpdateCatalogAssistantRequest
  | UpdateCatalogFuelStationRequest
  | UpdateCatalogWarehouseRequest;

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly fields?: Record<string, string[]>;

  constructor(status: number, envelope: ErrorEnvelope) {
    super(envelope.message);
    this.name = 'ApiError';
    this.status = status;
    this.code = envelope.code;
    this.fields = envelope.fields;
  }
}

export function formatApiError(err: unknown, fallbackMessage: string): string {
  if (!(err instanceof ApiError)) {
    return fallbackMessage;
  }
  if (!err.fields) {
    return err.message;
  }
  const extra = Object.values(err.fields)
    .flat()
    .map((msg) => msg.trim())
    .filter((msg) => msg.length > 0 && msg !== err.message);
  const uniqueExtra = [...new Set(extra)];
  if (uniqueExtra.length === 0) {
    return err.message;
  }
  return `${err.message} (${uniqueExtra.join(' ')})`;
}

export interface ApiHooks {
  onUnauthorized?: () => void;
  onPasswordChangeRequired?: () => void;
}

let hooks: ApiHooks = {};

export function registerApiHooks(nextHooks: ApiHooks): void {
  hooks = nextHooks;
}

const API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined) || '/api/v1';

/** Base de la API; el flujo en vivo la reutiliza para su `EventSource`. */
export function apiUrl(path: string): string {
  return `${API_BASE}${path}`;
}

const EVIDENCE_REQUEST_TIMEOUT_MS = 30_000;
const PHOTO_LOAD_TIMEOUT_MS = 30_000;

async function fetchWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit,
  options: { timeoutMs?: number; timeoutMessage?: string } = {},
): Promise<Response> {
  if (!options.timeoutMs) return fetch(input, init);
  const externalSignal = init.signal ?? undefined;
  const controller = new AbortController();
  let timedOut = false;
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) controller.abort();
    else externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, options.timeoutMs);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } catch (error) {
    if (timedOut) {
      throw new DOMException(
        options.timeoutMessage ?? 'La solicitud excedió el tiempo límite.',
        'TimeoutError',
      );
    }
    throw error;
  } finally {
    clearTimeout(timer);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}

async function requestJson<T>(
  path: string,
  init: RequestInit = {},
  options: {
    handleAuthErrors?: boolean;
    timeoutMs?: number;
    timeoutMessage?: string;
  } = { handleAuthErrors: true },
): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetchWithTimeout(
    apiUrl(path),
    {
      ...init,
      headers,
      credentials: 'include',
    },
    options,
  );

  if (response.status === 204) {
    return undefined as T;
  }

  const contentType = response.headers.get('content-type') ?? '';
  const payload = contentType.includes('application/json') ? await response.json() : null;

  if (!response.ok) {
    const envelope: ErrorEnvelope =
      payload && typeof payload.code === 'string' && typeof payload.message === 'string'
        ? (payload as ErrorEnvelope)
        : {
            code: ERROR_CODES.INTERNAL_ERROR,
            message: 'No se pudo completar la operación. Intenta de nuevo.',
          };

    if (options.handleAuthErrors !== false) {
      if (
        response.status === 401 &&
        envelope.code !== ERROR_CODES.INVALID_CURRENT_PASSWORD
      ) {
        hooks.onUnauthorized?.();
      } else if (
        response.status === 403 &&
        envelope.code === ERROR_CODES.PASSWORD_CHANGE_REQUIRED
      ) {
        hooks.onPasswordChangeRequired?.();
      }
    }

    throw new ApiError(response.status, envelope);
  }

  return payload as T;
}

export interface DeliveryPhotoResource {
  mediaType: string;
  url: string;
  kind: 'blob' | 'data';
}

interface DeliveryPhotoCacheEntry {
  promise: Promise<DeliveryPhotoResource>;
  url: string | null;
  refs: number;
  abort: AbortController;
  settled: boolean;
}

const deliveryPhotoCache = new Map<string, DeliveryPhotoCacheEntry>();

function revokeObjectUrl(url: string | null): void {
  if (url && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
    URL.revokeObjectURL(url);
  }
}

export function clearDeliveryPhotoCache(): void {
  for (const entry of deliveryPhotoCache.values()) {
    revokeObjectUrl(entry.url);
  }
  deliveryPhotoCache.clear();
}

export function releaseDeliveryPhoto(photoId: string): void {
  const entry = deliveryPhotoCache.get(photoId);
  if (!entry) return;
  entry.refs = Math.max(0, entry.refs - 1);
  if (entry.refs <= 0) {
    if (!entry.settled) entry.abort.abort();
    revokeObjectUrl(entry.url);
    deliveryPhotoCache.delete(photoId);
  }
}

export async function getDeliveryPhotoResource(
  photoId: string,
  options: { signal?: AbortSignal; timeoutMs?: number } = {},
): Promise<DeliveryPhotoResource> {
  if (options.signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }
  let entry = deliveryPhotoCache.get(photoId);
  if (!entry) {
    const created: DeliveryPhotoCacheEntry = {
      promise: Promise.resolve({ mediaType: 'image/jpeg', url: '', kind: 'data' }),
      url: null,
      refs: 0,
      abort: new AbortController(),
      settled: false,
    };
    const promise = (async (): Promise<DeliveryPhotoResource> => {
      const response = await fetchWithTimeout(
        apiUrl(`/deliveries/photos/${photoId}/content`),
        { method: 'GET', credentials: 'include', signal: created.abort.signal },
        {
          timeoutMs: options.timeoutMs ?? PHOTO_LOAD_TIMEOUT_MS,
          timeoutMessage: 'La carga de la fotografía excedió el tiempo límite.',
        },
      );
      if (!response.ok) {
        const contentType = response.headers.get('content-type') ?? '';
        const payload = contentType.includes('application/json')
          ? await response.json()
          : null;
        const envelope: ErrorEnvelope =
          payload && typeof payload.code === 'string' && typeof payload.message === 'string'
            ? (payload as ErrorEnvelope)
            : {
                code: ERROR_CODES.INTERNAL_ERROR,
                message: 'No se pudo cargar la fotografía.',
              };
        if (response.status === 401) hooks.onUnauthorized?.();
        throw new ApiError(response.status, envelope);
      }
      const mediaType = (response.headers.get('content-type') ?? 'image/jpeg')
        .split(';')[0]!
        .trim();
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
        const url = URL.createObjectURL(new Blob([bytes], { type: mediaType }));
        created.url = url;
        if (deliveryPhotoCache.get(photoId) !== created) {
          revokeObjectUrl(url);
          created.url = null;
        }
        return { mediaType, url, kind: 'blob' };
      }
      let binary = '';
      for (let index = 0; index < bytes.length; index += 1) {
        binary += String.fromCharCode(bytes[index]!);
      }
      return {
        mediaType,
        url: `data:${mediaType};base64,${btoa(binary)}`,
        kind: 'data',
      };
    })();
    created.promise = promise.then(
      (value) => {
        created.settled = true;
        return value;
      },
      (error) => {
        created.settled = true;
        if (deliveryPhotoCache.get(photoId) === created) {
          deliveryPhotoCache.delete(photoId);
        }
        throw error;
      },
    );
    deliveryPhotoCache.set(photoId, created);
    entry = created;
  }
  entry.refs += 1;
  let onAbort: (() => void) | undefined;
  let abortPromise: Promise<never> | undefined;
  if (options.signal) {
    abortPromise = new Promise<never>((_resolve, reject) => {
      const listener = () => {
        if (entry.refs <= 1 && !entry.settled) entry.abort.abort();
        reject(new DOMException('Aborted', 'AbortError'));
      };
      onAbort = listener;
      if (options.signal!.aborted) listener();
      else options.signal!.addEventListener('abort', listener, { once: true });
    });
  }
  try {
    return abortPromise
      ? await Promise.race([entry.promise, abortPromise])
      : await entry.promise;
  } catch (error) {
    entry.refs = Math.max(0, entry.refs - 1);
    if (entry.refs <= 0) {
      if (!entry.settled) entry.abort.abort();
      revokeObjectUrl(entry.url);
      if (deliveryPhotoCache.get(photoId) === entry) {
        deliveryPhotoCache.delete(photoId);
      }
    }
    throw error;
  } finally {
    if (options.signal && onAbort) {
      options.signal.removeEventListener('abort', onAbort);
    }
  }
}

function inferDeliveryPhotoMediaType(file: Blob, declared?: string): string {
  const normalizedDeclared = (declared ?? file.type ?? '').trim().toLowerCase();
  const allowed = ['image/jpeg', 'image/png', 'image/webp'] as const;
  if ((allowed as readonly string[]).includes(normalizedDeclared)) return normalizedDeclared;
  if (normalizedDeclared === 'image/jpg') return 'image/jpeg';
  const rawName = (file as unknown as { name?: unknown }).name;
  const name = typeof rawName === 'string' ? rawName.toLowerCase() : '';
  if (name.endsWith('.jpg') || name.endsWith('.jpeg')) return 'image/jpeg';
  if (name.endsWith('.png')) return 'image/png';
  if (name.endsWith('.webp')) return 'image/webp';
  return normalizedDeclared || 'application/octet-stream';
}

export const api = {
  login(body: LoginRequest): Promise<LoginResponse> {
    return requestJson<LoginResponse>(
      '/auth/login',
      { method: 'POST', body: JSON.stringify(body) },
      { handleAuthErrors: false },
    );
  },

  logout(): Promise<void> {
    return requestJson<void>(
      '/auth/logout',
      { method: 'POST' },
      { handleAuthErrors: false },
    );
  },

  me(): Promise<AuthMeResponse> {
    return requestJson<AuthMeResponse>(
      '/auth/me',
      { method: 'GET' },
      { handleAuthErrors: false },
    );
  },

  changePassword(body: { currentPassword: string; newPassword: string }): Promise<{ redirectTo: string }> {
    return requestJson<{ redirectTo: string }>('/auth/change-password', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  listUsers(params?: { limit?: number; cursor?: string }): Promise<ListUsersResponse> {
    const search = new URLSearchParams();
    if (params?.limit) search.set('limit', String(params.limit));
    if (params?.cursor) search.set('cursor', params.cursor);
    const qs = search.toString();
    return requestJson<ListUsersResponse>(`/admin/users${qs ? `?${qs}` : ''}`);
  },

  createUser(body: CreateUserRequest): Promise<{ user: UserSummary }> {
    return requestJson<{ user: UserSummary }>('/admin/users', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  updateUser(id: string, body: UpdateUserRequest): Promise<{ user: UserSummary }> {
    return requestJson<{ user: UserSummary }>(`/admin/users/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    });
  },

  resetUserPassword(id: string, body: ResetPasswordRequest): Promise<{ user: UserSummary }> {
    return requestJson<{ user: UserSummary }>(`/admin/users/${id}/reset-password`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  getCompany(): Promise<CompanySettings> {
    return requestJson<CompanySettings>('/admin/company');
  },

  updateCompany(body: UpdateCompanyRequest): Promise<CompanySettings> {
    return requestJson<CompanySettings>('/admin/company', {
      method: 'PUT',
      body: JSON.stringify(body),
    });
  },

  /* ------------------------------------------------------------------ *
   * Corralón y parámetros del seguimiento (E09-S4)
   * ------------------------------------------------------------------ */

  /** Geocerca vigente y los seis parámetros, con su autor y hora. */
  getTrackingAdmin(options?: { signal?: AbortSignal }): Promise<AdminTracking> {
    return requestJson<AdminTracking>('/admin/seguimiento', {
      method: 'GET',
      signal: options?.signal,
    });
  },

  /**
   * Guarda la única geocerca del corralón (`REQ-01`). El pin viaja anulable y
   * la API responde `fields.pin` si falta, es `(0, 0)` o está fuera de rango.
   */
  updateCorralon(body: UpdateCorralonRequest): Promise<AdminCorralon> {
    return requestJson<AdminCorralon>('/admin/seguimiento/corralon', {
      method: 'PUT',
      body: JSON.stringify(body),
    });
  },

  /**
   * Guarda los seis parámetros del seguimiento con autor y hora (`REQ-03`). El
   * siguiente cierre y el siguiente veredicto usan el valor vigente; los
   * guardados conservan el suyo (`INV-9`).
   */
  updateTrackingSettings(
    body: UpdateTrackingSettingsRequest,
  ): Promise<AdminTrackingSettings> {
    return requestJson<AdminTrackingSettings>('/admin/seguimiento/parametros', {
      method: 'PUT',
      body: JSON.stringify(body),
    });
  },

  /* ------------------------------------------------------------------ *
   * Catálogos operativos (E09-S1)
   * ------------------------------------------------------------------ */

  getAdminCatalogs(options?: { signal?: AbortSignal }): Promise<AdminCatalogs> {
    return requestJson<AdminCatalogs>('/admin/catalogos', {
      method: 'GET',
      signal: options?.signal,
    });
  },

  createCatalogEntry(
    list: AdminCatalogList,
    body: CreateCatalogEntryRequest,
  ): Promise<AdminCatalogEntry> {
    return requestJson<AdminCatalogEntry>(`/admin/catalogos/${list}`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  updateCatalogEntry(
    list: AdminCatalogList,
    id: string,
    body: UpdateCatalogEntryRequest,
  ): Promise<AdminCatalogEntry> {
    return requestJson<AdminCatalogEntry>(`/admin/catalogos/${list}/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    });
  },

  /**
   * Los dos parámetros del despacho se guardan juntos y la respuesta trae el
   * autor y la hora vigentes (`E09-REQ-19`..`21`).
   */
  updateDispatchSettings(body: UpdateDispatchSettingsRequest): Promise<AdminDispatchSettings> {
    return requestJson<AdminDispatchSettings>('/admin/catalogos/parametros', {
      method: 'PUT',
      body: JSON.stringify(body),
    });
  },

  validatePin(body: ValidatePinRequest): Promise<ValidatePinResponse> {
    return requestJson<ValidatePinResponse>('/orders/validate-pin', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  searchCustomers(
    q: string,
    limit?: number,
    options?: { signal?: AbortSignal },
  ): Promise<CustomerSearchResponse> {
    const search = new URLSearchParams();
    search.set('q', q);
    if (limit !== undefined) search.set('limit', String(limit));
    return requestJson<CustomerSearchResponse>(`/customers/search?${search.toString()}`, {
      method: 'GET',
      signal: options?.signal,
    });
  },

  createOrder(body: CreateOrderRequest): Promise<CreateOrderResponse> {
    return requestJson<CreateOrderResponse>('/orders', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  listOrders(
    params?: {
      date?: string;
      q?: string;
      status?: OrderStatus;
      limit?: number;
      cursor?: string;
    },
    options?: { signal?: AbortSignal },
  ): Promise<ListOrdersResponse> {
    const search = new URLSearchParams();
    if (params?.date) search.set('date', params.date);
    if (params?.q) search.set('q', params.q);
    if (params?.status) search.set('status', params.status);
    if (params?.limit !== undefined) search.set('limit', String(params.limit));
    if (params?.cursor) search.set('cursor', params.cursor);
    const qs = search.toString();
    return requestJson<ListOrdersResponse>(`/orders${qs ? `?${qs}` : ''}`, {
      method: 'GET',
      signal: options?.signal,
    });
  },

  getOrderDetail(
    id: string,
    options?: { signal?: AbortSignal },
  ): Promise<GetOrderDetailResponse> {
    return requestJson<GetOrderDetailResponse>(`/orders/${id}`, {
      method: 'GET',
      signal: options?.signal,
    });
  },

  patchOrder(id: string, body: PatchOrderRequest): Promise<PatchOrderResponse> {
    return requestJson<PatchOrderResponse>(`/orders/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    });
  },

  cancelOrder(id: string, body?: { reason?: string | null }): Promise<CancelOrderResponse> {
    return requestJson<CancelOrderResponse>(`/orders/${id}/cancel`, {
      method: 'POST',
      body: JSON.stringify({ reason: body?.reason ?? null }),
    });
  },

  requestOrderCancellation(
    id: string,
    body?: { reason?: string | null },
  ): Promise<CancelOrderResponse> {
    return requestJson<CancelOrderResponse>(`/orders/${id}/request-cancellation`, {
      method: 'POST',
      body: JSON.stringify({ reason: body?.reason ?? null }),
    });
  },

  listDispatchShipments(
    params?: { date?: string; includeOverdue?: boolean },
    options?: { signal?: AbortSignal },
  ): Promise<ListDispatchShipmentsResponse> {
    const search = new URLSearchParams();
    if (params?.date) search.set('date', params.date);
    if (params?.includeOverdue !== undefined) {
      search.set('includeOverdue', params.includeOverdue ? 'true' : 'false');
    }
    const qs = search.toString();
    return requestJson<ListDispatchShipmentsResponse>(
      `/dispatch/shipments${qs ? `?${qs}` : ''}`,
      { method: 'GET', signal: options?.signal },
    );
  },

  getShipmentRoute(
    id: string,
    options?: { signal?: AbortSignal },
  ): Promise<DispatchShipmentRouteResponse> {
    return requestJson<DispatchShipmentRouteResponse>(`/dispatch/shipments/${id}/route`, {
      method: 'GET',
      signal: options?.signal,
    });
  },

  mergeShipments(
    id: string,
    targetShipmentId: string,
    options?: { signal?: AbortSignal },
  ): Promise<MergeDispatchShipmentResponse> {
    return requestJson<MergeDispatchShipmentResponse>(`/dispatch/shipments/${id}/merge`, {
      method: 'POST',
      body: JSON.stringify({ targetShipmentId }),
      signal: options?.signal,
    });
  },

  getDispatchCatalogs(options?: { signal?: AbortSignal }): Promise<DispatchCatalogs> {
    return requestJson<DispatchCatalogs>('/dispatch/catalogs', {
      method: 'GET',
      signal: options?.signal,
    });
  },

  /**
   * Ocupación de la unidad y del operador antes de guardar (E02-REQ-38,
   * E02-REQ-40). Es una lectura propia del despacho, fuera del contrato de la
   * épica; el guardado vuelve a decidir si la lectura falla.
   */
  getCrewAvailability(
    params: { unitId?: string; operatorId?: string },
    options?: { signal?: AbortSignal },
  ): Promise<CrewAvailability> {
    const search = new URLSearchParams();
    if (params.unitId) search.set('unitId', params.unitId);
    if (params.operatorId) search.set('operatorId', params.operatorId);
    const qs = search.toString();
    return requestJson<CrewAvailability>(
      `/dispatch/crew-availability${qs ? `?${qs}` : ''}`,
      { method: 'GET', signal: options?.signal },
    );
  },

  reserveDraftShipments(
    draftId: string,
    shipmentIds: string[],
  ): Promise<ReserveShipmentsResponse> {
    return requestJson<ReserveShipmentsResponse>(
      `/dispatch/drafts/${draftId}/reservations`,
      {
        method: 'POST',
        body: JSON.stringify({ shipmentIds }),
      },
    );
  },

  releaseDraftReservations(draftId: string): Promise<void> {
    return requestJson<void>(`/dispatch/drafts/${draftId}/reservations`, {
      method: 'DELETE',
    });
  },

  planDraft(
    draftId: string,
    body: {
      departureAt: string;
      orderMode: OrderMode;
      pivotShipmentId?: string;
      stops: PlanStopInput[];
    },
  ): Promise<TripPlan> {
    return requestJson<TripPlan>(`/dispatch/drafts/${draftId}/plan`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  saveTrip(body: SaveTripRequest & { draftId: string }): Promise<TripDetail> {
    return requestJson<TripDetail>('/dispatch/trips', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  getTrip(id: string, options?: { signal?: AbortSignal }): Promise<TripDetail> {
    return requestJson<TripDetail>(`/dispatch/trips/${id}`, {
      method: 'GET',
      signal: options?.signal,
    });
  },

  /* ------------------------------------------------------------------ *
   * Vida del viaje y cancelación (E02-S5)
   * ------------------------------------------------------------------ */

  listTrips(
    params: { date?: string; status?: TripSummary['status']; limit?: number; cursor?: string } = {},
    options?: { signal?: AbortSignal },
  ): Promise<TripListResponse> {
    const search = new URLSearchParams();
    if (params.date) search.set('date', params.date);
    if (params.status) search.set('status', params.status);
    if (params.limit) search.set('limit', String(params.limit));
    if (params.cursor) search.set('cursor', params.cursor);
    const qs = search.toString();
    return requestJson<TripListResponse>(`/dispatch/trips${qs ? `?${qs}` : ''}`, {
      method: 'GET',
      signal: options?.signal,
    });
  },

  updateTripStops(
    id: string,
    body: { departureAt?: string; orderMode: OrderMode; stops: PlanStopInput[] },
  ): Promise<TripDetail> {
    return requestJson<TripDetail>(`/dispatch/trips/${id}/stops`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    });
  },

  updateTripCrew(
    id: string,
    body: {
      operatorId: string;
      assistantIds?: string[];
      unitId?: string | null;
      reason?: string | null;
    },
  ): Promise<TripDetail> {
    return requestJson<TripDetail>(`/dispatch/trips/${id}/crew`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    });
  },

  departTrip(id: string, body: { occurredAt?: string } = {}): Promise<TripDetail> {
    return requestJson<TripDetail>(`/dispatch/trips/${id}/depart`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  cancelTrip(id: string, body: { reason?: string | null } = {}): Promise<TripDetail> {
    return requestJson<TripDetail>(`/dispatch/trips/${id}/cancel`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  /**
   * Cierre manual del viaje (`E05-REQ-48`). Sin `closedAt` la hora es la del
   * último regreso al corralón o, si no lo hay, la del backend; el supervisor
   * puede declarar el motivo, que va a la bitácora.
   */
  closeTrip(
    id: string,
    body: { closedAt?: string; reason?: string | null } = {},
  ): Promise<TripDetail> {
    return requestJson<TripDetail>(`/dispatch/trips/${id}/close`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  /**
   * Resolver pedidos abiertos de un viaje cerrado (B1): `asignado` vuelve a
   * `capturado` y `cancelacion_solicitada` se concluye a `cancelado`. Devuelve
   * el viaje y el efecto aplicado por pedido.
   */
  resolveOpenOrders(
    id: string,
    body: { reason?: string | null } = {},
  ): Promise<ResolveOpenOrdersResponse> {
    return requestJson<ResolveOpenOrdersResponse>(`/dispatch/trips/${id}/resolve-open-orders`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  /** Exclusión del veredicto: solo un viaje cerrado y con motivo (`E05-REQ-57`). */
  excludeTrip(id: string, body: { reason: string }): Promise<TripDetail> {
    return requestJson<TripDetail>(`/dispatch/trips/${id}/exclude`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  concludeCancellation(
    id: string,
    body: { orderId: string; reason?: string | null },
  ): Promise<TripDetail> {
    return requestJson<TripDetail>(`/dispatch/trips/${id}/conclude-cancellation`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  getDispatchBoard(
    params: { since?: string } = {},
    options?: { signal?: AbortSignal },
  ): Promise<DispatchBoard> {
    const search = new URLSearchParams();
    if (params.since) search.set('since', params.since);
    const qs = search.toString();
    return requestJson<DispatchBoard>(`/dispatch/board${qs ? `?${qs}` : ''}`, {
      method: 'GET',
      signal: options?.signal,
    });
  },

  /**
   * Flota con posición viva (`GET /telemetry/units`). El mapa en vivo la usa
   * solo para reconciliar lo que el flujo no expresa —altas, bajas, el paso a
   * `mudo` y la edad del dato—, nunca como sondeo del tablero.
   */
  listTelemetryUnits(options?: { signal?: AbortSignal }): Promise<UnitList> {
    return requestJson<UnitList>('/telemetry/units', {
      method: 'GET',
      signal: options?.signal,
    });
  },

  /**
   * Alertas del tablero (`GET /telemetry/alerts`). El flujo trae las activas al
   * abrir; esta lectura reconcilia la lista y el conteo al montar y al
   * reconectar, cuando un delta se pudo perder (`E05-REQ-35`).
   */
  listTelemetryAlerts(
    params: { status?: 'activa' | 'resuelta' | 'descartada'; since?: number; limit?: number } = {},
    options?: { signal?: AbortSignal },
  ): Promise<AlertList> {
    const search = new URLSearchParams();
    if (params.status) search.set('status', params.status);
    if (params.since !== undefined) search.set('since', String(params.since));
    if (params.limit !== undefined) search.set('limit', String(params.limit));
    const qs = search.toString();
    return requestJson<AlertList>(`/telemetry/alerts${qs ? `?${qs}` : ''}`, {
      method: 'GET',
      signal: options?.signal,
    });
  },

  /** Resolver una alerta guarda decisión, autor y hora en el backend (INV-3). */
  resolveTelemetryAlert(id: string, body: ResolveAlertRequest): Promise<TelemetryAlert> {
    return requestJson<TelemetryAlert>(`/telemetry/alerts/${id}/resolve`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  /**
   * Jornada compuesta de la unidad (`GET /telemetry/units/:id/journey`). El
   * backend la devuelve ordenada por hora de origen; la pantalla solo pinta
   * (`E05-REQ-40`, `KR-1.1`). Sin fecha, el día de hoy en `APP_TIMEZONE`.
   */
  getUnitJourney(
    unitId: string,
    params: { date?: string } = {},
    options?: { signal?: AbortSignal },
  ): Promise<UnitJourney> {
    const search = new URLSearchParams();
    if (params.date) search.set('date', params.date);
    const qs = search.toString();
    return requestJson<UnitJourney>(
      `/telemetry/units/${unitId}/journey${qs ? `?${qs}` : ''}`,
      { method: 'GET', signal: options?.signal },
    );
  },

  /** Viaje en vivo: ETA, demora y distancia calculados por el backend (AD-34). */
  getTripLive(
    id: string,
    options?: { signal?: AbortSignal },
  ): Promise<TripLiveStatus> {
    return requestJson<TripLiveStatus>(`/telemetry/trips/${id}/live`, {
      method: 'GET',
      signal: options?.signal,
    });
  },

  /** Trayectoria real de E05 para el mapa de análisis (`AD-64`). */
  getTripTrack(
    id: string,
    options?: { signal?: AbortSignal },
  ): Promise<TripTrack> {
    return requestJson<TripTrack>(`/telemetry/trips/${id}/track`, {
      method: 'GET',
      signal: options?.signal,
    });
  },

  /** Lista de viajes pasados de Análisis (dueño/supervisor, solo lectura). */
  listAnalysisTrips(
    params: {
      unitId?: string;
      from?: string;
      to?: string;
      date?: string;
      limit?: number;
      cursor?: string;
      includeCount?: boolean;
    } = {},
    options?: { signal?: AbortSignal },
  ): Promise<AnalysisTripListResponse> {
    const search = new URLSearchParams();
    if (params.unitId) search.set('unitId', params.unitId);
    if (params.from) search.set('from', params.from);
    if (params.to) search.set('to', params.to);
    if (params.date) search.set('date', params.date);
    if (params.limit !== undefined) search.set('limit', String(params.limit));
    if (params.cursor) search.set('cursor', params.cursor);
    if (params.includeCount !== undefined) {
      search.set('includeCount', params.includeCount ? 'true' : 'false');
    }
    const qs = search.toString();
    return requestJson<AnalysisTripListResponse>(
      `/analysis/trips${qs ? `?${qs}` : ''}`,
      { method: 'GET', signal: options?.signal },
    );
  },

  /** Ficha materializada de un viaje; la lectura nunca calcula (`AD-59`). */
  getAnalysisTrip(
    id: string,
    options?: { signal?: AbortSignal },
  ): Promise<AnalysisTripDetail> {
    return requestJson<AnalysisTripDetail>(`/analysis/trips/${id}`, {
      method: 'GET',
      signal: options?.signal,
    });
  },

  /* ------------------------------------------------------------------ *
   * Comparación histórica mensual (E06-S1)
   * ------------------------------------------------------------------ */

  getMonthlyReport(
    params: { month?: string; unitId?: string } = {},
    options?: { signal?: AbortSignal },
  ): Promise<MonthlyReportView> {
    const search = new URLSearchParams();
    if (params.month) search.set('month', params.month);
    if (params.unitId) search.set('unitId', params.unitId);
    const qs = search.toString();
    return requestJson<MonthlyReportView>(`/analysis/monthly${qs ? `?${qs}` : ''}`, {
      method: 'GET',
      signal: options?.signal,
    });
  },

  getMonthlyUnitReport(
    unitId: string,
    params: { month?: string } = {},
    options?: { signal?: AbortSignal },
  ): Promise<MonthlyUnitView> {
    const search = new URLSearchParams();
    if (params.month) search.set('month', params.month);
    const qs = search.toString();
    return requestJson<MonthlyUnitView>(
      `/analysis/monthly/units/${unitId}${qs ? `?${qs}` : ''}`,
      { method: 'GET', signal: options?.signal },
    );
  },

  listMonthlyNonComparables(
    params: {
      month?: string;
      unitId?: string;
      reason?: string;
      limit?: number;
      cursor?: string;
    } = {},
    options?: { signal?: AbortSignal },
  ): Promise<NonComparableListResponse> {
    const search = new URLSearchParams();
    if (params.month) search.set('month', params.month);
    if (params.unitId) search.set('unitId', params.unitId);
    if (params.reason) search.set('reason', params.reason);
    if (params.limit !== undefined) search.set('limit', String(params.limit));
    if (params.cursor) search.set('cursor', params.cursor);
    const qs = search.toString();
    return requestJson<NonComparableListResponse>(
      `/analysis/monthly/non-comparables${qs ? `?${qs}` : ''}`,
      { method: 'GET', signal: options?.signal },
    );
  },

  async exportMonthlyReport(params: {
    month: string;
    unitId?: string;
  }): Promise<{
    filename: string;
    content: string;
    auditId: string;
    auditAt: string;
  }> {
    const search = new URLSearchParams();
    search.set('month', params.month);
    if (params.unitId) search.set('unitId', params.unitId);
    const response = await fetch(apiUrl(`/analysis/monthly/export?${search.toString()}`), {
      method: 'GET',
      credentials: 'include',
    });
    if (!response.ok) {
      const contentType = response.headers.get('content-type') ?? '';
      const payload = contentType.includes('application/json') ? await response.json() : null;
      const envelope: ErrorEnvelope =
        payload && typeof payload.code === 'string' && typeof payload.message === 'string'
          ? (payload as ErrorEnvelope)
          : {
              code: ERROR_CODES.INTERNAL_ERROR,
              message: 'No se pudo exportar el informe mensual.',
            };
      if (response.status === 401) {
        hooks.onUnauthorized?.();
      } else if (
        response.status === 403 &&
        envelope.code === ERROR_CODES.PASSWORD_CHANGE_REQUIRED
      ) {
        hooks.onPasswordChangeRequired?.();
      }
      throw new ApiError(response.status, envelope);
    }
    const content = await response.text();
    const disposition = response.headers.get('content-disposition') ?? '';
    const match = /filename="?([^";]+)"?/i.exec(disposition);
    return {
      filename: match?.[1] ?? `informe-mensual-${params.month}-flota.csv`,
      content,
      auditId: response.headers.get('x-export-audit-id') ?? '',
      auditAt: response.headers.get('x-export-audit-at') ?? '',
    };
  },

  printMonthlyAudit(body: {
    month: string;
    unitId?: string | null;
  }): Promise<ExportAuditEvent> {
    return requestJson<ExportAuditEvent>('/analysis/monthly/print-audit', {
      method: 'POST',
      body: JSON.stringify({ month: body.month, unitId: body.unitId ?? null }),
    });
  },

  /* ------------------------------------------------------------------ *
   * Decisiones de gerencia y vista trimestral (E06-S4)
   * ------------------------------------------------------------------ */

  listDecisions(
    params: {
      effectPeriod?: string;
      unitId?: string;
      metric?: string;
      scope?: string;
      state?: string;
      limit?: number;
      cursor?: string;
    } = {},
    options?: { signal?: AbortSignal },
  ): Promise<DecisionListResponse> {
    const search = new URLSearchParams();
    if (params.effectPeriod) search.set('effectPeriod', params.effectPeriod);
    if (params.unitId) search.set('unitId', params.unitId);
    if (params.metric) search.set('metric', params.metric);
    if (params.scope) search.set('scope', params.scope);
    if (params.state) search.set('state', params.state);
    if (params.limit !== undefined) search.set('limit', String(params.limit));
    if (params.cursor) search.set('cursor', params.cursor);
    const qs = search.toString();
    return requestJson<DecisionListResponse>(`/analysis/decisions${qs ? `?${qs}` : ''}`, {
      method: 'GET',
      signal: options?.signal,
    });
  },

  getDecision(id: string, options?: { signal?: AbortSignal }): Promise<DecisionDetail> {
    return requestJson<DecisionDetail>(`/analysis/decisions/${id}`, {
      method: 'GET',
      signal: options?.signal,
    });
  },

  createDecision(body: CreateDecisionRequest): Promise<DecisionDetail> {
    return requestJson<DecisionDetail>('/analysis/decisions', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  updateDecision(id: string, body: UpdateDecisionRequest): Promise<DecisionDetail> {
    return requestJson<DecisionDetail>(`/analysis/decisions/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    });
  },

  publishDecision(id: string): Promise<DecisionDetail> {
    return requestJson<DecisionDetail>(`/analysis/decisions/${id}/publish`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },

  getQuarterlyDecisions(
    params: { year: number; quarter: number },
    options?: { signal?: AbortSignal },
  ): Promise<QuarterlyDecisionsResponse> {
    const search = new URLSearchParams();
    search.set('year', String(params.year));
    search.set('quarter', String(params.quarter));
    return requestJson<QuarterlyDecisionsResponse>(
      `/analysis/decisions/quarterly?${search.toString()}`,
      {
        method: 'GET',
        signal: options?.signal,
      },
    );
  },

  /* ------------------------------------------------------------------ *
   * Combustible (E04-S1)
   * ------------------------------------------------------------------ */

  listFuelLoads(
    params: {
      unitId?: string;
      isFull?: boolean;
      from?: string;
      to?: string;
      limit?: number;
      cursor?: string;
    } = {},
    options?: { signal?: AbortSignal },
  ): Promise<FuelLoadListResponse> {
    const search = new URLSearchParams();
    if (params.unitId) search.set('unitId', params.unitId);
    if (params.isFull !== undefined) search.set('isFull', params.isFull ? 'true' : 'false');
    if (params.from) search.set('from', params.from);
    if (params.to) search.set('to', params.to);
    if (params.limit !== undefined) search.set('limit', String(params.limit));
    if (params.cursor) search.set('cursor', params.cursor);
    const qs = search.toString();
    return requestJson<FuelLoadListResponse>(`/fuel/loads${qs ? `?${qs}` : ''}`, {
      method: 'GET',
      signal: options?.signal,
    });
  },

  createFuelLoad(body: CreateFuelLoadRequest): Promise<FuelLoadDetail> {
    return requestJson<FuelLoadDetail>('/fuel/loads', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  getFuelLoad(id: string, options?: { signal?: AbortSignal }): Promise<FuelLoadDetail> {
    return requestJson<FuelLoadDetail>(`/fuel/loads/${id}`, {
      method: 'GET',
      signal: options?.signal,
    });
  },

  updateFuelLoad(id: string, body: UpdateFuelLoadRequest): Promise<FuelLoadDetail> {
    return requestJson<FuelLoadDetail>(`/fuel/loads/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    });
  },

  uploadFuelLoadPhoto(id: string, file: Blob & { type: string }): Promise<FuelLoadPhotoMeta> {
    return requestJson<FuelLoadPhotoMeta>(`/fuel/loads/${id}/photo`, {
      method: 'PUT',
      headers: { 'Content-Type': file.type },
      body: file,
    });
  },

  deleteFuelLoadPhoto(id: string): Promise<void> {
    return requestJson<void>(`/fuel/loads/${id}/photo`, { method: 'DELETE' });
  },

  listFuelSegments(
    params: {
      unitId?: string;
      status?: FuelSegmentStatus;
      completeness?: FuelSegmentCompleteness;
      from?: string;
      to?: string;
      limit?: number;
      cursor?: string;
    } = {},
    options?: { signal?: AbortSignal },
  ): Promise<FuelSegmentListResponse> {
    const search = new URLSearchParams();
    if (params.unitId) search.set('unitId', params.unitId);
    if (params.status) search.set('status', params.status);
    if (params.completeness) search.set('completeness', params.completeness);
    if (params.from) search.set('from', params.from);
    if (params.to) search.set('to', params.to);
    if (params.limit !== undefined) search.set('limit', String(params.limit));
    if (params.cursor) search.set('cursor', params.cursor);
    const qs = search.toString();
    return requestJson<FuelSegmentListResponse>(`/fuel/segments${qs ? `?${qs}` : ''}`, {
      method: 'GET',
      signal: options?.signal,
    });
  },

  getFuelSegment(id: string, options?: { signal?: AbortSignal }): Promise<FuelSegmentDetail> {
    return requestJson<FuelSegmentDetail>(`/fuel/segments/${id}`, {
      method: 'GET',
      signal: options?.signal,
    });
  },

  getTripFuelAttribution(id: string): Promise<TripFuelAttribution> {
    return requestJson<TripFuelAttribution>(`/fuel/trips/${id}/attribution`, {
      method: 'GET',
    });
  },

  /** Unidades para filtros históricos (AD-55): activas primero y luego inactivas. */
  listFuelUnits(
    options?: { signal?: AbortSignal },
  ): Promise<FuelUnitListResponse> {
    return requestJson<FuelUnitListResponse>('/fuel/units', {
      method: 'GET',
      signal: options?.signal,
    });
  },

  getFuelOverview(
    params: { unitId?: string; from?: string; to?: string } = {},
    options?: { signal?: AbortSignal },
  ): Promise<FleetFuelSummary> {
    const search = new URLSearchParams();
    if (params.unitId) search.set('unitId', params.unitId);
    if (params.from) search.set('from', params.from);
    if (params.to) search.set('to', params.to);
    const qs = search.toString();
    return requestJson<FleetFuelSummary>(`/fuel/overview${qs ? `?${qs}` : ''}`, {
      method: 'GET',
      signal: options?.signal,
    });
  },

  getAdminFuelReferences(
    options?: { signal?: AbortSignal },
  ): Promise<AdminUnitFuelReferenceListResponse> {
    return requestJson<AdminUnitFuelReferenceListResponse>('/admin/combustible/referencias', {
      method: 'GET',
      signal: options?.signal,
    });
  },

  updateUnitFuelReference(
    id: string,
    body: UpdateUnitFuelReferenceRequest,
  ): Promise<AdminUnitFuelReference> {
    return requestJson<AdminUnitFuelReference>(
      `/admin/combustible/unidades/${id}/referencia`,
      {
        method: 'PUT',
        body: JSON.stringify(body),
      },
    );
  },

  /* ------------------------------------------------------------------ *
   * Dispositivos (E07-S1)
   * ------------------------------------------------------------------ */

  listDevices(
    params: DeviceListQuery = {},
    options?: { signal?: AbortSignal },
  ): Promise<DeviceInventoryResponse> {
    const search = new URLSearchParams();
    if (params.search) search.set('search', params.search);
    if (params.unitId) search.set('unitId', params.unitId);
    if (params.link) search.set('link', params.link);
    if (params.verification) search.set('verification', params.verification);
    if (params.status) search.set('status', params.status);
    const qs = search.toString();
    return requestJson<DeviceInventoryResponse>(`/devices${qs ? `?${qs}` : ''}`, {
      method: 'GET',
      signal: options?.signal,
    });
  },

  getDevice(id: string, options?: { signal?: AbortSignal }): Promise<DeviceDetail> {
    return requestJson<DeviceDetail>(`/devices/${id}`, {
      method: 'GET',
      signal: options?.signal,
    });
  },

  createDeviceIntakeBatch(body: DeviceIntakeRequest): Promise<DeviceIntakeBatchResult> {
    return requestJson<DeviceIntakeBatchResult>('/devices/intake-batches', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  linkDevice(id: string, body: DeviceLinkRequest): Promise<DeviceDetail> {
    return requestJson<DeviceDetail>(`/devices/${id}/link`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  replaceDevice(id: string, body: DeviceReplaceRequest): Promise<DeviceDetail> {
    return requestJson<DeviceDetail>(`/devices/${id}/replace`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  unlinkDevice(id: string, body: DeviceConfirmRequest): Promise<DeviceDetail> {
    return requestJson<DeviceDetail>(`/devices/${id}/unlink`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  deactivateDevice(id: string, body: DeviceConfirmRequest): Promise<DeviceDetail> {
    return requestJson<DeviceDetail>(`/devices/${id}/deactivate`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  updateDeviceFirmware(id: string, body: UpdateFirmwareRequest): Promise<DeviceDetail> {
    return requestJson<DeviceDetail>(`/devices/${id}/firmware`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    });
  },

  updateDeviceSim(id: string, body: UpdateSimRequest): Promise<DeviceDetail> {
    return requestJson<DeviceDetail>(`/devices/${id}/sim`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    });
  },

  getDeviceSettings(options?: { signal?: AbortSignal }): Promise<DeviceSettings> {
    return requestJson<DeviceSettings>('/devices/settings', {
      method: 'GET',
      signal: options?.signal,
    });
  },

  getDeviceDailyLine(
    params: { date?: string } = {},
    options?: { signal?: AbortSignal },
  ): Promise<DeviceDailyLine> {
    const search = new URLSearchParams();
    if (params.date) search.set('date', params.date);
    const qs = search.toString();
    return requestJson<DeviceDailyLine>(`/devices/daily-line${qs ? `?${qs}` : ''}`, {
      method: 'GET',
      signal: options?.signal,
    });
  },

  listDeviceEscalations(
    params: { status?: DeviceEscalationStatus | 'todos' } = {},
    options?: { signal?: AbortSignal },
  ): Promise<DeviceEscalationList> {
    const search = new URLSearchParams();
    if (params.status) search.set('status', params.status);
    const qs = search.toString();
    return requestJson<DeviceEscalationList>(`/devices/escalations${qs ? `?${qs}` : ''}`, {
      method: 'GET',
      signal: options?.signal,
    });
  },

  acknowledgeDeviceEscalation(id: string): Promise<DeviceEscalation> {
    return requestJson<DeviceEscalation>(`/devices/escalations/${id}/ack`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },

  getDeviceBoardSummary(options?: { signal?: AbortSignal }): Promise<DeviceBoardSummary> {
    return requestJson<DeviceBoardSummary>('/devices/board-summary', {
      method: 'GET',
      signal: options?.signal,
    });
  },

  getDeviceGate(options?: { signal?: AbortSignal }): Promise<DeviceGateResponse> {
    return requestJson<DeviceGateResponse>('/devices/gate', {
      method: 'GET',
      signal: options?.signal,
    });
  },

  listEligibleDeviceTrips(
    params: { limit?: number } = {},
    options?: { signal?: AbortSignal },
  ): Promise<DeviceEligibleTripsResponse> {
    const search = new URLSearchParams();
    if (params.limit !== undefined) search.set('limit', String(params.limit));
    const qs = search.toString();
    return requestJson<DeviceEligibleTripsResponse>(
      `/devices/gate/eligible-trips${qs ? `?${qs}` : ''}`,
      {
        method: 'GET',
        signal: options?.signal,
      },
    );
  },

  async exportDeviceFixture(tripId: string): Promise<{
    filename: string;
    sha256Hex: string;
    exportId: string;
    content: string;
  }> {
    const response = await fetch(apiUrl('/devices/gate/fixtures'), {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tripId }),
    });
    if (!response.ok) {
      const contentType = response.headers.get('content-type') ?? '';
      const payload = contentType.includes('application/json') ? await response.json() : null;
      const envelope: ErrorEnvelope =
        payload && typeof payload.code === 'string' && typeof payload.message === 'string'
          ? (payload as ErrorEnvelope)
          : {
              code: ERROR_CODES.INTERNAL_ERROR,
              message: 'No se pudo exportar el fixture.',
            };
      if (response.status === 401) {
        hooks.onUnauthorized?.();
      } else if (
        response.status === 403 &&
        envelope.code === ERROR_CODES.PASSWORD_CHANGE_REQUIRED
      ) {
        hooks.onPasswordChangeRequired?.();
      }
      throw new ApiError(response.status, envelope);
    }
    const content = await response.text();
    const disposition = response.headers.get('content-disposition') ?? '';
    const match = /filename="?([^";]+)"?/i.exec(disposition);
    const filename = match?.[1] ?? `traza-real-V${tripId.slice(0, 8)}-v1.json`;
    return {
      filename,
      sha256Hex: response.headers.get('x-geokontrol-sha256') ?? '',
      exportId: response.headers.get('x-geokontrol-export-id') ?? '',
      content,
    };
  },

  getDeviceVerification(id: string, options?: { signal?: AbortSignal }): Promise<DeviceVerification> {
    return requestJson<DeviceVerification>(`/devices/${id}/verification`, {
      method: 'GET',
      signal: options?.signal,
    });
  },

  startDeviceVerification(id: string): Promise<DeviceVerification> {
    return requestJson<DeviceVerification>(`/devices/${id}/verification/start`, {
      method: 'POST',
    });
  },

  saveDeviceVerificationReadings(
    id: string,
    body: SaveReadingsRequest,
  ): Promise<DeviceVerification> {
    return requestJson<DeviceVerification>(`/devices/${id}/verification/readings`, {
      method: 'PUT',
      body: JSON.stringify(body),
    });
  },

  signDeviceVerification(id: string): Promise<DeviceVerification> {
    return requestJson<DeviceVerification>(`/devices/${id}/verification/sign`, {
      method: 'POST',
    });
  },

  reviewDeviceVerification(id: string, body: SignReviewRequest): Promise<DeviceVerification> {
    return requestJson<DeviceVerification>(`/devices/${id}/verification/review`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  createDeviceVerificationCorrection(
    id: string,
    body: CreateCorrectionRequest,
  ): Promise<DeviceVerification> {
    return requestJson<DeviceVerification>(`/devices/${id}/verification/corrections`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  uploadDevicePhoto(
    id: string,
    kind: DevicePhotoKind,
    file: Blob & { type: string },
  ): Promise<DevicePhotoMeta> {
    return requestJson<DevicePhotoMeta>(`/devices/${id}/photos/${kind}`, {
      method: 'PUT',
      headers: { 'Content-Type': file.type },
      body: file,
    });
  },

  async getDevicePhoto(id: string, kind: DevicePhotoKind): Promise<Blob> {
    const response = await fetch(apiUrl(`/devices/${id}/photos/${kind}`), {
      method: 'GET',
      credentials: 'include',
    });
    if (!response.ok) {
      const contentType = response.headers.get('content-type') ?? '';
      const payload = contentType.includes('application/json') ? await response.json() : null;
      const envelope: ErrorEnvelope =
        payload && typeof payload.code === 'string' && typeof payload.message === 'string'
          ? (payload as ErrorEnvelope)
          : {
              code: ERROR_CODES.INTERNAL_ERROR,
              message: 'No se pudo cargar la foto.',
            };
      if (response.status === 401) hooks.onUnauthorized?.();
      throw new ApiError(response.status, envelope);
    }
    return response.blob();
  },

  /* ------------------------------------------------------------------ *
   * Teléfonos de campo (E03-S1)
   * ------------------------------------------------------------------ */

  listMobileDevices(
    params: MobileDeviceListQuery = {},
    options?: { signal?: AbortSignal },
  ): Promise<MobileDeviceListResponse> {
    const search = new URLSearchParams();
    if (params.status) search.set('status', params.status);
    if (params.search) search.set('search', params.search);
    const qs = search.toString();
    return requestJson<MobileDeviceListResponse>(`/mobile-devices${qs ? `?${qs}` : ''}`, {
      method: 'GET',
      signal: options?.signal,
    });
  },

  createMobileDevice(body: CreateMobileDeviceRequest): Promise<CreateMobileDeviceResponse> {
    return requestJson<CreateMobileDeviceResponse>('/mobile-devices', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  getMobileDevice(id: string, options?: { signal?: AbortSignal }): Promise<MobileDeviceDetail> {
    return requestJson<MobileDeviceDetail>(`/mobile-devices/${id}`, {
      method: 'GET',
      signal: options?.signal,
    });
  },

  updateMobileDevice(id: string, body: UpdateMobileDeviceRequest): Promise<MobileDeviceDetail> {
    return requestJson<MobileDeviceDetail>(`/mobile-devices/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    });
  },

  createMobilePairingCode(
    id: string,
    body: CreatePairingCodeRequest = {},
  ): Promise<CreateMobileDeviceResponse> {
    return requestJson<CreateMobileDeviceResponse>(`/mobile-devices/${id}/pairing-codes`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  revokeMobileDevice(id: string): Promise<MobileDeviceDetail> {
    return requestJson<MobileDeviceDetail>(`/mobile-devices/${id}/revoke`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },

  createMobileDiscardInstruction(
    id: string,
    body: DiscardInstructionRequest,
  ): Promise<DiscardInstruction> {
    return requestJson<DiscardInstruction>(`/mobile-devices/${id}/discard-instructions`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  /* ------------------------------------------------------------------ *
   * Evidencia de entrega (E03-S2 campo / E03-S4 completa)
   * ------------------------------------------------------------------ */

  listEvidenceTrips(
    params: Partial<EvidenceTripListQuery> = {},
    options?: { signal?: AbortSignal },
  ): Promise<EvidenceTripListResponse> {
    const search = new URLSearchParams();
    if (params.search) search.set('search', params.search);
    if (params.date) search.set('date', params.date);
    if (params.unitId) search.set('unitId', params.unitId);
    if (params.channel) search.set('channel', params.channel);
    if (params.status) search.set('status', params.status);
    if (params.limit) search.set('limit', String(params.limit));
    if (params.cursor) search.set('cursor', params.cursor);
    const qs = search.toString();
    return requestJson<EvidenceTripListResponse>(
      `/deliveries/evidence/trips${qs ? `?${qs}` : ''}`,
      { method: 'GET', signal: options?.signal },
      {
        timeoutMs: EVIDENCE_REQUEST_TIMEOUT_MS,
        timeoutMessage: 'La carga de la evidencia excedió el tiempo límite.',
      },
    );
  },

  getEvidenceTripDetail(
    tripId: string,
    options?: { signal?: AbortSignal },
  ): Promise<EvidenceTripDetail> {
    return requestJson<EvidenceTripDetail>(
      `/deliveries/evidence/trips/${tripId}`,
      {
        method: 'GET',
        signal: options?.signal,
      },
      {
        timeoutMs: EVIDENCE_REQUEST_TIMEOUT_MS,
        timeoutMessage: 'La carga de la evidencia excedió el tiempo límite.',
      },
    );
  },

  async getDeliverySignatureImage(signatureId: string): Promise<string> {
    const response = await fetch(apiUrl(`/deliveries/signatures/${signatureId}/image`), {
      method: 'GET',
      credentials: 'include',
    });
    if (!response.ok) {
      const contentType = response.headers.get('content-type') ?? '';
      const payload = contentType.includes('application/json') ? await response.json() : null;
      const envelope: ErrorEnvelope =
        payload && typeof payload.code === 'string' && typeof payload.message === 'string'
          ? (payload as ErrorEnvelope)
          : {
              code: ERROR_CODES.INTERNAL_ERROR,
              message: 'No se pudo cargar la firma.',
            };
      if (response.status === 401) hooks.onUnauthorized?.();
      throw new ApiError(response.status, envelope);
    }
    return response.text();
  },

  getDeliveryPhotoResource(
    photoId: string,
    options?: { signal?: AbortSignal; timeoutMs?: number },
  ): Promise<DeliveryPhotoResource> {
    return getDeliveryPhotoResource(photoId, options);
  },

  releaseDeliveryPhoto(photoId: string): void {
    releaseDeliveryPhoto(photoId);
  },

  listCounterEligibleTrips(
    params: {
      from?: string;
      to?: string;
      limit?: number;
      cursor?: string;
    } = {},
    options?: { signal?: AbortSignal },
  ): Promise<CounterEligibleTripsResponse> {
    const search = new URLSearchParams();
    if (params.from) search.set('from', params.from);
    if (params.to) search.set('to', params.to);
    if (params.limit !== undefined) search.set('limit', String(params.limit));
    if (params.cursor) search.set('cursor', params.cursor);
    const qs = search.toString();
    return requestJson<CounterEligibleTripsResponse>(
      `/deliveries/counter/eligible-trips${qs ? `?${qs}` : ''}`,
      { method: 'GET', signal: options?.signal },
      {
        timeoutMs: EVIDENCE_REQUEST_TIMEOUT_MS,
        timeoutMessage: 'La carga de viajes elegibles excedió el tiempo límite.',
      },
    );
  },

  uploadDeliveryPhoto(
    file: Blob,
    options?: { mediaType?: string; signal?: AbortSignal; timeoutMs?: number },
  ): Promise<CounterPhotoUploadResponse> {
    const mediaType = inferDeliveryPhotoMediaType(file, options?.mediaType);
    return requestJson<CounterPhotoUploadResponse>(
      '/deliveries/counter/photos',
      {
        method: 'POST',
        body: file,
        headers: { 'Content-Type': mediaType },
        signal: options?.signal,
      },
      {
        timeoutMs: options?.timeoutMs ?? COUNTER_PHOTO_UPLOAD_TIMEOUT_MS,
        timeoutMessage: 'La subida de la fotografía excedió el tiempo límite.',
      },
    );
  },

  createCounterCapture(
    body: CreateCounterCaptureRequest,
    options?: { signal?: AbortSignal; timeoutMs?: number },
  ): Promise<CounterCaptureResponse> {
    return requestJson<CounterCaptureResponse>(
      '/deliveries/counter',
      {
        method: 'POST',
        body: JSON.stringify(body),
        signal: options?.signal,
      },
      {
        timeoutMs: options?.timeoutMs ?? COUNTER_CAPTURE_TIMEOUT_MS,
        timeoutMessage: 'La captura en mostrador excedió el tiempo límite.',
      },
    );
  },
};
