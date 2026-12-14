import { AppError, ERROR_CODES } from '@geokontrol/core';

export const PIN_REQUIRED_MESSAGE = 'Falta el pin: marca el punto en el mapa.';

/**
 * El pin de gasolinera, almacén y corralón es obligatorio y se guarda una sola
 * vez: no pasa por OSRM (`E09-REQ-13`, `E09-REQ-14`, `REQ-01`). Se valida sobre
 * los valores ya fusionados con la fila, así el alta, el pin fuera de rango y
 * el limpiado con `null` responden todos en `fields.pin`.
 *
 * Vive en su propio módulo porque tiene dos consumidores —el catálogo y el
 * corralón— y una sola validación: dos copias serían dos mensajes distintos
 * para el mismo campo.
 */
export function requirePin(lat: number | null, lng: number | null): { lat: number; lng: number } {
  if (lat === null && lng === null) {
    throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, PIN_REQUIRED_MESSAGE, {
      pin: [PIN_REQUIRED_MESSAGE],
    });
  }
  if (lat === null || lng === null) {
    // Media coordenada no es «falta el pin»: se nombra la que falta.
    const message =
      lat === null
        ? 'Falta la latitud del pin: escribe o marca el punto en el mapa.'
        : 'Falta la longitud del pin: escribe o marca el punto en el mapa.';
    throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, message, { pin: [message] });
  }
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, PIN_REQUIRED_MESSAGE, {
      pin: [PIN_REQUIRED_MESSAGE],
    });
  }
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    const message = 'El pin debe estar entre latitud -90 y 90 y longitud -180 y 180.';
    throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, message, { pin: [message] });
  }
  return { lat, lng };
}

/**
 * El corralón añade una regla que el catálogo no tiene: `(0, 0)` es el «sin
 * capturar» de la pantalla y de medio mundo de librerías de mapas, y una
 * geocerca en el golfo de Guinea no es un patio. Se rechaza con el mismo
 * `fields.pin` para que la pantalla marque el bloque una sola vez.
 */
export function requireCorralonPin(
  lat: number | null,
  lng: number | null,
): { lat: number; lng: number } {
  const pin = requirePin(lat, lng);
  if (pin.lat === 0 && pin.lng === 0) {
    const message =
      'El pin del corralón no puede ser (0, 0): marca el punto del patio en el mapa.';
    throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, message, { pin: [message] });
  }
  return pin;
}
