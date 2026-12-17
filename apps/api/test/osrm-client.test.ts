import { describe, expect, it, vi } from 'vitest';
import { createOsrmClient } from '../src/routing/osrm-client.js';

describe('OSRM HTTP client', () => {
  it('calls OSRM with overview=full, geometries=geojson, alternatives=false, steps=false, radiuses=500;2000 and maps Ok + routeGeometry', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => {
      return new Response(
        JSON.stringify({
          code: 'Ok',
          routes: [
            {
              duration: 2280.4,
              distance: 24612.8,
              geometry: {
                type: 'LineString',
                coordinates: [
                  [-101.62184, 21.10421],
                  [-101.651, 21.111],
                  [-101.6833, 21.1167],
                ],
              },
            },
          ],
          waypoints: [{ distance: 11.2 }, { distance: 47.6 }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const client = createOsrmClient({
      baseUrl: 'http://osrm:5000/',
      originSnapRadiusM: 500,
      destSnapRadiusM: 2000,
      timeoutMs: 3000,
      fetch: fetchMock,
    });

    const result = await client.route({
      originLat: 21.10421,
      originLng: -101.62184,
      destLat: 21.1167,
      destLng: -101.6833,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [calledUrl] = fetchMock.mock.calls[0]!;
    expect(calledUrl).toBe(
      'http://osrm:5000/route/v1/driving/-101.62184,21.10421;-101.6833,21.1167?overview=full&geometries=geojson&alternatives=false&steps=false&radiuses=500;2000',
    );
    expect(result).toEqual({
      outcome: 'ruta_disponible',
      etaSeconds: 2280,
      distanceMeters: 24613,
      snapDistanceMeters: 48,
      routeGeometry: [
        { lat: 21.10421, lng: -101.62184 },
        { lat: 21.111, lng: -101.651 },
        { lat: 21.1167, lng: -101.6833 },
      ],
      httpStatus: 200,
      incidentDetail: null,
    });
  });

  it('maps NoRoute and NoSegment (HTTP 200 or 400) to fuera_de_cobertura without incident', async () => {
    for (const [status, code] of [
      [200, 'NoRoute'],
      [400, 'NoRoute'],
      [200, 'NoSegment'],
      [400, 'NoSegment'],
    ] as const) {
      const client = createOsrmClient({
        baseUrl: 'http://osrm:5000',
        originSnapRadiusM: 500,
        destSnapRadiusM: 2000,
        timeoutMs: 3000,
        fetch: async () =>
          new Response(JSON.stringify({ code }), {
            status,
            headers: { 'Content-Type': 'application/json' },
          }),
      });

      const res = await client.route({
        originLat: 21.1,
        originLng: -101.6,
        destLat: 21.5,
        destLng: -101.9,
      });
      expect(res.outcome).toBe('fuera_de_cobertura');
      expect(res.incidentDetail).toBeNull();
      expect(res.etaSeconds).toBeNull();
    }
  });

  it('aborts on timeout without retrying and returns ruteo_no_disponible with incidentDetail', async () => {
    const fetchMock = vi.fn<typeof fetch>((_input, init) => {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const err = new Error('The operation was aborted.');
          err.name = 'AbortError';
          reject(err);
        });
      });
    });

    const client = createOsrmClient({
      baseUrl: 'http://osrm:5000',
      originSnapRadiusM: 500,
      destSnapRadiusM: 2000,
      timeoutMs: 25,
      fetch: fetchMock,
    });

    const res = await client.route({
      originLat: 21.1,
      originLng: -101.6,
      destLat: 21.2,
      destLng: -101.7,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(res.outcome).toBe('ruteo_no_disponible');
    expect(res.httpStatus).toBeNull();
    expect(res.incidentDetail?.reason).toBe('timeout');
  });

  it('aborts on timeout during response.json() body streaming and maps to ruteo_no_disponible (timeout)', async () => {
    const fetchMock = vi.fn<typeof fetch>(async (_input, init) => {
      return {
        status: 200,
        json: () =>
          new Promise((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => {
              const err = new Error('Body read aborted.');
              err.name = 'AbortError';
              reject(err);
            });
          }),
      } as unknown as Response;
    });

    const client = createOsrmClient({
      baseUrl: 'http://osrm:5000',
      originSnapRadiusM: 500,
      destSnapRadiusM: 2000,
      timeoutMs: 25,
      fetch: fetchMock,
    });

    const res = await client.route({
      originLat: 21.1,
      originLng: -101.6,
      destLat: 21.2,
      destLng: -101.7,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(res.outcome).toBe('ruteo_no_disponible');
    expect(res.httpStatus).toBe(200);
    expect(res.incidentDetail?.reason).toBe('timeout');
  });

  it('maps 5xx, unexpected 4xx, and 200 without routes to ruteo_no_disponible with incidentDetail', async () => {
    const cases: Array<{ status: number; body: string }> = [
      { status: 502, body: JSON.stringify({ message: 'Bad Gateway' }) },
      { status: 400, body: JSON.stringify({ code: 'InvalidQuery' }) },
      { status: 404, body: 'not found' },
      { status: 200, body: JSON.stringify({ code: 'Ok', routes: [] }) },
      { status: 200, body: 'not-json' },
    ];

    for (const c of cases) {
      const client = createOsrmClient({
        baseUrl: 'http://osrm:5000',
        originSnapRadiusM: 500,
        destSnapRadiusM: 2000,
        timeoutMs: 3000,
        fetch: async () => new Response(c.body, { status: c.status }),
      });

      const res = await client.route({
        originLat: 21.1,
        originLng: -101.6,
        destLat: 21.2,
        destLng: -101.7,
      });

      expect(res.outcome).toBe('ruteo_no_disponible');
      expect(res.httpStatus).toBe(c.status);
      expect(res.incidentDetail).not.toBeNull();
    }
  });

  it('plans a multi-stop /trip and rejects an Ok answer without geometry as ruteo_no_disponible', async () => {
    const okWithoutGeometry = {
      code: 'Ok',
      trips: [
        {
          duration: 1800,
          distance: 27000,
          legs: [
            { duration: 600, distance: 9000 },
            { duration: 600, distance: 9000 },
            { duration: 600, distance: 9000 },
          ],
        },
      ],
      waypoints: [
        { waypoint_index: 0 },
        { waypoint_index: 0 },
        { waypoint_index: 0 },
      ],
    };

    const emptyGeometryClient = createOsrmClient({
      baseUrl: 'http://osrm:5000',
      originSnapRadiusM: 500,
      destSnapRadiusM: 2000,
      timeoutMs: 3000,
      fetch: async () =>
        new Response(JSON.stringify(okWithoutGeometry), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    });

    const empty = await emptyGeometryClient.plan({
      service: 'trip',
      center: { lat: 21.10421, lng: -101.62184 },
      stops: [
        { lat: 21.11, lng: -101.63 },
        { lat: 21.12, lng: -101.64 },
      ],
    });
    expect(empty.outcome).toBe('ruteo_no_disponible');
    expect(empty.incidentDetail?.reason).toBe('empty_geometry');
    expect(empty.geometry).toEqual([]);

    const fetchMock = vi.fn<typeof fetch>(async () =>
      new Response(
        JSON.stringify({
          code: 'Ok',
          trips: [
            {
              duration: 1800,
              distance: 27000,
              geometry: {
                type: 'LineString',
                coordinates: [
                  [-101.62184, 21.10421],
                  [-101.63, 21.11],
                  [-101.64, 21.12],
                ],
              },
              legs: [
                { duration: 600, distance: 9000 },
                { duration: 600, distance: 9000 },
                { duration: 600, distance: 9000 },
              ],
            },
          ],
          waypoints: [
            { waypoint_index: 0 },
            { waypoint_index: 2 },
            { waypoint_index: 1 },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const client = createOsrmClient({
      baseUrl: 'http://osrm:5000',
      originSnapRadiusM: 500,
      destSnapRadiusM: 2000,
      timeoutMs: 3000,
      fetch: fetchMock,
    });

    const result = await client.plan({
      service: 'trip',
      center: { lat: 21.10421, lng: -101.62184 },
      stops: [
        { lat: 21.11, lng: -101.63 },
        { lat: 21.12, lng: -101.64 },
      ],
    });

    expect(result.outcome).toBe('ruta_disponible');
    expect(result.orderedStopIndexes).toEqual([1, 0]);
    expect(result.legs).toHaveLength(3);
    expect(result.geometry).toHaveLength(3);
    expect(result.totalDurationSeconds).toBe(1800);

    const [calledUrl] = fetchMock.mock.calls[0]!;
    expect(calledUrl).toContain('/trip/v1/driving/');
    expect(calledUrl).toContain('roundtrip=true&source=first');
    expect(calledUrl).toContain('radiuses=500;2000;2000');
    expect(calledUrl).not.toContain('destination=');
  });

  it('usa el timeout efectivo recibido por opción sin superar el configurado (AD-56)', async () => {
    const fetchMock = vi.fn<typeof fetch>((_input, init) => {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const err = new Error('The operation was aborted.');
          err.name = 'AbortError';
          reject(err);
        });
      });
    });
    const client = createOsrmClient({
      baseUrl: 'http://osrm:5000',
      originSnapRadiusM: 500,
      destSnapRadiusM: 2000,
      timeoutMs: 3000,
      fetch: fetchMock,
    });
    const startedAt = Date.now();
    const res = await client.route(
      {
        originLat: 21.1,
        originLng: -101.6,
        destLat: 21.2,
        destLng: -101.7,
      },
      { timeoutMs: 20 },
    );
    expect(res.outcome).toBe('ruteo_no_disponible');
    expect(res.incidentDetail).toMatchObject({ reason: 'timeout', timeoutMs: 20 });
    expect(Date.now() - startedAt).toBeLessThan(500);
  });

  it('no permite que el timeout por opción supere el timeout configurado del cliente', async () => {
    const fetchMock = vi.fn<typeof fetch>((_input, init) => {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const err = new Error('The operation was aborted.');
          err.name = 'AbortError';
          reject(err);
        });
      });
    });
    const client = createOsrmClient({
      baseUrl: 'http://osrm:5000',
      originSnapRadiusM: 500,
      destSnapRadiusM: 2000,
      timeoutMs: 20,
      fetch: fetchMock,
    });
    const startedAt = Date.now();
    const res = await client.route(
      {
        originLat: 21.1,
        originLng: -101.6,
        destLat: 21.2,
        destLng: -101.7,
      },
      { timeoutMs: 3000 },
    );
    expect(res.outcome).toBe('ruteo_no_disponible');
    expect(res.incidentDetail).toMatchObject({ reason: 'timeout', timeoutMs: 20 });
    expect(Date.now() - startedAt).toBeLessThan(500);
  });
});
