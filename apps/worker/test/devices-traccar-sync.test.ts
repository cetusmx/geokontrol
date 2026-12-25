import fs from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { DEVICE_TRACCAR_SYNC_ADVISORY_LOCK_KEY } from '@geokontrol/core';
import {
  DEVICES_TRACCAR_SYNC_ADVISORY_LOCK_KEY,
  runDevicesTraccarSync,
  sanitizeTraccarError,
} from '../src/daily.js';
import {
  TraccarHttpError,
  createTraccarClient,
  type TraccarClient,
  type TraccarDeviceDto,
} from '../src/traccar.js';

const NOW = new Date('2026-12-24T16:00:00.000Z');
const LATER = new Date('2026-12-24T16:01:00.000Z');
const DEVICE_A = '01960000-0000-7000-8000-00000000a001';
const DEVICE_B = '01960000-0000-7000-8000-00000000a002';
const DEVICE_INACTIVE = '01960000-0000-7000-8000-00000000a003';
const IMEI_A = '356938035643801';
const IMEI_B = '356938035643802';
const IMEI_INACTIVE = '356938035643803';
const TOKEN = 'super-secret-traccar-token';

type SyncStatus = 'registrado' | 'pendiente' | 'error';

interface FakeDevice {
  id: string;
  imei: string;
  active: boolean;
  model?: string;
}

interface FakeSyncRow {
  device_id: string;
  status: SyncStatus;
  attempts: number;
  last_attempt_at: Date | null;
  last_synced_at: Date | null;
  last_error: string | null;
  updated_at: Date | null;
}

function createFakePool(options: {
  locked?: boolean;
  devices?: FakeDevice[];
  sync?: FakeSyncRow[];
  failSelect?: unknown;
} = {}) {
  const state = {
    locked: options.locked ?? true,
    devices: options.devices ?? [],
    sync: new Map((options.sync ?? []).map((row) => [row.device_id, { ...row }])),
    queries: [] as string[],
    queryCalls: [] as Array<{ sql: string; params: unknown[] }>,
    released: 0,
    unlocked: false,
  };

  const query = async <T = Record<string, unknown>>(
    sql: string,
    params: unknown[] = [],
  ): Promise<{ rows: T[]; rowCount: number | null }> => {
    const flat = sql.replace(/\s+/g, ' ').trim();
    state.queries.push(flat);
    state.queryCalls.push({ sql: flat, params });
    const done = (rows: unknown[]) => ({ rows: rows as T[], rowCount: rows.length });

    if (flat.startsWith('SELECT pg_try_advisory_lock')) {
      expect(params[0]).toBe(DEVICES_TRACCAR_SYNC_ADVISORY_LOCK_KEY);
      return done([{ locked: state.locked }]);
    }
    if (flat.startsWith('SELECT pg_advisory_unlock')) {
      state.unlocked = true;
      return done([{ pg_advisory_unlock: true }]);
    }
    if (
      flat.startsWith('INSERT INTO device_traccar_sync (device_id, status, attempts)') &&
      flat.includes('DO NOTHING')
    ) {
      for (const device of state.devices) {
        if (!device.active) continue;
        if (state.sync.has(device.id)) continue;
        state.sync.set(device.id, {
          device_id: device.id,
          status: 'pendiente',
          attempts: 0,
          last_attempt_at: null,
          last_synced_at: null,
          last_error: null,
          updated_at: null,
        });
      }
      return done([]);
    }
    if (flat.startsWith('SELECT d.id AS device_id, d.imei, d.model, s.status')) {
      if (options.failSelect) throw options.failSelect;
      const rows = state.devices
        .filter((device) => device.active)
        .filter((device) => {
          const row = state.sync.get(device.id);
          return !row || row.status !== 'registrado';
        })
        .sort((a, b) => a.imei.localeCompare(b.imei))
        .map((device) => ({
          device_id: device.id,
          imei: device.imei,
          model: device.model ?? 'FMC130',
          status: state.sync.get(device.id)?.status ?? null,
        }));
      return done(rows);
    }
    if (flat.startsWith('UPDATE device_traccar_sync s')) {
      const status = String(params[0]) as SyncStatus;
      const now = params[1] as Date;
      const lastError = String(params[2]);
      const candidateIds = params[3] as string[];
      for (const device of state.devices) {
        if (!device.active) continue;
        if (candidateIds && !candidateIds.includes(device.id)) continue;
        const row = state.sync.get(device.id);
        if (!row || row.status === 'registrado') continue;
        row.status = status;
        row.attempts += 1;
        row.last_attempt_at = now;
        row.last_error = lastError;
        row.updated_at = now;
      }
      return done([]);
    }
    if (
      flat.startsWith('INSERT INTO device_traccar_sync (') &&
      flat.includes('ON CONFLICT (device_id) DO UPDATE')
    ) {
      const deviceId = String(params[0]);
      const status = String(params[1]) as SyncStatus;
      const now = params[2] as Date;
      const lastSyncedAt = params[3] === null ? null : (params[3] as Date);
      const lastError = params[4] === null ? null : String(params[4]);
      const device = state.devices.find((entry) => entry.id === deviceId);
      if (!device || !device.active) return done([]);
      const existing = state.sync.get(deviceId);
      if (existing) {
        existing.status = status;
        existing.attempts += 1;
        existing.last_attempt_at = now;
        existing.last_synced_at = lastSyncedAt ?? existing.last_synced_at;
        existing.last_error = lastError;
        existing.updated_at = now;
      } else {
        state.sync.set(deviceId, {
          device_id: deviceId,
          status,
          attempts: 1,
          last_attempt_at: now,
          last_synced_at: lastSyncedAt,
          last_error: lastError,
          updated_at: now,
        });
      }
      return done([]);
    }
    throw new Error(`Unhandled devices-traccar-sync query: ${flat}`);
  };

  const client = {
    query,
    release() {
      state.released += 1;
    },
  };
  return Object.assign(state, { pool: { connect: async () => client } });
}

