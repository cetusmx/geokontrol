/**
 * Lector SSE mínimo para las pruebas de integración. Parsea frames completos
 * (`id`, `event`, `data`), ignora comentarios de pulso (`: ping`) y espera
 * eventos reales del stream en vez de sondear con ventanas fijas. La guarda de
 * tiempo es solo diagnóstico: si vence o el flujo termina antes del evento, el
 * error incluye el estado recibido.
 */

export const DEFAULT_SSE_TIMEOUT_MS = 10_000;
const MAX_DIAGNOSTIC_DATA = 400;
const MAX_DIAGNOSTIC_EVENTS = 8;

class SseTimeoutError extends Error {}

export interface SseEvent {
  event: string;
  id?: number;
  data: string;
  raw: string;
}

export interface SseConnection {
  readonly response: Response;
  readonly events: SseEvent[];
  readonly partial: string;
  nextEvent(timeoutMs?: number): Promise<SseEvent>;
  close(): Promise<void>;
}

export interface OrderedDeltaOptions {
  fromSeq: number;
  event: string;
  expectedSeq?: number;
  timeoutMs?: number;
  label: string;
}

export interface WaitForEventOptions {
  event: string;
  label: string;
  timeoutMs?: number;
  predicate?: (event: SseEvent) => boolean;
}

export function describeSseEvents(events: readonly SseEvent[]): string {
  if (events.length === 0) return '(sin eventos)';
  const shown =
    events.length <= MAX_DIAGNOSTIC_EVENTS ? events : events.slice(-MAX_DIAGNOSTIC_EVENTS);
  const prefix =
    events.length > MAX_DIAGNOSTIC_EVENTS
      ? `… ${events.length - MAX_DIAGNOSTIC_EVENTS} previos omitidos; `
      : '';
  return `${prefix}${shown
    .map((event) => `${event.event}#${event.id ?? 'sin-id'}`)
    .join(' -> ')}`;
}

function truncate(value: string, max = MAX_DIAGNOSTIC_DATA): string {
  return value.length <= max
    ? value
    : `${value.slice(0, max)}… (${value.length} caracteres)`;
}

function stateSuffix(events: readonly SseEvent[], partial = ''): string {
  const last = events.at(-1);
  const lastHint = last
    ? `; último data de ${last.event}#${last.id ?? 'sin-id'}: ${truncate(last.data)}`
    : '';
  const trimmedPartial = partial.trim();
  const partialHint = trimmedPartial
    ? `; buffer parcial: ${truncate(trimmedPartial)}`
    : '';
  return `; recibidos: ${describeSseEvents(events)}${lastHint}${partialHint}`;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function parseFrame(raw: string): SseEvent | null {
  let event = 'message';
  let id: number | undefined;
  const dataLines: string[] = [];
  let meaningful = false;

  for (const line of raw.split('\n')) {
    if (line === '' || line.startsWith(':')) continue;
    const colon = line.indexOf(':');
    const field = colon === -1 ? line : line.slice(0, colon);
    let value = colon === -1 ? '' : line.slice(colon + 1);
    if (value.startsWith(' ')) value = value.slice(1);
    if (field === 'event') {
      event = value;
      meaningful = true;
    } else if (field === 'data') {
      dataLines.push(value);
      meaningful = true;
    } else if (field === 'id') {
      if (/^\d+$/.test(value)) id = Number(value);
      meaningful = true;
    }
  }

  if (!meaningful) return null;
  return { event, id, data: dataLines.join('\n'), raw };
}

/**
 * Envuelve una respuesta ya abierta en un lector de eventos. El `controller`
 * opcional permite que la prueba observe el aborto al cerrar la conexión.
 */
