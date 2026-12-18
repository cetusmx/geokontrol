import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { computeContentHash } from '../src/normalize.js';
import {
  isImeiLike,
  isPointValid,
  knotsToKmh,
  mapTraccarEnvelope,
  normalizeHeading,
  parseFixTime,
} from '../src/traccar.js';

const FIXTURES = path.join(import.meta.dirname, 'fixtures');

function loadFixture(name = 'traccar-forwarded-position.json'): Record<string, unknown> {
  return JSON.parse(fs.readFileSync(path.join(FIXTURES, name), 'utf8')) as Record<string, unknown>;
}

/** Copia profunda del fixture para modificarlo sin sorpresas entre pruebas. */
function fixtureCopy(): {
  device: Record<string, unknown>;
  position: Record<string, unknown>;
} {
  return JSON.parse(JSON.stringify(loadFixture())) as {
    device: Record<string, unknown>;
    position: Record<string, unknown>;
  };
}

describe('mapTraccarEnvelope (E05-REQ-01, E05-REQ-02, E05-REQ-05, E05-REQ-09)', () => {
  it('maps the forwarded envelope fixture into a localizador event', () => {
    const mapped = mapTraccarEnvelope(loadFixture());
    expect(mapped.kind).toBe('event');
    if (mapped.kind !== 'event') throw new Error('expected an event');

    const { event } = mapped;
    expect(event.source).toBe('localizador');
    expect(event.identity).toBe('356938035643809');
    expect(event.imei).toBe('356938035643809');
    expect(event.originTime.toISOString()).toBe('2026-12-11T14:32:10.000Z');
    expect(event.lat).toBe(21.1219);
    expect(event.lng).toBe(-101.6824);
    // 24.7 nudos × 1.852 = 45.7444 → 45.74 km/h.
    expect(event.speedKmh).toBe(45.74);
    // 187.5° redondeado al entero más cercano cabe en heading_deg SMALLINT.
    expect(event.headingDeg).toBe(188);
    expect(event.ignition).toBe(true);
    expect(event.valid).toBe(true);
    expect(event.accuracyM).toBeNull();
  });

  it('discards the internal Traccar identifiers (E05-REQ-02)', () => {
    const before = fixtureCopy();
    const after = fixtureCopy();
    after.device.id = 9_999;
    after.position.id = 1;
    after.position.deviceId = 777;

    const first = mapTraccarEnvelope(before);
    const second = mapTraccarEnvelope(after);
    expect(first.kind).toBe('event');
    expect(second.kind).toBe('event');
    if (first.kind !== 'event' || second.kind !== 'event') throw new Error('expected events');

    expect(first.event).not.toHaveProperty('positionId');
    expect(first.event).not.toHaveProperty('id');
    expect(first.event).not.toHaveProperty('deviceId');
    // Cambiar los ids internos no cambia la llave de contenido: la identidad es
    // el IMEI, no la secuencia local de Traccar.
    expect(computeContentHash(second.event).equals(computeContentHash(first.event))).toBe(true);
  });

  it('keeps a point without fix as valid = false instead of dropping it (E05-REQ-10)', () => {
    const payload = fixtureCopy();
    payload.position.valid = false;
    const mapped = mapTraccarEnvelope(payload);
    expect(mapped.kind).toBe('event');
    if (mapped.kind !== 'event') throw new Error('expected an event');
    expect(mapped.event.valid).toBe(false);
  });

  it('quarantines an envelope without uniqueId as payload_invalido (E05-REQ-05)', () => {
    const payload = fixtureCopy();
    delete payload.device.uniqueId;
    const mapped = mapTraccarEnvelope(payload);
    expect(mapped.kind).toBe('quarantine');
    if (mapped.kind !== 'quarantine') throw new Error('expected quarantine');
    expect(mapped.reason).toBe('payload_invalido');
    expect(mapped.source).toBe('localizador');
    expect(mapped.raw).toEqual(payload);
  });

  it('quarantines an unreadable fixTime as payload_invalido (E05-REQ-05)', () => {
    const payload = fixtureCopy();
    payload.position.fixTime = 'ayer a las cinco';
    const mapped = mapTraccarEnvelope(payload);
    expect(mapped.kind).toBe('quarantine');
    if (mapped.kind !== 'quarantine') throw new Error('expected quarantine');
    expect(mapped.reason).toBe('payload_invalido');
    expect(mapped.imei).toBe('356938035643809');
    expect(mapped.originTime).toBeNull();
  });

  it('quarantines a uniqueId that is not an IMEI', () => {
    const payload = fixtureCopy();
    payload.device.uniqueId = 'flota-norte-1';
    const mapped = mapTraccarEnvelope(payload);
    expect(mapped.kind).toBe('quarantine');
  });

  it('quarantines a position without coordinates', () => {
    const payload = fixtureCopy();
    delete payload.position.latitude;
    const mapped = mapTraccarEnvelope(payload);
    expect(mapped.kind).toBe('quarantine');
  });

  it('quarantines something that is not an object at all', () => {
    expect(mapTraccarEnvelope(null).kind).toBe('quarantine');
    expect(mapTraccarEnvelope('hola').kind).toBe('quarantine');
    expect(mapTraccarEnvelope([1, 2]).kind).toBe('quarantine');
  });

  it('ignores a missing speed, course or attributes', () => {
    const payload = fixtureCopy();
    delete payload.position.speed;
    delete payload.position.course;
    delete payload.position.attributes;
    const mapped = mapTraccarEnvelope(payload);
    expect(mapped.kind).toBe('event');
    if (mapped.kind !== 'event') throw new Error('expected an event');
    expect(mapped.event.speedKmh).toBeNull();
    expect(mapped.event.headingDeg).toBeNull();
    expect(mapped.event.ignition).toBeNull();
    // Los atributos de voltaje y firmware son opcionales y faltantes = null.
    expect(mapped.event.voltageV).toBeNull();
    expect(mapped.event.firmware).toBeNull();
  });

  it('maps optional attributes.power and softwareVersion without quarantining (AD-71)', () => {
    const payload = fixtureCopy();
    payload.position.attributes = {
      ignition: true,
      power: 12.6,
      softwareVersion: ' 03.27.07.Rev.00 ',
    };
    const mapped = mapTraccarEnvelope(payload);
    expect(mapped.kind).toBe('event');
    if (mapped.kind !== 'event') throw new Error('expected an event');
    expect(mapped.event.voltageV).toBe(12.6);
    expect(mapped.event.firmware).toBe('03.27.07.Rev.00');

    const stringPower = fixtureCopy();
    stringPower.position.attributes = { power: '24.1', softwareVersion: '' };
    const mappedString = mapTraccarEnvelope(stringPower);
    expect(mappedString.kind).toBe('event');
    if (mappedString.kind !== 'event') throw new Error('expected an event');
    expect(mappedString.event.voltageV).toBe(24.1);
    expect(mappedString.event.firmware).toBeNull();

    const outOfRange = fixtureCopy();
    outOfRange.position.attributes = { power: 99, softwareVersion: 'x' };
    const mappedOut = mapTraccarEnvelope(outOfRange);
    expect(mappedOut.kind).toBe('event');
    if (mappedOut.kind !== 'event') throw new Error('expected an event');
    expect(mappedOut.event.voltageV).toBeNull();
    expect(mappedOut.event.firmware).toBe('x');

    const oversizedFirmware = fixtureCopy();
    oversizedFirmware.position.attributes = {
      power: 12.6,
      softwareVersion: 'V'.repeat(101),
    };
    const mappedOversized = mapTraccarEnvelope(oversizedFirmware);
    expect(mappedOversized.kind).toBe('event');
    if (mappedOversized.kind !== 'event') throw new Error('expected an event');
    expect(mappedOversized.event.firmware).toBeNull();
    expect(mappedOversized.event.voltageV).toBe(12.6);
  });

  it('maps a negative speed to null instead of breaking the speed_kmh CHECK', () => {
    const payload = fixtureCopy();
    payload.position.speed = -3.5;
    const mapped = mapTraccarEnvelope(payload);
    expect(mapped.kind).toBe('event');
    if (mapped.kind !== 'event') throw new Error('expected an event');
    expect(mapped.event.speedKmh).toBeNull();
  });
});