function createTraccarMock(
  options: {
    devices?: TraccarDeviceDto[];
    listErrors?: unknown[];
    createErrors?: Record<string, unknown>;
  } = {},
) {
  const devices = [...(options.devices ?? [])];
  const listErrors = [...(options.listErrors ?? [])];
  const calls: Array<{
    method: 'GET' | 'POST';
    path: string;
    body?: { name: string; uniqueId: string };
  }> = [];
  let listDevicesCalls = 0;
  let nextId = 100;

  const client: TraccarClient = {
    async listDevices() {
      calls.push({ method: 'GET', path: '/api/devices' });
      listDevicesCalls += 1;
      if (listErrors.length > 0) throw listErrors.shift();
      return [...devices];
    },
    async createDevice(input) {
      calls.push({ method: 'POST', path: '/api/devices', body: input });
      const error = options.createErrors?.[input.uniqueId];
      if (error) throw error;
      devices.push({ id: nextId++, uniqueId: input.uniqueId, name: input.name, status: 'unknown' });
    },
    async listPositions() {
      throw new Error('listPositions no debe llamarse en devices-traccar-sync');
    },
  };
  return { client, calls, devices, getListDevicesCalls: () => listDevicesCalls };
}

function pendingRow(deviceId: string): FakeSyncRow {
  return {
    device_id: deviceId,
    status: 'pendiente',
    attempts: 0,
    last_attempt_at: null,
    last_synced_at: null,
    last_error: null,
    updated_at: null,
  };
}

