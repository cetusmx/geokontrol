/**
 * Cadencia de la reconciliación de flota (`E05-REQ-19`). El flujo SSE sigue
 * siendo la vía principal; esta lectura lenta cubre lo que el flujo no expresa:
 * altas, bajas, el paso a `mudo` y la edad del dato. `E05-REQ-25` prohíbe el
 * sondeo de 30 s del despacho, no una reconciliación de un minuto del mapa.
 */
export const FLEET_RECONCILE_MS = 60_000;

/**
 * Cadencia de la tarjeta del viaje en vivo (`E05-REQ-45`). El backend acota el
 * recálculo del ETA a sesenta segundos; releer más seguido solo repetiría la
 * misma foto.
 */
export const LIVE_REFRESH_MS = 60_000;

/**
 * Tope del retardo duplicado tras una lectura fallida del vivo. Un backend caído
 * no puede convertir la tarjeta en un sondeo agresivo; al volver, la primera
 * respuesta buena restaura la cadencia base y limpia el error (`E05-REQ-45`).
 */
export const LIVE_MAX_REFRESH_MS = 5 * 60_000;

/** Relectura de la línea diaria y escalamientos del tablero (`AD-80`, E07-S3). */
export const DEVICES_BOARD_REFRESH_MS = 60_000;
