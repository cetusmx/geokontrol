/**
 * La geometría se mudó a `@geokontrol/telemetry` para que la ingesta, la API y
 * los reportes apliquen la misma regla (`AD-10`, `AD-35`). Se reexporta para no
 * romper a los consumidores del despacho que ya la importaban aquí.
 */
export {
  haversineMeters,
  distanceMeters,
  type Coordinates,
} from '@geokontrol/telemetry';

/** Radio máximo para proponer o confirmar la fusión de dos pines (E02-REQ-04). */
export const SHIPMENT_MERGE_RADIUS_M = 30;
