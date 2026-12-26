export enum Accuracy {
  Lowest = 1,
  Low = 2,
  Balanced = 3,
  High = 4,
  Highest = 5,
  BestForNavigation = 6,
}

export interface MockLocationState {
  permission: { status: string; granted: boolean; canAskAgain: boolean };
  requestedPermission: { status: string; granted: boolean; canAskAgain: boolean };
  requestCalls: number;
  started: boolean;
  startCalls: Array<{ name: string; options: Record<string, unknown> }>;
  stopCalls: number;
  current: unknown;
  lastKnown: unknown;
}

export function defaultMockLocationState(): MockLocationState {
  return {
    permission: { status: 'denied', granted: false, canAskAgain: false },
    requestedPermission: { status: 'denied', granted: false, canAskAgain: false },
    requestCalls: 0,
    started: false,
    startCalls: [],
    stopCalls: 0,
    current: null,
    lastKnown: null,
  };
}

let state = defaultMockLocationState();

export function __resetMockLocationState(): void {
  state = defaultMockLocationState();
}

export function __setMockLocationState(patch: Partial<MockLocationState>): void {
  state = { ...state, ...patch };
}

export function __getMockLocationState(): MockLocationState {
  return state;
}

export async function getForegroundPermissionsAsync() {
  return state.permission;
}

export async function requestForegroundPermissionsAsync() {
  state.requestCalls += 1;
  return state.requestedPermission;
}

export async function startLocationUpdatesAsync(
  name: string,
  options: Record<string, unknown> = {},
): Promise<void> {
  state.started = true;
  state.startCalls.push({ name, options });
}

export async function stopLocationUpdatesAsync(): Promise<void> {
  state.started = false;
  state.stopCalls += 1;
}

export async function hasStartedLocationUpdatesAsync(): Promise<boolean> {
  return state.started;
}

export async function getCurrentPositionAsync(): Promise<unknown> {
  if (state.current) return state.current;
  throw new Error('sin ubicación en pruebas');
}

export async function getLastKnownPositionAsync(): Promise<unknown> {
  return state.lastKnown;
}
