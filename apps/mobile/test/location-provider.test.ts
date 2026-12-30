import { beforeEach, describe, expect, it } from 'vitest';
import {
  __getMockLocationState,
  __resetMockLocationState,
  __setMockLocationState,
} from './mocks/expo-location.js';
import {
  __getMockPermissionsAndroidState,
  __resetMockPermissionsAndroidState,
  __setMockPermissionsAndroidState,
} from './mocks/react-native.js';
import { __getTaskExecutor } from './mocks/expo-task-manager.js';
import {
  GPS_TASK_NAME,
  handleGpsTaskData,
  mapLocationObject,
  setGpsTaskErrorListener,
  setGpsTaskListener,
} from '../src/location/gpsTask.js';
import { createExpoGpsProvider } from '../src/location/expoGpsProvider.js';
import type { RawGpsFix } from '../src/logic/gps.js';

function locationObject(overrides: Record<string, unknown> = {}) {
  return {
    coords: {
      latitude: 21.1219,
      longitude: -101.6824,
      altitude: null,
      accuracy: 18,
      altitudeAccuracy: null,
      heading: 90,
      speed: 2,
      ...(overrides.coords as Record<string, unknown> | undefined),
    },
    timestamp: Date.parse('2026-12-25T11:00:00.000Z'),
    ...overrides,
  };
}

describe('E03-S3 Expo GPS provider and TaskManager task', () => {
  beforeEach(() => {
    __resetMockLocationState();
    __resetMockPermissionsAndroidState();
    setGpsTaskListener(null);
    setGpsTaskErrorListener(null);
  });

  it('maps location objects to fixes and marks hasFix from accuracy', () => {
    const fix = mapLocationObject(locationObject() as never);
    expect(fix).toMatchObject({
      latitude: 21.1219,
      longitude: -101.6824,
      accuracyM: 18,
      speedMps: 2,
      headingDeg: 90,
      hasFix: true,
      capturedAt: new Date('2026-12-25T11:00:00.000Z'),
    });
    const noFix = mapLocationObject(
      locationObject({ coords: { accuracy: null } }) as never,
    );
    expect(noFix.hasFix).toBe(false);
    expect(noFix.accuracyM).toBeNull();
  });

  it('delivers task locations to the listener, ignores data without listener and reports task errors', async () => {
    const received: RawGpsFix[] = [];
    setGpsTaskListener((fix) => received.push(fix));
    const executor = __getTaskExecutor(GPS_TASK_NAME) as (body: {
      data: unknown;
      error: unknown;
      executionInfo: Record<string, unknown>;
    }) => Promise<unknown>;
    expect(executor).toBeTruthy();
    handleGpsTaskData({ locations: [locationObject(), locationObject({ timestamp: NaN })] });
    expect(received).toHaveLength(2);
    expect(received[0]!.hasFix).toBe(true);

    const errors: unknown[] = [];
    setGpsTaskErrorListener((error) => errors.push(error));
    await executor({
      data: null,
      error: { code: 1, message: 'permiso revocado' },
      executionInfo: { eventId: '1', taskName: GPS_TASK_NAME },
    });
    expect(errors).toHaveLength(1);

    setGpsTaskListener(null);
    handleGpsTaskData({ locations: [locationObject()] });
    expect(received).toHaveLength(2);
  });

  it('requests undetermined permission, starts Android foreground service and stops it', async () => {
    __setMockLocationState({
      permission: { status: 'undetermined', granted: false, canAskAgain: true },
      requestedPermission: { status: 'granted', granted: true, canAskAgain: true },
    });
    const provider = createExpoGpsProvider();
    expect(await provider.getPermissionStatus()).toBe('granted');
    expect(__getMockLocationState().requestCalls).toBe(1);
    expect(__getMockPermissionsAndroidState().requests).toEqual([
      'android.permission.POST_NOTIFICATIONS',
    ]);

    const fixes: RawGpsFix[] = [];
    const errors: unknown[] = [];
    await provider.startForeground((fix) => fixes.push(fix), 60, (error) => errors.push(error));
    const state = __getMockLocationState();
    expect(state.started).toBe(true);
    expect(state.startCalls).toHaveLength(1);
    expect(state.startCalls[0]!.name).toBe(GPS_TASK_NAME);
    expect(state.startCalls[0]!.options).toMatchObject({
      timeInterval: 60_000,
      distanceInterval: 0,
      pausesUpdatesAutomatically: false,
      foregroundService: {
        notificationTitle: 'GPS de respaldo activo',
        killServiceOnDestroy: false,
      },
    });

    __setMockLocationState({ lastKnown: locationObject() });
    const current = await provider.getCurrentFix();
    expect(current).toMatchObject({ latitude: 21.1219, accuracyM: 18, hasFix: true });
    await provider.stopForeground();
    expect(__getMockLocationState().started).toBe(false);
    expect(__getMockLocationState().stopCalls).toBe(1);
    void errors;
  });

  it('does not request POST_NOTIFICATIONS again when already granted and does not block GPS if denied', async () => {
    __setMockLocationState({
      permission: { status: 'granted', granted: true, canAskAgain: true },
    });
    __setMockPermissionsAndroidState({ notificationGranted: true });
    const provider = createExpoGpsProvider();
    expect(await provider.getPermissionStatus()).toBe('granted');
    expect(__getMockPermissionsAndroidState().checkCalls).toBe(1);
    expect(__getMockPermissionsAndroidState().requestCalls).toBe(0);

    __setMockPermissionsAndroidState({
      notificationGranted: false,
      notificationRequestResult: 'denied',
    });
    expect(await provider.getPermissionStatus()).toBe('granted');
    expect(__getMockPermissionsAndroidState().requestCalls).toBe(1);
    expect(__getMockPermissionsAndroidState().notificationGranted).toBe(false);
  });
});