describe('runDevicesTraccarSync — registro automático en Traccar (E07-REQ-113..125)', () => {
  it('uses the contracted advisory lock value distinct from 20261222', () => {
    expect(DEVICE_TRACCAR_SYNC_ADVISORY_LOCK_KEY).toBe(20261224);
    expect(DEVICES_TRACCAR_SYNC_ADVISORY_LOCK_KEY).toBe(DEVICE_TRACCAR_SYNC_ADVISORY_LOCK_KEY);
  });

  it('creates a missing FMC130 device once with FMC130 <IMEI> and is idempotent on later cycles', async () => {
    const fake = createFakePool({
      devices: [{ id: DEVICE_A, imei: IMEI_A, active: true }],
      sync: [pendingRow(DEVICE_A)],
    });
    const traccar = createTraccarMock();
    const logs: Array<Record<string, unknown>> = [];

    const first = await runDevicesTraccarSync({
      pool: fake.pool,
      traccar: traccar.client,
      now: () => NOW,
      log: (event) => logs.push(event),
    });

    expect(first).toMatchObject({
      skipped: false,
      candidates: 1,
      created: 1,
      alreadyRegistered: 0,
      pending: 0,
      errors: 0,
    });
    expect(logs).toContainEqual({
      event: 'devices_traccar_sync_finished',
      candidates: 1,
      created: 1,
      alreadyRegistered: 0,
      pending: 0,
      errors: 0,
      conflicts: 0,
    });
    expect(traccar.calls).toEqual([
      { method: 'GET', path: '/api/devices' },
      {
        method: 'POST',
        path: '/api/devices',
        body: { name: `FMC130 ${IMEI_A}`, uniqueId: IMEI_A },
      },
    ]);
    expect(fake.sync.get(DEVICE_A)).toMatchObject({
      status: 'registrado',
      attempts: 1,
      last_attempt_at: NOW,
      last_synced_at: NOW,
      last_error: null,
    });
    expect(fake.unlocked).toBe(true);
    expect(fake.queries.some((sql) => sql.includes('DELETE'))).toBe(false);

    const second = await runDevicesTraccarSync({
      pool: fake.pool,
      traccar: traccar.client,
      now: () => LATER,
    });
    expect(second).toMatchObject({ skipped: false, candidates: 0, created: 0 });
    expect(traccar.calls.filter((call) => call.method === 'POST')).toHaveLength(1);
    expect(fake.sync.get(DEVICE_A)?.attempts).toBe(1);
  });

  it('creates FMC003 devices with FMC003 <IMEI> and uniqueId = IMEI', async () => {
    const fake = createFakePool({
      devices: [{ id: DEVICE_A, imei: IMEI_A, active: true, model: 'FMC003' }],
      sync: [pendingRow(DEVICE_A)],
    });
    const traccar = createTraccarMock();

    const result = await runDevicesTraccarSync({
      pool: fake.pool,
      traccar: traccar.client,
      now: () => NOW,
    });

    expect(result).toMatchObject({ candidates: 1, created: 1 });
    expect(traccar.calls).toEqual([
      { method: 'GET', path: '/api/devices' },
      {
        method: 'POST',
        path: '/api/devices',
        body: { name: `FMC003 ${IMEI_A}`, uniqueId: IMEI_A },
      },
    ]);
    expect(traccar.calls.some((call) => call.method === 'DELETE')).toBe(false);
  });

  it('recognizes an existing Localizador <IMEI> without POST, rename or duplicate', async () => {
    const fake = createFakePool({
      devices: [{ id: DEVICE_A, imei: IMEI_A, active: true, model: 'FMC003' }],
      sync: [pendingRow(DEVICE_A)],
    });
    const traccar = createTraccarMock({
      devices: [{ id: 7, uniqueId: IMEI_A, name: `Localizador ${IMEI_A}` }],
    });

    const result = await runDevicesTraccarSync({
      pool: fake.pool,
      traccar: traccar.client,
      now: () => NOW,
    });

    expect(result).toMatchObject({ candidates: 1, created: 0, alreadyRegistered: 1 });
    expect(traccar.calls).toEqual([{ method: 'GET', path: '/api/devices' }]);
    expect(traccar.devices).toHaveLength(1);
    expect(traccar.devices[0]!.name).toBe(`Localizador ${IMEI_A}`);
    expect(fake.sync.get(DEVICE_A)).toMatchObject({ status: 'registrado', attempts: 1 });
  });

  it('recognizes an existing uniqueId without POST and increments attempts', async () => {
    const fake = createFakePool({
      devices: [{ id: DEVICE_A, imei: IMEI_A, active: true }],
      sync: [{ ...pendingRow(DEVICE_A), attempts: 2 }],
    });
    const traccar = createTraccarMock({
      devices: [{ id: 7, uniqueId: IMEI_A, name: 'Existente' }],
    });

    const result = await runDevicesTraccarSync({
      pool: fake.pool,
      traccar: traccar.client,
      now: () => NOW,
    });

    expect(result).toMatchObject({ candidates: 1, created: 0, alreadyRegistered: 1 });
    expect(traccar.calls).toEqual([{ method: 'GET', path: '/api/devices' }]);
    expect(fake.sync.get(DEVICE_A)).toMatchObject({
      status: 'registrado',
      attempts: 3,
      last_attempt_at: NOW,
      last_synced_at: NOW,
      last_error: null,
    });
  });

  it('creates the sync row for an active device missing it and ignores inactive devices', async () => {
    const fake = createFakePool({
      devices: [
        { id: DEVICE_A, imei: IMEI_A, active: true },
        { id: DEVICE_B, imei: IMEI_B, active: true },
        { id: DEVICE_INACTIVE, imei: IMEI_INACTIVE, active: false },
      ],
      sync: [{ ...pendingRow(DEVICE_B), status: 'registrado', attempts: 1 }],
    });
    const traccar = createTraccarMock();

    const result = await runDevicesTraccarSync({
      pool: fake.pool,
      traccar: traccar.client,
      now: () => NOW,
    });

    expect(result).toMatchObject({ candidates: 1, created: 1 });
    expect(fake.sync.get(DEVICE_A)).toMatchObject({ status: 'registrado', attempts: 1 });
    expect(fake.sync.get(DEVICE_INACTIVE)).toBeUndefined();
    expect(fake.sync.get(DEVICE_B)).toMatchObject({ status: 'registrado', attempts: 1 });
    expect(traccar.calls.filter((call) => call.body?.uniqueId === IMEI_INACTIVE)).toHaveLength(0);
  });

  it.each([
    ['network failure', new Error('fetch failed')],
    ['timeout', new Error('The operation was aborted due to timeout')],
    ['429', new TraccarHttpError(429, '/api/devices')],
    ['503', new TraccarHttpError(503, '/api/devices')],
  ])('leaves pendiente on GET %s and retries on recovery', async (_label, error) => {
    const fake = createFakePool({
      devices: [{ id: DEVICE_A, imei: IMEI_A, active: true }],
      sync: [pendingRow(DEVICE_A)],
    });
    const firstTraccar = createTraccarMock({ listErrors: [error] });

    const failed = await runDevicesTraccarSync({
      pool: fake.pool,
      traccar: firstTraccar.client,
      now: () => NOW,
      apiToken: TOKEN,
    });
    expect(failed).toMatchObject({ pending: 1, errors: 0 });
    expect(fake.sync.get(DEVICE_A)).toMatchObject({
      status: 'pendiente',
      attempts: 1,
      last_attempt_at: NOW,
      last_synced_at: null,
    });
    expect(fake.sync.get(DEVICE_A)?.last_error).toBeTruthy();
    expect(fake.sync.get(DEVICE_A)?.last_error).not.toContain(TOKEN);

    const recoveredTraccar = createTraccarMock();
    const recovered = await runDevicesTraccarSync({
      pool: fake.pool,
      traccar: recoveredTraccar.client,
      now: () => LATER,
    });
    expect(recovered).toMatchObject({ created: 1, pending: 0, errors: 0 });
    expect(fake.sync.get(DEVICE_A)).toMatchObject({
      status: 'registrado',
      attempts: 2,
      last_attempt_at: LATER,
      last_synced_at: LATER,
      last_error: null,
    });
  });

  it.each([
    ['401', new TraccarHttpError(401, '/api/devices')],
    ['400', new TraccarHttpError(400, '/api/devices')],
  ])('leaves error on GET %s and still retries later', async (_label, error) => {
    const fake = createFakePool({
      devices: [{ id: DEVICE_A, imei: IMEI_A, active: true }],
      sync: [pendingRow(DEVICE_A)],
    });
    const traccar = createTraccarMock({ listErrors: [error] });

    const result = await runDevicesTraccarSync({
      pool: fake.pool,
      traccar: traccar.client,
      now: () => NOW,
    });
    expect(result).toMatchObject({ pending: 0, errors: 1 });
    expect(fake.sync.get(DEVICE_A)).toMatchObject({
      status: 'error',
      attempts: 1,
      last_attempt_at: NOW,
    });
    expect(fake.sync.get(DEVICE_A)?.last_error).toContain('Traccar respondió');

    const retryTraccar = createTraccarMock({
      devices: [{ id: 8, uniqueId: IMEI_A }],
    });
    const retry = await runDevicesTraccarSync({
      pool: fake.pool,
      traccar: retryTraccar.client,
      now: () => LATER,
    });
    expect(retry).toMatchObject({ alreadyRegistered: 1, errors: 0 });
    expect(fake.sync.get(DEVICE_A)).toMatchObject({ status: 'registrado', attempts: 2 });
  });

  it.each([
    ['500', new TraccarHttpError(500, '/api/devices'), 'pendiente'],
    ['timeout', new Error('timeout'), 'pendiente'],
    ['429', new TraccarHttpError(429, '/api/devices'), 'pendiente'],
    ['401', new TraccarHttpError(401, '/api/devices'), 'error'],
    ['400', new TraccarHttpError(400, '/api/devices'), 'error'],
  ])(
    'classifies POST %s as %s without cancelling other devices',
    async (_label, postError, expectedStatus) => {
      const fake = createFakePool({
        devices: [
          { id: DEVICE_A, imei: IMEI_A, active: true },
          { id: DEVICE_B, imei: IMEI_B, active: true },
        ],
        sync: [pendingRow(DEVICE_A), pendingRow(DEVICE_B)],
      });
      const traccar = createTraccarMock({ createErrors: { [IMEI_A]: postError } });

      const result = await runDevicesTraccarSync({
        pool: fake.pool,
        traccar: traccar.client,
        now: () => NOW,
      });
      expect(fake.sync.get(DEVICE_A)?.status).toBe(expectedStatus);
      expect(fake.sync.get(DEVICE_B)?.status).toBe('registrado');
      expect(result.created).toBe(1);
      if (expectedStatus === 'pendiente') expect(result.pending).toBe(1);
      else expect(result.errors).toBe(1);
      expect(traccar.calls.filter((call) => call.method === 'POST')).toHaveLength(2);
    },
  );

  it('resolves POST 409 with a reread when the IMEI now appears once', async () => {
    const fake = createFakePool({
      devices: [{ id: DEVICE_A, imei: IMEI_A, active: true }],
      sync: [pendingRow(DEVICE_A)],
    });
    let listCalls = 0;
    const calls: string[] = [];
    const client: TraccarClient = {
      async listDevices() {
        listCalls += 1;
        calls.push(`GET:${listCalls}`);
        return listCalls === 1 ? [] : [{ id: 9, uniqueId: IMEI_A }];
      },
      async createDevice(input) {
        calls.push(`POST:${input.uniqueId}`);
        throw new TraccarHttpError(409, '/api/devices');
      },
      async listPositions() {
        throw new Error('unused');
      },
    };

    const result = await runDevicesTraccarSync({
      pool: fake.pool,
      traccar: client,
      now: () => NOW,
    });
    expect(result).toMatchObject({ alreadyRegistered: 1, errors: 0, conflicts: 1 });
    expect(calls).toEqual(['GET:1', `POST:${IMEI_A}`, 'GET:2']);
    expect(fake.sync.get(DEVICE_A)).toMatchObject({
      status: 'registrado',
      attempts: 1,
      last_synced_at: NOW,
      last_error: null,
    });
    expect(calls.some((call) => call.startsWith('DELETE'))).toBe(false);
  });

  it('marks POST 409 without the IMEI on reread as TRACCAR_CONFLICT_UNRESOLVED', async () => {
    const fake = createFakePool({
      devices: [{ id: DEVICE_A, imei: IMEI_A, active: true }],
      sync: [pendingRow(DEVICE_A)],
    });
    const traccar = createTraccarMock({
      createErrors: { [IMEI_A]: new TraccarHttpError(409, '/api/devices') },
    });

    const result = await runDevicesTraccarSync({
      pool: fake.pool,
      traccar: traccar.client,
      now: () => NOW,
    });
    expect(result).toMatchObject({ errors: 1, conflicts: 1 });
    expect(fake.sync.get(DEVICE_A)).toMatchObject({
      status: 'error',
      attempts: 1,
      last_error: expect.stringMatching(/^TRACCAR_CONFLICT_UNRESOLVED/),
    });
    expect(traccar.calls.filter((call) => call.method === 'GET')).toHaveLength(2);
  });

  it('marks duplicate uniqueId in GET as TRACCAR_DUPLICATE_UNIQUE_ID without POST or DELETE', async () => {
    const fake = createFakePool({
      devices: [{ id: DEVICE_A, imei: IMEI_A, active: true }],
      sync: [pendingRow(DEVICE_A)],
    });
    const traccar = createTraccarMock({
      devices: [
        { id: 1, uniqueId: IMEI_A },
        { id: 2, uniqueId: IMEI_A },
      ],
    });

    const result = await runDevicesTraccarSync({
      pool: fake.pool,
      traccar: traccar.client,
      now: () => NOW,
    });
    expect(result).toMatchObject({ errors: 1, conflicts: 1 });
    expect(fake.sync.get(DEVICE_A)?.status).toBe('error');
    expect(fake.sync.get(DEVICE_A)?.last_error).toMatch(/^TRACCAR_DUPLICATE_UNIQUE_ID/);
    expect(traccar.calls).toEqual([{ method: 'GET', path: '/api/devices' }]);
    expect(fake.queries.some((sql) => sql.includes('DELETE'))).toBe(false);
  });

  it('handles missing Traccar configuration without HTTP and keeps active devices pending', async () => {
    const fake = createFakePool({
      devices: [
        { id: DEVICE_A, imei: IMEI_A, active: true },
        { id: DEVICE_INACTIVE, imei: IMEI_INACTIVE, active: false },
      ],
      sync: [pendingRow(DEVICE_A)],
    });
    const logs: Array<Record<string, unknown>> = [];

    const result = await runDevicesTraccarSync({
      pool: fake.pool,
      traccar: null,
      now: () => NOW,
      log: (event) => logs.push(event),
    });
    expect(result).toMatchObject({ candidates: 1, pending: 1, created: 0 });
    expect(fake.sync.get(DEVICE_A)).toMatchObject({
      status: 'pendiente',
      attempts: 1,
      last_attempt_at: NOW,
      last_synced_at: null,
    });
    expect(fake.sync.get(DEVICE_A)?.last_error).toMatch(/^TRACCAR_NOT_CONFIGURED/);
    expect(fake.sync.get(DEVICE_INACTIVE)).toBeUndefined();
    expect(logs.some((event) => event.event === 'devices_traccar_sync_config_missing')).toBe(true);
    expect(logs.some((event) => event.event === 'devices_traccar_sync_finished')).toBe(true);
  });

  it('skips when the advisory lock is busy and logs it without touching data', async () => {
    const fake = createFakePool({
      locked: false,
      devices: [{ id: DEVICE_A, imei: IMEI_A, active: true }],
      sync: [pendingRow(DEVICE_A)],
    });
    const traccar = createTraccarMock();
    const logs: Array<Record<string, unknown>> = [];

    const result = await runDevicesTraccarSync({
      pool: fake.pool,
      traccar: traccar.client,
      now: () => NOW,
      log: (event) => logs.push(event),
    });
    expect(result.skipped).toBe(true);
    expect(fake.sync.get(DEVICE_A)).toMatchObject({ status: 'pendiente', attempts: 0 });
    expect(traccar.calls).toHaveLength(0);
    expect(logs).toContainEqual({
      event: 'devices_traccar_sync_skipped',
      reason: 'advisory_lock_busy',
    });
  });

  it('truncates last_error to 500 characters and removes the token from errors and logs', async () => {
    const fake = createFakePool({
      devices: [{ id: DEVICE_A, imei: IMEI_A, active: true }],
      sync: [pendingRow(DEVICE_A)],
    });
    const longError = new Error(`fallo ${TOKEN} ${'x'.repeat(900)}`);
    const traccar = createTraccarMock({ createErrors: { [IMEI_A]: longError } });
    const logs: Array<Record<string, unknown>> = [];

    await runDevicesTraccarSync({
      pool: fake.pool,
      traccar: traccar.client,
      apiToken: TOKEN,
      now: () => NOW,
      log: (event) => logs.push(event),
    });
    const lastError = fake.sync.get(DEVICE_A)?.last_error ?? '';
    expect(lastError.length).toBeLessThanOrEqual(500);
    expect(lastError).not.toContain(TOKEN);
    expect(JSON.stringify(logs)).not.toContain(TOKEN);
    expect(sanitizeTraccarError(longError, TOKEN)).not.toContain(TOKEN);
    expect(sanitizeTraccarError('')).toBe('Error al sincronizar con Traccar.');
  });

  it('keeps registered devices untouched on GET failure and only updates cycle candidates', async () => {
    const registeredAt = new Date('2026-12-24T15:00:00.000Z');
    const fake = createFakePool({
      devices: [
        { id: DEVICE_A, imei: IMEI_A, active: true },
        { id: DEVICE_B, imei: IMEI_B, active: true },
      ],
      sync: [
        pendingRow(DEVICE_A),
        {
          ...pendingRow(DEVICE_B),
          status: 'registrado',
          attempts: 2,
          last_attempt_at: registeredAt,
          last_synced_at: registeredAt,
          last_error: null,
        },
      ],
    });
    const traccar = createTraccarMock({
      listErrors: [new TraccarHttpError(503, '/api/devices')],
    });

    const result = await runDevicesTraccarSync({
      pool: fake.pool,
      traccar: traccar.client,
      now: () => NOW,
    });
    expect(result).toMatchObject({ candidates: 1, pending: 1, errors: 0 });
    expect(fake.sync.get(DEVICE_A)).toMatchObject({ status: 'pendiente', attempts: 1 });
    expect(fake.sync.get(DEVICE_B)).toMatchObject({
      status: 'registrado',
      attempts: 2,
      last_attempt_at: registeredAt,
      last_synced_at: registeredAt,
      last_error: null,
    });
    const updateCall = fake.queryCalls.find((call) =>
      call.sql.startsWith('UPDATE device_traccar_sync s'),
    );
    expect(updateCall?.params[3]).toEqual([DEVICE_A]);
  });

  it('treats non-4xx GET failures such as 302 as retryable pendiente', async () => {
    const fake = createFakePool({
      devices: [{ id: DEVICE_A, imei: IMEI_A, active: true }],
      sync: [pendingRow(DEVICE_A)],
    });
    const traccar = createTraccarMock({
      listErrors: [new TraccarHttpError(302, '/api/devices')],
    });
    const result = await runDevicesTraccarSync({
      pool: fake.pool,
      traccar: traccar.client,
      now: () => NOW,
    });
    expect(result).toMatchObject({ pending: 1, errors: 0 });
    expect(fake.sync.get(DEVICE_A)?.status).toBe('pendiente');
  });

  it.each([
    ['503', new TraccarHttpError(503, '/api/devices'), 'pendiente', 'Traccar respondió 503'],
    ['timeout', new Error('The operation was aborted due to timeout'), 'pendiente', 'timeout'],
    ['401', new TraccarHttpError(401, '/api/devices'), 'error', 'Traccar respondió 401'],
  ])(
    'classifies 409 reread failure %s as %s with its own detail',
    async (_label, rereadError, expectedStatus, expectedText) => {
      const fake = createFakePool({
        devices: [
          { id: DEVICE_A, imei: IMEI_A, active: true },
          { id: DEVICE_B, imei: IMEI_B, active: true },
        ],
        sync: [pendingRow(DEVICE_A), pendingRow(DEVICE_B)],
      });
      let listCalls = 0;
      const client: TraccarClient = {
        async listDevices() {
          listCalls += 1;
          if (listCalls === 1) return [];
          throw rereadError;
        },
        async createDevice(input) {
          if (input.uniqueId === IMEI_A) {
            throw new TraccarHttpError(409, '/api/devices');
          }
        },
        async listPositions() {
          throw new Error('unused');
        },
      };
      const result = await runDevicesTraccarSync({
        pool: fake.pool,
        traccar: client,
        now: () => NOW,
      });
      if (expectedStatus === 'pendiente') expect(result.pending).toBe(1);
      else expect(result.errors).toBe(1);
      expect(fake.sync.get(DEVICE_A)).toMatchObject({ status: expectedStatus, attempts: 1 });
      expect(fake.sync.get(DEVICE_A)?.last_error).toContain(expectedText);
      expect(fake.sync.get(DEVICE_A)?.last_error).not.toMatch(/^TRACCAR_CONFLICT_UNRESOLVED/);
      expect(fake.sync.get(DEVICE_B)).toMatchObject({ status: 'registrado', attempts: 1 });
    },
  );

  it('marks 409 reread with duplicate IMEI as TRACCAR_DUPLICATE_UNIQUE_ID', async () => {
    const fake = createFakePool({
      devices: [{ id: DEVICE_A, imei: IMEI_A, active: true }],
      sync: [pendingRow(DEVICE_A)],
    });
    let listCalls = 0;
    const client: TraccarClient = {
      async listDevices() {
        listCalls += 1;
        if (listCalls === 1) return [];
        return [
          { id: 1, uniqueId: IMEI_A },
          { id: 2, uniqueId: IMEI_A },
        ];
      },
      async createDevice() {
        throw new TraccarHttpError(409, '/api/devices');
      },
      async listPositions() {
        throw new Error('unused');
      },
    };
    const result = await runDevicesTraccarSync({
      pool: fake.pool,
      traccar: client,
      now: () => NOW,
    });
    expect(result).toMatchObject({ errors: 1, conflicts: 1 });
    expect(fake.sync.get(DEVICE_A)?.status).toBe('error');
    expect(fake.sync.get(DEVICE_A)?.last_error).toMatch(/^TRACCAR_DUPLICATE_UNIQUE_ID/);
  });

  it('logs devices_traccar_sync_failed redacted, unlocks and releases when a query throws', async () => {
    const fake = createFakePool({
      devices: [{ id: DEVICE_A, imei: IMEI_A, active: true }],
      sync: [pendingRow(DEVICE_A)],
      failSelect: new Error(`falla ${TOKEN} ${'z'.repeat(900)}`),
    });
    const logs: Array<Record<string, unknown>> = [];
    await expect(
      runDevicesTraccarSync({
        pool: fake.pool,
        traccar: createTraccarMock().client,
        apiToken: TOKEN,
        now: () => NOW,
        log: (event) => logs.push(event),
      }),
    ).rejects.toThrow(/falla/);
    const failed = logs.find((event) => event.event === 'devices_traccar_sync_failed');
    expect(failed).toBeDefined();
    expect(String(failed?.message)).toContain('[REDACTED]');
    expect(String(failed?.message).length).toBeLessThanOrEqual(500);
    expect(JSON.stringify(logs)).not.toContain(TOKEN);
    expect(fake.unlocked).toBe(true);
    expect(fake.released).toBe(1);
  });

  it('builds the client from env when traccar is omitted and reports config missing', async () => {
    const fake = createFakePool({
      devices: [{ id: DEVICE_A, imei: IMEI_A, active: true }],
      sync: [pendingRow(DEVICE_A)],
    });
    const logs: Array<Record<string, unknown>> = [];
    const result = await runDevicesTraccarSync({
      pool: fake.pool,
      env: {},
      now: () => NOW,
      log: (event) => logs.push(event),
    });
    expect(result).toMatchObject({ pending: 1 });
    expect(logs.some((event) => event.event === 'devices_traccar_sync_config_missing')).toBe(true);
  });

  it('drives a full cycle through the real internal client with a simulated fetch server', async () => {
    const fake = createFakePool({
      devices: [
        { id: DEVICE_A, imei: IMEI_A, active: true },
        { id: DEVICE_B, imei: IMEI_B, active: true },
      ],
      sync: [pendingRow(DEVICE_A), pendingRow(DEVICE_B)],
    });
    const requests: Array<{
      method: string;
      url: string;
      headers: Record<string, string>;
      body?: string;
    }> = [];
    const responses: Response[] = [];
    const client = createTraccarClient({
      baseUrl: 'http://traccar:8082',
      apiToken: TOKEN,
      fetch: async (url, init) => {
        const method = (init?.method ?? 'GET').toUpperCase();
        requests.push({
          method,
          url: String(url),
          headers: { ...(init?.headers as Record<string, string>) },
          body: typeof init?.body === 'string' ? init.body : undefined,
        });
        if (url.endsWith('/api/devices') && method === 'GET') {
          const response = new Response(
            JSON.stringify([{ id: 7, uniqueId: IMEI_B, name: 'Existente' }]),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
          responses.push(response);
          return response;
        }
        if (url.endsWith('/api/devices') && method === 'POST') {
          const response = new Response(
            JSON.stringify({ id: 8, uniqueId: IMEI_A }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
          responses.push(response);
          return response;
        }
        throw new Error(`Solicitud inesperada: ${method} ${url}`);
      },
    });

    const result = await runDevicesTraccarSync({
      pool: fake.pool,
      traccar: client,
      now: () => NOW,
    });
    expect(result).toMatchObject({ created: 1, alreadyRegistered: 1 });
    expect(requests.map((request) => `${request.method} ${request.url}`)).toEqual([
      'GET http://traccar:8082/api/devices',
      'POST http://traccar:8082/api/devices',
    ]);
    for (const request of requests) {
      expect(request.url).not.toContain(TOKEN);
      expect(request.headers.authorization).toBe(`Bearer ${TOKEN}`);
      expect(request.headers.accept).toBe('application/json');
    }
    expect(requests[1]!.headers['content-type']).toBe('application/json');
    expect(JSON.parse(requests[1]!.body!)).toEqual({
      name: `FMC130 ${IMEI_A}`,
      uniqueId: IMEI_A,
    });
    expect(requests.some((request) => request.method === 'DELETE')).toBe(false);
    expect(responses.every((response) => response.bodyUsed)).toBe(true);
    expect(fake.sync.get(DEVICE_A)?.status).toBe('registrado');
    expect(fake.sync.get(DEVICE_B)?.status).toBe('registrado');
  });

  it('classifies GET 401 from the real internal client as error', async () => {
    const fake = createFakePool({
      devices: [{ id: DEVICE_A, imei: IMEI_A, active: true }],
      sync: [pendingRow(DEVICE_A)],
    });
    const client = createTraccarClient({
      baseUrl: 'http://traccar:8082',
      apiToken: TOKEN,
      fetch: async () => new Response('{"error":"unauthorized"}', { status: 401 }),
    });
    const result = await runDevicesTraccarSync({
      pool: fake.pool,
      traccar: client,
      now: () => NOW,
    });
    expect(result).toMatchObject({ errors: 1, pending: 0 });
    expect(fake.sync.get(DEVICE_A)?.status).toBe('error');
    expect(fake.sync.get(DEVICE_A)?.last_error).toContain('Traccar respondió 401');
  });
});

describe('devices-traccar-sync worker wiring', () => {
  it('starts devices-traccar-sync at boot and every 60 s and clears its timer on shutdown', async () => {
    const source = await fs.readFile(new URL('../src/index.ts', import.meta.url), 'utf8');
    expect(source).toContain('void devicesTraccarSync();');
    expect(source).toContain('DEVICE_TRACCAR_SYNC_JOB_INTERVAL_SECONDS * 1000');
    expect(source).toContain('clearInterval(devicesTraccarSyncTimer);');
    expect(source).toContain("runDevicesTraccarSync({");
  });
});

describe('Traccar internal client createDevice (E07-REQ-115, AD-81)', () => {
  it('POSTs /api/devices with Bearer, JSON body and no token in URL', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const client = createTraccarClient({
      baseUrl: 'http://traccar:8082/',
      apiToken: TOKEN,
      fetch: async (url, init) => {
        calls.push({ url: String(url), init });
        return new Response(JSON.stringify({ id: 1, uniqueId: IMEI_A }), { status: 200 });
      },
    });

    await client.createDevice({ name: `Localizador ${IMEI_A}`, uniqueId: IMEI_A });

    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe('http://traccar:8082/api/devices');
    expect(calls[0]!.url).not.toContain(TOKEN);
    expect(calls[0]!.init?.method).toBe('POST');
    expect(calls[0]!.init?.headers).toMatchObject({
      authorization: `Bearer ${TOKEN}`,
      accept: 'application/json',
      'content-type': 'application/json',
    });
    expect(JSON.parse(String(calls[0]!.init?.body))).toEqual({
      name: `Localizador ${IMEI_A}`,
      uniqueId: IMEI_A,
    });
  });

  it('throws a TraccarHttpError with status, drains the body and omits the token', async () => {
    let response: Response | null = null;
    const client = createTraccarClient({
      baseUrl: 'http://traccar:8082',
      apiToken: TOKEN,
      fetch: async () => {
        response = new Response('{"error":"conflict"}', { status: 409 });
        return response;
      },
    });

    await expect(
      client.createDevice({ name: `Localizador ${IMEI_A}`, uniqueId: IMEI_A }),
    ).rejects.toMatchObject({
      name: 'TraccarHttpError',
      status: 409,
      message: 'Traccar respondió 409 en /api/devices',
    });
    expect(response!.bodyUsed).toBe(true);
  });

  it('throws TraccarHttpError with status on listDevices 401 as well', async () => {
    const client = createTraccarClient({
      baseUrl: 'http://traccar:8082',
      apiToken: TOKEN,
      fetch: async () => new Response('{"error":"unauthorized"}', { status: 401 }),
    });
    await expect(client.listDevices()).rejects.toMatchObject({
      name: 'TraccarHttpError',
      status: 401,
      message: 'Traccar respondió 401 en /api/devices',
    });
  });
});
