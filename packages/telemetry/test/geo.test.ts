import { describe, expect, it } from 'vitest';
import {
  haversineMeters,
  distanceMeters,
  isPreferred,
  PHONE_MATCH_METERS,
  PHONE_MATCH_SECONDS,
  type PreferredPoint,
} from '../src/geo.js';

const BASE = { lat: 21.1219, lng: -101.6824 };

function point(overrides: Partial<PreferredPoint> = {}): PreferredPoint {
  return {
    source: 'localizador',
    originTime: new Date('2026-12-11T14:32:10.000Z'),
    lat: BASE.lat,
    lng: BASE.lng,
    ...overrides,
  };
}

describe('geometría compartida (AD-10, AD-35)', () => {
  it('measures the same distance the dispatch used to compute locally', () => {
    const distance = haversineMeters(BASE, { lat: 21.13, lng: -101.69 });
    // ~1.2 km: la fórmula del semiverseno no cambió al mudarse al paquete.
    expect(distance).toBeGreaterThan(1150);
    expect(distance).toBeLessThan(1250);
    expect(distanceMeters(BASE, BASE)).toBe(0);
    expect(Number.isInteger(distanceMeters(BASE, { lat: 21.13, lng: -101.69 }))).toBe(true);
  });
});

describe('isPreferred — deduplicación de fuentes (AD-31, E05-REQ-20)', () => {
  it('keeps the localizador point as the preferred one', () => {
    const localizer = point();
    const phone = point({
      source: 'telefono',
      originTime: new Date('2026-12-11T14:32:50.000Z'),
      lat: 21.12216,
      lng: -101.6824,
    });
    expect(isPreferred(localizer, [phone])).toBe(true);
  });

  it('discards a phone point covered within 90 s and 50 m', () => {
    const covered = point({ source: 'telefono', originTime: new Date('2026-12-11T14:32:50.000Z') });
    expect(isPreferred(covered, [point()])).toBe(false);
  });

  it('keeps a phone point outside the time or distance window', () => {
    const late = point({
      source: 'telefono',
      originTime: new Date(point().originTime.getTime() + (PHONE_MATCH_SECONDS + 1) * 1000),
    });
    expect(isPreferred(late, [point()])).toBe(true);

    const far = point({
      source: 'telefono',
      lat: BASE.lat + 0.001,
      lng: BASE.lng,
    });
    expect(haversineMeters(far, point())).toBeGreaterThan(PHONE_MATCH_METERS);
    expect(isPreferred(far, [point()])).toBe(true);
  });

  it('does not let another phone cover the point', () => {
    const phone = point({ source: 'telefono' });
    expect(isPreferred(phone, [point({ source: 'telefono' })])).toBe(true);
    expect(isPreferred(phone, [])).toBe(true);
  });
});