export function createSseConnection(
  response: Response,
  controller: AbortController = new AbortController(),
): SseConnection {
  const body = response.body;
  if (!body) {
    throw new Error('SSE: la respuesta no tiene cuerpo para leer eventos');
  }
  const reader = body.getReader();
  const decoder = new TextDecoder();
  const events: SseEvent[] = [];
  let buffer = '';
  let ended = false;
  let closing: Promise<void> | null = null;
  let pendingRead: Promise<ReadableStreamReadResult<Uint8Array>> | null = null;

  const takeBufferedEvent = (): SseEvent | null => {
    while (true) {
      const boundary = buffer.indexOf('\n\n');
      if (boundary === -1) return null;
      const raw = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      const event = parseFrame(raw);
      if (event) {
        events.push(event);
        return event;
      }
    }
  };

  const connection: SseConnection = {
    response,
    events,
    get partial(): string {
      return buffer;
    },
    async nextEvent(timeoutMs = DEFAULT_SSE_TIMEOUT_MS): Promise<SseEvent> {
      const deadline = Date.now() + timeoutMs;
      while (true) {
        const buffered = takeBufferedEvent();
        if (buffered) return buffered;
        if (ended) {
          const trailing = takeBufferedEvent();
          if (trailing) return trailing;
          throw new Error(
            `El flujo SSE terminó antes de recibir el siguiente evento${stateSuffix(events, buffer)}`,
          );
        }

        const remaining = deadline - Date.now();
        if (remaining <= 0) {
          throw new SseTimeoutError(
            `Tiempo agotado (${timeoutMs} ms) esperando el siguiente evento SSE${stateSuffix(events, buffer)}`,
          );
        }

        let timer: ReturnType<typeof setTimeout> | undefined;
        let result: ReadableStreamReadResult<Uint8Array>;
        try {
          // Reutiliza la lectura en vuelo: un timeout no deja una lectura
          // huérfana que se coma el siguiente chunk si el llamador reintenta.
          pendingRead ??= reader.read();
          result = await Promise.race([
            pendingRead,
            new Promise<never>((_, reject) => {
              timer = setTimeout(() => {
                reject(
                  new SseTimeoutError(
                    `Tiempo agotado (${timeoutMs} ms) esperando el siguiente evento SSE${stateSuffix(events, buffer)}`,
                  ),
                );
              }, remaining);
            }),
          ]);
        } catch (error) {
          if (error instanceof SseTimeoutError) throw error;
          pendingRead = null;
          const message = errorMessage(error);
          throw new Error(
            `No se pudo leer el siguiente evento SSE: ${message}${stateSuffix(events, buffer)}`,
            { cause: error },
          );
        } finally {
          if (timer !== undefined) clearTimeout(timer);
        }

        pendingRead = null;
        if (result.done) {
          ended = true;
          buffer += decoder.decode();
          buffer = buffer.replace(/\r\n/g, '\n');
          const trailing = takeBufferedEvent();
          if (trailing) return trailing;
          continue;
        }

        buffer += decoder.decode(result.value, { stream: true });
        buffer = buffer.replace(/\r\n/g, '\n');
      }
    },
    async close(): Promise<void> {
      if (!closing) {
        closing = (async () => {
          try {
            controller.abort();
          } catch {
            // Ya estaba abortado.
          }
          try {
            await reader.cancel();
          } catch {
            // El cuerpo ya estaba cerrado.
          }
          try {
            reader.releaseLock();
          } catch {
            // Había una lectura en vuelo que el aborto/cancel ya resolvió.
          }
        })();
      }
      await closing;
    },
  };

  return connection;
}

export async function openSseStream(
  url: string,
  init: RequestInit = {},
): Promise<SseConnection> {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, DEFAULT_SSE_TIMEOUT_MS);
  const signal = init.signal
    ? AbortSignal.any([controller.signal, init.signal])
    : controller.signal;
  try {
    const response = await fetch(url, { ...init, signal });
    clearTimeout(timer);
    return createSseConnection(response, controller);
  } catch (error) {
    clearTimeout(timer);
    controller.abort();
    if (timedOut) {
      throw new Error(
        `Tiempo agotado (${DEFAULT_SSE_TIMEOUT_MS} ms) esperando las cabeceras SSE de ${url}`,
        { cause: error },
      );
    }
    throw error;
  }
}

/**
 * Espera un evento concreto, reportando el tiempo total agotado con el estado
 * recibido y el `label` de la prueba.
 */