describe('unit conversions and validity rules (E05-REQ-09, E05-REQ-10)', () => {
  it('converts knots to km/h with two decimals', () => {
    expect(knotsToKmh(24.7)).toBe(45.74);
    expect(knotsToKmh(1)).toBe(1.85);
    expect(knotsToKmh(0)).toBe(0);
  });

  it('converts any speed and leaves its validity to the normalizer', () => {
    // 6000 nudos son 11112 km/h: el mapeo convierte, el normalizador descarta
    // lo que no cabe en NUMERIC(6,2).
    const envelope = fixtureCopy();
    envelope.position.speed = 6000;

    const mapped = mapTraccarEnvelope(envelope);
    expect(mapped.kind).toBe('event');
    if (mapped.kind === 'event') expect(mapped.event.speedKmh).toBe(11112);
  });

  it('rounds the course and normalizes it modulo 360', () => {
    expect(normalizeHeading(187.5)).toBe(188);
    expect(normalizeHeading(359.6)).toBe(0);
    expect(normalizeHeading(360)).toBe(0);
    expect(normalizeHeading(-1)).toBe(359);
    expect(normalizeHeading(0)).toBe(0);
  });

  it('accepts only real IMEI shapes as identity', () => {
    expect(isImeiLike('356938035643809')).toBe(true);
    expect(isImeiLike('3569380356438091')).toBe(true);
    expect(isImeiLike('12345')).toBe(false);
    expect(isImeiLike('35693803564380A')).toBe(false);
  });

  it('parses fixTime with offset into a UTC instant', () => {
    expect(parseFixTime('2026-12-11T14:32:10.000+00:00')?.toISOString()).toBe(
      '2026-12-11T14:32:10.000Z',
    );
    expect(parseFixTime('2026-12-11T08:32:10-06:00')?.toISOString()).toBe(
      '2026-12-11T14:32:10.000Z',
    );
    expect(parseFixTime('no es fecha')).toBeNull();
    expect(parseFixTime(undefined)).toBeNull();
  });

  it('invalidates a phone point beyond 100 m of accuracy but not a localizador one', () => {
    expect(isPointValid({ source: 'telefono', valid: true, accuracyM: 800 })).toBe(false);
    expect(isPointValid({ source: 'telefono', valid: true, accuracyM: 100 })).toBe(true);
    expect(isPointValid({ source: 'telefono', valid: true, accuracyM: 51 })).toBe(true);
    expect(isPointValid({ source: 'telefono', valid: true, accuracyM: null })).toBe(true);
    expect(isPointValid({ source: 'localizador', valid: true, accuracyM: 800 })).toBe(true);
    expect(isPointValid({ source: 'localizador', valid: false, accuracyM: null })).toBe(false);
  });
});
