/**
 * Lector SSE mínimo para las pruebas de integración. Parsea frames completos
 * (`id`, `event`, `data`), ignora comentarios de pulso (`: ping`) y espera
 * eventos reales del stream en vez de sondear con ventanas fijas. La guarda de
 * tiempo es solo diagnóstico: si vence o el flujo termina antes del evento, el
 * error incluye el estado recibido.
 */

export const DEFAULT_SSE_TIMEOUT_MS = 20_000;
const MAX_DIAGNOSTIC_DATA = 400;

export interface SseEvent {
  event: string;
  id?: number;
  data: string;
  raw: string;
}

export interface SseConnection {
  readonly response: Response;
  readonly events: SseEvent[];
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
  return events.map((event) => `${event.event}#${event.id ?? 'sin-id'}`).join(' -> ');
}

function truncate(value: string, max = MAX_DIAGNOSTIC_DATA): string {
  return value.length <= max ? value : `${value.slice(0, max)}… (${value.length} bytes)`;
}

function stateSuffix(events: readonly SseEvent[]): string {
  const last = events.at(-1);
  const hint = last
    ? `; último data de ${last.event}#${last.id ?? 'sin-id'}: ${truncate(last.data)}`
    : '';
  return `; recibidos: ${describeSseEvents(events)}${hint}`;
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

  if (!meaningful && dataLines.length === 0 && event === 'message') return null;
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
    async nextEvent(timeoutMs = DEFAULT_SSE_TIMEOUT_MS): Promise<SseEvent> {
      const deadline = Date.now() + timeoutMs;
      while (true) {
        const buffered = takeBufferedEvent();
        if (buffered) return buffered;
        if (ended) {
          const trailing = takeBufferedEvent();
          if (trailing) return trailing;
          throw new Error(
            `El flujo SSE terminó antes de recibir el siguiente evento${stateSuffix(events)}`,
          );
        }

        const remaining = deadline - Date.now();
        if (remaining <= 0) {
          throw new Error(
            `Tiempo agotado (${timeoutMs} ms) esperando el siguiente evento SSE${stateSuffix(events)}`,
          );
        }

        let timer: ReturnType<typeof setTimeout> | undefined;
        let result: ReadableStreamReadResult<Uint8Array>;
        try {
          result = await Promise.race([
            reader.read(),
            new Promise<never>((_, reject) => {
              timer = setTimeout(() => {
                reject(
                  new Error(
                    `Tiempo agotado (${timeoutMs} ms) esperando el siguiente evento SSE${stateSuffix(events)}`,
                  ),
                );
              }, remaining);
            }),
          ]);
        } catch (error) {
          const message = errorMessage(error);
          if (message.startsWith('Tiempo agotado')) throw error;
          throw new Error(
            `No se pudo leer el siguiente evento SSE: ${message}${stateSuffix(events)}`,
            { cause: error },
          );
        } finally {
          if (timer !== undefined) clearTimeout(timer);
        }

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
  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    return createSseConnection(response, controller);
  } catch (error) {
    controller.abort();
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
        `${options.label}: se esperaba '${options.event}' y no llegó${stateSuffix(stream.events)}`,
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
 * delta debe traer `id` numérico y estrictamente mayor que el anterior. Si el
 * evento falta, llega con otro `id` o rompe el orden, falla con el estado
 * recibido y el `seq` esperado.
 */
export async function waitForOrderedDelta(
  stream: SseConnection,
  options: OrderedDeltaOptions,
): Promise<{ event: SseEvent; lastSeq: number }> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_SSE_TIMEOUT_MS;
  const deadline = Date.now() + timeoutMs;
  const expected =
    options.expectedSeq === undefined ? '' : ` con id ${options.expectedSeq}`;
  let lastSeq = options.fromSeq;

  while (true) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      throw new Error(
        `${options.label}: se agotó el tiempo (${timeoutMs} ms) esperando '${options.event}'${expected}${stateSuffix(stream.events)}`,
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
        `${options.label}: llegó un snapshot después de abrir el flujo; se esperaba '${options.event}'${expected}${stateSuffix(stream.events)}`,
      );
    }
    if (event.id === undefined) {
      throw new Error(
        `${options.label}: el delta '${event.event}' no trae id/seq numérico; se esperaba '${options.event}'${expected}${stateSuffix(stream.events)}`,
      );
    }
    if (event.id <= lastSeq) {
      throw new Error(
        `${options.label}: orden por seq inválido: llegó ${event.event}#${event.id} después de seq ${lastSeq}; se esperaba '${options.event}'${expected}${stateSuffix(stream.events)}`,
      );
    }
    lastSeq = event.id;

    if (event.event === options.event) {
      if (options.expectedSeq !== undefined && event.id !== options.expectedSeq) {
        throw new Error(
          `${options.label}: se esperaba '${options.event}' con id ${options.expectedSeq} y llegó id ${event.id}${stateSuffix(stream.events)}`,
        );
      }
      return { event, lastSeq };
    }

    if (options.expectedSeq !== undefined && event.id >= options.expectedSeq) {
      throw new Error(
        `${options.label}: faltó '${options.event}' con id ${options.expectedSeq}; llegó ${event.event}#${event.id} en su lugar${stateSuffix(stream.events)}`,
      );
    }
  }
}
