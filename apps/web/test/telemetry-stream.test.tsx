import { describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { StreamSnapshot, TelemetryAlert } from '@geokontrol/core';
import { reconcileAlerts, useTelemetryStream } from '../src/lib/telemetry-stream.js';
import { FakeEventSource, installFakeEventSource } from './fake-event-source.js';

function snapshot(seq = 10): StreamSnapshot {
  return {
    units: [],
    alerts: [],
    trips: [],
    serverTime: new Date().toISOString(),
    seq,
  };
}

describe('reconcileAlerts (E05-REQ-35)', () => {
  function alert(id: string, status: TelemetryAlert['status']): TelemetryAlert {
    return {
      id,
      type: 'demora',
      status,
      unitId: '01950000-0000-7000-8000-0000000000a1',
      unitCode: 'M-01',
      tripId: null,
      tripStopId: null,
      openedAt: '2026-12-11T20:00:00.000Z',
      originTime: '2026-12-11T20:00:00.000Z',
      detail: {},
      seq: 1,
      resolvedAt: null,
      resolvedBy: null,
      resolutionNote: null,
    };
  }

  it('does not reseed a resolved row that came in the photo', () => {
    // La foto puede traer una fila ya cerrada si se leyó antes del cierre: la
    // base solo aporta activas y el flujo no tiene que desmentirla.
    const merged = reconcileAlerts([alert('cerrada', 'resuelta')], []);
    expect(merged).toHaveLength(0);
  });

  it('removes a photo alert when the stream delivers its resolution', () => {
    const merged = reconcileAlerts(
      [alert('a', 'activa'), alert('b', 'activa')],
      [alert('a', 'descartada')],
    );
    expect(merged.map((row) => row.id)).toEqual(['b']);
  });
});

describe('useTelemetryStream (E05-REQ-24)', () => {
  it('stops after the retry cap instead of reconnecting forever', () => {
    installFakeEventSource();
    const { result } = renderHook(() => useTelemetryStream({ maxRetries: 2 }));
    const source = FakeEventSource.last();

    act(() => {
      source.emit('snapshot', snapshot());
    });
    expect(result.current.status).toBe('en_vivo');

    act(() => {
      source.emit('error', {});
    });
    expect(result.current.status).toBe('reconectando');

    act(() => {
      source.emit('error', {});
      source.emit('error', {});
    });
    expect(result.current.status).toBe('no_disponible');
    expect(result.current.message).toBe('Flujo no disponible');
    expect(source.closed).toBe(true);
  });

  it('treats a CLOSED connection as fatal on the first error', () => {
    installFakeEventSource();
    const { result } = renderHook(() => useTelemetryStream());
    const source = FakeEventSource.last();

    // Una respuesta 401/403/503 deja el `EventSource` en `CLOSED`: el navegador
    // no reintenta y contar reintentos sería esperar para siempre.
    act(() => {
      source.readyState = FakeEventSource.CLOSED;
      source.emit('error', {});
    });
    expect(result.current.status).toBe('no_disponible');
    expect(source.closed).toBe(true);
  });

  it('reconnects on retry and resets the retry budget', () => {
    installFakeEventSource();
    const { result } = renderHook(() => useTelemetryStream({ maxRetries: 1 }));
    const first = FakeEventSource.last();

    act(() => {
      first.readyState = FakeEventSource.CLOSED;
      first.emit('error', {});
    });
    expect(result.current.status).toBe('no_disponible');

    act(() => {
      result.current.retry();
    });
    expect(result.current.status).toBe('conectando');
    expect(FakeEventSource.instances).toHaveLength(2);

    const second = FakeEventSource.last();
    act(() => {
      second.emit('snapshot', snapshot(21));
    });
    expect(result.current.status).toBe('en_vivo');
    expect(result.current.seq).toBe(21);
  });

  it('keeps the session message when the stream dies after a session end', () => {
    installFakeEventSource();
    const { result } = renderHook(() => useTelemetryStream());
    const source = FakeEventSource.last();

    act(() => {
      source.emit('session', { reason: 'revoked' });
    });
    expect(result.current.status).toBe('finalizado');
    expect(result.current.message).toMatch(/La sesión terminó/);
    expect(source.closed).toBe(true);

    // Un `error` tardío del navegador no puede reemplazar la razón real por
    // «Flujo no disponible».
    act(() => {
      source.readyState = FakeEventSource.CLOSED;
      source.emit('error', {});
    });
    expect(result.current.status).toBe('finalizado');
    expect(result.current.message).toMatch(/La sesión terminó/);
  });
});