export async function waitForSseEvent(
  stream: SseConnection,
  options: WaitForEventOptions,
): Promise<SseEvent> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_SSE_TIMEOUT_MS;
  const deadline = Date.now() + timeoutMs;
  while (true) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      throw new Error(
        `${options.label}: se esperaba '${options.event}' y no llegó${stateSuffix(stream.events, stream.partial)}`,
      );
    }
    let event: SseEvent;
    try {
      event = await stream.nextEvent(remaining);
    } catch (error) {
      throw new Error(`${options.label}: ${errorMessage(error)}`, { cause: error });
    }
    if (event.event === options.event && (!options.predicate || options.predicate(event))) {
      return event;
    }
  }
}

/**
 * Espera el siguiente delta esperado validando el orden global por `seq`: cada
 * delta debe traer `id` numérico, no puede retroceder y se tolera la
 * reemisión del mismo `seq` que documenta `loadDeltas`. Si el evento falta,
 * llega con otro `id` o rompe el orden, falla con el estado recibido y el `seq`
 * esperado.
 */
export async function waitForOrderedDelta(
  stream: SseConnection,
  options: OrderedDeltaOptions,
): Promise<{ event: SseEvent; lastSeq: number }> {
  if (!Number.isInteger(options.fromSeq) || options.fromSeq < 0) {
    throw new Error(
      `${options.label}: fromSeq inválido (${String(options.fromSeq)}); se esperaba un entero no negativo`,
    );
  }
  const timeoutMs = options.timeoutMs ?? DEFAULT_SSE_TIMEOUT_MS;
  const deadline = Date.now() + timeoutMs;
  const expected =
    options.expectedSeq === undefined ? '' : ` con id ${options.expectedSeq}`;
  let lastSeq = options.fromSeq;

  while (true) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      throw new Error(
        `${options.label}: se agotó el tiempo (${timeoutMs} ms) esperando '${options.event}'${expected}${stateSuffix(stream.events, stream.partial)}`,
      );
    }

    let event: SseEvent;
    try {
      event = await stream.nextEvent(remaining);
    } catch (error) {
      throw new Error(
        `${options.label}: se esperaba '${options.event}'${expected}; ${errorMessage(error)}`,
        { cause: error },
      );
    }

    if (event.event === 'snapshot') {
      throw new Error(
        `${options.label}: llegó un snapshot después de abrir el flujo; se esperaba '${options.event}'${expected}${stateSuffix(stream.events, stream.partial)}`,
      );
    }
    if (event.event === 'session') {
      throw new Error(
        `${options.label}: el flujo emitió 'session' (${truncate(event.data)}) antes de '${options.event}'${expected}${stateSuffix(stream.events, stream.partial)}`,
      );
    }
    if (event.id === undefined) {
      throw new Error(
        `${options.label}: el delta '${event.event}' no trae id/seq numérico; se esperaba '${options.event}'${expected}${stateSuffix(stream.events, stream.partial)}`,
      );
    }
    if (event.id < lastSeq) {
      throw new Error(
        `${options.label}: orden por seq inválido: llegó ${event.event}#${event.id} después de seq ${lastSeq}; se esperaba '${options.event}'${expected}${stateSuffix(stream.events, stream.partial)}`,
      );
    }
    if (event.id === lastSeq) {
      // `loadDeltas` puede reemitir la misma fila en el siguiente ciclo; es
      // inofensivo y no rompe el orden.
      continue;
    }
    lastSeq = event.id;

    if (event.event === options.event) {
      if (options.expectedSeq !== undefined && event.id !== options.expectedSeq) {
        throw new Error(
          `${options.label}: se esperaba '${options.event}' con id ${options.expectedSeq} y llegó id ${event.id}${stateSuffix(stream.events, stream.partial)}`,
        );
      }
      return { event, lastSeq };
    }

    if (options.expectedSeq !== undefined && event.id >= options.expectedSeq) {
      throw new Error(
        `${options.label}: faltó '${options.event}' con id ${options.expectedSeq}; llegó ${event.event}#${event.id} en su lugar${stateSuffix(stream.events, stream.partial)}`,
      );
    }
  }
}
