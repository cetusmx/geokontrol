import { describe, expect, it } from 'vitest';
import {
  haversineMeters,
  distanceMeters,
  distanceToPolylineMeters,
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

describe('distanceToPolylineMeters — corredor (AD-35, E05-REQ-28)', () => {
  // Un segmento de ~1,11 km por meridiano (0,01° de latitud) y el punto al
  // este del segmento: la distancia se mide contra el segmento, no contra el
  // vértice más cercano.
  const south: { lat: number; lng: number } = { lat: 21.11, lng: -101.68 };
  const north: { lat: number; lng: number } = { lat: 21.12, lng: -101.68 };

  it('returns Infinity when the path is not a corridor', () => {
    expect(distanceToPolylineMeters(BASE, [])).toBe(Number.POSITIVE_INFINITY);
    expect(distanceToPolylineMeters(BASE, [south])).toBe(Number.POSITIVE_INFINITY);
  });

  it('is zero on the segment and grows to the side', () => {
    expect(distanceToPolylineMeters({ lat: 21.115, lng: -101.68 }, [south, north])).toBeLessThan(1);

    const east = distanceToPolylineMeters({ lat: 21.115, lng: -101.675 }, [south, north]);
    // 0,005° de longitud a 21° de latitud son ~519 m.
    expect(east).toBeGreaterThan(480);
    expect(east).toBeLessThan(560);
  });

  it('measures against the nearest segment of a bent path', () => {
    const bend = [
      { lat: 21.11, lng: -101.68 },
      { lat: 21.12, lng: -101.68 },
      { lat: 21.12, lng: -101.67 },
    ];
    // Cerca del segundo tramo, lejos del primero.
    const near = distanceToPolylineMeters({ lat: 21.1201, lng: -101.672 }, bend);
    expect(near).toBeLessThan(120);
  });
});
