- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/tickets/story-tripulacion-disponibilidad-y-publicacion-plan.md`
  summary: Alinear la descripción y la verificación del ticket 2.3 en `tickets.toml` con la historia refinada: los ayudantes se eligen al armar el viaje, no sobre un viaje ya guardado.
  evidence: `tickets.toml:74-75` dice «Con los catálogos de E09 y el viaje ya guardado, el supervisor asigna hasta cinco ayudantes» y «El supervisor asigna ayudantes a un viaje guardado», mientras `story-tripulacion-disponibilidad-y-publicacion.md:20,27` dice que se eligen en el armado y que corregir la tripulación de un viaje guardado es de la historia 5 (`E02-REQ-26`). Es anterior a este cambio y no lo causó, pero leyendo la aceptación desde el ticket store `E02-REQ-37` parece incumplido.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/tickets/story-vida-del-viaje-y-cancelacion-plan.md`
  summary: Escribir las pruebas de integración de E02-S5 en `api.integration.test.ts` contra PostgreSQL real (edición versionada, salida manual y por costura, unidad inmutable, anulación con motivo, conclusión con y sin recálculo, aviso resuelto y viaje sin paradas).
  evidence: La corrida no tuvo `TEST_DATABASE_URL` ni base disponible; las diez filas de `Verification` de la historia quedaron cubiertas solo con el doble de `Pool` de `dispatch-trips.test.ts`. Es un pendiente de verificación, no un defecto de código.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/tickets/story-vida-del-viaje-y-cancelacion-plan.md`
  summary: Decidir si se conserva o se retira el mapeo de `23505` de `trip_stops_trip_sequence_key` a `409 STOP_SEQUENCE_CONFLICT` en `runTripWrite`.
  evidence: La matriz de la historia pide la fila `STOPS_SEQUENCE`, pero `replaceTripStops` es el único escritor y asigna `index + 1`, así que el índice no puede violarse desde la API. Queda como defensa sin prueba; si otro escritor aparece, hace falta el caso.
