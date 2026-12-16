import { z } from 'zod';

/** Timestamp ISO-8601 con zona, el mismo formato que usa el resto de la API. */
export const IsoDateTimeSchema = z.iso.datetime({
  offset: true,
  error: 'El instante debe ser ISO-8601 con zona horaria.',
});
