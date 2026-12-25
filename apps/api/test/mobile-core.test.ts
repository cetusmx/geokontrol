import { describe, expect, it } from 'vitest';
import { ERROR_CODES, defaultMobileAlias } from '@geokontrol/core';
import { loadApiConfig } from '../src/config.js';
import {
  generateMobileCredential,
  generatePairingCode,
  hashMobileCredential,
  hashPairingCode,
  pairingCodeExpiry,
} from '../src/mobile/crypto.js';
import { FixedWindowRateLimiter } from '../src/mobile/rate-limit.js';
import { sheetStateForTripStatus, tripStateFromSheet } from '../src/mobile/sheet.js';
import { assertMobileVersion, readMobileAppHeaders } from '../src/mobile/version.js';

describe('E03 mobile crypto, version gate and rate limit', () => {
  it('generates normalized pairing codes with SHA-256 hash and short TTL', () => {
    const first = generatePairingCode();
    const second = generatePairingCode();
    expect(first.code).toMatch(/^GK-[23456789A-HJ-NP-Z]{4}-[23456789A-HJ-NP-Z]{4}$/);
    expect(first.code).not.toBe(second.code);
    expect(first.codeHash).toHaveLength(32);
    expect(hashPairingCode(first.code).equals(first.codeHash)).toBe(true);
    const now = new Date('2026-12-25T10:00:00.000Z');
    expect(pairingCodeExpiry(now).toISOString()).toBe('2026-12-25T10:10:00.000Z');
  });

  it('generates opaque gkm_ credentials stored only as SHA-256', () => {
    const credential = generateMobileCredential();
    expect(credential.token.startsWith('gkm_')).toBe(true);
    expect(credential.token.length).toBeGreaterThan(40);
    expect(credential.tokenHash).toHaveLength(32);
    expect(hashMobileCredential(credential.token).equals(credential.tokenHash)).toBe(true);
  });

  it('reads headers and rejects versions below the minimum with 426 details', () => {
    const headers = readMobileAppHeaders({
      'x-gk-app-version': '1.2.3',
      'x-gk-app-build': '7',
    });
    expect(headers).toEqual({ appVersion: '1.2.3', appBuild: 7 });
    expect(readMobileAppHeaders({})).toEqual({ appVersion: null, appBuild: null });

    let caught: unknown;
    try {
      assertMobileVersion(
        { 'x-gk-app-version': '0.9.0', 'x-gk-app-build': '2' },
        { minAppVersion: '1.0.0', minBuild: 1 },
      );
    } catch (err) {
      caught = err;
    }
    expect(caught).toMatchObject({
      statusCode: 426,
      code: ERROR_CODES.APP_UPDATE_REQUIRED,
      extra: { minVersion: '1.0.0', minBuild: 1 },
    });
    expect(
      assertMobileVersion(
        { 'x-gk-app-version': '1.0.0', 'x-gk-app-build': '1' },
        { minAppVersion: '1.0.0', minBuild: 1 },
      ),
    ).toEqual({ appVersion: '1.0.0', appBuild: 1 });
    expect(() => assertMobileVersion({}, { minAppVersion: '1.0.0', minBuild: 1 })).toThrow();
  });

  it('limits redeem attempts per IP to 10 per minute', () => {
    let current = new Date('2026-12-25T10:00:00.000Z');
    const limiter = new FixedWindowRateLimiter({
      limit: 10,
      windowMs: 60_000,
      now: () => current,
    });
    for (let index = 0; index < 10; index += 1) {
      expect(limiter.consume('10.0.0.1')).toBe(true);
    }
    expect(limiter.consume('10.0.0.1')).toBe(false);
    expect(limiter.consume('10.0.0.2')).toBe(true);
    current = new Date('2026-12-25T10:01:00.000Z');
    expect(limiter.consume('10.0.0.1')).toBe(true);
  });

  it('maps sheet states and builds trip state from the route sheet', () => {
    expect(sheetStateForTripStatus('asignado')).toBe('activa');
    expect(sheetStateForTripStatus('en_curso')).toBe('activa');
    expect(sheetStateForTripStatus('cerrado')).toBe('cerrada_solo_lectura');
    expect(sheetStateForTripStatus('cancelado')).toBe('cancelada_solo_lectura');
    const state = tripStateFromSheet(
      {
        sheetState: 'cerrada_solo_lectura',
        trip: {
          id: '01950000-0000-7000-8000-000000000001',
          tripNumber: 42,
          operationalDate: '2026-12-25',
          status: 'cerrado',
          unit: { id: '01950000-0000-7000-8000-000000000002', code: 'U-01', plate: null },
          operator: { id: '01950000-0000-7000-8000-000000000003', fullName: 'Luis' },
          assistants: [],
          startedAt: null,
          closedAt: null,
        },
        canCaptureDeliveries: false,
        canCaptureGps: false,
        canSignalClose: false,
        stops: [],
      },
      'rev-1',
    );
    expect(state).toMatchObject({
      tripNumber: 42,
      sheetState: 'cerrada_solo_lectura',
      canCaptureDeliveries: false,
      sheetRevision: 'rev-1',
    });
  });

  it('assigns default aliases Teléfono NN', () => {
    expect(defaultMobileAlias(1)).toBe('Teléfono 01');
  });

  it('validates mobile minimum version/build env values and whitespace fallbacks', () => {
    const base = { DATABASE_URL: 'postgres://user:pass@localhost/db' };
    const valid = loadApiConfig({
      ...base,
      MOBILE_MIN_APP_VERSION: ' 1.2.3 ',
      MOBILE_MIN_BUILD: ' 7 ',
    });
    expect(valid.mobileMinAppVersion).toBe('1.2.3');
    expect(valid.mobileMinBuild).toBe(7);
    const malformed = loadApiConfig({
      ...base,
      MOBILE_MIN_APP_VERSION: 'v1.0.0',
      MOBILE_MIN_BUILD: '   ',
    });
    expect(malformed.mobileMinAppVersion).toBe('1.0.0');
    expect(malformed.mobileMinBuild).toBe(1);
  });
});
