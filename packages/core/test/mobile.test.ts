import { describe, expect, it } from 'vitest';
import {
  defaultMobileAlias,
  formatPairingCode,
  isMobileVersionBelowMinimum,
  normalizePairingCode,
  pairingUriForCode,
  QueueSnapshotInputSchema,
  RedeemPairingRequestSchema,
  MOBILE_SECURE_STORE_KEYS,
  PAIRING_CODE_PATTERN,
  PAIRING_CODE_TTL_SECONDS,
} from '../src/index.js';

describe('E03 mobile schemas and pairing helpers', () => {
  it('formats and normalizes GK-XXXX-XXXX codes and pairing URIs', () => {
    expect(PAIRING_CODE_TTL_SECONDS).toBe(600);
    expect(MOBILE_SECURE_STORE_KEYS).toEqual({
      credential: 'gk.mobileCredential',
      clientId: 'gk.mobileClientId',
    });
    const code = formatPairingCode('7f3k92ab');
    expect(code).toBe('GK-7F3K-92AB');
    expect(PAIRING_CODE_PATTERN.test(code)).toBe(true);
    expect(pairingUriForCode(code)).toBe('geokontrol://pair?code=GK-7F3K-92AB');
    expect(normalizePairingCode(' gk-7f3k-92ab ')).toBe(code);
    expect(normalizePairingCode('GK7F3K92AB')).toBe(code);
    expect(normalizePairingCode(`geokontrol://pair?code=${code}`)).toBe(code);
    expect(normalizePairingCode('GK-0000-0000')).toBeNull();
    expect(normalizePairingCode('GK-IOIO-1111')).toBeNull();
    expect(normalizePairingCode('otro')).toBeNull();
  });

  it('builds default aliases with two digits', () => {
    expect(defaultMobileAlias(1)).toBe('Teléfono 01');
    expect(defaultMobileAlias(42)).toBe('Teléfono 42');
  });

  it('evaluates version minima by semver and build', () => {
    expect(isMobileVersionBelowMinimum('1.0.0', 1, '1.0.0', 1)).toBe(false);
    expect(isMobileVersionBelowMinimum('1.0.0', 0, '1.0.0', 1)).toBe(true);
    expect(isMobileVersionBelowMinimum('0.9.9', 9, '1.0.0', 1)).toBe(true);
    expect(isMobileVersionBelowMinimum('1.0.1', 0, '1.0.0', 1)).toBe(false);
    expect(isMobileVersionBelowMinimum(null, null, '1.0.0', 1)).toBe(false);
    expect(isMobileVersionBelowMinimum('1.0.0', null, '1.0.0', 1)).toBe(true);
  });

  it('validates queue snapshots cross-field sums and redeem requests', () => {
    const valid = QueueSnapshotInputSchema.safeParse({
      total: 3,
      pending: 2,
      error: 1,
      byType: { deliveries: 1, points: 1, closeSignals: 1 },
      oldestAt: '2026-12-25T10:00:00.000Z',
    });
    expect(valid.success).toBe(true);
    const badTotal = QueueSnapshotInputSchema.safeParse({
      total: 3,
      pending: 1,
      error: 1,
      byType: { deliveries: 1, points: 1, closeSignals: 1 },
      oldestAt: null,
    });
    expect(badTotal.success).toBe(false);
    const badTypes = QueueSnapshotInputSchema.safeParse({
      total: 2,
      pending: 2,
      error: 0,
      byType: { deliveries: 1, points: 0, closeSignals: 0 },
      oldestAt: null,
    });
    expect(badTypes.success).toBe(false);

    expect(
      RedeemPairingRequestSchema.safeParse({
        code: 'GK-7F3K-92AB',
        clientId: '01950000-0000-7000-8000-000000000001',
      }).success,
    ).toBe(true);
    expect(
      RedeemPairingRequestSchema.safeParse({
        code: '',
        clientId: 'no-uuid',
      }).success,
    ).toBe(false);
  });
});
