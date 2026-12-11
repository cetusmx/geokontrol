- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/tickets/story-tripulacion-disponibilidad-y-publicacion-plan.md`
  summary: Alinear la descripción y la verificación del ticket 2.3 en `tickets.toml` con la historia refinada: los ayudantes se eligen al armar el viaje, no sobre un viaje ya guardado.
  evidence: `tickets.toml:74-75` dice «Con los catálogos de E09 y el viaje ya guardado, el supervisor asigna hasta cinco ayudantes» y «El supervisor asigna ayudantes a un viaje guardado», mientras `story-tripulacion-disponibilidad-y-publicacion.md:20,27` dice que se eligen en el armado y que corregir la tripulación de un viaje guardado es de la historia 5 (`E02-REQ-26`). Es anterior a este cambio y no lo causó, pero leyendo la aceptación desde el ticket store `E02-REQ-37` parece incumplido.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/tickets/story-vida-del-viaje-y-cancelacion-plan.md`
  summary: Escribir las pruebas de integración de E02-S5 en `api.integration.test.ts` contra PostgreSQL real (edición versionada, salida manual y por costura, unidad inmutable, anulación con motivo, conclusión con y sin recálculo, aviso resuelto y viaje sin paradas).
  evidence: La corrida no tuvo `TEST_DATABASE_URL` ni base disponible; las diez filas de `Verification` de la historia quedaron cubiertas solo con el doble de `Pool` de `dispatch-trips.test.ts`. Es un pendiente de verificación, no un defecto de código.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/tickets/story-vida-del-viaje-y-cancelacion-plan.md`
  summary: Decidir si se conserva o se retira el mapeo de `23505` de `trip_stops_trip_sequence_key` a `409 STOP_SEQUENCE_CONFLICT` en `runTripWrite`.
  evidence: La matriz de la historia pide la fila `STOPS_SEQUENCE`, pero `replaceTripStops` es el único escritor y asigna `index + 1`, así que el índice no puede violarse desde la API. Queda como defensa sin prueba; si otro escritor aparece, hace falta el caso.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/tickets/story-vida-del-viaje-y-cancelacion-plan.md`
  summary: Que el sondeo de 30 s del despacho refresque también la lista de viajes y el detalle abierto, no solo la franja de avisos.
  evidence: `DispatchPage.tsx:1270-1274` solo vuelve a leer el tablero; si un viaje arranca por telemetría o en otro navegador, la fila y el drawer siguen mostrando `asignado` mientras la franja ya lo da por arrancado. Auditoría de tres lentes, 2026-12-10.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/tickets/story-vida-del-viaje-y-cancelacion-plan.md`
  summary: Que un fallo de lectura del tablero se distinga de «no hay avisos».
  evidence: `DispatchPage.tsx:1250-1258` silencia el error y `BoardStrip` se pinta vacío; el canal único de cancelaciones puede estar muerto durante horas sin señal. Auditoría de tres lentes, 2026-12-10.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/tickets/story-vida-del-viaje-y-cancelacion-plan.md`
  summary: Paginar el listado de viajes (o renderizar el drawer por `selectedTripId`) para que `Atender` funcione con más de cincuenta viajes al día.
  evidence: `TripsPanel.tsx:213` recorre solo `props.trips.items` y el endpoint corta en 50 con `nextCursor` sin UI; un aviso de un viaje fuera de la página no abre drawer ni banda de conclusión. Auditoría de tres lentes, 2026-12-10.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/tickets/story-vida-del-viaje-y-cancelacion-plan.md`
  summary: Validar que la hora de salida editada siga en el día operativo del viaje.
  evidence: `trips.ts:2254-2267` mueve `planned_departure_at` sin volver a derivar `operational_date`; un viaje puede salir del día que lo lista y del tablero. Auditoría de tres lentes, 2026-12-10.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/tickets/story-vida-del-viaje-y-cancelacion-plan.md`
  summary: Que la confirmación de anular y la fila anulada digan el resultado real cuando hay una cancelación pendiente (uno queda `cancelado`, los demás vuelven a `capturado`).
  evidence: `TripsPanel.tsx:428-430` promete que todos vuelven a `capturado` y la fila dice lo mismo, mientras `trips.ts:2529-2545` cancela el pedido con solicitud. Auditoría de tres lentes, 2026-12-10.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/tickets/story-vida-del-viaje-y-cancelacion-plan.md`
  summary: Alinear tres detalles del DTO: código del conflicto de huella en la conclusión, respaldo de versión de ruta en el listado y validación del cursor.
  evidence: `trips.ts:2686` responde `TRIP_NOT_EDITABLE_IN_STATUS` donde la UI espera «los datos cambiaron»; `trips.ts:1830` deja los totales en cero si falta `is_current` mientras el detalle cae a la versión más alta; `trips.ts:1794-1799` devuelve página vacía con un cursor ajeno. Auditoría de tres lentes, 2026-12-10.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/tickets/story-vida-del-viaje-y-cancelacion-plan.md`
  summary: Usar `serverTime` del tablero en la píldora «sin arrancar · pasó la hora» en lugar del reloj del navegador.
  evidence: La respuesta ya trae `serverTime`, pero `TripsPanel.tsx:42-46` compara con `Date.now()`; un reloj desfasado cambia el estado que se muestra. Auditoría de tres lentes, 2026-12-10.
