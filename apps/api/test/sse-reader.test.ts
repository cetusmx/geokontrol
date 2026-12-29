import { describe, expect, it } from 'vitest';
import {
  createSseConnection,
  describeSseEvents,
  waitForOrderedDelta,
  waitForSseEvent,
} from './support/sse.js';

const encoder = new TextEncoder();

function sseResponse(stream: ReadableStream<Uint8Array>): Response {
  return new Response(stream, {
    status: 200,
    headers: { 'content-type': 'text/event-stream; charset=utf-8' },
  });
}

function chunkedResponse(chunks: string[]): Response {
  return sseResponse(
    new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
        controller.close();
      },
    }),
  );
}

describe('Lector SSE de pruebas', () => {
  it('parsea frames partidos, ignora pings y acepta el delta esperado en orden', async () => {
    let cancelled = false;
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const frames =
          ': ping\n\n' +
          'id: 1\nevent: snapshot\ndata: {"seq":1,"alerts":[{"id":"a1"}]}\n\n' +
          ': ping\n\n' +
          'id: 2\nevent: alert\ndata: {"id":"a2","seq":2}\n\n';
        // Cortes arbitrarios, incluso a mitad de un frame y de una línea.
        for (let offset = 0; offset < frames.length; offset += 11) {
          controller.enqueue(encoder.encode(frames.slice(offset, offset + 11)));
        }
        // El flujo sigue abierto como un SSE real; `close()` debe cancelarlo.
      },
      cancel() {
        cancelled = true;
      },
    });
    const controller = new AbortController();
    const connection = createSseConnection(sseResponse(stream), controller);

    const snapshot = await connection.nextEvent(1000);
    expect(snapshot.event).toBe('snapshot');
    expect(snapshot.id).toBe(1);
    expect(snapshot.data).toContain('"a1"');

    const { event, lastSeq } = await waitForOrderedDelta(connection, {
      fromSeq: snapshot.id!,
      event: 'alert',
      expectedSeq: 2,
      timeoutMs: 1000,
      label: 'prueba orden',
    });
    expect(event.event).toBe('alert');
    expect(event.id).toBe(2);
    expect(event.data).toContain('"a2"');
    expect(lastSeq).toBe(2);
    expect(describeSseEvents(connection.events)).toBe('snapshot#1 -> alert#2');

    await connection.close();
    expect(cancelled).toBe(true);
    expect(controller.signal.aborted).toBe(true);
    expect(stream.locked).toBe(false);
  });

  it('falla con estado recibido cuando el stream termina sin el evento esperado', async () => {
    const connection = createSseConnection(
      chunkedResponse(['id: 1\nevent: snapshot\ndata: {"seq":1}\n\n']),
    );
    try {
      await connection.nextEvent(1000);
      const error = await waitForOrderedDelta(connection, {
        fromSeq: 1,
        event: 'alert',
        expectedSeq: 2,
        timeoutMs: 1000,
        label: 'prueba ausencia',
      }).catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(Error);
      const message = (error as Error).message;
      expect(message).toContain('prueba ausencia: se esperaba \'alert\' con id 2');
      expect(message).toContain('El flujo SSE terminó');
      expect(message).toContain('recibidos: snapshot#1');
    } finally {
      await connection.close();
    }
  });

  it('vence la guarda con diagnóstico y libera el stream de forma idempotente', async () => {
    let cancelled = false;
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          encoder.encode('id: 1\nevent: snapshot\ndata: {"seq":1}\n\n'),
        );
      },
      cancel() {
        cancelled = true;
      },
    });
    const controller = new AbortController();
    const connection = createSseConnection(sseResponse(stream), controller);

    await connection.nextEvent(1000);
    const error = await waitForOrderedDelta(connection, {
      fromSeq: 1,
      event: 'alert',
      expectedSeq: 2,
      timeoutMs: 40,
      label: 'prueba timeout',
    }).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(Error);
    const message = (error as Error).message;
    expect(message).toContain('prueba timeout: se esperaba \'alert\' con id 2');
    expect(message).toContain('Tiempo agotado');
    expect(message).toContain('recibidos: snapshot#1');

    await connection.close();
    await connection.close();
    expect(cancelled).toBe(true);
    expect(controller.signal.aborted).toBe(true);
    expect(stream.locked).toBe(false);
  });

  it('falla si un delta rompe el orden por seq', async () => {
    const connection = createSseConnection(
      chunkedResponse([
        'id: 1\nevent: snapshot\ndata: {"seq":1}\n\n' +
          'id: 4\nevent: position\ndata: {"seq":4}\n\n' +
          'id: 2\nevent: alert\ndata: {"seq":2}\n\n',
      ]),
    );
    try {
      await connection.nextEvent(1000);
      const error = await waitForOrderedDelta(connection, {
        fromSeq: 1,
        event: 'alert',
        expectedSeq: 5,
        timeoutMs: 1000,
        label: 'prueba orden roto',
      }).catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(Error);
      const message = (error as Error).message;
      expect(message).toContain('orden por seq inválido: llegó alert#2 después de seq 4');
      expect(message).toContain("se esperaba 'alert' con id 5");
      expect(message).toContain('recibidos: snapshot#1 -> position#4 -> alert#2');
    } finally {
      await connection.close();
    }
  });

  it('falla si la alerta llega con otro id que el sembrado', async () => {
    const connection = createSseConnection(
      chunkedResponse([
        'id: 1\nevent: snapshot\ndata: {"seq":1}\n\n' +
          'id: 3\nevent: alert\ndata: {"seq":3}\n\n',
      ]),
    );
    try {
      await connection.nextEvent(1000);
      const error = await waitForOrderedDelta(connection, {
        fromSeq: 1,
        event: 'alert',
        expectedSeq: 2,
        timeoutMs: 1000,
        label: 'prueba id inesperado',
      }).catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(Error);
      const message = (error as Error).message;
      expect(message).toContain(
        'se esperaba \'alert\' con id 2 y llegó id 3',
      );
      expect(message).toContain('recibidos: snapshot#1 -> alert#3');
    } finally {
      await connection.close();
    }
  });

  it('falla con estado recibido cuando la lectura del stream se interrumpe', async () => {
    let source!: ReadableStreamDefaultController<Uint8Array>;
    const connection = createSseConnection(
      sseResponse(
        new ReadableStream<Uint8Array>({
          start(controller) {
            source = controller;
            controller.enqueue(
              encoder.encode('id: 1\nevent: snapshot\ndata: {"seq":1}\n\n'),
            );
          },
        }),
      ),
    );
    try {
      await connection.nextEvent(1000);
      source.error(new Error('socket reset'));
      const error = await waitForOrderedDelta(connection, {
        fromSeq: 1,
        event: 'alert',
        expectedSeq: 2,
        timeoutMs: 1000,
        label: 'prueba lectura',
      }).catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(Error);
      const message = (error as Error).message;
      expect(message).toContain("prueba lectura: se esperaba 'alert' con id 2");
      expect(message).toContain('No se pudo leer el siguiente evento SSE: socket reset');
      expect(message).toContain('recibidos: snapshot#1');
    } finally {
      await connection.close();
    }
  });

  it('espera el evento session de revocación ignorando pings y otros eventos', async () => {
    const connection = createSseConnection(
      chunkedResponse([
        'id: 1\nevent: snapshot\ndata: {"seq":1}\n\n' +
          ': ping\n\n' +
          'id: 2\nevent: position\ndata: {"seq":2}\n\n' +
          'event: session\ndata: {"reason":"revoked"}\n\n',
      ]),
    );
    try {
      await connection.nextEvent(1000);
      const event = await waitForSseEvent(connection, {
        event: 'session',
        timeoutMs: 1000,
        label: 'prueba revocación',
      });
      expect(event.data).toContain('"reason":"revoked"');
      expect(describeSseEvents(connection.events)).toBe(
        'snapshot#1 -> position#2 -> session#sin-id',
      );
    } finally {
      await connection.close();
    }
  });
});
